// "Build with Claude" for programs: a coach describes a program, Claude lays it out over the
// weeks using workouts already in the library and, where nothing fits, new workouts built from
// the exercise library. The server turns that into a normal new program.
//
// Safety by construction: this file only reads the library and inserts new rows (createWorkout,
// createProgram). It never updates or deletes anything that was there before; if a build fails
// half-way, only the rows it just made are removed again. Library workouts Claude picks are
// copied into new workouts for this program, so editing the new program (or its workouts) never
// changes another program. Editing stays in the program editor.
import { type Db, exercises, programs, workoutExercises, workouts } from '@project180/db'
import {
  type Me,
  type ProgramBuildResult,
  type ProgramDayInput,
  programInput,
  WORKOUT_SECTIONS,
  type WorkoutSection,
  workoutInput,
} from '@project180/shared'
import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { chunk, inChunks, runAll } from './batch'
import { askClaude } from './claude'
import type { ClaudeMeter } from './claude-calls'
import type { Bindings } from './env'
import { libraryOnly, visibleTo } from './library'
import { createProgram, programDetail } from './routes/programs'
import { assertExercisesUsable, createWorkout, detail } from './routes/workouts'
import {
  EXERCISE_SCHEMA,
  GROUP_SCHEMA,
  int,
  type LibraryExercise,
  libraryFor,
  libraryText,
  toWorkoutInput,
  workoutReply,
} from './workout-builder'

const TIMEOUT_MS = 170_000
export const MAX_WEEKS = 16
const MAX_NEW_WORKOUTS = 8
/** Room for a full day: mobility, main work, abs, cardio and a cool-down. */
const MAX_EXERCISES_PER_WORKOUT = 16
/** How many library workouts Claude is shown (last changed first). */
const MAX_LISTED_WORKOUTS = 150

const INSTRUCTIONS = `You are a strength and conditioning coach building one multi-week training program for a coaching app in South Africa. The coach describes what they want; you lay it out over the weeks. Always deliver a complete, ready-to-use program, even from a short request like "a basic 4 week program": fill in whatever the coach leaves out (days per week, split, level, sets, reps, rest) with sensible defaults instead of leaving gaps.

You are given two lists:
1. The coach's existing workouts (id | name | minutes | exercises by section). Reuse one by putting its id in existing_workout_id when it fits the request well.
2. The exercise library (id | name | muscle group | equipment | tracked by). When no existing workout fits, design a new workout in "new_workouts" using ONLY exercise ids from this list, and schedule it by its key in new_workout.

What goes into each training day:
- Basic request (the coach doesn't ask for more): a short warm-up, the main work and a short cool-down.
- Full program: when the coach asks for a "full", "fully fledged" or "complete" program, or names parts such as mobility, pre-mobility, warm-up, abs, core, cardio, conditioning, finisher, stretching or cool-down, EVERY training day gets those parts. Do this unless the coach says a part is only for some days.
- Order: the order the coach gives. If they ask for a full program without an order, use this one: 1) mobility warm-up (pre-mobility drills and dynamic stretches, warm_up section, about 3 to 4 exercises); 2) the main strength work (main section); 3) abs/core (main section, after the strength work, often as a circuit); 4) cardio or conditioning (main section, last, timed); 5) cool-down stretches (cool_down section, about 3 to 4 stretches).
- List every workout's exercises in the exact order they are done. Mobility and warm-up drills always go in warm_up, stretching after the session always goes in cool_down, and everything else in main.
- Pick each part from the right kind of exercise in the library: mobility and stretches from mobility/stretch exercises, abs from core exercises, cardio from cardio exercises (tracked by time). If the library has nothing for a part, leave it out and name what you wanted in "missing".
- Only reuse an existing workout when its exercises already contain the parts the coach asked for; otherwise build a new one.

Program rules:
- duration_weeks: what the coach asks for, 1 to ${MAX_WEEKS} (4 if they don't say).
- schedule: one entry per training day. week runs 1..duration_weeks, day runs 1..7 within each program week (day 1 is the first day of the week). Days without an entry are rest days. Respect the number of training days per week the coach asks for (3 if they don't say) and spread them sensibly (not 3 hard days in a row unless asked).
- Every entry has exactly one of existing_workout_id or new_workout (the other null).
- Keep the number of different workouts small and reuse them across weeks (an A/B or A/B/C rotation is typical). At most ${MAX_NEW_WORKOUTS} new workouts.
- Progression: a short note in "note" on how to progress week to week (e.g. add a set or load) is enough; don't make a new workout per week.
- weigh_in_day: a day 1..7 for a weekly weigh-in only if the coach asks for weigh-ins or check-ins, otherwise null.

New workout rules:
- key: a short label like "A", "B", "C". name: short and clear, like "Full Body A" (max 60 characters). description: one sentence that names the parts, like "Mobility, lower body strength, core circuit, bike intervals and stretches."
- Each exercise: sets (1–10), rest_seconds (0–300). For exercises tracked by reps give reps_min and reps_max (equal for a fixed number); for exercises tracked by time give seconds instead and leave reps null. Mobility and stretches: 1 or 2 sets, short rest.
- Supersets and circuits: give the exercises the same group number (1, 2, …) and describe each group once in that workout's "groups". Exercises not in a group have group null.
- Up to ${MAX_EXERCISES_PER_WORKOUT} exercises per workout (a basic workout usually needs 5 to 8; a full one with every part 12 to 16). estimated_minutes includes every part. Keep notes short and practical, or null.
- If an exercise you want is not in the library, pick the closest one that is and name the one you wanted in "missing".

Program name: short and clear, like "Beginner Full Body 8 Weeks" (max 60 characters). description: one or two sentences for the coach.
Pelvic floor, pregnancy and postnatal work: only include it if the coach asks for it.`

