import { useState } from "react";
import type { CompanySkillFileDetail } from "@paperclipai/shared";
import { MarkdownBody } from "../../components/MarkdownBody";
import { Button } from "../../components/ui/button";
import { skillGuidesZhCN } from "./skill-guides.zh-CN";

function contentFingerprint(content: string) {
  let hash = 2166136261;
  for (let index = 0; index < content.length; index++) {
    hash = Math.imul(hash ^ content.charCodeAt(index), 16777619);
  }
  return `${content.length}:${(hash >>> 0).toString(16)}`;
}

export function SkillReading({
  slug,
  file,
  body,
  resolveLinkHref,
}: {
  slug: string;
  file: CompanySkillFileDetail;
  body: string;
  resolveLinkHref?: (href: string) => string | null;
}) {
  const [showOriginal, setShowOriginal] = useState(false);
  const guide = file.path === "SKILL.md" && Object.hasOwn(skillGuidesZhCN, slug)
    ? skillGuidesZhCN[slug]
    : undefined;

  const original = (
    <MarkdownBody softBreaks={false} linkIssueReferences={false} resolveLinkHref={resolveLinkHref}>
      {body}
    </MarkdownBody>
  );

  if (!guide || guide[0] !== contentFingerprint(file.content)) return original;

  const [, use, steps, output, condition] = guide;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
        <p className="text-sm font-medium text-foreground">{showOriginal ? "技能原文" : "中文使用说明"}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => setShowOriginal(!showOriginal)}>
          {showOriginal ? "查看中文说明" : "查看原文"}
        </Button>
      </div>
      {showOriginal ? original : (
        <dl className="max-w-3xl space-y-3 text-sm leading-relaxed">
          {[
            ["适用场景", use],
            ["执行步骤", steps],
            ["预期交付", output],
            ["生效条件", condition],
          ].map(([label, value]) => (
            <div key={label} className="space-y-1">
              <dt className="font-medium text-foreground">{label}</dt>
              <dd className="whitespace-pre-line text-muted-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
