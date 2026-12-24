# Project 180 system audit

Dec 21, 2026 · @Philip Work

A read-only review of the whole repo (both apps, the API, the database, scripts, CI and deploy). Privacy and competitors were covered in the earlier review, so they’re left out here. Line numbers are from the working tree on 21 Dec, which other threads are editing, so a few may have shifted. I couldn’t run the tests or type check from here (Bun isn’t available where I read the code), so everything below comes from reading the code.

**How to read this:** every finding has a checkbox. A ticked box `[x]` means it is fixed, with a short note on what changed.

**Overall:** the foundations are strong. Access rules live in one place (`access.ts`) with privacy tests behind them, the API has CSRF, a CSP, rate limits and sign-in lockouts, the database is well indexed, D1’s limits are handled carefully (`batch.ts`), and there’s a daily cleanup job. The biggest risks are around **losing workout sets**, **how deploys happen**, **uncommitted work**, and **Claude costs**, not the core design.

## Fix before launch (P1)

- [x] 1. **Finishing a workout can drop sets that never saved.** `flushSets` retries failed sets but doesn’t check whether they succeeded (`apps/app/src/routes/workout.$sessionId.tsx:292-295`). Finish then goes ahead (`:1339-1345`), `done()` wipes the device copy (`:349-352`), and the server won’t reopen a finished session. On patchy gym signal, sets can be lost for good. **Fix:** after flushing, refuse to finish while any set is still `failed` (or send the unsaved sets with the finish call), and only clear localStorage once the server has them.
  > Done: set saving moved into `useSetSync` (apps/app/src/lib/use-set-sync.ts). Finishing and swapping wait for every save and refuse while any set still hasn't reached the server, so the device copy is only cleared once the server has them.
- [x] 2. **The live deploy migrates the database first and checks nothing.** `package.json:33` runs `check-live` → `db:migrate:live` → build → deploy. If the build fails, live is left on old code with a new schema. Nothing makes sure tests pass or the tree is committed. `scripts/check-live.ts` only checks the database id and secrets. **Fix:** build and `bun run check` first, refuse to deploy when `git status` isn’t clean, then migrate, then deploy. Keep migrations backward compatible (add first, remove later).
  > Done: `bun run deploy` now runs check-live, then `scripts/check-release.ts` (refuses uncommitted changes), then `bun run check`, then a fresh build, and only then migrates and deploys. Rule to keep migrations add-first is in CLAUDE.md's existing D1 rules.
- [x] 3. **91 uncommitted files, including 2 new migrations.** The last commit was 15 Dec. `packages/db/drizzle/0050_flashy_proudstar.sql` and `0051_spooky_korvac.sql` are untracked, and several threads are editing the same tree. That risks lost work and two threads generating the same migration number. **Fix:** a branch per thread (or git worktrees), commit often, and make generating migrations one thread’s job at a time.
  > Done: committed on 22 December (`099ed30`).
  > Waiting: live deploys now refuse uncommitted work. Committing the other threads' files and moving to a branch per thread needs their go-ahead (asked through the coordinator).
- [x] 4. **A live deploy might ship the dev build (worth checking).** Dev and live builds both write to `apps/*/dist`. Turbo caches `build` (`turbo.json:4-7`, outputs `dist/**`), but `wrangler deploy` reads `apps/*/.wrangler/deploy/config.json`, which isn’t a cached output and points at whichever build ran last. After `deploy:dev`, a cached live `deploy` could restore the live `dist` while that file still points at the dev Worker. **Fix:** set `"cache": false` on the build that `deploy` depends on, or add `.wrangler/deploy/**` to its outputs, or build dev into a separate folder.
  > Done: deploys build with `--force`, `build` outputs include `.wrangler/deploy/**`, and `deploy:dev` builds fresh before migrating.
