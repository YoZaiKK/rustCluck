import { expect, it } from "vitest";
import { blank } from "./components/Alarms";
import { ordered, quickDate, relativeDate } from "./schedule";

it("rolls quick times into the next local day and year", () => {
  const now = new Date(2026, 11, 31, 23, 58);
  expect(quickDate(5, +now)).toEqual({ date: "2027-01-01", time: "00:03", days: 0 });
  expect(relativeDate(+now + 300000, now)).toContain("Mañana");
});

it("prioritizes snoozes ahead of later occurrences and puts disabled alarms last", () => {
  const row = { alarm: blank(), snoozes: 0, next: 200, snoozed: null, ringing: null, active: null };
  const off = { ...row, alarm: { ...row.alarm, enabled: false }, next: 5 };
  const snooze = { ...row, snoozed: 100, next: 300 };
  const original = [off, row, snooze];
  expect(ordered(original)).toEqual([snooze, row, off]);
  expect(original[0]).toBe(off);
});
