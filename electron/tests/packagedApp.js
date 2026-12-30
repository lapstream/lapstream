"use strict";

const path = require("node:path");

// Where the packaged build is, for its tests: `npm run dist` makes it, or
// `npm --prefix electron run dist -- --dir` without the installer or AppImage.
const [folder, exeName] = process.platform === "win32" ? ["win-unpacked", "Lapstream.exe"] : ["linux-unpacked", "lapstream"];
const unpacked = path.resolve(__dirname, "../dist", folder);

module.exports = { unpacked, exe: path.join(unpacked, exeName), resources: path.join(unpacked, "resources") };
