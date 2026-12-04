import { createHash } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { issues, opcCustomers, opcEntries, opcOrders, projects, type Db } from "@paperclipai/db";
import type { LedgerRows, LedgerSnapshot, LedgerUpdate } from "@paperclipai/shared/opc-ledger";
import { z } from "zod";
import { conflict, unprocessable } from "../errors.js";

const fromStatus: Record<string, LedgerRows["orders"][number]["status"]> = {
  pending: "quote", confirmed: "signed", delivering: "delivering", completed: "done", cancelled: "cancelled",
};
const toStatus = {
  quote: "pending", signed: "confirmed", delivering: "delivering",
  invoiced: "delivering", paid: "completed", done: "completed", cancelled: "cancelled",
};
const dateOnly = (value: Date) => value.toISOString().slice(0, 10);
const cents = (amount: number) => Math.round(amount * 100);
const uuid = z.uuid();

export async function readBusinessRows(db: Db, companyId: string) {
  const [customers, orderRows, entryRows] = await Promise.all([
    db.select().from(opcCustomers).where(eq(opcCustomers.companyId, companyId)).orderBy(desc(opcCustomers.createdAt), opcCustomers.id),
    db.select({ order: opcOrders, linkedProject: issues.projectId }).from(opcOrders)
      .leftJoin(issues, and(eq(issues.id, opcOrders.issueId), eq(issues.companyId, companyId)))
      .where(eq(opcOrders.companyId, companyId)).orderBy(desc(opcOrders.createdAt), opcOrders.id),
    db.select().from(opcEntries).where(eq(opcEntries.companyId, companyId))
      .orderBy(desc(opcEntries.date), desc(opcEntries.createdAt), opcEntries.id),
  ]);
  const orders = orderRows.map(({ order, linkedProject }) => ({ ...order, projectId: order.projectId ?? linkedProject }));
  const ordersById = new Map(orders.map(order => [order.id, order]));
  const entries = entryRows.map(entry => ({
    ...entry, projectId: (entry.orderId ? ordersById.get(entry.orderId)?.projectId : null) ?? entry.projectId,
  }));
  return { customers, orders, entries };
}

export function ledgerSnapshot(rows: Awaited<ReturnType<typeof readBusinessRows>>): LedgerSnapshot {
  const orderCustomers = new Map(rows.orders.map(order => [order.id, order.customerId]));
  const customers = rows.customers.map(({ ledgerDetails, id, name, createdAt, contact, source, notes, product }) => ({
    tags: product ? [product] : [], ...ledgerDetails, id, name, contact, channel: source, note: notes, createdAt: dateOnly(createdAt),
  })) as LedgerRows["customers"];
  const orders = rows.orders.map(({ ledgerDetails, id, product, customerId, projectId, amountCents, status, deliveryDate, notes, createdAt }) => {
    const displayed = ledgerDetails?.stage as keyof typeof toStatus | undefined;
    return {
      no: String(ledgerDetails?.no || "O-" + id.slice(0, 8).toUpperCase()), id, title: product, customerId, projectId,
      amount: amountCents / 100, status: displayed && toStatus[displayed] === status ? displayed : fromStatus[status] ?? "quote",
      dueDate: deliveryDate, note: notes, createdAt: dateOnly(createdAt),
    };
  });
  const txns = rows.entries.map(({ ledgerDetails, id, date, type, amountCents, category, orderId, projectId, notes }) => ({
    id, date, type: type === "income" ? "in" as const : "out" as const, amount: amountCents / 100, category,
    account: typeof ledgerDetails?.account === "string" ? ledgerDetails.account : "其他",
    customerId: orderId ? orderCustomers.get(orderId) ?? null : typeof ledgerDetails?.customerId === "string" ? ledgerDetails.customerId : null,
    orderId, projectId, note: notes,
  }));
  const data: LedgerRows = { customers, orders, txns };
  return { ...data, revision: createHash("sha256").update(JSON.stringify(rows)).digest("hex") };
}

