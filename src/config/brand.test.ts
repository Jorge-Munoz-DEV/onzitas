import { describe, expect, it } from "vitest";
import { BRAND } from "@/config/brand";

describe("brand configuration", () => {
  it("defines the OnZitas product name", () => {
    expect(BRAND.name).toBe("OnZitas");
  });
});
