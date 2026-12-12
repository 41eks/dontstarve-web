/** Byte and time formatting shared by the text output and the Markdown report. */
export const MB = 1024 * 1024;
export const mb = bytes => (bytes / MB).toFixed(1);
export const size = bytes => (bytes >= MB ? `${mb(bytes)} MB` : `${(bytes / 1024).toFixed(1)} KB`);
export const seconds = ms => `${(ms / 1000).toFixed(1)} s`;
