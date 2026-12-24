import { ApiError, api } from '@project180/client'
import type { FinishResult } from '@project180/shared'
import { Button, Textarea } from '@project180/ui'
import { useMutation } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { FeelingPicker } from './feeling'
import { Sheet } from './sheet'

/**
 * Stop: finish with what's been logged, or cancel a workout started by accident. A cancelled
 * workout leaves the client's history and calendar alone; their coach still sees it.
 */
export function StopSheet({
  open,
  onClose,
  sessionId,
  doneCount,
  onFinish,
  onCancelled,
}: {
  open: boolean
  onClose: () => void
  sessionId: number
  doneCount: number
  onFinish: () => void
  onCancelled: () => void
}) {
  const [sure, setSure] = useState(false)
  const cancel = useMutation({
    mutationFn: () => api(`/sessions/${sessionId}/cancel`, { method: 'POST' }),
    onSuccess: onCancelled,
  })
  const close = () => {
    setSure(false)
    cancel.reset()
    onClose()
  }
  return (
    <Sheet open={open} onClose={close} label="Stop workout">
      <div className="flex flex-col gap-4 pb-4">
        <h2 className="font-display font-extrabold text-[26px]">Stop this workout?</h2>
        {doneCount > 0 && (
          <Button variant="lime" size="lg" block onClick={onFinish}>
            Finish with what I did ({doneCount} {doneCount === 1 ? 'set' : 'sets'})
          </Button>
        )}
        {sure ? (
          <div className="flex flex-col gap-3 rounded-lg bg-danger/10 p-4">
            <p className="font-semibold text-[15px]">
              It won’t count and won’t show in your history.
              {doneCount > 0 &&
                ` The ${doneCount} ${doneCount === 1 ? 'set' : 'sets'} you logged won’t count either.`}{' '}
              Your coach can still see you started it.
            </p>
            {cancel.isError && (
              <p role="alert" className="font-semibold text-[14px] text-danger">
                {cancel.error instanceof ApiError
                  ? cancel.error.message
                  : 'No connection. Try again in a moment.'}
              </p>
            )}
            <Button
              variant="danger"
              size="lg"
              block
              loading={cancel.isPending}
              onClick={() => cancel.mutate()}
            >
              Yes, cancel it
            </Button>
          </div>
        ) : (
          <Button
            variant={doneCount > 0 ? 'ghost' : 'danger'}
            size="lg"
            block
            className={
              doneCount > 0 ? 'text-danger hover:bg-danger/10 hover:text-danger' : undefined
            }
            onClick={() => setSure(true)}
          >
            Cancel this workout
          </Button>
        )}
        <Button variant="ghost" block onClick={close}>
          Keep going
        </Button>
      </div>
    </Sheet>
  )
}

export function FinishSheet({
  open,
  onClose,
  sessionId,
  doneCount,
  totalCount,
  unsynced,
  onLogAll,
  onFlush,
  onFinished,
  onDiscarded,
  suggestedNotes = '',
}: {
  open: boolean
  onClose: () => void
  sessionId: number
  doneCount: number
  totalCount: number
  unsynced: number
  onLogAll: () => Promise<void>
  onFlush: () => Promise<void>
  onFinished: (result: FinishResult) => void
  onDiscarded: () => void
  /** AMRAP and for-time scores: filled in as the note if it's still empty. */
  suggestedNotes?: string
}) {
  const [feeling, setFeeling] = useState<number | null>(null)
  const [notes, setNotes] = useState('')
  useEffect(() => {
    if (open && suggestedNotes) setNotes((n) => (n.trim() ? n : suggestedNotes))
  }, [open, suggestedNotes])
  const [error, setError] = useState<string>()
  const finish = useMutation({
    mutationFn: (status: 'completed') =>
      api<FinishResult>(`/sessions/${sessionId}/finish`, {
        method: 'POST',
        body: { status, feeling, notes: notes.trim() || null },
      }),
  })
  const cancel = useMutation({
    mutationFn: () => api(`/sessions/${sessionId}/cancel`, { method: 'POST' }),
    onSuccess: onDiscarded,
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : 'No connection. Try again in a moment.'),
  })

  const [loggingAll, setLoggingAll] = useState(false)

  async function submit(status: 'completed') {
    setError(undefined)
    try {
      // Nothing ticked yet: log the sets as filled in, then finish.
      if (status === 'completed' && doneCount === 0) {
        setLoggingAll(true)
        await onLogAll()
      }
      // Sets still saving (or that failed on bad signal) go up before the workout is closed.
      if (status === 'completed') {
        setLoggingAll(true)
        await onFlush()
      }
      setLoggingAll(false)
      onFinished(await finish.mutateAsync(status))
    } catch (err) {
      setLoggingAll(false)
      // Server refusals, no connection, and sets that haven't saved all carry a readable message.
      setError(err instanceof Error ? err.message : 'No connection. Try again in a moment.')
    }
  }

  return (
    <Sheet open={open} onClose={onClose} label="Finish workout">
      <div className="flex flex-col gap-5 pb-4">
        <h2 className="font-display font-extrabold text-[26px]">How did that feel?</h2>
        <FeelingPicker value={feeling} onChange={setFeeling} />
        <Textarea
          aria-label="Notes"
          placeholder="Notes (optional): energy, sleep, anything that hurt"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        {unsynced > 0 && (
          <p className="rounded-md bg-sand/20 p-3 font-semibold text-[14px]">
            {unsynced} {unsynced === 1 ? 'set is' : 'sets are'} still saving. Finishing waits until{' '}
            {unsynced === 1 ? 'it has' : 'they have'} reached the server.
          </p>
        )}
        {error && (
          <p role="alert" className="font-semibold text-[14px] text-danger">
            {error}
          </p>
        )}
        <Button
          variant="lime"
          size="lg"
          block
          disabled={totalCount === 0}
          loading={loggingAll || finish.isPending}
          onClick={() => submit('completed')}
        >
          {doneCount === 0 ? 'Log all sets and finish' : 'Finish workout'}
        </Button>
        {doneCount === 0 && totalCount > 0 && (
          <p className="-mt-2 text-center font-semibold text-[13px] text-ink-muted">
            No sets ticked yet, so every set will be saved with the numbers shown.
          </p>
        )}
        {doneCount > 0 && doneCount < totalCount && (
          <p className="-mt-2 text-center font-semibold text-[13px] text-ink-muted">
            {totalCount - doneCount} unticked {totalCount - doneCount === 1 ? 'set' : 'sets'} won’t
            be saved.
          </p>
        )}
        <Button
          variant="ghost"
          block
          className="text-danger hover:bg-danger/10 hover:text-danger"
          loading={cancel.isPending}
          onClick={() => cancel.mutate()}
        >
          Cancel this workout
        </Button>
      </div>
    </Sheet>
  )
}
