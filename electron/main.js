// main.js
const os = require("os");
const fs = require("fs");
const { app, BrowserWindow, ipcMain, shell } = require("electron");
const path = require("path");
const { spawn } = require("child_process");

// The name on the window's message boxes. The data folder is pinned first, as it would follow the name.
app.setPath("userData", app.getPath("userData"));
app.setName("Lapstream");

let mainWindow;
let backendProcess = null;
const logPath = path.join(app.getPath("userData"), "lapstream.log");

function logLine(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  try {
    fs.appendFileSync(logPath, line);
  } catch (_) {
    // ignore write errors
  }
  console.log(line.trim());
}

const isDev = !app.isPackaged;
// In dev, app.getVersion() answers Electron's own version: this package carries none, and only
// the packaged app has the root's written in (electron-builder.js).
const appVersion = isDev ? require("../package.json").version : app.getVersion();
const localIp = getLocalIp(); // your IPC also returns it
const FRONTEND_PORT = 3000;
const SERVER_PORT = 3001;

let resolvedDbPath = null;
function ensureDbPath() {
  if (resolvedDbPath) return resolvedDbPath;

  const baseDir = isDev
    ? path.join(__dirname, "../data")
    : path.join(app.getPath("userData"), "data");

  fs.mkdirSync(baseDir, { recursive: true });
  resolvedDbPath = path.join(baseDir, "db.sqlite");
  return resolvedDbPath;
}

// The backend's settings file. Packaged, it sits beside the database in the user's data
// folder: left to the server's default it would be the copy shipped in the install folder,
// which every upgrade replaces. A first run starts from the defaults. In dev the server keeps
// the repo's server/config.json.
function settingsEnv() {
  return isDev ? {} : { SETTINGS_PATH: path.join(path.dirname(ensureDbPath()), "config.json") };
}

function getLocalIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === "IPv4" && !net.internal) {
        return net.address;
      }
    }
  }
  return "localhost";
}

// How often the server may be started again after stopping by itself: one that keeps crashing as it
// starts would do so for ever.
const MAX_RESTARTS = 3;
const RESTARTS_WITHIN_MS = 60000;
let restartedAtMs = [];

let nextProcess = null;
let nextStopRequested = false;
// The Node that runs the server and the UI's server. In dev, the system Node, which
// server/node_modules is installed for; packaged, Electron's own, which the staged server's
// better-sqlite3 is rebuilt for (scripts/stageServer.js). BACKEND_NODE overrides either.
const configuredNodeBin = process.env.BACKEND_NODE;
let nodeBin = isDev ? "node" : process.execPath;
if (configuredNodeBin && fs.existsSync(configuredNodeBin)) nodeBin = configuredNodeBin;
const useElectronNode = nodeBin === process.execPath;

function sendBackendMessage(msg) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("backend-message", msg);
}

// Lines the server prints (server/index.js, server/routes/auth.js, server/bin/resetAdmin.js):
// the one-time code that sets the admin password, and that it has been set. Only this window
// and the server's console show the code, so only someone at this machine can use it.
const SETUP_CODE_LINE = /Admin set-up code: ([A-Z0-9]{4}-[A-Z0-9]{4})/;
const SETUP_DONE_LINE = /Admin password set/;

// The line the server prints before it stops because it can't use the database (server/index.js),
// such as one from a newer version. Starting it again would only end the same way.
const DATABASE_REFUSED_LINE = /^Can't open the database: (.+)$/m;

// Passes the admin set-up code, or the news that it has been used, to the window.
function noticeAdminSetup(text) {
  const code = SETUP_CODE_LINE.exec(text)?.[1];
  if (code) sendBackendMessage({ type: "setupCode", code });
  if (SETUP_DONE_LINE.test(text)) sendBackendMessage({ type: "setupDone" });
}

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const net = require("net");
    const tester = net
      .createServer()
      .once("error", () => resolve(false))
      .once("listening", () => {
        tester
          .once("close", () => resolve(true))
          .close();
      })
      .listen(port);
  });
}

