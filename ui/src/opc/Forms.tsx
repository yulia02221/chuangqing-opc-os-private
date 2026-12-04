import { useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowRight,
  Compass,
  Lightbulb,
  Store,
  Check,
  LoaderCircle,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { errorText, profiles, roles, ventureApi, type Profile } from "./model";

export function Modal({
  title,
  description,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="opc-modal"
        {...(!description ? { "aria-describedby": undefined } : {})}
      >
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
        {children}
      </DialogContent>
    </Dialog>
  );
}
export function Action({
  children,
  busy,
  ...props
}: React.ComponentProps<typeof Button> & { busy?: boolean }) {
  return (
    <Button
      {...props}
      className={"opc-button " + (props.className ?? "")}
      disabled={busy || props.disabled}
    >
      {busy && <LoaderCircle className="opc-spin" />}
      {children}
    </Button>
  );
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="opc-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Problem({ text }: { text: string }) {
  return text ? (
    <p role="alert" className="opc-alert">
      {text}
    </p>
  ) : null;
}
export function ProfileFields({
  profile,
  setProfile,
  subset,
}: {
  profile: Profile;
  setProfile: (p: Profile) => void;
  subset?: string[];
}) {
  return (
    <div className="opc-form-grid">
      {profiles
        .filter(([key]) => !subset || subset.includes(key))
        .map(([key, label]) => (
          <Field key={key} label={label}>
            <input
              value={profile[key] ?? ""}
              required={key === "nickname"}
              maxLength={key === "nickname" ? 80 : 1800}
              min="0"
              type={
                ["budget", "hoursPerWeek", "incomeGoal"].includes(key)
                  ? "number"
                  : "text"
              }
              onChange={(e) =>
                setProfile({ ...profile, [key]: e.target.value })
              }
            />
          </Field>
        ))}
    </div>
  );
}
export function Onboard({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: string) => Promise<void>;
}) {
  const [step, setStep] = useState(0),
    [profile, setProfile] = useState<Profile>({
      situation: "explore",
      businessType: "数字产品",
    }),
    [company, setCompany] = useState(""),
    [project, setProject] = useState(""),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const situations = [
    ["explore", "我想创业，正在寻找方向", Compass],
    ["idea", "我已经有创业想法", Lightbulb],
    ["operating", "我已经开始经营业务", Store],
  ] as const;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setErr("");
    if (step < 2) {
      setStep(step + 1);
      return;
    }
    setBusy(true);
    try {
      const result = await ventureApi.onboard(
        company.trim(),
        project.trim(),
        profile,
      );
      await onCreated(result.companyId);
      onClose();
    } catch (ex) {
      setErr(errorText(ex));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={
        ["从你的创业起点开始", "认识一下创业者", "创建你的创业工作区"][step]
      }
      description={
        [
          "选择最符合你当下情况的一项。",
          "这些信息会成为团队共用的创业背景，之后可以修改。",
          "确认后将创建公司、项目、六个岗位和阶段任务。",
        ][step]
      }
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="opc-wizard-steps">
        {["创业状态", "创业者画像", "公司与团队"].map((v, i) => (
          <span key={v} className={i <= step ? "current" : ""}>
            {i < step ? <Check size={14} /> : i + 1} {v}
          </span>
        ))}
      </div>
      <form onSubmit={submit} className="opc-form">
        {step === 0 ? (
          <div className="opc-options">
            {situations.map(([key, text, Icon]) => (
              <label
                key={key}
                className={profile.situation === key ? "picked" : ""}
              >
                <Icon size={22} />
                <strong>{text}</strong>
                <input
                  type="radio"
                  name="situation"
                  checked={profile.situation === key}
                  onChange={() => setProfile({ ...profile, situation: key })}
                />
              </label>
            ))}
          </div>
        ) : step === 1 ? (
          <ProfileFields profile={profile} setProfile={setProfile} />
        ) : (
          <>
            <div className="opc-form-grid">
              <Field label="公司名称">
                <input
                  required
                  maxLength={80}
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="例如：青禾影像工作室"
                />
              </Field>
              <Field label="项目名称">
                <input
                  required
                  maxLength={100}
                  value={project}
                  onChange={(e) => setProject(e.target.value)}
                  placeholder="例如：校园摄影服务"
                />
              </Field>
            </div>
            <Field label="业务类型">
              <select
                value={profile.businessType}
                onChange={(e) =>
                  setProfile({ ...profile, businessType: e.target.value })
                }
              >
                {[
                  "数字产品",
                  "本地服务",
                  "内容创作",
                  "电子商务",
                  "自定义业务",
                ].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </Field>
            <div className="opc-role-chips">
              {roles.map((r) => (
                <span key={r}>{r}</span>
              ))}
            </div>
          </>
        )}
        <Problem text={err} />
        <div className="opc-actions">
          <Action
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => (step ? setStep(step - 1) : onClose())}
          >
            {step ? "上一步" : "稍后再说"}
          </Action>
          <Action type="submit" busy={busy}>
            {step === 2 ? "创建创业工作区" : "下一步"}
            <ArrowRight size={16} />
          </Action>
        </div>
      </form>
    </Modal>
  );
}
