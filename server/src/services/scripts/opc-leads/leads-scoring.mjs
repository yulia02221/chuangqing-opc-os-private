const PLATFORM_ALIASES = new Map([
  ['douyin', '抖音'], ['抖音', '抖音'], ['dy', '抖音'],
  ['xiaohongshu', '小红书'], ['xhs', '小红书'], ['小红书', '小红书'], ['rednote', '小红书'],
  ['bilibili', 'B站'], ['b站', 'B站'], ['bibi', 'B站'], ['哔哩哔哩', 'B站'],
  ['kuaishou', '快手'], ['快手', '快手'], ['ks', '快手'], ['kwai', '快手'],
  ['x', 'X'], ['twitter', 'X'], ['x.com', 'X'],
  ['generic', '通用'], ['通用', '通用'], ['web', '通用'], ['其他', '通用'],
])

const DEFAULT_SETTINGS = {
  productName: 'AI 获客工具',
  keywords: ['AI', '获客', '引流', '客户', '转化', '自媒体', '运营', '效率工具', '自动化'],
}

const INTENT_TERMS = [
  ['怎么买', 24], ['多少钱', 22], ['求链接', 28], ['哪里买', 24], ['报价', 22], ['购买', 18], ['试用', 18],
  ['怎么收费', 22], ['怎么用', 14], ['推荐', 12], ['能用吗', 14], ['副业', 14], ['获客', 16], ['引流', 16],
  ['客户', 14], ['转化', 16], ['私信', 12], ['buy', 20], ['price', 20], ['pricing', 20], ['recommend', 14],
  ['need', 12], ['looking for', 18], ['trial', 16], ['how much', 22], ['link', 12],
]

const URGENCY_TERMS = [
  ['今天', 24], ['现在', 20], ['马上', 24], ['急需', 28], ['着急', 26], ['立刻', 26], ['本周', 18], ['最近', 14],
  ['刚需', 22], ['预算', 16], ['年底', 18], ['urgent', 28], ['asap', 28], ['today', 24], ['now', 18], ['immediately', 26],
]

const STRONG_INTENT_TERMS = ['求链接', '怎么买', '多少钱', '哪里买', '报价', '怎么收费', '购买', 'buy', 'price', 'pricing', 'how much', 'looking for']
const STRONG_URGENCY_TERMS = ['急需', '着急', '立刻', '马上', '今天', '现在', 'urgent', 'asap', 'today', 'immediately']

const clampScore = (value) => Number.isFinite(Number(value)) ? Math.max(0, Math.min(100, Math.round(Number(value)))) : 0
const unique = (items) => [...new Set(items.filter(Boolean))]

export function normalizePlatform(value) {
  const key = String(value || 'generic').trim().toLowerCase()
  return PLATFORM_ALIASES.get(key) || String(value || '通用').trim().slice(0, 20) || '通用'
}

export function defaultSettings() {
  return { ...DEFAULT_SETTINGS, keywords: [...DEFAULT_SETTINGS.keywords] }
}

export function normalizeSettings(input = {}) {
  const keywords = Array.isArray(input.keywords)
    ? input.keywords.map((item) => String(item).trim()).filter(Boolean).slice(0, 30)
    : String(input.keywords || '').split(/[,，\n]/).map((item) => item.trim()).filter(Boolean).slice(0, 30)
  return {
    productName: String(input.productName || DEFAULT_SETTINGS.productName).trim().slice(0, 60) || DEFAULT_SETTINGS.productName,
    keywords: keywords.length ? keywords : [...DEFAULT_SETTINGS.keywords],
  }
}

function matchedTerms(text, terms) {
  const lower = text.toLowerCase()
  return terms.flatMap(([term, weight]) => lower.includes(term.toLowerCase()) ? [{ term, weight }] : [])
}

