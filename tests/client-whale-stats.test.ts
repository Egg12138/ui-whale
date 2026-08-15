import { describe, expect, it } from 'vitest'
import { deriveAccountStats, deriveSessionStats } from '../src/client/Whale.tsx'

describe('whale stat derivation', () => {
  it('keeps all four primary session rows on the left and hover rows after them', () => {
    const stats = deriveSessionStats({
      sessionStats: { steps: 12, turns: 8, llmMs: 24_100, toolMs: 8_200, ttftSteps: 1, ttftMs: 800 },
      tokenUsage: { uncachedInputTokens: 100, cacheReadTokens: 800, cacheWriteTokens: 100, outputTokens: 12_200 },
      contextPressure: { projectedTokens: 310, pressureTokens: 310, contextWindow: 1_000 },
    } as never)

    expect(stats?.left.filter(chip => !chip.secondary).map(chip => chip.label))
      .toEqual(['步骤', '缓存命中率', '输出'])
    expect(stats?.left.filter(chip => chip.secondary).map(chip => chip.label))
      .toEqual(['轮次', '模型', '工具', '首字'])
    expect(stats?.context.percent).toBe(31)
    expect(stats && 'right' in stats).toBe(false)
  })

  it('keeps every account field visible and formats currencies in the right rail', () => {
    expect(deriveAccountStats({
      status: 'ok',
      isAvailable: true,
      balances: [{ currency: 'CNY', totalBalance: '42.18', grantedBalance: '12.18', toppedUpBalance: '30.00' }],
      fetchedAt: 1234,
    })).toEqual([
      { label: '状态', value: '可用', state: 'available' },
      { label: '总余额', value: '¥42.18', state: 'available' },
      { label: '充值余额', value: '¥30.00', state: 'available' },
      { label: '赠金余额', value: '¥12.18', state: 'available' },
    ])
  })

  it('uses one gentle row for loading and unavailable account states', () => {
    expect(deriveAccountStats({ status: 'loading' })).toEqual([
      { label: '账户', value: '账户信息加载中…', state: 'loading' },
    ])
    expect(deriveAccountStats({ status: 'unavailable', message: 'ignored' })).toEqual([
      { label: '账户', value: '账户信息暂不可用', state: 'unavailable' },
    ])
  })
})
