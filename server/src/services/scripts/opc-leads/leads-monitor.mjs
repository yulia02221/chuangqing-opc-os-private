import { normalizeImportedLead } from './leads-import.mjs'

const nowIso = () => new Date().toISOString()

export class LeadsMonitor {
  constructor({ store, connector, scorer, intervalMs = 15_000, platformGapMs = 12_000, now = () => Date.now() }) {
    this.store = store
    this.connector = connector
    this.scorer = scorer
    this.intervalMs = intervalMs
    this.platformGapMs = platformGapMs
    this.now = now
    this.timer = null
    this.ticking = false
    this.running = new Set()
    this.lastPlatformAt = new Map()
    this.controllers = new Map()
    this.closed = false
  }

  start() {
    if (this.timer) return
    this.timer = setInterval(() => { void this.tick() }, this.intervalMs)
    this.timer.unref?.()
    void this.tick()
  }

  close() {
    this.closed = true
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    for (const controller of this.controllers.values()) controller.abort()
  }

  cancelProject(projectId) { this.controllers.get(projectId)?.abort() }

  async tick() {
    if (this.ticking) return
    this.ticking = true
    try {
      const due = this.store.listDueProjects(new Date(this.now()).toISOString())
      for (const project of due) await this.runProject(project.id)
    } finally {
      this.ticking = false
    }
  }

  automatedPlatforms(project) {
    const capabilities = this.connector.capabilities()
    return project.platforms.filter((platform) => {
      const mode = capabilities[platform]?.mode
      return mode === 'public' || mode === 'api' || mode === 'agent-reach'
    })
  }

  searchPlans(project, available = this.automatedPlatforms(project)) {
    return project.searchPlan.filter((item) => item.enabled && available.includes(item.platform) && item.query)
  }

  async runProject(projectId, { force = false } = {}) {
    if (this.closed) return { status: 'stopped' }
    if (this.running.has(projectId)) return { status: 'running' }
    const project = this.store.getProject(projectId)
    if (!project || (!force && !project.monitoringEnabled)) return { status: 'stopped' }
    const available = this.automatedPlatforms(project)
    if (!available.length) return { status: 'manual-only', message: '该项目没有可用的自动公开搜索通道，请手动导入或配置官方 API。' }
    const plans = this.searchPlans(project, available)
    if (!plans.length) return { status: 'no-plan', message: '没有启用的搜索计划，请先编辑项目关键词。' }
    const plannedPlatforms = available.filter((platform) => plans.some((item) => item.platform === platform))
    if (!plannedPlatforms.length) return { status: 'no-plan', message: '没有可用平台的搜索计划，请先编辑项目关键词。' }

    this.running.add(projectId)
    const startedAt = this.now()
    const cursor = project.cursor || 0
    const platform = plannedPlatforms[cursor % plannedPlatforms.length]
    const platformPlans = plans.filter((item) => item.platform === platform)
    const plan = platformPlans[Math.floor(cursor / plannedPlatforms.length) % platformPlans.length]
    const previous = this.lastPlatformAt.get(platform) || 0
    if (startedAt - previous < this.platformGapMs) {
      const retryAt = new Date(previous + this.platformGapMs + 1_000).toISOString()
      this.store.updateProjectRun(projectId, { nextRunAt: retryAt })
      this.running.delete(projectId)
      return { status: 'delayed', platform, retryAt }
    }

    const controller = new AbortController()
    this.controllers.set(projectId, controller)
    this.lastPlatformAt.set(platform, startedAt)
    const timestamp = nowIso()
    this.store.updateProjectRun(projectId, {
      cursor: cursor + 1,
      lastRunAt: timestamp,
      nextRunAt: new Date(startedAt + project.interval_seconds * 1_000).toISOString(),
      lastError: '',
      platformState: {
        [platform]: { status: 'running', label: '正在搜寻', detail: plan.query, lastRunAt: timestamp, lastError: '', resultCount: 0 },
      },
    })

    try {
      const items = await this.connector.search({ platform, query: plan.query, limit: 10, signal: controller.signal })
      if (controller.signal.aborted) return { status: 'stopped' }
      const settings = { ...this.store.getSettings(projectId), profile: project.profile }
      let inserted = 0
      let duplicates = 0
      for (const [index, item] of items.entries()) {
        const normalized = normalizeImportedLead({ ...item, platform, discoveredAt: new Date(this.now()).toISOString() }, index)
        if (!normalized) continue
        const score = await this.scorer(normalized, settings)
        if (controller.signal.aborted) return { status: 'stopped' }
        const lead = this.store.insertLead(normalized, score, projectId)
        if (lead) {
          inserted += 1
          this.store.addActivity(lead.id, 'import', `持续搜寻发现 · ${plan.query}`)
        } else duplicates += 1
      }
      const finishedAt = nowIso()
      const nextRunAt = new Date(this.now() + project.interval_seconds * 1_000).toISOString()
      const updated = this.store.updateProjectRun(projectId, {
        cursor: cursor + 1,
        failureCount: 0,
        lastRunAt: finishedAt,
        nextRunAt,
        lastError: '',
        platformState: {
          [platform]: { status: 'ok', label: '连接正常', detail: plan.query, lastRunAt: finishedAt, lastError: '', resultCount: items.length, inserted, duplicates },
        },
      })
      return { status: 'ok', platform, query: plan.query, inserted, duplicates, project: updated }
    } catch (error) {
      if (controller.signal.aborted) return { status: 'stopped' }
      const finishedAt = nowIso()
      const code = error?.code || 'UPSTREAM_BROKEN'
      const pauseMs = code === 'RATE_LIMITED' || code === 'PLATFORM_BLOCKED' ? 3_600_000 : code === 'NEED_LOGIN' || code === 'NEED_SETUP' ? 21_600_000 : 600_000
      const nextRunAt = new Date(this.now() + pauseMs).toISOString()
      const updated = this.store.updateProjectRun(projectId, {
        failureCount: (project.failure_count || 0) + 1,
        lastRunAt: finishedAt,
        nextRunAt,
        lastError: error?.message || '公开搜索暂时不可用。',
        platformState: {
          [platform]: { status: code === 'RATE_LIMITED' || code === 'PLATFORM_BLOCKED' ? 'paused' : 'error', label: code === 'RATE_LIMITED' || code === 'PLATFORM_BLOCKED' ? '已暂停' : '需要处理', detail: plan.query, lastRunAt: finishedAt, lastError: error?.message || '公开搜索暂时不可用。', resultCount: 0 },
        },
      })
      return { status: 'error', platform, code, message: error?.message || '公开搜索暂时不可用。', project: updated }
    } finally {
      this.running.delete(projectId)
      this.controllers.delete(projectId)
    }
  }
}
