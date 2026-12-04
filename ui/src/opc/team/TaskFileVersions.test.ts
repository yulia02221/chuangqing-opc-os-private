import { describe, expect, it } from "vitest";
import type { IssueAttachment } from "@paperclipai/shared";
import { groupTaskFiles, isLatestTaskFile } from "./TaskFileVersions";

function file(id: string, day: number, patch: Partial<IssueAttachment> = {}): IssueAttachment {
  return {
    id, issueId: "orders", companyId: "studio", issueCommentId: null, assetId: id,
    provider: "test", objectKey: id, byteSize: 60, sha256: id,
    createdByAgentId: "accountant", createdByUserId: null, originalFilename: "应收.csv",
    contentType: "text/csv", createdAt: new Date(Date.UTC(2026, 11, day)),
    updatedAt: new Date(Date.UTC(2026, 11, day)), contentPath: `/api/attachments/${id}/content`,
    ...patch,
  };
}

describe("聊天中的附件版本", () => {
  it("keeps a same-name upload separate and allows review only on the latest output", () => {
    const input = file("source", 1, { createdByAgentId: null, createdByUserId: "owner" });
    const v1 = file("old", 2);
    const v2 = file("new", 3, { contentType: "text/csv; charset=UTF-8" });
    const files = [v1, input, v2];
    expect(groupTaskFiles(files)).toEqual([[v2, v1], [input]]);
    expect(isLatestTaskFile(v1, files)).toBe(false);
    expect(isLatestTaskFile(input, files)).toBe(false);
    expect(isLatestTaskFile(v2, files)).toBe(true);
  });

  it("keeps independent output names, task scopes and unnamed files separate", () => {
    const files = [file("a", 1), file("b", 2, { issueId: "other" }),
      file("c", 3, { originalFilename: "明细.csv" }), file("d", 4, { originalFilename: null }),
      file("e", 5, { originalFilename: null })];
    expect(groupTaskFiles(files)).toHaveLength(files.length);
  });
});
