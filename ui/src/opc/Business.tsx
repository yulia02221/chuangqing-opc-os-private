import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowUpRight,
  Download,
  Plus,
  Search,
  Upload,
  Wallet,
} from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "@/api/client";
import { Action, Field, Modal, Problem } from "./Forms";
import {
  displayStatus,
  errorText,
  money,
  opcPath,
  type Business,
  type Customer,
  type Order,
} from "./model";

export function csvDownload(file: string, rows: (string | number)[][]) {
  const escape = (v: string | number) =>
    '"' +
    String(
      typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? "'" + v : v,
    ).replaceAll('"', '""') +
    '"';
  const href = URL.createObjectURL(
    new Blob(
      ["\ufeff" + rows.map((row) => row.map(escape).join(",")).join("\r\n")],
      { type: "text/csv;charset=utf-8" },
    ),
  );
  const a = document.createElement("a");
  a.href = href;
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
export function csvRead(input: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    v = "",
    quoted = false;
  const text = input.replace(/^\ufeff/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        v += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === "," && !quoted) {
      row.push(v);
      v = "";
    } else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(v);
      rows.push(row);
      row = [];
      v = "";
    } else v += c;
  }
  if (quoted) throw new Error("CSV 包含未闭合的引号");
  row.push(v);
  rows.push(row);
  return rows.filter((r) => r.some((x) => x.trim().length));
}
const customerKeys = [
  "name",
  "contact",
  "source",
  "needs",
  "product",
  "status",
  "owner",
  "lastContact",
  "notes",
] as const;
const customerLabels = [
  "客户名称",
  "联系方式",
  "客户来源",
  "需求描述",
  "意向产品",
  "客户状态",
  "负责人",
  "最近联系日期",
  "备注",
];
const customerStatuses = ["new", "contacted", "quoted", "won", "lost"];
const orderStatuses: Record<string, string> = {
  pending: "待确认",
  confirmed: "已确认",
  delivering: "交付中",
  completed: "已完成",
  cancelled: "已取消",
};
type Mode =
  | { kind: "customer"; item?: Customer }
  | { kind: "order"; item?: Order; customerId?: string }
  | { kind: "entry"; orderId?: string; requestId: string }
  | { kind: "followup"; item: Customer }
  | { kind: "delete"; item: Customer };
