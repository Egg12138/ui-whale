/**
 * Web floating whale plugin, browser half: a single list entry into the
 * shell-owned `shell.overlay` frame layer. The component is a presentational
 * surface fed by the framework `useSessions` hook, the current Session
 * navigation service, and the Host-backed `configForms` mirror for this
 * entry's volatile Config fields.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: pulls ui-layout's SlotMap merge declaring the `shell.overlay` seat.
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
// Type-only: pulls the ctx.slots Context merge.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: pulls the ctx.configForms Context merge and ConfigForm types.
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: pulls the `useSessions` global standard hook merge.
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
// Type-only: pulls the ctx.uiWorkspace Context merge.
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import {
  createDshAccountLoader,
  type OfficialAccountRemote,
} from './account.ts'
import type { WhaleInjected } from './Whale.tsx'
import { Whale } from './Whale.tsx'
import { WHALE_SETTINGS_NAMESPACE, type WhaleSettings } from '../whale-settings.ts'

export type { WhaleInjected, WhaleProps } from './Whale.tsx'
export type { WhaleSettings } from '../whale-settings.ts'

/**
 * Required Client services: slots, Host-backed settings forms, and the
 * generated account Remote used for the signed-in wallet balance. The legacy
 * Host API-key route remains available as the loader's fallback when the
 * account is signed out or its balance read fails.
 */
export const inject = ['slots', 'configForms', 'remote', 'remote.account']

/** DSH client release identity carried by account Remote requests. */
const DSH_CLIENT_VERSION = '0.3.0-rc.5'

/**
 * Client plugin body: bind this entry's live Config form, then register the
 * whale into the frame-wide overlay. `uiWorkspace` is read at click time so
 * the New Session control works even if that optional UI service activates
 * after this plugin.
 * @param ctx - client root context.
 */
export function apply(ctx: Context): void {
  // The value is both the legacy user-settings namespace and the profile entry
  // id inserted by cordis.patch.yml, which is exactly what configForms expects.
  const settings: ConfigForm<WhaleSettings> = ctx.configForms.get<WhaleSettings>(WHALE_SETTINGS_NAMESPACE)
  const getAccountRemote = (): OfficialAccountRemote | undefined => {
    const remote = (ctx as unknown as { remote?: { account?: unknown } }).remote
    const candidate = remote?.account
    return typeof candidate === 'object' && candidate !== null
      && typeof (candidate as { getBalance?: unknown }).getBalance === 'function'
      ? candidate as OfficialAccountRemote
      : undefined
  }
  const loadAccount = createDshAccountLoader({
    getAccountRemote,
    metadata: () => ({
      version: DSH_CLIENT_VERSION,
      locale: typeof document === 'undefined'
        ? 'en'
        : document.documentElement.lang || (typeof navigator === 'undefined' ? 'en' : navigator.language) || 'en',
      timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
    }),
  })
  const warnWriteFailure = (operation: string): void => {
    console.warn(`[dsh-ui-whale] ${operation} was not persisted`)
  }
  ctx.slots.inject('shell.overlay', () => ctx.slots.register(
    {
      name: 'shell.overlay',
      id: 'floating-whale',
      inject: (): WhaleInjected => ({
        newSession: () => { ctx.get('uiWorkspace')?.startSession() },
        loadAccount,
        savePosition: (left, top) => {
          void settings.mutate([
            { op: 'set', path: ['positionLeft'], value: left },
            { op: 'set', path: ['positionTop'], value: top },
          ]).then((accepted) => {
            if (!accepted) warnWriteFailure('Whale position')
          }).catch((error: unknown) => {
            console.warn('[dsh-ui-whale] Whale position could not be saved:', error)
          })
        },
        resetPosition: () => {
          void settings.mutate([
            { op: 'unset', path: ['positionLeft'] },
            { op: 'unset', path: ['positionTop'] },
          ]).then((accepted) => {
            if (!accepted) warnWriteFailure('Whale position reset')
          }).catch((error: unknown) => {
            console.warn('[dsh-ui-whale] Whale position could not be reset:', error)
          })
        },
        hooks: { settings },
      }),
    },
    Whale,
  ))
}