function startFrontend() {
  return new Promise((resolve) => {
    if (nextProcess) return resolve({ success: true });

    let cmd = null;
    let error = null;
    let cwd = null;
    const env = {
      ...process.env,
      APP_ROLE: "combined",
      DB_PATH: ensureDbPath(),
      ...(useElectronNode ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
    };

    if (isDev) {
      // Dev: Vite's own dev server, same as the root "npm run dev" script.
      const frontendPath = path.join(__dirname, "../frontend");
      const viteBin = path.join(frontendPath, "node_modules", "vite", "bin", "vite.js");
      if (!fs.existsSync(viteBin)) {
        error = "Vite runtime not found. Install frontend dependencies before running dev.";
      } else {
        cmd = [viteBin, "--port", String(FRONTEND_PORT), "--strictPort"];
        cwd = frontendPath;
      }
    } else {
      // Prod: the built SPA has no server of its own (unlike Next's old standalone
      // server.js) — serve it via the Express static server, from the same packaged
      // server/ location the backend process (startRole) already spawns from.
      const serverEntry = path.join(process.resourcesPath, "app.asar.unpacked", "server", "staticServer.js");
      if (!fs.existsSync(serverEntry)) {
        error = "Frontend static server not found in the packaged app.";
      } else {
        cmd = [serverEntry];
        cwd = path.dirname(serverEntry);
        env.FRONTEND_PORT = String(FRONTEND_PORT);
        env.FRONTEND_DIST = path.join(process.resourcesPath, "frontend-dist");
      }
    }

    if (error) {
      sendBackendMessage({ type: "error", error: { message: error } });
      return resolve({ success: false, error });
    }

    nextStopRequested = false;
    nextProcess = spawn(nodeBin, cmd, {
      cwd,
      stdio: "inherit",
      env,
    });

    nextProcess.once("error", (error) => {
      nextProcess = null;
      resolve({ success: false, error: error.message });
    });

    nextProcess.once("exit", (code) => {
      const stopped = nextStopRequested || code === 0;
      if (!stopped) {
        sendBackendMessage({
          type: "error",
          error: { message: "Frontend process exited unexpectedly." },
        });
      }
      nextStopRequested = false;
      nextProcess = null;
    });

    resolve({ success: true });
  });
}

function killProcessTree(child) {
  return new Promise((resolve) => {
    if (!child || typeof child.pid !== "number") return resolve();
    const pid = child.pid;
    if (process.platform === "win32") {
      const killer = spawn("taskkill", ["/pid", pid.toString(), "/t", "/f"]);
      killer.on("close", () => resolve());
      killer.on("error", () => resolve());
    } else {
      try {
        process.kill(-pid);
      } catch (_) {
        try {
          child.kill("SIGTERM");
        } catch (_) {
          // ignore
        }
      }
      resolve();
    }
  });
}

async function stopProcesses() {
  const errors = [];

  if (backendProcess) {
    // Let go of first, which tells its exit from a crash (startBackend).
    const stopping = backendProcess;
    backendProcess = null;
    try {
      await killProcessTree(stopping);
    } catch (error) {
      errors.push(error.message);
    }
  }

  if (nextProcess) {
    nextStopRequested = true;
    try {
      await killProcessTree(nextProcess);
    } catch (error) {
      errors.push(error.message);
    } finally {
      nextProcess = null;
    }
  }

  return errors;
}

// Linux can't show an .ico as a window's icon.
const windowIcon = process.platform === "win32" ? "lapstream-icon.ico" : "lapstream-icon-512.png";

// Opens a web address in the browser. Anything else is left alone, as the address of a program would run it.
async function openInBrowser(url) {
  const { protocol } = URL.canParse(url) ? new URL(url) : {};
  if (protocol === "http:" || protocol === "https:") await shell.openExternal(url);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    icon: path.join(__dirname, "assets", windowIcon),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // This window can start the server and reset the admin password, so no other page is shown in it. A
  // middle click on a link asks for a new window.
  mainWindow.webContents.on("will-navigate", (event) => event.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openInBrowser(url);
    return { action: "deny" };
  });

  mainWindow.loadFile(path.join(__dirname, "index.html"));

  mainWindow.on("closed", () => {
    mainWindow = null;
    stopProcesses();
  });
}

app.whenReady().then(async () => {
  logLine(`Lapstream ${appVersion} started`);
  createWindow();
});

ipcMain.handle("get-app-version", () => appVersion);

ipcMain.handle("get-local-ip", () => {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === "IPv4" && !net.internal) {
        return net.address;
      }
    }
  }
  return "localhost";
});

ipcMain.handle("open-external", (_event, url) => openInBrowser(url));

async function startRole(ingestSettings) {
  if (backendProcess) return { success: false, error: "Server already running" };

  const portAvailable = await isPortAvailable(SERVER_PORT);
  if (!portAvailable) {
    return {
      success: false,
      error: `Port ${SERVER_PORT} is already in use. Stop the running server before starting a new one.`,
    };
  }

  const frontendPortAvailable = await isPortAvailable(FRONTEND_PORT);
  if (!frontendPortAvailable) {
    return {
      success: false,
      error: `Port ${FRONTEND_PORT} is already in use. Stop the running frontend service before starting a new one.`,
    };
  }

  const frontendResult = await startFrontend();
  if (!frontendResult.success) return frontendResult;

  restartedAtMs = [];
  startBackend(ingestSettings);
  return { success: true };
}