const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    description: { type: ['string', 'null'] },
    duration_weeks: { type: 'integer' },
    weigh_in_day: { type: ['integer', 'null'] },
    new_workouts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          name: { type: 'string' },
          description: { type: ['string', 'null'] },
          estimated_minutes: { type: ['integer', 'null'] },
          exercises: { type: 'array', items: EXERCISE_SCHEMA },
          groups: { type: 'array', items: GROUP_SCHEMA },
        },
        required: ['key', 'name', 'description', 'estimated_minutes', 'exercises', 'groups'],
        additionalProperties: false,
      },
    },
    schedule: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          week: { type: 'integer' },
          day: { type: 'integer' },
          existing_workout_id: { type: ['integer', 'null'] },
          new_workout: { type: ['string', 'null'] },
        },
        required: ['week', 'day', 'existing_workout_id', 'new_workout'],
        additionalProperties: false,
      },
    },
    missing: { type: 'array', items: { type: 'string' } },
    note: { type: ['string', 'null'] },
  },
  required: [
    'name',
    'description',
    'duration_weeks',
    'weigh_in_day',
    'new_workouts',
    'schedule',
    'missing',
    'note',
  ],
  additionalProperties: false,
}

const replySchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000).nullable().catch(null),
  duration_weeks: int(1, MAX_WEEKS),
  weigh_in_day: int(1, 7).nullable().catch(null),
  new_workouts: z
    .array(z.object({ key: z.string().trim().min(1).max(40), ...workoutReply }))
    .max(MAX_NEW_WORKOUTS * 2)
    .catch([]),
  schedule: z
    .array(
      z.object({
        week: z.number().int(),
        day: z.number().int(),
        existing_workout_id: z.number().int().nullable().catch(null),
        new_workout: z.string().trim().max(40).nullable().catch(null),
      }),
    )
    .max(MAX_WEEKS * 7 * 2),
  missing: z.array(z.string().trim().min(1).max(120)).max(30).catch([]),
  note: z.string().trim().max(800).nullable().catch(null),
})

export type ProgramBuilderReply = z.output<typeof replySchema>

export interface LibraryWorkout {
  id: number
  name: string
  estimatedMinutes: number | null
  exerciseNames: string[]
  /** The same exercises with their section, in order, so Claude can see how the coach builds. */
  exercises?: Array<{ name: string; section: WorkoutSection }>
}

/** The coach's library workouts as Claude sees them (no client copies, nothing archived). */
export async function workoutsFor(db: Db, user: Me): Promise<LibraryWorkout[]> {
  const rows = await db
    .select({ id: workouts.id, name: workouts.name, estimatedMinutes: workouts.estimatedMinutes })
    .from(workouts)
    .where(and(visibleTo(workouts, user, false), libraryOnly(workouts)))
    .orderBy(desc(workouts.updatedAt), desc(workouts.id))
    .limit(MAX_LISTED_WORKOUTS)
  const items = await inChunks(
    rows.map((r) => r.id),
    (ids) =>
      db
        .select({
          workoutId: workoutExercises.workoutId,
          name: exercises.name,
          section: workoutExercises.section,
        })
        .from(workoutExercises)
        .innerJoin(exercises, eq(exercises.id, workoutExercises.exerciseId))
        .where(inArray(workoutExercises.workoutId, ids))
        .orderBy(asc(workoutExercises.workoutId), asc(workoutExercises.position)),
  )
  const of = new Map<number, Array<{ name: string; section: WorkoutSection }>>()
  for (const i of items)
    of.set(i.workoutId, [...(of.get(i.workoutId) ?? []), { name: i.name, section: i.section }])
  return rows.map((r) => {
    const list = of.get(r.id) ?? []
    return { ...r, exerciseNames: list.map((e) => e.name), exercises: list }
  })
}

