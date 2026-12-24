/**
 * tsdown build for dsh-ui-whale: the Host half (lib/index.js, ESM on Node) and
 * the browser client bundle (lib/client.js, a Module Loader closure factory).
 *
 * The browser half mirrors the DSH 0.3 client bundle contract:
 * - platform modules are requested through the loader's injected `require`;
 * - everything else (clsx, the pure session-directory selector) is inlined;
 * - CSS Modules compile to hashed class maps, while the compiled stylesheet
 *   text rides on the module's `meta: () => ({ stylesheets: ... })` descriptor
 *   so the renderer, not module execution, owns installing and removing styles;
 * - the registration has the current `{ id, factory, meta }` envelope.
 *
 * Types ship from lib/types (tsc -p tsconfig.build.json), not from tsdown.
 */
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, relative, resolve as resolvePath, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Rolldown, type UserConfig } from 'tsdown'
import { transform } from 'lightningcss'

/** The client bundle id — must equal the package name (client-modules keys on it). */
const PLUGIN_ID = 'dsh-ui-whale'

const PACKAGE_DIR = dirname(fileURLToPath(import.meta.url))

/** Shared browser module table of DSH 0.3 (packages/client/web/src/platform.ts). */
const CLIENT_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  'zod',
  '@tanstack/react-virtual',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
]

/** Pure wire/utility layers a client bundle may inline (DSH 0.3 INLINE_SAFE). */
const INLINE_SAFE = /^(?:@deepseek-ai\/dsh-(?:file-reference|fs-patch|session|llm|tools|brand|error|official-bundles|deque|output-retention|typert-protocol|util-code-language|util-crypto|util-text-search|util-time|util-values|util-workspace-path)(?:\/|$)|@deepseek-ai\/dsh-util-file-drag$|@deepseek-ai\/dsh-token-meter\/client$|@deepseek-ai\/dsh-commands\/builtin$|@deepseek-ai\/dsh-native-command\/types$|@deepseek-ai\/dsh-host-open-in-app\/shared$|@deepseek-ai\/dsh-plugin-manager\/(?:grammar|registry)$|@deepseek-ai\/dsh-session-reference\/grammar$|@deepseek-ai\/dsh-plugin-market-index\/source$|@deepseek-ai\/dsh-agent-preset-registry\/display$|@deepseek-ai\/dsh-api-workspace-controller\/default-workspace$|@deepseek-ai\/dsh-api-session-controller\/client\/directories$|@deepseek-ai\/dsh-spill-policy\/notice$)/

/** Vendored framework libraries: ordinary libraries a browser bundle inlines. */
const VENDORED_LIBRARY = /^@deepseek-ai\/(?:(?:cosmokit|schemastery)(?:\/|$)|cordis-plugin-timer$)/

/** Generated descriptor/codec contribution with no shared runtime identity. */
const GENERATED_REMOTE = /^@deepseek-ai\/dsh-[a-z0-9]+(?:-[a-z0-9]+)*\/remote$/

/** Virtual-id wrapper keeping module CSS away from tsdown's own css pipeline. */
const CSS_VIRTUAL_PREFIX = '\0dsh-css:'
const CSS_VIRTUAL_SUFFIX = '.mjs'

/** Placeholder in the client footer replaced by the renderer-owned stylesheet metadata. */
const STYLE_MARKER = `/*__dshChunkStyles_${randomBytes(16).toString('hex')}__*/`

interface CompiledStyle {
  /** Stylesheet path within this package; the key of the metadata record. */
  readonly path: string
  /** JavaScript string expression carrying the compiled CSS text. */
  readonly expression: string
}

/** A rolldown plugin as tsdown's config accepts it (contextual `this` for load/resolveId). */
type BuildPlugin = NonNullable<UserConfig['plugins']>

/** The client-bundle purity gate (mirror of the current official preset). */
function purityGatePlugin(): BuildPlugin {
  return {
    name: 'dsh-client-bundle-purity',
    resolveId(source: string) {
      if (!source.startsWith('@deepseek-ai/')) return null
      if (CLIENT_EXTERNALS.includes(source)) return null
      if (VENDORED_LIBRARY.test(source)) return null
      if (INLINE_SAFE.test(source) || GENERATED_REMOTE.test(source)) return null
      throw new Error(
        `client bundle purity: "${source}" is not in the default client externals, an inline-safe wire layer, or a generated /remote contribution — `
        + 'cross-plugin value imports are forbidden; collaborate through cordis services (type-only imports are erased and never reach this gate)',
      )
    },
  }
}

