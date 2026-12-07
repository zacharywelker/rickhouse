import { describe, expect, it } from "vitest";
import { headlineText } from "@/lib/journal/headline";

describe("headlineText", () => {
  it.each([
    [0, ""],
    [1, "One pour so far. Pour the same bottle again to start a trend."],
    [2, "2 pours so far. Pour the same bottle again to start a trend."],
    [3, "3 pours so far. Pour the same bottle again to start a trend."],
  ])("uses the early-history headline for total %i", (total, expected) => {
    expect(headlineText(total, { count: 2, leader: { category: "Bourbon", average: 8.5 } })).toBe(expected);
  });

  it.each([
    [0, "Nothing poured this week yet."],
    [1, "One pour this week."],
    [2, "Two pours this week."],
    [3, "Three pours this week."],
    [4, "Four pours this week."],
    [5, "Five pours this week."],
    [6, "Six pours this week."],
    [7, "7 pours this week."],
    [12, "12 pours this week."],
  ])("formats a week count of %i once there are four total pours", (count, expected) => {
    expect(headlineText(Math.max(4, count), { count, leader: null })).toBe(expected);
  });

  it.each([
    [8.5, "Two pours this week. Bourbon leads, 8.5 on average."],
    [8, "Two pours this week. Bourbon leads, 8.0 on average."],
    [8.56, "Two pours this week. Bourbon leads, 8.6 on average."],
  ])("prints the leader average %s to one decimal", (average, expected) => {
    expect(headlineText(4, { count: 2, leader: { category: "Bourbon", average } })).toBe(expected);
  });
});
