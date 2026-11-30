export type AttendanceStatus = "OFF_SHIFT" | "WORKING" | "ON_BREAK";
export type AttendanceAction = "CLOCK_IN" | "START_BREAK" | "END_BREAK" | "CLOCK_OUT";

export function nextAttendanceStatus(status: AttendanceStatus, action: AttendanceAction): AttendanceStatus | null {
  if (status === "OFF_SHIFT" && action === "CLOCK_IN") return "WORKING";
  if (status === "WORKING" && action === "START_BREAK") return "ON_BREAK";
  if (status === "ON_BREAK" && action === "END_BREAK") return "WORKING";
  if (status !== "OFF_SHIFT" && action === "CLOCK_OUT") return "OFF_SHIFT";
  return null;
}
