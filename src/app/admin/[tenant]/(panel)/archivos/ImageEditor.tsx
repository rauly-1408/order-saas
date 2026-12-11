"use client";

import AnchoredMenu from "@/app/components/AnchoredMenu";
import { ArrowLeft, ChevronDown, CircleAlert, Crop, Download, FlipHorizontal, FlipVertical, Lock, LockOpen, Maximize2, Redo2, Undo2, RotateCcw, RotateCw, Save } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { MAX_IMAGE_SIDE, type MediaItem } from "@/app/lib/media";

const ratios = [
  { label: "Original", value: 0 },
  { label: "Cuadrado", value: 1 },
  { label: "3:2", value: 3 / 2 },
  { label: "5:4", value: 5 / 4 },
  { label: "7:5", value: 7 / 5 },
  { label: "16:9", value: 16 / 9 },
];
const initial = { ratio: 0, turns: 0, zoom: 1, x: 50, y: 50, portrait: false, flipX: false, flipY: false, freeRatio: 1 };
type ImageSize = { width: number; height: number };
type ImageEdit = { settings: typeof initial; resize: ImageSize | null; name: string; altText: string };
function cropGeometry(source: HTMLImageElement, settings: typeof initial, resize: ImageSize | null) {
  const sideways = settings.turns % 2 !== 0;
  const width = sideways ? source.naturalHeight : source.naturalWidth;
  const height = sideways ? source.naturalWidth : source.naturalHeight;
  const { ratio, freeRatio, portrait, zoom } = settings;
  const presetAspect = ratio === -1 ? freeRatio : ratio ? (portrait ? 1 / ratio : ratio) : width / height;
  const aspect = resize ? resize.width / resize.height : presetAspect;
  const cropWidth = Math.min(width, height * aspect) / zoom;
  return { width, height, cropWidth, cropHeight: cropWidth / aspect };
}

const button = "p-press inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/15 px-3 text-sm font-medium disabled:opacity-50";

