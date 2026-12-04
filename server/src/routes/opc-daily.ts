import { Router, type Request } from "express";
import type { Db } from "@paperclipai/db";
import { z } from "zod";
import { opcDailyId, opcDailyPlan } from "@paperclipai/shared/opc-daily";
import { validate } from "../middleware/validate.js";
import { opcDailyService } from "../services/opc-daily.js";
import { assertBoard, assertCompanyAccess } from "./authz.js";

export function opcDailyRoutes(db: Db, localTrusted: boolean) {
  const router = Router();
  const base = "/companies/:companyId/opc/daily-delegations";
  const service = opcDailyService(db, { localTrusted });
  const scope = (req: Request) => {
    const id = z.uuid().parse(req.params.companyId);
    assertBoard(req);
    assertCompanyAccess(req, id);
    return id;
  };
  router.get(base, async (req, res) => {
    res.set("Cache-Control", "private, no-store").json(await service.list(scope(req), req.actor));
  });
  router.put(base + "/:taskId", validate(opcDailyPlan), async (req, res) => {
    res.json(await service.apply(scope(req), opcDailyId.parse(req.params.taskId), opcDailyPlan.parse(req.body), req.actor));
  });
  router.delete(base + "/:taskId", async (req, res) => {
    res.json(await service.apply(scope(req), opcDailyId.parse(req.params.taskId), null, req.actor));
  });
  return router;
}
