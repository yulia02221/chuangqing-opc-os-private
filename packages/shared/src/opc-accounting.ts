type Order = { id: string; amountCents: number; status: string };
type Entry = { orderId?: string | null; type: string; amountCents: number };
export function businessSummary(
  customers: { status: string }[],
  orders: Order[],
  entries: Entry[],
) {
  const confirmed = orders.filter((o) =>
    ["confirmed", "delivering", "completed"].includes(o.status),
  );
  const receipts = new Map<string, number>();
  let incomeCents = 0,
    expenseCents = 0;
  for (const e of entries) {
    if (e.type === "income") {
      incomeCents += e.amountCents;
      if (e.orderId)
        receipts.set(e.orderId, (receipts.get(e.orderId) ?? 0) + e.amountCents);
    } else expenseCents += e.amountCents;
  }
  return {
    incomeCents,
    expenseCents,
    cashCents: incomeCents - expenseCents,
    confirmedOrderCents: confirmed.reduce((sum, o) => sum + o.amountCents, 0),
    receivableCents: confirmed.reduce(
      (sum, o) => sum + Math.max(0, o.amountCents - (receipts.get(o.id) ?? 0)),
      0,
    ),
    confirmedOrders: confirmed.length,
    leads: customers.filter((c) => !["won", "lost"].includes(c.status)).length,
  };
}
