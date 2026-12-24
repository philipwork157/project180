import type { WorkoutExerciseItem, WorkoutGroup } from '@project180/shared'

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

export type Block =
  | { type: 'single'; exercise: WorkoutExerciseItem; index: number }
  | {
      type: 'group'
      group: WorkoutGroup
      letter: string
      items: Array<{ exercise: WorkoutExerciseItem; index: number }>
    }

/** Consecutive exercises in the same group become one block; the rest stay on their own. */
export function toBlocks(exercises: WorkoutExerciseItem[], groups: WorkoutGroup[]): Block[] {
  const blocks: Block[] = []
  let letter = 0
  exercises.forEach((exercise, index) => {
    const group =
      exercise.supersetGroup !== null
        ? groups.find((g) => g.groupNumber === exercise.supersetGroup)
        : undefined
    const last = blocks.at(-1)
    if (group && last?.type === 'group' && last.group.groupNumber === group.groupNumber) {
      last.items.push({ exercise, index })
    } else if (group) {
      blocks.push({
        type: 'group',
        group,
        letter: LETTERS[letter++] ?? '?',
        items: [{ exercise, index }],
      })
    } else {
      blocks.push({ type: 'single', exercise, index })
    }
  })
  return blocks
}
