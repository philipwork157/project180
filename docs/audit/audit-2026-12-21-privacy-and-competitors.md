# Project 180: data privacy audit and competitor gaps

Dec 21, 2026 · @Philip Work

**How to read this:** every finding has a checkbox. A ticked box `[x]` means it is fixed or decided, with a short note on what changed. The competitor gaps are features to choose from, not bugs; they stay open until one is built.

## Summary

The core isolation is solid. Every staff route sits behind `requireUser` + `requireAdmin`, platform routes behind `requirePlatform`, every person lookup goes through `managedPerson` / `coachedPerson` (404 when not yours), library reads go through `visibleTo` / `inMyBusiness`, and the client’s own food, water, habits, meals, favourites and sessions all filter on `userId = me`. I found **no route where an owner or coach can read another business’s people, training, food or chats directly.**

The real risks are narrower: one leak that the new shared exercise library opens up right now, a couple of places that look up rows by id without a scope, and some messages that confirm whether an email is someone else’s client. Fix 1 and 2 first.

Reviewed from the working copy on 21 Dec, which includes the shared exercise library changes in progress. No code was changed.

## Leaks and risks, most serious first

- [x] **1. HIGH: “Where is this used” shows other businesses’ workouts (shared library)**

`packages/api/src/routes/exercises.ts:113` (`usageOf`), used by `GET /exercises/:id/usage` (line 271) and the permanent-delete message.

It lists every workout that uses the exercise, with no business or owner filter, and counts every logged set and session. Before the shared library this only reached your own business. Now every business can see the shared starter exercises, so a coach at Gym A who opens usage on “Barbell squat” gets the names and ids of workouts built by coaches at Gym B, C, D, including clients’ personal copies (often named after the client).

**Fix:** pass `user` into `usageOf` and filter the workout list with `visibleTo(workouts, user, 'any')`; count sets and sessions only for `coachedUsers(user)`. For the permanent-delete check on a shared exercise, keep the global count but only return a number, never names. Add a two-business test in `businesses.test.ts`. (I’ve flagged this to the shared library thread too.)

The same goes for coaches inside one business: today it also shows another coach’s private workouts by name, which breaks your “workouts and programs are private” rule.

> Done: `usageOf` now lists only workouts the asker may see (`visibleTo`) and counts sets and sessions only for the people they coach (`coachedUsers`); a shared exercise used by other businesses gives a count-only 409, never names. Verified 21 Dec in `packages/api/src/routes/exercises.ts`.

- [x] **2. MEDIUM: Logging a set accepts any exercise id from any business**

`packages/api/src/routes/sessions.ts:729-733` (`PUT /sessions/:id/sets`).

The exercise is looked up with only `eq(exercises.id, input.exerciseId)`. Any signed-in person can log a set against another business’s private exercise and the session detail (`sessionDetail`, sessions.ts:349) then returns its name and photo. Someone could walk the ids and read every gym’s custom exercise list.

**Fix:** require the exercise to be in the session (`sessionExercises` for this session) or at least inside `exerciseScope(exercises.businessId, user)`; answer 404 otherwise.

