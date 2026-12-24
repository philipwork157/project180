import type { Page } from '@playwright/test'
import type { Exercise } from '@project180/shared'

const GROUPS = ['chest', 'back', 'legs', 'shoulders', 'core'] as const
const EQUIPMENT = ['barbell', 'dumbbell', 'machine', 'bodyweight'] as const

/** `count` made-up shared exercises, always the same ("Library move 001" …). */
export function fixedExercises(count: number): Exercise[] {
  return Array.from({ length: count }, (_, i) => ({
    id: 900_000 + i,
    name: `Library move ${String(i + 1).padStart(3, '0')}`,
    muscleGroup: GROUPS[i % GROUPS.length] ?? 'legs',
    category: 'strength',
    equipment: EQUIPMENT[i % EQUIPMENT.length] ?? 'barbell',
    trackingType: 'weight_reps',
    instructions: 'Keep your back flat and move slowly.',
    keywords: null,
    imageKey: null,
    videoUrl: null,
    createdBy: 1,
    shared: i % 6 !== 0,
    hidden: false,
    canEdit: i % 6 === 0,
    createdAt: '2026-01-05T08:00:00.000Z',
    updatedAt: '2026-01-05T08:00:00.000Z',
  }))
}

/**
 * Answers the exercise list with a fixed one, so a test or screenshot never depends on whatever
 * library this computer's database happens to hold.
 */
export async function showFixedExercises(page: Page, count: number) {
  await page.route(/\/api\/exercises(\?.*)?$/, (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    const archived = route.request().url().includes('archived')
    return route.fulfill({ json: { exercises: archived ? [] : fixedExercises(count) } })
  })
}

/**
 * Shows only the tests' own workouts or programs, each a few times over under fixed names, never
 * the ones this computer's e2e coach happens to own.
 */
export async function showFixedList(page: Page, kind: 'workouts' | 'programs') {
  await page.route(new RegExp(`/api/${kind}(\\?.*)?$`), async (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    const body = (await response.json()) as Record<string, Array<{ id: number; name: string }>>
    const own = (body[kind] ?? []).filter((item) =>
      /^E2E (Full Body|Strength Base)$/.test(item.name),
    )
    const copies = own.flatMap((item) =>
      ['A', 'B', 'C', 'D', 'E'].map((letter, i) => ({
        ...item,
        id: item.id + i * 1_000_000,
        name: `${item.name} ${letter}`,
      })),
    )
    return route.fulfill({ response, json: { ...body, [kind]: copies } })
  })
}
