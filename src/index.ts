/** Host registration for the whale's durable user preferences and account route. */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import { settingsNamespace } from '@deepseek-ai/dsh-settings'
import {
  DEEPSEEK_ACCOUNT_UNAVAILABLE_MESSAGE,
  DeepSeekAccountService,
  type DeepSeekAccountResult,
} from './deepseek-account.ts'
import { WHALE_SETTINGS_NAMESPACE, WhaleSettingsSchema } from './whale-settings.ts'

export {
  DEFAULT_CONTEXT_ALERT_THRESHOLD, DEFAULT_SEVERITY_HALF_LIFE, DEFAULT_THRESHOLD_SEVERITY,
  WHALE_SETTINGS_NAMESPACE, WhaleSettingsSchema,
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
 * Register the durable whale section when a settings provider exists.
 * @param ctx - Host context whose optional settings service owns the section.
 */
export function apply(ctx: Context): void {
  ctx.inject(['settings'], (settingsCtx) => {
    settingsCtx.settings.register(
      settingsNamespace(WHALE_SETTINGS_NAMESPACE),
      WhaleSettingsSchema,
    )
  })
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
