import type { IncomingMessage, ServerResponse } from 'node:http'

type Middleware = ((req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void) => void | Promise<void>) & {
  close: () => void
  store: { getLead: (id: string) => {
    author?: string; platform?: string; content?: string; url?: string; notes?: string; demo?: boolean;
  } | null | undefined }
}

interface LeadsMiddlewareOptions {
  mounted?: boolean
  autoStart?: boolean
  dataDir?: string
  store?: unknown
  connector?: {
    capabilities: () => Record<string, { mode: string }>
    search: (request: { platform: string; query: string; limit: number; signal: AbortSignal }) => Promise<unknown[]>
  }
  planGenerator?: (name: string, description: string) => unknown
  scorer?: (lead: unknown, settings: unknown) => Promise<unknown> | unknown
  onProjectChange?: (req: IncomingMessage, projectId: string, action: string) => Promise<void>
}

export function createLeadsMiddleware(options?: LeadsMiddlewareOptions): Middleware
