# dsh-ui-whale

A playful frame overlay: a draggable floating whale registered into the
shell's `shell.overlay` layer. It rests (🐋 + 💤) while the current session is
idle and spouts (🐳) while the agent runs, shows a persistent speech bubble
with the current session title and its working directory, and exposes hover
controls for New Session and Hide.

Flanking the whale are two chip columns fed by the host's session projections:
the always-visible tier shows steps, a context-occupancy pill whose color
encodes severity non-linearly (soft azure, matching the whale's blue, below a
40% alert threshold, then rapidly toward red), cache-hit rate, and output
tokens — each falling back to 0 until its projection reports a value — while
hovering reveals turns, model/tool wall time, and average
first-token latency. All figures are read-only presentation over the
`sessionStats` / `tokenUsage` / `contextPressure` projections — the whale
reaches no model request or session log.

## Install

```sh
dsh plugin --profile web add dsh-ui-whale@<version>
# or, for a local checkout:
dsh plugin --profile web add file:/path/to/dsh-ui-whale
```

The package declares `dsh.bundle.patch` (`cordis.patch.yml`), so `dsh plugin`
reconciles it into `dsh.profile.bundles` automatically — no profile file edits.

## Durable preferences (user-settings)

The Host half registers the `ui-whale` settings namespace; the browser half
binds it through `settingsScope` and persists these fields in the user-settings
document at `~/.dsh/settings.yaml` (hot-reloaded). A commented `ui-whale`
example block in that file documents the configurable keys:

| field                  | type   | default | meaning                                                        |
| ---------------------- | ------ | ------- | -------------------------------------------------------------- |
| `contextAlertThreshold`| number | `0.4`   | context-alert threshold as a fraction of the route capacity    |
| `thresholdSeverity`    | number | `0.4`   | severity reached exactly at the alert threshold                |
| `severityHalfLife`     | number | `0.1`   | occupancy fraction past the threshold halving the headroom     |
| `positionLeft`         | number | unset   | persisted anchor left offset (px); unset = default corner      |
| `positionTop`          | number | unset   | persisted anchor top offset (px); unset = default corner       |

The dragged position is written back on drag release; double-clicking the whale
resets it to the anchored corner (clearing both position fields).

## Model Experience

None. The whale is a decorative browser overlay; nothing here reaches a model
request or the session log.

## Build

```sh
pnpm install
pnpm build   # tsc -p tsconfig.build.json && tsdown
```
