import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createLeadsMiddleware } from './leads.mjs'

it('rejects monitoring without an enabled search and stops a running request before storing leads', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'opc-leads-test-'))
  const invocation: { signal?: AbortSignal } = {}
  const connector = {
    capabilities: () => ({ 'B站': { mode: 'public' } }),
    search: ({ signal }: { signal: AbortSignal }) => new Promise((resolve) => {
      invocation.signal = signal
      const finish = () => resolve([{ title: '取消后返回的结果', content: '需要购买本地短视频服务', url: 'https://example.com/late' }])
      if (signal.aborted) finish()
      else signal.addEventListener('abort', finish, { once: true })
    }),
  }
  const middleware = createLeadsMiddleware({ dataDir, connector, autoStart: false, planGenerator: () => ({ keywords: [], searchPlan: [] }) })
  const server = createServer((req, res) => middleware(req, res, () => res.writeHead(404).end()))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/leads'
  const request = (path: string, method = 'GET', body?: unknown) => fetch(origin + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-leads-request': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  try {
    const creation = await request('/projects', 'POST', {
      name: '线索回归', description: '给本地小公司提供短视频拍摄与后期制作服务。', platforms: ['B站'],
    })
    expect(creation.status).toBe(201)
    const { project } = await creation.json()
    const path = '/projects/' + project.id
    expect((await request(path, 'PATCH', { searchPlan: [] })).status).toBe(200)
    expect((await request(path + '/monitor', 'POST', { enabled: 'false' })).status).toBe(400)
    expect((await request(path + '/monitor', 'POST', { enabled: true })).status).toBe(409)
    expect((await request(path + '/scan', 'POST', {})).status).toBe(409)
    expect((await request(path, 'PATCH', { searchPlan: [{ platform: 'B站', query: '短视频拍摄', enabled: true }] })).status).toBe(200)
    expect((await request(path + '/monitor', 'POST', { enabled: true })).status).toBe(202)
    expect(invocation.signal?.aborted).toBe(false)
    const stop = await request(path + '/monitor', 'POST', { enabled: false })
    expect(stop.status).toBe(202)
    const stopped = (await stop.json()).project
    expect(invocation.signal?.aborted).toBe(true)
    expect(stopped.monitoringEnabled).toBe(false)
    expect(stopped.platformState['B站'].status).toBe('stopped')
    const result = await (await request('?projectId=' + project.id)).json()
    expect(result.leads).toEqual([])
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    middleware.close()
    await rm(dataDir, { recursive: true, force: true })
  }
})

