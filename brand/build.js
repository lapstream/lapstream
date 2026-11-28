// Builds the logo files in this folder from the curve, the colours and Outfit. Run: npm install, then npm run build.
const fs = require("fs");
const path = require("path");
const opentype = require("opentype.js");
const { Resvg } = require("@resvg/resvg-js");
const pngToIco = require("png-to-ico");

const out = __dirname;
fs.mkdirSync(out, { recursive: true });

const NEON_DARK = { c: "#FFB547", b: "#FF5CA8", a: "#35D0E5", head: "#F2F4F7", text: "#F2F4F7" };
const NEON_LIGHT = { c: "#B56A00", b: "#C4246F", a: "#0B7F91", head: "#15171C", text: "#15171C" };
const mono = (ink) => ({ c: ink, b: ink, a: ink, head: ink, text: ink });

const CLIMB = "M8 50 C18 50 34 38 41 24";
const LOOP = "M41 24 C45.5 15 44 6 37 6 C30 6 26 16 25 26 C24 36 25 46 30 52";
const EXIT = "M30 52 C35 58 44 57 54 49";
const OVERPASS = "M25 32 C24.4 38 25 46 30 52";

// The mark in a 64-unit box; `id` keeps mask ids unique when two marks share a document.
function mark(p, id = "m") {
  return `<g transform="translate(32 32) scale(0.9) translate(-34 -30)" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="7">
<mask id="${id}-gap" maskUnits="userSpaceOnUse" x="-20" y="-20" width="110" height="110"><rect x="-20" y="-20" width="110" height="110" fill="#fff"/><path d="${OVERPASS}" stroke="#000" stroke-width="12" stroke-linecap="butt"/></mask>
<path d="${CLIMB}" stroke="${p.c}" mask="url(#${id}-gap)"/>
<path d="${LOOP}" stroke="${p.b}"/>
<path d="${EXIT}" stroke="${p.a}"/>
<circle cx="59.5" cy="44.7" r="4.6" fill="${p.head}" stroke="none"/>
</g>`;
}

const font = opentype.loadSync(path.join(__dirname, "node_modules/@fontsource/outfit/files/outfit-latin-600-normal.woff"));

// The wordmark as outlines, so the files need no font. Sizes follow the board: a 72px mark
// beside 44px type with a 14px gap, -0.01em tracking, the caps centred on the mark.
function wordmark(fill) {
  const size = 44 / 1.125;
  const tracking = -0.01 * size;
  const scale = size / font.unitsPerEm;
  const capHeight = font.tables.os2.sCapHeight * scale;
  const baseline = 32 + capHeight / 2;
  let x = 64 + 14 / 1.125;
  const startX = x;
  const parts = [];
  for (const glyph of font.stringToGlyphs("lapstream")) {
    parts.push(glyph.getPath(x, baseline, size).toPathData(2));
    x += glyph.advanceWidth * scale + tracking;
  }
  const width = Math.ceil(x - tracking + 4);
  return { svg: `<path fill="${fill}" d="${parts.join("")}"/>`, width, startX };
}

function svgDoc(w, h, body, title) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${title}">
<title>${title}</title>
${body}
</svg>
`;
}

const files = {};
const logo = (p) => {
  const wm = wordmark(p.text);
  return svgDoc(wm.width, 64, mark(p) + "\n" + wm.svg, "Lapstream");
};
const markOnly = (p) => svgDoc(64, 64, mark(p), "Lapstream");
const ICON_GROUND = "#0E1116";
const icon = svgDoc(64, 64, `<rect width="64" height="64" rx="14" fill="${ICON_GROUND}"/>
<g transform="translate(32 32) scale(0.86) translate(-32 -32)">${mark(NEON_DARK)}</g>`, "Lapstream");

files["lapstream-logo-on-dark.svg"] = logo(NEON_DARK);
files["lapstream-logo-on-light.svg"] = logo(NEON_LIGHT);
files["lapstream-logo-black.svg"] = logo(mono("#000000"));
files["lapstream-logo-white.svg"] = logo(mono("#FFFFFF"));
files["lapstream-mark-on-dark.svg"] = markOnly(NEON_DARK);
files["lapstream-mark-on-light.svg"] = markOnly(NEON_LIGHT);
files["lapstream-mark-black.svg"] = markOnly(mono("#000000"));
files["lapstream-mark-white.svg"] = markOnly(mono("#FFFFFF"));
files["lapstream-icon.svg"] = icon;

for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(out, name), text);

const png = (svg, width) => new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().asPng();
fs.writeFileSync(path.join(out, "lapstream-icon-512.png"), png(icon, 512));
const icoSizes = [256, 64, 48, 32, 24, 16].map((s) => png(icon, s));
pngToIco(icoSizes).then((ico) => {
  fs.writeFileSync(path.join(out, "lapstream-icon.ico"), ico);
  console.log("wrote", Object.keys(files).length + 2, "files to", out);
});
