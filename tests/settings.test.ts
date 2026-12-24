import { describe, expect, it } from 'vitest'
import {
  Config,
  DEFAULT_CONTEXT_ALERT_THRESHOLD,
  DEFAULT_SEVERITY_HALF_LIFE,
  DEFAULT_THRESHOLD_SEVERITY,
} from '../src/index.ts'

interface VolatileValue<T> {
  get(): T
}

describe('whale live Host Config', () => {
  it('declares the same preference fields as the legacy ui-whale section', () => {
    const schema = Config as unknown as {
      dict: Record<string, { meta?: { volatile?: boolean } }>
    }
    expect(Object.keys(schema.dict)).toEqual([
      'contextAlertThreshold',
      'thresholdSeverity',
      'severityHalfLife',
      'positionLeft',
      'positionTop',
    ])
    for (const field of Object.values(schema.dict)) expect(field.meta?.volatile).toBe(true)
  })

  it('projects the documented defaults and leaves position unset for the anchored corner', () => {
    const resolved = Config({}) as unknown as {
      contextAlertThreshold: VolatileValue<number>
      thresholdSeverity: VolatileValue<number>
      severityHalfLife: VolatileValue<number>
      positionLeft: VolatileValue<number | undefined>
      positionTop: VolatileValue<number | undefined>
    }
    expect(resolved.contextAlertThreshold.get()).toBe(DEFAULT_CONTEXT_ALERT_THRESHOLD)
    expect(resolved.thresholdSeverity.get()).toBe(DEFAULT_THRESHOLD_SEVERITY)
    expect(resolved.severityHalfLife.get()).toBe(DEFAULT_SEVERITY_HALF_LIFE)
    expect(resolved.positionLeft.get()).toBeUndefined()
    expect(resolved.positionTop.get()).toBeUndefined()
  })
})
