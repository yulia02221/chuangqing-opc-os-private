import { Router } from "express";
import type { Request } from "express";
import { and, eq, sql, sum } from "drizzle-orm";
import {
  type Db,
  issues,
  opcCustomers,
  opcOrders,
  opcEntries,
  opcVentures,
  projects,
} from "@paperclipai/db";
import { ledgerUpdate } from "@paperclipai/shared/opc-ledger";
import { z } from "zod";
import { assertBoard, assertCompanyAccess, getActorInfo } from "./authz.js";
import { validate } from "../middleware/validate.js";
import { conflict, notFound, unprocessable } from "../errors.js";
import { logActivity } from "../services/activity-log.js";
import { businessSummary } from "../services/opc-accounting.js";
import { issueService } from "../services/issues.js";
import { applyLedgerUpdate, ledgerSnapshot, readBusinessRows } from "../services/opc-ledger.js";

const optional = z.string().trim().max(4000).nullish();
const label = z.string().trim().min(1).max(200);
const cents = z.number().int().positive().max(2147483647);
const customer = z
  .object({
    name: label,
    contact: optional,
    source: optional,
    needs: optional,
    product: optional,
    status: z.enum(["new", "contacted", "quoted", "won", "lost"]).optional(),
    owner: optional,
    lastContact: z.iso.date().nullish(),
    notes: optional,
  })
  .strict();
const order = z
  .object({
    customerId: z.uuid(),
    product: label,
    quantity: z.number().int().positive().max(10000000),
    amountCents: cents,
    status: z
      .enum(["pending", "confirmed", "delivering", "completed", "cancelled"])
      .optional(),
    deliveryDate: z.iso.date().nullish(),
    notes: optional,
    issueId: z.uuid().nullish(),
    projectId: z.uuid().nullish(),
  })
  .strict();
const entry = z
  .object({
    requestId: z.uuid().optional(),
    type: z.enum(["income", "expense"]),
    amountCents: cents,
    category: label,
    date: z.iso.date(),
    orderId: z.uuid().nullish(),
    projectId: z.uuid().nullish(),
    currency: z.literal("CNY").optional(),
    notes: optional,
    receipt: optional,
  })
  .strict();
