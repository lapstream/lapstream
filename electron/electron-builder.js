"use strict";

// electron-builder's configuration, found by its name. A file rather than package.json's
// "build" key so the installer can take the app's one version from the root package.json;
// this package carries none of its own.
module.exports = {
  appId: "org.lapstream.app",
  productName: "Lapstream",
  directories: {
    output: "dist",
  },
  files: ["**/*", "!tests/**", "!scripts/**", "!staging/**", "!notices/**", "!nsis/**", "!electron-builder.js"],
  extraResources: [
    {
      from: "staging/server",
      to: "app.asar.unpacked/server",
    },
    // Its own entry: electron-builder 26 drops a node_modules at the root of a `from`, whatever
    // the filter (createFilter in app-builder-lib's util/filter.js).
    {
      from: "staging/server/node_modules",
      to: "app.asar.unpacked/server/node_modules",
    },
    {
      from: "../frontend/dist",
      to: "frontend-dist",
    },
    // The launcher's palette and fonts, which index.html links from ../frontend: here they sit
    // the same way beside app.asar, in resources/frontend.
    {
      from: "../frontend/styles/tokens.css",
      to: "frontend/styles/tokens.css",
    },
    {
      from: "../frontend/node_modules/@fontsource",
      to: "frontend/node_modules/@fontsource",
      filter: ["*/*.css", "*/files/*-normal.woff2"],
    },
    {
      from: "notices/THIRD_PARTY_NOTICES.txt",
      to: "THIRD_PARTY_NOTICES.txt",
    },
    {
      from: "../LICENSE",
      to: "LICENSE.txt",
    },
    // The copyright, the "or later" grant and the licence's additional terms (section 7).
    {
      from: "../NOTICE.md",
      to: "NOTICE.txt",
    },
    // The user guide's own licence, CC BY 4.0; the guide itself ships in frontend-dist/guide.
    {
      from: "../guide/LICENSE",
      to: "GUIDE_LICENSE.txt",
    },
  ],
  // Written into the packaged app's package.json, where app.getVersion() reads the version.
  extraMetadata: {
    version: require("../package.json").version,
    env: {
      NODE_ENV: "production",
    },
    main: "main.js",
    desktopName: "lapstream.desktop",
  },
  win: {
    target: "nsis",
    icon: "assets/lapstream-icon.ico",
  },
  linux: {
    target: "AppImage",
    icon: "assets/lapstream-icon-512.png",
    // Left out, it would be this package's name, lapstream-electron.
    executableName: "lapstream",
    category: "Utility",
    // Names the menu entry after desktopName (below), so the desktop matches the window to it.
    syncDesktopName: true,
  },
  // The AppImage runtime that carries its own FUSE: the builder's default needs FUSE 2, which
  // newer distributions don't install.
  toolsets: {
    appimage: "1.0.3",
  },
  nsis: {
    license: "../LICENSE",
    include: "nsis/installer.nsh",
  },
};