export default function ImageEditor({ image, details, references, actions, onMetadata, onSaveImage, onSaveCopy, onDelete, onClose }: {
  image: MediaItem;
  details: string;
  references: string[];
  actions: ReactNode;
  onClose: () => void;
  onMetadata: (name: string, altText: string) => Promise<void>;
  onSaveImage: (file: File, altText: string) => Promise<void>;
  onSaveCopy: (file: File, altText: string) => Promise<void>;
  onDelete: () => void;
}) {
  const originalEdit: ImageEdit = { settings: initial, resize: null, name: image.name, altText: image.altText ?? "" };
  const [metadataBusy, setMetadataBusy] = useState(false);
  const [history, setHistory] = useState(() => ({ edits: [originalEdit], index: 0 }));
  const { settings, resize, name, altText } = history.edits[history.index];
  const metadataChanged = name.trim() !== image.name || altText.trim() !== (image.altText ?? "");
  const imageChanged = resize !== null || JSON.stringify(settings) !== JSON.stringify(initial);
  const hasChanges = metadataChanged || imageChanged;
  const [saveMenu, setSaveMenu] = useState(false);

  function updateImage(update: (edit: ImageEdit) => ImageEdit) {
    setHistory(current => {
      const previous = current.edits[current.index];
      const next = update(previous);
      if (JSON.stringify(previous) === JSON.stringify(next)) return current;
      const edits = [...current.edits.slice(0, current.index + 1), next].slice(-100);
      return { edits, index: edits.length - 1 };
    });
  }

  function setSettings(update: typeof initial | ((settings: typeof initial) => typeof initial)) {
    updateImage(current => ({ ...current, settings: typeof update === "function" ? update(current.settings) : update }));
  }

  function stepHistory(direction: -1 | 1) {
    setDraft(null);
    setHistory(current => ({ ...current, index: Math.min(current.edits.length - 1, Math.max(0, current.index + direction)) }));
  }
  const [source, setSource] = useState<HTMLImageElement | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [draft, setDraft] = useState<{ width: string; height: string } | null>(null);
  const [locked, setLocked] = useState(true);
  const [pan, setPan] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ id: number; clientX: number; clientY: number; x: number; y: number; scaleX: number; scaleY: number } | null>(null);
  const geometry = source ? cropGeometry(source, settings, resize) : null;
  const canPan = !!geometry && (geometry.width - geometry.cropWidth > 0.01 || geometry.height - geometry.cropHeight > 0.01);
  const canvas = useRef<HTMLCanvasElement>(null);
  const saveTrigger = useRef<HTMLButtonElement>(null);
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
    const { turns, flipX, flipY } = settings;
    const { x, y } = pan ?? settings;
    const { width, height, cropWidth, cropHeight } = cropGeometry(source, settings, resize);
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(cropWidth, cropHeight));
    target.width = resize?.width ?? Math.max(1, Math.round(cropWidth * scale));
    target.height = resize?.height ?? Math.max(1, Math.round(cropHeight * scale));
    const outputScale = Math.max(target.width / cropWidth, target.height / cropHeight);
    context.translate((target.width - cropWidth * outputScale) / 2, (target.height - cropHeight * outputScale) / 2);
    context.scale(outputScale, outputScale);
    context.translate(width / 2 - (width - cropWidth) * x / 100, height / 2 - (height - cropHeight) * y / 100);
    context.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    context.rotate(turns * Math.PI / 2);
    context.drawImage(source, -naturalWidth / 2, -naturalHeight / 2);
    setDimensions({ width: target.width, height: target.height });
  }, [settings, source, resize, pan]);

  function beginPan(event: PointerEvent<HTMLDivElement>) {
    if (!geometry || !canPan || saving || drag.current || event.button !== 0) return;
    const frame = event.currentTarget.getBoundingClientRect();
    const { width, height, cropWidth, cropHeight } = geometry;
    drag.current = {
      id: event.pointerId, clientX: event.clientX, clientY: event.clientY,
      x: settings.x, y: settings.y,
      scaleX: width - cropWidth > 0.01 ? 100 * cropWidth / (frame.width * (width - cropWidth)) : 0,
      scaleY: height - cropHeight > 0.01 ? 100 * cropHeight / (frame.height * (height - cropHeight)) : 0,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setPan({ x: settings.x, y: settings.y });
  }

  function panPosition(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return null;
    const clamp = (value: number) => Math.min(100, Math.max(0, value));
    return {
      x: clamp(start.x - (event.clientX - start.clientX) * start.scaleX),
      y: clamp(start.y - (event.clientY - start.clientY) * start.scaleY),
    };
  }

  function finishPan(event: PointerEvent<HTMLDivElement>, apply: boolean) {
    const position = panPosition(event);
    if (!position) return;
    drag.current = null;
    setPan(null);
    if (apply) setSettings(current => ({ ...current, ...position }));
  }

  const widthInput = draft?.width ?? String(dimensions.width);
  const heightInput = draft?.height ?? String(dimensions.height);
  const validSize = [widthInput, heightInput].every(value => /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= MAX_IMAGE_SIDE);
  function changeDimension(field: "width" | "height", value: string) {
    const other = field === "width" ? "height" : "width";
    setDraft({
      width: widthInput,
      height: heightInput,
      [field]: value,
      ...(locked && value && dimensions[field] ? { [other]: String(Math.max(1, Math.round(Number(value) * dimensions[other] / dimensions[field]))) } : {}),
    });
  }

  async function save(action: "download" | "replace" | "copy") {
    const target = canvas.current;
    if (!source || !target || saveInProgress.current) return;
    saveInProgress.current = true;
    setSaving(true);
    setError("");
    try {
      const blob = await new Promise<Blob | null>(resolve => target.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("No se pudo preparar la imagen.");
      const fileName = (name.trim() || image.name).replace(/\.[^.]+$/, "") || "imagen";
      if (action === "replace") {
        await onSaveImage(new File([blob], name.trim(), { type: blob.type }), altText.trim());
        return;
      }
      if (action === "copy") {
        await onSaveCopy(new File([blob], `${fileName.slice(0, 105)} - copia.png`, { type: blob.type }), altText.trim());
        setSaveMenu(false);
        return;
      }
      const link = document.createElement("a");
      const url = URL.createObjectURL(blob);
      link.href = url;
      link.download = `${fileName}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo procesar la imagen.");
    } finally {
      saveInProgress.current = false;
      setSaving(false);
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Editar imagen" onKeyDown={(event) => {
      if (event.key === "Escape" && !saving && !saveMenu) onClose();
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z" && !saving && !metadataBusy) {
        event.preventDefault();
        stepHistory(event.shiftKey ? 1 : -1);
      }
    }} className="fixed inset-0 z-50 grid grid-rows-[auto_minmax(0,1fr)] bg-[#141719] text-white [color-scheme:dark]">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 border-b border-white/15 bg-[#202629] px-3 py-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <button ref={back} type="button" onClick={onClose} disabled={saving} className={`${button} min-w-11 shrink-0`} aria-label="Cerrar editor"><ArrowLeft size={18} aria-hidden /></button>
          <h2 className="min-w-0 flex-1 truncate font-semibold" title={image.name}>{image.name}</h2>
        </div>
        <button type="button" onClick={() => void save("download")} disabled={!source || saving} className={`${button} min-w-11`} aria-label="Descargar" title="Descargar">
          <Download size={17} aria-hidden /> <span className="hidden sm:inline">{saving ? "Preparando…" : "Descargar"}</span>
        </button>
        {hasChanges && (
          <div className="col-span-2 flex items-center justify-between gap-2 border-t border-white/10 pt-2 sm:col-span-1 sm:justify-end sm:border-0 sm:pt-0">
            <div className="flex gap-1">
              <button type="button" className={`${button} min-w-11`} disabled={saving || metadataBusy || history.index === 0} onClick={() => stepHistory(-1)} aria-label="Deshacer"><Undo2 size={17} aria-hidden /></button>
              <button type="button" className={`${button} min-w-11`} disabled={saving || metadataBusy || history.index === history.edits.length - 1} onClick={() => stepHistory(1)} aria-label="Rehacer"><Redo2 size={17} aria-hidden /></button>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button type="button" disabled={metadataBusy || saving} className={`${button} px-2 sm:px-3`} onClick={() => {
                setHistory({ edits: [originalEdit], index: 0 });
                setDraft(null);
                setSaveMenu(false);
                setError("");
              }}>Descartar</button>
              <div className="relative flex">
                <button type={imageChanged ? "button" : "submit"} form="image-editor-metadata"
                  onClick={imageChanged ? () => void save("replace") : undefined}
                  disabled={saving || metadataBusy || !name.trim() || (imageChanged && !source)}
                  aria-busy={saving || metadataBusy}
                  aria-label="Guardar" title="Guardar"
                  className={`${button} min-w-11 rounded-r-none bg-white text-slate-900`}>
                  <Save size={17} aria-hidden className="sm:hidden" />
                  <span className="hidden sm:inline">Guardar</span>
                </button>
                <button ref={saveTrigger} type="button" aria-expanded={saveMenu} disabled={saving || metadataBusy || !source} onClick={() => setSaveMenu(open => !open)} className={`${button} min-w-11 rounded-l-none bg-white px-2 text-slate-900`} aria-label="Opciones de guardado">
                  <ChevronDown size={16} aria-hidden />
                </button>
                {saveMenu && (
                  <AnchoredMenu anchor={saveTrigger} width={176} align="end" onClose={() => setSaveMenu(false)} className="!border-white/15 !bg-[#232a2e] !text-white">
                    <button type="button" disabled={saving || metadataBusy || !source} onClick={() => void save("copy")} className={`${button} min-h-11 w-full justify-start`}>
                      {saving ? "Guardando…" : "Guardar como nuevo"}
                    </button>
                  </AnchoredMenu>
                )}
              </div>
            </div>
          </div>
        )}
      </header>
      <div className="grid min-h-0 grid-rows-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_21rem] md:grid-rows-1">
        <div className="grid min-h-0 min-w-0 place-items-center overflow-hidden bg-[#141719] bg-[linear-gradient(#ffffff08_1px,transparent_1px),linear-gradient(90deg,#ffffff08_1px,transparent_1px)] bg-size-[32px_32px] p-4 md:p-10">
          <div className="grid size-full min-h-0 min-w-0 place-items-center [container-type:size]">
            {source ? (
              <div
                className={`relative select-none ${canPan ? "touch-none cursor-grab active:cursor-grabbing" : ""}`}
                style={{ aspectRatio: `${dimensions.width || 1} / ${dimensions.height || 1}`, width: `min(100cqw, ${100 * (dimensions.width || 1) / (dimensions.height || 1)}cqh)` }}
                onPointerDown={beginPan}
                onPointerMove={event => {
                  const position = panPosition(event);
                  if (position) setPan(position);
                }}
                onPointerUp={event => finishPan(event, true)}
                onPointerCancel={event => finishPan(event, false)}
                onLostPointerCapture={event => finishPan(event, false)}
              >
                <canvas ref={canvas} role="img" aria-label={image.altText || image.name} className="pointer-events-none absolute inset-0 block size-full" />
                {pan && (
                  <div aria-hidden className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 border border-white/80">
                    {Array.from({ length: 9 }, (_, index) => <span key={index} className="border border-white/40" />)}
                    <span className="absolute top-1/2 left-1/2 size-4 -translate-1/2 rounded-full border-2 border-white bg-[#182620] shadow" />
                  </div>
                )}
              </div>
            ) : <p role="status" className="text-sm text-white/80">{error || "Cargando imagen…"}</p>}
          </div>
        </div>
        <aside className="max-h-[45dvh] space-y-3 overflow-y-auto border-t border-white/15 bg-[#1a1f22] p-3 md:p-5 md:max-h-full md:border-t-0 md:border-l" aria-label="Herramientas de imagen">
          <section aria-label="Información del archivo" className="rounded-xl border border-white/15 bg-[#232a2e] px-4 py-3">
            <h3 className="text-sm font-semibold"><CircleAlert size={16} aria-hidden className="mr-2 inline" />Información</h3>
            <form id="image-editor-metadata" className="mt-3 space-y-2" onSubmit={async event => {
              event.preventDefault();
              if (saving || metadataBusy || !name.trim()) return;
              if (imageChanged) {
                await save("replace");
                return;
              }
              if (!metadataChanged) return;
              setMetadataBusy(true);
              setError("");
              try {
                await onMetadata(name.trim(), altText.trim());
              } catch (reason) {
                setError(reason instanceof Error ? reason.message : "No se pudo guardar la información.");
              } finally {
                setMetadataBusy(false);
              }
            }}>
              <label className="block text-xs font-semibold">Nombre
                <input required maxLength={120} value={name} disabled={metadataBusy || saving} onChange={event => { const name = event.target.value; updateImage(current => ({ ...current, name })); }} className="mt-1 w-full rounded-lg border border-white/15 bg-[#141719] p-2 text-sm" />
              </label>
              <label className="block text-xs font-semibold">Texto alternativo
                <textarea maxLength={500} value={altText} disabled={metadataBusy || saving} onChange={event => { const altText = event.target.value; updateImage(current => ({ ...current, altText })); }} className="mt-1 w-full rounded-lg border border-[var(--p-line)]! bg-[var(--p-bg)]! p-2 text-sm font-normal text-[var(--p-ink)]! [color-scheme:light]" />
              </label>
            </form>
            <p className="mt-3 text-xs font-semibold">Detalles</p>
            <p className="mt-1 text-xs text-white/65">{details}</p>
            <p className="mt-1 text-xs text-white/65">Agregado el {new Date(image.createdAt).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" })}</p>
            <p className="mt-3 text-xs font-semibold">Usado en</p>
            <p className="mt-1 break-words text-xs text-white/65">{references.length ? `Productos (${references.length})` : "Productos (0)"}</p>
            <fieldset disabled={saving} className="mt-2 grid grid-cols-2 gap-x-3 border-t border-white/15">{actions}</fieldset>
          </section>
          <details name="herramienta-imagen" className="group rounded-xl border border-white/15 bg-[#232a2e]">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              <Crop size={16} aria-hidden /> Recortar y transformar <ChevronDown size={16} aria-hidden className="ml-auto group-open:rotate-180" />
            </summary>
            <fieldset disabled={saving || !source} className="space-y-4 border-t border-white/15 p-4">
              <p className="text-xs text-white/70">{canPan ? "Arrastra la imagen para ajustar el encuadre." : "Acerca la imagen para tener margen y moverla."}</p>
            <div>
              <p className="mb-2 text-sm font-semibold">Orientación</p>
              <div className="mb-3 grid grid-cols-2 gap-2">
                {[false, true].map(portrait => <button key={String(portrait)} type="button" aria-pressed={settings.portrait === portrait} onClick={() => updateImage(current => ({ ...current, resize: null, settings: { ...current.settings, portrait } }))} className={`${button} aria-pressed:bg-white/20`}>{portrait ? "Vertical" : "Horizontal"}</button>)}
              </div>
              <div className="grid gap-1">
                {[...ratios, { label: "Forma libre", value: -1 }].map(({ label, value }) => (
                  <button key={label} type="button" aria-pressed={!resize && settings.ratio === value} onClick={() => updateImage(current => ({ ...current, resize: null, settings: { ...current.settings, ratio: value } }))} className={`${button} aria-pressed:bg-white/20`}>{label}</button>
                ))}
              </div>
            </div>
            {!resize && settings.ratio === -1 && <label className="block text-sm">Proporción libre
              <input type="range" min={0.25} max={4} step={0.01} value={settings.freeRatio} onChange={event => setSettings(current => ({ ...current, freeRatio: Number(event.target.value) }))} className="block w-full accent-[#9ad7b5]" />
            </label>}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setSettings(current => ({ ...current, flipX: !current.flipX }))} className={button} aria-label="Voltear horizontalmente" aria-pressed={settings.flipX}><FlipHorizontal size={17} aria-hidden /></button>
              <button type="button" onClick={() => setSettings(current => ({ ...current, flipY: !current.flipY }))} className={button} aria-label="Voltear verticalmente" aria-pressed={settings.flipY}><FlipVertical size={17} aria-hidden /></button>
              <button type="button" onClick={() => setSettings(current => ({ ...current, turns: (current.turns + 3) % 4 }))} className={button} aria-label="Girar a la izquierda"><RotateCcw size={17} aria-hidden /></button>
              <button type="button" onClick={() => setSettings(current => ({ ...current, turns: (current.turns + 1) % 4 }))} className={button} aria-label="Girar a la derecha"><RotateCw size={17} aria-hidden /></button>
              <button type="button" onClick={() => { setDraft(null); updateImage(current => ({ ...current, resize: null, settings: initial })); }} className={button}>Restablecer</button>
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
              <button type="button" className={`${button} w-full`} onClick={event => {
                const panel = event.currentTarget.closest("details");
                if (panel) panel.open = false;
              }}>Aplicar encuadre</button>
            </fieldset>
          </details>
          <details name="herramienta-imagen" className="group rounded-xl border border-white/15 bg-[#232a2e]">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              <Maximize2 size={16} aria-hidden /> Cambiar tamaño <ChevronDown size={16} aria-hidden className="ml-auto group-open:rotate-180" />
            </summary>
            <div className="space-y-3 border-t border-white/15 p-4">
              <p className="text-xs text-white/70">Desbloquea la proporción para cambiar el encuadre. Después de aplicar, arrastra la foto para ajustarlo.</p>
              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
                <label className="text-xs">Ancho (px)<input type="number" min={1} max={MAX_IMAGE_SIDE} value={widthInput} onChange={event => changeDimension("width", event.target.value)} className="mt-1 w-full rounded-lg border border-[var(--p-line)]! bg-[var(--p-bg)]! p-2 text-base font-normal text-[var(--p-ink)]! [color-scheme:light]" /></label>
                <button type="button" className={button} aria-label="Bloquear proporción" aria-pressed={locked} onClick={() => setLocked(value => !value)}>{locked ? <Lock size={15} /> : <LockOpen size={15} />}</button>
                <label className="text-xs">Alto (px)<input type="number" min={1} max={MAX_IMAGE_SIDE} value={heightInput} onChange={event => changeDimension("height", event.target.value)} className="mt-1 w-full rounded-lg border border-[var(--p-line)]! bg-[var(--p-bg)]! p-2 text-base font-normal text-[var(--p-ink)]! [color-scheme:light]" /></label>
              </div>
              <button type="button" disabled={!draft || !validSize || saving || !source} className={`${button} w-full`} onClick={() => { updateImage(current => ({ ...current, resize: { width: Number(widthInput), height: Number(heightInput) } })); setDraft(null); }}>Aplicar</button>
            </div>
          </details>
          {source && error && <p role="alert" className="mt-3 text-sm text-[var(--p-accent)]">{error}</p>}
          <button type="button" onClick={onDelete} className={`${button} w-full text-red-300`}>Eliminar</button>
        </aside>
      </div>
    </div>
  );
}
