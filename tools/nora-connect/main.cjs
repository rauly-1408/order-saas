const { app, BrowserWindow, ipcMain, safeStorage } = require("electron");
const { fork } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const origin = "https://order-saas-delta.vercel.app";
let worker;
let window;
let stopping = false;
let restart;

function configPath() {
  return path.join(app.getPath("userData"), "connection.enc");
}

function start() {
  if (stopping || worker || !fs.existsSync(configPath())) return;
  const { token, store } = JSON.parse(safeStorage.decryptString(fs.readFileSync(configPath())));
  worker = fork(path.join(process.resourcesPath, "agent.cjs"), [], {
    silent: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ORDER_SAAS_URL: origin,
      ORDER_SAAS_PRINT_TOKEN: token, ORDER_SAAS_STORE: store },
  });
  const child = worker;
  function recover() {
    if (worker !== child) return;
    worker = undefined;
    if (!stopping) restart = setTimeout(() => {
      try { start(); } catch { /* Reopen settings to repair local credentials. */ }
    }, 5000);
  }
  child.stdout.resume();
  child.stderr.resume();
  child.once("error", recover);
  child.once("exit", recover);
}

function show() {
  if (window) return window.focus();
  window = new BrowserWindow({ width: 540, height: 420, webPreferences: {
    preload: path.join(__dirname, "preload.cjs"), sandbox: true, contextIsolation: true,
    nodeIntegration: false,
  } });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", event => event.preventDefault());
  window.on("closed", () => { window = undefined; });
  void window.loadFile(path.join(__dirname, "index.html"));
}

ipcMain.handle("configure", (event, token, store) => {
  if (event.sender !== window?.webContents) throw new Error("Ventana no autorizada");
  if (typeof token !== "string" || !/^[\w-]{20,128}$/.test(token) ||
      typeof store !== "string" || !/^[\w-]{0,128}$/.test(store)) throw new Error("Datos de conexión inválidos");
  if (!safeStorage.isEncryptionAvailable() ||
      (process.platform === "linux" && safeStorage.getSelectedStorageBackend() === "basic_text")) {
    throw new Error("El sistema no ofrece un almacén seguro para la conexión.");
  }
  fs.mkdirSync(path.dirname(configPath()), { recursive: true, mode: 0o700 });
  const temp = configPath() + ".tmp";
  fs.writeFileSync(temp, safeStorage.encryptString(JSON.stringify({ token, store })), { mode: 0o600 });
  fs.renameSync(temp, configPath());
  clearTimeout(restart);
  if (worker) worker.kill();
  else start();
  if (process.platform !== "linux") app.setLoginItemSettings({ openAtLogin: true, args: ["--background"] });
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", show);
  app.on("activate", show);
  app.on("window-all-closed", () => { if (!worker && !fs.existsSync(configPath())) app.quit(); });
  app.on("before-quit", () => { stopping = true; clearTimeout(restart); worker?.kill(); });
  app.whenReady().then(() => {
    try { start(); } catch { return show(); }
    if (!process.argv.includes("--background") || !worker) show();
  });
}
