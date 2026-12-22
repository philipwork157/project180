import { ApiError, api } from '@project180/client'
import {
  type Board,
  createSaveQueue,
  failedSets,
  type SetState,
  setPayload,
} from '@project180/shared'
import { type RefObject, useCallback, useEffect, useMemo, useRef } from 'react'

type Patch = (exerciseId: number, clientUuid: string, patch: Partial<SetState>) => void

/**
 * Sends ticked sets to the server as they happen, built for patchy gym signal:
 * - one save per set at a time, newest numbers last (`createSaveQueue`), so an older save can
 *   never land after a newer one and win;
 * - failed saves are retried every few seconds and when the phone is back online;
 * - `flush` (before finishing or swapping) retries and waits, and says how many still failed,
 *   so finishing can refuse instead of closing the workout without them.
 */
export function useSetSync({
  sessionId,
  boardRef,
  patchSet,
  isWarmup,
}: {
  sessionId: number
  boardRef: RefObject<Board>
  patchSet: Patch
  isWarmup: (exerciseId: number) => boolean
}) {
  // Sets whose last save failed, by clientUuid (kept here, not read from React state, so
  // `flush` knows the answer the moment the saves settle).
  const failed = useRef(new Map<string, number>())
  const warmUp = useRef(isWarmup)
  warmUp.current = isWarmup

  const queue = useMemo(
    () =>
      createSaveQueue<{ exerciseId: number; set: SetState }>(async (uuid, { exerciseId, set }) => {
        patchSet(exerciseId, uuid, { sync: 'saving' })
        try {
          await api(`/sessions/${sessionId}/sets`, {
            method: 'PUT',
            // Warm-ups don't count towards volume or records.
            body: setPayload(exerciseId, set, warmUp.current(exerciseId)),
          })
          failed.current.delete(uuid)
          patchSet(exerciseId, uuid, { sync: 'idle' })
        } catch (err) {
          if (err instanceof ApiError && err.code === 'WORKOUT_FINISHED') {
            // Finished on another device: retrying can never succeed, so stop.
            failed.current.delete(uuid)
            patchSet(exerciseId, uuid, { sync: 'idle' })
            return
          }
          if (err instanceof ApiError && err.code === 'SET_ID_IN_USE') {
            // The id belongs to another workout: give the set a new one and send it again.
            const fresh = crypto.randomUUID()
            failed.current.delete(uuid)
            failed.current.set(fresh, exerciseId)
            patchSet(exerciseId, uuid, { clientUuid: fresh, sync: 'failed' })
            return
          }
          failed.current.set(uuid, exerciseId)
          patchSet(exerciseId, uuid, { sync: 'failed' })
        }
      }),
    [patchSet, sessionId],
  )

  const pushSet = useCallback(
    (exerciseId: number, set: SetState) => queue.save(set.clientUuid, { exerciseId, set }),
    [queue],
  )

  const retryFailed = useCallback(() => {
    for (const { exerciseId, set } of failedSets(boardRef.current)) void pushSet(exerciseId, set)
  }, [boardRef, pushSet])

  // Gym signal is patchy: retry anything that failed every few seconds and when back online.
  useEffect(() => {
    const id = setInterval(retryFailed, 8000)
    window.addEventListener('online', retryFailed)
    return () => {
      clearInterval(id)
      window.removeEventListener('online', retryFailed)
    }
  }, [retryFailed])

  return {
    pushSet,
    /** Retries failed sets, waits for every save, and answers how many still haven't saved. */
    flush: useCallback(async () => {
      retryFailed()
      await queue.idle()
      return failed.current.size
    }, [queue, retryFailed]),
    /** Waits until this set's saves are done (before deleting it on the server). */
    settled: useCallback((uuid: string) => queue.settled(uuid), [queue]),
    /** The set was unticked: it no longer needs saving. */
    forget: useCallback((uuid: string) => {
      failed.current.delete(uuid)
    }, []),
    /** The workout started over: nothing is owed. */
    reset: useCallback(() => failed.current.clear(), []),
  }
}
