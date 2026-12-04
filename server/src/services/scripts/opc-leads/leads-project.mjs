export const LEAD_PLATFORMS = ['抖音', '小红书', 'B站', '快手', 'X']

const AUDIENCE_RULES = [
  { label: '独立开发者', terms: ['独立开发', 'indie hacker', '个人开发', '一人公司'], keywords: ['独立开发', 'indie hacker'] },
  { label: '出海团队', terms: ['出海', '跨境', '海外业务', 'global team'], keywords: ['出海', '跨境', '海外'] },
  { label: 'AI 创业团队', terms: ['ai 创业', 'ai公司', 'ai 公司', '人工智能创业', 'aigc 团队'], keywords: ['AI 创业', 'AIGC'] },
  { label: '跨境电商卖家', terms: ['跨境电商', '亚马逊', '独立站', '电商卖家'], keywords: ['跨境电商', '独立站', '亚马逊'] },
  { label: '自媒体与内容创作者', terms: ['自媒体', '内容创作者', '博主', 'up主', '视频创作者'], keywords: ['自媒体', '博主', '内容创作'] },
  { label: '中小企业运营团队', terms: ['中小企业', '小团队', '运营团队', '增长团队'], keywords: ['中小企业', '小团队', '增长'] },
  { label: '设计师与创意工作者', terms: ['设计师', '创意工作', '设计工作室'], keywords: ['设计师', '设计工作室'] },
  { label: '电商与线下商家', terms: ['电商', '线下商家', '实体店', '门店'], keywords: ['电商', '实体店', '门店'] },
]

const PAIN_RULES = [
  { label: '支付与订阅', terms: ['代付', '支付', '充值', '订阅', '续费', '虚拟卡', '信用卡'], keywords: ['代付', '支付', '订阅', '充值'] },
  { label: '获客与转化', terms: ['获客', '引流', '客户', '线索', '转化', '销售'], keywords: ['获客', '引流', '客户', '线索'] },
  { label: '内容生产效率', terms: ['剪辑', '文案', '内容生产', '短视频', '直播', '脚本'], keywords: ['剪辑', '文案', '短视频', '脚本'] },
  { label: '自动化与效率', terms: ['自动化', '效率', '工作流', '批量', '助手', '工具'], keywords: ['自动化', '效率', '工作流'] },
  { label: '账号与合规', terms: ['账号', '封号', '风控', '合规', '认证', '发票'], keywords: ['账号', '风控', '合规', '发票'] },
  { label: '数据与决策', terms: ['数据', '分析', '报表', '监控', '竞品', '舆情'], keywords: ['数据分析', '监控', '竞品'] },
]

const NEED_TERMS = ['推荐', '怎么买', '求推荐', '哪里买', '多少钱', '求链接']
const DEFAULT_NEGATIVE_TERMS = ['招聘', '兼职', '刷单', '代练']

const unique = (items, limit = 30) => [...new Set(items.map((item) => String(item || '').trim()).filter(Boolean))].slice(0, limit)
const includesAny = (text, terms) => terms.filter((term) => text.includes(term.toLowerCase()))

function productSignals(name, description) {
  const acronyms = description.match(/\b[A-Z][A-Z0-9]{1,15}\b/g) || []
  const phrases = description.split(/[，。；;!?！？\n]/).map((item) => item.trim()).filter(Boolean)
  const offers = phrases.filter((phrase) => /(帮助|面向|服务|提供|解决|搞定|代付|生成|分析|管理)/.test(phrase)).slice(0, 4)
  return { acronyms: unique(acronyms, 8), offers }
}

export function localProjectPlan(name, description) {
  const lower = description.toLowerCase()
  const signals = productSignals(name, description)
  const audiences = AUDIENCE_RULES.filter((rule) => includesAny(lower, rule.terms).length)
  const pains = PAIN_RULES.filter((rule) => includesAny(lower, rule.terms).length)
  const audienceKeywords = audiences.flatMap((item) => item.keywords)
  const painKeywords = pains.flatMap((item) => item.keywords)
  const fallbackAudience = {
    label: '正在主动寻找解决方案的个人或小团队',
    reason: '项目介绍未指定具体行业，先围绕明确需求、咨询和购买信号筛选',
    keywords: ['求推荐', '怎么买', '解决方案'],
  }
  const idealCustomers = (audiences.length ? audiences : [fallbackAudience]).map((item) => ({
    label: item.label,
    reason: audiences.length ? '从项目介绍中的服务对象与使用场景识别' : item.reason,
    keywords: item.keywords,
  }))
  const coreTerms = unique([name, ...signals.acronyms, ...painKeywords], 12).filter((item) => item.length <= 16)
  const keywords = unique([...coreTerms, ...audienceKeywords, ...painKeywords], 24)
  const querySeeds = [
    ...painKeywords.slice(0, 4).map((term) => `${term} ${NEED_TERMS[0]}`),
    ...painKeywords.slice(0, 3).map((term) => `${term} ${NEED_TERMS[1]}`),
    ...audienceKeywords.slice(0, 2).map((term) => `${term} ${name}`),
    ...signals.acronyms.slice(0, 3).map((term) => `${term} ${NEED_TERMS[2]}`),
  ]
  const searchPlan = LEAD_PLATFORMS.flatMap((platform) => unique(querySeeds, 6).slice(0, 4).map((query, index) => ({
    id: `${platform}-${index + 1}`,
    platform,
    query,
    purpose: index < 2 ? '寻找明确购买或咨询信号' : '拓展潜在需求与竞品讨论',
    enabled: true,
  })))
  return {
    summary: audiences.length
      ? `为${audiences.map((item) => item.label).join('、')}提供 ${name}，优先寻找${pains.length ? pains.map((item) => item.label).join('、') : '明确需求'}相关的主动咨询。`
      : `根据“${name}”的项目介绍，优先寻找主动咨询、求推荐和比较方案的潜在客户。`,
    idealCustomers,
    painPoints: pains.map((item) => item.label),
    offers: signals.offers,
    buyingSignals: [...NEED_TERMS, '急需', '预算', '试用', '报价'],
    negativeTerms: DEFAULT_NEGATIVE_TERMS,
    keywords,
    searchPlan,
    engine: 'local-project-rules',
  }
}

