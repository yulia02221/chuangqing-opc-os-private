import { createHash } from 'node:crypto'
import { normalizePlatform } from './leads-scoring.mjs'

function parseCsvRows(input) {
  const text = String(input).replace(/^\uFEFF/, '')
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += '"'; index += 1 }
      else if (char === '"') quoted = false
      else field += char
    } else if (char === '"') quoted = true
    else if (char === ',') { row.push(field); field = '' }
    else if (char === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (char !== '\r') field += char
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  const nonEmpty = rows.filter((items) => items.some((item) => item.trim()))
  if (!nonEmpty.length) return []
  const headers = nonEmpty[0].map((item) => item.trim())
  return nonEmpty.slice(1).map((items) => Object.fromEntries(headers.map((header, index) => [header, items[index] ?? ''])))
}

function pick(source, keys) {
  for (const key of keys) {
    const value = source[key]
    if (value !== undefined && value !== null && String(value).trim()) return value
  }
  return ''
}

function safeUrl(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  try {
    const url = new URL(raw)
    return ['http:', 'https:'].includes(url.protocol) ? url.toString() : ''
  } catch { return '' }
}

function safeDate(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  if (/^\d{10,13}$/.test(raw)) {
    const number = Number(raw)
    const date = new Date(raw.length === 10 ? number * 1000 : number)
    return Number.isNaN(date.getTime()) ? '' : date.toISOString()
  }
  const date = new Date(raw)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}

export function normalizeImportedLead(input, index = 0) {
  const source = input && typeof input === 'object' ? input : {}
  const content = String(pick(source, ['content', 'text', 'comment', 'desc', 'description', '正文', '内容', '评论']) || '').trim().slice(0, 12_000)
  const title = String(pick(source, ['title', 'subject', '标题']) || '').trim().slice(0, 300)
  if (!content && !title) return null
  const platform = normalizePlatform(pick(source, ['platform', 'sourcePlatform', 'platformName', '平台']))
  const author = String(pick(source, ['author', 'nickname', 'userName', 'username', 'authorName', '作者', '昵称']) || '匿名用户').trim().slice(0, 120)
  const handle = String(pick(source, ['handle', 'userId', 'uid', 'user_id']) || '').trim().slice(0, 120)
  const url = safeUrl(pick(source, ['url', 'link', 'sourceUrl', 'postUrl', 'permalink', '链接']))
  const discoveredAt = safeDate(pick(source, ['discoveredAt', 'discovered_at', 'collectedAt', '采集时间'])) || new Date().toISOString()
  const publishedAt = safeDate(pick(source, ['publishedAt', 'published_at', 'createTime', 'create_time', '发布时间']))
  const keywords = Array.isArray(source.keywords)
    ? source.keywords.map(String).map((item) => item.trim()).filter(Boolean).slice(0, 20)
    : String(source.keywords || '').split(/[,，\s]/).map((item) => item.trim()).filter(Boolean).slice(0, 20)
  const sourceKey = url || createHash('sha256').update(`${platform}|${author}|${title}|${content}`).digest('hex')
  return {
    clientId: String(source.id || source.clientId || `import-${index + 1}`),
    sourceKey,
    platform,
    author,
    handle,
    title,
    content,
    url,
    publishedAt,
    discoveredAt,
    keywords,
    demo: Boolean(source.demo),
  }
}

export function parseLeadImport(text, filename = '') {
  const raw = String(text || '').replace(/^\uFEFF/, '').trim()
  if (!raw) throw new Error('导入内容为空。')
  let items
  if (filename.toLowerCase().endsWith('.csv') || (!raw.startsWith('[') && !raw.startsWith('{') && raw.includes(','))) {
    items = parseCsvRows(raw)
  } else {
    let parsed
    try { parsed = JSON.parse(raw) } catch { throw new Error('无法解析文件，请上传 CSV 或 JSON。') }
    items = Array.isArray(parsed) ? parsed : Array.isArray(parsed.leads) ? parsed.leads : Array.isArray(parsed.items) ? parsed.items : Array.isArray(parsed.data) ? parsed.data : [parsed]
  }
  const leads = items.map(normalizeImportedLead).filter(Boolean)
  if (!leads.length) throw new Error('没有找到有效线索，请检查是否包含 content、text 或 comment 字段。')
  return leads.slice(0, 500)
}

function csvCell(value) {
  const text = String(value ?? '')
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function leadsToCsv(leads) {
  const headers = ['id', 'platform', 'author', 'handle', 'title', 'content', 'url', 'status', 'fit', 'intent', 'urgency', 'score', 'summary', 'notes', 'discoveredAt']
  const lines = [headers.join(',')]
  for (const lead of leads) lines.push(headers.map((key) => csvCell(lead[key])).join(','))
  return `\uFEFF${lines.join('\r\n')}`
}
