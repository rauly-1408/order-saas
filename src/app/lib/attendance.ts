export type AttendanceStatus = "OFF_SHIFT" | "WORKING" | "ON_BREAK";
export type AttendanceAction = "CLOCK_IN" | "START_BREAK" | "END_BREAK" | "CLOCK_OUT";

export function nextAttendanceStatus(status: AttendanceStatus, action: AttendanceAction): AttendanceStatus | null {
  if (status === "OFF_SHIFT" && action === "CLOCK_IN") return "WORKING";
  if (status === "WORKING" && action === "START_BREAK") return "ON_BREAK";
  if (status === "ON_BREAK" && action === "END_BREAK") return "WORKING";
  if (status !== "OFF_SHIFT" && action === "CLOCK_OUT") return "OFF_SHIFT";
  return null;
}

export const attendanceLabels: Record<AttendanceAction, string> = {
  CLOCK_IN: "Entrada", START_BREAK: "Inicio de pausa", END_BREAK: "Fin de pausa", CLOCK_OUT: "Salida",
};
export type AttendancePoint = { action: AttendanceAction; occurredAt: string };

export function attendanceTimeline(points: readonly AttendancePoint[], until: number) {
  let status: AttendanceStatus = "OFF_SHIFT";
  let work = 0;
  let breaks = 0;
  let previous: number | null = null;
  for (const [index, point] of points.entries()) {
    const at = Date.parse(point.occurredAt);
    const next = nextAttendanceStatus(status, point.action);
    if (!Number.isFinite(at) || at > until || (previous !== null && at < previous) || !next ||
        (index > 0 && point.action === "CLOCK_IN")) return null;
    const elapsed = previous === null ? 0 : at - previous;
    if (status === "WORKING") work += elapsed;
    if (status === "ON_BREAK") breaks += elapsed;
    status = next;
    previous = at;
  }
  if (previous !== null && status === "WORKING") work += until - previous;
  if (previous !== null && status === "ON_BREAK") breaks += until - previous;
  return { status, work, breaks, presence: work + breaks };
}

export function attendanceDuration(ms: number) {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, "0")).join(":");
}

const madridInput = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
});
export function madridAttendanceInput(utc: string) {
  return madridInput.format(new Date(utc)).replace(" ", "T");
}
export function madridAttendanceCandidates(local: string) {
  const seconds = local.length === 16 ? local + ":00" : local;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(seconds)) return [];
  return ["+02:00", "+01:00"].flatMap(offset => {
    const time = new Date(seconds + offset);
    if (!Number.isFinite(time.getTime())) return [];
    const utc = time.toISOString();
    return madridAttendanceInput(utc) === seconds ? [utc] : [];
  });
}