export function ledgerRecordId(companyId: string, kind: string, id: string) {
  if (uuid.safeParse(id).success) return id;
  const bytes = createHash("sha256").update([companyId, kind, id].join(":")).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export async function applyLedgerUpdate(input: {
  db: Db;
  companyId: string;
  update: LedgerUpdate;
  fulfill: (db: Db, order: typeof opcOrders.$inferSelect) => Promise<unknown>;
  audit: (db: Db, counts: Record<string, number>) => Promise<unknown>;
}) {
  const { db, companyId, update } = input;
  const perform = () => db.transaction(async tx => {
    const store = tx as unknown as Db;
    // Serializes ledger writers. Serializable isolation also protects against changes from native CRUD.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"opc-ledger:" + companyId}))`);
    const rows = await readBusinessRows(store, companyId);
    const snapshot = ledgerSnapshot(rows);
    if (!update.import && snapshot.revision !== update.revision) throw conflict("账本已在其他窗口更新，请核对最新数据再提交。");
    const keys = {
      customers: new Map(rows.customers.map(row => [row.id, row])),
      orders: new Map(rows.orders.map(row => [row.id, row])),
      txns: new Map(rows.entries.map(row => [row.id, row])),
    };
    const idFor = (kind: keyof LedgerRows, id: string) => update.import ? ledgerRecordId(companyId, kind, id) : uuid.parse(id);
    const relatedId = (kind: keyof LedgerRows, id: string | null | undefined) => id ? idFor(kind, id) : null;
    const changed = <T extends { id: string }>(kind: keyof LedgerRows, values: T[]) => {
      const ids = new Set<string>();
      return values.map(value => ({ ...value, id: idFor(kind, value.id) })).filter(value => {
        if (ids.has(value.id)) throw unprocessable("账本中有重复记录编号。");
        ids.add(value.id);
        return !update.import || !keys[kind].has(value.id);
      });
    };
    const customers = changed("customers", update.customers);
    const orders = changed("orders", update.orders);
    const txns = changed("txns", update.txns);
    const removed = (kind: keyof LedgerRows) => update.import ? [] : [...new Set(update.removed[kind].map(id => idFor(kind, id)))].filter(id => keys[kind].has(id));
    const deletedCustomers = removed("customers");
    const deletedOrders = removed("orders");
    const deletedEntries = removed("txns");
    const customerIds = new Set([...keys.customers.keys(), ...customers.map(row => row.id)]);
    deletedCustomers.forEach(id => customerIds.delete(id));
    const projectIds = new Set((await tx.select({ id: projects.id }).from(projects)
      .where(eq(projects.companyId, companyId))).map(row => row.id));
    const ensureProject = (projectId?: string | null) => {
      if (projectId && !projectIds.has(projectId)) throw unprocessable("项目不属于当前工作区。");
      return projectId || null;
    };
    const changedOrders = orders.map(row => {
      const customerId = relatedId("customers", row.customerId);
      if (customerId && !customerIds.has(customerId)) throw unprocessable("找不到订单关联的客户。");
      return { ...row, customerId, projectId: ensureProject(row.projectId) };
    });
    const finalOrders = new Map(snapshot.orders.map(row => [row.id, row]));
    changedOrders.forEach(row => finalOrders.set(row.id, row));
    deletedOrders.forEach(id => finalOrders.delete(id));
    const changedEntries = txns.map(row => {
      const orderId = relatedId("orders", row.orderId);
      const order = orderId ? finalOrders.get(orderId) : undefined;
      if (orderId && !order) throw unprocessable("找不到流水关联的订单。");
      const customerId = order ? order.customerId : relatedId("customers", row.customerId);
      if (customerId && !customerIds.has(customerId)) throw unprocessable("找不到流水关联的客户。");
      return { ...row, orderId, customerId, projectId: order ? null : ensureProject(row.projectId) };
    });
    const entries = new Map(snapshot.txns.map(row => [row.id, row]));
    changedEntries.forEach(row => entries.set(row.id, row));
    deletedEntries.forEach(id => entries.delete(id));
    const receiptTotals = new Map<string, number>();
    for (const row of entries.values()) {
      if (row.type === "in" && row.orderId) receiptTotals.set(row.orderId, (receiptTotals.get(row.orderId) ?? 0) + cents(row.amount));
    }
    const touchedOrders = new Set([...changedOrders.map(row => row.id), ...changedEntries.map(row => row.orderId)]);
    for (const id of touchedOrders) {
      const order = id ? finalOrders.get(id) : undefined;
      if (!order || update.import) continue;
      const received = receiptTotals.get(order.id) ?? 0;
      if (received && ["quote", "cancelled"].includes(order.status)) throw conflict("已有回款，请保留有效订单。");
      if (received > cents(order.amount)) throw conflict("累计回款超过订单金额，请核对。");
    }

    for (const row of customers) {
      const { id, name, createdAt, channel, contact, note, ...ledgerDetails } = row;
      const data = { name, source: channel || null, contact: contact || null, notes: note || null, ledgerDetails };
      if (keys.customers.has(id)) await tx.update(opcCustomers).set(data).where(and(eq(opcCustomers.companyId, companyId), eq(opcCustomers.id, id)));
      else await tx.insert(opcCustomers).values({ ...data, companyId, id, createdAt: new Date(createdAt) });
    }
    for (const row of changedOrders) {
      const existing = keys.orders.get(row.id);
      const data = { customerId: row.customerId, projectId: row.projectId, product: row.title,
        amountCents: cents(row.amount), status: toStatus[row.status], deliveryDate: row.dueDate || null,
        notes: row.note || null, ledgerDetails: { no: row.no, stage: row.status } };
      const [stored] = existing
        ? await tx.update(opcOrders).set(data).where(and(eq(opcOrders.companyId, companyId), eq(opcOrders.id, row.id))).returning()
        : await tx.insert(opcOrders).values({ ...data, id: row.id, companyId, quantity: 1, createdAt: new Date(row.createdAt) }).returning();
      if (!existing || existing.status !== data.status) await input.fulfill(store, stored!);
    }
    for (const row of changedEntries) {
      const data = { orderId: row.orderId, projectId: row.projectId, date: row.date,
        amountCents: cents(row.amount), type: row.type === "in" ? "income" : "expense", category: row.category,
        notes: row.note || null, ledgerDetails: { account: row.account, customerId: row.customerId } };
      if (keys.txns.has(row.id)) await tx.update(opcEntries).set(data).where(and(eq(opcEntries.companyId, companyId), eq(opcEntries.id, row.id)));
      else await tx.insert(opcEntries).values({ ...data, id: row.id, companyId });
    }
    if (deletedEntries.length) await tx.delete(opcEntries).where(and(eq(opcEntries.companyId, companyId), inArray(opcEntries.id, deletedEntries)));
    for (const id of deletedOrders) {
      await tx.update(opcEntries).set({ orderId: null, projectId: finalOrders.get(id)?.projectId ?? keys.orders.get(id)?.projectId })
        .where(and(eq(opcEntries.companyId, companyId), eq(opcEntries.orderId, id)));
    }
    if (deletedOrders.length) await tx.delete(opcOrders).where(and(eq(opcOrders.companyId, companyId), inArray(opcOrders.id, deletedOrders)));
    if (deletedCustomers.length) {
      await tx.update(opcOrders).set({ customerId: null }).where(and(eq(opcOrders.companyId, companyId), inArray(opcOrders.customerId, deletedCustomers)));
      await tx.delete(opcCustomers).where(and(eq(opcCustomers.companyId, companyId), inArray(opcCustomers.id, deletedCustomers)));
    }
    const counts = { customers: customers.length, orders: changedOrders.length, entries: changedEntries.length,
      removed: deletedCustomers.length + deletedOrders.length + deletedEntries.length };
    if (Object.values(counts).some(Boolean)) await input.audit(store, counts);
    return ledgerSnapshot(await readBusinessRows(store, companyId));
  }, { isolationLevel: "serializable" });
  for (let attempt = 0; ; attempt++) {
    try { return await perform(); }
    catch (error) {
      const cause = typeof error === "object" && error !== null && "cause" in error ? error.cause : null;
      const code = typeof error === "object" && error !== null && "code" in error ? error.code :
        typeof cause === "object" && cause !== null && "code" in cause ? cause.code : null;
      if (code === "23505") throw conflict("记录编号已存在，请刷新账本后再试。");
      if (code !== "40001" || attempt === 2) throw error;
    }
  }
}
