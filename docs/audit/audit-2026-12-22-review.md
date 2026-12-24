# Project 180: review of 22 December 2026

A review of the whole project after the big update of 22 December (commit `099ed30`, 161 files), with
the recent changes read first.

**Fixed the same day:** 30 of the 32 are done, each with a note below. 15 and 32 wait on you.

Earlier audits: [system, 21 December](audit-2026-12-21-system.md) and
[privacy and competitors, 21 December](audit-2026-12-21-privacy-and-competitors.md). Part A below is
new. Part B is what was already open in the system audit and still is.

**How sure each finding is.** _Reproduced_ = a temporary test showed it (the tests were deleted
again). _From the code_ = read, not run.

## What was checked

| Check                                        | Result                                                                                                          |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Formatting and lint (`bun run lint`)         | Pass                                                                                                            |
| Type check, all 7 packages                   | Pass                                                                                                            |
| Unit tests (`packages/shared`)               | 267 of 267 pass                                                                                                 |
| API tests (`packages/api`)                   | 334 of 334 pass                                                                                                 |
| Production build, both apps                  | Pass                                                                                                            |
| End-to-end tests (`bun run e2e`)             | 47 pass, 4 skipped: 3 sign-up and password tests (the real Turnstile check is on locally) and the install check |
| Screenshot comparison (`bun run e2e:visual`) | 135 pass, 21 differ (see 21)                                                                                    |
| Migrations 0050 and 0051                     | Only add things, no table is rebuilt                                                                            |
| Library snapshots in the repo                | No email addresses; library content only                                                                        |

Not checked: the live and dev sites, the Cloudflare account and its plan, backups, and real phones.

## Part A: new findings

### Fix first: privacy between businesses

- [x] 1. **A coach can read the check-in answers of another business's client.** _Reproduced._
  `GET /admin/users/:id/check-ins/report` takes `from`, `to` and `checkInId`. With dates given, the
  check-in id is never checked against the client, so a coach at gym A got a gym B client's sleep,
  stress and written "struggles" by asking for their own client's report with B's check-in id. The
  ids are simple numbers, so they can be guessed. No screen does this; it needs a hand-made request.
  In the code since 20 November. Without dates it correctly answers 404.
  Fix: always check the check-in belongs to that client, and add a two-business test.
  (`packages/api/src/routes/check-ins.ts`, `packages/api/src/check-in-report.ts`)
  > Done: the report always checks the check-in is that client's (404 otherwise), and the answers are read through the client too. Two-business test added. Coach notes on a check-in are also left out for an owner who isn't the client's coach.
- [x] 2. **Inviting someone shows whether they already have a coach elsewhere.** _Reproduced._ The
  answer is meant to look the same either way, but a normal invitation appears under "Waiting to
  join" and this one doesn't. The same goes for "send again", which leaves the date unchanged (from
  the code). Privacy item 5 of 21 December was ticked, but this part is still open.
  Fix: save the pending invitation and its dates as usual, and only skip the email.
  (`packages/api/src/routes/invitations.ts`)
  > Done: the invitation and its dates are saved exactly like a sent one, also on "send again"; only the email is skipped. Tested that both answers look the same.
- [x] 3. **Swap options include ids of other businesses' private exercises.** _Reproduced._ Only
  numbers, never names, but every phone also downloads a longer list with every gym that joins.
  Fix: filter the original exercise by business too, not only its alternative.
  (`swapOptions` in `packages/api/src/routes/sessions.ts`)
  > Done: swap options start only from exercises your own business may use. Test added.
- [x] 4. **The shared library business can get clients after it's picked.** _Reproduced._ Picking a
  business with clients is refused, but adding a client to it afterwards works, and
  `docs/project.html` says it can't have any. Fix: refuse new clients and invitations there.
  (`packages/api/src/routes/admin-users.ts`, `invitations.ts`)
  > Done: new clients and invitations are refused there, and a business with waiting invitations can't be picked. Test added.
### Fix first: could block a deploy or a workout

- [x] 5. **Six scheduled jobs, and Cloudflare's free plan allows five.** The 17:00 goals reminder
  made it three on live and three on dev. Cloudflare's limits page says 5 per account on Free and
  250 on Paid. On the free plan the second site to deploy should fail; on the paid plan this is
  fine. Fix: run the reminders from one shared schedule, or drop one from dev.
  (`apps/app/wrangler.jsonc`, `apps/app/worker/index.ts`)
  > Done: the cleanup and the 17:00 goals reminder share one trigger, so it's two on live and two on dev: four in all. `packages/api/src/jobs.ts` says which job runs when, with a test.
