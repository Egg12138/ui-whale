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
availability, total balance, topped-up balance, and granted balance. It first
uses the signed-in DSH account's official wallet balance through the current
`remote.account.getBalance` service, so it works with the desktop account
login without an API key in the environment. The Host normalizes refreshed and
granted wallets into the same total/recharge/grant view. No credential enters
the browser bundle or this client request. Hovering the whale also expands a
right-rail entry labelled `累计用量 / 累计花费`; clicking it opens DeepSeek's
official Platform usage page (`https://platform.deepseek.com/usage`) in a new
tab.

When the direct account Remote call is unavailable, the rail falls back to its
authenticated same-origin Host route. That route also asks the official
signed-in account service first, then uses the legacy API-key path when no DSH
account is signed in: it reads `DEEPSEEK_API_KEY` from the Host environment and
calls the official `/user/balance` endpoint. Neither key nor account token ever
enters the browser bundle or the client request. The browser refreshes the
snapshot when mounted and every 60 seconds while visible, pauses in a hidden
tab, and refreshes when the tab becomes visible again.

DeepSeek's public and DSH account APIs currently expose balance details but not
account-wide historical cost or token totals. The whale therefore does not
invent “used amount” or “used tokens” values: the hover entry is a link to the
official usage page, not a locally estimated total. A missing key, failed
request, invalid response, or unavailable route displays only the gentle
`账户信息暂不可用` message and clears any stale amount.

## Compatibility

Version 0.2.2 targets DeepSeek Harness `0.3.0-rc.5` (`engines.dsh:
^0.3.0-rc.5`). It uses the current Client service APIs — `useSessions` over the
Session Controller catalog, `uiWorkspace.startSession`, `configForms`, and
`shell.overlay` — on the React 19 client runtime. The browser bundle is emitted
with the current Module Loader `{ id, factory, meta }` contract and hands its
compiled CSS Modules stylesheet to the renderer through
`meta().stylesheets`.

## Install

```sh
dsh plugin --profile web add dsh-ui-whale@<version>
# or, for a local checkout after `pnpm build`:
dsh plugin --profile web add file:/path/to/ui-whale
```

The package declares `dsh.bundle.patch` (`cordis.patch.yml`), so `dsh plugin`
reconciles it into `dsh.profile.bundles` automatically — no profile file edits.
Its bundle row id is `ui-whale`.

## Live preferences (Config + configForms)

The Host entry exports a `Config` schema whose fields are all **volatile**. DSH
therefore exposes them through its live configuration-form mirror, and changes
take effect without restarting the Host plugin. The browser binds the shared
form with `ctx.configForms.get('ui-whale')` and reads it through the slot's
injected `useSettings` hook.

| field                   | type   | default | meaning                                                        |
| ----------------------- | ------ | ------- | -------------------------------------------------------------- |
| `contextAlertThreshold` | number | `0.4`   | context-alert threshold as a fraction of the route capacity    |
| `thresholdSeverity`     | number | `0.4`   | severity reached exactly at the alert threshold                |
| `severityHalfLife`      | number | `0.1`   | occupancy fraction past the threshold halving the headroom     |
| `positionLeft`          | number | unset   | persisted anchor left offset (px); unset = default corner      |
| `positionTop`           | number | unset   | persisted anchor top offset (px); unset = default corner       |

The dragged position is written back on drag release as one atomic two-field
`configForms.mutate()` call; double-clicking the whale clears both position
fields so it returns to the anchored corner. Values can also be set on the
`ui-whale` entry through the profile's configuration layers. The form
namespace must stay aligned with the bundle row id in `cordis.patch.yml`.

DSH 0.3 removed the old `settingsScope`/user-settings namespace API. When DSH's
one-time legacy import finds an earlier `settings.yaml` section named
`ui-whale`, the matching entry id lets it carry those overrides into this
entry's Config; otherwise the schema defaults above apply.

## Account API and Model Experience

For the signed-in DSH account the Client calls
`remote.account.getBalance(metadata)` without sending any credential; the Host
account service owns the credential and Platform wallet projection. The
same-origin, read-only Host route `GET /whale/api/account` mirrors that read for
fallback and then uses the API-key balance path when needed. In DSH 0.3
WebServer routes require an authenticated Peer by default; this route keeps
that policy explicit (`auth: 'required'`). It returns normalized balance
snapshots with `cache-control: no-store`; all upstream errors are collapsed to
the unavailable state. Neither path reaches a model or writes to the session
log, and neither returns the API key, account token, or upstream error details
to the page.

## Display metadata

The bundle ships English and Chinese Plugin Manager metadata under `locale/`.
The whale's in-frame copy remains the original mix of Chinese stat labels and
English accessible control labels.

## Build

Requires Node.js `^24.22.3 || >=26.13.1` and pnpm 11.

```sh
pnpm install
pnpm test
pnpm typecheck
pnpm build   # clean lib/, emit lib/types, then build Host + Client bundles
```
