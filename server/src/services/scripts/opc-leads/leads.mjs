import { fileURLToPath } from 'node:url'
import { LeadsStore } from './leads-store.mjs'
import { normalizeSettings, scoreLead } from './leads-scoring.mjs'
import { leadsToCsv, normalizeImportedLead, parseLeadImport } from './leads-import.mjs'
import { generateProjectPlan, LEAD_PLATFORMS } from './leads-project.mjs'
import { createLeadConnector } from './leads-connectors.mjs'
import { LeadsMonitor } from './leads-monitor.mjs'

const STATUSES = new Set(['new', 'approved', 'ignored', 'following', 'won'])
const STATUS_LABELS = { new: '待审核', approved: '已通过', ignored: '已忽略', following: '跟进中', won: '已成交' }
const ACTIVITY_TYPES = new Set(['note', 'status', 'import', 'score'])

const DEMO_LEADS = [
  { platform: '小红书', author: '小林学姐', title: '有没有适合一人公司的获客工具？', content: '刚开始做自媒体，每天手动找客户太累了。想知道有没有 AI 获客工具可以帮我从评论里筛选潜在客户，最好这周就能试用。', keywords: ['AI', '获客', '自媒体'], demo: true },
  { platform: '抖音', author: '阿凯讲增长', title: '评论区有人问怎么买', content: '这条视频下面好几个人问多少钱、怎么买，还想直接要试用链接。有没有更自动的线索整理方式？', keywords: ['获客', '转化'], demo: true },
  { platform: 'B站', author: '运营日记', title: '分享我的客户跟进流程', content: '现在用表格记录客户，但线索多了容易乱。想找一个能评分、能备注、能跟进的本地方案。', keywords: ['客户', '运营'], demo: true },
  { platform: 'X', author: 'Mia Chen', title: 'Looking for a social listening tool', content: 'I need a simple tool to find buying intent in comments and prioritize leads. Looking for a trial this week.', keywords: ['social listening', 'leads'], demo: true },
  { platform: '快手', author: '县城创业哥', title: '今天记录', content: '今天去店里忙了一天，回家剪视频。希望大家多支持。', keywords: [], demo: true },
]

function sendJson(res, status, value, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers })
  res.end(JSON.stringify(value))
}

function sendError(res, status, message) { sendJson(res, status, { error: message }) }

async function readJson(req, limit = 12 * 1024 * 1024) {
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > limit) throw new Error('请求正文过大，请减少单次导入数量。')
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new Error('请求正文不是有效 JSON。') }
}

function sameOrigin(req) {
  const origin = req.headers.origin
  if (!origin) return true
  try { return new URL(origin).host === req.headers.host }
  catch { return false }
}

function text(value, limit = 12_000) { return String(value || '').trim().slice(0, limit) }

function normalizePlatforms(value, fallback = LEAD_PLATFORMS) {
  if (!Array.isArray(value)) return fallback
  return [...new Set(value.filter((platform) => LEAD_PLATFORMS.includes(platform)))]
}

function normalizeSearchPlan(value, platforms) {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const query = text(item?.query, 120)
    if (!query || !platforms.includes(item?.platform)) return []
    return [{
      id: text(item?.id, 120) || `${item.platform}-${query}`,
      platform: item.platform,
      query,
      purpose: text(item?.purpose, 120) || '寻找潜在需求与购买信号',
      enabled: item?.enabled !== false,
    }]
  }).slice(0, 40)
}

