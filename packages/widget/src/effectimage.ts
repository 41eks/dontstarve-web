import { getAtlasImage, type AtlasImageRegion } from '@dontstarve-web/animation/atlasImage';
import { Widget } from './widget';

/** The pixel shaders the engine draws these images with, by the name Image:SetEffect gives. */
const EFFECTS = {
  // shaders/uifade.ksh, uifade.ps
  'shaders/uifade.ksh': `
    void main() {
      vec4 colour = sampleAtlas(PS_TEXCOORD.xy);
      float alpha = clamp((colour.a - ALPHA_MIN) / (ALPHA_MAX - ALPHA_MIN), 0.0, 1.0);
      gl_FragColor = vec4(colour.rgb * alpha, alpha);
    }`,
  // shaders/overheat.ksh, overheat.ps. Its alpha is clamped from -1, which the frame buffer stores as 0.
  'shaders/overheat.ksh': `
    #define TIME IMAGE_PARAMS.x
    #define AMPLITUDE IMAGE_PARAMS.y
    #define FREQUENCY IMAGE_PARAMS.z
    #define VELOCITY IMAGE_PARAMS.w
    void main() {
      float deltaX = (sin(FREQUENCY * PS_TEXCOORD.y - TIME * VELOCITY)) * AMPLITUDE;
      vec2 newCoord = vec2(PS_TEXCOORD.x - deltaX, PS_TEXCOORD.y);
      vec4 colour = sampleAtlas(newCoord);
      float alpha = clamp((colour.a - ALPHA_MIN) / (ALPHA_MAX - ALPHA_MIN), 0.0, 1.0);
      gl_FragColor = vec4(colour.rgb * alpha, alpha);
    }`,
} as const;
export type ImageEffect = keyof typeof EFFECTS;

const VERTEX_SHADER = `
  attribute vec2 POSITION;
  uniform vec4 REGION;
  uniform vec2 UV_SCALE;
  varying vec2 PS_TEXCOORD;
  void main() {
    gl_Position = vec4(POSITION, 0.0, 1.0);
    PS_TEXCOORD = REGION.xy + (0.5 + 0.5 * POSITION / UV_SCALE) * REGION.zw;
  }`;

/** Shaders read atlas coordinates, whose v grows upwards; the texture holds only the image's own rows, top first. */
const FRAGMENT_HEADER = `
  precision highp float;
  uniform sampler2D SAMPLER;
  uniform vec4 REGION;
  uniform vec2 ALPHA_RANGE;
  uniform vec4 IMAGE_PARAMS;
  varying vec2 PS_TEXCOORD;
  #define ALPHA_MIN ALPHA_RANGE.x
  #define ALPHA_MAX ALPHA_RANGE.y
  vec4 sampleAtlas(vec2 uv) {
    vec2 local = (uv - REGION.xy) / REGION.zw;
    return texture2D(SAMPLER, vec2(local.x, 1.0 - local.y));
  }`;

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    throw new Error(`Image effect: ${gl.getShaderInfoLog(shader)}`);
  }
  return shader;
}

/**
 * widgets/image.lua with SetEffect, SetScaleMode(SCALEMODE_FILLSCREEN) and both anchors in the middle: an atlas image
 * covering its parent and drawn through one of the engine's shaders. Its atlas is fetched the first time it draws.
 */
export class EffectImage extends Widget<HTMLCanvasElement> {
  private readonly atlas: string;
  private readonly texture: string;
  private readonly effect: ImageEffect;
  private readonly alphaRange: [number, number] = [0, 1];
  private readonly params: [number, number, number, number] = [0, 0, 0, 0];
  private readonly uvScale: [number, number] = [1, 1];
  private changed = true;
  private request?: Promise<void>;
  private source?: { readonly region: AtlasImageRegion; readonly bitmap: ImageBitmap };
  private gl?: WebGLRenderingContext;
  private program?: WebGLProgram;
  private killed = false;

