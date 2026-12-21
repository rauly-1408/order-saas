"use client";

import { useState } from "react";
import {
  CSV_SEPARATORS, CUSTOMER_COLUMNS, MAX_CSV_BYTES, readCustomerCsv, suggestCustomerColumns,
  type ColumnMapping, type CsvSeparator, type CustomerColumn,
} from "@/app/lib/customerCsv";

type Result = {
  total: number;
  eligible: number;
  inserted: number;
  duplicates: number;
  invalid: number;
  issues: { line: number; reason: string }[];
};

const control = "min-h-11 w-full rounded-xl border border-black/10 bg-[var(--p-surface)] px-3 py-2 text-sm";
const primary = "min-h-11 rounded-xl bg-[var(--p-brand)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const secondary = "min-h-11 rounded-xl bg-black/[0.05] px-4 py-2 text-sm font-semibold disabled:opacity-50";

export default function ImportarClientes({ api, onImported }: { api: string; onImported: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [csv, setCsv] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [separator, setSeparator] = useState<CsvSeparator>(",");
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [countryCode, setCountryCode] = useState("");
  const [preview, setPreview] = useState<Result | null>(null);
  const [completed, setCompleted] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function readHeaders(text: string, chosen?: CsvSeparator) {
    setHeaders([]);
    setMapping({});
    setPreview(null);
    setCompleted(null);
    setError("");
    try {
      const parsed = readCustomerCsv(text, chosen);
      setHeaders(parsed.headers);
      setMapping(suggestCustomerColumns(parsed.headers));
      setSeparator(parsed.separator);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudo leer el CSV");
    }
  }

  async function pickFile(next: File | null) {
    setFile(null);
    setCsv("");
    setHeaders([]);
    setMapping({});
    setPreview(null);
    setCompleted(null);
    setError("");
    if (!next) return;
    if (!next.size || next.size > MAX_CSV_BYTES) {
      setError("Selecciona un CSV de hasta 1 MB");
      return;
    }
    setBusy(true);
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await next.arrayBuffer());
      setFile(next);
      setCsv(text);
      readHeaders(text);
    } catch {
      setError("Guarda el archivo como CSV UTF-8 y vuelve a subirlo");
    } finally {
      setBusy(false);
    }
  }

  async function submit(mode: "preview" | "commit") {
    if (!file || busy || (mode === "commit" && !preview)) return;
    setError("");
    setBusy(true);
    try {
      const body = new FormData();
      body.set("file", file);
      body.set("mapping", JSON.stringify(mapping));
      body.set("separator", separator);
      body.set("countryCode", countryCode);
      body.set("mode", mode);
      const response = await fetch(`${api}/customers/import`, { method: "POST", body });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "No se pudo procesar el archivo");
      if (mode === "preview") {
        setPreview(result);
      } else {
        setPreview(null);
        setCompleted(result);
        await onImported();
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudo procesar el archivo");
    } finally {
      setBusy(false);
    }
  }

  const result = completed ?? preview;

  return (
    <section className="mb-5">
      <button type="button" className={secondary} aria-expanded={open} aria-controls="customer-csv-import" disabled={busy}
        onClick={() => setOpen(!open)}>
        {open ? "Cerrar importador" : "Importar clientes CSV"}
      </button>
      {open && (
        <div id="customer-csv-import" className="mt-3 space-y-4 rounded-2xl bg-[var(--p-surface)] p-4 shadow-sm sm:p-5" aria-busy={busy}>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="grid content-start gap-1 text-sm font-medium">
              Archivo CSV UTF-8
              <input type="file" accept=".csv,text/csv,.tsv" className={control} disabled={busy}
                onChange={(event) => void pickFile(event.target.files?.[0] ?? null)} />
            </label>
            <label className="grid content-start gap-1 text-sm font-medium">
              Separador
              <select value={separator} className={control} disabled={!file || busy} onChange={(event) => {
                const chosen = event.target.value as CsvSeparator;
                setSeparator(chosen);
                readHeaders(csv, chosen);
              }}>
                {CSV_SEPARATORS.map((value, index) => <option key={value} value={value}>{["Coma", "Punto y coma", "Tabulación"][index]}</option>)}
              </select>
            </label>
            <label className="grid content-start gap-1 text-sm font-medium">
              Prefijo de país para detectar duplicados
              <input type="text" inputMode="tel" maxLength={4} placeholder="Opcional, p. ej. +34"
                className={control} value={countryCode} disabled={busy} onChange={(event) => {
                  setCountryCode(event.target.value);
                  setPreview(null);
                  setCompleted(null);
                }} />
            </label>
          </div>

          {headers.length > 0 && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(Object.keys(CUSTOMER_COLUMNS) as CustomerColumn[]).map((field) => (
                  <label key={field} className="grid content-start gap-1 text-sm font-medium">
                    {CUSTOMER_COLUMNS[field][0]}{field === "phone" ? " · obligatorio" : ""}
                    <select className={control} value={mapping[field] ?? ""} disabled={busy} onChange={(event) => {
                      const value = event.target.value;
                      setMapping({ ...mapping, [field]: value === "" ? undefined : Number(value) });
                      setPreview(null);
                      setCompleted(null);
                    }}>
                      <option value="">Sin asignar</option>
                      {headers.map((header, index) => (
                        <option key={index} value={index} disabled={Object.entries(mapping).some(([key, column]) => key !== field && column === index)}>
                          {header || `Columna ${index + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" className={secondary} disabled={busy || mapping.phone === undefined}
                  onClick={() => void submit("preview")}>Revisar CSV</button>
                {preview && <button type="button" className={primary} disabled={busy || !preview.eligible}
                  onClick={() => void submit("commit")}>Importar {preview.eligible} clientes</button>}
              </div>
            </>
          )}

          {busy && <p role="status" className="text-sm text-[var(--p-muted)]">Procesando…</p>}
          {error && <p role="alert" className="text-sm text-[var(--p-accent)]">{error}</p>}
          {result && (
            <div className="space-y-2 rounded-xl bg-black/[0.04] p-3 text-sm">
              <p role="status">{result.total} filas · {completed ? `${result.inserted} importados` : `${result.eligible} listos para importar`} · {result.duplicates} duplicados · {result.invalid} inválidos</p>
              {result.issues.length > 0 && (
                <details>
                  <summary className="cursor-pointer">Ver incidencias por línea</summary>
                  <ul className="mt-2 max-h-56 list-disc overflow-auto pl-5">
                    {result.issues.map(({ line, reason }, index) => <li key={index}>Línea {line}. {reason}</li>)}
                  </ul>
                </details>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
