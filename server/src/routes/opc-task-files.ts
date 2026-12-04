import { createHash } from "node:crypto";
import type { Request, Response } from "express";
import multer from "multer";
import { OPC_TASK_FILE_COUNT } from "@paperclipai/shared";
import { formatAttachmentSize, isAllowedContentType, MAX_ATTACHMENT_BYTES, normalizeUploadAttachmentContentType } from "../attachment-types.js";
import { badRequest, unprocessable } from "../errors.js";
import type { OpcTaskFile } from "../services/opc-task-files.js";

const parseFiles = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  limits: { files: OPC_TASK_FILE_COUNT, fileSize: MAX_ATTACHMENT_BYTES, fields: 1, fieldSize: 100_000 },
}).array("files", OPC_TASK_FILE_COUNT);

export async function readOpcTaskUpload(req: Request, res: Response): Promise<{ input: unknown; files: OpcTaskFile[] }> {
  if (!req.is("multipart/form-data")) return { input: req.body, files: [] };
  try {
    await new Promise<void>((resolve, reject) => parseFiles(req, res, error => error ? reject(error) : resolve()));
  } catch (error) {
    if (!(error instanceof multer.MulterError)) throw error;
    if (error.code === "LIMIT_FILE_SIZE") throw unprocessable(`单个文件不能超过 ${formatAttachmentSize(MAX_ATTACHMENT_BYTES)}。`);
    if (["LIMIT_FILE_COUNT", "LIMIT_UNEXPECTED_FILE"].includes(error.code)) throw unprocessable(`一次最多上传 ${OPC_TASK_FILE_COUNT} 个文件。`);
    throw badRequest("附件请求格式有误。");
  }
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!files.length || typeof req.body?.payload !== "string") throw badRequest("请附上文件和任务信息。");
  let input: unknown;
  try {
    input = JSON.parse(req.body.payload);
  } catch {
    throw badRequest("任务信息格式有误。");
  }
  return {
    input,
    files: files.map(file => {
      const name = file.originalname.replace(/[\u0000-\u001f\u007f]/gu, "").trim().slice(0, 255) || "附件";
      const contentType = normalizeUploadAttachmentContentType({ contentType: file.mimetype, originalFilename: name, isAllowedContentType });
      if (!file.buffer.length) throw unprocessable(`文件「${name}」是空的。`);
      if (!isAllowedContentType(contentType)) throw unprocessable(`文件「${name}」的格式暂不受支持。`);
      return { name, contentType, body: file.buffer, digest: createHash("sha256").update(file.buffer).digest("hex") };
    }),
  };
}
