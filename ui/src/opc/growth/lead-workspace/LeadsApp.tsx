import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { LayoutGroup, motion, useReducedMotion } from 'motion/react'
import { apiFetch } from '@/api/client'
import { safeExternalHttpUrl } from '@/lib/safe-url'
import { opcPath } from '../../model'
import {
  ArrowDownToLine, ArrowLeft, ArrowUpRight, Check, CheckCircle2, CircleSlash2,
  Clock3, Download, FileJson, FileSpreadsheet, Flame, FolderOpen, Inbox, LoaderCircle,
  NotebookPen, Pencil, Play, Plus, Radar, RotateCw, Search, Settings2, ShieldCheck,
  Sparkles, Square, Target, Trash2, Upload, X,
} from 'lucide-react'
import { PlatformIcon, PLATFORM_ORDER, type LeadPlatform } from './PlatformIcon'
import './leads.css'

type LeadStatus = 'new' | 'approved' | 'ignored' | 'following' | 'won'
type Filter = 'all' | 'high' | 'new' | 'following' | 'won'

interface Lead {
  id: string
  project_id: string
  platform: string
  author: string
  handle: string
  title: string
  content: string
  url: string
  publishedAt: string
  discoveredAt: string
  status: LeadStatus
  fit: number
  intent: number
  urgency: number
  score: number
  summary: string
  reasons: string[]
  keywords: string[]
  suggestedAction: string
  notes: string
  demo: boolean
}

interface Activity {
  id: string
  type: string
  content: string
  created_at: string
}

interface Stats {
  total: number
  highIntent: number
  pending: number
  following: number
  won: number
  approved: number
  ignored: number
}

interface CustomerProfile {
  summary: string
  idealCustomers: Array<{ label: string; reason: string; keywords: string[] }>
  painPoints: string[]
  offers: string[]
  buyingSignals: string[]
  negativeTerms: string[]
  keywords: string[]
  searchPlan: SearchPlanItem[]
  engine: string
}

interface SearchPlanItem {
  id: string
  platform: LeadPlatform
  query: string
  purpose: string
  enabled: boolean
}

interface PlatformState {
  status: 'running' | 'ok' | 'error' | 'paused'
  label: string
  detail: string
  lastRunAt: string
  lastError: string
  resultCount: number
  inserted?: number
  duplicates?: number
}

interface Project {
  id: string
  name: string
  description: string
  productName: string
  keywords: string[]
  profile: CustomerProfile
  searchPlan: SearchPlanItem[]
  platforms: LeadPlatform[]
  monitoringEnabled: boolean
  interval_seconds: number
  cursor: number
  failure_count: number
  lastRunAt: string
  nextRunAt: string
  lastError: string
  platformState: Record<string, PlatformState>
  createdAt: string
  updatedAt: string
  stats: Stats
  platformCounts: Record<string, number>
  latestByPlatform: Record<string, Lead | null>
}

interface Capability {
  mode: 'manual' | 'agent-reach' | 'public' | 'api' | 'token'
  label: string
  detail: string
}

interface ProjectsResponse {
  projects: Project[]
  capabilities: Record<string, Capability>
  engine: string
  engineLabel: string
}

interface LeadsResponse {
  leads: Lead[]
  stats: Stats
  settings: { productName: string; keywords: string[] }
  project: Project
  capabilities: Record<string, Capability>
  engine: string
  engineLabel: string
}

const STATUS_META: Record<LeadStatus, { label: string; tone: string }> = {
  new: { label: '待审核', tone: 'neutral' },
  approved: { label: '已通过', tone: 'info' },
  ignored: { label: '已忽略', tone: 'muted' },
  following: { label: '跟进中', tone: 'warning' },
  won: { label: '已成交', tone: 'success' },
}

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'high', label: '高意向' },
  { value: 'new', label: '待审核' },
  { value: 'following', label: '跟进中' },
  { value: 'won', label: '已成交' },
]

