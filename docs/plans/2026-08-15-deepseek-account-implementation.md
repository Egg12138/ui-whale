# DeepSeek Account Balance Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a secure Host-side DeepSeek balance endpoint and a live two-rail whale UI that keeps session metrics on the left and account metrics on the right.

**Architecture:** The Host reads `DEEPSEEK_API_KEY`, calls the official `/user/balance` endpoint through an injected fetch function, normalizes failures to an unavailable snapshot, and serves a same-origin JSON route. The client polls that route while visible and renders an always-expanded account rail independently of session projections.

**Tech Stack:** TypeScript, Cordis Host context, Node HTTP route types, React 18, CSS Modules, Vitest.

### Task 1: Add the failing Host balance tests

**Files:**
- Create: `tests/deepseek-account.test.ts`

**Step 1: Write the failing tests**

Cover a valid response, missing `DEEPSEEK_API_KEY`, non-2xx response, malformed JSON/schema, abort timeout, multi-currency response, and concurrent calls sharing one request.

**Step 2: Run tests to verify they fail**

Run: `pnpm test -- tests/deepseek-account.test.ts`

Expected: FAIL because `src/deepseek-account.ts` does not exist.

### Task 2: Implement the Host balance service

**Files:**
- Create: `src/deepseek-account.ts`

**Step 1: Implement the minimal normalizer and service**

Export strict snapshot types, a `fetchDeepSeekAccount` function, and a short-lived `DeepSeekAccountService` with injected fetch, clock, timeout, and cache options. Return `{ status: 'ok', ... }` only for validated balance data; return `{ status: 'unavailable', message: '账户信息暂不可用' }` for all expected failures.

**Step 2: Run the focused tests**

Run: `pnpm test -- tests/deepseek-account.test.ts`

Expected: PASS.

**Step 3: Commit**

Run: `git add src/deepseek-account.ts tests/deepseek-account.test.ts && git commit -m "feat: add DeepSeek account balance service"`

### Task 3: Add the Host route and manifest wiring

**Files:**
- Modify: `src/index.ts`
- Modify: `package.json`
- Modify: `pnpm-lock.yaml`
- Create: `tests/index.test.ts`

**Step 1: Write the failing route registration test**

Assert the plugin declares `webServer`, registers `/whale/api/account` as a GET route, returns the normalized snapshot, and never serializes the API key.

**Step 2: Run the test to verify it fails**

Run: `pnpm test -- tests/index.test.ts`

Expected: FAIL because the route and injection are absent.

**Step 3: Implement route registration**

Add `webServer` to Host injection, register the route through `ctx.effect`, return JSON with no CORS headers, and add the Host webserver package to peer/dev metadata if required by the resolved framework version.

**Step 4: Run focused tests and typecheck**

Run: `pnpm test -- tests/index.test.ts && pnpm typecheck`

Expected: PASS.

**Step 5: Commit**

Run: `git add src/index.ts package.json pnpm-lock.yaml tests/index.test.ts && git commit -m "feat: expose DeepSeek account route"`

### Task 4: Add client account polling and tests

**Files:**
- Create: `src/client/account.ts`
- Create: `tests/client-account.test.ts`
- Modify: `src/client/index.ts`

**Step 1: Write failing polling/state tests**

Cover immediate load, 60-second visible polling, pause while hidden, refresh on visibility return, abort on dispose, and clearing stale success after failure.

**Step 2: Run the tests to verify they fail**

Run: `pnpm test -- tests/client-account.test.ts`

Expected: FAIL because the account client module is absent.

**Step 3: Implement the browser controller**

Use same-origin `fetch('/whale/api/account')`, validate the wire envelope, and expose a small React-friendly snapshot subscription without importing Host code into the client bundle.

**Step 4: Run focused tests**

Run: `pnpm test -- tests/client-account.test.ts`

Expected: PASS.

**Step 5: Commit**

Run: `git add src/client/account.ts src/client/index.ts tests/client-account.test.ts && git commit -m "feat: poll DeepSeek account balance in client"`

### Task 5: Rebuild the whale two-rail presentation

**Files:**
- Modify: `src/client/Whale.tsx`
- Modify: `src/client/Whale.module.css`
- Create: `tests/client-whale-stats.test.ts`

**Step 1: Write failing derivation tests**

Assert the four session primary rows are left-only, secondary rows remain hover-only on the left, account rows are always visible on the right, and unavailable account data renders one gentle message.

**Step 2: Run focused tests to verify failure**

Run: `pnpm test -- tests/client-whale-stats.test.ts`

Expected: FAIL because the derivation and account rail do not exist.

**Step 3: Implement the minimal UI change**

Split session/account derivation, keep the whale centered with equal outer grid tracks, render the account rail without requiring a session projection, and add loading/success/unavailable styling plus reduced-motion-safe transitions.

**Step 4: Run tests and typecheck**

Run: `pnpm test -- tests/client-whale-stats.test.ts && pnpm typecheck`

Expected: PASS.

**Step 5: Commit**

Run: `git add src/client/Whale.tsx src/client/Whale.module.css tests/client-whale-stats.test.ts && git commit -m "feat: split whale session and account stat rails"`

### Task 6: Verify the complete plugin

**Files:**
- Modify: `README.md`

**Step 1: Document the account fields and limitation**

Explain the official balance fields, refresh behavior, graceful unavailable state, and why account-wide historical usage/token totals are not shown.

**Step 2: Run the complete verification**

Run: `pnpm test && pnpm typecheck && pnpm build && git diff --check`

Expected: all tests pass, build completes, and diff check is clean.

**Step 3: Commit**

Run: `git add README.md docs/plans && git commit -m "docs: describe DeepSeek account stats"`
