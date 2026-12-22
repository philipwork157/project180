// "Build with Claude": a coach describes a workout, Claude picks exercises from the library and
// answers in a fixed JSON shape (structured outputs), and the server turns that into a normal
// new workout through the same createWorkout as the "New workout" button.
//
// Safety by construction: this file only reads the exercise library and calls createWorkout.
// It never updates or deletes anything, never adds exercises, and never touches programs.
import { type Db, exercises } from '@project180/db'
import {
  GROUP_KINDS,
  type Me,
  type TrackingType,
  tidyGroup,
  WORKOUT_SECTIONS,
  type WorkoutBuildResult,
  workoutInput,
} from '@project180/shared'
import { and, asc } from 'drizzle-orm'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { askClaude } from './claude'
import type { ClaudeMeter } from './claude-calls'
import type { Bindings } from './env'
import { notHidden, visibleTo } from './library'
import { assertExercisesUsable, createWorkout, detail } from './routes/workouts'

const TIMEOUT_MS = 90_000

const INSTRUCTIONS = `You are a strength and conditioning coach building one workout for a coaching app in South Africa. The coach describes what they want; you build it ONLY from the exercise library you are given.

Rules:
- Use only exercise ids from the library list. Never invent an id. If an exercise you would want is not in the list, pick the closest one that is, and name the one you wanted in "missing".
- Respect the equipment, time, level and focus the coach asks for. If they give a duration, fit the workout to it (warm-up, main work and rest included) and set estimated_minutes.
- Always deliver a complete, ready-to-use workout, even from a short request: fill in what the coach leaves out with sensible defaults.
- Sections: warm_up (mobility and light warm-up drills), main, cool_down (stretching after the session). A basic request gets a short warm-up, the main work and a short cool-down.
- Full workout: when the coach asks for a "full", "fully fledged" or "complete" workout, or names parts such as mobility, pre-mobility, abs, core, cardio, conditioning, finisher, stretching or cool-down, include every part they name, in their order. Without an order use: mobility warm-up (warm_up, 3 to 4 drills), main strength work (main), abs/core (main, after the strength work, often a circuit), cardio or conditioning (main, last, timed), cool-down stretches (cool_down, 3 to 4).
- List exercises in the exact order they are done. Pick each part from the right kind of exercise: mobility and stretches from mobility/stretch exercises, abs from core exercises, cardio from cardio exercises. If the library has nothing for a part, leave it out and name it in "missing".
- Each exercise: sets (1–10), rest_seconds (0–300). For exercises tracked by reps give reps_min and reps_max (equal for a fixed number); for exercises tracked by time give seconds instead and leave reps null.
- Supersets and circuits: give the exercises the same group number (1, 2, …) and describe each group once in "groups" (kind superset, circuit, interval, emom, amrap or for_time; rounds; for intervals work_seconds and rest_seconds per exercise; for emom work_seconds is the interval, usually 60, and rounds the times through the list; for amrap work_seconds is the time cap and rounds a rough guess; for for_time rounds is how many and work_seconds the time cap or null). Use emom, amrap and for_time for CrossFit, Hyrox and conditioning pieces. Exercises not in a group have group null.
- Up to 16 exercises (a basic workout usually needs 5 to 8; a full one with every part 12 to 16). estimated_minutes includes every part. Keep notes short and practical (a cue or a tempo), or null.
- name: short and clear, like "Upper Body Dumbbells A" (max 60 characters). description: one sentence for the coach.
- Pelvic floor, pregnancy and postnatal work: only include it if the coach asks for it.`

/** One exercise in a workout, as Claude answers it (shared with the program builder). */
export const EXERCISE_SCHEMA = {
  type: 'object',
  properties: {
    exercise_id: { type: 'integer' },
    section: { type: 'string', enum: [...WORKOUT_SECTIONS] },
    sets: { type: 'integer' },
    reps_min: { type: ['integer', 'null'] },
    reps_max: { type: ['integer', 'null'] },
    seconds: { type: ['integer', 'null'] },
    rest_seconds: { type: 'integer' },
    group: { type: ['integer', 'null'] },
    notes: { type: ['string', 'null'] },
  },
  required: [
    'exercise_id',
    'section',
    'sets',
    'reps_min',
    'reps_max',
    'seconds',
    'rest_seconds',
    'group',
    'notes',
  ],
  additionalProperties: false,
}

