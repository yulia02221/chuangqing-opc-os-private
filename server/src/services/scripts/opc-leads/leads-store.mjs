import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { defaultSettings } from './leads-scoring.mjs'
import { LEAD_PLATFORMS, localProjectPlan } from './leads-project.mjs'

const nowIso = () => new Date().toISOString()
const json = (value) => JSON.stringify(value)

function leadView(row) {
  if (!row) return null
  return {
    ...row,
    reasons: safeParse(row.reasons, []),
    keywords: safeParse(row.keywords, []),
    suggestedAction: row.suggested_action,
    publishedAt: row.published_at,
    discoveredAt: row.discovered_at,
    demo: Boolean(row.demo),
  }
}

function safeParse(value, fallback) {
  try { return JSON.parse(value) } catch { return fallback }
}

function leadsTableSql(name = 'leads') {
  return `
    CREATE TABLE IF NOT EXISTS ${name} (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL DEFAULT 'default' REFERENCES lead_projects(id),
      source_key TEXT NOT NULL,
      platform TEXT NOT NULL,
      author TEXT NOT NULL,
      handle TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      url TEXT NOT NULL DEFAULT '',
      published_at TEXT NOT NULL DEFAULT '',
      discovered_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new',
      fit INTEGER NOT NULL DEFAULT 0,
      intent INTEGER NOT NULL DEFAULT 0,
      urgency INTEGER NOT NULL DEFAULT 0,
      score INTEGER NOT NULL DEFAULT 0,
      summary TEXT NOT NULL DEFAULT '',
      reasons TEXT NOT NULL DEFAULT '[]',
      keywords TEXT NOT NULL DEFAULT '[]',
      suggested_action TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, source_key)
    );
  `
}

