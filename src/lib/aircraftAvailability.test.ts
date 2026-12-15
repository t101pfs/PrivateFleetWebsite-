import { describe, it, expect } from "vitest";
import {
  availabilityOverview,
  formatAppDateTime,
  fromAppDateTimeInputs,
  isConfirmedAvailable,
  isDueToday,
  needsUpdateReasons,
  normalizeAvailability,
  previewNextFollowUp,
  toAppDateTimeInputs,
  isStaleAvailabilityError,
} from "@/lib/aircraftAvailability";

// 14 Dec 2026, 10:00 in Riyadh (UTC+3, no DST).
const NOW = new Date("2026-12-14T07:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const hoursAhead = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString();

describe("status normalization", () => {
  it("maps missing and unrecognized values to unknown", () => {
    expect(normalizeAvailability(null)).toBe("unknown");
    expect(normalizeAvailability("maintenance")).toBe("unknown");
    expect(normalizeAvailability("garbage")).toBe("unknown");
    expect(normalizeAvailability("on_flight")).toBe("on_flight");
  });

  it("only an explicit Available confirms availability", () => {
    expect(isConfirmedAvailable("available")).toBe(true);
    for (const s of ["in_maintenance", "on_flight", "tentative", "unavailable", "unknown", null]) {
      expect(isConfirmedAvailable(s)).toBe(false);
    }
  });
});

describe("app time zone", () => {
  it("reads date/time inputs as Riyadh time and round-trips", () => {
    const iso = fromAppDateTimeInputs("2027-01-24", "09:00");
    expect(iso).toBe("2027-01-24T06:00:00.000Z");
    expect(toAppDateTimeInputs(iso)).toEqual({ date: "2027-01-24", time: "09:00" });
    expect(formatAppDateTime(iso)).toBe("24 Jan 2027, 09:00 KSA");
  });

  it("defaults a missing time to midnight and an empty date to null", () => {
    expect(fromAppDateTimeInputs("2027-01-24", "")).toBe("2027-01-23T21:00:00.000Z");
    expect(fromAppDateTimeInputs("", "09:00")).toBeNull();
  });
});

describe("follow-up rules", () => {
  it("flags never-updated, stale and due aircraft", () => {
    expect(needsUpdateReasons({ availability_updated_at: null, next_reminder_at: null }, NOW)).toEqual(["never_updated"]);
    expect(needsUpdateReasons({ availability_updated_at: hoursAgo(24 * 8), next_reminder_at: null }, NOW)).toEqual(["stale"]);
    expect(needsUpdateReasons({ availability_updated_at: hoursAgo(2), next_reminder_at: hoursAgo(1) }, NOW)).toEqual(["reminder_due"]);
    expect(needsUpdateReasons({ availability_updated_at: hoursAgo(2), next_reminder_at: hoursAhead(1) }, NOW)).toEqual([]);
  });

  it("uses the Riyadh calendar day for Due Today", () => {
    // 23:30 Riyadh on the 14th is still today; 00:30 on the 15th is not.
    expect(isDueToday({ next_reminder_at: "2026-12-14T20:30:00Z" }, NOW)).toBe(true);
    expect(isDueToday({ next_reminder_at: "2026-12-14T21:30:00Z" }, NOW)).toBe(false);
    // 00:30 Riyadh on the 14th is 21:30 UTC on the 13th - still today in KSA.
    expect(isDueToday({ next_reminder_at: "2026-12-13T21:30:00Z" }, NOW)).toBe(true);
  });

  it("derives counts and queue from the same rules", () => {
    const fleet = [
      { id: "never", availability_updated_at: null, next_reminder_at: null },
      { id: "stale", availability_updated_at: hoursAgo(24 * 10), next_reminder_at: null },
      { id: "due", availability_updated_at: hoursAgo(30), next_reminder_at: hoursAgo(2) },
      { id: "later-today", availability_updated_at: hoursAgo(5), next_reminder_at: hoursAhead(3) },
      { id: "fresh", availability_updated_at: hoursAgo(1), next_reminder_at: hoursAhead(48) },
    ];
    const o = availabilityOverview(fleet, NOW);
    expect(o.needsUpdate).toBe(3);
    expect(o.queue.map((a) => a.id)).toEqual(["never", "stale", "due"]);
    expect(o.dueToday).toBe(2); // "due" (earlier today) and "later-today"
    expect(o.recentlyUpdated).toBe(3);
  });
});

describe("schedule preview", () => {
  it("mirrors the server rule", () => {
    expect(previewNextFollowUp("off", "available", null, NOW)).toBeNull();
    expect(previewNextFollowUp("daily", "available", null, NOW)?.toISOString()).toBe(hoursAhead(24));
    expect(previewNextFollowUp("weekly", "in_maintenance", hoursAhead(30), NOW)?.toISOString()).toBe(hoursAhead(30));
    expect(previewNextFollowUp("daily", "in_maintenance", hoursAhead(30), NOW)?.toISOString()).toBe(hoursAhead(24));
    expect(previewNextFollowUp("off", "on_flight", hoursAhead(3), NOW)?.toISOString()).toBe(hoursAhead(3));
    // A return time on an Available aircraft is ignored.
    expect(previewNextFollowUp("off", "available", hoursAhead(3), NOW)).toBeNull();
  });
});

it("recognizes the stale-edit conflict", () => {
  expect(isStaleAvailabilityError({ code: "PT409", message: "x" })).toBe(true);
  expect(isStaleAvailabilityError({ message: "AVAILABILITY_STALE: Someone else..." })).toBe(true);
  expect(isStaleAvailabilityError(new Error("network"))).toBe(false);
});