/** One superset, circuit or interval group, as Claude answers it. */
export const GROUP_SCHEMA = {
  type: 'object',
  properties: {
    group: { type: 'integer' },
    kind: { type: 'string', enum: [...GROUP_KINDS] },
    rounds: { type: 'integer' },
    work_seconds: { type: ['integer', 'null'] },
    rest_seconds: { type: ['integer', 'null'] },
  },
  required: ['group', 'kind', 'rounds', 'work_seconds', 'rest_seconds'],
  additionalProperties: false,
}

const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    description: { type: ['string', 'null'] },
    estimated_minutes: { type: ['integer', 'null'] },
    exercises: { type: 'array', items: EXERCISE_SCHEMA },
    groups: { type: 'array', items: GROUP_SCHEMA },
    missing: { type: 'array', items: { type: 'string' } },
    note: { type: ['string', 'null'] },
  },
  required: ['name', 'description', 'estimated_minutes', 'exercises', 'groups', 'missing', 'note'],
  additionalProperties: false,
}

/** Whole numbers clamped into a range (models sometimes overshoot). */
export const int = (min: number, max: number) =>
  z
    .number()
    .finite()
    .transform((n) => Math.min(max, Math.max(min, Math.round(n))))

/** The workout part of an answer; the program builder checks each new workout with it too. */
export const workoutReply = {
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000).nullable().catch(null),
  estimated_minutes: int(5, 240).nullable().catch(null),
  exercises: z
    .array(
      z.object({
        exercise_id: z.number().int(),
        section: z.enum(WORKOUT_SECTIONS).catch('main'),
        sets: int(1, 10),
        reps_min: int(1, 100).nullable().catch(null),
        reps_max: int(1, 100).nullable().catch(null),
        seconds: int(5, 3600).nullable().catch(null),
        rest_seconds: int(0, 300),
        group: int(1, 20).nullable().catch(null),
        notes: z.string().trim().max(300).nullable().catch(null),
      }),
    )
    .max(40),
  groups: z
    .array(
      z.object({
        group: int(1, 20),
        kind: z.enum(GROUP_KINDS).catch('superset'),
        rounds: int(1, 20),
        work_seconds: int(5, 3600).nullable().catch(null),
        rest_seconds: int(0, 3600).nullable().catch(null),
      }),
    )
    .max(20)
    .catch([]),
}

const replySchema = z.object({
  ...workoutReply,
  missing: z.array(z.string().trim().min(1).max(120)).max(20).catch([]),
  note: z.string().trim().max(500).nullable().catch(null),
})

export type BuilderReply = z.output<typeof replySchema>

export interface LibraryExercise {
  id: number
  name: string
  muscleGroup: string
  equipment: string
  trackingType: TrackingType
}

/** The library as Claude sees it: one line per exercise, id first. Archived ones are left out. */
export async function libraryFor(db: Db, user: Me): Promise<LibraryExercise[]> {
  return db
    .select({
      id: exercises.id,
      name: exercises.name,
      muscleGroup: exercises.muscleGroup,
      equipment: exercises.equipment,
      trackingType: exercises.trackingType,
    })
    .from(exercises)
    .where(and(visibleTo(exercises, user, false), notHidden(exercises.id, user)))
    .orderBy(asc(exercises.muscleGroup), asc(exercises.name))
}

const TRACKED_BY: Record<TrackingType, string> = {
  weight_reps: 'reps',
  reps: 'reps (bodyweight)',
  time: 'time',
  distance_time: 'time',
  weight_distance: 'distance with a load (metres)',
}

export function libraryText(library: LibraryExercise[]) {
  return library
    .map(
      (e) =>
        `${e.id} | ${e.name} | ${e.muscleGroup} | ${e.equipment} | ${TRACKED_BY[e.trackingType]}`,
    )
    .join('\n')
}

