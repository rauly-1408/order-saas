import { describe, it, expect } from "vitest";
import { nextAttendanceStatus, type AttendanceStatus, type AttendanceAction } from "../attendance";

describe("attendance transitions", () => {
  const cases: [AttendanceStatus, AttendanceAction, AttendanceStatus | null][] = [
    ["OFF_SHIFT", "CLOCK_IN", "WORKING"],
    ["OFF_SHIFT", "START_BREAK", null],
    ["OFF_SHIFT", "END_BREAK", null],
    ["OFF_SHIFT", "CLOCK_OUT", null],
    ["WORKING", "CLOCK_IN", null],
    ["WORKING", "START_BREAK", "ON_BREAK"],
    ["WORKING", "END_BREAK", null],
    ["WORKING", "CLOCK_OUT", "OFF_SHIFT"],
    ["ON_BREAK", "CLOCK_IN", null],
    ["ON_BREAK", "START_BREAK", null],
    ["ON_BREAK", "END_BREAK", "WORKING"],
    ["ON_BREAK", "CLOCK_OUT", "OFF_SHIFT"],
  ];
  it.each(cases)("%s + %s => %s", (status, action, expected) => {
    expect(nextAttendanceStatus(status, action)).toBe(expected);
  });
});
