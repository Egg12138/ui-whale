import { rmSync } from 'node:fs'

// The declaration emit needs a clean tree so removed modules cannot leave
// stale .d.ts files behind. Resolve relative to this script, not the caller.
rmSync(new URL('../lib', import.meta.url), { recursive: true, force: true })
