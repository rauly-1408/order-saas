#!/usr/bin/env node
// Agente de impresión: corre dentro del local, pregunta a la app cada 2 s si
// hay comandas o tickets pendientes y los manda a la impresora por la red
// (puerto 9100, ESC/POS). Sin dependencias: Node 18 o superior.
//
//   node agent.js --url https://order-saas-delta.vercel.app --token XXXX [--store ID]
//   Mejor con variables de entorno (así el token no queda a la vista en la
//   lista de procesos): ORDER_SAAS_URL, ORDER_SAAS_PRINT_TOKEN, ORDER_SAAS_STORE
//
// Ver tools/print-agent/README.md y docs/IMPRESION.md

/* eslint-disable @typescript-eslint/no-require-imports -- programa Node suelto, sin compilar */
const net = require("net");
const { execFile } = require("node:child_process");

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const URL_BASE = (arg("url") || process.env.ORDER_SAAS_URL || "").replace(/\/+$/, "");
const TOKEN = arg("token") || process.env.ORDER_SAAS_PRINT_TOKEN || "";
const EVERY_MS = Number(arg("every") || process.env.ORDER_SAAS_PRINT_EVERY || 2000);
const STORE = arg("store") || process.env.ORDER_SAAS_STORE || "";

if (!URL_BASE || !TOKEN) {
  console.error("Falta la dirección de la app o el token. Ejemplo:\n  node agent.js --url https://order-saas-delta.vercel.app --token XXXX");
  process.exit(1);
}
// Solo por conexión segura (https), salvo pruebas en el propio ordenador.
if (!/^https:\/\//.test(URL_BASE) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(URL_BASE)) {
  console.error("La dirección de la app tiene que empezar por https://");
  process.exit(1);
}
if (typeof fetch !== "function") {
  console.error("Hace falta Node 18 o superior (este tiene " + process.version + ").");
  process.exit(1);
}

const log = (...m) => console.log(new Date().toLocaleTimeString("es-ES"), ...m);

// Solo impresoras de la red del local (IPv4 privada, puertos 9100–9109): el
// agente no conecta con nada más aunque se lo pidan.
function isPrinterAddress(host, port) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(host));
  if (!m || m.slice(1).some((x) => Number(x) > 255)) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const priv = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  return priv && Number.isInteger(port) && port >= 9100 && port <= 9109;
}

// Manda los bytes a la impresora y espera a que acepte la conexión y los datos.
function sendToPrinter(host, port, data) {
  if (!isPrinterAddress(host, port)) return Promise.reject(new Error("Dirección de impresora no permitida"));
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (err) => {
      if (done) return;
      done = true;
      socket.destroy();
      if (err) reject(err);
      else resolve();
    };
    socket.setTimeout(8000);
    socket.on("timeout", () => finish(new Error("La impresora no responde (tiempo agotado)")));
    socket.on("error", (e) => finish(new Error(e.code === "ECONNREFUSED" ? "La impresora rechaza la conexión" : e.code === "EHOSTUNREACH" || e.code === "ENETUNREACH" ? "No se llega a la impresora (¿misma red?)" : e.message)));
    socket.connect(port, host, () => {
      socket.write(data, (e) => {
        if (e) return finish(e);
        // Pequeña espera para que la impresora vacíe el búfer antes de cerrar.
        setTimeout(() => socket.end(() => finish()), 300);
      });
    });
  });
}

// The server supplies a queue label. Resolve it only against local USB printers.
const RAW_USB_SCRIPT = `
$ErrorActionPreference = 'Stop'
try {
  $name = [Console]::ReadLine()
  $bytes = [Convert]::FromBase64String([Console]::ReadLine())
  $printer = Get-CimInstance Win32_Printer | Where-Object {
    $_.Name -eq $name -and $_.Local -and -not $_.Network -and $_.PortName -match '^USB[0-9]+$'
  } | Select-Object -First 1
  if (!$printer) { throw 'No se encuentra una impresora USB local con ese nombre' }
  Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class NorappRawPrinter {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private class Document {
        public string Name = "NORAPP";
        public string Output = null;
        public string Type = "RAW";
    }

    [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool OpenPrinter(string name, out IntPtr printer, IntPtr defaults);
    [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern int StartDocPrinter(IntPtr printer, int level, [In] Document doc);
    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool WritePrinter(IntPtr printer, byte[] bytes, int count, out int written);
    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool EndDocPrinter(IntPtr printer);
    [DllImport("winspool.drv")]
    private static extern bool AbortPrinter(IntPtr printer);
    [DllImport("winspool.drv")]
    private static extern bool ClosePrinter(IntPtr printer);

    public static void Send(string name, byte[] bytes) {
        IntPtr printer;
        if (!OpenPrinter(name, out printer, IntPtr.Zero)) throw new Win32Exception();
        try {
            if (StartDocPrinter(printer, 1, new Document()) == 0) throw new Win32Exception();
            try {
                int written;
                if (!WritePrinter(printer, bytes, bytes.Length, out written)) throw new Win32Exception();
                if (written != bytes.Length) throw new InvalidOperationException("Escritura incompleta");
                if (!EndDocPrinter(printer)) throw new Win32Exception();
            } catch {
                AbortPrinter(printer);
                throw;
            }
        } finally {
            ClosePrinter(printer);
        }
    }
}
'@
  [NorappRawPrinter]::Send($printer.Name, $bytes)
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
`;

