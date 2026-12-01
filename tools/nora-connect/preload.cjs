const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("nora", {
  configure: (token, store) => ipcRenderer.invoke("configure", token, store),
});