export function opcBusinessRoutes(db: Db) {
  const router = Router();
  const base = "/companies/:companyId/opc/business";
  const scope = (req: Request) => {
    const id = z.uuid().parse(req.params.companyId);
    assertCompanyAccess(req, id);
    assertBoard(req);
    return id;
  };
  const audit = async (
    req: Request,
    companyId: string,
    action: string,
    entityId: string,
  ) => {
    const { actorType, actorId } = getActorInfo(req);
    await logActivity(db, {
      companyId,
      actorType,
      actorId,
      entityType: "opc_business",
      entityId,
      action,
    });
  };
  async function fulfillment(
    store: Db,
    req: Request,
    row: typeof opcOrders.$inferSelect,
  ) {
    if (
      row.issueId ||
      !["confirmed", "delivering", "completed"].includes(row.status)
    )
      return row;
    const [venture] = await store
      .select({ projectId: opcVentures.projectId })
      .from(opcVentures)
      .where(eq(opcVentures.companyId, row.companyId))
      .limit(1);
    const { actorId } = getActorInfo(req);
    const issue = await issueService(store).create(row.companyId, {
      title: "交付订单 · " + row.product,
      projectId: row.projectId ?? venture?.projectId,
      assigneeUserId: actorId,
      createdByUserId: actorId,
      responsibleUserId: actorId,
      status: row.status === "completed" ? "done" : "todo",
      description:
        "人工确认订单 " +
        row.id +
        "，数量 " +
        row.quantity +
        "。请在经营管理中核对交付要求并记录实际进度。",
    });
    return (
      await store
        .update(opcOrders)
        .set({ issueId: issue.id })
        .where(eq(opcOrders.id, row.id))
        .returning()
    )[0];
  }
  router.get(base, async (req, res) => {
    const companyId = scope(req);
    const { customers, orders, entries } = await db.transaction(tx =>
      readBusinessRows(tx as unknown as Db, companyId), { isolationLevel: "repeatable read" });
    res.json({
      customers: customers.map(({ ledgerDetails, ...row }) => row),
      orders: orders.map(({ ledgerDetails, ...row }) => row),
      entries: entries.map(({ ledgerDetails, ...row }) => row),
      summary: businessSummary(customers, orders, entries),
    });
  });
  router.get(base + "/ledger", async (req, res) => {
    const companyId = scope(req);
    const rows = await db.transaction(tx => readBusinessRows(tx as unknown as Db, companyId), {
      isolationLevel: "repeatable read",
    });
    res.set("Cache-Control", "private, no-store").json(ledgerSnapshot(rows));
  });
  router.patch(base + "/ledger", validate(ledgerUpdate), async (req, res) => {
    const companyId = scope(req);
    const update = ledgerUpdate.parse(req.body);
    const { actorType, actorId } = getActorInfo(req);
    const snapshot = await applyLedgerUpdate({
      db, companyId, update,
      fulfill: (store, row) => fulfillment(store, req, row),
      audit: (store, details) => logActivity(store, {
        companyId, actorId, actorType, entityType: "opc_business", entityId: companyId,
        action: update.import ? "opc.ledger.imported" : "opc.ledger.updated", details,
      }),
    });
    res.set("Cache-Control", "private, no-store").json(snapshot);
  });
  async function checkProject(store: Db, companyId: string, projectId: string | null | undefined) {
    if (!projectId) return;
    const [project] = await store.select({ id: projects.id }).from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.companyId, companyId)));
    if (!project) throw notFound("未找到项目");
  }
  router.post(base + "/customers", validate(customer), async (req, res) => {
    const companyId = scope(req);
    const [row] = await db
      .insert(opcCustomers)
      .values({ ...customer.parse(req.body), companyId })
      .returning();
    await audit(req, companyId, "opc.customer.created", row.id);
    res.status(201).json(row);
  });
  const customerImport = z.object({
    customers: z.array(customer).min(1).max(1000),
  });
  router.post(
    base + "/customers/import",
    validate(customerImport),
    async (req, res) => {
      const companyId = scope(req);
      const values = customerImport
        .parse(req.body)
        .customers.map((c) => ({ ...c, companyId }));
      await db.insert(opcCustomers).values(values);
      await audit(req, companyId, "opc.customers.imported", companyId);
      res.status(201).json({ count: values.length });
    },
  );
  const followup = z.object({ text: z.string().trim().min(1).max(4000) });
  router.post(
    base + "/customers/:id/followups",
    validate(followup),
    async (req, res) => {
      const companyId = scope(req),
        id = z.uuid().parse(req.params.id);
      const result = await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(opcCustomers)
          .where(
            and(eq(opcCustomers.companyId, companyId), eq(opcCustomers.id, id)),
          )
          .for("update");
        if (!row) throw notFound("未找到客户");
        const at = new Date().toISOString();
        return (
          await tx
            .update(opcCustomers)
            .set({
              followups: [
                ...row.followups,
                { ...followup.parse(req.body), at },
              ],
              lastContact: at.slice(0, 10),
            })
            .where(eq(opcCustomers.id, id))
            .returning()
        )[0];
      });
      await audit(req, companyId, "opc.customer.followup", id);
      res.status(201).json(result);
    },
  );
  router.patch(
    base + "/customers/:id",
    validate(customer.partial()),
    async (req, res) => {
      const companyId = scope(req);
      const changes = customer.partial().parse(req.body);
      if (!Object.keys(changes).length) throw unprocessable("未填写更新内容");
      const [row] = await db
        .update(opcCustomers)
        .set(changes)
        .where(
          and(
            eq(opcCustomers.companyId, companyId),
            eq(opcCustomers.id, z.uuid().parse(req.params.id)),
          ),
        )
        .returning();
      if (!row) throw notFound("未找到客户");
      await audit(req, companyId, "opc.customer.updated", row.id);
      res.json(row);
    },
  );
  router.delete(base + "/customers/:id", async (req, res) => {
    const companyId = scope(req),
      id = z.uuid().parse(req.params.id);
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(opcCustomers)
        .where(
          and(eq(opcCustomers.companyId, companyId), eq(opcCustomers.id, id)),
        )
        .for("update");
      if (!row) throw notFound("未找到客户");
      if (
        (
          await tx
            .select({ id: opcOrders.id })
            .from(opcOrders)
            .where(eq(opcOrders.customerId, id))
            .limit(1)
        ).length
      )
        throw conflict("客户关联了订单，请保留客户记录");
      await tx.delete(opcCustomers).where(eq(opcCustomers.id, id));
    });
    await audit(req, companyId, "opc.customer.deleted", id);
    res.sendStatus(204);
  });
  router.post(base + "/orders", validate(order), async (req, res) => {
    const companyId = scope(req),
      data = order.parse(req.body);
    const row = await db.transaction(async (tx) => {
      await checkProject(tx as unknown as Db, companyId, data.projectId);
      const [client] = await tx
        .select({ id: opcCustomers.id })
        .from(opcCustomers)
        .where(
          and(
            eq(opcCustomers.companyId, companyId),
            eq(opcCustomers.id, data.customerId),
          ),
        )
        .for("key share");
      if (!client) throw notFound("未找到客户");
      if (
        data.issueId &&
        !(
          await tx
            .select({ id: issues.id })
            .from(issues)
            .where(
              and(eq(issues.companyId, companyId), eq(issues.id, data.issueId)),
            )
        ).length
      )
        throw notFound("未找到履约任务");
      const [created] = await tx
        .insert(opcOrders)
        .values({ ...data, companyId })
        .returning();
      return fulfillment(tx as unknown as Db, req, created);
    });
    await audit(req, companyId, "opc.order.created", row.id);
    res.status(201).json(row);
  });
  const orderUpdate = order
    .pick({ status: true, deliveryDate: true, notes: true, issueId: true, projectId: true })
    .partial();
  router.patch(
    base + "/orders/:id",
    validate(orderUpdate),
    async (req, res) => {
      const companyId = scope(req),
        id = z.uuid().parse(req.params.id),
        changes = orderUpdate.parse(req.body);
      if (!Object.keys(changes).length) throw unprocessable("未填写更新内容");
      const updated = await db.transaction(async (tx) => {
        await checkProject(tx as unknown as Db, companyId, changes.projectId);
        const [row] = await tx
          .select()
          .from(opcOrders)
          .where(and(eq(opcOrders.id, id), eq(opcOrders.companyId, companyId)))
          .for("update");
        if (!row) throw notFound("未找到订单");
        if (
          changes.issueId &&
          !(
            await tx
              .select({ id: issues.id })
              .from(issues)
              .where(
                and(
                  eq(issues.companyId, companyId),
                  eq(issues.id, changes.issueId),
                ),
              )
          ).length
        )
          throw notFound("未找到履约任务");
        if (
          (changes.status === "cancelled" || changes.status === "pending") &&
          (
            await tx
              .select({ id: opcEntries.id })
              .from(opcEntries)
              .where(
                and(eq(opcEntries.orderId, id), eq(opcEntries.type, "income")),
              )
              .limit(1)
          ).length
        )
          throw conflict("已收款订单不能取消或退回待确认");
        const [updated] = await tx
          .update(opcOrders)
          .set(changes)
          .where(eq(opcOrders.id, id))
          .returning();
        return fulfillment(tx as unknown as Db, req, updated);
      });
      await audit(req, companyId, "opc.order.updated", id);
      res.json(updated);
    },
  );
  router.post(base + "/entries", validate(entry), async (req, res) => {
    const companyId = scope(req);
    const { requestId, ...data } = entry.parse(req.body);
    const { row, created } = await db.transaction(async (tx) => {
      await checkProject(tx as unknown as Db, companyId, data.projectId);
      if (requestId) {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext(${requestId}))`,
        );
        const [prior] = await tx
          .select()
          .from(opcEntries)
          .where(
            and(
              eq(opcEntries.id, requestId),
              eq(opcEntries.companyId, companyId),
            ),
          );
        if (prior) {
          const matches =
            prior.type === data.type &&
            prior.category === data.category &&
            prior.amountCents === data.amountCents &&
            prior.date === data.date &&
            prior.orderId === (data.orderId ?? null) &&
            prior.projectId === (data.projectId ?? null) &&
            prior.notes === (data.notes ?? null) &&
            prior.receipt === (data.receipt ?? null);
          if (!matches) throw conflict("此笔提交已使用，请核对原收支记录");
          return { row: prior, created: false };
        }
      }
      if (data.orderId) {
        const [o] = await tx
          .select()
          .from(opcOrders)
          .where(
            and(
              eq(opcOrders.companyId, companyId),
              eq(opcOrders.id, data.orderId),
            ),
          )
          .for("update");
        if (!o) throw notFound("未找到订单");
        if (data.type === "income") {
          if (["cancelled", "pending"].includes(o.status))
            throw conflict("请先确认有效订单");
          const [paid] = await tx
            .select({ cents: sum(opcEntries.amountCents) })
            .from(opcEntries)
            .where(
              and(eq(opcEntries.orderId, o.id), eq(opcEntries.type, "income")),
            );
          if (Number(paid.cents) + data.amountCents > o.amountCents)
            throw conflict("收款超过订单应收余额");
        }
      }
      const [record] = await tx
        .insert(opcEntries)
        .values({ ...data, companyId, id: requestId })
        .onConflictDoNothing()
        .returning();
      if (!record) throw conflict("请重新打开收支表单后提交");
      const { actorType, actorId } = getActorInfo(req);
      await logActivity(tx as unknown as Db, {
        companyId,
        actorType,
        actorId,
        entityType: "opc_business",
        entityId: record.id,
        action: "opc.entry.created",
      });
      return { row: record, created: true };
    });
    res.status(created ? 201 : 200).json(row);
  });
  return router;
}
