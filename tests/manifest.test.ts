import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { WHALE_SETTINGS_NAMESPACE } from '../src/whale-settings.ts'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  engines: { dsh: string; node: string }
  dsh: { client: { immediately: boolean; inject: string[]; platform: string } }
  devDependencies: Record<string, string>
  peerDependencies?: Record<string, string>
}
const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')

describe('DSH 0.3 plugin manifest', () => {
  it('declares the current runtime range and an immediately loaded web client', () => {
    expect(pkg.engines.dsh).toBe('^0.3.0-rc.5')
    expect(pkg.dsh.client.platform).toBe('web')
    expect(pkg.dsh.client.immediately).toBe(true)
    expect(pkg.dsh.client.inject).toEqual(expect.arrayContaining([
      '@deepseek-ai/dsh-api-remotes',
      '@deepseek-ai/dsh-client-ui-renderer',
      '@deepseek-ai/dsh-client-ui-layout',
      '@deepseek-ai/dsh-client-ui-session',
      '@deepseek-ai/dsh-client-ui-workspace',
      '@deepseek-ai/dsh-client-ui-settings',
    ]))
    expect(pkg.dsh.client.inject).not.toContain('@deepseek-ai/dsh-client-runtime')
  })

  it('aligns the bundle row id with the configForms namespace and uses 0.3 dev packages', () => {
    expect(patch).toMatch(new RegExp(`id:\\s*${WHALE_SETTINGS_NAMESPACE}\\b`))
    expect(pkg.peerDependencies).toBeUndefined()
    for (const [name, version] of Object.entries(pkg.devDependencies)) {
      if (name.startsWith('@deepseek-ai/dsh-')) expect(version, name).toBe('0.3.0-rc.5')
    }
  })
})
