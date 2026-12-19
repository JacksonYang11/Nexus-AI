// PDF.js requests some non-embedded fonts, Asian character maps and image
// codecs by name. Resolve only build-time package assets, never a URL from
// the document. Vite emits separate resources and fetches only those used.
export const pdfAssets = import.meta.glob([
  "../../node_modules/pdfjs-dist/cmaps/*.bcmap",
  "../../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}",
  "../../node_modules/pdfjs-dist/wasm/{jbig2,openjpeg,qcms_bg}.wasm",
], { query: "?url&no-inline", eager: true, import: "default" });