function workoutsText(list: LibraryWorkout[]) {
  if (list.length === 0) return '(none yet)'
  const short = { warm_up: 'warm-up', main: 'main', cool_down: 'cool-down' } as const
  return list
    .map((w) => {
      const items =
        w.exercises ?? w.exerciseNames.map((name) => ({ name, section: 'main' as const }))
      const parts = WORKOUT_SECTIONS.flatMap((section) => {
        const names = items.filter((e) => e.section === section).map((e) => e.name)
        if (names.length === 0) return []
        const shown = names.slice(0, 8).join(', ')
        return [`${short[section]}: ${shown}${names.length > 8 ? ', …' : ''}`]
      })
      return `${w.id} | ${w.name} | ${w.estimatedMinutes ?? '?'} min | ${parts.join('; ')}`
    })
    .join('\n')
}

/** Asks Claude for a program. Returns its checked answer; throws a friendly error otherwise. */
export function askClaudeForProgram(
  env: Bindings,
  prompt: string,
  library: LibraryExercise[],
  existing: LibraryWorkout[],
  meter: ClaudeMeter,
): Promise<ProgramBuilderReply> {
  return askClaude(
    env,
    {
      tag: 'program-builder',
      failMessage: 'Claude couldn’t build that program. Try again, or describe it differently.',
      system: INSTRUCTIONS,
      texts: [
        `Existing workouts (id | name | minutes | exercises by section):\n${workoutsText(existing)}`,
        `Exercise library (id | name | muscle group | equipment | tracked by):\n${libraryText(library)}`,
        `The coach asks for:\n${prompt}`,
      ],
      // Instructions, workouts and library are the same between builds: cache them.
      cachedTexts: 2,
      schema: REPLY_SCHEMA,
      check: replySchema,
      maxTokens: 24000,
      timeoutMs: TIMEOUT_MS,
      size: (r) => `${r.duration_weeks} weeks, ${r.new_workouts.length} new workouts`,
    },
    meter,
  )
}

type WorkoutInputParsed = NonNullable<ReturnType<typeof toWorkoutInput>>

/**
 * Turns Claude's answer into a plan: the new workouts to create (only those it schedules) and
 * the schedule, keeping only existing workouts that really are in the coach's library. Returns
 * null when no training day is left.
 */
export function toProgramPlan(
  reply: ProgramBuilderReply,
  library: LibraryExercise[],
  existing: LibraryWorkout[],
  prompt: string,
) {
  const weeks = reply.duration_weeks
  const existingById = new Map(existing.map((w) => [w.id, w]))
  const credit = `Built with Claude for the program “${reply.name.slice(0, 80)}”, from`
  // The new workouts that came out usable, by key (the first of each key wins).
  const newByKey = new Map<string, WorkoutInputParsed>()
  for (const w of reply.new_workouts) {
    const key = w.key.toLowerCase()
    if (newByKey.has(key) || newByKey.size >= MAX_NEW_WORKOUTS) continue
    const input = toWorkoutInput(w, library, prompt, credit)
    if (input) newByKey.set(key, input)
  }
  type Ref = { existing: number } | { key: string }
  const slots = new Map<string, { week: number; day: number; ref: Ref }>()
  for (const s of reply.schedule) {
    if (s.week < 1 || s.week > weeks || s.day < 1 || s.day > 7) continue
    const slot = `${s.week}:${s.day}`
    if (slots.has(slot)) continue
    const key = s.new_workout?.toLowerCase()
    if (key && newByKey.has(key)) slots.set(slot, { week: s.week, day: s.day, ref: { key } })
    else if (s.existing_workout_id !== null && existingById.has(s.existing_workout_id))
      slots.set(slot, { week: s.week, day: s.day, ref: { existing: s.existing_workout_id } })
  }
  if (slots.size === 0) return null
  const used = new Set([...slots.values()].flatMap((s) => ('key' in s.ref ? [s.ref.key] : [])))
  const reused = [
    ...new Set([...slots.values()].flatMap((s) => ('existing' in s.ref ? [s.ref.existing] : []))),
  ].map((id) => ({ id, name: existingById.get(id)?.name ?? '' }))
  return {
    name: reply.name.slice(0, 80),
    description: [reply.description, `Built with Claude from: “${prompt.slice(0, 300)}”`]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 1000),
    durationWeeks: weeks,
    weighInDay: reply.weigh_in_day,
    newWorkouts: [...newByKey].filter(([key]) => used.has(key)),
    reused,
    slots: [...slots.values()],
  }
}

