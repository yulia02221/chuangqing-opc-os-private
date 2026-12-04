import { Router, type Request, type Response } from "express";
import { and, desc, eq } from "drizzle-orm";
import { opcProjectOutcomes as outcomes, projects, type Db } from "@paperclipai/db";
import { createOutcomeSchema, updateOutcomeSchema, type CreateOutcome, type UpdateOutcome } from "@paperclipai/shared/opc-outcomes";
import { conflict, notFound } from "../errors.js";
import { validate } from "../middleware/validate.js";
import { accessService } from "../services/access.js";
import { logActivity, publishActivity, type ActivityPublication } from "../services/activity-log.js";
import { assertBoard, getAccessibleResource, getActorInfo } from "./authz.js";

const resource = "/projects/:projectId/opc/outcomes";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function opcOutcomeRoutes(db: Db) {
  const router = Router();
  const access = accessService(db);

  async function projectFor(req: Request, res: Response) {
    assertBoard(req);
    const projectId = String(req.params.projectId);
    if (!uuid.test(projectId)) throw notFound("找不到项目。");
    const project = await getAccessibleResource(req, res, db
      .select({ id: projects.id, companyId: projects.companyId })
      .from(projects).where(eq(projects.id, projectId)).limit(1)
      .then(([row]) => row), "找不到项目。");
    if (!project) return null;
    const decision = await access.decide({
      actor: req.actor,
      action: "project:read",
      resource: { type: "project", projectId: project.id, companyId: project.companyId },
    });
    if (!decision.allowed) throw notFound("找不到项目。");
    return project;
  }

  const scope = (project: { companyId: string; id: string }) =>
    and(eq(outcomes.companyId, project.companyId), eq(outcomes.projectId, project.id));

  router.get(resource, async (req, res) => {
    const project = await projectFor(req, res);
    if (!project) return;
    res.set("Cache-Control", "private, no-store");
    res.json(await db.select().from(outcomes).where(scope(project))
      .orderBy(desc(outcomes.achievedOn), desc(outcomes.createdAt), desc(outcomes.id)));
  });

  router.post(resource, validate(createOutcomeSchema), async (req, res) => {
    const project = await projectFor(req, res);
    if (!project) return;
    const input: CreateOutcome = req.body;
    const publications: ActivityPublication[] = [];
    const actor = getActorInfo(req);
    const result = await db.transaction(async (tx) => {
      const [created] = await tx.insert(outcomes).values({
        ...input, companyId: project.companyId, projectId: project.id,
      }).onConflictDoNothing({ target: outcomes.id }).returning();
      if (!created) {
        const [prior] = await tx.select().from(outcomes).where(and(scope(project), eq(outcomes.id, input.id)));
        if (!prior) throw conflict("保存冲突，请重新打开录入表单。");
        return { row: prior, created: false };
      }
      await logActivity(tx as unknown as Db, {
        companyId: project.companyId, actorType: actor.actorType, actorId: actor.actorId,
        action: "project.outcome_created", entityType: "project", entityId: project.id,
        details: { outcomeId: created.id, category: created.category },
      }, publications);
      return { row: created, created: true };
    });
    publications.forEach(publishActivity);
    res.status(result.created ? 201 : 200).json(result.row);
  });

  router.patch(resource + "/:outcomeId", validate(updateOutcomeSchema), async (req, res) => {
    const project = await projectFor(req, res);
    if (!project) return;
    const id = String(req.params.outcomeId);
    if (!uuid.test(id)) throw notFound("找不到该成果记录。");
    const { revision, archived, ...input }: UpdateOutcome = req.body;
    const actor = getActorInfo(req);
    const publications: ActivityPublication[] = [];
    const row = await db.transaction(async (tx) => {
      const identity = and(scope(project), eq(outcomes.id, id));
      const [updated] = await tx.update(outcomes).set({
        ...input,
        ...(archived === undefined ? {} : { archivedAt: archived ? new Date() : null }),
        revision: revision + 1,
        updatedAt: new Date(),
      }).where(and(identity, eq(outcomes.revision, revision))).returning();
      if (!updated) {
        const [existing] = await tx.select({ id: outcomes.id }).from(outcomes).where(identity);
        if (!existing) throw notFound("找不到该成果记录。");
        throw conflict("这条成果刚被更新，请刷新后再修改。");
      }
      await logActivity(tx as unknown as Db, {
        companyId: project.companyId, actorType: actor.actorType, actorId: actor.actorId,
        action: archived === true ? "project.outcome_archived" : archived === false ? "project.outcome_restored" : "project.outcome_updated",
        entityType: "project", entityId: project.id, details: { outcomeId: id },
      }, publications);
      return updated;
    });
    publications.forEach(publishActivity);
    res.json(row);
  });

  return router;
}