/** Compile CSS Modules to class maps and retain their text for the module metadata. */
function cssModulesPlugin(styles: Map<string, CompiledStyle>): BuildPlugin {
  return {
    name: 'dsh-css-modules-inline',
    resolveId(source: string, importer: string | undefined) {
      if (!source.endsWith('.module.css')) return null
      const abs = importer !== undefined ? resolvePath(dirname(importer), source) : source
      return CSS_VIRTUAL_PREFIX + abs + CSS_VIRTUAL_SUFFIX
    },
    async load(virtualId: string) {
      if (!virtualId.startsWith(CSS_VIRTUAL_PREFIX)) return null
      const fileId = virtualId.slice(CSS_VIRTUAL_PREFIX.length, -CSS_VIRTUAL_SUFFIX.length)
      this.addWatchFile(fileId)
      const source = await readFile(fileId)
      const { code, exports: cssExports } = transform({
        filename: fileId,
        code: source,
        cssModules: { pattern: '[hash]_[local]' },
        minify: true,
      })
      const classMap: Record<string, string> = {}
      for (const [local, exp] of Object.entries(cssExports ?? {})) classMap[local] = exp.name
      const stylePath = relative(PACKAGE_DIR, fileId).split(sep).join('/')
      styles.set(virtualId, { path: stylePath, expression: JSON.stringify(code.toString()) })
      return {
        code: `export default ${JSON.stringify(classMap)};`,
        moduleSideEffects: 'no-treeshake' as const,
      }
    },
  }
}

/** Turn the footer marker into the current `meta.stylesheets` registration shape. */
function styleMetadataPlugin(styles: Map<string, CompiledStyle>): BuildPlugin {
  return {
    name: 'dsh-ui-whale-style-metadata',
    renderChunk(code: string, chunk: { modules: Record<string, unknown> }) {
      const markerIndex = code.indexOf(STYLE_MARKER)
      if (markerIndex < 0 || code.indexOf(STYLE_MARKER, markerIndex + STYLE_MARKER.length) !== -1) {
        throw new Error('dsh-ui-whale: missing or repeated style factory marker in client bundle')
      }
      const resources = new Map<string, CompiledStyle>()
      for (const moduleId of Object.keys(chunk.modules)) {
        const style = styles.get(moduleId)
        if (style !== undefined) resources.set(style.path, style)
      }
      const entries = [...resources.values()]
        .map(style => `${JSON.stringify(style.path)}: { text: (context) => ${style.expression} }`)
        .join(',')
      const replacement = resources.size === 0
        ? ''
        : `, meta: () => ({ stylesheets: {${entries}} })`
      const output = new Rolldown.RolldownMagicString(code)
      output.overwrite(markerIndex, markerIndex + STYLE_MARKER.length, replacement)
      return output
    },
  }
}

/** Shared between the CSS loader and the metadata renderer for this build. */
const clientStyles = new Map<string, CompiledStyle>()

export default [
  {
    entry: { index: 'src/index.ts' },
    outDir: 'lib',
    format: ['esm'],
    platform: 'node',
    target: 'es2024',
    fixedExtension: false,
    dts: false,
    // clean stays off: the build script removes lib/ wholesale before tsc, so
    // a tsdown clean here would wipe the lib/types declarations tsc just
    // emitted (and `watch` must never touch them).
    clean: false,
  },
  {
    name: `${PLUGIN_ID}/client`,
    entry: { client: 'src/client/index.ts' },
    outDir: 'lib',
    format: 'cjs',
    platform: 'browser',
    dts: false,
    sourcemap: true,
    clean: false,
    deps: {
      neverBundle: (id: string) => CLIENT_EXTERNALS.includes(id),
      alwaysBundle: (id: string) => !CLIENT_EXTERNALS.includes(id),
    },
    define: {
      'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
      'import.meta.env.MODE': JSON.stringify(process.env.NODE_ENV ?? 'production'),
      'import.meta.env': JSON.stringify({ MODE: process.env.NODE_ENV ?? 'production' }),
    },
    plugins: [
      purityGatePlugin(),
      cssModulesPlugin(clientStyles),
      styleMetadataPlugin(clientStyles),
    ],
    outputOptions: {
      entryFileNames: 'client.js',
      banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(PLUGIN_ID)}, factory: (require) => {`,
      footer: `return module.exports; }${STYLE_MARKER} });`,
      intro: 'var module = { exports: {} }; var exports = module.exports;',
    },
  },
] satisfies UserConfig[]
