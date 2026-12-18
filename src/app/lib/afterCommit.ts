// Agrupa el arranque en una microtarea. Si React desmonta o sustituye
// el efecto antes de ejecutarla, evita lecturas y peticiones obsoletas.
export function afterCommit(start: () => void) {
  let cancelled = false;
  queueMicrotask(() => {
    if (!cancelled) start();
  });
  return () => { cancelled = true; };
}
