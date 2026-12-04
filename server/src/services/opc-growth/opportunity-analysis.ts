import { createHash } from "node:crypto";

export interface OpportunityTopic {
  name: string;
  region?: string;
  keywords: readonly string[];
  synonyms?: readonly string[];
  excludeKeywords?: readonly string[];
  sourceIds?: readonly string[];
}

export interface OpportunitySignal {
  title: string;
  url: string;
  source: string;
  sourceId?: string;
  channel?: "rss" | "web" | "official";
  publishedAt?: string | null;
  summary?: string | null;
  kind?: string | null;
  /** Only supply a source-declared response or registration deadline. */
  deadline?: string | null;
  region?: string | null;
  query?: string;
}

type Kind = "procurement" | "official_notice" | "industry_trend";
type Status = "open" | "expired" | "result" | "upcoming" | "notice" | "trend" | "withdrawn";
type EvidenceField = "title" | "summary" | "region" | "deadline" | "publishedAt";
export interface OpportunityCard {
  id: string;
  title: string;
  url: string;
  source: string;
  sourceId: string;
  publishedAt: string | null;
  summary: string;
  kind: Kind;
  status: Status;
  statusLabel: string;
  score: number;
  matchedKeywords: string[];
  regionMatch: boolean;
  region?: string;
  regionStatus?: "matched" | "outside" | "unknown";
  reasons: string[];
  evidence: { field: EvidenceField; quote: string; url: string }[];
  recommendedUse: string;
  researchPrompt: string;
  deadline: string | null;
}

export const photographyOpportunityTopic: OpportunityTopic = {
  name: "校园摄影与预约服务",
  keywords: ["校园摄影", "毕业照", "集体照", "活动摄影", "活动摄像", "宣传片制作"],
  synonyms: ["毕业合影", "证件照拍摄", "跟拍服务", "影像记录"],
  excludeKeywords: ["医学影像", "遥感影像", "摄像机采购", "监控设备采购"],
};

