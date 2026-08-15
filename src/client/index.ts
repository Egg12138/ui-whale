/**
 * Web floating whale plugin, browser half: a single list entry into the
 * shell-owned `shell.overlay` frame layer. The component is a presentational
 * surface fed by the framework `useSessions` hook, the injected New Session
 * action, and the durable settings scope owned by this plugin's Host half.
 */
import type { ClientContext, SettingsScope } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls ui-layout's SlotMap merge declaring the `shell.overlay` seat.
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
// Type-only: the ctx.settingsScope Context merge.
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { WhaleInjected } from './Whale.tsx'
import { Whale } from './Whale.tsx'
import { WHALE_SETTINGS_NAMESPACE, type WhaleSettings } from '../whale-settings.ts'

export type { WhaleInjected, WhaleProps } from './Whale.tsx'
export type { WhaleSettings } from '../whale-settings.ts'

/** Required services: the slot registry plus the settings transport. */
export const inject = ['slots', 'settingsScope']

/**
 * Client plugin body: bind the durable settings scope, then register the
 * whale into the frame-wide overlay. The workspaces service (when composed)
 * backs the New Session control; without it the control is omitted.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  const workspaces = ctx.get('workspaces')
  const settings = ctx.settingsScope.bind<WhaleSettings>({ namespace: WHALE_SETTINGS_NAMESPACE })
  ctx.slots.inject('shell.overlay', () => ctx.slots.register(
    {
      name: 'shell.overlay',
      id: 'floating-whale',
      inject: (): WhaleInjected => ({
        newSession: () => { workspaces?.startSession() },
        settings,
      }),
    },
    Whale,
  ))
}
