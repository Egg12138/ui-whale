/**
 * Whale preferences stored on the Host plugin entry and projected to the
 * browser through the settings configuration-form mirror.
 *
 * `WHALE_SETTINGS_NAMESPACE` is also the profile entry id inserted by
 * `cordis.patch.yml`; the browser's `configForms` API addresses entries by id.
 * Keep those two values aligned.
 */

import z from '@deepseek-ai/schemastery'

/** Settings namespace owned by the whale plugin. */
export const WHALE_SETTINGS_NAMESPACE = 'ui-whale'

/** Default context-alert threshold as a fraction of the route capacity (0..1). */
export const DEFAULT_CONTEXT_ALERT_THRESHOLD = 0.4
/** Default severity reached exactly at the alert threshold (0..1). */
export const DEFAULT_THRESHOLD_SEVERITY = 0.4
/** Default occupancy fraction past the threshold that halves the headroom (0..1). */
export const DEFAULT_SEVERITY_HALF_LIFE = 0.1

/** Durable whale section shared by the Host schema and the browser scope. */
export interface WhaleSettings {
  /** Context-alert threshold as a fraction of the route capacity (0..1). */
  contextAlertThreshold: number
  /** Severity (0..1) reached exactly at the alert threshold. */
  thresholdSeverity: number
  /** Occupancy fraction past the threshold that halves the remaining headroom. */
  severityHalfLife: number
  /** Persisted anchor left offset (px); absent = the default corner. */
  positionLeft?: number
  /** Persisted anchor top offset (px); absent = the default corner. */
  positionTop?: number
}

/**
 * Live Host Config schema. Volatile fields are the only fields that enter the
 * settings form mirror and change without restarting the Host plugin; the
 * browser reads them with `ctx.configForms` and writes them through
 * `configForms.mutate()`. Unsetting either position field restores the
 * default anchored corner.
 */
export const WhaleSettingsSchema = z.object({
  contextAlertThreshold: z.number().min(0).max(1).default(DEFAULT_CONTEXT_ALERT_THRESHOLD).volatile(),
  thresholdSeverity: z.number().min(0).max(1).default(DEFAULT_THRESHOLD_SEVERITY).volatile(),
  severityHalfLife: z.number().min(0.01).max(1).default(DEFAULT_SEVERITY_HALF_LIFE).volatile(),
  positionLeft: z.number().min(0).required(false).volatile(),
  positionTop: z.number().min(0).required(false).volatile(),
})