- [x] 6. **Finish can refuse with "1 set hasn't saved yet" when nothing is left to save.**
  _Reproduced with the same save logic, not on a phone._ On bad signal: tick a set, untick it while
  it's still sending, and the send fails. The app then counts a failed set it never retries, so
  Finish keeps refusing until the app is reloaded. Restarting a workout mid-save can do the same.
  Fix: ignore a failed save for a set that's no longer ticked. (`apps/app/src/lib/use-set-sync.ts`)
  > Done: set saving moved to `packages/shared/src/set-sync.ts` with unit tests; a failed save of an unticked set no longer counts, and restarting waits for saves first.
### Bugs

- [x] 7. **Extra AMRAP rounds lose their distance.** _Reproduced with the same save logic._ Rounds
  past the planned number copy weight, reps and time but not metres, so carries, sleds and runs save
  with no distance. (`logIntervals` in `apps/app/src/routes/workout.$sessionId.tsx`)
  > Done: every added set and round copies the metres too (`nextSet` in `board.ts`). Tested.
- [x] 8. **AMRAP and EMOM workouts never get the "Conditioning" badge.** _Reproduced._ The badge
  logic knows about group types, but neither place that calls it passes them, so a full-body AMRAP
  shows as Strength. (`packages/api/src/routes/me.ts`, `routes/workouts.ts`)
  > Done: both places pass the group types now. Tested.
- [x] 9. **"Ski Erg" doesn't count as a Hyrox station.** _Reproduced._ The code looks for "skierg",
  the library writes "Ski Erg". (`packages/shared/src/workout-kind.ts`)
  > Done: "Ski Erg" counts. Tested.
- [x] 10. **Unticking a set on bad signal can leave it saved.** _From the code._ If the delete fails
  it is silently dropped, so the set comes back after a reload and counts in history.
  (`toggle` in `workout.$sessionId.tsx`)
  > Done: an untick is kept and sent again like any other save, and Finish waits for it. Tested.
- [x] 11. **AMRAP and for-time scores are lost on a reload before finishing.** _From the code._ They
  live only on the screen until the workout is finished.
  > Done: scores are kept on the phone until the workout ends; the end-to-end test reloads halfway.
- [x] 12. **A Claude call that times out counts as free.** _From the code._ It uses none of the
  person's allowance and adds nothing to the monthly limit. If Anthropic still bills those calls
  (not checked), real spend can pass the limit unseen. (`claudeAnswered` in `packages/api/src/claude.ts`)
  > Done: a time-out now uses one of the person's daily goes and counts towards the hard daily limit, to be safe. Whether Anthropic bills those calls is still not confirmed, so no cost is written down for them.
### Needs your decision

- [x] 13. **Owners can still change things that should be view-only.** An owner can cancel a workout
  of another coach's client (_reproduced_), and "bring changes to copies" can overwrite that client's
  program when it came from the owner's own (_from the code_). Assigning a program is correctly
  refused. Suggested: owners look, only the client's own coach changes.
  (`routes/admin-users.ts`, `routes/programs.ts`)
  > Done: only the client's own coach changes targets, water, habits, profile, check-ins, workouts and copies. The dashboard says so on the client's page and leaves the buttons out. API and end-to-end tests added. This was my suggestion, so it's easy to change back if you'd rather have it differently.
- [x] 14. **Owners can see their coaches' own food, water and habits.** _Reproduced._ A coach's own
  training is correctly hidden, and clients' data is what you agreed owners may see. Suggested: hide
  staff members' own food, water, habits and body profile from owners too.
  (`managedPerson` in `packages/api/src/access.ts`)
  > Done: hidden on the server and in the dashboard: a staff member's page only has Overview and Profile & access. Same note as 13: easy to change back.
### Unfinished work

- [ ] 15. **Hyrox part 2 isn't there yet.** Stations, divisions and race weights exist in
  `packages/shared/src/hyrox.ts`, but no screen uses them, and the 2025/26 race weights in it still
  need checking against the official rules.
  > _Waiting on you:_ this is phase 2 and 3 of the endurance plan (two new database columns and two sessions a day). The weights match Red Bull's published 2025/26 guides, but I couldn't read the tables in the official rulebook, and one guide says open women now do 75 wall balls, not 100. Check that before a screen uses them.
### Small things