- [x] 5. **Claude spend has no ceiling across the whole platform, and failed estimates don’t count.** If an estimate fails, the photo is given back (`routes/food.ts:619-621, 695-697`, `food-photo.ts:259-265`), even when Claude already answered and charged (cut-off or wrongly shaped replies). Someone sending bad photos or text can make unlimited paid calls. The builders check their limit by counting first and calling after (`claude-calls.ts:95`), so a burst of requests can go over it. Limits only exist per person per day. **Fix:** refund only when Claude never answered (network error, 5xx). Add a platform-wide daily or monthly spend cap that switches features off. Claim builder calls up front, the way `claimPhoto` does.
  > Done: one Claude client (`packages/api/src/claude.ts`); food estimates are given back only when Claude never answered (`claudeAnswered`); builder calls are claimed up front in one statement (`claimClaudeCall`); a platform-wide monthly spend limit (Platform → Claude, `PUT /platform/claude/cap`) pauses every feature. Tests in platform.test.ts and food.test.ts.
## Should fix (P2)

- [x] 6. **Sign-up isn’t all or nothing.** The business is created before the user (`routes/account.ts:148-166`). If creating the user or copying the starter library fails, you’re left with an orphan business or a coach with an empty library. Wrap it in one batch, or clean up on failure.
  > Done: sign-up removes the account and its new business again if any step fails (`undoSignUp` in routes/account.ts).
- [x] 7. **Anyone can lock someone else out.** Five wrong passwords lock an email for 15 minutes (`sign-in-limit.ts:91-94, 127`), so a stranger could keep a coach locked out on purpose. Consider showing a Turnstile check after a few failures instead of a hard lock, or counting email and network together.
  > Done 22 December: see item 23 in [the 22 December review](audit-2026-12-22-review.md).
- [x] 8. **Push sends have no timeout, and the reminder jobs send everything at once.** The fetch in `push.ts:182` has no timeout, and `sendPush` fires every send in one `Promise.all` (`push.ts:226`), including the cron jobs (`goal-reminders.ts:114-119`). One slow push service can stall the whole run, and a large user base will hit Worker subrequest limits. `goal-reminders.ts:90-108` also uses `.find`/`.filter` inside a loop, which gets slow as the user count grows. Add `AbortSignal.timeout`, send in batches, and build maps by user first.
  > Done 22 December: see item 24 in [the 22 December review](audit-2026-12-22-review.md).
- [x] 9. **Saves of the same set can arrive out of order.** Editing a set while its previous save is still sending starts a second PUT (`workout.$sessionId.tsx:175-190`), and whichever arrives last wins, which might be the older value. Send one save per set at a time (queue the latest), or send a version or timestamp the server checks.
  > Done: `createSaveQueue` (packages/shared/src/save-queue.ts, unit tested) sends one save per set at a time, newest numbers last.
- [x] 10. **A 409 “Set id in use” is treated as saved.** The app treats every 409 as “workout finished elsewhere” and marks the set as saved (`workout.$sessionId.tsx:187-189`), but the server also sends 409 for a clashing set id (`routes/sessions.ts:724-725`). Send a distinct code for each case.
  > Done: the API sends `code: WORKOUT_FINISHED` or `SET_ID_IN_USE` with 409s; the phone stops only on the first and gives the set a new id on the second. Test in flow.test.ts.
- [x] 11. **A reset link can be used twice at once.** The link is checked and only deleted afterwards (`routes/account.ts:265-280`). Delete it with `returning` first, so only one request can claim it.
  > Done: `redeem` deletes the link in the same statement that finds it (`delete … returning`), so only one request can use it.
- [x] 12. **Names show up double-escaped in two emails.** The confirm and reset headings escape the name (`email.ts:235, 264`), and then `layout` escapes the title again (`email.ts:168`). “Jan & Marie” shows as “Jan \&amp; Marie”. Escape it in one place only.
  > Done 22 December: see item 25 in [the 22 December review](audit-2026-12-22-review.md).
- [x] 13. **The food search cache never shrinks.** `food_searches` keeps every distinct search for good (`barcode/search.ts:69-76`). Add a line to `cleanup.ts` that deletes rows older than 7 days.
  > Done 22 December: see item 26 in [the 22 December review](audit-2026-12-22-review.md).
- [x] 14. **API calls have no timeout in the browser.** `packages/client/src/api.ts:16` waits forever on bad signal, so spinners never stop. Add `AbortSignal.timeout(15000)` and a friendly “No connection” error.
  > Done: `api()` in packages/client times out (20 s, longer for Claude calls) and turns a dropped connection into “No connection. Try again in a moment.”.