export function BusinessPage({
  id,
  data,
  tab,
  reload,
  native,
  notify,
}: {
  id: string;
  data: Business;
  tab: number;
  reload: () => Promise<unknown>;
  native: (path: string) => string;
  notify: (s: string) => void;
}) {
  const [mode, setMode] = useState<Mode | null>(null),
    [term, setTerm] = useState(""),
    [filter, setFilter] = useState(""),
    [month, setMonth] = useState(""),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null),
    base = opcPath(id) + "/business";
  useEffect(() => {
    setMode(null);
    setTerm("");
    setFilter("");
    setErr("");
  }, [id, tab]);
  const customers = data.customers.filter(
    (c) =>
      (!filter || filter === c.status) &&
      [c.name, c.contact, c.source, c.product].some((v) =>
        v?.toLowerCase().includes(term.toLowerCase()),
      ),
  );
  const entries = data.entries.filter(
    (v) =>
      (!month || v.date.startsWith(month)) && (!filter || v.type === filter),
  );
  const today = new Date(),
    localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!mode || busy) return;
    setBusy(true);
    setErr("");
    const f = new FormData(e.currentTarget),
      val = (k: string) => String(f.get(k) ?? "").trim();
    try {
      if (mode.kind === "customer") {
        const body = Object.fromEntries(
          customerKeys
            .map((k) => [k, val(k)])
            .filter(([k, v]) => k !== "lastContact" || v),
        );
        if (mode.item)
          await api.patch(base + "/customers/" + mode.item.id, body);
        else await api.post(base + "/customers", body);
      } else if (mode.kind === "order") {
        const body = {
          customerId: val("customerId"),
          product: val("product"),
          quantity: Number(val("quantity")),
          amountCents: Math.round(Number(val("amount")) * 100),
          status: val("status"),
          deliveryDate: val("deliveryDate") || undefined,
          notes: val("notes"),
          issueId: val("issueId") || undefined,
        };
        if (mode.item) await api.patch(base + "/orders/" + mode.item.id, body);
        else await api.post(base + "/orders", body);
      } else if (mode.kind === "entry")
        await api.post(base + "/entries", {
          requestId: mode.requestId,
          type: val("type"),
          amountCents: Math.round(Number(val("amount")) * 100),
          category: val("category"),
          date: val("date"),
          orderId: val("orderId") || undefined,
          notes: val("notes"),
          receipt: val("receipt") || undefined,
        });
      else if (mode.kind === "followup")
        await api.post(base + "/customers/" + mode.item.id + "/followups", {
          text: val("followup"),
        });
      else await api.delete(base + "/customers/" + mode.item.id);
      setMode(null);
      await reload();
      notify("经营记录已更新");
    } catch (ex) {
      setErr(errorText(ex));
    } finally {
      setBusy(false);
    }
  }
  async function importFile(f: File) {
    setBusy(true);
    setErr("");
    try {
      if (f.size > 1024 * 1024) throw new Error("单个 CSV 文件限 1 MB");
      const [cols, ...rows] = csvRead(await f.text());
      if (!cols || !rows.length || !cols.includes("客户名称"))
        throw new Error(
          "需要“客户名称”列和至少一行数据，可先导出 CSV 查看列名。",
        );
      const batch = rows.map((r, i) => {
        const c: Record<string, string> = {};
        customerKeys.forEach((k, j) => {
          const s = r[cols.indexOf(customerLabels[j])]?.trim();
          if (s)
            c[k] =
              k === "status"
                ? (customerStatuses.find((a) => displayStatus(a) === s) ?? s)
                : s;
        });
        if (!c.name) throw new Error("第 " + (i + 2) + " 行缺少客户名称");
        return c;
      });
      await api.post(base + "/customers/import", { customers: batch });
      await reload();
      notify("已导入 " + batch.length + " 位客户");
    } catch (ex) {
      setErr(errorText(ex));
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  }
  function exportData() {
    if (tab === 0)
      csvDownload("客户记录.csv", [
        customerLabels,
        ...customers.map((c) =>
          customerKeys.map((k) =>
            k === "status" ? displayStatus(c.status) : (c[k] ?? ""),
          ),
        ),
      ]);
    else
      csvDownload("财务收支.csv", [
        ["日期", "类型", "分类", "金额（元）", "说明"],
        ...entries.map((e) => [
          e.date,
          e.type === "income" ? "收入" : "支出",
          e.category,
          e.amountCents / 100,
          e.notes ?? "",
        ]),
      ]);
  }
  const rowAction = (label: string, click: () => void) => (
    <button className="opc-text-btn" type="button" onClick={click}>
      {label}
    </button>
  );
  const empty = (text: string) => (
    <div className="opc-empty">
      <Wallet />
      <strong>{text}</strong>
    </div>
  );
  return (
    <section className="opc-panel">
      <div className="opc-panel-head">
        <h2>{["客户档案", "订单记录", "收支流水", "成本分析"][tab]}</h2>
        <div className="opc-tools">
          {(tab === 0 || tab === 2) && (
            <button onClick={exportData}>
              <Download />
              导出
            </button>
          )}
          {tab === 0 && (
            <>
              <button disabled={busy} onClick={() => file.current?.click()}>
                <Upload />
                导入 CSV
              </button>
              <input
                type="file"
                hidden
                ref={file}
                accept=".csv,text/csv"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void importFile(f);
                }}
              />
            </>
          )}
          {tab < 3 && (
            <Action
              size="sm"
              onClick={() => {
                setErr("");
                setMode(
                  tab === 0
                    ? { kind: "customer" }
                    : tab === 1
                      ? { kind: "order" }
                      : { kind: "entry", requestId: crypto.randomUUID() },
                );
              }}
            >
              <Plus />
              {["新增客户", "创建订单", "记一笔"][tab]}
            </Action>
          )}
        </div>
      </div>
      {!mode && <Problem text={err} />}
      {tab === 0 && (
        <>
          <div className="opc-filters">
            <label>
              <Search />
              <input
                aria-label="搜索客户"
                placeholder="搜索名称、来源或产品"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </label>
            <select
              aria-label="筛选客户状态"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">全部状态</option>
              {customerStatuses.map((s) => (
                <option value={s} key={s}>
                  {displayStatus(s)}
                </option>
              ))}
            </select>
          </div>
          {!customers.length ? (
            empty("暂无匹配的客户记录")
          ) : (
            <div className="opc-table-wrap">
              <table>
                <thead>
                  <tr>
                    {["客户名称", "来源", "意向产品", "状态", "操作"].map(
                      (v) => (
                        <th key={v}>{v}</th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {customers.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <b>{c.name}</b>
                        <small>{c.contact}</small>
                      </td>
                      <td>{c.source || "—"}</td>
                      <td>{c.product || "—"}</td>
                      <td>{displayStatus(c.status)}</td>
                      <td>
                        {rowAction("编辑", () =>
                          setMode({ kind: "customer", item: c }),
                        )}
                        {rowAction("跟进", () => {
                          setErr("");
                          setMode({ kind: "followup", item: c });
                        })}
                        {rowAction("建单", () =>
                          setMode({ kind: "order", customerId: c.id }),
                        )}
                        {rowAction("删除", () =>
                          setMode({ kind: "delete", item: c }),
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {tab === 1 &&
        (!data.orders.length ? (
          empty("暂无订单，成交确认后可创建订单")
        ) : (
          <div className="opc-table-wrap">
            <table>
              <thead>
                <tr>
                  {["产品 / 客户", "金额", "已收款", "履约状态", "操作"].map(
                    (v) => (
                      <th key={v}>{v}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {data.orders.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <b>{o.product}</b>
                      <small>
                        {
                          data.customers.find((c) => c.id === o.customerId)
                            ?.name
                        }
                      </small>
                    </td>
                    <td>{money(o.amountCents)}</td>
                    <td>
                      {money(
                        data.entries
                          .filter(
                            (e) => e.orderId === o.id && e.type === "income",
                          )
                          .reduce((s, e) => s + e.amountCents, 0),
                      )}
                    </td>
                    <td>{orderStatuses[o.status] || o.status}</td>
                    <td>
                      {rowAction("编辑", () =>
                        setMode({ kind: "order", item: o }),
                      )}
                      {o.status !== "cancelled" &&
                        rowAction("收款", () =>
                          setMode({
                            kind: "entry",
                            orderId: o.id,
                            requestId: crypto.randomUUID(),
                          }),
                        )}
                      {o.issueId && (
                        <Link to={native("/issues/" + o.issueId)}>
                          履约任务
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      {tab === 2 && (
        <>
          <div className="opc-filters">
            <input
              type="month"
              aria-label="筛选月份"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
            <select
              value={filter}
              aria-label="收支类型"
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">全部收支</option>
              <option value="income">收入</option>
              <option value="expense">支出</option>
            </select>
          </div>
          {!entries.length ? (
            empty("暂无符合条件的收支流水")
          ) : (
            <div className="opc-table-wrap">
              <table>
                <thead>
                  <tr>
                    {["日期", "类别", "金额", "说明"].map((v) => (
                      <th key={v}>{v}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.id}>
                      <td>{e.date.slice(0, 10)}</td>
                      <td>{e.category}</td>
                      <td>
                        {e.type === "income" ? "+" : "−"}
                        {money(e.amountCents)}
                      </td>
                      <td>{e.notes || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {tab === 3 && (
        <div className="opc-resource">
          <Wallet />
          <div>
            <h3>已记录经营支出</h3>
            <strong>{money(data.summary.expenseCents)}</strong>
            <p>模型报告的调用成本单独统计，不重复计入现金支出。</p>
            <Link to={native("/activity/costs")}>
              查看员工与项目成本 <ArrowUpRight size={15} />
            </Link>
            <Link to={native("/activity/budgets")}>
              管理执行预算 <ArrowUpRight size={15} />
            </Link>
          </div>
        </div>
      )}
      {mode && (
        <Modal
          title={
            mode.kind === "customer"
              ? mode.item
                ? "编辑客户"
                : "新增客户"
              : mode.kind === "order"
                ? mode.item
                  ? "修改订单"
                  : "创建订单"
                : mode.kind === "entry"
                  ? "记录实际收支"
                  : mode.kind === "followup"
                    ? "客户跟进记录"
                    : "删除客户档案"
          }
          onClose={() => {
            if (!busy) setMode(null);
          }}
        >
          <form className="opc-form" onSubmit={save}>
            {mode.kind === "customer" && (
              <div className="opc-form-grid">
                {customerKeys.map((k, i) => (
                  <Field label={customerLabels[i]} key={k}>
                    {k === "status" ? (
                      <select
                        name={k}
                        defaultValue={mode.item?.status ?? "new"}
                      >
                        {customerStatuses.map((s) => (
                          <option key={s} value={s}>
                            {displayStatus(s)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        name={k}
                        type={k === "lastContact" ? "date" : "text"}
                        required={k === "name"}
                        defaultValue={
                          k === "lastContact"
                            ? mode.item?.lastContact?.slice(0, 10)
                            : (mode.item?.[k] ?? "")
                        }
                      />
                    )}
                  </Field>
                ))}
              </div>
            )}
            {mode.kind === "order" && (
              <>
                <Field label="关联客户">
                  <select
                    name="customerId"
                    required
                    defaultValue={
                      mode.item?.customerId ?? mode.customerId ?? ""
                    }
                  >
                    <option value="">请选择已确认的客户</option>
                    {data.customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="opc-form-grid">
                  <Field label="产品名称">
                    <input
                      name="product"
                      required
                      defaultValue={mode.item?.product}
                    />
                  </Field>
                  <Field label="数量">
                    <input
                      name="quantity"
                      type="number"
                      min="1"
                      required
                      defaultValue={mode.item?.quantity ?? 1}
                    />
                  </Field>
                  <Field label="订单总额（元）">
                    <input
                      name="amount"
                      type="number"
                      step=".01"
                      min=".01"
                      required
                      defaultValue={
                        mode.item ? mode.item.amountCents / 100 : ""
                      }
                    />
                  </Field>
                  <Field label="履约状态">
                    <select
                      name="status"
                      defaultValue={mode.item?.status ?? "pending"}
                    >
                      {Object.entries(orderStatuses).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="交付日期">
                    <input
                      name="deliveryDate"
                      type="date"
                      defaultValue={mode.item?.deliveryDate?.slice(0, 10)}
                    />
                  </Field>
                  <Field label="履约任务 ID（可选）">
                    <input name="issueId" defaultValue={mode.item?.issueId} />
                  </Field>
                </div>
                <Field label="备注">
                  <textarea
                    name="notes"
                    defaultValue={
                      (mode.item as (Order & { notes?: string }) | undefined)
                        ?.notes
                    }
                  />
                </Field>
              </>
            )}
            {mode.kind === "entry" && (
              <>
                <div className="opc-form-grid">
                  <Field label="收支方向">
                    <select name="type" defaultValue="income">
                      <option value="income">实际收入</option>
                      <option value="expense" disabled={!!mode.orderId}>
                        实际支出
                      </option>
                    </select>
                  </Field>
                  <Field label="金额（元）">
                    <input
                      required
                      name="amount"
                      type="number"
                      min=".01"
                      step=".01"
                    />
                  </Field>
                  <Field label="日期">
                    <input
                      required
                      name="date"
                      type="date"
                      defaultValue={localDate}
                    />
                  </Field>
                  <Field label="分类">
                    <input
                      name="category"
                      required
                      placeholder="例如：服务收入"
                    />
                  </Field>
                </div>
                <Field label="关联订单">
                  <select name="orderId" defaultValue={mode.orderId ?? ""}>
                    <option value="">无关联订单</option>
                    {data.orders
                      .filter((o) => o.status !== "cancelled")
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.product} · {money(o.amountCents)}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="说明">
                  <textarea name="notes" />
                </Field>
                <Field label="凭证说明或链接">
                  <input name="receipt" />
                </Field>
              </>
            )}
            {mode.kind === "followup" && (
              <>
                <div className="opc-kv">
                  {mode.item.followups?.length ? (
                    mode.item.followups.map((v, i) => (
                      <div key={i}>
                        <span>
                          {new Date(v.at).toLocaleDateString("zh-CN")}
                        </span>
                        <b>{v.text}</b>
                      </div>
                    ))
                  ) : (
                    <p>暂无跟进记录</p>
                  )}
                </div>
                <Field label="本次沟通情况">
                  <textarea name="followup" required maxLength={4000} />
                </Field>
              </>
            )}
            {mode.kind === "delete" && (
              <p>确认删除「{mode.item.name}」的客户档案？</p>
            )}
            <Problem text={err} />
            <div className="opc-actions">
              <Action
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setMode(null)}
              >
                取消
              </Action>
              <Action type="submit" busy={busy}>
                {mode.kind === "delete" ? "确认删除" : "保存记录"}
              </Action>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