function sendToUsbPrinter(name, data) {
  if (process.platform !== "win32" || !/^[a-z0-9][a-z0-9 _().-]{0,79}$/i.test(name)) {
    return Promise.reject(new Error("Cola USB de Windows no válida"));
  }
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.ORDER_SAAS_PRINT_TOKEN;
    const script = Buffer.from(RAW_USB_SCRIPT, "utf16le").toString("base64");
    const child = execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", script], {
      env,
      windowsHide: true,
      timeout: 30000,
    }, (error, _stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || "Windows no pudo enviar el ticket a la cola USB"));
      else resolve();
    });
    child.stdin.on("error", () => {}); // execFile informa de un proceso que terminó antes de leer.
    child.stdin.end(name + "\n" + data.toString("base64") + "\n");
  });
}

async function api(path, init) {
  const res = await fetch(URL_BASE + path, { signal: AbortSignal.timeout(15000), ...init, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", ...(init && init.headers) } });
  if (res.status === 401) throw new Error("Token no válido: cópialo de nuevo desde Configuración → Impresoras");
  if (!res.ok) throw new Error(`La app respondió ${res.status}`);
  return res.json();
}

let lastError = "";
let idleSince = Date.now();
let running = false;
const confirmations = new Map();

async function confirm(jobId, result) {
  await api("/api/print/jobs", { method: "POST", body: JSON.stringify({ id: jobId, ...result }) });
  confirmations.delete(jobId);
}

async function tick() {
  if (running) return;
  running = true;
  try {
    // Si cayó la conexión tras enviar la comanda, reintenta confirmar el
    // mismo trabajo antes de pedir más. Volver a enviarla duplicaría el papel.
    for (const [id, result] of confirmations) await confirm(id, result);
    const params = new URLSearchParams();
    if (STORE) params.set("store", STORE);
    if (process.platform === "win32") params.set("usb", "1");
    const { jobs } = await api(`/api/print/jobs?${params}`);
    if (lastError) {
      log("Conectado de nuevo a la app.");
      lastError = "";
    }
    if (jobs.length) idleSince = Date.now();
    for (const job of jobs) {
      const data = Buffer.from(job.data, "base64");
      let result;
      try {
        if (job.port === 0) await sendToUsbPrinter(job.host, data);
        else await sendToPrinter(job.host, job.port, data);
        result = { ok: true, attempt: job.attempts };
        log(`Enviado ${job.kind} a ${job.host}`);
      } catch (e) {
        result = { ok: false, error: e.message, attempt: job.attempts };
        log(`Error en ${job.host}: ${e.message} (intento ${job.attempts + 1} de 5)`);
      }
      confirmations.set(job.id, result);
      await confirm(job.id, result);
    }
  } catch (e) {
    if (e.message !== lastError) log("Sin conexión con la app:", e.message);
    lastError = e.message;
    idleSince = Date.now();
  } finally {
    running = false;
  }
}

log(`Agente de impresión en marcha → ${URL_BASE} (cada ${EVERY_MS / 1000} s). Ctrl+C para parar.`);
// Keep normal print latency; back off only when the server is unavailable.
const normalDelay = Number.isFinite(EVERY_MS) ? Math.max(1000, EVERY_MS) : 2000;
let failures = 0;
async function schedule() {
  await tick();
  failures = lastError ? Math.min(failures + 1, 6) : 0;
  const idleDelay = Date.now() - idleSince >= 30000 ? Math.max(normalDelay, 5000) : normalDelay;
  const delay = failures ? Math.max(normalDelay, Math.min(60000, normalDelay * 2 ** failures)) : idleDelay;
  setTimeout(schedule, delay + (failures ? Math.floor(Math.random() * 1000) : 0));
}
void schedule();
