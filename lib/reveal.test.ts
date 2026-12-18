import { describe, expect, it } from "vitest";
import { isRevealCandidate, staggerDelay } from "./reveal";

describe("staggerDelay", () => {
  it("staggers then caps", () => {
    expect(staggerDelay(0)).toBe(0);
    expect(staggerDelay(1)).toBe(60);
    expect(staggerDelay(3)).toBe(180);
    expect(staggerDelay(50)).toBe(360);
    expect(staggerDelay(-2)).toBe(0);
    expect(staggerDelay(Number.NaN)).toBe(0);
  });
});

describe("isRevealCandidate", () => {
  it("accepts ordinary sections/cards", () => {
    expect(isRevealCandidate({ className: "glass-card p-5", closest: () => null })).toBe(true);
  });
  it("skips print docs, dialogs and skeletons", () => {
    expect(isRevealCandidate({ className: "print-doc", closest: () => null })).toBe(false);
    expect(isRevealCandidate({ className: "animate-pulse", closest: () => null })).toBe(false);
    expect(isRevealCandidate({ className: "", closest: () => ({}) })).toBe(false);
  });
});
