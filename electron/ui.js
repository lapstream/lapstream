// ui.js
const urlBox = document.getElementById("urlBox");
const localLink = document.getElementById("localLink");
const urlLink = document.getElementById("urlLink");
const startButton = document.getElementById("start");
const setupControls = document.getElementById("setupControls");
const runningActions = document.getElementById("runningActions");
const stopButton = document.getElementById("stop");
const statusBox = document.getElementById("statusBox");
const modeLabel = document.getElementById("modeLabel");
const setupBox = document.getElementById("setupBox");
const setupCode = document.getElementById("setupCode");
const restartNote = document.getElementById("restartNote");
const resetAdminButton = document.getElementById("resetAdmin");

// Shows the code that sets the admin password, or hides it (no code) once it has been used.
function showSetupCode(code) {
  setupCode.innerText = code || "";
  setupBox.style.display = code ? "block" : "none";
}

resetAdminButton.onclick = async () => {
  const sure = confirm(
    "Reset the admin password?\n\nEveryone signed in as admin is signed out, and a new set-up code appears here for setting another."
  );
  if (!sure) return;
  const result = await window.electronAPI.resetAdmin();
  if (!result || !result.success) {
    showError(result?.error || "Unable to reset the admin password.");
    return;
  }
  showSetupCode(result.code);
};

function showError(message) {
  if (!message) return;
  alert(message);
}

function setServerRunning(isRunning) {
  setupControls.style.display = isRunning ? "none" : "flex";
  runningActions.style.display = isRunning ? "flex" : "none";

  if (!isRunning) {
    urlBox.style.display = "none";
    localLink.innerText = "";
    localLink.href = "#";
    urlLink.innerText = "";
    urlLink.href = "#";
    statusBox.style.display = "none";
    restartNote.style.display = "none";
    if (modeLabel) modeLabel.innerText = "idle";
  }
}

async function startRole() {
  const startResult = await window.electronAPI.startServer();
  if (!startResult || !startResult.success) {
    showError(startResult?.error || "Unable to start the server.");
    return;
  }
  const ip = await window.electronAPI.getLocalIP();
  const localUrl = "http://localhost:3000";
  const networkUrl = `http://${ip}:3000`;
  showDashboardLink(localUrl, networkUrl);
  if (modeLabel) modeLabel.innerText = "combined";
  setServerRunning(true);
}

startButton.onclick = () => startRole();

window.electronAPI.getAppVersion().then((version) => {
  document.getElementById("appVersion").innerText = `Version ${version} · by Karl Payne and contributors`;
});

function setUpLink(linkEl, url) {
  linkEl.innerText = url;
  linkEl.href = url;
  linkEl.onclick = (event) => {
    event.preventDefault();
    window.electronAPI.openExternal(url);
  };
}

function showDashboardLink(localUrl, url) {
  setUpLink(localLink, localUrl);
  setUpLink(urlLink, url);
  urlBox.style.display = "block";
}

stopButton.onclick = async () => {
  const stopResult = await window.electronAPI.stopServer();
  if (stopResult && stopResult.success) {
    setServerRunning(false);
  }
};

window.electronAPI.onBackendMessage((msg) => {
  if (msg.type === "error") {
    showError(msg.error.message);
  }
  if (msg.type === "serverRestarted") {
    restartNote.innerText = `The server stopped unexpectedly at ${new Date(msg.atMs).toLocaleTimeString()} and was started again. A race under way carries on.`;
    restartNote.style.display = "block";
  }
  if (msg.type === "serverStopped") {
    setServerRunning(false);
    showError(msg.reason ?? `The server keeps stopping, so it hasn't been started again. Click Start to try once more. What it said is in ${msg.logPath}`);
  }
  if (msg.type === "setupCode") showSetupCode(msg.code);
  if (msg.type === "setupDone") showSetupCode(null);
  if (msg.status) {
    document.getElementById("statusBox").style.display = "block";
    document.getElementById("statusText").innerText = msg.status.isActive
      ? "Active"
      : "Stale";

    document.getElementById("statusTime").innerText =
      msg.status.lastUpdateDisplay;
    if (modeLabel && msg.status.mode) {
      modeLabel.innerText = msg.status.mode;
    }
  }
});
