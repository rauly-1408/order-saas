"use client";

import { ArrowLeft, ChevronDown, Crop, Maximize2, RotateCcw, RotateCw } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MAX_IMAGE_SIDE, type MediaItem } from "@/app/lib/media";

const ratios = [
  { label: "Original", value: 0 },
  { label: "1:1", value: 1 },
  { label: "4:5", value: 4 / 5 },
  { label: "16:9", value: 16 / 9 },
];
const initial = { ratio: 0, turns: 0, zoom: 1, x: 50, y: 50, size: 0 };
const button = "p-press inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/15 px-3 text-sm font-medium disabled:opacity-50";

export default function ImageEditor({ image, details, references, actions, onClose, onSave }: {
  image: MediaItem;
  details: string;
  references: string[];
  actions: ReactNode;
  onClose: () => void;
  onSave: (file: File) => Promise<void>;
}) {
  const [settings, setSettings] = useState(initial);
  const [source, setSource] = useState<HTMLImageElement | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const saveInProgress = useRef(false);

  useEffect(() => {
    const original = new Image();
    original.onload = () => setSource(original);
    original.onerror = () => setError("No se pudo abrir la imagen.");
    original.src = image.url;
    return () => { original.onload = null; original.onerror = null; };
  }, [image.url]);

  useEffect(() => {
    back.current?.focus();
  }, []);

  useEffect(() => {
    const target = canvas.current;
    const context = target?.getContext("2d");
    if (!source || !target || !context) return;

    const { naturalWidth, naturalHeight } = source;
    const { turns, ratio, zoom, x, y, size } = settings;
    const sideways = turns % 2 !== 0;
    const width = sideways ? naturalHeight : naturalWidth;
    const height = sideways ? naturalWidth : naturalHeight;
    const aspect = ratio || width / height;
    const cropWidth = Math.min(width, height * aspect) / zoom;
    const cropHeight = cropWidth / aspect;
    const scale = (size || Math.min(MAX_IMAGE_SIDE, Math.round(Math.max(cropWidth, cropHeight)))) / Math.max(cropWidth, cropHeight);
    target.width = Math.max(1, Math.round(cropWidth * scale));
    target.height = Math.max(1, Math.round(cropHeight * scale));
    context.scale(target.width / cropWidth, target.height / cropHeight);
    context.translate(width / 2 - (width - cropWidth) * x / 100, height / 2 - (height - cropHeight) * y / 100);
    context.rotate(turns * Math.PI / 2);
    context.drawImage(source, -naturalWidth / 2, -naturalHeight / 2);
  }, [settings, source]);

  async function save() {
    const target = canvas.current;
    if (!source || !target || saveInProgress.current) return;
    saveInProgress.current = true;
    setSaving(true);
    setError("");
    try {
      const blob = await new Promise<Blob | null>(resolve => target.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("No se pudo preparar la imagen.");
      const name = image.name.replace(/\.[^.]+$/, "");
      await onSave(new File([blob], `${name} - editada.png`, { type: blob.type }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo guardar la copia.");
    } finally {
      saveInProgress.current = false;
      setSaving(false);
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Editar imagen" onKeyDown={(event) => {
      if (event.key === "Escape" && !saving) onClose();
    }} className="fixed inset-0 z-50 grid grid-rows-[auto_minmax(0,1fr)] bg-[#141719] text-white [color-scheme:dark]">
      <header className="flex items-center gap-3 border-b border-white/15 bg-[#202629] px-4 py-2">
        <button ref={back} type="button" onClick={onClose} disabled={saving} className={button} aria-label="Cerrar editor"><ArrowLeft size={18} aria-hidden /></button>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">Editar imagen</h2>
          <p className="truncate text-xs text-white/65">{image.name}</p>
        </div>
        <button type="button" onClick={() => void save()} disabled={!source || saving} className="p-press min-h-11 rounded-xl bg-[var(--p-brand)] px-4 text-sm font-semibold text-[var(--p-on-brand)] disabled:opacity-50">
          {saving ? "Guardando…" : "Guardar copia"}
        </button>
      </header>
      <div className="grid min-h-0 grid-rows-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_21rem] md:grid-rows-1">
        <div className="grid min-h-0 min-w-0 place-items-center overflow-hidden bg-[#141719] bg-[linear-gradient(#ffffff08_1px,transparent_1px),linear-gradient(90deg,#ffffff08_1px,transparent_1px)] bg-size-[32px_32px] p-4 md:p-10">
          {source ? <canvas ref={canvas} aria-label="Vista previa de la imagen editada" className="block h-full min-h-0 w-full min-w-0 object-contain" /> :
            <p role="status" className="text-sm text-white/80">{error || "Cargando imagen…"}</p>}
        </div>
        <aside className="max-h-[45dvh] space-y-3 overflow-y-auto border-t border-white/15 bg-[#1a1f22] p-3 md:p-5 md:max-h-full md:border-t-0 md:border-l" aria-label="Herramientas de imagen">
          <section aria-label="Información del archivo" className="rounded-xl border border-white/15 bg-[#232a2e] px-4 py-3">
            <h3 className="text-sm font-semibold">Información del archivo</h3>
            <p className="mt-2 break-words text-sm">{image.name}</p>
            <p className="mt-1 text-xs text-white/65">{details}</p>
            <p className="mt-1 break-words text-xs text-white/65">{references.length ? `Usado en ${references.join(", ")}` : "Sin productos vinculados"}</p>
            <fieldset disabled={saving} className="mt-2 grid grid-cols-2 gap-x-3 border-t border-white/15">{actions}</fieldset>
          </section>
          <details name="herramienta-imagen" className="group rounded-xl border border-white/15 bg-[#232a2e]">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              <Crop size={16} aria-hidden /> Recortar y girar <ChevronDown size={16} aria-hidden className="ml-auto group-open:rotate-180" />
            </summary>
            <fieldset disabled={saving || !source} className="space-y-4 border-t border-white/15 p-4">
            <div>
              <p className="mb-2 text-sm font-semibold">Formato</p>
              <div className="grid grid-cols-2 gap-2">
                {ratios.map(({ label, value }) => (
                  <button key={label} type="button" aria-pressed={settings.ratio === value} onClick={() => setSettings(current => ({ ...current, ratio: value }))} className={`${button} aria-pressed:bg-white/20`}>{label}</button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setSettings(current => ({ ...current, turns: (current.turns + 3) % 4 }))} className={button} aria-label="Girar a la izquierda"><RotateCcw size={17} aria-hidden /></button>
              <button type="button" onClick={() => setSettings(current => ({ ...current, turns: (current.turns + 1) % 4 }))} className={button} aria-label="Girar a la derecha"><RotateCw size={17} aria-hidden /></button>
              <button type="button" onClick={() => setSettings(initial)} className={button}>Restablecer</button>
            </div>
            {([
              ["zoom", "Acercar", 1, 3, 0.05],
              ["x", "Posición horizontal", 0, 100, 1],
              ["y", "Posición vertical", 0, 100, 1],
            ] as const).map(([field, label, min, max, step]) => (
              <label key={field} className="block text-sm">
                {label}
                <input type="range" min={min} max={max} step={step} value={settings[field]} onChange={event => setSettings(current => ({ ...current, [field]: Number(event.target.value) }))} className="block w-full accent-[#9ad7b5]" />
              </label>
            ))}
            </fieldset>
          </details>
          <details name="herramienta-imagen" className="group rounded-xl border border-white/15 bg-[#232a2e]">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              <Maximize2 size={16} aria-hidden /> Cambiar tamaño <ChevronDown size={16} aria-hidden className="ml-auto group-open:rotate-180" />
            </summary>
            <label className="block border-t border-white/15 p-4 text-sm">
              Tamaño de salida (lado mayor)
              <select disabled={saving || !source} value={settings.size} onChange={event => setSettings(current => ({ ...current, size: Number(event.target.value) }))} className="mt-1 block min-h-11 w-full rounded-xl border border-white/15 bg-[#141719] px-2">
                <option value={0}>Automático</option>
                {[800, 1000, 1254, MAX_IMAGE_SIDE].map(size => <option key={size} value={size}>{size} px</option>)}
              </select>
            </label>
          </details>
          {source && error && <p role="alert" className="mt-3 text-sm text-[var(--p-accent)]">{error}</p>}
        </aside>
      </div>
    </div>
  );
}