const PLATFORM_TONES: Record<string, string> = {
  抖音: 'ink', 小红书: 'red', B站: 'blue', 快手: 'orange', X: 'ink', 通用: 'green',
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = init?.method || 'GET'
  const response = await apiFetch(path, {
    ...init,
    headers: {
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...(method !== 'GET' ? { 'x-leads-request': '1' } : {}),
      ...init?.headers,
    },
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload) throw new Error(payload?.error || '获客服务请求失败，请稍后重试。')
  return payload as T
}

function relativeTime(value: string) {
  if (!value) return '时间未知'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '时间未知'
  const minutes = Math.round((date.getTime() - Date.now()) / 60_000)
  const formatter = new Intl.RelativeTimeFormat('zh-CN', { numeric: 'auto' })
  if (Math.abs(minutes) < 60) return formatter.format(minutes, 'minute')
  if (Math.abs(minutes) < 1440) return formatter.format(Math.round(minutes / 60), 'hour')
  return formatter.format(Math.round(minutes / 1440), 'day')
}

function fullTime(value: string) {
  if (!value) return '时间未知'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '时间未知' : date.toLocaleString('zh-CN', { hour12: false })
}

function downloadFile(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  URL.revokeObjectURL(url)
}

function platformSearchUrl(platform: string, query: string) {
  const value = encodeURIComponent(query)
  if (platform === '抖音') return `https://www.douyin.com/search/${value}`
  if (platform === '小红书') return `https://www.xiaohongshu.com/search_result?keyword=${value}`
  if (platform === 'B站') return `https://search.bilibili.com/all?keyword=${value}`
  if (platform === '快手') return `https://www.kuaishou.com/search/video?searchKey=${value}`
  return `https://x.com/search?q=${value}&src=typed_query`
}

function ScoreBadge({ score, large = false }: { score: number; large?: boolean }) {
  const tone = score >= 65 ? 'high' : score >= 45 ? 'medium' : 'low'
  return (
    <span className={`ld-score ld-score--${tone}${large ? ' ld-score--large' : ''}`} aria-label={`综合评分 ${score} 分`}>
      <strong>{score}</strong>
      {!large && <small>分</small>}
    </span>
  )
}

function StatusPill({ status }: { status: LeadStatus }) {
  const meta = STATUS_META[status]
  return <span className={`ld-status ld-status--${meta.tone}`}><i />{meta.label}</span>
}

function Modal({ title, description, onClose, children, wide = false, locked = false }: {
  title: string
  description?: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
  locked?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={`ld-modal${wide ? ' ld-modal--wide' : ''}`}
      onCancel={(event) => { event.preventDefault(); if (!locked) onClose() }}
      onClick={(event) => { if (!locked && event.target === event.currentTarget) onClose() }}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
    >
      <div className="ld-modal__inner">
        <header className="ld-modal__header">
          <div><h2 id={titleId}>{title}</h2>{description && <p id={descriptionId}>{description}</p>}</div>
          <button className="ld-icon-button" onClick={onClose} aria-label="关闭" disabled={locked}><X size={19} /></button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

function LeadsApp({ companyId }: { companyId: string }) {
  const queryClient = useQueryClient()
  const [converted, setConverted] = useState<Record<string, string>>({})
  const reducedMotion = useReducedMotion()
  const [route, setRoute] = useSearchParams()
  const basePath = '/api' + opcPath(companyId) + '/growth/lead-workspace'
  const api = useCallback(<T,>(path: string, init?: RequestInit) => request<T>(basePath + path, init), [basePath])
  const projectFromRoute = route.get('leadProject') || ''
  const platformFromRoute = route.get('leadPlatform') || ''
  const platform = platformFromRoute === '全部平台' || PLATFORM_ORDER.some((name) => name === platformFromRoute) ? platformFromRoute : ''
  const storageKey = 'opc.leads.project:' + companyId
  const [preferredProject] = useState(() => {
    try { return localStorage.getItem(storageKey) || '' } catch { return '' }
  })
  const navigate = useCallback((projectId: string, nextPlatform: string, replace = false) => {
    setRoute((previous) => {
      const next = new URLSearchParams(previous)
      if (projectId) next.set('leadProject', projectId)
      else next.delete('leadProject')
      if (nextPlatform) next.set('leadPlatform', nextPlatform)
      else next.delete('leadPlatform')
      return next
    }, { replace, preventScrollReset: true })
  }, [setRoute])
  const [projects, setProjects] = useState<Project[]>([])
  const [capabilities, setCapabilities] = useState<Record<string, Capability>>({})
  const [data, setData] = useState<LeadsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [projectError, setProjectError] = useState('')
  const [selectedLeadId, setSelectedLeadId] = useState('')
  const [mobileDetail, setMobileDetail] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [activities, setActivities] = useState<Activity[]>([])
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [editingProjectId, setEditingProjectId] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const [fileName, setFileName] = useState('')
  const [importError, setImportError] = useState('')
  const [dragActive, setDragActive] = useState(false)
  const [projectName, setProjectName] = useState('')
  const [projectDescription, setProjectDescription] = useState('')
  const [projectPlatforms, setProjectPlatforms] = useState<LeadPlatform[]>([...PLATFORM_ORDER])
  const [createError, setCreateError] = useState('')
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editKeywords, setEditKeywords] = useState('')
  const [editPlatforms, setEditPlatforms] = useState<LeadPlatform[]>([])
  const [editInterval, setEditInterval] = useState(300)
  const [planDraft, setPlanDraft] = useState<Record<string, string>>({})
  const [regenerate, setRegenerate] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const listRequest = useRef(0)
  const projectRequest = useRef(0)
  const activeProject = useRef('')

  const selectedProject = projects.find((project) => project.id === (projectFromRoute || preferredProject)) || projects[0] || null
  const selectedProjectId = selectedProject?.id || ''
  const currentData = data?.project.id === selectedProject?.id ? data : null
  const editingProject = projects.find((item) => item.id === editingProjectId)

  useLayoutEffect(() => {
    activeProject.current = selectedProjectId
    projectRequest.current += 1
    setProjectError('')
  }, [selectedProjectId])

  const loadProjects = useCallback(async () => {
    const requestId = ++listRequest.current
    try {
      const response = await api<ProjectsResponse>('/projects')
      if (requestId !== listRequest.current) return
      setProjects(response.projects)
      setCapabilities(response.capabilities)
      setLoadError('')
    } catch (error) {
      if (requestId !== listRequest.current) return
      setLoadError(error instanceof Error ? error.message : '无法连接本地服务。')
    } finally {
      if (requestId === listRequest.current) setLoading(false)
    }
  }, [api])

  const loadProjectData = useCallback(async (projectId: string) => {
    if (!projectId || projectId !== activeProject.current) return
    const requestId = ++projectRequest.current
    try {
      const response = await api<LeadsResponse>(`?projectId=${encodeURIComponent(projectId)}`)
      if (requestId !== projectRequest.current) return
      setData(response)
      setSelectedLeadId((current) => current || response.leads[0]?.id || '')
      setProjectError('')
    } catch (error) {
      if (requestId !== projectRequest.current) return
      setProjectError(error instanceof Error ? error.message : '无法读取项目线索。')
    }
  }, [api])

  useEffect(() => { void loadProjects() }, [loadProjects])
  useEffect(() => {
    const timer = window.setInterval(() => { void loadProjects() }, 10_000)
    return () => window.clearInterval(timer)
  }, [loadProjects])
  useEffect(() => {
    if (!selectedProjectId) return
    try { localStorage.setItem(storageKey, selectedProjectId) } catch { /* The route still tracks the selection. */ }
    setSelectedLeadId('')
    setMobileDetail(false)
    setQuery('')
    setFilter('all')
    void loadProjectData(selectedProjectId)
  }, [selectedProjectId, loadProjectData, storageKey])
  useEffect(() => {
    if (selectedProjectId && selectedProjectId !== projectFromRoute) navigate(selectedProjectId, platform, true)
    if (!loading && !loadError && !selectedProjectId) {
      try { localStorage.removeItem(storageKey) } catch { /* The route still tracks the selection. */ }
      if (projectFromRoute || platformFromRoute) navigate('', '', true)
    }
  }, [selectedProjectId, projectFromRoute, platformFromRoute, platform, loading, loadError, storageKey, navigate])
  useEffect(() => { setMobileDetail(false) }, [platform])
  useEffect(() => {
    if (!selectedProject?.monitoringEnabled || !selectedProjectId) return
    const timer = window.setInterval(() => { void loadProjectData(selectedProjectId) }, 15_000)
    return () => window.clearInterval(timer)
  }, [selectedProject?.monitoringEnabled, selectedProjectId, loadProjectData])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3_200)
    return () => window.clearTimeout(timer)
  }, [toast])

  const selected = currentData?.leads.find((lead) => lead.id === selectedLeadId) || currentData?.leads[0] || null

  async function convertCustomer(lead: Lead) {
    setBusy('convert')
    try {
      const result = await api<{ customer: { id: string }; created: boolean }>(`/${encodeURIComponent(lead.id)}/customer`, { method: 'POST' })
      setConverted(current => ({ ...current, [lead.id]: result.customer.id }))
      setToast(result.created ? '已建立客户档案' : '该线索已有客户档案')
      await queryClient.invalidateQueries({ queryKey: ['opc', companyId, 'business'] })
    } catch (error) {
      setToast(error instanceof Error ? error.message : '暂时无法建立客户档案')
    } finally { setBusy('') }
  }

  const loadActivities = useCallback(async (id: string) => {
    if (!id) { setActivities([]); return }
    try {
      const response = await api<{ activities: Activity[] }>(`/${encodeURIComponent(id)}/activities`)
      setActivities(response.activities)
    } catch { setActivities([]) }
  }, [api])

  useEffect(() => {
    setNotes(selected?.notes || '')
    void loadActivities(selected?.id || '')
  }, [selected?.id, selected?.notes, loadActivities])

  const filtered = useMemo(() => {
    if (!currentData) return []
    const term = query.trim().toLowerCase()
    return currentData.leads.filter((lead) => {
      if (filter === 'high' && lead.score < 65) return false
      if (filter === 'new' && lead.status !== 'new') return false
      if (filter === 'following' && lead.status !== 'following') return false
      if (filter === 'won' && lead.status !== 'won') return false
      if (platform !== '全部平台' && lead.platform !== platform) return false
      if (!term) return true
      return [lead.author, lead.title, lead.content, lead.platform, ...lead.keywords].join(' ').toLowerCase().includes(term)
    })
  }, [currentData, filter, platform, query])

  const scopedLeads = useMemo(() => currentData?.leads.filter((lead) => platform === '全部平台' || lead.platform === platform) || [], [currentData, platform])
  const scopedStats = useMemo(() => ({
    total: scopedLeads.length,
    highIntent: scopedLeads.filter((lead) => lead.score >= 65).length,
    pending: scopedLeads.filter((lead) => lead.status === 'new').length,
    following: scopedLeads.filter((lead) => lead.status === 'following').length,
    won: scopedLeads.filter((lead) => lead.status === 'won').length,
  }), [scopedLeads])

  useEffect(() => {
    if (!platform || !currentData) return
    const current = currentData.leads.find((lead) => lead.id === selectedLeadId)
    if (current && (platform === '全部平台' || current.platform === platform)) return
    setSelectedLeadId(scopedLeads[0]?.id || '')
    setMobileDetail(false)
  }, [platform, currentData, scopedLeads, selectedLeadId])

  const refreshProject = useCallback(async () => {
    await Promise.all([loadProjects(), selectedProjectId ? loadProjectData(selectedProjectId) : Promise.resolve()])
  }, [loadProjects, loadProjectData, selectedProjectId])

  async function updateStatus(status: LeadStatus) {
    if (!selected || busy) return
    setBusy(`status-${selected.id}`)
    try {
      await api(`/${encodeURIComponent(selected.id)}`, { method: 'PATCH', body: JSON.stringify({ status }) })
      await refreshProject()
      setToast(`已标记为“${STATUS_META[status].label}”`)
    } catch (error) {
      setToast(error instanceof Error ? error.message : '状态更新失败。')
    } finally { setBusy('') }
  }

  async function saveNote() {
    if (!selected || !notes.trim() || busy) return
    setBusy('note')
    try {
      await api(`/${encodeURIComponent(selected.id)}/activities`, { method: 'POST', body: JSON.stringify({ type: 'note', content: notes.trim() }) })
      await Promise.all([refreshProject(), loadActivities(selected.id)])
      setToast('跟进备注已保存')
    } catch (error) {
      setToast(error instanceof Error ? error.message : '备注保存失败。')
    } finally { setBusy('') }
  }

  async function rescore() {
    if (!selected || busy) return
    setBusy('rescore')
    try {
      await api(`/${encodeURIComponent(selected.id)}/rescore`, { method: 'POST' })
      await refreshProject()
      setToast('已按当前项目画像重新评分')
    } catch (error) {
      setToast(error instanceof Error ? error.message : '重新评分失败。')
    } finally { setBusy('') }
  }

  async function readFile(file?: File) {
    if (!file) return
    if (file.size > 12 * 1024 * 1024) { setImportError('文件不能超过 12 MB。'); return }
    setFileName(file.name)
    setImportError('')
    try { setImportText(await file.text()) }
    catch { setImportError('文件读取失败，请重新选择。') }
  }

  async function submitImport() {
    if (!importText.trim() || busy || !selectedProjectId) return
    setBusy('import')
    setImportError('')
    try {
      const result = await api<{ inserted: number; duplicates: number }>('/import', { method: 'POST', body: JSON.stringify({ projectId: selectedProjectId, content: importText, filename: fileName }) })
      await refreshProject()
      setImportOpen(false)
      setImportText('')
      setFileName('')
      setFilter('all')
      setQuery('')
      setToast(`已导入 ${result.inserted} 条线索${result.duplicates ? `，跳过 ${result.duplicates} 条重复线索` : ''}`)
    } catch (error) {
      setImportError(error instanceof Error ? error.message : '导入失败。')
    } finally { setBusy('') }
  }

  async function loadDemo() {
    if (busy || !selectedProjectId) return
    setBusy('demo')
    try {
      const result = await api<{ inserted: number; duplicates: number }>('/demo', { method: 'POST', body: JSON.stringify({ projectId: selectedProjectId }) })
      await refreshProject()
      setImportOpen(false)
      setToast(result.inserted ? `已载入 ${result.inserted} 条示例线索` : '示例线索已在列表中')
    } catch (error) {
      setToast(error instanceof Error ? error.message : '示例载入失败。')
    } finally { setBusy('') }
  }

  function openCreate() {
    setProjectName('')
    setProjectDescription('')
    setProjectPlatforms([...PLATFORM_ORDER])
    setCreateError('')
    setCreateOpen(true)
  }

  async function createProject() {
    if (busy) return
    if (projectName.trim().length < 2) { setCreateError('请输入至少 2 个字的项目名称。'); return }
    if (projectDescription.trim().length < 12) { setCreateError('请至少用 12 个字介绍产品、服务对象和解决的问题。'); return }
    if (!projectPlatforms.length) { setCreateError('请至少选择一个平台。'); return }
    setBusy('create')
    setCreateError('')
    try {
      const response = await api<{ project: Project }>('/projects', { method: 'POST', body: JSON.stringify({ name: projectName, description: projectDescription, platforms: projectPlatforms }) })
      await loadProjects()
      navigate(response.project.id, '')
      setCreateOpen(false)
      setToast('项目已创建，目标客户画像与搜索计划已生成')
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : '项目创建失败。')
    } finally { setBusy('') }
  }

  function openSettings(item: Project) {
    setEditName(item.name)
    setEditDescription(item.description)
    setEditKeywords(item.keywords.join('、'))
    setEditPlatforms([...item.platforms])
    setEditInterval(item.interval_seconds)
    setPlanDraft(Object.fromEntries(item.platforms.map((platform) => [platform, item.searchPlan.filter((plan) => plan.platform === platform && plan.enabled).map((plan) => plan.query).join('\n')])))
    setRegenerate(false)
    setEditingProjectId(item.id)
  }

  async function saveSettings(forceRegenerate = false) {
    if (!editingProject || busy) return
    if (!editName.trim()) { setToast('项目名称不能为空。'); return }
    if (!editPlatforms.length) { setToast('请至少选择一个平台。'); return }
    const shouldRegenerate = forceRegenerate || regenerate
    setRegenerate(shouldRegenerate)
    setBusy('settings')
    try {
      const searchPlan = editPlatforms.flatMap((item) => (planDraft[item] || '').split(/\n/).map((query) => query.trim()).filter(Boolean).slice(0, 8).map((query, index) => ({
        id: `${item}-${index + 1}`,
        platform: item,
        query,
        purpose: '人工调整的搜索计划',
        enabled: true,
      })))
      const response = await api<{ project: Project }>(`/projects/${encodeURIComponent(editingProject.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: editName, description: editDescription, keywords: editKeywords, platforms: editPlatforms, intervalSeconds: editInterval, searchPlan, regenerate: shouldRegenerate }),
      })
      listRequest.current += 1
      setProjects((current) => current.map((item) => item.id === response.project.id ? response.project : item))
      setEditingProjectId('')
      setToast(shouldRegenerate ? '已根据项目介绍重新生成画像与搜索计划' : '项目设置已保存')
    } catch (error) {
      setToast(error instanceof Error ? error.message : '设置保存失败。')
    } finally { setBusy('') }
  }

  async function deleteProject() {
    if (!deleteTarget || busy) return
    setBusy('delete')
    setDeleteError('')
    try {
      const { projects: remaining } = await api<{ projects: Project[] }>(
        `/projects/${encodeURIComponent(deleteTarget.id)}`, { method: 'DELETE' },
      )
      listRequest.current += 1
      setProjects(remaining)
      setDeleteTarget(null)
      if (activeProject.current === deleteTarget.id) {
        const index = projects.findIndex((item) => item.id === deleteTarget.id)
        const next = remaining[Math.min(index, remaining.length - 1)]
        navigate(next?.id ?? '', '', true)
      }
      setToast('项目已删除')
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : '项目删除失败。')
    } finally { setBusy('') }
  }

  async function toggleMonitor() {
    if (!selectedProject || busy) return
    setBusy('monitor')
    try {
      const enabled = !selectedProject.monitoringEnabled
      await api(`/projects/${encodeURIComponent(selectedProject.id)}/monitor`, { method: 'POST', body: JSON.stringify({ enabled }) })
      await refreshProject()
      setToast(enabled ? '持续搜寻已启动，页面关闭后仍会运行' : '持续搜寻已停止')
    } catch (error) {
      setToast(error instanceof Error ? error.message : '搜寻状态更新失败。')
    } finally { setBusy('') }
  }

  async function scanNow() {
    if (!selectedProject || busy) return
    setBusy('scan')
    try {
      await api(`/projects/${encodeURIComponent(selectedProject.id)}/scan`, { method: 'POST' })
      setToast('已提交搜寻请求，执行状态和结果会在项目内更新')
      window.setTimeout(() => { void refreshProject() }, 2_500)
    } catch (error) {
      setToast(error instanceof Error ? error.message : '立即搜寻失败。')
    } finally { setBusy('') }
  }

  function downloadTemplate() {
    downloadFile('线索导入模板.csv', '\uFEFFplatform,author,title,content,url\n小红书,示例用户,求推荐 AI 代付,想找稳定的 AI 订阅代付，急需试用，求链接,https://example.com/post/1\n', 'text/csv; charset=utf-8')
  }

  function selectProject(id: string) {
    if (id === selectedProjectId) return
    navigate(id, '')
  }

  function openPlatform(platformName: string) {
    setMobileDetail(false)
    navigate(selectedProjectId, platformName)
  }

  function openOverview() {
    setMobileDetail(false)
    navigate(selectedProjectId, '')
  }

  function platformStatus(platformName: string) {
    if (!selectedProject) return { label: '', tone: 'muted' }
    const state = selectedProject.platformState[platformName]
    if (state?.status === 'running') return { label: '搜寻中', tone: 'running' }
    if (state?.status === 'ok') return { label: '连接正常', tone: 'success' }
    if (state?.status === 'paused') return { label: '已暂停', tone: 'warning' }
    if (state?.status === 'error') return { label: '需处理', tone: 'warning' }
    const capability = capabilities[platformName]
    if (!selectedProject.platforms.includes(platformName as LeadPlatform)) return { label: '未纳入', tone: 'muted' }
    if (capability?.mode === 'manual') return { label: '手动导入', tone: 'muted' }
    if (capability?.mode === 'token') return { label: '需 API', tone: 'warning' }
    return { label: '待连接', tone: 'neutral' }
  }

  const createDialog = createOpen && (
    <Modal title="新建获客项目" description="用一段话说清楚你卖什么、帮助谁、解决什么问题。系统会生成目标客户画像和分平台搜索计划。" onClose={() => setCreateOpen(false)} wide>
      <div className="ld-form">
        <label className="ld-field"><span>项目名称</span><input value={projectName} onChange={(event) => setProjectName(event.target.value)} maxLength={60} placeholder="例如：AI 代付服务" /></label>
        <label className="ld-field"><span>项目介绍</span><textarea value={projectDescription} onChange={(event) => setProjectDescription(event.target.value)} maxLength={4000} placeholder="例如：帮助独立开发者和出海团队完成 ChatGPT、Claude 等 AI 服务订阅支付，解决充值麻烦、订阅管理和发票问题。" /><small>服务对象、使用场景和痛点越清楚，客户画像与搜索词越准确。</small></label>
        <fieldset className="ld-platform-fieldset"><legend>关注平台</legend><div className="ld-platform-choices">{PLATFORM_ORDER.map((item) => <label key={item} className={`ld-platform-choice${projectPlatforms.includes(item) ? ' is-checked' : ''}`}><input type="checkbox" checked={projectPlatforms.includes(item)} onChange={() => setProjectPlatforms((current) => current.includes(item) ? current.filter((value) => value !== item) : [...current, item])} /><span className={`ld-platform ld-platform--${PLATFORM_TONES[item]}`}><PlatformIcon platform={item} size={19} /></span><span><strong>{item}</strong><small>{capabilities[item]?.label || '平台'}</small></span>{projectPlatforms.includes(item) && <Check size={15} />}</label>)}</div></fieldset>
        <div className="ld-notice"><ShieldCheck size={17} /><p>只搜索公开内容。抖音、快手等没有合适公开接口的平台会显示为手动导入；X 需要官方 API，小红书需要你本人配置 Agent Reach。</p></div>
        {createError && <p className="ld-form-error" role="alert">{createError}</p>}
      </div>
      <div className="ld-modal__actions"><button className="ld-button ld-button--secondary" onClick={() => setCreateOpen(false)}>取消</button><button className="ld-button ld-button--primary" onClick={() => void createProject()} disabled={busy === 'create'}>{busy === 'create' ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}{busy === 'create' ? '正在生成画像与计划…' : '创建并生成计划'}</button></div>
    </Modal>
  )

  if (loading) return <section className="ld-app ld-loading" role="status"><Radar size={30} /><span>正在打开获客工作台…</span></section>
  if (loadError && !selectedProject) {
    return <section className="ld-app ld-loading"><Inbox size={32} /><h2>暂时无法打开获客工作台</h2><p>{loadError}</p><button className="ld-button ld-button--primary" onClick={() => { setLoading(true); void loadProjects() }}><RotateCw size={16} />重新连接</button></section>
  }
  if (!selectedProject) {
    return (
      <section className="ld-app" aria-label="获客工作台">
        <div className="ld-projects ld-loading">
          <FolderOpen size={30} />
          <h2>还没有获客项目</h2>
          <button className="ld-button ld-button--primary" onClick={openCreate}><Plus size={16} />新建项目</button>
        </div>
        {createDialog}
        {toast && <div className="ld-toast" role="status"><CheckCircle2 size={17} />{toast}</div>}
      </section>
    )
  }

  const project = selectedProject
  const stats = currentData?.stats || project.stats
  const hasAutomatedPlatform = project.platforms.some((item) => ['public', 'api', 'agent-reach'].includes(capabilities[item]?.mode))
  const firstQuery = project.searchPlan.find((item) => item.platform === platform)?.query || project.searchPlan[0]?.query || project.name
  const targetCustomers = project.profile.idealCustomers.map((item) => item.label).join('、')
  const selectedSource = safeExternalHttpUrl(selected?.url)

  return (
    <section className="ld-app" aria-label="获客工作台">
      <header className="ld-header">
        <span className="ld-engine" title={currentData?.engineLabel}><Sparkles size={15} />{currentData?.engine === 'openai-compatible' ? '大模型评分' : '本地智能评分'}</span>
        <div className="ld-header__actions">
          <a className="ld-button ld-button--secondary" href={`${basePath}/export?format=csv&projectId=${encodeURIComponent(project.id)}`} download><Download size={16} /><span>导出</span></a>
          <button className="ld-button ld-button--primary" onClick={() => { setImportError(''); setImportOpen(true) }}><Upload size={16} /><span>导入线索</span></button>
        </div>
      </header>

      {projectError && (
        <div className="ld-project-error" role="alert">
          <span>{projectError}</span>
          <button className="ld-text-button" onClick={() => void loadProjectData(project.id)}><RotateCw size={14} />重新读取</button>
        </div>
      )}

      <div className={`ld-shell ${platform ? 'ld-shell--platform' : 'ld-shell--overview'}`}>
        {!platform && (
          <aside className="ld-projects" aria-label="获客项目列表">
            <div className="ld-projects__head"><FolderOpen size={18} aria-hidden="true" /><h2>获客项目</h2></div>
            <button className="ld-new-project" onClick={openCreate}><Plus size={16} />新建项目</button>
            <LayoutGroup id={`lead-projects-${companyId}`}>
              <ul className="ld-projects__list">
                {projects.map((item) => {
                  const isSelected = item.id === project.id
                  return (
                    <li key={item.id} className={`ld-project${isSelected ? ' is-selected' : ''}`}>
                      {isSelected && <motion.span className="ld-project__selection" layoutId={reducedMotion ? undefined : 'selected-project'} transition={{ duration: 0.28, ease: [0.2, 0.68, 0.2, 1] }} aria-hidden="true" />}
                      <button className="ld-project__select" onClick={() => selectProject(item.id)} aria-pressed={isSelected} aria-label={`切换到 ${item.name}`}>
                        <strong title={item.name}>{item.name}</strong>
                        {item.description && <small title={item.description}>{item.description}</small>}
                        <span className="ld-project__meta"><span>{item.stats.total} 条线索</span><span>{item.stats.highIntent} 条高意向</span></span>
                      </button>
                      <div className="ld-project__footer">
                        <span className={item.monitoringEnabled ? 'ld-project__live' : 'ld-project__idle'}><i className={`ld-project__dot${item.monitoringEnabled ? ' is-live' : ''}`} aria-hidden="true" />{item.monitoringEnabled ? '搜寻中' : '已停止'}</span>
                        <div className="ld-project__actions">
                          <button className="ld-project__action" aria-label={`编辑 ${item.name}`} title="编辑项目" onClick={() => openSettings(item)} disabled={Boolean(busy)}><Pencil size={15} aria-hidden="true" /></button>
                          <button className="ld-project__action ld-project__action--delete" aria-label={`删除 ${item.name}`} title="删除项目" onClick={() => { setDeleteError(''); setDeleteTarget(item) }} disabled={Boolean(busy)}><Trash2 size={15} aria-hidden="true" /></button>
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </LayoutGroup>
            <div className="ld-projects__footer"><ShieldCheck size={16} /><span>只做公开信息整理<br />所有沟通由你人工决定</span></div>
          </aside>
        )}

        <div className="ld-main">
          {!platform ? (
            <motion.section
              key={project.id}
              className="ld-overview"
              aria-labelledby="ld-overview-title"
              initial={reducedMotion ? false : { opacity: 0.66, x: 5 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.22, ease: [0.2, 0.68, 0.2, 1] }}
            >
              <div className="ld-overview__hero">
                <div>
                  <div className="ld-overview__title"><h2 id="ld-overview-title">{project.name}</h2><span className={`ld-run-state${project.monitoringEnabled ? ' is-live' : ''}`}>{project.monitoringEnabled ? '持续搜寻中' : '已停止'}</span></div>
                  <p>{project.profile.summary || project.description}</p>
                </div>
                <div className="ld-overview__actions">
                  <button className="ld-icon-button" onClick={() => openSettings(project)} aria-label="项目设置" title="编辑画像与搜索计划"><Settings2 size={18} /></button>
                  <button className={`ld-button ${project.monitoringEnabled ? 'ld-button--stop' : 'ld-button--primary'}`} onClick={() => void toggleMonitor()} disabled={busy === 'monitor' || (!project.monitoringEnabled && !hasAutomatedPlatform)}>{busy === 'monitor' ? <LoaderCircle className="spin" size={16} /> : project.monitoringEnabled ? <Square size={14} /> : <Play size={15} />}{project.monitoringEnabled ? '停止搜寻' : '开始搜寻'}</button>
                </div>
              </div>
              <div className="ld-overview__stats">
                <span><strong>{stats.total}</strong>全部线索</span>
                <span><strong>{stats.highIntent}</strong>高意向</span>
                <span><strong>{stats.pending}</strong>待审核</span>
                <span><strong>{stats.following}</strong>跟进中</span>
                <div className="ld-overview__target"><Target size={15} /><span>目标客户：{targetCustomers || '根据项目介绍生成'}</span></div>
              </div>
              <div className="ld-overview__section-head"><div><h2>选择平台</h2><p>进入平台查看收集到的公开信息与跟进情况</p></div><button className="ld-text-button" onClick={() => openPlatform('全部平台')}>查看全部线索<ArrowUpRight size={14} /></button></div>
              <div className="ld-platform-grid">
                {PLATFORM_ORDER.map((item) => {
                  const latest = project.latestByPlatform[item]
                  const state = platformStatus(item)
                  return (
                    <button key={item} className={`ld-platform-card ld-platform-card--${PLATFORM_TONES[item]}`} onClick={() => openPlatform(item)}>
                      <span className="ld-platform-card__top"><span className="ld-platform-card__icon"><PlatformIcon platform={item} size={38} /></span><span className={`ld-session__status ld-session__status--${state.tone}`}>{state.label}</span></span>
                      <span className="ld-platform-card__name"><strong>{item}</strong><span>{project.platformCounts[item] || 0} 条线索</span></span>
                      <span className="ld-platform-card__latest">{latest ? latest.title || latest.content : capabilities[item]?.detail || '等待发现第一条公开信号'}</span>
                      <span className="ld-platform-card__footer"><span>{latest?.discoveredAt ? `${relativeTime(latest.discoveredAt)}更新` : '尚未发现线索'}</span><span>查看线索<ArrowUpRight size={14} /></span></span>
                    </button>
                  )
                })}
              </div>
              <div className="ld-overview__note"><ShieldCheck size={16} /><span>只整理公开内容，不自动评论、私信或关注。点击线索后可打开原帖，由你人工沟通。</span></div>
            </motion.section>
          ) : (
            <>
          <section className="ld-project-head ld-project-head--platform" aria-labelledby="ld-project-title">
            <div className="ld-project-head__top">
              <div className="ld-platform-breadcrumb">
                <button className="ld-icon-button" onClick={openOverview} aria-label="返回项目平台页" title="返回项目平台页"><ArrowLeft size={18} /></button>
                <span className="ld-platform-breadcrumb__project">{project.name}</span><span className="ld-platform-breadcrumb__slash">/</span>
                <span className={`ld-platform ld-platform--${PLATFORM_TONES[platform] || 'green'}`}><PlatformIcon platform={platform} size={19} /></span>
                <h2 id="ld-project-title">{platform}</h2>
                <span className="ld-platform-breadcrumb__count">{filtered.length} 条线索</span>
              </div>
              <div className="ld-project-head__actions">
                <button className="ld-icon-button" onClick={() => void scanNow()} disabled={busy === 'scan' || !hasAutomatedPlatform} aria-label="立即搜寻" title={hasAutomatedPlatform ? '立即搜寻一次' : '没有可用的自动公开搜索通道'}>{busy === 'scan' ? <LoaderCircle className="spin" size={18} /> : <RotateCw size={18} />}</button>
                <button className="ld-icon-button" onClick={() => openSettings(project)} aria-label="项目设置" title="编辑画像与搜索计划"><Settings2 size={18} /></button>
                <button className={`ld-button ${project.monitoringEnabled ? 'ld-button--stop' : 'ld-button--primary'}`} onClick={() => void toggleMonitor()} disabled={busy === 'monitor' || (!project.monitoringEnabled && !hasAutomatedPlatform)}>{busy === 'monitor' ? <LoaderCircle className="spin" size={16} /> : project.monitoringEnabled ? <Square size={14} /> : <Play size={15} />}{project.monitoringEnabled ? '停止搜寻' : '开始搜寻'}</button>
              </div>
            </div>
          </section>

          <section className={`ld-workspace${mobileDetail ? ' show-detail' : ''}`} aria-label="线索工作区">
            <div className="ld-queue">
              <div className="ld-queue__tools">
                <label className="ld-search"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索作者、内容或关键词" aria-label="搜索线索" />{query && <button onClick={() => setQuery('')} aria-label="清空搜索"><X size={15} /></button>}</label>
                <div className="ld-filters" aria-label="线索筛选">{FILTERS.map((item) => <button key={item.value} className={filter === item.value ? 'is-active' : ''} onClick={() => setFilter(item.value)} aria-pressed={filter === item.value}>{item.label}{item.value === 'new' && scopedStats.pending > 0 && <span>{scopedStats.pending}</span>}</button>)}</div>
                <div className="ld-queue__meta"><span>{filtered.length} 条线索 · {platform === '全部平台' ? '全部平台' : platform}</span><span>评分从高到低</span></div>
              </div>
              <div className="ld-list">
                {filtered.map((lead) => {
                  const source = safeExternalHttpUrl(lead.url)
                  const isSelected = selected?.id === lead.id
                  return (
                    <div key={lead.id} className={`ld-lead${isSelected ? ' is-selected' : ''}`}>
                      <button type="button" className="ld-lead__select" onClick={() => { setSelectedLeadId(lead.id); setMobileDetail(true) }} aria-pressed={isSelected}>
                        <span className={`ld-platform ld-platform--${PLATFORM_TONES[lead.platform] || 'green'}`}><PlatformIcon platform={lead.platform} size={17} /></span>
                        <span className="ld-lead__body">
                          <span className="ld-lead__top"><strong>{lead.author}</strong><time dateTime={lead.discoveredAt}>{relativeTime(lead.discoveredAt)}</time></span>
                          <span className="ld-lead__title">{lead.title || lead.content.slice(0, 48) || '未命名线索'}</span>
                          <span className="ld-lead__snippet">{lead.content}</span>
                          <span className="ld-lead__bottom"><StatusPill status={lead.status} /><span className="ld-lead__keywords">{lead.keywords.slice(0, 2).map((keyword) => <i key={keyword}>{keyword}</i>)}</span></span>
                        </span>
                        <ScoreBadge score={lead.score} />
                      </button>
                      {source && (
                        <a className="ld-source-link ld-lead__source" href={source} target="_blank" rel="noopener noreferrer">
                          打开原帖沟通<ArrowUpRight size={14} aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  )
                })}
                {!filtered.length && (
                  <div className="ld-list__empty">
                    {platform !== '全部平台' && capabilities[platform]?.mode === 'manual' ? <Search size={26} /> : <Radar size={26} />}
                    <h3>{currentData?.leads.length ? '没有符合条件的线索' : platform !== '全部平台' && capabilities[platform]?.mode === 'manual' ? `${platform}需要手动导入` : '等待第一条公开信号'}</h3>
                    <p>{currentData?.leads.length ? '试试更换筛选条件或清空搜索。' : platform !== '全部平台' && capabilities[platform]?.mode === 'manual' ? '当前没有合规的免登录自动搜索通道。可打开平台手动搜索，再把公开内容导入这个项目。' : hasAutomatedPlatform ? '持续搜寻开启后，新发现的高意向信号会出现在这里。' : '请选择一个可自动搜寻的平台，或先导入 CSV / JSON 线索。'}</p>
                    {currentData?.leads.length ? <button className="ld-button ld-button--secondary" onClick={() => { setFilter('all'); openPlatform('全部平台'); setQuery('') }}>清空筛选</button> : <div className="ld-empty-actions">{platform !== '全部平台' && <a className="ld-button ld-button--secondary" href={platformSearchUrl(platform, firstQuery)} target="_blank" rel="noreferrer">打开{platform}搜索<ArrowUpRight size={15} /></a>}<button className="ld-button ld-button--primary" onClick={() => setImportOpen(true)}><Upload size={15} />导入线索</button>{!currentData?.leads.length && hasAutomatedPlatform && <button className="ld-text-button" onClick={() => void loadDemo()}>载入示例</button>}</div>}
                  </div>
                )}
              </div>
            </div>

            <aside className="ld-detail" aria-label="线索详情">
              {selected ? (
                <>
                  <header className="ld-detail__header">
                    <button className="ld-icon-button ld-mobile-back" onClick={() => setMobileDetail(false)} aria-label="返回线索列表"><ArrowLeft size={18} /></button>
                    <div className="ld-detail__person">
                      <span className={`ld-avatar ld-avatar--${PLATFORM_TONES[selected.platform] || 'green'}`}>{selected.author.slice(0, 1)}</span>
                      <div><div className="ld-detail__name"><h2>{selected.author}</h2><StatusPill status={selected.status} /></div><p><PlatformIcon platform={selected.platform} size={14} />{selected.platform}<span>·</span>{relativeTime(selected.discoveredAt)}发现{selected.demo && <><span>·</span>示例数据</>}</p></div>
                    </div>
                    <ScoreBadge score={selected.score} large />
                  </header>
                  <div className="ld-detail__scroll">
                    <section className="ld-source">
                      <div className="ld-source__heading"><h3>{selected.title || '公开内容'}</h3>{selectedSource && <a className="ld-source-link" href={selectedSource} target="_blank" rel="noopener noreferrer">打开原帖沟通<ArrowUpRight size={15} aria-hidden="true" /></a>}</div>
                      <blockquote>{selected.content || '这条线索没有正文内容。'}</blockquote>
                      {selected.publishedAt && <p className="ld-source__time">发布于 {fullTime(selected.publishedAt)}</p>}
                    </section>
                    <section className="ld-assessment" aria-labelledby="ld-score-title">
                      <div className="ld-section-title"><div><h3 id="ld-score-title">意向判断</h3><p>{selected.summary}</p></div><button className="ld-text-button" onClick={() => void rescore()} disabled={busy === 'rescore'}>{busy === 'rescore' ? <LoaderCircle className="spin" size={14} /> : <RotateCw size={14} />}重新评分</button></div>
                      <div className="ld-score-grid">{[{ label: '产品匹配', value: selected.fit, icon: Target }, { label: '购买意向', value: selected.intent, icon: Flame }, { label: '紧迫程度', value: selected.urgency, icon: Clock3 }].map(({ label, value, icon: Icon }) => <div className="ld-score-item" key={label}><div><span><Icon size={14} />{label}</span><strong>{value}</strong></div><span className="ld-score-track"><i style={{ width: `${value}%` }} /></span></div>)}</div>
                      <div className="ld-reasons">{selected.reasons.map((reason) => <p key={reason}><CheckCircle2 size={15} />{reason}</p>)}</div>
                      <div className="ld-recommendation"><Sparkles size={17} /><div><strong>建议动作</strong><span>{selected.suggestedAction}。先核对上下文，不自动发送消息。</span></div></div>
                    </section>
                    <section className="ld-followup" aria-labelledby="ld-followup-title">
                      <div className="ld-section-title"><div><h3 id="ld-followup-title">人工跟进</h3><p>记录你的判断与下一步，所有状态变化都会保留。</p></div></div>
                      <div className="ld-actions">
                        {!selected.demo && (converted[selected.id]
                          ? <Link className="ld-button ld-button--secondary" to={'/workbench/business?customer=' + converted[selected.id]}>查看客户档案<ArrowUpRight size={15} /></Link>
                          : <button className="ld-button ld-button--secondary" onClick={() => void convertCustomer(selected)} disabled={Boolean(busy)}><Plus size={16} />转为客户</button>)}
                        {selected.status === 'new' && <><button className="ld-button ld-button--primary" onClick={() => void updateStatus('approved')} disabled={Boolean(busy)}><Check size={16} />通过审核</button><button className="ld-button ld-button--secondary" onClick={() => void updateStatus('ignored')} disabled={Boolean(busy)}><CircleSlash2 size={16} />忽略</button></>}
                        {selected.status === 'approved' && <button className="ld-button ld-button--primary" onClick={() => void updateStatus('following')} disabled={Boolean(busy)}><NotebookPen size={16} />开始跟进</button>}
                        {selected.status === 'following' && <button className="ld-button ld-button--primary" onClick={() => void updateStatus('won')} disabled={Boolean(busy)}><CheckCircle2 size={16} />标记成交</button>}
                        {(selected.status === 'won' || selected.status === 'ignored') && <button className="ld-button ld-button--secondary" onClick={() => void updateStatus('approved')} disabled={Boolean(busy)}><RotateCw size={16} />重新评估</button>}
                        <label className="ld-status-select"><span className="sr-only">修改线索状态</span><select value={selected.status} onChange={(event) => void updateStatus(event.target.value as LeadStatus)} disabled={Boolean(busy)}>{Object.entries(STATUS_META).map(([value, meta]) => <option value={value} key={value}>{meta.label}</option>)}</select></label>
                      </div>
                      <label className="ld-note"><span>跟进备注</span><textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={4000} placeholder="例如：已核对原帖，需求明确；明天人工回复试用方式。" /></label>
                      <div className="ld-note__footer"><small>{notes.length}/4000</small><button className="ld-button ld-button--secondary ld-button--small" onClick={() => void saveNote()} disabled={!notes.trim() || notes === selected.notes || busy === 'note'}>{busy === 'note' ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />}保存备注</button></div>
                    </section>
                    <section className="ld-timeline" aria-labelledby="ld-timeline-title"><h3 id="ld-timeline-title">跟进记录</h3>{activities.length ? <ol>{activities.map((activity) => <li key={activity.id}><i /><div><p>{activity.content}</p><time dateTime={activity.created_at}>{fullTime(activity.created_at)}</time></div></li>)}</ol> : <p className="ld-timeline__empty">还没有跟进记录。保存备注后会显示在这里。</p>}</section>
                  </div>
                </>
              ) : <div className="ld-detail__empty"><Inbox size={34} /><h2>选择一条线索开始</h2><p>左侧会按综合评分从高到低排列。</p></div>}
            </aside>
          </section>
            </>
          )}
        </div>
      </div>

      {createDialog}

      {editingProject && (
        <Modal title="编辑项目" description="修改项目名称、介绍和搜索设置。" onClose={() => setEditingProjectId('')} wide locked={busy === 'settings'}>
          <div className="ld-form">
            <div className="ld-form-row"><label className="ld-field"><span>项目名称</span><input value={editName} onChange={(event) => setEditName(event.target.value)} maxLength={60} /></label><label className="ld-field"><span>搜寻间隔</span><select value={editInterval} onChange={(event) => setEditInterval(Number(event.target.value))}><option value={300}>5 分钟</option><option value={600}>10 分钟</option><option value={1800}>30 分钟</option><option value={3600}>1 小时</option></select></label></div>
            <label className="ld-field"><span>项目介绍</span><textarea value={editDescription} onChange={(event) => setEditDescription(event.target.value)} maxLength={4000} /><small>修改介绍后点击“重新生成”，即可更新目标客户与搜索计划。</small></label>
            <div className="ld-generated-profile"><div><Sparkles size={17} /><strong>当前目标客户</strong></div><p>{editingProject.profile.summary}</p><div className="ld-customer-chips">{editingProject.profile.idealCustomers.map((item) => <span key={item.label}>{item.label}</span>)}</div></div>
            <label className="ld-field"><span>评分关键词</span><textarea value={editKeywords} onChange={(event) => setEditKeywords(event.target.value)} placeholder="用逗号或顿号分隔" /><small>用于产品匹配度评分，最多 30 个。</small></label>
            <fieldset className="ld-platform-fieldset"><legend>搜索平台</legend><div className="ld-platform-choices">{PLATFORM_ORDER.map((item) => <label key={item} className={`ld-platform-choice${editPlatforms.includes(item) ? ' is-checked' : ''}`}><input type="checkbox" checked={editPlatforms.includes(item)} onChange={() => setEditPlatforms((current) => current.includes(item) ? current.filter((value) => value !== item) : [...current, item])} /><span className={`ld-platform ld-platform--${PLATFORM_TONES[item]}`}><PlatformIcon platform={item} size={19} /></span><span><strong>{item}</strong><small>{capabilities[item]?.label || '平台'}</small></span>{editPlatforms.includes(item) && <Check size={15} />}</label>)}</div></fieldset>
            <div className="ld-plan-grid">{editPlatforms.map((item) => <label className="ld-field" key={item}><span><PlatformIcon platform={item} size={15} />{item}搜索词 <small>每行一个</small></span><textarea value={planDraft[item] || ''} onChange={(event) => setPlanDraft((current) => ({ ...current, [item]: event.target.value }))} placeholder="AI 代付 推荐&#10;ChatGPT 怎么充值" /></label>)}</div>
          </div>
          <div className="ld-modal__actions ld-modal__actions--split"><button className="ld-button ld-button--secondary" onClick={() => void saveSettings(true)} disabled={busy === 'settings'}>{busy === 'settings' && regenerate ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}根据介绍重新生成</button><button className="ld-button ld-button--primary" onClick={() => void saveSettings()} disabled={busy === 'settings'}>{busy === 'settings' && !regenerate ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}保存设置</button></div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          title="删除项目"
          description={`确定删除「${deleteTarget.name}」？项目下的线索和跟进记录将一并删除，持续搜寻也会停止。此操作无法撤销。`}
          onClose={() => setDeleteTarget(null)}
          locked={busy === 'delete'}
        >
          {deleteError && <p className="ld-form-error" role="alert">{deleteError}</p>}
          <div className="ld-modal__actions">
            <button className="ld-button ld-button--secondary" onClick={() => setDeleteTarget(null)} disabled={busy === 'delete'} autoFocus>取消</button>
            <button className="ld-button ld-button--danger" onClick={() => void deleteProject()} disabled={Boolean(busy)}>
              {busy === 'delete' ? <LoaderCircle className="spin" size={16} /> : <Trash2 size={16} aria-hidden="true" />}
              {busy === 'delete' ? '正在删除…' : '确认删除'}
            </button>
          </div>
        </Modal>
      )}

      {importOpen && (
        <Modal title="导入线索" description={`导入到“${project.name}”。支持 AiToEarn 常见导出字段，也接受自定义 CSV / JSON。`} onClose={() => setImportOpen(false)} wide>
          <div className={`ld-dropzone${dragActive ? ' is-active' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragActive(true) }} onDragLeave={() => setDragActive(false)} onDrop={(event) => { event.preventDefault(); setDragActive(false); void readFile(event.dataTransfer.files[0]) }}>
            <span className="ld-dropzone__icon"><Upload size={23} /></span><div><strong>{fileName || '把 CSV 或 JSON 文件拖到这里'}</strong><p>单次最多 500 条，文件不超过 12 MB</p></div><button className="ld-button ld-button--secondary ld-button--small" onClick={() => fileRef.current?.click()}>选择文件</button><input ref={fileRef} type="file" accept=".csv,.json,text/csv,application/json" hidden onChange={(event) => { void readFile(event.target.files?.[0]); event.target.value = '' }} />
          </div>
          <div className="ld-import-or"><span>或直接粘贴内容</span></div>
          <label className="ld-paste"><span className="sr-only">线索 JSON 或 CSV 内容</span><textarea value={importText} onChange={(event) => { setImportText(event.target.value); setFileName(''); setImportError('') }} placeholder={'[\n  {\n    "platform": "小红书",\n    "author": "示例用户",\n    "content": "急需 AI 代付，求链接",\n    "url": "https://example.com/post/1"\n  }\n]'} /></label>
          {importError && <p className="ld-form-error" role="alert">{importError}</p>}
          <div className="ld-import-help"><div><FileSpreadsheet size={17} /><span>CSV 列名支持 platform、author、title、content、url</span></div><div><FileJson size={17} /><span>JSON 支持数组，或 leads / items / data 字段</span></div><button className="ld-text-button" onClick={downloadTemplate}><ArrowDownToLine size={14} />下载 CSV 模板</button></div>
          <div className="ld-modal__actions"><button className="ld-button ld-button--secondary" onClick={() => void loadDemo()} disabled={busy === 'demo'}>{busy === 'demo' ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}载入示例线索</button><button className="ld-button ld-button--primary" onClick={() => void submitImport()} disabled={!importText.trim() || busy === 'import'}>{busy === 'import' ? <LoaderCircle className="spin" size={16} /> : <Upload size={16} />}{busy === 'import' ? '正在导入并评分…' : '导入并评分'}</button></div>
        </Modal>
      )}

      {toast && <div className="ld-toast" role="status"><CheckCircle2 size={17} />{toast}</div>}
    </section>
  )
}

export default LeadsApp
