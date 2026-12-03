import { afterEach, describe, expect, it } from "vitest";
import { parseJsonContent } from "@/lib/extract/minimax";
import { resolveMode } from "@/lib/extract/pipeline";

describe("parseJsonContent", () => {
  it("parses bare JSON", () => {
    expect(parseJsonContent('{"a":1}')).toEqual({ a: 1 });
  });

  it("strips markdown fences", () => {
    expect(parseJsonContent('```json\n{"sku":"X"}\n```')).toEqual({
      sku: "X",
    });
  });

  it("ignores leading prose", () => {
    expect(parseJsonContent('Here you go:\n{"ok":true}')).toEqual({ ok: true });
  });

  it("repairs trailing commas", () => {
    expect(parseJsonContent('{"a":1,}')).toEqual({ a: 1 });
  });
});

describe("resolveMode", () => {
  const keys = [
    "EXTRACT_MODE",
    "MINIMAX_API_KEY",
    "GEMINI_API_KEY",
  ] as const;
  const snapshot: Record<string, string | undefined> = {};

  afterEach(() => {
    for (const k of keys) {
      if (snapshot[k] === undefined) delete process.env[k];
      else process.env[k] = snapshot[k];
    }
  });

  function snap() {
    for (const k of keys) snapshot[k] = process.env[k];
  }

  it("prefers minimax when key is set in auto mode", () => {
    snap();
    process.env.EXTRACT_MODE = "auto";
    process.env.MINIMAX_API_KEY = "test-key";
    delete process.env.GEMINI_API_KEY;
    expect(resolveMode("auto")).toBe("minimax");
  });

  it("falls back to mock without keys", () => {
    snap();
    process.env.EXTRACT_MODE = "auto";
    delete process.env.MINIMAX_API_KEY;
    delete process.env.GEMINI_API_KEY;
    expect(resolveMode("auto")).toBe("mock");
  });

  it("honors explicit mock", () => {
    snap();
    process.env.MINIMAX_API_KEY = "test-key";
    expect(resolveMode("mock")).toBe("mock");
  });
});
