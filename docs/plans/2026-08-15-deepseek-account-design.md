# DeepSeek Account Balance and Usage Surface Design

## Scope

Add a Host-side DeepSeek account snapshot to `dsh-ui-whale`, using only the
`DEEPSEEK_API_KEY` environment variable. The first release exposes the
official balance fields; DeepSeek's public API does not expose account-wide
historical cost or token totals, so those fields are not fabricated.

## Architecture

The Host owns the secret and calls `GET https://api.deepseek.com/user/balance`
through an injected `fetch` implementation. A short-lived cached service
deduplicates concurrent requests and normalizes every network, HTTP, timeout,
JSON, and schema failure to an unavailable snapshot. A read-only same-origin
Host route returns the normalized snapshot; it never returns the API key or
upstream error details.

The browser requests the route immediately and every 60 seconds while visible,
pausing while hidden and refreshing on visibility return. The account panel is
independent of session projections, so it remains visible without a current
session. A failed refresh clears the prior amount and displays only the gentle
unavailable message.

## Presentation

The left rail owns session data: four always-visible rows (steps, context,
cache hit rate, output tokens), followed on hover by turns, model time, tool
time, and average first-token latency. The right rail owns account data and is
always expanded: availability, total balance, topped-up balance, and granted
balance. Its low-saturation sea-blue tint distinguishes account state without
turning normal balance into an alert. Loading and unavailable states are
compact, stable, and non-technical.

## Verification

Unit tests cover balance response normalization, missing keys, timeouts,
non-2xx responses, malformed payloads, cache/concurrency behavior, and
multi-currency data. Client tests cover loading, success, unavailable,
multi-currency, refresh failure clearing stale data, no-session rendering, and
hover-only session rows. Typecheck, test, and production build are required.
