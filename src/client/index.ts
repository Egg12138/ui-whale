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
import type { WhaleInjected } from './Whale.tsx'
import { Whale } from './Whale.tsx'
import { WHALE_SETTINGS_NAMESPACE, type WhaleSettings } from '../whale-settings.ts'

export type { WhaleInjected, WhaleProps } from './Whale.tsx'
export type { WhaleSettings } from '../whale-settings.ts'

/** Required Client services: the slot registry plus the Host-backed settings forms. */
export const inject = ['slots', 'configForms']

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
  const warnWriteFailure = (operation: string): void => {
    console.warn(`[dsh-ui-whale] ${operation} was not persisted`)
  }
  ctx.slots.inject('shell.overlay', () => ctx.slots.register(
    {
      name: 'shell.overlay',
      id: 'floating-whale',
      inject: (): WhaleInjected => ({
        newSession: () => { ctx.get('uiWorkspace')?.startSession() },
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
