import { describe, expect, it } from "vitest";
import { attendanceTimeline, madridAttendanceCandidates, type AttendancePoint } from "../attendance";

const hour = 3_600_000;
const points = (...items: [AttendancePoint["action"], string][]): AttendancePoint[] =>
  items.map(([action, occurredAt]) => ({ action, occurredAt }));

describe("attendance timelines", () => {
  it("deducts every pause on a night shift and closes while paused", () => {
    const events = points(["CLOCK_IN", "2026-11-30T21:00:00Z"], ["START_BREAK", "2026-11-30T22:00:00Z"],
      ["END_BREAK", "2026-11-30T22:30:00Z"], ["START_BREAK", "2026-12-01T00:30:00Z"], ["CLOCK_OUT", "2026-12-01T01:00:00Z"]);
    expect(attendanceTimeline(events, Date.parse("2026-12-01T04:00:00Z"))).toEqual({
      status: "OFF_SHIFT", work: 3 * hour, breaks: hour, presence: 4 * hour,
    });
  });
  it.each([
    ["2026-03-29T00:00:00Z", "2026-03-29T02:00:00Z"],
    ["2026-10-25T00:00:00Z", "2026-10-25T02:00:00Z"],
  ])("measures elapsed UTC time through the Madrid clock changes", (entry, exit) => {
    expect(attendanceTimeline(points(["CLOCK_IN", entry], ["CLOCK_OUT", exit]), Date.parse(exit))?.work).toBe(2 * hour);
  });
  it("keeps split shifts independent and rejects duplicate entries", () => {
    const a = points(["CLOCK_IN", "2026-11-30T08:00:00Z"], ["CLOCK_OUT", "2026-11-30T11:00:00Z"]);
    const b = points(["CLOCK_IN", "2026-11-30T15:00:00Z"], ["CLOCK_OUT", "2026-11-30T17:00:00Z"]);
    const now = Date.parse("2026-11-30T20:00:00Z");
    expect((attendanceTimeline(a, now)?.work ?? 0) + (attendanceTimeline(b, now)?.work ?? 0)).toBe(5 * hour);
    expect(attendanceTimeline([...a, ...b], now)).toBeNull();
  });
  it("counts an open pause through the server snapshot", () => {
    expect(attendanceTimeline(points(["CLOCK_IN", "2026-11-30T08:00:00Z"], ["START_BREAK", "2026-11-30T09:00:00Z"]),
      Date.parse("2026-11-30T09:30:00Z"))).toEqual({ status: "ON_BREAK", work: hour, breaks: hour / 2, presence: 1.5 * hour });
  });
});

describe("Madrid civil time", () => {
  it("rejects the spring gap and resolves either occurrence of a repeated hour", () => {
    expect(madridAttendanceCandidates("2026-03-29T02:30")).toEqual([]);
    expect(madridAttendanceCandidates("2026-10-25T02:30")).toEqual([
      "2026-10-25T00:30:00.000Z", "2026-10-25T01:30:00.000Z",
    ]);
  });
});
