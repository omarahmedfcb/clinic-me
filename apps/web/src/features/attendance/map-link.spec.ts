// ATTENDANCE-DESIGN v2 §1: every shape of a shared location this parser reads, one row each, and the two it refuses.
import { describe, expect, test } from "vitest";
import { parseMapLink } from "./map-link.ts";

describe("coordinates from a pasted location", () => {
  test.each([
    ["a plain pair", "30.0444, 31.2357", [30.0444, 31.2357]],
    ["a plain pair with no space", "30.0444,31.2357", [30.0444, 31.2357]],
    ["a pair with Arabic-Indic digits and the Arabic comma", "٣٠٫٠٤٤٤، ٣١٫٢٣٥٧", [30.0444, 31.2357]],
    ["a view link's centre", "https://www.google.com/maps/@30.0444,31.2357,17z", [30.0444, 31.2357]],
    ["a place link prefers the place's own pin to the view", "https://www.google.com/maps/place/X/@30.1,31.1,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d30.0444!4d31.2357", [30.0444, 31.2357]],
    ["a search link", "https://maps.google.com/?q=30.0444,31.2357", [30.0444, 31.2357]],
    ["an encoded query link", "https://www.google.com/maps/search/?api=1&query=30.0444%2C31.2357", [30.0444, 31.2357]],
    ["a directions link", "https://www.google.com/maps/dir/?api=1&destination=30.0444,31.2357", [30.0444, 31.2357]],
    ["a southern-western pair", "-33.8688, -70.6693", [-33.8688, -70.6693]],
  ])("%s", (_name, input, [latitude, longitude]) => {
    expect(parseMapLink(input)).toEqual({ ok: true, latitude, longitude });
  });

  test("a short link carries no coordinates, and says so", () => {
    expect(parseMapLink("https://maps.app.goo.gl/AbCdEf123")).toEqual({ ok: false, reason: "SHORT_LINK" });
  });

  test("text with no coordinates, or out of range, is not found", () => {
    expect(parseMapLink("عيادة النيل")).toEqual({ ok: false, reason: "NOT_FOUND" });
    expect(parseMapLink("120.5, 31.2")).toEqual({ ok: false, reason: "NOT_FOUND" });
  });
});
