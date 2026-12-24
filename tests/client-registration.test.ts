import type { Context } from '@deepseek-ai/cordis'
import type { ConfigForm, ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import { describe, expect, it, vi } from 'vitest'
import { apply, inject } from '../src/client/index.ts'
import { Whale, type WhaleInjected } from '../src/client/Whale.tsx'
import { WHALE_SETTINGS_NAMESPACE, type WhaleSettings } from '../src/whale-settings.ts'

interface CapturedRegistration {
  name: string
  id: string
  inject: () => WhaleInjected
}

function setup(hasWorkspace = true) {
  const snapshot: ConfigFormSnapshot<WhaleSettings> = {
    status: 'ready',
    value: {
      contextAlertThreshold: 0.4,
      thresholdSeverity: 0.4,
      severityHalfLife: 0.1,
    },
    base: undefined,
    user: undefined,
    revision: 1,
    writable: true,
  }
  const form: ConfigForm<WhaleSettings> = {
    getSnapshot: () => snapshot,
    subscribe: () => () => {},
    mutate: vi.fn(async () => true),
    set: vi.fn(async () => true),
    unset: vi.fn(async () => true),
  }
  const startSession = vi.fn()
  let captured: CapturedRegistration | undefined
  let component: unknown
  const ctx = {
    configForms: { get: vi.fn(() => form) },
    slots: {
      inject: vi.fn((_name: string, callback: () => unknown) => callback()),
      register: vi.fn((options: CapturedRegistration, candidate: unknown) => {
        captured = options
        component = candidate
        return () => {}
      }),
    },
    get: vi.fn((name: string) => name === 'uiWorkspace' && hasWorkspace ? { startSession } : undefined),
  }
  apply(ctx as unknown as Context)
  return { ctx, form, startSession, captured, component }
}

describe('whale client registration', () => {
  it('uses the current slot and Host-backed settings services', () => {
    expect(inject).toEqual(['slots', 'configForms', 'remote', 'remote.account'])
    const { ctx, form, captured, component } = setup()

    expect(ctx.configForms.get).toHaveBeenCalledWith(WHALE_SETTINGS_NAMESPACE)
    expect(ctx.slots.inject).toHaveBeenCalledWith('shell.overlay', expect.any(Function))
    expect(captured?.name).toBe('shell.overlay')
    expect(captured?.id).toBe('floating-whale')
    expect(component).toBe(Whale)
    expect(captured?.inject().hooks.settings).toBe(form)
    expect(typeof captured?.inject().loadAccount).toBe('function')
  })

  it('starts a new Session through uiWorkspace and persists position atomically', async () => {
    const { form, startSession, captured } = setup()
    const face = captured!.inject()

    face.newSession()
    expect(startSession).toHaveBeenCalledTimes(1)

    face.savePosition(120, 240)
    expect(form.mutate).toHaveBeenCalledWith([
      { op: 'set', path: ['positionLeft'], value: 120 },
      { op: 'set', path: ['positionTop'], value: 240 },
    ])

    face.resetPosition()
    expect(form.mutate).toHaveBeenLastCalledWith([
      { op: 'unset', path: ['positionLeft'] },
      { op: 'unset', path: ['positionTop'] },
    ])
    await Promise.resolve()
  })

  it('keeps the registration usable when the optional workspace UI is absent', () => {
    const { startSession, captured } = setup(false)
    expect(() => { captured!.inject().newSession() }).not.toThrow()
    expect(startSession).not.toHaveBeenCalled()
  })
})
