import { z } from "zod";

const id = z.string().regex(/^[a-z0-9_-]{1,100}$/i);
const optionalText = z.string().max(4000).nullable().optional();
const optionalDate = z.union([z.iso.date(), z.literal("")]).nullish();
const optionalId = id.nullish();
const amount = z.number().nonnegative().max(21474836.47);
const wholeCents = (value: number) => Math.abs(value * 100 - Math.round(value * 100)) < 0.00001;
const label = z.string().trim().min(1).max(200);
const profileValue = z.union([z.string().max(4000), z.array(z.string().max(1000)).max(40), z.number(), z.boolean(), z.null()]);

export const ledgerCustomer = z.object({
  id, name: label, createdAt: z.iso.date(), company: optionalText, contact: optionalText,
  channel: optionalText, tags: z.array(z.string().max(200)).max(40).optional(), note: optionalText,
  chats: z.array(z.object({
    src: z.string().max(100), name: z.string().max(400), text: z.string().max(60000), at: z.iso.date(),
  })).max(5).optional(),
  profile: z.record(z.string().max(100), profileValue).nullish(), profileAt: optionalDate,
});
export const ledgerOrder = z.object({
  id, no: optionalText, title: label, customerId: optionalId, projectId: z.uuid().nullish(), amount: amount.refine(wholeCents),
  status: z.enum(["quote", "signed", "delivering", "invoiced", "paid", "done", "cancelled"]),
  note: optionalText, createdAt: z.iso.date(), dueDate: optionalDate,
});
export const ledgerTransaction = z.object({
  id, date: z.iso.date(), type: z.enum(["in", "out"]), amount: amount.min(0.01).refine(wholeCents), category: label,
  account: optionalText, customerId: optionalId, orderId: optionalId, projectId: z.uuid().nullish(), note: optionalText,
});
export const ledgerUpdate = z.object({
  revision: z.string().regex(/^[0-9a-f]{64}$/),
  import: z.boolean().optional(),
  customers: z.array(ledgerCustomer).max(2000),
  orders: z.array(ledgerOrder).max(4000),
  txns: z.array(ledgerTransaction).max(8000),
  removed: z.object({
    customers: z.array(id).max(2000), orders: z.array(id).max(4000), txns: z.array(id).max(8000),
  }),
}).strict();
export type LedgerUpdate = z.infer<typeof ledgerUpdate>;
export type LedgerRows = Pick<LedgerUpdate, "customers" | "orders" | "txns">;
export type LedgerSnapshot = LedgerRows & { revision: string };
