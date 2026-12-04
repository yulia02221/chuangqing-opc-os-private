import { Router, type Request } from "express";
import type { Db } from "@paperclipai/db";
import {
  ventureOnboardSchema,
  ventureProfilePatchSchema,
  ventureRunDraftSchema,
  ventureFeedbackSchema,
  ventureTaskSchema,
  ventureDirectionSchema,
  ventureReviewSchema,
  ventureAdvanceSchema,
} from "@paperclipai/shared";
import { forbidden } from "../errors.js";
import { validate } from "../middleware/validate.js";
import { isCloudManagedInstance } from "../services/cloud-instance.js";
import { opcVentureService } from "../services/opc-venture.js";
import { assertBoard, assertCompanyAccess } from "./authz.js";

function actor(req: Request) {
  assertBoard(req);
  return {
    userId: req.actor.userId ?? "local-board",
    admin: req.actor.source === "local_implicit" || !!req.actor.isInstanceAdmin,
  };
}
export function opcVentureRoutes(db: Db): Router {
  const router = Router({ mergeParams: true });
  const svc = opcVentureService(db);
  router.post(
    "/opc/onboard",
    validate(ventureOnboardSchema),
    async (req, res) => {
      const board = actor(req);
      if (!board.admin || isCloudManagedInstance())
        throw forbidden("需要本地实例管理员创建创业公司");
      res.status(201).json(await svc.onboard(board, req.body));
    },
  );
  const prefix = "/companies/:companyId/opc/venture";
  router.use(prefix, (req, _res, next) => {
    assertBoard(req);
    assertCompanyAccess(req, String(req.params.companyId));
    next();
  });
  router.get(prefix, async (req, res) => {
    res.json(await svc.view(req.params.companyId as string, actor(req)));
  });
  router.patch(
    prefix + "/profile",
    validate(ventureProfilePatchSchema),
    async (req, res) => {
      res.json(
        await svc.profile(req.params.companyId as string, actor(req), req.body),
      );
    },
  );
  router.post(
    prefix + "/feedback",
    validate(ventureFeedbackSchema),
    async (req, res) => {
      res
        .status(201)
        .json(
          await svc.feedback(
            req.params.companyId as string,
            actor(req),
            req.body,
          ),
        );
    },
  );
  router.post(
    prefix + "/tasks",
    validate(ventureTaskSchema),
    async (req, res) => {
      res
        .status(201)
        .json(
          await svc.task(
            req.params.companyId as string,
            actor(req),
            req.body.kind,
            req.body.brief,
          ),
        );
    },
  );
  router.post(
    prefix + "/direction",
    validate(ventureDirectionSchema),
    async (req, res) => {
      res.json(
        await svc.direction(
          req.params.companyId as string,
          actor(req),
          req.body.direction,
        ),
      );
    },
  );
  router.post(
    prefix + "/review",
    validate(ventureReviewSchema),
    async (req, res) => {
      res.json(
        await svc.review(
          req.params.companyId as string,
          actor(req),
          req.body.stageKey,
          req.body.summary,
          req.body.documentId,
        ),
      );
    },
  );
  router.post(
    prefix + "/advance",
    validate(ventureAdvanceSchema),
    async (req, res) => {
      res.json(
        await svc.advance(
          req.params.companyId as string,
          actor(req),
          req.body.stageKey,
        ),
      );
    },
  );
  router.post(
    prefix + "/run-draft",
    validate(ventureRunDraftSchema),
    async (req, res) => {
      res
        .status(201)
        .json(
          await svc.runDraft(
            req.params.companyId as string,
            actor(req),
            req.body,
          ),
        );
    },
  );
  return router;
}