> Done: `PUT /sessions/:id/sets` only accepts an exercise in this workout or inside `exerciseScope` (the shared library and the business's own), otherwise 404. Verified 21 Dec in `routes/sessions.ts`.

- [x] **3. MEDIUM: Changing the starter business exposes a whole business**

`packages/api/src/routes/platform.ts:462` (`PUT /platform/starter`).

The platform admin can pick any business as the starter. Once picked, its exercises are read live by every business, its recipes and programs by everyone training on their own, and (shared library) its exercise photos too. Picking a real gym by mistake publishes its whole library at once, and its staff can then edit what everyone sees.

**Fix:** only allow a business flagged as a library business (no clients, e.g. `businesses.is_library = 1`), refuse one that has members, and ask for the business name typed to confirm.

> Done: `PUT /platform/starter` refuses a business that has clients, and refuses switching away once other businesses build with the current library. Verified 21 Dec in `routes/platform.ts`.

- [x] **4. MEDIUM: Owners can read coach-to-client chats, food, habits and water, but not programs**

`packages/api/src/routes/admin-chat.ts:11`, `routes/food.ts:815-850`, `routes/habits.ts:455-480`, `routes/water.ts:153-168`, `routes/admin-users.ts` profile (line \~649) all use `managedPerson`, so an owner can open any client in the business and read (and post into) their chat with another coach.

This stays inside one business, so it is not a cross-business leak, but it is inconsistent with your rule that owners don’t see other coaches’ coaching (programs, check-ins and history use `coachedPerson`). **Decide which you want:** if chats and food are coaching, switch these to `coachedPerson`; if gym owners should oversee them, keep it and say so in the privacy policy and to coaches.

> Decided: owners oversee their business. With Philip's agreement owners now see every client in their business (`coachedUsers` / `canCoach` widened on the shared library thread), so chats, food, habits, water and programs are consistent. The privacy policy already says your coach _and their business_ see your training, food and messages.

- [x] **5. LOW-MEDIUM: Error messages confirm someone is another coach’s client**

- `routes/invitations.ts:250`: “That person can’t be invited: they already have a coach.”
- `routes/admin-users.ts:560`: “That email already has an account.”

A coach at a rival gym can type a known client’s email and learn whether that person trains with someone else (30 tries an hour). **Fix:** answer the same as a successful invite (“Invitation sent”) and simply never deliver it, or one neutral message for every case.

> Done: the invite route already answered like a sent invitation. Add client (via link) now does the same for any account outside the business: it makes an invitation that only someone on their own can see or accept, and resending it to someone with a coach answers the same and sends nothing. Test: `records.test.ts` “adding another gym’s client looks like any invitation”.

- [x] **6. LOW: Session cookie cache keeps old business and role for a minute**

`packages/api/src/auth.ts:51` with `SESSION_CACHE_SECONDS=60`; `Me.businessId`, `role` and `coachId` come from the cookie (`users.ts:36`).

After an owner hands a client to another coach, or removes a coach’s access, the old coach keeps access for up to 60 seconds. Blocking already deletes sessions, so this mainly affects coach changes. **Fix:** in `managedPerson` / `coachedPerson` the person row is already fresh; also read the caller’s own `coach_id`/`business_id`/`role` from the database for writes, or bypass the cache on admin routes.

> Done: the dashboard (`appKind === 'admin'`) now always reads the session from the database (`disableCookieCache` in `requireUser`), so a coach change or removal takes effect at once. The phone app keeps the 60-second cache; it only shows a person their own data.

- [x] **7. LOW: Uploaded photos are public to anyone with the link**

`packages/api/src/media.ts:59` serves `uploads/...` without sign-in. Keys have a random UUID, so they can’t be guessed, and today only exercise and recipe photos are stored, which is fine. Deleted exercises’ old photos stay reachable if someone kept the URL.

**Rule for later:** never store progress photos, body photos or check-in attachments through this route. When you add progress photos (see gaps below), serve them through a signed-in route that checks `coachedPerson`, or with short-lived signed URLs.

> Done (rule): added to CLAUDE.md that progress photos, body photos and check-in attachments must never go through the public `uploads/` media route; they need a signed-in route checked with `coachedPerson` or short-lived signed URLs.

- [x] **8. LOW: Program and workout delete counts include other people**

`packages/api/src/purge.ts:64` and `:77`: `programImpact` returns the names of everyone active on a program, and `purgeWorkout` deletes sessions of everyone who did that workout. Only the creator reaches these, so it stays in their own business, but names should be limited to `coachedUsers(user)`.

> Done: `programImpact` only names people the asker coaches (`coachedUsers`); everyone else is still counted in the history numbers.

### What’s already good

- Coaches are checked to be in the same business on every assignment (`assertCoach`, `pickCoach`).
- Platform routes never return training, food or chats; the platform admin is refused on every gym route.
- Invitations are scoped by business and by coach; accept links are hashed tokens.
- Exercise and recipe edits check the creator or same-business owner; shared exercises can only be changed by the library business.
- The swap suggestions on shared exercises are now limited to shared exercises (in progress, looks right).
- There is a two-business privacy test file. It should grow with items 1, 2 and 5.

## What the other apps have that Project 180 doesn’t, ranked

Project 180 already covers programs and workouts, client copies, check-ins, chat, food logging with photo and barcode, recipes, habits, water, steps, push reminders, invitations and a Claude workout builder. Those are on par with Trainerize and Everfit. The gaps:

- [ ] 1. **Payments and packages** (Trainerize, Everfit, TrainHeroic). Coaches sell monthly plans, take card payments, and access stops when payment stops. Without this, coaches run billing outside the app, which is the biggest reason they’d pick a competitor. For South Africa look at Paystack or Stripe.
- [ ] 2. **Progress photos and body measurements** (Trainerize, Everfit). Front, side, back photos side by side over time, plus tape measurements. Clients expect this in every coaching app. Must be private storage (see risk 7).
- [ ] 3. **Wearable and health app sync** (all four; TrainingPeaks is built on it). Apple Health, Google Health Connect, Garmin, Fitbit for steps, weight, sleep, heart rate and workouts. Today steps and weight are typed in.
- [ ] 4. **Automations** (Trainerize Autoflow, Everfit Autoflow). Scheduled messages, tasks and program starts on a timeline from a client’s start date, plus automatic nudges when someone misses workouts or food logs.
- [ ] 5. **Forms and onboarding questionnaires** (Everfit, Trainerize). Custom intake forms, PAR-Q and waivers, and custom check-in questions per coach.
- [ ] 6. **Coach-uploaded exercise videos** (all four). Coaches film their own demos. Project 180 searches YouTube; that’s fine as a fallback but coaches want their own.
- [ ] 7. **Native app and branding** (Trainerize, Everfit custom branded app). The PWA works, but iPhone push needs Add to Home Screen, which loses clients. A store app (even a wrapper) and a business logo and colour in the app would help.
- [ ] 8. **Groups and community** (Trainerize groups, TrainHeroic teams and leaderboards). Group chat, challenges and team programming for gyms and bootcamps.
- [ ] 9. **Meal plans** (Trainerize, Everfit). Coaches assign a weekly meal plan from recipes, not just targets.
- [ ] 10. **Selling programs to the public** (TrainHeroic marketplace, TrainingPeaks training plans). One-off program sales to people on their own, which fits your existing starter-program flow.
- [ ] 11. **Performance analytics for endurance** (TrainingPeaks). Training load, fitness and fatigue charts, structured workouts pushed to a watch. Only worth it if you go after runners and triathletes.
- [ ] 12. **Booking and video calls** (Trainerize with ABC, Everfit). Session booking and built-in calls; most small coaches use Calendly and Zoom, so lowest priority.

## What to update, in order

1. Scope `usageOf` (risk 1) before the shared library ships.
2. Scope the exercise check in `PUT /sessions/:id/sets` (risk 2).
3. Lock the starter-business picker to a dedicated library business (risk 3).
4. Decide whether owners may read other coaches’ chats and food (risk 4).
5. Make the invite and add-client messages neutral (risk 5).
6. Add two-business tests for each of the above.
7. Then features: payments, progress photos with private storage, wearable sync, automations.

## Sources

- [Trainerize vs Everfit (Trainerize)](https://www.trainerize.com/blog/trainerize-vs-everfit-personal-trainers/)
- [Trainerize vs TrueCoach vs Everfit 2026](https://www.trainerize.com/blog/trainerize-vs-truecoach-vs-everfit-online-coaches/)
- [Everfit vs Trainerize vs TrueCoach (Everfit)](https://blog.everfit.io/everfit-vs-trainerize-vs-truecoach)
- [TrainingPeaks coach features](https://trainingpeaks.com/coach-features)
- [TrainingPeaks feature updates](https://www.trainingpeaks.com/coach-blog/trainingpeaks-feature-updates/)
- [TrainHeroic (Garmin wiki)](https://wiki.garminrumors.com/TrainHeroic)
