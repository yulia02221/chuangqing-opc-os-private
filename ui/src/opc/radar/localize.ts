import type { AiRadar, TrendingRadar } from "@paperclipai/shared/opc-radar";

type Translation = Record<string, string>;
const chinese = /[\u3400-\u9fff]/u;
const latin = /[a-z]{2,}/i;
const sourceNames: Record<string, string> = {
  AllAfrica: "全非洲新闻网",
  "Buenos Aires Herald": "布宜诺斯艾利斯先驱报",
  "Islands Business": "太平洋岛国商业杂志",
  "Hacker News": "黑客新闻",
  "Pragmatic Engineer": "务实工程师",
  ChinaTalk: "中国对话",
};

let catalog: Promise<Translation> | undefined;
const recent = new Map<string, string>();
function loadCatalog() {
  return catalog ??= fetch("/opc-radar/zh.json").then(async (response) => {
    if (!response.ok) throw new Error("译文暂不可用");
    return await response.json() as Translation;
  }).catch(() => {
    catalog = undefined;
    return {} as Translation;
  });
}

function sourceName(value: string) {
  return (Object.hasOwn(sourceNames, value) ? sourceNames[value] : value)
    .replace(/\bResearch Feed\b/gi, "研究动态")
    .replace(/\bNewsroom\b/gi, "新闻中心")
    .replace(/\bBlog\b/gi, "博客")
    .replace(/\bResearch\b/gi, "研究")
    .replace(/\bNotes\b/gi, "笔记")
    .replace(/\bNews\b/gi, "新闻")
    .replace(/HuggingFace/g, "Hugging Face")
    .replace("Elon Musk", "埃隆·马斯克")
    .replace("Dario Amodei", "达里奥·阿莫代伊")
    .replace("Greg Brockman", "格雷格·布罗克曼");
}

function needsChinese(value: string) {
  return latin.test(value) && !chinese.test(value);
}

async function fetchUpdates(values: string[]) {
  const configured = import.meta.env.VITE_OPC_RADAR_TRANSLATION_URL;
  const local = ["127.0.0.1", "localhost"].includes(window.location.hostname);
  const url = configured || (local ? "http://127.0.0.1:3196/translate" : "");
  if (!url || !values.length) return;
  for (let i = 0; i < values.length; i += 100) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values.slice(i, i + 100)),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) break;
      const map = await response.json() as Translation;
      for (const [raw, text] of Object.entries(map)) {
        if (typeof text === "string" && chinese.test(text)) recent.set(raw, text);
      }
      while (recent.size > 2000) {
        const oldest = recent.keys().next().value;
        if (oldest === undefined) break;
        recent.delete(oldest);
      }
    } catch {
      break;
    }
  }
}

type RadarData = AiRadar | TrendingRadar;
async function translationsFor(values: string[]) {
  const dictionary = await loadCatalog();
  await fetchUpdates([...new Set(values.filter((value) => needsChinese(value) && !Object.hasOwn(dictionary, value) && !recent.has(value)))]);
  return (value: string) => (Object.hasOwn(dictionary, value) ? dictionary[value] : undefined) || recent.get(value);
}

export async function localizeRadar<T>(path: string, input: T): Promise<T> {
  if (path === "china") return input;
  const dataset = input as RadarData;
  const ai = path === "ai" ? dataset as AiRadar : undefined;
  const github = path.startsWith("github") ? dataset as TrendingRadar : undefined;
  const english = [
    ...(ai?.items?.flatMap(({ title, summary, reason }) => [title, summary, reason]) ?? []),
    ...(ai?.hot?.map(({ title }) => title) ?? []),
    ...(github?.items?.map(({ description }) => description) ?? []),
  ];
  const translation = await translationsFor(english);
  function localized(value: string) {
    return translation(value) || (needsChinese(value) ? "中文译文暂不可用，点击查看原文" : value);
  }

  if (ai) return {
    ...ai,
    items: ai.items?.map((item) => ({ ...item, title: localized(item.title), source: sourceName(item.source), summary: localized(item.summary), reason: localized(item.reason) })),
    hot: ai.hot?.map((item) => ({ ...item, title: localized(item.title) })),
  } as T;
  if (github) return {
    ...github,
    items: github.items.map((item) => ({ ...item, description: localized(item.description) })),
  } as T;
  return input;
}