export function createLeadsMiddleware(options = {}) {
  const store = options.store || new LeadsStore(options.dataDir || process.env.LEADS_DATA || fileURLToPath(new URL('../.leads/', import.meta.url)))
  const scorer = options.scorer || scoreLead
  const planGenerator = options.planGenerator || generateProjectPlan
  const connector = options.connector || createLeadConnector(options.connectorOptions)
  const monitor = options.monitor || new LeadsMonitor({ store, connector, scorer })
  const configuredEngine = Boolean(process.env.LEADS_AI_ENDPOINT && process.env.LEADS_AI_API_KEY)
  const engineLabel = configuredEngine ? '本地大模型连接已配置' : '本地智能规则'

  const middleware = async function leadsMiddleware(req, res, next) {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`)
    const path = options.mounted
      ? '/api/leads' + (url.pathname === '/' ? '' : url.pathname)
      : url.pathname
    if (path !== '/api/leads' && !path.startsWith('/api/leads/')) return next()
    try {
      if (req.method !== 'GET' && (!sameOrigin(req) || req.headers['x-leads-request'] !== '1')) {
        return sendError(res, 403, '请求来源或本地请求标记无效。')
      }

      if (path === '/api/leads/projects' && req.method === 'GET') {
        return sendJson(res, 200, { projects: store.listProjects(), capabilities: connector.capabilities(), engine: configuredEngine ? 'openai-compatible' : 'local-rules', engineLabel, version: 2 })
      }

      if (path === '/api/leads/projects' && req.method === 'POST') {
        const body = await readJson(req, 256 * 1024)
        const name = text(body.name, 60)
        const description = text(body.description, 4_000)
        if (!name) return sendError(res, 400, '请输入项目名称。')
        if (description.length < 12) return sendError(res, 400, '请用至少 12 个字介绍产品、服务对象和解决的问题。')
        const plan = await planGenerator(name, description)
        const project = store.createProject({ name, description, plan, platforms: normalizePlatforms(body.platforms) })
        return sendJson(res, 201, { project, capabilities: connector.capabilities() })
      }

      const projectMatch = path.match(/^\/api\/leads\/projects\/([^/]+)(?:\/(monitor|scan))?$/)
      if (projectMatch) {
        const id = decodeURIComponent(projectMatch[1])
        const action = projectMatch[2]
        const current = store.getProject(id)
        if (!current) return sendError(res, 404, '项目不存在。')

        if (!action && req.method === 'GET') return sendJson(res, 200, { project: store.getProject(id), capabilities: connector.capabilities() })

        if (!action && req.method === 'DELETE') {
          if (!store.deleteProject(id)) return sendError(res, 404, '项目不存在。')
          monitor.cancelProject(id)
          await options.onProjectChange?.(req, id, 'opc_growth.lead_project_deleted')
          return sendJson(res, 200, { projects: store.listProjects() })
        }

        if (!action && req.method === 'PATCH') {
          const body = await readJson(req, 512 * 1024)
          const patch = {}
          if (body.name !== undefined) {
            patch.name = text(body.name, 60) || current.name
            patch.productName = patch.name
          }
          if (body.description !== undefined) patch.description = text(body.description, 4_000)
          if (body.platforms !== undefined) patch.platforms = normalizePlatforms(body.platforms, current.platforms)
          if (body.intervalSeconds !== undefined) patch.intervalSeconds = Math.max(60, Math.min(3600, Number(body.intervalSeconds) || 300))
          if (body.keywords !== undefined) {
            const settings = normalizeSettings({ productName: patch.name || current.name, keywords: body.keywords })
            patch.productName = settings.productName
            patch.keywords = settings.keywords
            patch.profile = { ...current.profile, keywords: settings.keywords }
          }
          if (body.searchPlan !== undefined) patch.searchPlan = normalizeSearchPlan(body.searchPlan, patch.platforms || current.platforms)
          if (body.regenerate || (body.description !== undefined && body.description !== current.description)) {
            const plan = await planGenerator(patch.name || current.name, patch.description ?? current.description)
            patch.productName = patch.name || current.name
            patch.profile = plan
            patch.searchPlan = plan.searchPlan
            patch.keywords = plan.keywords
          }
          if (!Object.keys(patch).length) return sendError(res, 400, '没有可更新的项目字段。')
          const project = store.updateProject(id, patch)
          if (!project) return sendError(res, 404, '项目不存在。')
          await options.onProjectChange?.(req, id, 'opc_growth.lead_project_updated')
          return sendJson(res, 200, { project })
        }

        if (action === 'monitor' && req.method === 'POST') {
          const body = await readJson(req, 64 * 1024)
          if (typeof body.enabled !== 'boolean') return sendError(res, 400, '请提供是否开启持续搜寻。')
          const enabled = body.enabled
          if (enabled && !monitor.automatedPlatforms(current).length) {
            return sendError(res, 409, '该项目只包含需要手动导入的平台。请选择 B站、小红书或 X，或先配置 X 官方 API。')
          }
          if (enabled && !monitor.searchPlans(current).length) {
            return sendError(res, 409, '没有启用的搜索计划，请先编辑并启用至少一条关键词。')
          }
          const project = store.setMonitoring(id, enabled)
          if (!project) return sendError(res, 404, '项目不存在。')
          if (enabled) void monitor.runProject(id, { force: true })
          else monitor.cancelProject(id)
          return sendJson(res, 202, { project: store.getProject(id), capabilities: connector.capabilities() })
        }

        if (action === 'scan' && req.method === 'POST') {
          if (!monitor.automatedPlatforms(current).length) return sendError(res, 409, '该项目没有可用的自动公开搜索通道，请手动导入。')
          if (!monitor.searchPlans(current).length) return sendError(res, 409, '没有启用的搜索计划，请先编辑并启用至少一条关键词。')
          void monitor.runProject(id, { force: true })
          return sendJson(res, 202, { project: store.getProject(id), message: '已提交公开搜寻请求。' })
        }
        return sendError(res, 405, '不支持的请求方法。')
      }

      if (path === '/api/leads' && req.method === 'GET') {
        const projectId = url.searchParams.get('projectId') || 'default'
        const project = store.getProject(projectId)
        if (!project) return sendError(res, 404, '项目不存在。')
        return sendJson(res, 200, {
          leads: store.listLeads(projectId),
          stats: store.stats(projectId),
          settings: store.getSettings(projectId),
          project,
          capabilities: connector.capabilities(),
          engine: configuredEngine ? 'openai-compatible' : 'local-rules',
          engineLabel,
          version: 2,
        })
      }

      if (path === '/api/leads/export' && req.method === 'GET') {
        const projectId = url.searchParams.get('projectId') || 'default'
        const leads = store.listLeads(projectId)
        if (url.searchParams.get('format') === 'csv') {
          res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="leads.csv"', 'cache-control': 'no-store' })
          return res.end(leadsToCsv(leads))
        }
        return sendJson(res, 200, { version: 2, projectId, exportedAt: new Date().toISOString(), leads }, { 'content-disposition': 'attachment; filename="leads.json"' })
      }

      if (path === '/api/leads/settings' && req.method === 'PATCH') {
        const body = await readJson(req, 64 * 1024)
        const projectId = text(body.projectId, 80) || 'default'
        if (!store.getProject(projectId)) return sendError(res, 404, '项目不存在。')
        const settings = normalizeSettings(body)
        store.saveSettings(settings, projectId)
        return sendJson(res, 200, { settings })
      }

      if (path === '/api/leads/import' && req.method === 'POST') {
        const body = await readJson(req)
        const projectId = text(body.projectId, 80) || 'default'
        const project = store.getProject(projectId)
        if (!project) return sendError(res, 404, '项目不存在。')
        const items = Array.isArray(body.leads)
          ? body.leads.slice(0, 500).map(normalizeImportedLead).filter(Boolean)
          : parseLeadImport(body.content, String(body.filename || ''))
        if (!items.length) return sendError(res, 400, '没有找到有效线索。')
        const settings = { ...store.getSettings(projectId), profile: project.profile }
        let inserted = 0
        let duplicates = 0
        const imported = []
        for (const item of items) {
          const score = await scorer(item, settings)
          if (!store.hasProject(projectId)) return sendError(res, 404, '项目已删除。')
          const lead = store.insertLead(item, score, projectId)
          if (lead) {
            inserted += 1
            imported.push(lead)
            store.addActivity(lead.id, 'import', score.engine === 'local-rules' ? '导入并完成本地智能评分' : '导入并完成大模型评分')
          } else duplicates += 1
        }
        return sendJson(res, 201, { inserted, duplicates, imported, stats: store.stats(projectId) })
      }

      if (path === '/api/leads/demo' && req.method === 'POST') {
        const body = await readJson(req, 64 * 1024)
        const projectId = text(body.projectId, 80) || 'default'
        const project = store.getProject(projectId)
        if (!project) return sendError(res, 404, '项目不存在。')
        const settings = { ...store.getSettings(projectId), profile: project.profile }
        let inserted = 0
        let duplicates = 0
        for (const [index, item] of DEMO_LEADS.entries()) {
          const normalized = normalizeImportedLead({ ...item, discoveredAt: new Date(Date.now() - index * 3_600_000).toISOString() }, index)
          const score = await scorer(normalized, settings)
          if (!store.hasProject(projectId)) return sendError(res, 404, '项目已删除。')
          const lead = store.insertLead(normalized, score, projectId)
          if (lead) { inserted += 1; store.addActivity(lead.id, 'import', '载入示例线索') }
          else duplicates += 1
        }
        return sendJson(res, 201, { inserted, duplicates, stats: store.stats(projectId) })
      }

      const match = path.match(/^\/api\/leads\/([^/]+)(?:\/(activities|rescore))?$/)
      if (!match) return sendError(res, 404, '接口不存在。')
      const id = decodeURIComponent(match[1])
      const action = match[2]
      const lead = store.getLead(id)
      if (!lead) return sendError(res, 404, '线索不存在。')
      const project = store.getProject(lead.project_id)

      if (action === 'activities' && req.method === 'GET') return sendJson(res, 200, { activities: store.listActivities(id) })
      if (action === 'activities' && req.method === 'POST') {
        const body = await readJson(req, 256 * 1024)
        const content = text(body.content, 4_000)
        if (!content) return sendError(res, 400, '请输入跟进备注。')
        if (!store.hasProject(lead.project_id)) return sendError(res, 404, '项目已删除。')
        const type = ACTIVITY_TYPES.has(body.type) ? body.type : 'note'
        const activity = store.addActivity(id, type, content)
        if (type === 'note') store.updateLead(id, { notes: content })
        return sendJson(res, 201, { activity, lead: store.getLead(id) })
      }
      if (action === 'rescore' && req.method === 'POST') {
        const score = await scorer(lead, { ...store.getSettings(lead.project_id), profile: project.profile })
        const updated = store.updateLead(id, score)
        if (!updated) return sendError(res, 404, '线索不存在。')
        store.addActivity(id, 'score', score.engine === 'local-rules' ? '重新完成本地智能评分' : '重新完成大模型评分')
        return sendJson(res, 200, { lead: updated })
      }
      if (!action && req.method === 'PATCH') {
        const body = await readJson(req, 256 * 1024)
        const patch = {}
        if (body.status !== undefined) {
          if (!STATUSES.has(body.status)) return sendError(res, 400, '线索状态无效。')
          patch.status = body.status
        }
        if (body.notes !== undefined) patch.notes = text(body.notes, 4_000)
        if (!Object.keys(patch).length) return sendError(res, 400, '没有可更新的字段。')
        const updated = store.updateLead(id, patch)
        if (!updated) return sendError(res, 404, '线索不存在。')
        if (patch.status && patch.status !== lead.status) store.addActivity(id, 'status', `状态更新为${STATUS_LABELS[patch.status]}`)
        return sendJson(res, 200, { lead: updated })
      }
      return sendError(res, 405, '不支持的请求方法。')
    } catch (error) {
      return sendError(res, 400, error?.message || '请求处理失败。')
    }
  }
  middleware.close = () => {
    monitor.close()
    store.close()
  }
  middleware.monitor = monitor
  middleware.store = store
  if (options.autoStart ?? !process.env.VITEST) monitor.start()
  return middleware
}
