# dsh-ui-whale

A playful frame overlay: a draggable floating whale registered into the
shell's `shell.overlay` layer. It rests (🐋 + 💤) while the current session is
idle and spouts (🐳) while the agent runs, shows a persistent speech bubble
with the current session title and its working directory, and exposes hover
controls for New Session and Hide.

Flanking the whale are two chip columns. The left column is fed by the current
session's projections: its four always-visible rows show steps, a
context-occupancy pill whose color encodes severity non-linearly (soft azure,
matching the whale's blue, below a 40% alert threshold, then rapidly toward
red), cache-hit rate, and output tokens — each falling back to 0 until its
projection reports a value. Hovering the whale appends turns, model/tool wall
time, and average first-token latency below those four rows.

The right column is an always-visible DeepSeek account rail. It shows account
availability, total balance, topped-up balance, and granted balance. Account
values are fetched by the Host half from the official DeepSeek balance API
using the `DEEPSEEK_API_KEY` environment variable; the key never enters the
browser bundle or the client request. The browser refreshes the snapshot when
mounted and every 60 seconds while visible, pauses in a hidden tab, and
refreshes when the tab becomes visible again.

DeepSeek's public API currently exposes balance details but not account-wide
historical cost or token totals. The whale therefore does not invent “used
amount” or “used tokens” values. A missing key, failed request, invalid
response, or unavailable route displays only the gentle `账户信息暂不可用`
message and clears any stale amount.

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

## Account API and Model Experience

The Host registers a same-origin, read-only `GET /whale/api/account` route.
It returns normalized balance snapshots with `cache-control: no-store`; all
upstream errors are collapsed to the unavailable state. This request does not
reach a model or write to the session log.

## Build

```sh
pnpm install
pnpm test
pnpm typecheck
pnpm build   # tsc -p tsconfig.build.json && tsdown
```
