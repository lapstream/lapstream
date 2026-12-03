// Renders the demo's logos, which "Try the demo" gives the demo event (routes/demo.js): the
// event's, its sponsors' and its teams', into server/assets/demo-logos/. The event's logo is
// Lapstream's own; the sponsors and teams are invented (server/services/demoRoster.js), so the
// repository carries no company's marks. The pilots' headshots aren't drawn here: they are
// photographs of people who don't exist, in server/assets/demo-headshots/ (docs/overlays.md,
// "Logos"). Run it after changing a logo:
//
//   npm run demo:images
//
// Each is drawn as SVG in a page and saved as a PNG. Logos have a clear background, cropped to
// the drawing, since the sponsor row draws them with no plate behind: white words for the dark
// themes. A second render with near-black words and a deeper accent, for the light theme's
// cream, goes to docs/screenshots/demo-logos-on-light/ for the light theme's screenshots only:
// an event holds one logo each, and the demo is left on the default theme. The sponsors' shapes differ on purpose (wide wordmarks, a square badge),
// as real sponsors' do, so the overlays' equal-area sizing has something to do. Needs no server.
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("@playwright/test");
const { TEAMS } = require("../server/services/demoRoster");

const OUT_DIR = path.resolve(__dirname, "../server/assets/demo-logos");
const ON_LIGHT_DIR = path.resolve(__dirname, "../docs/screenshots/demo-logos-on-light");
const FONT = "font-family='Segoe UI, Arial, sans-serif' font-weight='800'";
const brandSvg = (ground) => fs.readFileSync(path.join(__dirname, `../brand/lapstream-logo-on-${ground}.svg`), "utf8");
// 800 wide is what an upload is scaled to.
const eventSvg = (ground) => brandSvg(ground).replace('width="261" height="64"', 'width="800" height="196"');

// The words' colour on each ground.
const INK = { dark: "#ffffff", light: "#1b1f2a" };