export function scoreLeadLocal(lead, settings = defaultSettings()) {
  const text = [lead.title, lead.content].filter(Boolean).join(' ')
  const lower = text.toLowerCase()
  const profileTerms = [
    ...(Array.isArray(settings.profile?.painPoints) ? settings.profile.painPoints : []),
    ...(Array.isArray(settings.profile?.idealCustomers) ? settings.profile.idealCustomers.flatMap((item) => item.keywords || []) : []),
  ]
  const fitTerms = unique([...(settings.keywords || []), ...profileTerms])
  const fitMatches = fitTerms.filter((keyword) => lower.includes(keyword.toLowerCase()))
  const negativeMatches = (settings.profile?.negativeTerms || []).filter((term) => lower.includes(String(term).toLowerCase()))
  const intentMatches = matchedTerms(text, INTENT_TERMS)
  const urgencyMatches = matchedTerms(text, URGENCY_TERMS)
  const intentPoints = intentMatches.reduce((sum, item) => sum + item.weight, 0)
  const urgencyPoints = urgencyMatches.reduce((sum, item) => sum + item.weight, 0)
  const fit = clampScore(28 + fitMatches.length * 17 + Math.min(12, intentMatches.length * 3))
  const intent = clampScore(Math.max(16 + intentPoints, STRONG_INTENT_TERMS.some((term) => lower.includes(term)) ? 72 : 0))
  const urgency = clampScore(Math.max(10 + urgencyPoints, STRONG_URGENCY_TERMS.some((term) => lower.includes(term)) ? 55 : 0))
  const score = clampScore(fit * 0.4 + intent * 0.4 + urgency * 0.2 - negativeMatches.length * 18)
  const reasons = []
  if (fitMatches.length) reasons.push(`命中目标关键词：${fitMatches.slice(0, 4).join('、')}`)
  else reasons.push('未命中当前目标产品关键词')
  if (negativeMatches.length) reasons.push(`出现低相关信号：${negativeMatches.slice(0, 3).join('、')}`)
  if (intentMatches.length) reasons.push(`出现购买/咨询信号：${intentMatches.slice(0, 4).map((item) => item.term).join('、')}`)
  else reasons.push('暂未发现明确购买或咨询表达')
  if (urgencyMatches.length) reasons.push(`出现时间压力：${urgencyMatches.slice(0, 3).map((item) => item.term).join('、')}`)
  const summary = score >= 65
    ? '高意向信号，建议优先核对原帖并人工回复'
    : score >= 50
      ? '有潜在需求，建议先查看上下文再决定是否跟进'
      : '信号较弱，可先观察或忽略'
  return {
    fit,
    intent,
    urgency,
    score,
    summary,
    reasons,
    keywords: unique(fitMatches),
    suggestedAction: score >= 65 ? '优先人工跟进' : score >= 50 ? '人工核对后跟进' : '继续观察',
    engine: 'local-rules',
  }
}

export async function scoreLead(lead, settings, options = {}) {
  const local = scoreLeadLocal(lead, settings)
  const endpoint = options.endpoint || process.env.LEADS_AI_ENDPOINT
  const apiKey = options.apiKey || process.env.LEADS_AI_API_KEY
  const model = options.model || process.env.LEADS_AI_MODEL || 'gpt-4o-mini'
  if (!endpoint || !apiKey) return local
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
          { role: 'system', content: '你是社交线索评分助手。只评估产品匹配度、购买意向和紧迫度，返回 0-100 整数及简短中文理由，不做自动互动建议。' },
          { role: 'user', content: JSON.stringify({ product: settings.productName, keywords: settings.keywords, customerProfile: settings.profile || null, lead: { platform: lead.platform, author: lead.author, title: lead.title, content: lead.content } }) },
        ],
      }),
    })
    if (!response.ok) return local
    const payload = await response.json()
    const content = payload?.choices?.[0]?.message?.content
    const parsed = JSON.parse(content)
    const fit = clampScore(Number(parsed.fit))
    const intent = clampScore(Number(parsed.intent))
    const urgency = clampScore(Number(parsed.urgency))
    const score = clampScore(Number(parsed.score ?? fit * 0.4 + intent * 0.4 + urgency * 0.2))
    return {
      fit,
      intent,
      urgency,
      score,
      summary: String(parsed.summary || local.summary).slice(0, 160),
      reasons: Array.isArray(parsed.reasons) ? parsed.reasons.map(String).slice(0, 5) : local.reasons,
      keywords: local.keywords,
      suggestedAction: score >= 65 ? '优先人工跟进' : score >= 50 ? '人工核对后跟进' : '继续观察',
      engine: 'openai-compatible',
    }
  } catch {
    return local
  } finally {
    clearTimeout(timeout)
  }
}
