# Project 180

A private fitness tracker for two: a phone app (installable PWA) for logging every set, and a separate admin dashboard for building exercises, workouts and programs. Runs on Cloudflare: two Workers sharing one D1 database.

## First-time setup

You need [Bun](https://bun.sh) (`curl -fsSL https://bun.sh/install | bash`).

```bash
bun install                 # packages + git hooks
bun run db:generate         # writes SQL migrations from the schema
bun run db:migrate          # creates the local D1 database
bun run format              # tidy formatting once
bun run check               # lint + typecheck + tests
bun run dev                 # app http://localhost:4180 · admin http://localhost:4181
```

Create your admin account(s) with `bun run admin:create` (it asks for name, email and a hidden password, and can add several in one go). There is no sign-up page: everyone else is added in the admin under **Users → Add person**, and signs in to the app with the email and temporary password you give them.

The local database lives in `.wrangler/state` at the repo root. Locally the phone app runs the API and database; the admin dev server forwards `/api` to it, so start them together with `bun run dev`.

Each app has a `.dev.vars` with local secrets (already created, not committed). See `.dev.vars.example` in each app. The admin finds the phone app (for exercise photos and the "Open the phone app" link) through `VITE_APP_URL` in its `.env.*` files; the phone app never links to the admin.

To try it on your phone, run `bun run dev -- --host` and open your Mac's IP on port 4180 on the same Wi-Fi. Installing to the home screen needs HTTPS, so use the deployed site for that.

## Everyday commands

| Command               | What it does                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------- |
| `bun run dev`         | App + API + local database, with hot reload                                              |
| `bun run check`       | Biome lint, TypeScript, unit and API tests                                               |
| `bun run test`        | Unit tests (shared) and API tests (Workers runtime + D1)                                 |
| `bun run e2e`         | Playwright: the phone app, then the dashboard (`bunx playwright install chromium` first) |
| `bun run format`      | Format and fix with Biome                                                                |
| `bun run db:generate` | New migration after changing `packages/db/src/schema`                                    |
| `bun run db:migrate`  | Apply migrations locally                                                                 |

## Accounts, coaches and clients

Nobody can register themselves. Staff are created from the command line, straight into the database:

```bash
bun run admin:create         # local database
bun run admin:create:dev     # Cloudflare dev (dev.project180.co.za)
bun run admin:create:live    # live (project180.co.za)
```

It asks for a name, an email, **owner or coach**, and a password (typed hidden, hashed on your machine; only the hash is sent). Running it again for an existing email updates their role and password and signs them out everywhere.

| Role       | Sees                                                                                            | Can                                                                                                    |
| ---------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Owner**  | every coach and client, and every exercise, workout and program                                 | add coaches and clients, pick or change anyone's coach, edit anything in the library                   |
| **Coach**  | themselves and the clients they added; every exercise; only the workouts and programs they made | add clients (they become theirs), build workouts and programs, assign and edit their clients' programs |
| **Client** | themselves and the program assigned to them                                                     | train; never sees the library, can't pick a program themselves                                         |

This follows how coaching platforms such as Everfit and Trainerize split admins (see all clients) from trainers (see their own).

## Signing in, staying signed in and activity

**Temporary passwords.** The password you type when adding someone (or when you reset one with the key button) is temporary. The first time they sign in, the app asks them to choose their own (typed twice, not the temporary one), and nothing else works until they do; other devices still on the temporary password are signed out. A reset also signs them out everywhere straight away. Passwords made with `admin:create` are not temporary. A temporary password stops working after 7 days (the client is told to ask their coach for a new one), and the dashboard shows who has an expired one.

**How long people stay signed in.** Sign-ins are sliding: the app keeps you signed in for **30 days** after you last used it, the admin for **7 days** (`SESSION_DAYS` in each app's `wrangler.jsonc`). Using it renews the clock, so someone who opens the app weekly never has to sign in again. The app and admin cookies are separate: signing out of one doesn't sign you out of the other.

**Wrong passwords.** After 5 wrong passwords for one email within 15 minutes, that email is paused for 15 minutes (the screen says how long). One network address gets 20 tries in the same window. A right password resets the email's count.

**Activity.** Every person's card shows a green dot when they've used the app in the last 5 minutes, otherwise when they were last seen; how many days and how long they had the app open in the last 7 days (the app reports time while it's on screen, about once a minute); and the devices they're signed in on, each with a sign-out button, plus **Sign out of all devices**. Sort the list by **Last seen** to spot who has gone quiet. The welcome email tells clients this is recorded (POPIA).

**The library is for staff.** There's no "who can see it" setting: exercises are shared by all coaches, while a workout or program is seen only by the coach who made it and the owners. Clients see nothing in the library; they get their program (and its workouts) when a coach assigns it.

**Programs are copied when assigned.** Each person gets their own copy of the program and its workouts, so their coach can change it ("make Sam's squats lighter") without touching the library or anyone else. Edit it from the person's card: **Edit Sam's version**. Library lists never show these copies. Removing or deleting a person's program also removes their copy; archiving keeps it.

**Sessions keep what was prescribed.** When a workout starts, its targets (sets, reps, rest, groups) are saved with the session, so history shows what was asked even if the workout changes later.

**Reps set by set, and bodyweight.** In the workout builder, "Set by set" next to Reps lets you prescribe each set (12, 10, 10, 8) instead of a range; the app pre-fills each set with its own target. The **Bodyweight** tag under an exercise's name means clients log reps only, no weight, for that workout.

**Supersets, circuits and intervals.** In the workout builder, "Link with next" joins exercises into a block with rounds and rest (superset or circuit) or work/rest seconds (intervals, e.g. Tabata 8 × 20s/10s). In the app, a block shows as one card; rest starts after the whole round, and interval blocks have a full-screen timer that logs the sets when it finishes.

## Email (Amazon SES)

The API sends email with the AWS SDK (`@aws-sdk/client-sesv2`, in `packages/api/src/email.ts`): the welcome email with sign-in details from the new-client wizard, and a temporary password when a coach resets one.

- **Local and tests:** without AWS keys nothing is sent; the email is printed in the terminal.
- **Cloudflare dev:** `EMAIL_REDIRECT_TO` (in `env.dev` of both `wrangler.jsonc` files) sends **every** email to philipwork157@gmail.com instead, with "[DEV for real@person]" in the subject and a banner, so testing never emails real clients.
- **Live:** sends to the real person. Remove nothing; just don't set `EMAIL_REDIRECT_TO`.

To switch it on, verify the sender domain (`project180.co.za`) in SES in `af-south-1` (Cape Town), create an IAM user that may only `ses:SendEmail`, then for each Worker:

```bash
cd apps/app   && bunx wrangler secret put AWS_ACCESS_KEY_ID --env dev && bunx wrangler secret put AWS_SECRET_ACCESS_KEY --env dev
cd ../admin   && bunx wrangler secret put AWS_ACCESS_KEY_ID --env dev && bunx wrangler secret put AWS_SECRET_ACCESS_KEY --env dev
```

(Drop `--env dev` for live.) New SES accounts start in the sandbox and can only send to verified addresses, which is fine for dev since everything goes to the one developer address; request production access before going live.

## Starter library

`bun run db:seed` fills the library with about 660 exercises (each with a form cue and search words, so "hamstrings" or "pelvic floor" finds them) and 19 workouts, owned by the first owner: about 490 strength, 120 mobility (warm-ups, stretches, yoga, foam rolling) and 50 cardio. It covers bodybuilding staples, machines and cables, kettlebells, bands, TRX, Pilates, plyometrics, rehab and seniors, pregnancy and postnatal, and pelvic floor and deep core. The lists live in `packages/db/seed/exercises*.ts`. About 220 of them come with start and finish photos from [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (public domain), each matched and checked by hand; clients tap the photo on the workout screen to see them larger with the form cue. See "Exercise photos" in CLAUDE.md before adding more. Running it again also adds search words to exercises that don't have any yet. Create your account first. It is safe to run again: anything that already exists by name is skipped and nothing you've edited is changed. Use `bun run db:seed:remote` for the live database. Edit the lists in `packages/db/seed/`. It adds no programs: build those in the admin. Use `bun run db:seed:dev` for the Cloudflare dev database.

## Starting over (wipe everything but the exercises)

`bun run db:reset -- --confirm-reset` deletes every account except the platform admin, every business, everyone's training, food, habits, chats and notifications, the library's workouts, programs and recipes, the Claude call log, the caches and the logs. Site settings stay, and photos in R2 are never touched. Add `--delete-platform-admin` to delete your platform admin account too. Before deleting, it saves a full backup to `backups/` and the exercises to `packages/db/seed/snapshots/`, and it makes you type the database name.

Always do it locally first, then dev, then live:

```bash
bun run db:reset -- --confirm-reset                                     # 1. wipe (:dev / :live for the others)
bun run admin:create                                                    # 2. platform admin if deleted, then yourself as business admin of e.g. "Project 180"
bun run db:restore -- --business "Project 180" --exercises-only         # 3. exercises back; that business becomes the starter library
```

Then everyone signs up again: business admins on the admin sign-up page (they add their coaches, and coaches add their clients), and users on their own in the app. `--keep-library` gives the old, partial reset that keeps the starter library business and its staff.

## Exercise photos and videos

About 220 exercises come with stock photos (public domain). For the rest, open an exercise in the admin and use **Add photos** (a start and an optional finish photo, shrunk before upload) and/or paste a **Video link**. Clients tap the photo on the workout screen to see the photos, the video button and the form cue.

Uploads are stored in Cloudflare R2. Locally this just works. Before the first deploy, create the buckets once:

```bash
bunx wrangler r2 bucket create project180-media-dev
bunx wrangler r2 bucket create project180-media
```

### How-to videos (YouTube search inside the app)

Clients can tap **Show how-to videos** on any exercise and watch YouTube results inside the app; coaches pick a video for an exercise in the admin (it then plays first, marked as the coach's). Searching needs a free YouTube Data API key; without one, the app just opens YouTube.

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project, enable **YouTube Data API v3**, and create an **API key** (restrict it to that API).
2. Add it as a secret to both apps (and `--env dev` for the dev site): `bunx wrangler secret put YOUTUBE_API_KEY`. Locally, put `YOUTUBE_API_KEY=…` in `apps/app/.dev.vars`.

Results are cached per exercise for 30 days and shared by everyone, so the free quota (about 100 searches a day) is plenty.

### Food log and photo estimates

Clients log what they eat on the **Fuel** tab: typed in, re-added from Recent, or from a photo of a meal or a nutrition label. Coaches set daily calories and protein (carbs and fat optional) on a client's progress page, where they also see the last 7 days.

Photos are read by the Claude API and never stored: the phone shrinks the photo, the Worker sends it to Claude, and the person checks the estimate before anything is saved. Each person gets 20 photos a day. Without a key the photo button is hidden and typing still works.

1. Create an API key at [console.anthropic.com](https://console.anthropic.com/), add some credit and set a monthly spend limit.
2. Add it to both apps (and `--env dev` for the dev site): `bunx wrangler secret put ANTHROPIC_API_KEY`, run in `apps/app` and again in `apps/admin`. The phone app reads photos with it; the admin only uses it to show Settings > Food photos as set up. Locally, put `ANTHROPIC_API_KEY=…` in `apps/app/.dev.vars`.
3. Optional: `FOOD_MODEL` picks the model (default `claude-sonnet-5-5`, in `packages/api/src/food-photo.ts`).

**Barcodes.** Clients can also scan a product's barcode (or type its number). The phone reads it with `barcode-detector` (ZXing in WebAssembly, served from our own site, so it works on iPhones too), and the server looks it up and keeps a copy in `food_products`, so each barcode is fetched once.

- Providers live in `packages/api/src/barcode/`, one file each. `FOOD_BARCODE_PROVIDERS` (wrangler vars) lists which to try, in order: `openfoodfacts` (default, free, no key) and `usda` (needs `USDA_API_KEY`, mostly American products). To add another source, write a `BarcodeProvider` like `open-food-facts.ts` and add it to `PROVIDERS` in `barcode/index.ts`.
- Open Food Facts data is under the ODbL: the app shows the credit under the numbers, and their products stay in their own table. They ask apps to send a contact (`FOOD_LOOKUP_CONTACT`, default hello@project180.co.za) and to test against their staging server (`OPEN_FOOD_FACTS_URL`).
- Keep `zxing-wasm` pinned to the exact version `barcode-detector` depends on (both in `apps/app/package.json`).

### Build with Claude (workouts)

On **Workouts**, staff can tap **Build with Claude**, describe a workout ("45 min upper body, dumbbells only, beginner") and get a **new** workout made from the exercise library, which they then check and change in the normal editor.

- It only ever creates: `POST /api/workout-builder` (`packages/api/src/routes/workout-builder.ts`) reads the library and calls the same `createWorkout` as the New workout button. It never updates or deletes, never adds exercises and never touches programs. `packages/api/test/workout-builder.test.ts` checks that existing workouts, their rows and the exercises are unchanged.
- Claude may only use exercise ids from the library; anything else is dropped, and exercises it wanted but you don't have are listed, not added. The prompt is saved in the workout's description.
- Uses the same `ANTHROPIC_API_KEY` (set it on the admin Worker too). `WORKOUT_MODEL` picks the model (default `claude-sonnet-5-5`, about US$0.04 a workout with the full library). Owners switch it on or off in **Settings > Build with Claude**.

## Cloudflare dev environment

A full copy of the app on Cloudflare for testing, with its own Workers and its own database, so nothing you try there touches real data:

|           | Dev                                                         | Live                                                |
| --------- | ----------------------------------------------------------- | --------------------------------------------------- |
| Phone app | `project180-app-dev` → https://dev.project180.co.za         | `project180-app` → https://project180.co.za         |
| Admin     | `project180-admin-dev` → https://admin-dev.project180.co.za | `project180-admin` → https://admin.project180.co.za |
| Database  | `project180-db-dev`                                         | `project180-db`                                     |

The addresses are Cloudflare custom domains (`routes` in `apps/*/wrangler.jsonc`): `project180.co.za` must be a zone in the same Cloudflare account (its nameservers pointed at Cloudflare). Wrangler creates the DNS records and certificates on deploy, and stops if a record with the same name already exists, so delete any old `dev`, `admin-dev` (or, for live, root and `admin`) records first. Each address is set in `routes` and `vars.BETTER_AUTH_URL`; the phone app's address is also in the admin's `.env.dev` / `.env.production` (the phone app never links to the admin).

**One-time setup**

```bash
bunx wrangler login                                   # opens the browser; sign in to Cloudflare
cd apps/app
bunx wrangler d1 create project180-db-dev             # paste the database_id into env.dev in BOTH apps' wrangler.jsonc
cd ../..
bun run db:migrate:dev                                # creates the tables
openssl rand -base64 32                               # copy this secret
cd apps/app   && bunx wrangler secret put BETTER_AUTH_SECRET --env dev   # paste it
cd ../admin   && bunx wrangler secret put BETTER_AUTH_SECRET --env dev   # paste the same one
cd ../..
```

**Deploy** (every time):

```bash
bun run deploy:dev        # applies new migrations to the dev database, then builds and deploys both Workers
```

**First use:** `bun run admin:create:dev` to create the admins, then `bun run db:seed:dev` to add the starter library. Sign in at https://admin-dev.project180.co.za and add everyone else under Users. New migrations are applied by `deploy:dev` before the Workers ship.

How it works: `vite build --mode dev` loads `apps/*/.env.dev`, whose `CLOUDFLARE_ENV=dev` makes the Cloudflare Vite plugin build the `env.dev` section of `wrangler.jsonc` (its Worker name, database and vars). `wrangler deploy` then ships exactly that build, so it needs no `--env`. The commands that talk to Cloudflare directly (`d1 create`, `migrations apply`, `secret put`) do take `--env dev`.

## Deploying to Cloudflare

Two Workers, `project180-app` and `project180-admin`, both bound to the same D1 database.

```bash
cd apps/app
bunx wrangler login
bunx wrangler d1 create project180-db       # paste the id into BOTH apps' wrangler.jsonc
bun run db:migrate:remote
bunx wrangler secret put BETTER_AUTH_SECRET                    # a long random string
cd ../admin && bunx wrangler secret put BETTER_AUTH_SECRET     # the same string
```

The live addresses (project180.co.za and admin.project180.co.za) are already set in `wrangler.jsonc` and `.env.production`. Finally: `bun run build && bun run deploy` from the root (it applies new migrations to the live database first).

Every push runs `bun run check` on GitHub (`.github/workflows/check.yml`).

The Workers Paid plan ($5/month) is recommended: password hashing can exceed the free plan's CPU limit per request.

## Going live

`bun run deploy` first runs `scripts/check-live.ts`, which refuses to deploy while the live database id is the placeholder, the two apps point at different databases, or either Worker has no `BETTER_AUTH_SECRET`. It warns (but still deploys) when email or push keys are missing.

Before the first real client:

1. **Workers Paid plan** ($5/month) on the Cloudflare account. The free plan allows 50 database queries per request and 100,000 rows written a day; when a daily limit is hit, every query fails until midnight UTC.
2. **Live database:** `cd apps/app && bunx wrangler d1 create project180-db`, paste the id into `database_id` in **both** `apps/app/wrangler.jsonc` and `apps/admin/wrangler.jsonc`.
3. **Photo storage:** `bunx wrangler r2 bucket create project180-media`.
4. **Secrets, on both Workers** (run each in `apps/app` and again in `apps/admin`, same values):
   - `bunx wrangler secret put BETTER_AUTH_SECRET` (a long random string)
   - `bunx wrangler secret put AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` (Amazon SES, sending from a verified `hello@project180.co.za`)
   - `bunx wrangler secret put VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (see Push notifications; the same pair as you'll keep for good)
   - Optional, phone app only: `YOUTUBE_API_KEY`
   - Optional: `ANTHROPIC_API_KEY` (food photo estimates; both apps, so the admin shows it as set up)
5. **Deploy:** `bun run build && bun run deploy` from the root.
6. **First owner:** `bun run admin:create:live`.
7. **Check:** in the live admin, Settings > Email shows "live" and sends a test; open both sites with the browser console open and look for Content-Security-Policy errors.
8. **Backups:** D1 keeps 30 days of point-in-time recovery on the paid plan. Do one practice restore on the dev database (`bunx wrangler d1 time-travel restore project180-db-dev --timestamp=...`) so the steps are known before they're needed.

## Running the live site

- **Daily cleanup:** the phone app Worker runs `runDailyCleanup` at 02:00 UTC (`triggers` in `apps/app/wrangler.jsonc`): expired sign-ins and wrong-password counters are removed, and workouts left in progress for over a day are closed as abandoned. Its result is in the Worker's logs as `[cleanup]`.
- **Rate limits:** every API call is limited per person (300 a minute) and sending chat messages or coach feedback to 20 a minute (`ratelimits` in both `wrangler.jsonc`). Counts are approximate and per Cloudflare location; they stop floods, not normal use. Locally and in tests there is no limit.
- **Sign-in cache:** `SESSION_CACHE_SECONDS` (60) lets the API trust the signed session cookie for a minute instead of reading the database on every call. The trade-off: signing someone out, resetting their password or deleting them takes up to a minute to bite.
- **Uptime:** `GET /api/health` answers 200 only when the Worker and the database both work, 503 otherwise. Point an uptime monitor at `https://project180.co.za/api/health` and `https://admin.project180.co.za/api/health` (any service that emails you on a non-200; every few minutes is plenty).
- **Errors:** both Workers have Workers Logs on (`observability`), kept 7 days on the paid plan. Errors are logged with a `[area]` prefix.
- **Database backups:** D1 Time Travel keeps every minute of the last 30 days (paid plan), always on. To restore: `bunx wrangler d1 time-travel restore project180-db --timestamp=<RFC3339 or unix time>`; it prints a bookmark to undo the restore. Practise once on `project180-db-dev`.
- **Photos:** coach-uploaded photos in R2 have no automatic backup. They can be uploaded again if lost; if that ever matters, copy the bucket now and then (R2's S3 API with `rclone`).

## Push notifications

Clients can turn on notifications under Profile in the phone app. They then hear about a new or changed program even when the app is closed; the bell inside the app shows the same news either way.

- **Android (Chrome):** works in the browser and in the installed app.
- **iPhone / iPad:** iOS 16.4 or later, and only from the app added to the Home Screen (Share, then "Add to Home Screen"). Safari itself can't.
- Nothing is pushed until a key pair is set. Make one pair, once, and give the same pair to both Workers (the admin sends the pushes when a coach assigns a program):

```bash
bunx web-push generate-vapid-keys
cd apps/app   && bunx wrangler secret put VAPID_PUBLIC_KEY --env dev && bunx wrangler secret put VAPID_PRIVATE_KEY --env dev
cd ../admin   && bunx wrangler secret put VAPID_PUBLIC_KEY --env dev && bunx wrangler secret put VAPID_PRIVATE_KEY --env dev
```

Leave out `--env dev` for the live site. Keep the pair: changing it signs every phone out of notifications. Locally, put the pair in both `.dev.vars` files, but note the dev server has no service worker, so test on the deployed dev site.

## Layout

```
apps/app            Phone PWA (port 4180): today, calendar, workouts, progress, profile
apps/admin          Admin dashboard (port 4181): exercises, workouts, programs, users
  */worker/index.ts each app's Worker mounts the shared API at /api
packages/api        Hono API + Better Auth (tests run in the Workers runtime)
packages/client     Browser helpers both apps share: API calls, auth client, queries, theme
packages/db         Drizzle schema for all 13 tables, migrations in drizzle/
packages/shared     Enums, Zod validators, calendar and stats logic (+ tests)
packages/ui         Design tokens (light/dark) and components
packages/config     Shared TypeScript config
```

## Conventions

- Auto-increment integer ids. Sessions, sets and check-ins also carry a `client_uuid` for offline sync.
- Every query on personal data filters by the signed-in user; private items answer 404 to others.
- Library rows are archived, never deleted.
- Colours, type and spacing come from `packages/ui/src/tokens.css`, which mirrors the Project 180 design system.