- [x] 15. **Each API call waits on a “last seen” write.** `middleware.ts:151-157` awaits the update inside the request. Move it to `executionCtx.waitUntil` so it doesn’t slow the reply.
  > Done: the last-seen write runs in `waitUntil` (middleware.ts).
- [x] 16. **Any unknown cron runs the daily cleanup.** The scheduled handler falls through to cleanup (`apps/app/worker/index.ts:41`), so adding or mistyping a cron in `wrangler.jsonc` would run cleanup at the wrong time. Match all three crons explicitly and log anything unknown.
  > Done 22 December: see item 27 in [the 22 December review](audit-2026-12-22-review.md).
## Do better (P3: quality, tests, tooling)

- [x] 17. **Very large screen components.** The workout screen is 1,431 lines, the admin workout editor 1,560, the add-food sheet 1,371, and person progress 1,365. The offline set-sync logic sits inside the component, where nothing can test it. Move it into a hook (for example `useSetSync`) with unit tests. Today the apps and `packages/client` have no unit tests at all.
  > Partly done: the set-sync logic is out of the workout screen and unit tested (`useSetSync`, `createSaveQueue`). Splitting the other big screens is still to do; the admin workout editor is being edited by the endurance thread right now.
  > Done 22 December: see item 28 in [the 22 December review](audit-2026-12-22-review.md).
- [x] 18. **Two separate Claude clients.** `food-photo.ts` and `workout-builder.ts` each have their own fetch, timeout, error and usage handling. One `callClaude()` helper would keep timeouts, metering and the spend cap in a single place.
  > Done: see item 5 (`askClaude` in packages/api/src/claude.ts is used by every feature).
- [x] 19. **CI runs lint, types and API tests, but not Playwright or deploys.** `.github/workflows/check.yml` covers only `bun run check`. Add the smoke and phone e2e on PRs, and deploy from CI (dev on merge, live by hand), so nobody ships from a laptop with uncommitted changes.
  > Done 22 December: see item 29 in [the 22 December review](audit-2026-12-22-review.md).
- [x] 20. **The instruction files are huge.** CLAUDE.md is 52 KB and README 26 KB. Rules that long get skimmed and start to contradict each other. Keep CLAUDE.md to the must-follow rules and move the design system and per-screen notes into `docs/`.
  > Done 22 December: see item 30 in [the 22 December review](audit-2026-12-22-review.md).
- [x] 21. **Small cleanups:** a stray doc comment sits above `/describe` in `routes/food.ts:603-606` (it belongs to `/photo`). The Worker `compatibility_date` is `2025-10-01` (`apps/*/wrangler.jsonc`), so bump it and test. The `seenWritten` map in `middleware.ts:109` grows without limit for the life of the Worker.
  > Partly done: the `seenWritten` map is now capped (middleware.ts). Still to do: the stray comment in routes/food.ts and the `compatibility_date` bump (apps and packages/api/wrangler.test.jsonc).
  > Done 22 December: see item 31 in [the 22 December review](audit-2026-12-22-review.md).
- [ ] 22. **Backups and recovery.** `backups/` holds full database dumps on the laptop (gitignored, which is good). Keep them encrypted or delete them after use. Before launch, practise a restore with D1 Time Travel (`wrangler d1 time-travel`) so it’s a known step.
  > Waiting on Philip: it needs the live Cloudflare account.
## What’s already good

- Access rules in one place (`access.ts`), with 404s instead of 403s so nobody learns who exists, and privacy tests for every resource.
- Sign-in hardening: lockouts, blocked, unverified and staff-only checks happen after the password check, and the platform admin can’t be detected from the app.
- A CSP on both apps, a CSRF check, rate limits, Turnstile on email forms, and the media route only serving `uploads/` with `nosniff`.
- A well-indexed schema, D1’s variable and batch limits handled throughout, and daily cleanup of sessions, tokens, logs and stale workouts.
- Strict TypeScript (`noUncheckedIndexedAccess`), Biome and lefthook pre-commit, and a broad API test suite (around 50 files).

## Suggested order

1. Before anything else: commit the current work and set up branches per thread (3).
2. This week: the finish-workout data loss (1), the deploy order (2), checking the deploy cache (4), and the Claude spend cap and refunds (5).
3. Before launch: 6-16.
4. Ongoing: 17-22.