// Starts the server. If it stops by itself it is started again, told so (APP_RESTARTED), which has
// its timing carry on without waiting for Start (server/services/settings.js, settingsAtStart).
function startBackend(ingestSettings, { restarted = false } = {}) {
  const serverEntry = isDev
    ? path.join(__dirname, "../server/index.js")
    : path.join(process.resourcesPath, "app.asar.unpacked", "server", "index.js");

  const env = {
    ...process.env,
    APP_ROLE: "combined",
    DB_PATH: ensureDbPath(),
    ...settingsEnv(),
    LOG_PATH: logPath,
    ...(restarted ? { APP_RESTARTED: "1" } : {}),
    ...(useElectronNode ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
  };
  if (ingestSettings && ingestSettings.source) {
    env.SOURCE = ingestSettings.source;
  }

  const child = spawn(nodeBin, [serverEntry], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
    shell: false,
  });
  backendProcess = child;
  let databaseRefused = null;

  child.stdout.on("data", (data) => {
    logLine(`backend stdout: ${data.toString().trim()}`);
    noticeAdminSetup(data.toString());
  });

  child.stderr.on("data", (data) => {
    logLine(`backend stderr: ${data.toString().trim()}`);
    databaseRefused ??= DATABASE_REFUSED_LINE.exec(data.toString())?.[1] ?? null;
  });

  child.on("exit", (code, signal) => {
    logLine(`backend exited code=${code} signal=${signal}`);
    if (backendProcess !== child) return;
    backendProcess = null;
    if (databaseRefused) {
      stopProcesses();
      sendBackendMessage({ type: "serverStopped", reason: databaseRefused });
      return;
    }
    restartBackend(ingestSettings);
  });

  child.on("error", (err) => {
    logLine(`backend spawn error: ${err.message || err}`);
    sendBackendMessage({
      type: "error",
      error: { message: err.message },
    });
  });
}

// Starts the server again after it stopped by itself, or, after MAX_RESTARTS in
// RESTARTS_WITHIN_MS, stops the rest of the app's processes and says so in the window.
function restartBackend(ingestSettings) {
  const now = Date.now();
  restartedAtMs = restartedAtMs.filter((atMs) => now - atMs < RESTARTS_WITHIN_MS);
  if (restartedAtMs.length >= MAX_RESTARTS) {
    logLine("backend keeps stopping: not started again");
    stopProcesses();
    sendBackendMessage({ type: "serverStopped", logPath });
    return;
  }
  restartedAtMs.push(now);
  logLine("backend stopped by itself: starting it again");
  startBackend(ingestSettings, { restarted: true });
  sendBackendMessage({ type: "serverRestarted", atMs: now });
}

ipcMain.handle("start-server", async (_event, ingestSettings = null) => {
  return startRole(ingestSettings);
});

// Clears the admin password and answers with a new set-up code, by running the server's own
// reset script on this machine's database. Works with the server running or stopped.
ipcMain.handle("reset-admin", () => {
  const script = isDev
    ? path.join(__dirname, "../server/bin/resetAdmin.js")
    : path.join(process.resourcesPath, "app.asar.unpacked", "server", "bin", "resetAdmin.js");
  return new Promise((resolve) => {
    const child = spawn(nodeBin, [script], {
      env: { ...process.env, DB_PATH: ensureDbPath(), ...(useElectronNode ? { ELECTRON_RUN_AS_NODE: "1" } : {}) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (data) => (out += data));
    child.stderr.on("data", (data) => (err += data));
    child.once("error", (error) => resolve({ success: false, error: error.message }));
    child.once("close", () => {
      const code = SETUP_CODE_LINE.exec(out)?.[1];
      logLine(`reset admin password: ${code ? "new set-up code issued" : err.trim() || "no code printed"}`);
      resolve(code ? { success: true, code } : { success: false, error: err.trim() || "The reset printed no set-up code" });
    });
  });
});

// --- Stop server IPC ---
ipcMain.handle("stop-server", async () => {
  const errors = await stopProcesses();
  return errors.length
    ? { success: false, error: errors.join("; ") }
    : { success: true };
});

app.on("window-all-closed", () => {
  stopProcesses().finally(() => {
    if (process.platform !== "darwin") app.quit();
  });
});

app.on("before-quit", () => {
  stopProcesses();
});