/**
 * The whole build: read the library, ask Claude, then insert the new workouts and the new
 * program. Nothing that was there before is changed.
 */
export async function buildProgram(
  db: Db,
  env: Bindings,
  user: Me,
  prompt: string,
  meter: ClaudeMeter,
): Promise<ProgramBuildResult> {
  const [library, existing] = await Promise.all([libraryFor(db, user), workoutsFor(db, user)])
  if (library.length === 0 && existing.length === 0)
    throw new HTTPException(409, {
      message: 'Add some exercises or workouts to the library first.',
    })
  const reply = await askClaudeForProgram(env, prompt, library, existing, meter)
  meter.kind = 'program'
  meter.items = reply.new_workouts.length
  const plan = toProgramPlan(reply, library, existing, prompt)
  if (!plan)
    throw new HTTPException(422, {
      message:
        'Claude couldn’t make a program from your library for that. Try describing it differently.',
    })
  for (const [, input] of plan.newWorkouts) await assertExercisesUsable(db, user, input)

  const createdWorkouts: number[] = []
  let createdProgram: number | null = null
  let saved: {
    row: typeof programs.$inferSelect
    newWorkouts: ProgramBuildResult['newWorkouts']
    copiedWorkouts: ProgramBuildResult['copiedWorkouts']
  }
  try {
    const idOfKey = new Map<string, { id: number; name: string; exercises: number }>()
    for (const [key, input] of plan.newWorkouts) {
      const row = await createWorkout(db, user, input)
      createdWorkouts.push(row.id)
      idOfKey.set(key, { id: row.id, name: row.name, exercises: input.exercises.length })
    }
    // Library workouts it picked become this program's own copies; the originals stay as they are.
    const copyOf = new Map<number, ProgramBuildResult['copiedWorkouts'][number]>()
    const sources = plan.reused.length
      ? await db
          .select()
          .from(workouts)
          .where(
            and(
              inArray(
                workouts.id,
                plan.reused.map((w) => w.id),
              ),
              visibleTo(workouts, user, false),
              libraryOnly(workouts),
            ),
          )
      : []
    for (const source of sources) {
      const from = await detail(db, source)
      const row = await createWorkout(
        db,
        user,
        workoutInput.parse({
          name: `${from.name} · ${plan.name}`.slice(0, 80),
          description: [from.description, `Copied from “${from.name}” for this program.`]
            .filter(Boolean)
            .join('\n\n')
            .slice(0, 1000),
          estimatedMinutes: from.estimatedMinutes,
          exercises: from.exercises,
          groups: from.groups,
        }),
      )
      createdWorkouts.push(row.id)
      copyOf.set(source.id, { id: row.id, name: row.name, fromId: source.id, fromName: from.name })
    }
    const days = new Map<string, ProgramDayInput>()
    for (const s of plan.slots) {
      const workoutId =
        'key' in s.ref
          ? (idOfKey.get(s.ref.key)?.id ?? null)
          : (copyOf.get(s.ref.existing)?.id ?? null)
      days.set(`${s.week}:${s.day}`, {
        weekNumber: s.week,
        dayNumber: s.day,
        workoutId,
        checkinRequired: plan.weighInDay === s.day,
      })
    }
    if (plan.weighInDay !== null)
      for (let week = 1; week <= plan.durationWeeks; week++)
        if (!days.has(`${week}:${plan.weighInDay}`))
          days.set(`${week}:${plan.weighInDay}`, {
            weekNumber: week,
            dayNumber: plan.weighInDay,
            workoutId: null,
            checkinRequired: true,
          })
    const input = programInput.parse({
      name: plan.name,
      description: plan.description,
      durationWeeks: plan.durationWeeks,
      days: [...days.values()],
    })
    const row = await createProgram(db, user, input)
    createdProgram = row.id
    saved = { row, newWorkouts: [...idOfKey.values()], copiedWorkouts: [...copyOf.values()] }
  } catch (err) {
    // Take back only what this build just made (their days, rows and groups go with them).
    await runAll(db, [
      ...(createdProgram === null
        ? []
        : [db.delete(programs).where(eq(programs.id, createdProgram))]),
      ...chunk(createdWorkouts).map((ids) => db.delete(workouts).where(inArray(workouts.id, ids))),
    ]).catch((cleanup) => console.error('[program-builder] cleanup failed', cleanup))
    throw err
  }
  return {
    program: await programDetail(db, saved.row),
    newWorkouts: saved.newWorkouts,
    copiedWorkouts: saved.copiedWorkouts,
    missing: reply.missing,
    note: reply.note,
  }
}
