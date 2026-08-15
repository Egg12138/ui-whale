/** Host registration for the whale's durable user preferences. */

import type { Context } from '@deepseek-ai/cordis'
import { settingsNamespace } from '@deepseek-ai/dsh-settings'
import { WHALE_SETTINGS_NAMESPACE, WhaleSettingsSchema } from './whale-settings.ts'

export {
  DEFAULT_CONTEXT_ALERT_THRESHOLD, DEFAULT_SEVERITY_HALF_LIFE, DEFAULT_THRESHOLD_SEVERITY,
  WHALE_SETTINGS_NAMESPACE, WhaleSettingsSchema,
  type WhaleSettings,
} from './whale-settings.ts'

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
}