// Narrow editorial synonyms connect a service to the language buyers actually use.
// Generic terms such as “活动” and “校园” never expand to a service on their own.
const vocabulary = [
  ["摄影", "摄影作品", "摄影大赛", "影像大赛", "摄影展", "摄影大展", "摄影征集", "摄影征稿", "影像征集", "人像拍摄"],
  ["校园摄影", "毕业照", "毕业合影", "毕业生合影", "毕业生集体照", "班级合影", "学生证件照", "校园影像"],
  ["摄影服务", "摄影摄像", "活动摄影", "活动拍摄", "跟拍服务", "会议摄影", "摄影摄像服务", "影像记录"],
  ["视频制作", "宣传片", "宣传片制作", "宣传片拍摄", "短视频拍摄", "视频拍摄", "视频拍摄制作", "视频摄制", "影视摄制", "专题片制作"],
  ["短视频征集", "短视频征稿", "视频征集", "图文、视频征集", "短视频作品投稿", "摄影征集", "摄影征稿", "摄影展", "摄影大展", "影像征集"],
  ["品牌设计", "视觉识别设计", "品牌视觉设计", "标识设计"],
  ["软件开发", "应用开发", "系统开发", "软件定制开发"],
  ["跨境电商", "跨境电子商务"],
];
const generic = new Set(["项目", "服务", "采购", "行业", "发展", "市场", "趋势", "活动", "校园", "公告", "企业", "公司"]);
const normalize = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
function matchTerm(value: string, term: string) {
  if (!/^[a-z0-9][a-z0-9 .+#-]*$/i.test(term)) return value.includes(term);
  // An ASCII acronym such as AI should not match the middle of “retail”.
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("(?:^|[^a-z0-9])" + escaped + "(?:$|[^a-z0-9])", "i").test(value);
}
function termsFor(topic: OpportunityTopic) {
  const requested = [...topic.keywords, ...(topic.synonyms ?? [])].map(normalize).filter(Boolean);
  const terms = new Set(requested.filter((k) => !generic.has(k)));
  const name = normalize(topic.name);
  if (name.length >= 2 && !generic.has(name)) terms.add(name);
  for (const group of vocabulary) {
    if (group.some((k) => terms.has(k) || name.includes(k))) group.forEach((k) => terms.add(k));
  }
  return [...terms].sort((a, b) => b.length - a.length || a.localeCompare(b, "en"));
}

function address(raw: string) {
  try {
    const url = new URL(raw);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
    for (const key of [...url.searchParams.keys()]) {
      if (/^(?:utm_.+|fbclid|gclid|spm)$/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    if (!/^#!?\//.test(url.hash)) url.hash = "";
    const path = url.pathname.replace(/\/+$/, "") || "/";
    return { host: url.hostname, key: url.host + path + url.search + url.hash };
  } catch { return null; }
}

const dayMs = 86_400_000;
const cnDay = (time: number) => new Date(time + 8 * 3_600_000).toISOString().slice(0, 10);
const dateSource = "(\\d{4})[-年/.](\\d{1,2})[-月/.](\\d{1,2})日?";
const dateOnly = new RegExp("^" + dateSource + "$");
const dateTime = new RegExp("^" + dateSource + "(?:T|\\s*)(上午|下午|晚上|中午)?\\s*(\\d{1,2})(?:[:：时点](\\d{1,2})分?|[时点])(?!\\d)(?::(\\d{2}))?(?:\\.(\\d{1,3}))?(Z|[+-]\\d{2}:?\\d{2})?$", "i");
interface Dated { value: string; day: string; time: number; precise: boolean }
function readDate(value?: string | null): Dated | null {
  if (!value) return null;
  const raw = value.trim();
  const timed = dateTime.exec(raw);
  const parts = timed ?? dateOnly.exec(raw);
  if (!parts) {
    // Standard RSS RFC 2822 publication dates carry an explicit offset.
    if (!/^(?:[A-Z][a-z]{2},\s*)?\d{1,2}\s+[A-Z][a-z]{2}\s+\d{4}\s+\d\d:\d\d(?::\d\d)?\s+(?:GMT|UTC|[+-]\d{4})$/i.test(raw)) return null;
    const time = Date.parse(raw);
    return Number.isFinite(time) ? { value: new Date(time).toISOString(), day: cnDay(time), time, precise: true } : null;
  }
  const [year, month, day] = parts.slice(1, 4).map(Number);
  if (year! < 1900 || year! > 2199 || month! < 1 || month! > 12 || day! < 1 || day! > new Date(Date.UTC(year!, month!, 0)).getUTCDate()) return null;
  const stamp = [year, String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
  const start = Date.parse(stamp + "T00:00:00+08:00");
  if (!timed) return { value: stamp, day: stamp, time: start, precise: false };
  let hour = Number(timed[5]);
  const minute = Number(timed[6] || 0), second = Number(timed[7] || 0);
  if (hour > 23 || minute > 59 || second > 59 || (timed[4] && (hour < 1 || hour > 12))) return null;
  if (timed[4] === "上午" && hour === 12) hour = 0;
  if (["下午", "晚上", "中午"].includes(timed[4] ?? "") && hour < 12) hour += 12;
  const iso = stamp + "T" + String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0") + ":" + String(second).padStart(2, "0") + "." + (timed[8] || "0").padEnd(3, "0") + (timed[9] || "+08:00");
  const time = Date.parse(iso);
  return Number.isFinite(time) ? { value: new Date(time).toISOString(), day: cnDay(time), time, precise: true } : null;
}
function asOfDate(value: string | Date): Dated {
  const parsed = value instanceof Date && Number.isFinite(value.getTime()) ? readDate(value.toISOString()) : typeof value === "string" ? readDate(value) : null;
  if (!parsed) throw new RangeError("分析日期无效");
  return parsed;
}
function compareDate(date: Dated, now: Dated) {
  return date.day !== now.day ? Math.sign(date.day.localeCompare(now.day)) : date.precise && now.precise ? Math.sign(date.time - now.time) : 0;
}

const withdrawal = /(?:终止|中止|暂停|废标|流标|取消|撤销)(?:采购|招标|报名|征集|公告|通知|活动)|(?:采购|项目|活动)(?:已)?(?:终止|暂停|流标|废标|取消)/u;
const result = /(?:中标|成交)(?:候选人|单位|供应商)?(?:公示|公告|结果)|采购结果(?:公示|公告)|评审结果(?:公示|公告)|合同(?:签订|备案|公示|公告)|(?:中标|成交)供应商[：:]/u;
const procurement = /采购|招标|比选|磋商|询价|询比|征集供应商|中标|成交公告|竞价|投标|遴选服务/u;
const intent = /采购意向|采购计划|拟采购|计划采购/u;
const officialEvent = /公告|通知|征集|征稿|报名|将举办|申报|征求意见|预告|公示|活动安排/u;
const dateFragment = "\\d{4}[-年/.]\\d{1,2}[-月/.]\\d{1,2}日?(?:(?:T|\\s*)(?:上午|下午|晚上|中午)?\\s*\\d{1,2}(?:[:：时点]\\d{1,2}分?|[时点])(?::\\d{2})?(?:\\.\\d{1,3})?(?:Z|[+-]\\d{2}:?\\d{2})?)?";
const deadlineWords = "(?:提交(?:投标|响应)文件(?:的)?截止(?:日期|时间)?|(?:投标|响应|报名|申报|征稿|征集)(?:文件递交|文件提交|递交|提交|文件)?截止(?:日期|时间)?|截止(?:投标|报名)时间)";
const deadlinePattern = new RegExp(deadlineWords + "\\s*(?:[（(]北京时间[）)])?\\s*(?:调整为|延期至|延长至|变更为|为|至|到|[:：])?\\s*(" + dateFragment + ")", "gu");
const eventPattern = new RegExp("(?:将于|定于|拟于|举办(?:日期|时间)|活动(?:日期|时间)|开幕时间)\\s*[：:]?\\s*(" + dateFragment + ")", "gu");
const openingPattern = new RegExp("(?:报名|申报|征集|响应)(?:开始时间|起始时间|开放时间|自|从)\\s*[：:]?\\s*(" + dateFragment + ")", "gu");
type DateEvidence = { date: Dated; field: EvidenceField; quote: string };
function findDates(signal: OpportunitySignal, pattern: RegExp): DateEvidence[] {
  const values: DateEvidence[] = [];
  for (const field of ["title", "summary"] as const) {
    const content = signal[field] ?? "";
    for (const m of content.matchAll(pattern)) {
      if (/(?:原|原定|原公告的)\s*$/.test(content.slice(Math.max(0, m.index - 6), m.index))) continue;
      const date = readDate(m[1]);
      if (date) values.push({ date, field, quote: m[0] });
    }
  }
  return values;
}
function responseDeadline(signal: OpportunitySignal) {
  const values = findDates(signal, deadlinePattern);
  const explicit = readDate(signal.deadline);
  if (explicit && signal.deadline) values.unshift({ date: explicit, field: "deadline", quote: signal.deadline });
  if (!values.length || new Set(values.map((d) => d.date.day)).size !== 1) return null;
  const precise = values.filter((d) => d.date.precise);
  return new Set(precise.map((d) => d.date.time)).size > 1 ? null : precise[0] ?? values[0]!;
}

function regionTerms(region: string) {
  // Use the most specific locality provided. A province alone cannot confirm a city match.
  return region.split(/[,，、/|;；]/).map((part) => {
    const local = part.trim().replace(/^.*(?:省|自治区)/, "").replace(/^.*市(?=.+(?:区|县)$)/, "") || part.trim();
    return normalize(local.replace(/(?:特别行政区|自治区|省|市|区|县)$/, ""));
  }).filter((word) => word.length >= 2);
}
function excerpt(raw: string, anchor: number) {
  const start = Math.max(0, anchor - 26);
  const end = Math.min(raw.length, Math.max(100, anchor + 72));
  return raw.slice(start, end);
}
const advice: Record<Status, [string, string]> = {
  open: ["核对原文中的响应方式、所需材料和截止时刻，再决定是否参与。", "列出原文明确的响应时限、工作范围和提交材料；没有写明的条件单列为待核实。"],
  expired: ["留作同类项目样本，记录需求方和采购范围，关注后续新公告。", "提取已截止事项的需求与时间线，并查找同一发布方后续公告。"],
  result: ["用于回溯需求和采购节奏；原文列出供应商时，再分析其承接范围。", "按原文整理采购方、实际服务内容及结果，区分披露的金额和未披露项。"],
  withdrawn: ["记录原公告状态，关注同一项目是否重新发布。", "查明暂停或终止的原文依据，区分已公布的后续安排与待跟进事项。"],
  upcoming: ["记录活动或发布日程；单独核实是否征集服务商或接受报名。", "提取未来安排、举办方及日期，查找是否另有公开的报名或服务采购入口。"],
  notice: ["先确认事项所处阶段及有效时间，再决定是否联系发布方或准备材料。", "核实这是计划、意向还是正式征集，寻找正式文件、截止时刻和联系人。"],
  trend: ["作为选题或客户访谈线索，用其他独立来源核对是否形成持续需求。", "提取报道中实际出现的行为和参与方，列出验证需求的访谈问题。"],
};

const rank: Record<Status, number> = { open: 39, upcoming: 30, notice: 22, result: 17, trend: 13, expired: 4, withdrawn: 2 };
interface Candidate { card: OpportunityCard; addressKey: string; titleKey: string; published: number; official: boolean }

function assess(topic: OpportunityTopic, terms: string[], item: OpportunitySignal, now: Dated): Candidate | null {
  if (!item.title || !item.source || !item.url || item.url.length > 2048) return null;
  // Keep the published wording within the same bounds as persisted bookmarks.
  const signal: OpportunitySignal = { ...item, title: item.title.slice(0, 400), summary: item.summary?.slice(0, 3000), source: item.source.slice(0, 200) };
  const addr = address(signal.url);
  if (!addr || !signal.title?.trim() || !signal.source?.trim()) return null;
  const sourceId = (signal.sourceId?.trim() || addr.host).slice(0, 160);
  const chosen = topic.sourceIds?.length ? topic.sourceIds.includes(sourceId) : false;
  if (topic.sourceIds?.length && !chosen) return null;
  const title = normalize(signal.title), summary = normalize(signal.summary ?? ""), text = title + " " + summary;
  if ((topic.excludeKeywords ?? []).some((k) => normalize(k) && matchTerm(text, normalize(k)))) return null;
  const published = readDate(signal.publishedAt);
  if (published && compareDate(published, now) > 0) return null;
  const official = signal.channel === "official" || /(?:^|\.)gov\.cn$/.test(addr.host);
  // A curated organizer's call may name the medium separately from its call for submissions.
  const inScopeMediaCall = official && /投稿|征稿|征集|参赛/u.test(text) &&
    terms.some((term) => /摄影|短视频|宣传片|视频制作|影像/u.test(term))
    ? ["摄影作品", "短视频", "影像作品", "影视创作", "视频作品"]
    : [];
  const scan = [...new Set([...terms, ...inScopeMediaCall])];
  const titleTerms = scan.filter((t) => matchTerm(title, t));
  const summaryTerms = scan.filter((t) => matchTerm(summary, t));
  const matched = [...new Set([...titleTerms, ...summaryTerms])];
  const campusEvent = /毕业典礼|开学典礼|校园艺术节|校园文化节|校庆(?:庆典|活动)|大学生运动会|校园运动会/.exec(title)?.[0];
  const photoTopic = /摄影|摄像|拍摄|毕业照|合影/.test([topic.name, ...topic.keywords].join(" "));
  const inferred = !matched.length && Boolean(photoTopic && campusEvent && official && !procurement.test(title) &&
    (chosen || /大学|学院|高校|学校/.test(signal.source) || regionTerms(topic.region ?? "").some((word) => matchTerm(text, word))));
  // A search query or a selected publisher is never evidence that its article covers this service.
  if (!matched.length && !inferred) return null;

  const marketReport = /市场(?:趋势|报告|分析|规模|观察|增长)|行业(?:趋势|报告|观察)|采购攻略|如何采购/.test(title);
  const isPurchase = !marketReport && (signal.kind === "procurement" || procurement.test(title) || (official && procurement.test(summary) && /公告|公示|通知/.test(title)));
  const isNotice = signal.kind === "official_notice" || (official && (officialEvent.test(title) || Boolean(readDate(signal.deadline))));
  const kind: Kind = isPurchase ? "procurement" : isNotice || (inferred && findDates(signal, eventPattern).length > 0) ? "official_notice" : "industry_trend";
  const end = kind !== "industry_trend" ? responseDeadline(signal) : null;
  const ongoingCall = kind === "official_notice" && /征集|征稿|投稿/.test(title)
    ? /(?:常年|全年|长期)(?:面向[^，。；]{0,15})?(?:开放)?(?:征集|接受投稿|投稿)/.exec(summary)?.[0]
    : undefined;
  const dateDifference = end ? compareDate(end.date, now) : null;
  const event = kind === "official_notice" ? findDates(signal, eventPattern).find((event) => compareDate(event.date, now) > 0) : undefined;
  const futureStart = kind !== "industry_trend" ? findDates(signal, openingPattern).find((opening) => compareDate(opening.date, now) > 0) : undefined;
  let status: Status;
  let statusLabel: string;
  if (kind !== "industry_trend" && withdrawal.test(title)) { status = "withdrawn"; statusLabel = "已暂停或终止"; }
  else if (isPurchase && result.test(title)) { status = "result"; statusLabel = /候选人/.test(title) ? "候选人公示" : "采购结果"; }
  else if (kind === "official_notice" && /(?:揭晓|获奖名单|结果公布|结果公示|颁奖晚会)/.test(title)) { status = "result"; statusLabel = "活动结果"; }
  else if (isPurchase && intent.test(title)) { status = "notice"; statusLabel = "采购意向"; }
  else if (kind === "industry_trend") { status = "trend"; statusLabel = "行业观察"; }
  else if (inferred) { status = event ? "upcoming" : "notice"; statusLabel = event ? "活动日程线索" : "可调研的活动"; }
  else if (futureStart) { status = "upcoming"; statusLabel = "尚未开始受理"; }
  else if (end && dateDifference !== null && (dateDifference < 0 || (dateDifference === 0 && end.date.precise && now.precise))) {
    status = "expired"; statusLabel = "已截止";
  } else if (dateDifference === 1) {
    status = "open";
    statusLabel = isPurchase ? "尚在响应期" : /报名与培训期/.test(summary) ? "报名培训中" : "尚在征集期";
  }
  else if (ongoingCall && !end) { status = "open"; statusLabel = "常年征集"; }
  else if (event && !end) { status = "upcoming"; statusLabel = "已公布后续安排"; }
  else { status = "notice"; statusLabel = dateDifference === 0 ? "今日截止，时刻待核" : isPurchase ? "截止时间待核" : "已发布公告"; }

  const evidence: OpportunityCard["evidence"] = [];
  function cite(field: EvidenceField, quote: string) {
    if (quote && !evidence.some((e) => e.field === field && e.quote === quote)) evidence.push({ field, quote, url: signal.url });
  }
  cite("title", signal.title);
  if (summaryTerms.length && signal.summary) {
    const anchor = signal.summary.toLowerCase().indexOf(summaryTerms[0]!);
    cite("summary", excerpt(signal.summary, Math.max(0, anchor)));
  }
  const useEnd = end && !inferred && !["withdrawn", "result", "trend"].includes(status) && !intent.test(title) ? end : null;
  if (useEnd) cite(useEnd.field, useEnd.quote);
  if (ongoingCall && !end && status === "open" && signal.summary) cite("summary", excerpt(signal.summary, signal.summary.indexOf(ongoingCall)));
  if (status === "upcoming" && event) cite(event.field, event.quote);
  if (status === "upcoming" && futureStart) cite(futureStart.field, futureStart.quote);
  const places = regionTerms(topic.region ?? "");
  const declaredRegion = signal.region?.trim().slice(0, 160);
  const region = places.find((p) => matchTerm(declaredRegion ? normalize(declaredRegion) : text, p));
  const regionStatus = region ? "matched" : places.length && declaredRegion ? "outside" : "unknown";
  if (region && signal.region && matchTerm(normalize(signal.region), region)) cite("region", signal.region);
  else if (region && signal.summary?.includes(region)) cite("summary", excerpt(signal.summary, signal.summary.indexOf(region)));
  const show = matched.filter((word, i) => !matched.slice(0, i).some((earlier) => earlier.includes(word))).slice(0, 4);
  const reasons = [inferred ? "主办方提及「" + campusEvent + "」，属于校园摄影可调研的服务场景；原文未表明正在采购摄影服务。"
    : "原文涉及" + show.map((word) => "「" + word + "」").join("、") + "，与「" + topic.name + "」的关注方向相关。"];
  if (region) reasons.push("来源所列地域包含「" + region + "」。");
  if (regionStatus === "outside") reasons.push("公开来源显示地区为「" + declaredRegion + "」，可作为异地机会或同类需求参考。");
  if (status === "result") reasons.push(isPurchase
    ? "原文披露采购结果或候选人，适合研究采购方及承接方。"
    : "原文公布了活动结果，可用于了解主办方与往期作品。");
  if (status === "open" && useEnd) reasons.push("原文明确列出截止时间，按本次分析时间判断尚未截止。");
  if (status === "open" && ongoingCall && !end) reasons.push("发布方明确说明常年征集，适合核对参与规则与投稿条件。");
  if (status === "upcoming" && event) reasons.push("原文给出了未来安排，报名及承接条件需另查。");
  if (status === "notice" && !useEnd && !intent.test(title)) reasons.push("现有原文未给出可确认的有效响应期限。");
  if (status === "trend") reasons.push("报道可用于观察方向，单条报道无法确认采购需求。");
  const age = published ? Math.max(0, (now.time - published.time) / dayMs) : null;
  const recency = age === null ? 0 : age <= 7 ? 12 : age <= 30 ? 9 : age <= 90 ? 5 : age > 365 ? -8 : 1;
  const score = Math.max(0, Math.min(100, rank[status] + (inferred ? 8 : titleTerms.length ? 29 : 15) + Math.min(4, Math.max(0, show.length - 1)) * 2 +
    (region ? 12 : 0) + (official ? 5 : 0) + (chosen ? 2 : 0) + recency));
  let [recommendedUse, prompt] = advice[status];
  if (inferred) {
    recommendedUse = "从主办方公开渠道核实是否已有拍摄安排、能否洽谈合作，以及联系窗口。";
    prompt = "核对活动日期及主办部门，查找公开的摄影服务需求或合作入口。若无需求证据，标注为调研线索。";
  } else if (status === "open" && kind === "official_notice") {
    recommendedUse = /短视频|摄影|影像|拍摄/.test(title)
      ? "核对作品规格、授权和发布规则。符合条件时，可以选一组原创作品试投，并将适合公开展示的成片用作同类客户的样片。"
      : "核对参与资格、投稿规格及作品使用规则，再评估是否值得准备一份样稿。";
    prompt = "从公告原文核实主办方、参与条件、交付规格及使用授权。说明潜在曝光或作品集价值，并单列未明确的报酬、合作或采购条件。";
  } else if (status === "result" && !isPurchase) {
    recommendedUse = "研究入选作品和主办方的发布渠道，为下一次征集准备同类样片。";
    prompt = "从原文提取主办方、活动主题与公布结果，核实是否有下一届活动的官方安排。";
  }
  const card: OpportunityCard = {
    id: createHash("sha256").update(addr.key).digest("hex").slice(0, 24),
    title: signal.title, url: signal.url, source: signal.source, sourceId,
    publishedAt: published?.value ?? null, summary: signal.summary ?? "", kind, status, statusLabel, score,
    matchedKeywords: matched.slice(0, 35), regionMatch: Boolean(region), ...(declaredRegion ? { region: declaredRegion } : {}),
    regionStatus, reasons, evidence, recommendedUse,
    researchPrompt: "围绕「" + topic.name + "」，查阅「" + signal.title + "」" + (signal.url.length <= 1300 ? "（" + signal.url + "）" : "的原始发布页面") + "。" + prompt + "逐项引用原文，区分已披露信息和推断。",
    deadline: useEnd?.date.value ?? null,
  };
  return { card, addressKey: addr.key, titleKey: title.replace(/[\p{P}\p{Z}\s]/gu, ""), official, published: published?.time ?? -Infinity };
}

/** Each evaluation uses only its input and the explicit time supplied by the caller. */
export function analyzeOpportunities(topic: OpportunityTopic, signals: readonly OpportunitySignal[], asOf: string | Date, limit = 24): OpportunityCard[] {
  const now = asOfDate(asOf);
  const terms = termsFor(topic);
  const candidates = signals.map((signal) => assess(topic, terms, signal, now)).filter((c): c is Candidate => c !== null);
  const keyOrder = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
  // A newly changed page can announce the outcome after an old headline invited bids.
  // Prefer the actual publisher and most recent evidence before applying fit ranking.
  candidates.sort((a, b) => Number(b.official) - Number(a.official) || b.published - a.published ||
    Number(["withdrawn", "result"].includes(b.card.status)) - Number(["withdrawn", "result"].includes(a.card.status)) ||
    b.card.summary.length - a.card.summary.length || keyOrder(a.card.url, b.card.url) || keyOrder(a.card.title, b.card.title) || keyOrder(a.card.sourceId, b.card.sourceId) || keyOrder(a.card.summary, b.card.summary));
  const unique: Candidate[] = [];
  const addresses = new Set<string>();
  const titles = new Map<string, Candidate[]>();
  for (const row of candidates) {
    if (addresses.has(row.addressKey)) continue;
    addresses.add(row.addressKey);
    // Keep recurrent notices and genuinely distinct stages, even with an identical heading.
    const grouped = titles.get(row.titleKey) ?? [];
    if (row.titleKey.length >= 10 && grouped.some((prior) => prior.card.status === row.card.status &&
      Number.isFinite(prior.published) && Number.isFinite(row.published) && Math.abs(prior.published - row.published) <= 7 * dayMs &&
      prior.card.deadline === row.card.deadline)) continue;
    grouped.push(row);
    titles.set(row.titleKey, grouped);
    unique.push(row);
  }
  unique.sort((a, b) => b.card.score - a.card.score || b.published - a.published || keyOrder(a.addressKey, b.addressKey));
  return unique.slice(0, Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : 24).map((row) => row.card);
}