// The file name (without .png), the name the demo gives it, and its drawing for a ground,
// `svg({ ink, accent })`, with `accent` its colour on dark and `accentOnLight` a deeper one that
// holds on cream. The first is the event's logo, drawn from the brand's own pair; the rest its
// sponsors in order.
const LOGOS = [
  {
    file: "event",
    name: "Lapstream",
    svg: ({ ink }) => eventSvg(ink === INK.dark ? "dark" : "light"),
  },
  {
    file: "northwind-props",
    accent: "#3fa9f5",
    accentOnLight: "#1b75bb",
    name: "Northwind Props",
    svg: ({ ink, accent }) => `<svg xmlns="http://www.w3.org/2000/svg" width="620" height="150" viewBox="0 0 620 150">
      <g transform="translate(75 75)" fill="${accent}">
        <ellipse rx="62" ry="15"/><ellipse rx="62" ry="15" transform="rotate(60)"/><ellipse rx="62" ry="15" transform="rotate(120)"/>
        <circle r="16" fill="#ffffff"/>
      </g>
      <text x="160" y="96" ${FONT} font-size="64" fill="${ink}">NORTHWIND</text>
      <text x="164" y="132" ${FONT} font-size="26" fill="${accent}" letter-spacing="14">PROPS</text>
    </svg>`,
  },
  {
    file: "copperline-cells",
    name: "Copperline Cells",
    // A solid badge, its words white on copper, so the same on either ground.
    svg: () => `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360" viewBox="0 0 360 360">
      <rect x="20" y="20" width="320" height="320" rx="48" fill="#b8642d"/>
      <rect x="140" y="60" width="80" height="26" rx="6" fill="#ffffff"/>
      <rect x="110" y="86" width="140" height="160" rx="18" fill="none" stroke="#ffffff" stroke-width="14"/>
      <path d="M190 112 L150 176 H182 L168 226 L214 154 H182 Z" fill="#ffffff"/>
      <text x="180" y="306" text-anchor="middle" ${FONT} font-size="40" fill="#ffffff" letter-spacing="3">COPPERLINE</text>
    </svg>`,
  },
  {
    file: "skyhook-frames",
    accent: "#7ed957",
    accentOnLight: "#3c8f1e",
    name: "Skyhook Frames",
    svg: ({ ink, accent }) => `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="120" viewBox="0 0 640 120">
      <path d="M20 100 L60 20 L100 100 M40 60 H80" fill="none" stroke="${accent}" stroke-width="12" stroke-linejoin="round"/>
      <text x="124" y="88" ${FONT} font-size="72" font-style="italic" fill="${ink}">SKYHOOK</text>
      <text x="496" y="88" ${FONT} font-size="30" font-style="italic" fill="${accent}">FRAMES</text>
    </svg>`,
  },
  {
    file: "fieldfare-motors",
    accent: "#d7263d",
    accentOnLight: "#c41e34",
    name: "Fieldfare Motors",
    svg: ({ ink, accent }) => `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="240" viewBox="0 0 440 240">
      <circle cx="120" cy="120" r="96" fill="${accent}"/>
      <circle cx="120" cy="120" r="56" fill="none" stroke="#ffffff" stroke-width="14"/>
      <circle cx="120" cy="120" r="14" fill="#ffffff"/>
      <text x="236" y="112" ${FONT} font-size="50" fill="${ink}">FIELD</text>
      <text x="236" y="164" ${FONT} font-size="50" fill="${ink}">FARE</text>
      <text x="238" y="200" ${FONT} font-size="22" fill="${accent}" letter-spacing="8">MOTORS</text>
    </svg>`,
  },
  {
    file: "quillmoor-radios",
    accent: "#f4a261",
    accentOnLight: "#c8641d",
    name: "Quillmoor Radios",
    svg: ({ ink, accent }) => `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="150" viewBox="0 0 560 150">
      <g fill="none" stroke="${accent}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round">
        <rect x="16" y="52" width="112" height="76" rx="16"/>
        <circle cx="48" cy="90" r="14"/><circle cx="96" cy="90" r="14"/>
        <path d="M110 52 L124 14"/>
      </g>
      <text x="152" y="96" ${FONT} font-size="64" fill="${ink}">QUILLMOOR</text>
      <text x="156" y="134" ${FONT} font-size="26" fill="${accent}" letter-spacing="14">RADIOS</text>
    </svg>`,
  },
  {
    file: "stonechat-video",
    accent: "#2ec4b6",
    accentOnLight: "#16897e",
    name: "Stonechat Video",
    svg: ({ ink, accent }) => `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360" viewBox="0 0 360 360">
      <circle cx="180" cy="126" r="106" fill="${accent}"/>
      <circle cx="180" cy="126" r="64" fill="#0f2f2c"/>
      <circle cx="180" cy="126" r="38" fill="none" stroke="#ffffff" stroke-width="10"/>
      <circle cx="162" cy="108" r="11" fill="#ffffff"/>
      <text x="180" y="290" text-anchor="middle" ${FONT} font-size="44" fill="${ink}" letter-spacing="2">STONECHAT</text>
      <text x="180" y="334" text-anchor="middle" ${FONT} font-size="22" fill="${accent}" letter-spacing="10">VIDEO</text>
    </svg>`,
  },
  {
    file: "fernlowe-antennas",
    accent: "#a78bfa",
    accentOnLight: "#6d4fd8",
    name: "Fernlowe Antennas",
    svg: ({ ink, accent }) => `<svg xmlns="http://www.w3.org/2000/svg" width="510" height="200" viewBox="0 0 510 200">
      <g fill="none" stroke="${accent}" stroke-width="10" stroke-linecap="round">
        <path d="M90 64 V184"/>
        <path d="M66 30 A36 36 0 0 0 66 82"/><path d="M114 30 A36 36 0 0 1 114 82"/>
        <path d="M44 12 A62 62 0 0 0 44 100"/><path d="M136 12 A62 62 0 0 1 136 100"/>
      </g>
      <circle cx="90" cy="56" r="13" fill="${accent}"/>
      <text x="190" y="110" ${FONT} font-size="56" fill="${ink}">FERNLOWE</text>
      <text x="193" y="156" ${FONT} font-size="28" fill="${accent}" letter-spacing="10">ANTENNAS</text>
    </svg>`,
  },
  {
    file: "brackenloft-electronics",
    accent: "#e84393",
    accentOnLight: "#c42a78",
    name: "Brackenloft Electronics",
    svg: ({ ink, accent }) => `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="140" viewBox="0 0 600 140">
      <g stroke="${accent}" stroke-width="8" stroke-linecap="round">
        <rect x="30" y="38" width="64" height="64" rx="8" fill="none"/>
        <rect x="48" y="56" width="28" height="28" fill="${accent}"/>
        <path d="M46 38 V22 M62 38 V22 M78 38 V22 M46 102 V118 M62 102 V118 M78 102 V118"/>
        <path d="M30 54 H14 M30 70 H14 M30 86 H14 M94 54 H110 M94 70 H110 M94 86 H110"/>
      </g>
      <text x="134" y="84" ${FONT} font-size="62" font-style="italic" fill="${ink}">BRACKENLOFT</text>
      <text x="138" y="124" ${FONT} font-size="24" font-style="italic" fill="${accent}" letter-spacing="12">ELECTRONICS</text>
    </svg>`,
  },
];