  constructor(atlas: string, texture: string, effect: ImageEffect) {
    super('Image', document.createElement('canvas'));
    this.atlas = atlas;
    this.texture = texture;
    this.effect = effect;
    const { style } = this.element;
    style.position = 'absolute';
    style.left = '50%';
    style.top = '50%';
    style.translate = '-50% -50%';
    this.element.addEventListener('webglcontextlost', this.onContextLost);
    this.element.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  /** Image:SetAlphaRange(min, max): the texture's alpha from min to max is drawn from clear to opaque. */
  SetAlphaRange(min: number, max: number): void {
    this.assign(this.alphaRange, [min, max]);
  }

  /** Image:SetEffectParams(param1, param2, param3, param4): the shader's IMAGE_PARAMS. */
  SetEffectParams(param1: number, param2: number, param3: number, param4: number): void {
    this.assign(this.params, [param1, param2, param3, param4]);
  }

  /**
   * Image:SetUVScale(x, y). The engine does not show which way it scales; the texture is taken to be enlarged about its
   * centre, since heatover.lua's 1.05 then trims just more than its widest distortion would pull in from the edges.
   */
  SetUVScale(x: number, y: number): void {
    this.assign(this.uvScale, [x, y]);
  }

  private assign(target: number[], values: readonly number[]): void {
    values.forEach((value, index) => {
      if (target[index] !== value) {
        target[index] = value;
        this.changed = true;
      }
    });
  }

  /** The engine draws a visible image every frame; here one that has changed. */
  Draw(): void {
    this.request ??= this.load().catch(console.error);
    const { gl, program, source } = this;
    if (!gl || !program || !source || !this.changed) {
      return;
    }
    this.changed = false;
    const { region } = source;
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    gl.uniform4f(
      uniform('REGION'),
      region.x / region.atlasWidth,
      1 - (region.y + region.height) / region.atlasHeight,
      region.width / region.atlasWidth,
      region.height / region.atlasHeight,
    );
    gl.uniform2fv(uniform('UV_SCALE'), this.uvScale);
    gl.uniform2fv(uniform('ALPHA_RANGE'), this.alphaRange);
    gl.uniform4fv(uniform('IMAGE_PARAMS'), this.params);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private async load(): Promise<void> {
    const region = await getAtlasImage(this.atlas, this.texture);
    const page = await (await fetch(region.imageUrl)).blob();
    // The texels as the texture stores them, which the shader treats as premultiplied.
    const bitmap = await createImageBitmap(page, region.x, region.y, region.width, region.height, {
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    });
    if (this.killed) {
      bitmap.close();
      return;
    }
    this.source = { region, bitmap };
    const { width, height } = region;
    this.element.width = width;
    this.element.height = height;
    // SCALEMODE_FILLSCREEN covers the screen, keeping the picture's proportions.
    this.element.style.width = `max(100vw, calc(100vh * ${width / height}))`;
    this.element.style.height = `max(100vh, calc(100vw * ${height / width}))`;
    this.gl =
      this.element.getContext('webgl', { antialias: false, depth: false, premultipliedAlpha: true }) ?? undefined;
    if (!this.gl) {
      throw new Error('Image effects need WebGL');
    }
    this.initialize();
  }

  private initialize(): void {
    const gl = this.gl!;
    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_HEADER + EFFECTS[this.effect]));
    gl.bindAttribLocation(program, 0, 'POSITION');
    gl.linkProgram(program);
    gl.useProgram(program);
    // One triangle over the whole canvas.
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [name, value] of [
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    ]) {
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.source!.bitmap);
    this.program = program;
    this.changed = true;
  }

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault();
    this.program = undefined;
  };

  private readonly onContextRestored = (): void => {
    if (!this.killed) {
      this.initialize();
    }
  };

  override Kill(): void {
    this.killed = true;
    this.element.removeEventListener('webglcontextlost', this.onContextLost);
    this.element.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    this.gl = undefined;
    this.program = undefined;
    this.source?.bitmap.close();
    this.source = undefined;
    super.Kill();
  }
}
