/** Host registration for the whale's live plugin Config and account route. */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import {
  DEEPSEEK_ACCOUNT_UNAVAILABLE_MESSAGE,
  DeepSeekAccountService,
  type DeepSeekAccountResult,
} from './deepseek-account.ts'
import { WHALE_SETTINGS_NAMESPACE, WhaleSettingsSchema } from './whale-settings.ts'

export {
  DEFAULT_CONTEXT_ALERT_THRESHOLD, DEFAULT_SEVERITY_HALF_LIFE, DEFAULT_THRESHOLD_SEVERITY,
  WHALE_SETTINGS_NAMESPACE, WhaleSettingsSchema, WhaleSettingsSchema as Config,
  type WhaleSettings,
} from './whale-settings.ts'
export {
  DEEPSEEK_ACCOUNT_UNAVAILABLE_MESSAGE,
  DEEPSEEK_BALANCE_URL,
  DeepSeekAccountService,
  fetchDeepSeekAccount,
  type DeepSeekAccountAvailable,
  type DeepSeekAccountResult,
  type DeepSeekAccountServiceOptions,
  type DeepSeekAccountUnavailable,
  type DeepSeekBalanceInfo,
  type DeepSeekCurrency,
  type FetchDeepSeekAccountOptions,
} from './deepseek-account.ts'

/** Host route consumed by the browser whale. */
export const DEEPSEEK_ACCOUNT_ROUTE = '/whale/api/account'

/** Required Host service. */
export const inject = ['webServer']

/** Structural web-server face so the optional Host package stays a peer. */
export interface WhaleWebServer {
  register(route: {
    kind: 'exact' | 'prefix'
    path: string
    handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
    /** DSH 0.3 authenticates routes by default; the whale keeps that policy explicit. */
    auth?: 'required'
  }): () => void
}

interface AccountSnapshotService {
  getSnapshot(): Promise<DeepSeekAccountResult>
}

function writeAccountJson(res: ServerResponse, status: number, value: DeepSeekAccountResult): void {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('x-content-type-options', 'nosniff')
  res.end(JSON.stringify(value))
}

/** Register the small same-origin account API, independently testable from Cordis. */
export function registerDeepSeekAccountRoute(
  webServer: WhaleWebServer,
  account: AccountSnapshotService,
): () => void {
  return webServer.register({
    kind: 'exact',
    path: DEEPSEEK_ACCOUNT_ROUTE,
    auth: 'required',
    handler: async (req, res) => {
      if (req.method !== 'GET') {
        writeAccountJson(res, 405, {
          status: 'unavailable',
          message: DEEPSEEK_ACCOUNT_UNAVAILABLE_MESSAGE,
        })
        return
      }
      try {
        writeAccountJson(res, 200, await account.getSnapshot())
      } catch {
        // The service already collapses expected errors. Keep the route safe
        // even if a replacement implementation unexpectedly rejects.
        writeAccountJson(res, 200, {
          status: 'unavailable',
          message: DEEPSEEK_ACCOUNT_UNAVAILABLE_MESSAGE,
        })
      }
    },
  })
}

/**
 * Expose the live whale preferences through the exported `Config` schema and
 * register the account route when the Web server is available.
 * @param ctx - Host context whose optional Web server owns the route.
 */
export function apply(ctx: Context): void {
  ctx.inject(['webServer'], (webServerCtx) => {
    const host = webServerCtx as unknown as Context & {
      webServer: WhaleWebServer
      effect: (factory: () => () => void, label?: string) => void
    }
    const account = new DeepSeekAccountService()
    host.effect(
      () => registerDeepSeekAccountRoute(host.webServer, account),
      'dsh-ui-whale: DeepSeek account route',
    )
  })
}