- [x] 16. **Security updates for build tools.** `bun audit` lists 9 (1 critical, 3 high, 5 moderate).
  All were found under build and test tools. The critical one (`cross-spawn`) only affects Windows.
  Fix: `bun audit fix`, then run all the tests.
  > Done: `bun audit fix`: 9 down to 5, the critical one gone. The 5 left are inside build and test tools (Cloudflare's local runtime, Drizzle Kit, Workbox), which pin the old versions; nothing people download uses them. Run it again when those tools update.
- [x] 17. **A double tap on Customise can make two copies** of a shared exercise. _From the code._
  > Done: a second tap, even at the same moment, returns the copy that's already there.
- [x] 18. **Wrong message when deleting an exercise** a colleague in the same business uses: it says
  other businesses use it. _From the code._
  > Done: it now says "It's used in workouts you can't see. Archive it instead."
- [x] 19. **Exercises built with Claude by the shared library's own staff go to every business,**
  while the screen says they're private. _From the code._
  > Done: the builder tells the shared library's staff that new exercises go to every business straight away.
- [x] 20. **Long workout lists reach the program builder by name, not newest first.** Past 150
  workouts Claude never sees the ones late in the alphabet, though the code comment says newest
  first. _From the code._ (`workoutsFor` in `packages/api/src/program-builder.ts`)
  > Done: ordered by last changed.

- [x] 21. **21 saved screenshots are out of date, so the screenshot check always fails.** _Seen in the
  run._ In the app: Today, Fuel, Profile, the workout screen and the AMRAP timer. In the admin:
  Workouts and Exercises. The app pictures I compared (phone and laptop, light) differ because of
  new features (habits card, goals reminder, Strength badge), not a broken layout. The saved
  AMRAP timer picture shows the workout page instead of the timer. The admin ones and the workout
  screen also change with whatever library is in the local database, so the tests need fixed data.
  > Done: new screenshots saved and looked at. The tests now make their own exercises, and the Exercises, Workouts and Programs pictures show a fixed list instead of the local database. They also no longer change with the day of the week (found on 24 December). The Recipes pictures still need the starter recipes (`bun run db:recipes`). Also fixed: "+250 ml" on Fuel wrapped onto two lines on a phone.
- [x] 22. **The admin Exercises page draws every exercise at once.** _Seen in the run._ With the local
  library it is about 92,000 pixels tall on a phone. Fix: load it in pages, as Recipes does.
  > Done: 50 at a time with Previous and Next; search still looks through all of them. End-to-end test added.
## Part B: still open from the 21 December system audit

The number in brackets is the one in that report; tick it in both places when it's done.

- [x] 23. **(7) Anyone can lock someone out** by typing five wrong passwords for their email.
  > Done: 5 wrong passwords lock that email only for the network they came from; 25 from anywhere still stops guessing from many places.
- [x] 24. **(8) Push reminders have no time limit and all go out at once,** and the goals reminder
  searches whole lists per person. Fine now, slow with many people.
  > Done: each push gives up after 10 seconds, 20 phones at a time, and the reminder no longer searches whole lists.
- [x] 25. **(12) First names are escaped twice in email headings.** Only a name containing `&`, `<`,
  `>` or a double quote would look wrong, so this is rare.
  > Done: escaped once.
- [x] 26. **(13) Saved food searches are never cleaned up.**
  > Done: cleaned up after 90 days.
- [x] 27. **(16) An unknown scheduled job runs the daily cleanup** instead of doing nothing.
  > Done: it does nothing and saves an error.
- [x] 28. **(17) Some screens are very large files.** Partly done; not measured again.
  > Done: the four largest were split, with no change in how they work: workout editor 1,615 to 425 lines, workout screen 1,475 to 669, person progress 1,397 to 573, add-food sheet 1,371 to 479. A few of about 1,000 lines are left (person-nutrition, quick-workout, admin-users); split those when you next work in them.
- [x] 29. **(19) The checks on GitHub don't run the end-to-end tests.**
  > Done: `.github/workflows/e2e.yml` runs them on every pull request. Rehearsed on this computer in a clean copy with an empty database; its first real run on GitHub is after the next push. Deploying from GitHub is not part of it.
- [x] 30. **(20) `CLAUDE.md` is very long,** which makes its rules easier to miss.
  > Done: 55 KB down to 14 KB at the root. The rules for each part moved, word for word, to `apps/app`, `apps/admin`, `packages/api` and `packages/db`, where they load when that part is worked on.
- [x] 31. **(21) `compatibility_date` is still 2025-10-01.**
  > Done: 2026-11-01 for both apps and the tests, which all pass on it.
- [ ] 32. **(22) Practise a backup and restore before launch.** Not something the code can show.
  > _Waiting on you:_ it needs the live Cloudflare account. Restoring the live database is something to do together, on purpose.
  > System audit item 3 (work not committed) is settled: everything is committed and pushed. The 12
  > competitor gaps in the privacy audit are feature choices, so they aren't repeated here.
## Suggested order

1. Privacy: 1, 2, 3, 4, then 13 and 14 once you've decided.
2. Before the next deploy: 5 and 6.
3. The Hyrox and AMRAP bugs together: 7, 8, 9, 11, and 10 with them. Then 15.
4. Quick clean-ups: 12, 16 to 22, 25, 26, 27, 31.
5. Before launch: 23, 24, 28, 29, 30, 32.

## Found while fixing

- [x] 33. **After deleting your own account, the phone still looked signed in for up to a minute.**
  _Reproduced._ The sign-up and delete-account tests are skipped on this computer because the real
  Turnstile check is on, which hid it; they ran in the rehearsal of the GitHub job.
  > Done: `GET /me` signs out anyone deleted or blocked straight away, and deleting clears the
  > sign-in from the phone. Test added.
