/** Whale preferences stored in the Host user-settings document. */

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

/** Durable whale schema; also the wire envelope the browser scope validates against. */
export const WhaleSettingsSchema: z<WhaleSettings> = z.object({
  contextAlertThreshold: z.number().min(0).max(1).default(DEFAULT_CONTEXT_ALERT_THRESHOLD),
  thresholdSeverity: z.number().min(0).max(1).default(DEFAULT_THRESHOLD_SEVERITY),
  severityHalfLife: z.number().min(0.01).max(1).default(DEFAULT_SEVERITY_HALF_LIFE),
  positionLeft: z.number().min(0).required(false),
  positionTop: z.number().min(0).required(false),
})
