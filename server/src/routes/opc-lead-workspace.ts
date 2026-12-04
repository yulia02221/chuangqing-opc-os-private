import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Router, type Request } from "express";
import { opcCustomers, type Db } from "@paperclipai/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { resolvePaperclipInstanceRoot } from "../home-paths.js";
import { logger } from "../middleware/logger.js";
import { logActivity } from "../services/activity-log.js";
import { createLeadsMiddleware } from "../services/scripts/opc-leads/leads.mjs";
import { assertBoard, assertCompanyAccess, getActorInfo } from "./authz.js";
import { notFound, unprocessable } from "../errors.js";
import { ledgerRecordId } from "../services/opc-ledger.js";

const companyIdSchema = z.uuid();
const mountPath = "/companies/:companyId/opc/growth/lead-workspace";
const requestPath = /^\/api\/companies\/[^/]+\/opc\/growth\/lead-workspace(?:\/|$)/i;

export function isLeadWorkspaceRequest(path: string) {
  return requestPath.test(path);
}

export function opcLeadWorkspaceRoutes(dataRoot = join(resolvePaperclipInstanceRoot(), "opc-leads"), db?: Db) {
  const router = Router();
  const services = new Map<string, ReturnType<typeof createLeadsMiddleware>>();

  function serviceFor(companyId: string) {
    const current = services.get(companyId);
    if (current) return current;
    const service = createLeadsMiddleware({
      dataDir: join(dataRoot, companyId),
      mounted: true,
      async onProjectChange(request, projectId, action) {
        if (!db) return;
        const { actorType, actorId } = getActorInfo(request as Request);
        try {
          await logActivity(db, {
            companyId,
            actorType,
            actorId,
            entityType: "opc_lead_project",
            entityId: projectId,
            action,
          });
        } catch (error) {
          logger.error({ err: error, companyId, projectId, action }, "Could not record lead project activity");
        }
      },
    });
    services.set(companyId, service);
    return service;
  }

  router.post(mountPath + "/:leadId/customer", async (req, res) => {
    assertBoard(req);
    const companyId = companyIdSchema.parse(req.params.companyId);
    assertCompanyAccess(req, companyId);
    if (!db) throw notFound("客户管理服务不可用。");
    const leadId = z.string().min(1).max(150).parse(req.params.leadId);
    const lead = serviceFor(companyId).store.getLead(leadId);
    if (!lead) throw notFound("线索不存在。");
    if (lead.demo) throw unprocessable("示例线索不能纳入正式客户。");
    const id = ledgerRecordId(companyId, "lead", "lead-" + leadId);
    const { actorType, actorId } = getActorInfo(req);
    const result = await db.transaction(async tx => {
      const [created] = await tx.insert(opcCustomers).values({
        id, companyId, name: lead.author?.trim().slice(0, 200) || "待核实客户",
        source: lead.platform ?? "智能获客", needs: lead.content?.slice(0, 4000),
        notes: [lead.notes, lead.url && "原帖 " + lead.url].filter(Boolean).join("\n").slice(0, 4000),
        ledgerDetails: { tags: ["智能获客"] },
      }).onConflictDoNothing().returning({ id: opcCustomers.id, name: opcCustomers.name });
      if (!created) {
        const [existing] = await tx.select({ id: opcCustomers.id, name: opcCustomers.name })
          .from(opcCustomers).where(and(eq(opcCustomers.companyId, companyId), eq(opcCustomers.id, id)));
        if (!existing) throw unprocessable("无法建立客户档案。");
        return { customer: existing, created: false };
      }
      await logActivity(tx as unknown as Db, { companyId, actorType, actorId,
        entityType: "opc_business", entityId: id, action: "opc.customer.converted_from_lead", details: { leadId } });
      return { customer: created, created: true };
    });
    res.status(result.created ? 201 : 200).json(result);
  });

  router.use(mountPath, (req, res, next) => {
    assertBoard(req);
    const companyId = companyIdSchema.parse(req.params.companyId);
    assertCompanyAccess(req, companyId);
    return serviceFor(companyId)(req, res, next);
  });

  function start() {
    if (!existsSync(dataRoot)) return;
    try {
      for (const entry of readdirSync(dataRoot, { withFileTypes: true })) {
        if (!entry.isDirectory() || !companyIdSchema.safeParse(entry.name).success ||
          !existsSync(join(dataRoot, entry.name, "leads.sqlite3"))) continue;
        try {
          serviceFor(entry.name);
        } catch (error) {
          logger.warn({ err: error, companyId: entry.name }, "Could not resume lead workspace");
        }
      }
    } catch (error) {
      logger.warn({ err: error }, "Could not read saved lead workspaces");
    }
  }

  return {
    router,
    start,
    close() {
      for (const service of services.values()) service.close();
      services.clear();
    },
  };
}
