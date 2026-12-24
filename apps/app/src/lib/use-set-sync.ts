import { api } from '@project180/client'
import { type Board, createSetSync, type SetState, setPayload } from '@project180/shared'
import { type RefObject, useEffect, useMemo, useRef } from 'react'

type Patch = (exerciseId: number, clientUuid: string, patch: Partial<SetState>) => void

/**
 * Sends ticked sets to the server as they happen (`createSetSync` in shared has the rules), and
 * sends failed ones again every few seconds and when the phone is back online.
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
  const warmUp = useRef(isWarmup)
  warmUp.current = isWarmup

  const sync = useMemo(
    () =>
      createSetSync({
        board: () => boardRef.current,
        patch: patchSet,
        save: (exerciseId, set) =>
          api(`/sessions/${sessionId}/sets`, {
            method: 'PUT',
            // Warm-ups don't count towards volume or records.
            body: setPayload(exerciseId, set, warmUp.current(exerciseId)),
          }),
        remove: (uuid) => api(`/sessions/${sessionId}/sets/${uuid}`, { method: 'DELETE' }),
      }),
    [boardRef, patchSet, sessionId],
  )

  // Gym signal is patchy: retry anything that failed every few seconds and when back online.
  useEffect(() => {
    const id = setInterval(sync.retry, 8000)
    window.addEventListener('online', sync.retry)
    return () => {
      clearInterval(id)
      window.removeEventListener('online', sync.retry)
    }
  }, [sync])

  return sync
}