export class LeadsStore {
  constructor(dataDir) {
    mkdirSync(dataDir, { recursive: true })
    this.dataDir = dataDir
    this.db = new DatabaseSync(join(dataDir, 'leads.sqlite3'))
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;')
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS lead_settings (
        id INTEGER PRIMARY KEY CHECK(id = 1),
        product_name TEXT NOT NULL,
        keywords TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS lead_projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        product_name TEXT NOT NULL,
        keywords TEXT NOT NULL DEFAULT '[]',
        profile TEXT NOT NULL DEFAULT '{}',
        search_plan TEXT NOT NULL DEFAULT '[]',
        platforms TEXT NOT NULL DEFAULT '[]',
        monitoring_enabled INTEGER NOT NULL DEFAULT 0,
        interval_seconds INTEGER NOT NULL DEFAULT 300,
        cursor INTEGER NOT NULL DEFAULT 0,
        failure_count INTEGER NOT NULL DEFAULT 0,
        last_run_at TEXT NOT NULL DEFAULT '',
        next_run_at TEXT NOT NULL DEFAULT '',
        last_error TEXT NOT NULL DEFAULT '',
        platform_state TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS lead_activities (
        id TEXT PRIMARY KEY,
        lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
    `)
    const defaults = defaultSettings()
    this.db.prepare('INSERT OR IGNORE INTO lead_settings(id, product_name, keywords) VALUES(1, ?, ?)').run(defaults.productName, json(defaults.keywords))
    const columns = this.db.prepare('PRAGMA table_info(leads)').all()
    if (!columns.some((column) => column.name === 'project_id')) this.seedLegacyProject()
    this.migrateLeads(columns)
  }

  seedLegacyProject() {
    const settings = this.getLegacySettings()
    const plan = localProjectPlan(settings.productName, '社交平台公开意向线索工作台')
    const timestamp = nowIso()
    this.db.prepare(`
      INSERT OR IGNORE INTO lead_projects(
        id, name, description, product_name, keywords, profile, search_plan, platforms, created_at, updated_at
      ) VALUES('default', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(settings.productName, '从原有单项目线索工作台迁移', settings.productName, json(settings.keywords), json(plan), json(plan.searchPlan), json(LEAD_PLATFORMS), timestamp, timestamp)
  }

  migrateLeads(columns) {
    if (!columns.length) {
      this.db.exec(leadsTableSql())
    } else if (!columns.some((column) => column.name === 'project_id')) {
      this.db.exec('PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE;')
      try {
        this.db.exec(leadsTableSql('leads_project_migration'))
        const names = columns.map((column) => column.name)
        this.db.prepare(`
          INSERT INTO leads_project_migration(${names.join(',')}, project_id)
          SELECT ${names.join(',')}, 'default' FROM leads
        `).run()
        this.db.exec('DROP TABLE leads; ALTER TABLE leads_project_migration RENAME TO leads; COMMIT;')
      } catch (error) {
        this.db.exec('ROLLBACK;')
        throw error
      } finally {
        this.db.exec('PRAGMA foreign_keys = ON;')
      }
    }
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS leads_project_score ON leads(project_id, score DESC, discovered_at DESC);
      CREATE INDEX IF NOT EXISTS leads_project_status ON leads(project_id, status, score DESC);
      CREATE INDEX IF NOT EXISTS leads_project_platform ON leads(project_id, platform, score DESC);
      CREATE INDEX IF NOT EXISTS lead_activities_lead ON lead_activities(lead_id, created_at DESC);
    `)
  }

  close() { this.db.close() }

  getLegacySettings() {
    const row = this.db.prepare('SELECT product_name, keywords FROM lead_settings WHERE id=1').get()
    return { productName: row.product_name, keywords: safeParse(row.keywords, []) }
  }

  getSettings(projectId = 'default') {
    const row = this.db.prepare('SELECT product_name, keywords FROM lead_projects WHERE id=?').get(projectId)
    if (!row) return this.getLegacySettings()
    return { productName: row.product_name, keywords: safeParse(row.keywords, []) }
  }

  saveSettings(settings, projectId = 'default') {
    this.db.prepare('UPDATE lead_projects SET product_name=?, keywords=?, updated_at=? WHERE id=?').run(settings.productName, json(settings.keywords), nowIso(), projectId)
    if (projectId === 'default') {
      this.db.prepare('UPDATE lead_settings SET product_name=?, keywords=? WHERE id=1').run(settings.productName, json(settings.keywords))
    }
    return settings
  }

  projectView(row) {
    if (!row) return null
    const project = {
      ...row,
      productName: row.product_name,
      keywords: safeParse(row.keywords, []),
      profile: safeParse(row.profile, {}),
      searchPlan: safeParse(row.search_plan, []),
      platforms: safeParse(row.platforms, LEAD_PLATFORMS),
      platformState: safeParse(row.platform_state, {}),
      monitoringEnabled: Boolean(row.monitoring_enabled),
      lastRunAt: row.last_run_at,
      nextRunAt: row.next_run_at,
      lastError: row.last_error,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
    const platformRows = this.db.prepare('SELECT platform, COUNT(*) AS count, MAX(discovered_at) AS latest FROM leads WHERE project_id=? GROUP BY platform').all(row.id)
    const latestLeads = this.listLeads(row.id)
    project.platformCounts = Object.fromEntries(platformRows.map((item) => [item.platform, Number(item.count)]))
    project.latestByPlatform = Object.fromEntries(LEAD_PLATFORMS.map((platform) => [platform, latestLeads.find((lead) => lead.platform === platform) || null]))
    project.stats = this.stats(row.id)
    return project
  }

  getProject(id) {
    return this.projectView(this.db.prepare('SELECT * FROM lead_projects WHERE id=?').get(id))
  }

  getDefaultProject() { return this.getProject('default') }

  hasProject(id) { return Boolean(this.db.prepare('SELECT 1 FROM lead_projects WHERE id=?').get(id)) }

  listProjects() {
    return this.db.prepare("SELECT * FROM lead_projects ORDER BY CASE id WHEN 'default' THEN 0 ELSE 1 END, created_at DESC").all().map((row) => this.projectView(row))
  }

  createProject(input = {}) {
    const id = randomUUID()
    const timestamp = nowIso()
    const name = String(input.name || '').trim().slice(0, 60) || '未命名项目'
    const description = String(input.description || '').trim().slice(0, 4_000)
    const plan = input.plan || localProjectPlan(name, description)
    const platforms = Array.isArray(input.platforms) && input.platforms.length
      ? [...new Set(input.platforms.filter((platform) => LEAD_PLATFORMS.includes(platform)))]
      : [...LEAD_PLATFORMS]
    this.db.prepare(`
      INSERT INTO lead_projects(
        id, name, description, product_name, keywords, profile, search_plan, platforms, interval_seconds, created_at, updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?)
    `).run(id, name, description, name, json(plan.keywords), json(plan), json(plan.searchPlan), json(platforms), Math.max(60, Math.min(3600, Number(input.intervalSeconds) || 300)), timestamp, timestamp)
    return this.getProject(id)
  }

  updateProject(id, patch = {}) {
    const current = this.getProject(id)
    if (!current) return null
    const next = { ...current, ...patch }
    const timestamp = nowIso()
    this.db.prepare(`
      UPDATE lead_projects SET name=?, description=?, product_name=?, keywords=?, profile=?, search_plan=?, platforms=?, interval_seconds=?, updated_at=? WHERE id=?
    `).run(
      next.name, next.description, next.productName, json(next.keywords), json(next.profile), json(next.searchPlan),
      json(next.platforms), Math.max(60, Math.min(3600, Number(next.intervalSeconds ?? next.interval_seconds) || 300)), timestamp, id,
    )
    return this.getProject(id)
  }

  deleteProject(id) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.prepare('DELETE FROM lead_activities WHERE lead_id IN (SELECT id FROM leads WHERE project_id=?)').run(id)
      this.db.prepare('DELETE FROM leads WHERE project_id=?').run(id)
      const result = this.db.prepare('DELETE FROM lead_projects WHERE id=?').run(id)
      if (result.changes && id === 'default') {
        const defaults = defaultSettings()
        this.db.prepare('UPDATE lead_settings SET product_name=?, keywords=? WHERE id=1').run(defaults.productName, json(defaults.keywords))
      }
      this.db.exec('COMMIT')
      return Boolean(result.changes)
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  setMonitoring(id, enabled) {
    const project = this.getProject(id)
    if (!project) return null
    const timestamp = nowIso()
    const platformState = Object.fromEntries(Object.entries(project.platformState).map(([platform, state]) =>
      [platform, !enabled && state.status === 'running' ? { ...state, status: 'stopped', label: '已停止' } : state]))
    this.db.prepare('UPDATE lead_projects SET monitoring_enabled=?, next_run_at=?, last_error=?, platform_state=?, updated_at=? WHERE id=?').run(
      enabled ? 1 : 0, enabled ? timestamp : '', '', json(platformState), timestamp, id)
    return this.getProject(id)
  }

  listDueProjects(timestamp = nowIso()) {
    return this.db.prepare("SELECT * FROM lead_projects WHERE monitoring_enabled=1 AND (next_run_at='' OR next_run_at<=?) ORDER BY next_run_at, created_at").all(timestamp).map((row) => this.projectView(row))
  }

  updateProjectRun(id, patch = {}) {
    const current = this.getProject(id)
    if (!current) return null
    const platformState = { ...current.platformState, ...(patch.platformState || {}) }
    this.db.prepare(`
      UPDATE lead_projects SET cursor=?, failure_count=?, last_run_at=?, next_run_at=?, last_error=?, platform_state=?, updated_at=? WHERE id=?
    `).run(
      patch.cursor ?? current.cursor,
      patch.failureCount ?? current.failure_count,
      patch.lastRunAt ?? current.last_run_at,
      patch.nextRunAt ?? current.next_run_at,
      patch.lastError ?? current.last_error,
      json(platformState),
      nowIso(),
      id,
    )
    return this.getProject(id)
  }

  listLeads(projectId = 'default') {
    return this.db.prepare('SELECT * FROM leads WHERE project_id=? ORDER BY score DESC, discovered_at DESC, created_at DESC').all(projectId).map(leadView)
  }

  getLead(id) { return leadView(this.db.prepare('SELECT * FROM leads WHERE id=?').get(id)) }

  insertLead(lead, score, projectId = 'default') {
    const id = randomUUID()
    const timestamp = nowIso()
    const result = this.db.prepare(`
      INSERT OR IGNORE INTO leads(
        id, project_id, source_key, platform, author, handle, title, content, url, published_at, discovered_at,
        fit, intent, urgency, score, summary, reasons, keywords, suggested_action, demo, created_at, updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(
      id, projectId, lead.sourceKey, lead.platform, lead.author, lead.handle, lead.title, lead.content, lead.url,
      lead.publishedAt, lead.discoveredAt, score.fit, score.intent, score.urgency, score.score,
      score.summary, json(score.reasons), json(score.keywords), score.suggestedAction, lead.demo ? 1 : 0,
      timestamp, timestamp,
    )
    return result.changes ? this.getLead(id) : null
  }

  updateLead(id, patch) {
    const current = this.getLead(id)
    if (!current) return null
    const next = { ...current, ...patch, updatedAt: nowIso() }
    this.db.prepare(`
      UPDATE leads SET status=?, notes=?, fit=?, intent=?, urgency=?, score=?, summary=?, reasons=?, keywords=?, suggested_action=?, updated_at=? WHERE id=?
    `).run(
      next.status, next.notes, next.fit, next.intent, next.urgency, next.score, next.summary,
      json(next.reasons), json(next.keywords), next.suggestedAction, next.updatedAt, id,
    )
    return this.getLead(id)
  }

  addActivity(leadId, type, content = '') {
    const id = randomUUID()
    this.db.prepare('INSERT INTO lead_activities(id, lead_id, type, content, created_at) VALUES(?,?,?,?,?)').run(id, leadId, type, content, nowIso())
    return this.db.prepare('SELECT * FROM lead_activities WHERE id=?').get(id)
  }

  listActivities(leadId) {
    return this.db.prepare('SELECT * FROM lead_activities WHERE lead_id=? ORDER BY created_at DESC').all(leadId)
  }

  stats(projectId = 'default') {
    const row = this.db.prepare(`
      SELECT COUNT(*) AS total,
        SUM(CASE WHEN score >= 65 THEN 1 ELSE 0 END) AS highIntent,
        SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN status = 'following' THEN 1 ELSE 0 END) AS following,
        SUM(CASE WHEN status = 'won' THEN 1 ELSE 0 END) AS won,
        SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved,
        SUM(CASE WHEN status = 'ignored' THEN 1 ELSE 0 END) AS ignored
      FROM leads WHERE project_id=?
    `).get(projectId)
    return {
      total: Number(row.total || 0),
      highIntent: Number(row.highIntent || 0),
      pending: Number(row.pending || 0),
      following: Number(row.following || 0),
      won: Number(row.won || 0),
      approved: Number(row.approved || 0),
      ignored: Number(row.ignored || 0),
    }
  }
}
