import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../src/client/Whale.module.css', import.meta.url), 'utf8')

describe('whale stats rail layout', () => {
  it('anchors the rail below the caption zone and lets rows grow downward', () => {
    expect(css).toMatch(/\.statsRail\s*\{[\s\S]*?top:\s*-12px;[\s\S]*?transform:\s*translate\(-50%,\s*0\);/)
    expect(css).toMatch(/\.statsLeft,\s*\.statsRight\s*\{[\s\S]*?justify-content:\s*flex-start;/)
  })

  it('keeps the whale and the first stats rows on the same visual line', () => {
    expect(css).toMatch(/\.sprite\s*\{[^}]*?top:\s*-20px;/)
  })

  it('removes hover-only rows from the collapsed rail layout', () => {
    expect(css).toMatch(/\.chipSecondary\s*\{[\s\S]*?display:\s*none;/)
    expect(css).toMatch(/\.hover \.chipSecondary\s*\{[\s\S]*?display:\s*inline-flex;/)
  })

  it('keeps the default anchored position clear of the left stats rail', () => {
    expect(css).toMatch(/\.anchored\s*\{[^}]*left:\s*232px;/)
  })

  it('reveals the usage entry on the right rail only while hovering', () => {
    expect(css).toMatch(/\.usageLink\s*\{[^}]*display:\s*none;[^}]*pointer-events:\s*auto;/)
    expect(css).toMatch(/\.hover \.usageLink\s*\{[^}]*display:\s*inline-flex;/)
  })
})
