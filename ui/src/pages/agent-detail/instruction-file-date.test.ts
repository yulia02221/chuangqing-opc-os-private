import { describe, expect, it } from "vitest";
import { instructionFileDateLabel } from "./instruction-file-date";

describe("Identity file dates", () => {
  it("uses recorded creation until a modification date exists", () => {
    const createdAt = "2026-11-01T12:00:00.000Z";
    expect(instructionFileDateLabel({ createdAt })).toMatch(/^创建于 /);
    expect(instructionFileDateLabel({ createdAt, updatedAt: "2026-11-02T12:00:00.000Z" })).toMatch(/^更新于 /);
  });
  it("does not fabricate dates for old or invalid metadata", () => {
    expect(instructionFileDateLabel(null)).toBe("暂无日期记录");
    expect(instructionFileDateLabel({ updatedAt: "invalid" })).toBe("暂无日期记录");
  });
});
