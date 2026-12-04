import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { Router, type Request } from "express";
import { z } from "zod";
import { conflict, HttpError, notFound } from "../errors.js";
import { assertBoard, assertCompanyAccess, getActorInfo } from "./authz.js";

const lifetime = 5 * 60_000;
const base = "/companies/:companyId/opc/business/chat/transfers";
const packetSchema = z.object({
  nonce: z.string().regex(/^[A-Za-z0-9_-]{16}$/),
  ciphertext: z.string().min(22).max(350_000).regex(/^[A-Za-z0-9_-]+$/),
}).strict();
type Transfer = {
  companyId: string;
  actorId: string;
  uploadHash: Buffer;
  expiresAt: number;
  packet?: z.infer<typeof packetSchema>;
};
const hash = (token: string) => createHash("sha256").update(token).digest();

export function opcBusinessChatTransferRoutes() {
  const router = Router();
  const transfers = new Map<string, Transfer>();

  function scope(req: Request) {
    assertBoard(req);
    const companyId = z.uuid().parse(req.params.companyId);
    assertCompanyAccess(req, companyId);
    return { companyId, actorId: getActorInfo(req).actorId };
  }

  function sweep() {
    const now = Date.now();
    for (const [id, transfer] of transfers) {
      if (transfer.expiresAt <= now) transfers.delete(id);
    }
  }

  function ownedTransfer(req: Request) {
    const { companyId, actorId } = scope(req);
    sweep();
    const id = z.uuid().parse(req.params.id);
    const transfer = transfers.get(id);
    if (!transfer || transfer.companyId !== companyId || transfer.actorId !== actorId) {
      throw notFound("扫码已失效，请重新获取二维码。");
    }
    return { id, transfer };
  }

  router.post(base, (req, res) => {
    const owner = scope(req);
    sweep();
    const active = [...transfers.values()].filter((item) => item.actorId === owner.actorId && item.companyId === owner.companyId);
    if (transfers.size >= 64 || active.length >= 3) throw new HttpError(429, "扫码任务较多，请稍后再试。");
    const id = randomUUID();
    const uploadToken = randomBytes(24).toString("base64url");
    const expiresAt = Date.now() + lifetime;
    transfers.set(id, { ...owner, expiresAt, uploadHash: hash(uploadToken) });
    res.set("Cache-Control", "no-store").status(201).json({ id, uploadToken, expiresAt });
  });

  router.get(base + "/:id", (req, res) => {
    const { transfer } = ownedTransfer(req);
    res.set("Cache-Control", "no-store").json({ packet: transfer.packet ?? null });
  });

  router.delete(base + "/:id", (req, res) => {
    const { id } = ownedTransfer(req);
    transfers.delete(id);
    res.status(204).end();
  });

  // This public endpoint can submit once. It cannot read sessions or decrypt data.
  router.post("/opc/business-chat/transfers/:id", (req, res) => {
    sweep();
    const id = z.uuid().parse(req.params.id);
    const transfer = transfers.get(id);
    const token = /^[A-Za-z0-9_-]{32}$/.test(req.get("x-opc-chat-upload-token") ?? "")
      ? req.get("x-opc-chat-upload-token") : undefined;
    if (!transfer || !token || !timingSafeEqual(hash(token), transfer.uploadHash)) {
      throw notFound("扫码已失效，请重新获取二维码。");
    }
    if (transfer.packet) throw conflict("这个二维码已收到一份记录。");
    transfer.packet = packetSchema.parse(req.body);
    res.set("Cache-Control", "no-store").status(201).json({ received: true });
  });

  return router;
}
