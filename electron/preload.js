// electron/preload.js
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  startServer: (settings) => ipcRenderer.invoke("start-server", settings),
  stopServer: () => ipcRenderer.invoke("stop-server"),
  resetAdmin: () => ipcRenderer.invoke("reset-admin"),

  onBackendMessage: (callback) => {
    ipcRenderer.on("backend-message", (_event, msg) => callback(msg));
  },

  getAppVersion: () => ipcRenderer.invoke("get-app-version"),
  getLocalIP: () => ipcRenderer.invoke("get-local-ip"),
  openExternal: (url) => ipcRenderer.invoke("open-external", url),
});