/** Asks Claude for a workout. Returns its checked answer; throws a friendly error otherwise. */
export function askClaudeForWorkout(
  env: Bindings,
  prompt: string,
  library: LibraryExercise[],
  meter: ClaudeMeter,
): Promise<BuilderReply> {
  return askClaude(
    env,
    {
      tag: 'workout-builder',
      failMessage: 'Claude couldn’t build that workout. Try again, or describe it differently.',
      system: INSTRUCTIONS,
      texts: [
        `Exercise library (id | name | muscle group | equipment | tracked by):\n${libraryText(library)}`,
        `The coach asks for:\n${prompt}`,
      ],
      cachedTexts: 1,
      schema: REPLY_SCHEMA,
      check: replySchema,
      maxTokens: 8000,
      timeoutMs: TIMEOUT_MS,
      size: (r) => `${r.exercises.length} exercises`,
    },
    meter,
  )
}

/**
 * Turns Claude's answer into the same input the workout editor sends, keeping only exercises
 * that really are in the library. Returns null when nothing usable is left.
 */
export function toWorkoutInput(
  reply: Pick<BuilderReply, 'name' | 'description' | 'estimated_minutes' | 'exercises' | 'groups'>,
  library: LibraryExercise[],
  prompt: string,
  credit = 'Built with Claude from',
) {
  const byId = new Map(library.map((e) => [e.id, e]))
  const kept = reply.exercises.filter((e) => byId.has(e.exercise_id))
  if (kept.length === 0) return null
  const items = kept.map((e) => {
    const tracking = byId.get(e.exercise_id)?.trackingType ?? 'weight_reps'
    const timed = tracking === 'time' || tracking === 'distance_time'
    const low = e.reps_min ?? e.reps_max
    const high = e.reps_max ?? e.reps_min
    return {
      exerciseId: e.exercise_id,
      section: e.section,
      targetSets: e.sets,
      targetRepsMin: timed ? null : low !== null && high !== null ? Math.min(low, high) : null,
      targetRepsMax: timed ? null : low !== null && high !== null ? Math.max(low, high) : null,
      targetSeconds: timed ? (e.seconds ?? 30) : null,
      bodyweight: tracking === 'reps',
      restSeconds: e.rest_seconds,
      supersetGroup: e.group,
      notes: e.notes,
    }
  })
  const quoted = prompt.length > 300 ? `${prompt.slice(0, 297)}…` : prompt
  const description = [reply.description, `${credit}: “${quoted}”`].filter(Boolean).join('\n\n')
  const result = workoutInput.safeParse({
    name: reply.name.slice(0, 80),
    description: description.slice(0, 1000),
    estimatedMinutes: reply.estimated_minutes,
    // Warm-up first, then the main work, then the cool-down, each in Claude's order.
    exercises: [
      ...items.filter((i) => i.section === 'warm_up'),
      ...items.filter((i) => i.section === 'main'),
      ...items.filter((i) => i.section === 'cool_down'),
    ],
    groups: reply.groups.map((g) => ({
      groupNumber: g.group,
      ...tidyGroup({
        kind: g.kind,
        rounds: g.rounds,
        workSeconds: g.work_seconds,
        restSeconds: g.rest_seconds,
      }),
    })),
  })
  return result.success ? result.data : null
}

/** The whole build: read the library, ask Claude, create one new workout. Nothing else changes. */
export async function buildWorkout(
  db: Db,
  env: Bindings,
  user: Me,
  prompt: string,
  meter: ClaudeMeter,
): Promise<WorkoutBuildResult> {
  const library = await libraryFor(db, user)
  if (library.length === 0)
    throw new HTTPException(409, { message: 'Add some exercises to the library first.' })
  const reply = await askClaudeForWorkout(env, prompt, library, meter)
  meter.kind = 'workout'
  meter.items = reply.exercises.length
  const input = toWorkoutInput(reply, library, prompt)
  if (!input)
    throw new HTTPException(422, {
      message:
        'Claude couldn’t make a workout from your library for that. Try describing it differently.',
    })
  await assertExercisesUsable(db, user, input)
  const row = await createWorkout(db, user, input)
  return { workout: await detail(db, row), missing: reply.missing, note: reply.note }
}
