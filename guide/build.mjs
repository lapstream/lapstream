import { fileURLToPath } from "node:url";
import { build } from "vitepress";

// Builds the guide (into frontend/dist/guide, .vitepress/config.mjs). Through this script rather
// than `vitepress build`, to work round a VitePress bug on Windows: run from a folder whose drive
// letter is lower case ("c:\...", as VS Code's terminal and `npm --prefix` give it), it fails while
// rendering pages ("Cannot read properties of undefined (reading 'imports')"), as the paths it
// compares differ in the letter's case. Upper-casing it, here and in the working folder, avoids that.
const root = fileURLToPath(new URL(".", import.meta.url)).replace(/^[a-z]:/, (drive) => drive.toUpperCase());
process.chdir(root);
await build(root);
