import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { OFFICIAL_USAGE_URL } from '../src/client/account.ts'
import { UsageEntry } from '../src/client/Whale.tsx'

describe('whale hover usage entry', () => {
  it('renders a labelled external link to the official DeepSeek usage page', () => {
    expect(OFFICIAL_USAGE_URL).toBe('https://platform.deepseek.com/usage')
    const html = renderToStaticMarkup(createElement(UsageEntry))
    expect(html).toContain('累计用量 / 累计花费')
    expect(html).toContain(`href="${OFFICIAL_USAGE_URL}"`)
    expect(html).toMatch(/target="_blank"/)
    expect(html).toMatch(/rel="noopener noreferrer"/)
  })
})