function normalizePlan(raw, fallback) {
  if (!raw || typeof raw !== 'object') return fallback
  const idealCustomers = Array.isArray(raw.idealCustomers)
    ? raw.idealCustomers.map((item) => ({
      label: String(item?.label || '').slice(0, 60),
      reason: String(item?.reason || '').slice(0, 160),
      keywords: Array.isArray(item?.keywords) ? item.keywords.map(String).slice(0, 8) : [],
    })).filter((item) => item.label).slice(0, 6)
    : fallback.idealCustomers
  const searchPlan = Array.isArray(raw.searchPlan)
    ? raw.searchPlan.flatMap((item) => {
      const platforms = Array.isArray(item?.platforms) ? item.platforms : [item?.platform]
      return platforms.filter((platform) => LEAD_PLATFORMS.includes(platform)).map((platform) => ({
        id: String(item?.id || `${platform}-${item?.query}`).slice(0, 120),
        platform,
        query: String(item?.query || '').slice(0, 120),
        purpose: String(item?.purpose || '寻找潜在需求与购买信号').slice(0, 120),
        enabled: item?.enabled !== false,
      }))
    }).filter((item) => item.query).slice(0, 40)
    : fallback.searchPlan
  return {
    summary: String(raw.summary || fallback.summary).slice(0, 240),
    idealCustomers: idealCustomers.length ? idealCustomers : fallback.idealCustomers,
    painPoints: Array.isArray(raw.painPoints) ? raw.painPoints.map(String).slice(0, 10) : fallback.painPoints,
    offers: Array.isArray(raw.offers) ? raw.offers.map(String).slice(0, 8) : fallback.offers,
    buyingSignals: Array.isArray(raw.buyingSignals) ? raw.buyingSignals.map(String).slice(0, 12) : fallback.buyingSignals,
    negativeTerms: Array.isArray(raw.negativeTerms) ? raw.negativeTerms.map(String).slice(0, 12) : fallback.negativeTerms,
    keywords: Array.isArray(raw.keywords) ? unique(raw.keywords, 24) : fallback.keywords,
    searchPlan: searchPlan.length ? searchPlan : fallback.searchPlan,
    engine: 'openai-compatible',
  }
}

export async function generateProjectPlan(name, description, options = {}) {
  const cleanName = String(name || '').trim().slice(0, 60)
  const cleanDescription = String(description || '').trim().slice(0, 4_000)
  const fallback = localProjectPlan(cleanName, cleanDescription)
  const endpoint = options.endpoint || process.env.LEADS_AI_ENDPOINT
  const apiKey = options.apiKey || process.env.LEADS_AI_API_KEY
  const model = options.model || process.env.LEADS_AI_MODEL || 'gpt-4o-mini'
  if (!endpoint || !apiKey) return fallback
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 20_000)
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: '你是 B2B 社交获客策略助手。根据项目介绍推断理想客户、痛点、关键词和五个平台的中文搜索 query。只返回 JSON，不生成联系话术，不建议自动互动。' },
          { role: 'user', content: JSON.stringify({ name: cleanName, description: cleanDescription, platforms: LEAD_PLATFORMS, schema: { summary: 'string', idealCustomers: [{ label: 'string', reason: 'string', keywords: ['string'] }], painPoints: ['string'], offers: ['string'], buyingSignals: ['string'], negativeTerms: ['string'], keywords: ['string'], searchPlan: [{ platform: '抖音|小红书|B站|快手|X', query: 'string', purpose: 'string', enabled: true }] } }) },
        ],
      }),
    })
    if (!response.ok) return fallback
    const payload = await response.json()
    return normalizePlan(JSON.parse(payload?.choices?.[0]?.message?.content || 'null'), fallback)
  } catch {
    return fallback
  } finally {
    clearTimeout(timeout)
  }
}

export function projectSearchUrl(platform, query) {
  const value = encodeURIComponent(query)
  if (platform === '抖音') return `https://www.douyin.com/search/${value}`
  if (platform === '小红书') return `https://www.xiaohongshu.com/search_result?keyword=${value}`
  if (platform === 'B站') return `https://search.bilibili.com/all?keyword=${value}`
  if (platform === '快手') return `https://www.kuaishou.com/search/video?searchKey=${value}`
  return `https://x.com/search?q=${value}&src=typed_query`
}
