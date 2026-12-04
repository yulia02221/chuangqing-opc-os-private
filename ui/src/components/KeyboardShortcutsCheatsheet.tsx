import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface ShortcutEntry {
  keys: string[];
  label: string;
  /** Render keys as a simultaneous chord (joined with "+") rather than a
   *  "then" sequence. */
  combo?: boolean;
}

interface ShortcutSection {
  title: string;
  shortcuts: ShortcutEntry[];
}

const sections: ShortcutSection[] = [
  {
    title: "收件箱",
    shortcuts: [
      { keys: ["j"], label: "向下移动" },
      { keys: ["↓"], label: "向下移动" },
      { keys: ["k"], label: "向上移动" },
      { keys: ["↑"], label: "向上移动" },
      { keys: ["←"], label: "折叠选中的组" },
      { keys: ["→"], label: "扩展选中的组" },
      { keys: ["Enter"], label: "打开选中的项目" },
      { keys: ["a"], label: "存档项目" },
      { keys: ["y"], label: "存档项目" },
      { keys: ["r"], label: "标记为已读" },
      { keys: ["U"], label: "标记为未读" },
    ],
  },
  {
    title: "任务细节",
    shortcuts: [
      { keys: ["y"], label: "快速归档返回收件箱" },
      { keys: ["g", "i"], label: "转到收件箱" },
      { keys: ["g", "c"], label: "焦点评论作曲" },
    ],
  },
  {
    title: "待决事项",
    shortcuts: [
      { keys: ["j"], label: "向下移动" },
      { keys: ["↓"], label: "向下移动" },
      { keys: ["k"], label: "向上移动" },
      { keys: ["↑"], label: "向上移动" },
      { keys: ["Enter"], label: "打开或关闭所选决定" },
      { keys: ["x"], label: "驳回选定的决定" },
    ],
  },
  {
    title: "全球",
    shortcuts: [
      { keys: ["/"], label: "搜索当前页面或快速搜索" },
      { keys: ["c"], label: "新任务" },
      { keys: ["["], label: "切换侧边栏" },
      { keys: ["]"], label: "切换面板" },
      { keys: ["?"], label: "显示键盘快捷键" },
    ],
  },
];

function KeyCap({ children }: { children: string }) {
  return (
    <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded border border-border bg-muted px-1.5 font-mono text-xs font-medium text-foreground shadow-(--shadow-extract-10)">
      {children}
    </kbd>
  );
}

export function KeyboardShortcutsCheatsheetContent() {
  return (
    <>
      <div className="divide-y divide-border border-t border-border">
        {sections.map((section) => (
          <div key={section.title} className="px-5 py-3">
            <h3 className="mb-2 text-(length:--text-micro) font-semibold uppercase tracking-wider text-muted-foreground">
              {section.title}
            </h3>
            <div className="space-y-1.5">
              {section.shortcuts.map((shortcut) => (
                <div
                  key={shortcut.label + shortcut.keys.join()}
                  className="flex items-center justify-between gap-4"
                >
                  <span className="text-sm text-foreground/90">{shortcut.label}</span>
                  <div className="flex items-center gap-1">
                    {shortcut.keys.map((key, i) => (
                      <span key={key} className="flex items-center gap-1">
                        {i > 0 && (
                          <span className="text-xs text-muted-foreground">
                            {shortcut.combo ? "+" : "接下来"}
                          </span>
                        )}
                        <KeyCap>{key}</KeyCap>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="border-t border-border px-5 py-3">
        <p className="text-xs text-muted-foreground">
          新闻 <KeyCap>埃斯科</KeyCap> 以关闭&amp; middot; 快捷键在文本字段中被禁用
        </p>
      </div>
    </>
  );
}

export function KeyboardShortcutsCheatsheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md gap-0 p-0 overflow-hidden" showCloseButton={false}>
        <DialogHeader className="px-5 pt-5 pb-3">
          <DialogTitle className="text-base">键盘快捷键</DialogTitle>
        </DialogHeader>
        <KeyboardShortcutsCheatsheetContent />
      </DialogContent>
    </Dialog>
  );
}
