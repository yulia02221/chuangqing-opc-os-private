type Skill = {
  title: string;
  match: RegExp;
  role: "analyst" | "marketer" | "researcher" | "general" | "qa";
  specialist: RegExp;
  instructions: string;
};

export const dailySkills = {
  analysis: {
    title: "数据整理专员", match: /(?:统计|汇总|核对|计算|分析|整理)[^。！？\n]{0,22}(?:数据|表格|流水|回款|收支|账单|订单|csv|excel)|(?:数据|表格|csv|excel|经营)[^。！？\n]{0,18}(?:复盘|统计|分析|核对|制表|清洗|去重)/iu,
    role: "analyst", specialist: /经营分析|统计|数据分析|财务|表格|finance|analyst|accountant/i,
    instructions: "列明数据来源和口径，复核计算。保留缺失项。要求表格时交付可核验的表头与数值。",
  },
  translation: {
    title: "文档翻译专员", match: /翻译|译成|中译英|英译中|translate|translation/iu,
    role: "general", specialist: /翻译|译审|本地化|translator|localization/i,
    instructions: "逐段翻译用户给出的原文，保留原文结构、数字和专有名词。列出需要核对的术语。",
  },
  editing: {
    title: "文本校对专员", match: /校对|纠错|润色|修正文案|proofread|copyedit/iu,
    role: "qa", specialist: /质量审|校对|编辑|copyedit|proofread/i,
    instructions: "修正错别字、语法和表达，保留事实、语气与结构。提供可直接复用的修订稿。",
  },
  research: {
    title: "信息整理专员", match: /(?:整理|总结|摘要|梳理|归纳|查找|检索|对比)[^。！？\n]{0,26}(?:资料|原文|网页|公开|反馈|文档|文章|新闻|要点|信息)/iu,
    role: "researcher", specialist: /研究|调研|资料|research/i,
    instructions: "注明来源和时间，以用户提供的资料为主。区分事实与判断，资料不足时明确缺口。",
  },
  writing: {
    title: "文案撰写专员", match: /(?:撰写|起草|写|拟|生成|整理)[^。！？\n]{0,24}(?:文案|草稿|稿件|日报|周报|新闻稿|简报|脚本|回信|回复模板|邮件|报告)/iu,
    role: "marketer", specialist: /营销|文案|编辑|市场|内容|writer|marketing/i,
    instructions: "按受众、用途和字数要求写出完整稿件，明确未提供的数据和事实，草稿留在工作区。",
  },
} satisfies Record<string, Skill>;

export type DailySkillId = keyof typeof dailySkills;
export type DailyDecision = { skill: DailySkillId } | { manual: string };

export function classifyDailyPlan(title: string, note: string): DailyDecision {
  const text = title + "\n" + note;
  const external = /直接(?:发送|发布|回复|下单|联系)|(?:发给|发送给|发邮件给|给客户发)|(?:在|到)(?:微博|抖音|小红书|公众号|群里|飞书|微信|外部平台)(?:上)?(?:发布|发送|发帖)|实际(?:支付|发布|购买|转账)|付款|转账|签署|签合同|操作客户账号|删除|清空|部署上线|提交(?:订单|生产|代码)|push\s+to|publish\s+(?:live|to)|send\s+(?:an?\s+)?(?:e-?mail|message)/iu;
  const complex = /全量|大规模|从零(?:到一|开发|搭建)|整站|整个(?:项目|系统)|重构|上线|迁移数据库|复杂|逐个(?:处理|联系)|至少.{0,4}小时|(?:[2-9]\d*|\d{2,}|两|数|几|半天).{0,3}(?:小时|天)|(?:[3-9]\d{2}|\d{4,})\s*字/u;
  if (external.test(text)) return { manual: "这项任务涉及对外操作或关键改动，需要由你处理。" };
  if (complex.test(text) || note.length > 1800 || text.split(/[；;\n]/).filter(part => part.trim()).length > 6) {
    return { manual: "任务范围或工作量较大，建议你处理，或拆成几项有明确产物的小任务。" };
  }
  const matches = (Object.entries(dailySkills) as [DailySkillId, Skill][]).filter(([, skill]) => skill.match.test(text));
  if (matches.length === 0) return { manual: "暂时无法确认能交付什么，请补充输入和验收标准。" };
  if (matches.length > 1 && /(?:然后|再|以及|并且|同时|分别)/u.test(text)) {
    return { manual: "任务包含多项工作，拆成独立的小任务后再交给员工。" };
  }
  const skill = matches[0]![0];
  if (note.length < 8 && ["translation", "editing", "analysis", "research"].includes(skill)) {
    return { manual: "需要补充原文、数据来源或可读的工作区资料。" };
  }
  return { skill };
}
