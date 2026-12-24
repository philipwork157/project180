// Sends ticked sets to the server as they happen, built for patchy gym signal. Pure logic (the
// phone passes in how to save and remove), so it can be tested without a screen.
import { type Board, failedSets, removingSets, type SetState } from './board'
import { createSaveQueue } from './save-queue'

type Owed = { exerciseId: number; set: SetState } | { exerciseId: number; remove: true }

export interface SetSyncOptions {
  /** The newest board. */
  board: () => Board
  patch: (exerciseId: number, clientUuid: string, patch: Partial<SetState>) => void
  save: (exerciseId: number, set: SetState) => Promise<unknown>
  remove: (clientUuid: string) => Promise<unknown>
}

const codeOf = (err: unknown) => (err as { code?: string } | null)?.code

/**
 * - One save or removal per set at a time, newest last (`createSaveQueue`), so an older one can
 *   never land after a newer one and win: tick, untick, tick ends as ticked.
 * - Failed ones are sent again by `retry` (every few seconds and when back online). An unticked
 *   set stays marked `removing` on the board until the server has dropped it, even if the app
 *   is closed in between.
 * - `flush` (before finishing or swapping) retries and waits, and says how many are still owed.
 */
export function createSetSync({ board, patch, save, remove }: SetSyncOptions) {
  // Kept here, not read from the screen's state, so `flush` knows as soon as the saves settle.
  const failed = new Set<string>()
  // Starting over makes anything still on its way old news.
  let round = 0

  const queue = createSaveQueue<Owed & { round: number }>(async (uuid, owed) => {
    if (owed.round !== round) return
    const { exerciseId } = owed
    const settle = (change: Partial<SetState>) => {
      if (owed.round === round) patch(exerciseId, uuid, change)
    }
    try {
      if ('remove' in owed) {
        await remove(uuid)
        failed.delete(uuid)
        settle({ removing: false })
      } else {
        patch(exerciseId, uuid, { sync: 'saving' })
        await save(exerciseId, owed.set)
        failed.delete(uuid)
        settle({ sync: 'idle' })
      }
    } catch (err) {
      if (owed.round !== round) return
      const code = codeOf(err)
      failed.delete(uuid)
      // Finished on another device: retrying can never succeed, so stop.
      if (code === 'WORKOUT_FINISHED') return settle({ sync: 'idle', removing: false })
      if ('remove' in owed) {
        failed.add(uuid)
        return
      }
      if (code === 'SET_ID_IN_USE') {
        // The id belongs to another workout: give the set a new one and send it again.
        const fresh = crypto.randomUUID()
        failed.add(fresh)
        return settle({ clientUuid: fresh, sync: 'failed' })
      }
      failed.add(uuid)
      settle({ sync: 'failed' })
    }
  })

  const push = (exerciseId: number, set: SetState) => {
    if (set.removing) patch(exerciseId, set.clientUuid, { removing: false })
    return queue.save(set.clientUuid, { exerciseId, set, round })
  }
  const drop = (exerciseId: number, uuid: string) =>
    queue.save(uuid, { exerciseId, remove: true, round })

  const retry = () => {
    for (const { exerciseId, set } of failedSets(board())) void push(exerciseId, set)
    for (const { exerciseId, set } of removingSets(board()))
      if (!queue.has(set.clientUuid)) void drop(exerciseId, set.clientUuid)
  }

  return {
    /** Save a ticked set (or its new numbers). */
    push,
    /** The set was unticked: take it off the server, after any save still on its way. */
    untick(exerciseId: number, uuid: string) {
      failed.delete(uuid)
      patch(exerciseId, uuid, { done: false, sync: 'idle', removing: true })
      return drop(exerciseId, uuid)
    },
    retry,
    /** Retries, waits for everything on its way, and answers how many sets are still owed. */
    async flush(): Promise<number> {
      retry()
      await queue.idle()
      const sets = new Map(
        Object.values(board())
          .flat()
          .map((s) => [s.clientUuid, s]),
      )
      // A set that's neither ticked nor being taken off owes nothing, whatever failed before.
      return [...failed].filter((uuid) => {
        const s = sets.get(uuid)
        return !s || s.done || s.removing
      }).length
    },
    /** The workout started over: nothing is owed. */
    reset() {
      round++
      failed.clear()
    },
  }
}
