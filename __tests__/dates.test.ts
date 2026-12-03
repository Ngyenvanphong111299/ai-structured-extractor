import { describe, expect, it } from "vitest";
import { normalizeDate } from "@/lib/utils/dates";

describe("normalizeDate", () => {
  it("keeps ISO dates", () => {
    expect(normalizeDate("2024-03-15")).toBe("2024-03-15");
  });

  it("parses US MM/DD/YYYY", () => {
    expect(normalizeDate("03/15/2024")).toBe("2024-03-15");
  });

  it("parses day-first when day > 12", () => {
    expect(normalizeDate("15/03/2024")).toBe("2024-03-15");
  });

  it("parses month names", () => {
    expect(normalizeDate("March 5, 2024")).toBe("2024-03-05");
    expect(normalizeDate("5 Mar 2024")).toBe("2024-03-05");
  });

  it("returns null for garbage", () => {
    expect(normalizeDate("soon")).toBeNull();
  });
});