// Each team's badge, by the team's place in demoRoster.js: a white mark on the team's colour.
const TEAM_MARKS = [
  // Ridgeback Racing: a spine of ridges.
  `<path d="M70 210 L110 150 L150 210 L190 130 L230 210 L270 150 L310 210" fill="none" stroke="#fff" stroke-width="18" stroke-linejoin="round" stroke-linecap="round"/>`,
  // Gale Force: three gusts.
  `<g fill="none" stroke="#fff" stroke-width="16" stroke-linecap="round">
    <path d="M80 140 H230 a28 28 0 1 0 -28 -28"/><path d="M80 190 H280"/><path d="M80 240 H220"/>
  </g>`,
  // Lowflyers: a chevron skimming a line.
  `<path d="M90 150 L180 200 L270 150" fill="none" stroke="#fff" stroke-width="20" stroke-linejoin="round" stroke-linecap="round"/>
   <path d="M80 240 H280" stroke="#fff" stroke-width="12" stroke-linecap="round"/>`,
  // Night Owls: an owl's eyes.
  `<circle cx="135" cy="175" r="48" fill="#fff"/><circle cx="225" cy="175" r="48" fill="#fff"/>
   <circle cx="135" cy="175" r="20" fill="#1b1f2a"/><circle cx="225" cy="175" r="20" fill="#1b1f2a"/>
   <path d="M168 225 L180 248 L192 225 Z" fill="#f9c74f"/>`,
];

const teamLogoSvg = ({ name, color }, i) => `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360" viewBox="0 0 360 360">
  <path d="M180 18 L330 70 V180 C330 270 260 320 180 344 C100 320 30 270 30 180 V70 Z" fill="${color}"/>
  ${TEAM_MARKS[i]}
  <text x="180" y="300" text-anchor="middle" ${FONT} font-size="${name.length > 12 ? 30 : 36}" fill="#ffffff">${name.toUpperCase()}</text>
</svg>`;

async function shoot(page, svg, file, { clear }) {
  await page.setContent(`<body style="margin:0;background:transparent">${svg}</body>`);
  await page.locator("svg").screenshot({ path: file, omitBackground: clear });
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(ON_LIGHT_DIR, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const { file, svg, accent, accentOnLight } of LOGOS) {
    await shoot(page, svg({ ink: INK.dark, accent }), path.join(OUT_DIR, `${file}.png`), { clear: true });
    await shoot(page, svg({ ink: INK.light, accent: accentOnLight }), path.join(ON_LIGHT_DIR, `${file}.png`), { clear: true });
  }
  for (const [i, team] of TEAMS.entries()) await shoot(page, teamLogoSvg(team, i), path.join(OUT_DIR, team.logo), { clear: true });
  await browser.close();
  // The names the demo gives each file, read by routes/demo.js.
  const entry = ({ file, name }) => ({ file: `${file}.png`, name });
  const manifest = { logo: entry(LOGOS[0]), sponsors: LOGOS.slice(1).map(entry) };
  fs.writeFileSync(path.join(OUT_DIR, "logos.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Wrote ${LOGOS.length + TEAMS.length} logos`);
}

main();
