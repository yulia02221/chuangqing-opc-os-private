import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { LEAD_PLATFORMS } from './leads-project.mjs'

const execFileAsync = promisify(execFile)

function stripHtml(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
}

function timeoutSignal(ms = 20_000) {
  return AbortSignal.timeout(ms)
}

export class BilibiliConnector {
  async search({ query, limit = 10, signal }) {
    const endpoint = new URL('https://api.bilibili.com/x/web-interface/search/type')
    endpoint.searchParams.set('search_type', 'video')
    endpoint.searchParams.set('keyword', query)
    endpoint.searchParams.set('page', '1')
    const response = await fetch(endpoint, {
      signal: signal || timeoutSignal(),
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; XuguangLeadWorkbench/1.0)',
        referer: 'https://search.bilibili.com/',
      },
    })
    if (response.status === 412 || response.status === 429) {
      const error = new Error('B站公开搜索触发平台风控或限流，本项目会暂停 B站搜寻，避免继续请求。')
      error.code = response.status === 429 ? 'RATE_LIMITED' : 'PLATFORM_BLOCKED'
      throw error
    }
    if (!response.ok) throw new Error(`B站公开搜索暂时不可用（HTTP ${response.status}）。`)
    const payload = await response.json()
    if (payload.code === -412 || payload.code === -429) {
      const error = new Error('B站公开搜索触发平台风控或限流，本项目会暂停 B站搜寻，避免继续请求。')
      error.code = payload.code === -429 ? 'RATE_LIMITED' : 'PLATFORM_BLOCKED'
      throw error
    }
    if (payload.code !== 0) throw new Error(payload.message || 'B站公开搜索暂时不可用。')
    const results = Array.isArray(payload.data?.result) ? payload.data.result : []
    return results.slice(0, limit).map((item) => ({
      platform: 'B站',
      author: item.author || '未知作者',
      handle: String(item.mid || ''),
      title: stripHtml(item.title),
      content: stripHtml(item.description) || stripHtml(item.title),
      url: item.bvid ? `https://www.bilibili.com/video/${item.bvid}` : item.arcurl || '',
      publishedAt: item.pubdate ? new Date(item.pubdate * 1000).toISOString() : '',
      keywords: [query],
    }))
  }
}

export class XConnector {
  constructor({ token = process.env.LEADS_X_BEARER_TOKEN } = {}) {
    this.token = token
  }

  async search({ query, limit = 10, signal }) {
    if (!this.token) {
      const error = new Error('X 官方搜索需要配置 LEADS_X_BEARER_TOKEN；未配置时不会尝试登录或抓取网页。')
      error.code = 'X_NOT_CONFIGURED'
      throw error
    }
    const endpoint = new URL('https://api.x.com/2/tweets/search/recent.json')
    endpoint.searchParams.set('query', `${query} -is:retweet`)
    endpoint.searchParams.set('max_results', String(Math.max(10, Math.min(100, limit))))
    endpoint.searchParams.set('tweet.fields', 'created_at,author_id,public_metrics')
    endpoint.searchParams.set('expansions', 'author_id')
    endpoint.searchParams.set('user.fields', 'name,username')
    const response = await fetch(endpoint, {
      signal: signal || timeoutSignal(),
      headers: { authorization: `Bearer ${this.token}`, 'user-agent': 'XuguangLeadWorkbench/1.0' },
    })
    if (response.status === 429) {
      const error = new Error('X API 已触发限流，本项目会暂停 X 搜寻，避免继续请求。')
      error.code = 'RATE_LIMITED'
      throw error
    }
    if (!response.ok) throw new Error(`X 官方搜索暂时不可用（HTTP ${response.status}）。`)
    const payload = await response.json()
    const users = new Map((payload.includes?.users || []).map((user) => [user.id, user]))
    return (payload.data || []).slice(0, limit).map((tweet) => {
      const user = users.get(tweet.author_id) || {}
      return {
        platform: 'X',
        author: user.name || 'X 用户',
        handle: user.username ? `@${user.username}` : '',
        title: '',
        content: tweet.text,
        url: user.username ? `https://x.com/${user.username}/status/${tweet.id}` : '',
        publishedAt: tweet.created_at || '',
        keywords: [query],
      }
    })
  }
}

export class XiaohongshuConnector {
  constructor({ command = process.env.AGENT_REACH_BIN || (process.platform === 'win32' ? 'agent-reach.exe' : 'agent-reach') } = {}) {
    this.command = command
  }

  async search({ query, limit = 10 }) {
    let result
    try {
      result = await execFileAsync(this.command, ['xiaohongshu', 'search', query, '--limit', String(limit)], {
        timeout: 35_000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      })
    } catch (error) {
      const wrapped = new Error('无法启动 Agent Reach。请先安装并添加小红书渠道，再由你本人在官方页面登录。')
      wrapped.code = 'NEED_SETUP'
      throw wrapped
    }
    const lines = String(result.stdout || '').trim().split(/\r?\n/).filter(Boolean)
    let payload
    for (const line of [...lines].reverse()) {
      try { payload = JSON.parse(line); break } catch { /* Agent Reach 可能先输出状态行 */ }
    }
    if (!payload) throw new Error('Agent Reach 返回的小红书搜索结果无法解析。')
    if (payload.ok === false) {
      const error = new Error(payload.error?.message || payload.error?.hint || '小红书公开搜索暂不可用。')
      error.code = payload.error?.code || 'UPSTREAM_BROKEN'
      throw error
    }
    return (payload.items || []).slice(0, limit).map((item) => ({
      platform: '小红书',
      author: item.author || '小红书用户',
      handle: '',
      title: item.title || '',
      content: item.text || item.title || '',
      url: item.url || '',
      publishedAt: item.published_at || '',
      keywords: [query],
    }))
  }
}

export function createLeadConnector(options = {}) {
  const bilibili = options.bilibili || new BilibiliConnector()
  const x = options.x || new XConnector({ token: options.xToken })
  const xiaohongshu = options.xiaohongshu || new XiaohongshuConnector({ command: options.agentReachBin })

  function capabilities() {
    return {
      抖音: { mode: 'manual', label: '手动导入', detail: '暂无合规免登录公开搜索接口；可导入公开内容或打开平台手动搜索。' },
      小红书: { mode: 'agent-reach', label: 'Agent Reach', detail: '需安装小红书渠道并由你本人登录；遇验证或限流会停止。' },
      B站: { mode: 'public', label: '公开搜索', detail: '匿名公开视频搜索，按项目低频轮询；不保证读取完整评论。' },
      快手: { mode: 'manual', label: '手动导入', detail: '暂无稳定公开搜索接口；可导入公开内容或打开平台手动搜索。' },
      X: { mode: x.token ? 'api' : 'token', label: x.token ? '官方 API' : '需 API 配置', detail: x.token ? '使用 X 官方近期搜索 API，按项目低频轮询。' : '配置 LEADS_X_BEARER_TOKEN 后启用官方搜索；不绕过登录。' },
    }
  }

  async function search(request) {
    if (request.platform === 'B站') return bilibili.search(request)
    if (request.platform === 'X') return x.search(request)
    if (request.platform === '小红书') return xiaohongshu.search(request)
    const error = new Error(`${request.platform} 当前需要手动导入合规取得的公开内容。`)
    error.code = 'MANUAL_IMPORT_REQUIRED'
    throw error
  }

  return { search, capabilities, platforms: LEAD_PLATFORMS }
}
