import { useRef, useState, type FormEvent } from "react";
import { Save } from "lucide-react";
import {
  createOutcomeSchema, outcomeCategories, type CreateOutcome, type OutcomeCategory,
  type OutcomeFields, type ProjectOutcome,
} from "@paperclipai/shared/opc-outcomes";
import { Action, Field, Modal, Problem } from "./Forms";
import { errorText } from "./model";

export const outcomeCategoryEntries = Object.entries(outcomeCategories) as [OutcomeCategory, string][];

function localDate() {
  const today = new Date();
  return [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}

const categoryExamples: Record<OutcomeCategory, string> = {
  delivery: "例如：发布预约系统 1.0",
  growth: "例如：发布首批内容并获得 20 个咨询",
  customer: "例如：签约首位付费客户",
  finance: "例如：将单次交付成本从 300 元降至 200 元",
  team: "例如：建立标准交付和验收流程",
  research: "例如：完成首轮用户访谈并验证需求",
  other: "例如：完成项目路演",
};

export function OutcomeEditor({ initial, category, projectName, onClose, onSave }: {
  initial?: ProjectOutcome;
  category: OutcomeCategory;
  projectName: string;
  onClose: () => void;
  onSave: (data: CreateOutcome) => Promise<void>;
}) {
  const [form, setForm] = useState<OutcomeFields>(() => initial ?? ({
    title: "", category, achievedOn: localDate(), owner: "", summary: "", impact: "", evidenceUrl: "",
    verified: false, featured: false,
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const id = useRef(initial?.id);

  function set<K extends keyof OutcomeFields>(key: K, value: OutcomeFields[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    id.current ??= crypto.randomUUID();
    const { title, category, achievedOn, owner, summary, impact, evidenceUrl, verified, featured } = form;
    const parsed = createOutcomeSchema.safeParse({
      id: id.current, title, category, achievedOn, owner, summary, impact, evidenceUrl, verified, featured,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "请检查成果信息。");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave(parsed.data);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={initial ? "编辑成果" : "记录成果"} description={projectName} onClose={() => { if (!saving) onClose(); }}>
      <form className="oa-editor" onSubmit={submit}>
        <Field label="成果名称"><input required maxLength={120} value={form.title} placeholder={categoryExamples[form.category]} onChange={(event) => set("title", event.target.value)} /></Field>
        <div className="opc-form-grid">
          <Field label="成果分类"><select value={form.category} onChange={(event) => set("category", event.target.value as OutcomeCategory)}>{outcomeCategoryEntries.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Field>
          <Field label="达成日期"><input required type="date" value={form.achievedOn} onChange={(event) => set("achievedOn", event.target.value)} /></Field>
        </div>
        <Field label="成果说明"><textarea rows={3} maxLength={4000} value={form.summary} placeholder="完成了什么？带来了什么变化？" onChange={(event) => set("summary", event.target.value)} /></Field>
        <div className="opc-form-grid">
          <Field label="量化结果"><input maxLength={240} value={form.impact} placeholder="如交付 3 个版本、转化率提升 5%" onChange={(event) => set("impact", event.target.value)} /></Field>
          <Field label="负责人"><input maxLength={80} value={form.owner} placeholder="姓名或岗位" onChange={(event) => set("owner", event.target.value)} /></Field>
        </div>
        <Field label="证据链接"><input type="url" maxLength={2048} value={form.evidenceUrl} placeholder="https://…" onChange={(event) => set("evidenceUrl", event.target.value)} /></Field>
        <div className="oa-checks">
          <label><input type="checkbox" checked={form.verified} onChange={(event) => set("verified", event.target.checked)} />已验证</label>
          <label><input type="checkbox" checked={form.featured} onChange={(event) => set("featured", event.target.checked)} />重点成果</label>
        </div>
        <Problem text={error} />
        <div className="opc-form-actions">
          <Action type="button" variant="outline" disabled={saving} onClick={onClose}>取消</Action>
          <Action type="submit" busy={saving}><Save size={16} />保存成果</Action>
        </div>
      </form>
    </Modal>
  );
}
