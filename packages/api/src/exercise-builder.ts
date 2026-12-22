// "Build with Claude" for exercises: a coach describes the exercises they want ("3 kettlebell
// exercises for glutes", "Copenhagen plank, Nordic curl") and Claude fills in each one's muscle
// group, equipment, how it's tracked, form cues and search words.
//
// Safety by construction: this file only reads the library (to skip names it already has) and
// inserts new exercises, private to the coach's business. It never updates, hides or deletes
// anything, never adds photos or videos, and never touches workouts or programs.
import { type Db, type ExerciseRow, exercises } from '@project180/db'
import {
  EQUIPMENT,
  EXERCISE_CATEGORIES,
  type ExerciseBuildResult,
  exerciseInput,
  MAX_BUILT_EXERCISES,
  type Me,
  MUSCLE_GROUPS,
  TRACKING_TYPES,
} from '@project180/shared'
import { and } from 'drizzle-orm'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { askClaude } from './claude'
import type { ClaudeMeter } from './claude-calls'
import type { Bindings } from './env'
import { notHidden, visibleTo } from './library'
import { exerciseFor } from './routes/exercises'

const TIMEOUT_MS = 60_000

const INSTRUCTIONS = `You are a strength and conditioning coach adding exercises to the exercise library of a coaching app in South Africa. The coach describes the exercises they want: either by name ("Nordic curl, Copenhagen plank") or by what they need ("3 kettlebell exercises for glutes"). You answer with each exercise filled in.

Rules:
- Up to ${MAX_BUILT_EXERCISES} exercises. If the coach names exercises, give exactly those (fix the spelling, use the common English name). If they describe a need, pick well-known, safe exercises that fit it (3 to 6 unless they give a number).
- You are given the names already in the library. Never suggest one of those again, or the same movement under another name. If everything the coach asked for is already there, answer with an empty list and say so in "note".
- name: the common name, with the equipment when it matters ("Kettlebell Swing", "Dumbbell Romanian Deadlift"), max 60 characters, Title Case.
- muscle_group: the main muscle group worked. category: strength, cardio or mobility (stretches and mobility drills are mobility).
- equipment: what is needed. bodyweight when nothing is.
- tracking_type: weight_reps (sets of reps with a load), reps (bodyweight reps), time (holds, stretches, timed drills) or distance_time (running, rowing, cycling for distance).
- instructions: 2 to 4 short form cues for the client, one per line, plain and practical (set-up, the movement, the most common mistake). No medical claims.
- keywords: other names and the muscles worked, comma separated, lower case, for search ("rdl, hamstrings, glutes, hip hinge").
- Pelvic floor, pregnancy and postnatal exercises: only if the coach asks for them.`

const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    exercises: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          muscle_group: { type: 'string', enum: [...MUSCLE_GROUPS] },
          category: { type: 'string', enum: [...EXERCISE_CATEGORIES] },
          equipment: { type: 'string', enum: [...EQUIPMENT] },
          tracking_type: { type: 'string', enum: [...TRACKING_TYPES] },
          instructions: { type: ['string', 'null'] },
          keywords: { type: ['string', 'null'] },
        },
        required: [
          'name',
          'muscle_group',
          'category',
          'equipment',
          'tracking_type',
          'instructions',
          'keywords',
        ],
        additionalProperties: false,
      },
    },
    note: { type: ['string', 'null'] },
  },
  required: ['exercises', 'note'],
  additionalProperties: false,
}

const replySchema = z.object({
  exercises: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        muscle_group: z.enum(MUSCLE_GROUPS),
        category: z.enum(EXERCISE_CATEGORIES).catch('strength'),
        equipment: z.enum(EQUIPMENT).catch('other'),
        tracking_type: z.enum(TRACKING_TYPES).catch('weight_reps'),
        instructions: z.string().trim().max(2000).nullable().catch(null),
        keywords: z.string().trim().max(300).nullable().catch(null),
      }),
    )
    .max(MAX_BUILT_EXERCISES * 2),
  note: z.string().trim().max(500).nullable().catch(null),
})

export type ExerciseBuilderReply = z.output<typeof replySchema>

/** For comparing names: lower case, letters and digits only ("Push-up" = "push up"). */
export const nameKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '')

/** Every exercise name the coach can see (archived too, so Claude doesn't bring one back). */
async function libraryNames(db: Db, user: Me): Promise<string[]> {
  const rows = await db
    .select({ name: exercises.name })
    .from(exercises)
    .where(and(visibleTo(exercises, user, 'any'), notHidden(exercises.id, user)))
  return rows.map((r) => r.name)
}

/**
 * Turns Claude's answer into exercise inputs: names the library has (or that repeat within the
 * answer) are skipped, the rest are checked by the same validator as the Exercises form.
 */
export function toExerciseInputs(reply: ExerciseBuilderReply, names: string[]) {
  const taken = new Set(names.map(nameKey))
  const inputs: Array<z.output<typeof exerciseInput>> = []
  const skipped: string[] = []
  for (const e of reply.exercises) {
    const key = nameKey(e.name)
    if (!key) continue
    if (taken.has(key)) {
      skipped.push(e.name)
      continue
    }
    if (inputs.length >= MAX_BUILT_EXERCISES) break
    const parsed = exerciseInput.safeParse({
      name: e.name.slice(0, 80),
      muscleGroup: e.muscle_group,
      category: e.category,
      equipment: e.equipment,
      trackingType: e.tracking_type,
      instructions: e.instructions || null,
      keywords: e.keywords || null,
    })
    if (!parsed.success) continue
    taken.add(key)
    inputs.push(parsed.data)
  }
  return { inputs, skipped }
}

/** The whole build: read the names, ask Claude, add the new exercises. Nothing else changes. */
export async function buildExercises(
  db: Db,
  env: Bindings,
  user: Me,
  prompt: string,
  meter: ClaudeMeter,
): Promise<ExerciseBuildResult> {
  const businessId = user.businessId
  if (businessId === null)
    throw new HTTPException(409, { message: 'Only staff in a business can add exercises.' })
  const names = await libraryNames(db, user)
  const reply = await askClaude(
    env,
    {
      tag: 'exercise-builder',
      failMessage: 'Claude couldn’t make those exercises. Try again, or describe them differently.',
      system: INSTRUCTIONS,
      texts: [
        `Already in the library (don't suggest these again):\n${names.join('\n') || '(none yet)'}`,
        `The coach asks for:\n${prompt}`,
      ],
      cachedTexts: 1,
      schema: REPLY_SCHEMA,
      check: replySchema,
      maxTokens: 6000,
      timeoutMs: TIMEOUT_MS,
      size: (r) => `${r.exercises.length} exercises`,
    },
    meter,
  )
  meter.kind = 'exercises'
  meter.items = reply.exercises.length
  const { inputs, skipped } = toExerciseInputs(reply, names)
  const rows: ExerciseRow[] = []
  // One at a time: at most a dozen, and each insert stays well under D1's 100 bound values.
  for (const input of inputs) {
    const [row] = await db
      .insert(exercises)
      .values({ ...input, createdBy: user.id, businessId })
      .returning()
    if (row) rows.push(row)
  }
  return {
    created: await Promise.all(rows.map((row) => exerciseFor(db, user, row))),
    skipped,
    note: reply.note,
  }
}
