import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, HelpCircle } from "lucide-react";
import { isValidRoutineDateString, syncRoutineVariablesWithTemplate, type RoutineVariable } from "@paperclipai/shared";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const variableTypes: RoutineVariable["type"][] = ["text", "textarea", "number", "boolean", "select", "date"];

function serializeVariables(value: RoutineVariable[]) {
  return JSON.stringify(value);
}

function parseSelectOptions(value: string) {
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function updateVariableList(
  variables: RoutineVariable[],
  name: string,
  mutate: (variable: RoutineVariable) => RoutineVariable,
) {
  return variables.map((variable) => (variable.name === name ? mutate(variable) : variable));
}

function defaultValueForType(type: RoutineVariable["type"], current: RoutineVariable["defaultValue"]) {
  if (type === "boolean") return null;
  if (type === "date") {
    return typeof current === "string" && isValidRoutineDateString(current) ? current : null;
  }
  return current;
}

export function RoutineVariablesEditor({
  title,
  description,
  value,
  onChange,
  variant = "default",
}: {
  title: string;
  description: string;
  value: RoutineVariable[];
  onChange: (value: RoutineVariable[]) => void;
  /** `compact` puts each variable on one row under shared column labels. */
  variant?: "default" | "compact";
}) {
  const [open, setOpen] = useState(true);
  const syncedVariables = useMemo(
    () => syncRoutineVariablesWithTemplate([title, description], value),
    [description, title, value],
  );
  const syncedSignature = serializeVariables(syncedVariables);
  const currentSignature = serializeVariables(value);

  useEffect(() => {
    if (syncedSignature !== currentSignature) {
      onChange(syncedVariables);
    }
  }, [currentSignature, onChange, syncedSignature, syncedVariables]);

  if (syncedVariables.length === 0) {
    return null;
  }

  if (variant === "compact") {
    return (
      <CompactVariableRows
        variables={syncedVariables}
        onPatch={(name, mutate) => onChange(updateVariableList(syncedVariables, name, mutate))}
      />
    );
  }

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="overflow-hidden rounded-lg border border-border/70">
      <CollapsibleTrigger className="flex w-full items-center justify-between px-3 py-2 text-left">
        <div>
          <p className="text-sm font-medium">变量</p>
          <p className="text-xs text-muted-foreground">
            从`检测到'{"名称："}`标题和指示的占位符。
          </p>
        </div>
        {open ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
      </CollapsibleTrigger>
      <CollapsibleContent className="divide-y divide-border/70 border-t border-border/70">
        {syncedVariables.map((variable) => (
          <div key={variable.name} className="p-4">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="font-mono text-xs">
                {`{{${variable.name}}}`}
              </Badge>
              <span className="text-xs text-muted-foreground">
                在每次手动运行前提示用户此值。
              </span>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs">标签</Label>
                <Input
                  value={variable.label ?? ""}
                  onChange={(event) => onChange(updateVariableList(syncedVariables, variable.name, (current) => ({
                    ...current,
                    label: event.target.value || null,
                  })))}
                  placeholder={variable.name.replaceAll("_", " ")}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">类型</Label>
                <Select
                  value={variable.type}
                  onValueChange={(type) => onChange(updateVariableList(syncedVariables, variable.name, (current) => ({
                    ...current,
                    type: type as RoutineVariable["type"],
                    defaultValue: defaultValueForType(type as RoutineVariable["type"], current.defaultValue),
                    options: type === "select" ? current.options : [],
                  })))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {variableTypes.map((type) => (
                      <SelectItem key={type} value={type}>{type}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <div className="flex items-center justify-between gap-3">
                  <Label className="text-xs">默认值</Label>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={variable.required}
                      onChange={(event) => onChange(updateVariableList(syncedVariables, variable.name, (current) => ({
                        ...current,
                        required: event.target.checked,
                      })))}
                    />
                    必填
                  </label>
                </div>

                {variable.type === "textarea" ? (
                  <Textarea
                    rows={3}
                    value={variable.defaultValue == null ? "" : String(variable.defaultValue)}
                    onChange={(event) => onChange(updateVariableList(syncedVariables, variable.name, (current) => ({
                      ...current,
                      defaultValue: event.target.value || null,
                    })))}
                  />
                ) : variable.type === "boolean" ? (
                  <Select
                    value={variable.defaultValue === true ? "true" : variable.defaultValue === false ? "false" : "__unset__"}
                    onValueChange={(next) => onChange(updateVariableList(syncedVariables, variable.name, (current) => ({
                      ...current,
                      defaultValue: next === "__unset__" ? null : next === "true",
                    })))}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__unset__">无默认</SelectItem>
                      <SelectItem value="true">没错</SelectItem>
                      <SelectItem value="false">虚假</SelectItem>
                    </SelectContent>
                  </Select>
                ) : variable.type === "select" ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label className="text-xs">选项</Label>
                      <Input
                        value={variable.options.join(", ")}
                        onChange={(event) => {
                          const options = parseSelectOptions(event.target.value);
                          onChange(updateVariableList(syncedVariables, variable.name, (current) => ({
                            ...current,
                            options,
                            defaultValue:
                              typeof current.defaultValue === "string" && options.includes(current.defaultValue)
                                ? current.defaultValue
                                : null,
                          })));
                        }}
                        placeholder="高、中、低"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">默认选项</Label>
                      <Select
                        value={typeof variable.defaultValue === "string" ? variable.defaultValue : "__unset__"}
                        onValueChange={(next) => onChange(updateVariableList(syncedVariables, variable.name, (current) => ({
                          ...current,
                          defaultValue: next === "__unset__" ? null : next,
                        })))}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="无默认" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__unset__">无默认</SelectItem>
                          {variable.options.map((option) => (
                            <SelectItem key={option} value={option}>{option}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                ) : variable.type === "date" ? (
                  <Input
                    type="date"
                    value={typeof variable.defaultValue === "string" ? variable.defaultValue : ""}
                    onChange={(event) => onChange(updateVariableList(syncedVariables, variable.name, (current) => ({
                      ...current,
                      defaultValue: event.target.value || null,
                    })))}
                  />
                ) : (
                  <Input
                    type={variable.type === "number" ? "number" : "text"}
                    value={variable.defaultValue == null ? "" : String(variable.defaultValue)}
                    onChange={(event) => onChange(updateVariableList(syncedVariables, variable.name, (current) => ({
                      ...current,
                      defaultValue: event.target.value || null,
                    })))}
                    placeholder={variable.type === "number" ? "42" : "默认值"}
                  />
                )}
              </div>
            </div>
          </div>
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

const compactColumns = {
  name: "w-full shrink-0 sm:w-48",
  type: "w-28 shrink-0",
  defaultValue: "min-w-0 flex-1 basis-32",
  required: "flex w-16 shrink-0 justify-center",
};

/** One row per variable: name, type, default and required, with the column labels shown once.
 * A saved label is kept as-is; this layout does not edit it. */
function CompactVariableRows({
  variables,
  onPatch,
}: {
  variables: RoutineVariable[];
  onPatch: (name: string, mutate: (variable: RoutineVariable) => RoutineVariable) => void;
}) {
  return (
    <div className="flex flex-col gap-2" role="group" aria-label="变量">
      <Label>变量</Label>
      <div className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex" aria-hidden="true">
        <span className={compactColumns.name}>名称</span>
        <span className={compactColumns.type}>类型</span>
        <span className={compactColumns.defaultValue}>默认</span>
        <span className={compactColumns.required}>必填</span>
      </div>
      {variables.map((variable) => {
        const patch = (change: Partial<RoutineVariable>) => onPatch(variable.name, (current) => ({ ...current, ...change }));
        return (
          <div key={variable.name} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <code className={`${compactColumns.name} truncate font-mono text-xs`} title={`{{${variable.name}}}`}>
                {`{{${variable.name}}}`}
              </code>
              <Select
                value={variable.type}
                onValueChange={(type) => onPatch(variable.name, (current) => ({
                  ...current,
                  type: type as RoutineVariable["type"],
                  defaultValue: defaultValueForType(type as RoutineVariable["type"], current.defaultValue),
                  options: type === "select" ? current.options : [],
                }))}
              >
                <SelectTrigger className={compactColumns.type} aria-label={`${variable.name} 的类型`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {variableTypes.map((type) => (
                    <SelectItem key={type} value={type}>{type}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className={compactColumns.defaultValue}>
                {variable.type === "boolean" ? (
                  <Select
                    value={variable.defaultValue === true ? "true" : variable.defaultValue === false ? "false" : "__unset__"}
                    onValueChange={(next) => patch({ defaultValue: next === "__unset__" ? null : next === "true" })}
                  >
                    <SelectTrigger className="w-full" aria-label={`${variable.name} 的默认值`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__unset__">无默认</SelectItem>
                      <SelectItem value="true">没错</SelectItem>
                      <SelectItem value="false">虚假</SelectItem>
                    </SelectContent>
                  </Select>
                ) : variable.type === "select" ? (
                  <Select
                    value={typeof variable.defaultValue === "string" ? variable.defaultValue : "__unset__"}
                    onValueChange={(next) => patch({ defaultValue: next === "__unset__" ? null : next })}
                  >
                    <SelectTrigger className="w-full" aria-label={`${variable.name} 的默认值`}>
                      <SelectValue placeholder="无默认" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__unset__">无默认</SelectItem>
                      {variable.options.map((option) => (
                        <SelectItem key={option} value={option}>{option}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : variable.type === "textarea" ? (
                  <Textarea
                    rows={1}
                    aria-label={`${variable.name} 的默认值`}
                    value={variable.defaultValue == null ? "" : String(variable.defaultValue)}
                    placeholder="无默认"
                    onChange={(event) => patch({ defaultValue: event.target.value || null })}
                  />
                ) : (
                  <Input
                    type={variable.type === "number" ? "number" : variable.type === "date" ? "date" : "text"}
                    aria-label={`${variable.name} 的默认值`}
                    value={variable.defaultValue == null ? "" : String(variable.defaultValue)}
                    placeholder="无默认"
                    onChange={(event) => patch({ defaultValue: event.target.value || null })}
                  />
                )}
              </div>
              <label className={`${compactColumns.required} items-center gap-2 text-xs text-muted-foreground`}>
                <input
                  type="checkbox"
                  checked={variable.required}
                  aria-label={`需要 ${variable.name} 时`}
                  onChange={(event) => patch({ required: event.target.checked })}
                />
                <span className="sm:hidden">必填</span>
              </label>
            </div>
            {variable.type === "select" ? (
              <div className="flex items-center gap-2">
              <span className={`${compactColumns.name} hidden sm:block`} aria-hidden="true" />
              <Input
                className="min-w-0 flex-1"
                aria-label={`${variable.name} 的选项`}
                value={variable.options.join(", ")}
                placeholder="选项，用逗号分隔:高、中、低"
                onChange={(event) => {
                  const options = parseSelectOptions(event.target.value);
                  onPatch(variable.name, (current) => ({
                    ...current,
                    options,
                    defaultValue:
                      typeof current.defaultValue === "string" && options.includes(current.defaultValue)
                        ? current.defaultValue
                        : null,
                  }));
                }}
              />
              <span className={`${compactColumns.required} hidden sm:block`} aria-hidden="true" />
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

type BuiltinVariableDoc = {
  name: string;
  example: string;
  description: string;
};

const BUILTIN_VARIABLE_DOCS: BuiltinVariableDoc[] = [
  {
    name: "date",
    example: "2026-04-28",
    description: "例行任务运行时使用YYY-MM-DD格式(UTC)的当前日期。",
  },
  {
    name: "timestamp",
    example: "April 28, 2026 at 12:17 PM UTC",
    description: "例行任务运行时的人类可读日期和时间(UTC).",
  },
];

export function RoutineVariablesHint() {
  const [helpOpen, setHelpOpen] = useState(false);

  return (
    <>
      <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-border/70 px-3 py-2 text-xs text-muted-foreground">
        <span>
          使用“ ”{"可变名称 {{}}"}" 标题或指示中的占位符，以便在例行活动进行时迅速输入。
        </span>
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          className="shrink-0 rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="显示变量帮助"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>
      </div>

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>例行任务变量</DialogTitle>
            <DialogDescription>
              设置输入提示，并选择工作台可以自动填写的变量。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 text-sm">
            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-(--tracking-caps) text-muted-foreground">
                自定义变量
              </h3>
              <p className="text-muted-foreground">
                类型{" "}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
                  {"{{variable_name}}"}
                </code>{" "}
                在标题或指令中的任何位置。页剪可以检测到每个占位符，将其列在 <span className="font-medium text-foreground">变量</span>,并在每次运行前提示一个值。
              </p>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                <li>名字必须从字母开始，并可能使用字母，数字和下划线。</li>
                <li>选择一个类型(文本、文本区域、数字、布尔、选择、日期)、默认值，以及是否需要。</li>
                <li>以大写结尾的可变名称 Date,例如startDate,默认情况下作为日期变量创建。</li>
                <li>标题和说明中重复使用的相同名称作为一个变量处理。</li>
              </ul>
            </section>

            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-(--tracking-caps) text-muted-foreground">
                内建变量
              </h3>
              <p className="text-muted-foreground">
                这些是自动填写的——不需要设置，也不会出现在变量列表中。
              </p>
              <div className="max-w-full overflow-x-auto rounded-lg border border-border/70">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">占位符</th>
                      <th className="px-3 py-2 font-medium">示例</th>
                      <th className="px-3 py-2 font-medium">说明</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {BUILTIN_VARIABLE_DOCS.map((entry) => (
                      <tr key={entry.name} className="align-top">
                        <td className="px-3 py-2">
                          <Badge variant="outline" className="font-mono text-xs">{`{{${entry.name}}}`}</Badge>
                        </td>
                        <td className="px-3 py-2 font-mono text-muted-foreground">{entry.example}</td>
                        <td className="px-3 py-2 text-muted-foreground">{entry.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
