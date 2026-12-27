function isZip(data: Uint8Array): boolean {
  return data[0] === 0x50 && data[1] === 0x4b && data[2] === 3 && data[3] === 4;
}

/** Decode DST's dynamic atlas package without changing its on-disk asset path. */
export function decodeDyn(data: Uint8Array): Uint8Array {
  // Unrestricted atlas packages (including Wilson's living and ghost builds) are plain ZIP files.
  if (isZip(data)) {
    return data;
  }
  const order = [6, 7, 5, 1, 4, 0, 2, 3];
  const decoded = Uint8Array.from(data);
  // The final 1–8 bytes are stored verbatim, including a complete final block.
  for (let offset = 0; offset + order.length < data.length; offset += order.length) {
    for (let index = 0; index < order.length; index++) {
      const target = order[index];
      decoded[offset + target] = data[offset + index] ^ (141 + target);
    }
  }
  if (!isZip(decoded)) {
    throw new Error('Invalid DST dynamic atlas package');
  }
  return decoded;
}
