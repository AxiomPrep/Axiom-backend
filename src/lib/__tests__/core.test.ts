import { describe, expect, it } from "vitest";
import { chunkText } from "../rag/chunker";
import {
  autoSubmitOnLimit,
  softLockEnabled,
  violationLimit,
  warningLimit,
} from "../proctoring";
import { ragDailyLimit, ragMinuteLimit } from "../rag/limits";
import { evaluateProperCompletionSync, TIER_META } from "../product";

describe("chunkText", () => {
  it("returns empty for blank input", () => {
    expect(chunkText("")).toEqual([]);
    expect(chunkText("   ")).toEqual([]);
  });

  it("keeps short text as one chunk", () => {
    const chunks = chunkText("Newton's second law: F = ma.");
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toContain("F = ma");
  });

  it("splits long text into multiple overlapping chunks", () => {
    const text = Array.from({ length: 40 }, (_, i) => `Paragraph ${i}. ${"word ".repeat(30)}`).join(
      "\n\n"
    );
    const chunks = chunkText(text, 200, 40);
    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks.every((c: string) => c.length > 0)).toBe(true);
  });
});

describe("env-backed limits", () => {
  it("exposes sane defaults", () => {
    expect(violationLimit()).toBeGreaterThan(0);
    expect(warningLimit()).toBeGreaterThan(0);
    expect(typeof softLockEnabled()).toBe("boolean");
    expect(typeof autoSubmitOnLimit()).toBe("boolean");
    expect(ragDailyLimit()).toBeGreaterThan(0);
    expect(ragMinuteLimit()).toBeGreaterThan(0);
  });
});

describe("proper completion", () => {
  it("rejects too-fast attempts", () => {
    expect(
      evaluateProperCompletionSync({
        practiceTier: "board_level",
        timeSpentMs: 1000,
        isCorrect: true,
        solutionViewedMs: 0,
        selectedAnswer: "A",
      })
    ).toBe(false);
  });

  it("requires solution view on wrong answers", () => {
    expect(
      evaluateProperCompletionSync({
        practiceTier: "board_level",
        timeSpentMs: 25000,
        isCorrect: false,
        solutionViewedMs: 100,
        selectedAnswer: "A",
      })
    ).toBe(false);
    expect(
      evaluateProperCompletionSync({
        practiceTier: "board_level",
        timeSpentMs: 25000,
        isCorrect: false,
        solutionViewedMs: 9000,
        selectedAnswer: "A",
      })
    ).toBe(true);
  });

  it("exposes five practice tiers", () => {
    expect(TIER_META).toHaveLength(5);
  });
});
