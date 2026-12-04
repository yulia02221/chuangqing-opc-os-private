import type { Db } from "@paperclipai/db";
import { unprocessable } from "../errors.js";
import { logger } from "../middleware/logger.js";
import type { PutFileInput, PutFileResult, StorageService } from "../storage/types.js";
import { issueService } from "./issues.js";

export type OpcTaskFile = { name: string; contentType: string; body: Buffer; digest: string };

export function fileFingerprint(files: readonly OpcTaskFile[]) {
  return files.map(({ name, contentType, digest }) => [name, contentType, digest]);
}

export function fileNames(files: readonly OpcTaskFile[]) {
  return files.length ? "附件：" + files.map(file => file.name).join("、") : "";
}

export async function withOpcStoredFiles<T>(
  db: Db,
  storage: StorageService | undefined,
  companyId: string,
  work: (store: Db, put: (input: Omit<PutFileInput, "companyId"> & { body: Buffer }) => Promise<PutFileResult>) => Promise<T>,
) {
  return db.transaction(async tx => {
    const store = tx as unknown as Db;
    const uncommitted: string[] = [];
    try {
      return await work(store, async input => {
        if (!storage) throw unprocessable("当前附件存储不可用。");
        const stored = await storage.putFile({ ...input, companyId });
        uncommitted.push(stored.objectKey);
        return stored;
      });
    } catch (error) {
      // The transaction body failed before COMMIT. A lost COMMIT receipt is
      // outside this catch, so an ambiguous commit never deletes live files.
      if (storage && uncommitted.length) {
        const cleaned = await Promise.allSettled(uncommitted.map(key => storage.deleteObject(companyId, key)));
        if (cleaned.some(result => result.status === "rejected")) logger.warn({ companyId }, "OPC task attachment rollback cleanup failed");
      }
      throw error;
    }
  });
}

/** Registers the exact inputs on a task comment before its first wake. */
export async function withOpcTaskFiles<T>(
  db: Db,
  storage: StorageService | undefined,
  companyId: string,
  files: readonly OpcTaskFile[],
  work: (store: Db, attach: (issueId: string, userId: string, body: string) => Promise<string | null>,
    put: Parameters<Parameters<typeof withOpcStoredFiles>[3]>[1]) => Promise<T>,
) {
  if (files.length && !storage) throw unprocessable("当前附件存储不可用。");
  return withOpcStoredFiles(db, storage, companyId, async (store, put) => {
    const svc = issueService(store);
    return work(store, async (issueId, userId, body) => {
      if (!files.length) return null;
      const comment = await svc.addComment(issueId, [body, fileNames(files)].filter(Boolean).join("\n\n"), { userId }, undefined, store);
      for (const file of files) {
        const stored = await put({
          namespace: `issues/${issueId}`, originalFilename: file.name, contentType: file.contentType, body: file.body,
        });
        await svc.createAttachment({ ...stored, issueId, issueCommentId: comment.id, createdByUserId: userId });
      }
      return comment.id;
    }, put);
  });
}
