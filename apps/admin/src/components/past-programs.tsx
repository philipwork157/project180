import { ApiError, api } from '@project180/client'
import {
  formatDay,
  formatNumber,
  type PastProgram,
  programEndDate,
  type RestartMode,
  startDateForWeek,
  todayIn,
} from '@project180/shared'
import {
  Button,
  ConfirmDialog,
  cn,
  DatePicker,
  Drawer,
  Field,
  IconButton,
  Input,
  toast,
} from '@project180/ui'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArchiveRestore, Check, ChevronDown, History, RotateCcw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useCanChange } from './can-change'
import { firstNameOf, invalidatePerson, relativeDay, shortDate } from './program-dates'
import { ImpactList } from './program-dialogs'
import { SessionStatusTag } from './session-status'
import { SwapsLine } from './swaps-line'

/** How many of a past program's workouts show before "Show all". */
const PAST_PREVIEW = 5

/** Finished, archived or replaced programs, each with its history; restart or delete. */
export function PastPrograms({
  past,
  userId,
  name,
  hasCurrent,
  onOpenWorkout,
}: {
  past: PastProgram[]
  userId: number
  name: string
  hasCurrent: boolean
  onOpenWorkout: (sessionId: number) => void
}) {
  const canChange = useCanChange()
  const [open, setOpen] = useState<number | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [deleting, setDeleting] = useState<PastProgram | null>(null)
  const firstName = firstNameOf(name)
  const [restarting, setRestarting] = useState<PastProgram | null>(null)

  return (
    <section className="flex flex-col gap-3">
      <h3 className="flex items-center gap-2 font-extrabold text-[11px] text-ink-muted uppercase tracking-[0.1em]">
        <History className="size-3.5" aria-hidden />
        Past programs
      </h3>
      <ul className="flex flex-col gap-2">
        {past.map((x) => {
          const expanded = open === x.enrollmentId
          return (
            <li key={x.enrollmentId} className="rounded-md bg-surface-raised p-4">
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="flex items-center gap-2 font-bold text-[15px]">
                    <span className="truncate">{x.programName}</span>
                    <span
                      className={cn(
                        'shrink-0 rounded-pill px-2 py-0.5 font-extrabold text-[10px] uppercase tracking-[0.12em]',
                        x.status === 'completed'
                          ? 'bg-brand-soft text-brand-text'
                          : 'bg-surface text-ink-muted',
                      )}
                    >
                      {x.status === 'completed' ? 'Finished' : 'Archived'}
                    </span>
                  </p>
                  <p className="mt-0.5 font-semibold text-[13px] text-ink-muted">
                    Started {shortDate(x.startDate)} ·{' '}
                    {x.status === 'completed' ? 'finished' : 'archived'}{' '}
                    {shortDate(x.endedAt.slice(0, 10))}
                  </p>
                  <p className="mt-1.5 font-semibold text-[13px]">
                    <span className="tabular">{x.workouts}</span>{' '}
                    {x.workouts === 1 ? 'workout' : 'workouts'}
                    {x.volumeKg > 0 && (
                      <>
                        {' '}
                        · <span className="tabular">{formatNumber(x.volumeKg)}</span> kg
                      </>
                    )}
                    {x.lastWorkoutAt && <> · last {relativeDay(x.lastWorkoutAt).toLowerCase()}</>}
                  </p>
                </div>
                {canChange && (
                  <div className="flex items-center gap-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<ArchiveRestore className="size-4" aria-hidden />}
                      disabled={hasCurrent}
                      title={
                        hasCurrent ? `Archive ${firstName}’s current program first` : undefined
                      }
                      onClick={() => setRestarting(x)}
                    >
                      Restart
                    </Button>
                    <IconButton
                      label="Delete it and its history for good"
                      tone="danger"
                      size="sm"
                      icon={<Trash2 aria-hidden />}
                      onClick={() => setDeleting(x)}
                    />
                  </div>
                )}
              </div>
              {x.recent.length > 0 && (
                <>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => {
                      setOpen(expanded ? null : x.enrollmentId)
                      setShowAll(false)
                    }}
                    className="mt-2 inline-flex items-center gap-1 font-bold text-[13px] text-brand-text hover:underline"
                  >
                    <ChevronDown
                      className={cn('size-4 transition', expanded && 'rotate-180')}
                      aria-hidden
                    />
                    {expanded ? 'Hide history' : 'Show history'}
                  </button>
                  {expanded && (
                    <ul className="mt-2 divide-y divide-border overflow-hidden rounded-sm bg-surface">
                      {(showAll ? x.recent : x.recent.slice(0, PAST_PREVIEW)).map((s) => (
                        <li key={s.id}>
                          <button
                            type="button"
                            onClick={() => onOpenWorkout(s.id)}
                            className="flex min-h-11 w-full flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 text-left text-[13px] transition hover:bg-surface-raised"
                          >
                            <span className="w-16 shrink-0 font-semibold text-ink-muted">
                              {shortDate(s.startedAt.slice(0, 10))}
                            </span>
                            <span className="min-w-0 flex-1 truncate font-bold">
                              {s.workoutName ?? 'Workout'}
                              <SessionStatusTag status={s.status} />
                            </span>
                            <span className="tabular text-ink-muted">
                              {s.setCount} {s.setCount === 1 ? 'set' : 'sets'} ·{' '}
                              {formatNumber(Math.round(s.volumeKg))} kg
                              {s.feeling ? ` · felt ${s.feeling}/5` : ''}
                            </span>
                            <SwapsLine swaps={s.swaps} className="basis-full pl-[76px]" />
                          </button>
                        </li>
                      ))}
                      {!showAll && x.recent.length > PAST_PREVIEW && (
                        <li>
                          <button
                            type="button"
                            onClick={() => setShowAll(true)}
                            className="flex min-h-11 w-full items-center px-3 py-2 font-bold text-[13px] text-brand-text hover:bg-surface-raised"
                          >
                            Show all {x.recent.length} workouts
                          </button>
                        </li>
                      )}
                      {(showAll || x.recent.length <= PAST_PREVIEW) &&
                        x.workouts > x.recent.length && (
                          <li className="px-3 py-2 font-semibold text-[12px] text-ink-muted">
                            The last {x.recent.length} of {x.workouts} workouts.
                          </li>
                        )}
                    </ul>
                  )}
                </>
              )}
            </li>
          )
        })}
      </ul>
      {canChange && hasCurrent && (
        <p className="font-semibold text-[12px] text-ink-muted">
          To restart one, archive {firstName}’s current program first.
        </p>
      )}
      <Drawer
        open={restarting !== null}
        onClose={() => setRestarting(null)}
        title={`Restart ${restarting?.programName ?? 'program'}`}
        description={`For ${name}`}
      >
        {restarting && (
          <RestartProgramForm
            item={restarting}
            userId={userId}
            name={name}
            onDone={() => setRestarting(null)}
          />
        )}
      </Drawer>
      <DeletePastDialog
        item={deleting}
        onClose={() => setDeleting(null)}
        userId={userId}
        name={name}
      />
    </section>
  )
}

const RESTART_OPTIONS: { mode: RestartMode; title: string; hint: (first: string) => string }[] = [
  {
    mode: 'continue',
    title: 'Pick up where they left off',
    hint: (first) => `Carries on from the week ${first} stopped. Everything logged stays.`,
  },
  {
    mode: 'again',
    title: 'Start again, keep history',
    hint: (first) =>
      `Week 1 starts on the date. ${first}’s old workouts stay in history and totals, and new ones add to them.`,
  },
  {
    mode: 'fresh',
    title: 'Start fresh',
    hint: () => 'Week 1 starts on the date. Everything logged on it is deleted for good.',
  },
]

/** Restart a past program from a date (Drawer from Past programs). */
function RestartProgramForm({
  item,
  userId,
  name,
  onDone,
}: {
  item: PastProgram
  userId: number
  name: string
  onDone: () => void
}) {
  const queryClient = useQueryClient()
  const firstName = firstNameOf(name)
  const canContinue = item.resumeWeek !== null
  const [mode, setMode] = useState<RestartMode>(canContinue ? 'continue' : 'again')
  const [startDate, setStartDate] = useState(() => todayIn('Africa/Johannesburg'))
  const [confirming, setConfirming] = useState(false)
  const restart = useMutation({
    mutationFn: () =>
      api<{ startDate: string }>(
        `/admin/users/${userId}/enrollments/${item.enrollmentId}/restart`,
        {
          method: 'POST',
          body: { startDate, mode },
        },
      ),
    onSuccess: () => {
      void invalidatePerson(queryClient, userId)
      toast({
        title: 'Program restarted',
        description:
          mode === 'continue'
            ? `${firstName} picks up at week ${item.resumeWeek} on ${shortDate(startDate)}.`
            : mode === 'fresh'
              ? `${item.programName} starts fresh on ${shortDate(startDate)}.`
              : `${item.programName} starts again on ${shortDate(startDate)}, history kept.`,
      })
      setConfirming(false)
      onDone()
    },
    onError: () => setConfirming(false),
  })
  const week = mode === 'continue' ? (item.resumeWeek ?? 1) : 1
  const lastDay = programEndDate(startDateForWeek(startDate, week), item.durationWeeks)
  const nothingLogged = item.impact.sessions === 0 && item.impact.checkins === 0

  return (
    <>
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (mode === 'fresh' && !nothingLogged) setConfirming(true)
          else restart.mutate()
        }}
      >
        <p className="text-[15px] text-ink-muted">
          It goes back on {firstName}’s calendar as the current program. Pick how to restart it.
        </p>
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">How to restart</legend>
          {RESTART_OPTIONS.map((o) => {
            const on = mode === o.mode
            const disabled = o.mode === 'continue' && !canContinue
            return (
              <label
                key={o.mode}
                className={cn(
                  'flex min-h-11 w-full cursor-pointer items-start gap-3 rounded-md p-4 text-left transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand active:scale-[0.99]',
                  disabled && 'cursor-not-allowed opacity-50 active:scale-100',
                  on
                    ? o.mode === 'fresh'
                      ? 'bg-danger/10 ring-[1.5px] ring-danger ring-inset'
                      : 'bg-brand-soft ring-[1.5px] ring-brand ring-inset'
                    : 'bg-surface-raised hover:ring-[1.5px] hover:ring-border-strong hover:ring-inset',
                )}
              >
                <input
                  type="radio"
                  name="restart-mode"
                  value={o.mode}
                  checked={on}
                  disabled={disabled}
                  onChange={() => setMode(o.mode)}
                  className="sr-only"
                />
                <span
                  aria-hidden
                  className={cn(
                    'mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ring-2 ring-inset',
                    on
                      ? o.mode === 'fresh'
                        ? 'bg-danger text-on-danger ring-danger'
                        : 'bg-brand text-on-brand ring-brand'
                      : 'ring-border-strong',
                  )}
                >
                  {on && <Check className="size-3" strokeWidth={3.5} />}
                </span>
                <span className="flex min-w-0 flex-col gap-1">
                  <span
                    className={cn(
                      'font-bold text-[15px]',
                      o.mode === 'fresh' && on && 'text-danger',
                    )}
                  >
                    {o.title}
                  </span>
                  <span className="text-[13px] text-ink-muted">
                    {disabled
                      ? 'Every workout on it is done, so there’s nothing to pick up.'
                      : o.mode === 'continue'
                        ? `Carries on at week ${item.resumeWeek} of ${item.durationWeeks}. Everything logged stays.`
                        : o.hint(firstName)}
                  </span>
                </span>
              </label>
            )
          })}
        </fieldset>
        <Field
          label={mode === 'continue' ? `Week ${week} starts on` : 'Week 1 starts on'}
          hint={`Runs until ${formatDay(lastDay)}`}
        >
          {(id) => <DatePicker id={id} value={startDate} onChange={setStartDate} />}
        </Field>
        {mode === 'fresh' && !nothingLogged && (
          <div>
            <p className="font-semibold text-[14px]">This is deleted for good:</p>
            <ImpactList impact={item.impact} />
          </div>
        )}
        {restart.isError && (
          <p role="alert" className="font-semibold text-danger">
            {restart.error instanceof ApiError
              ? restart.error.message
              : 'Could not restart it. Try again.'}
          </p>
        )}
        <Button
          type="submit"
          size="lg"
          variant={mode === 'fresh' && !nothingLogged ? 'danger' : 'primary'}
          loading={restart.isPending && !confirming}
          icon={<RotateCcw className="size-5" aria-hidden />}
        >
          {mode === 'fresh' && !nothingLogged ? 'Delete history and restart' : 'Restart program'}
        </Button>
      </form>
      <ConfirmDialog
        open={confirming}
        title={`Start ${item.programName} fresh?`}
        confirmLabel="Delete and restart"
        loading={restart.isPending}
        onConfirm={() => restart.mutate()}
        onClose={() => setConfirming(false)}
      >
        <p>
          Everything {firstName} logged on it is deleted for good, with your likes and comments on
          those workouts. Your chat with {firstName} isn’t touched.
        </p>
        <ImpactList impact={item.impact} />
      </ConfirmDialog>
    </>
  )
}

function DeletePastDialog({
  item,
  onClose,
  userId,
  name,
}: {
  item: PastProgram | null
  onClose: () => void
  userId: number
  name: string
}) {
  const queryClient = useQueryClient()
  const [typed, setTyped] = useState('')
  const firstName = firstNameOf(name)
  const remove = useMutation({
    mutationFn: (enrollmentId: number) =>
      api(`/admin/users/${userId}/enrollments/${enrollmentId}`, { method: 'DELETE' }),
    onSuccess: () => {
      void invalidatePerson(queryClient, userId)
      toast({
        title: 'Deleted for good',
        description: `${item?.programName} and its history are gone.`,
      })
      close()
    },
  })
  function close() {
    setTyped('')
    remove.reset()
    onClose()
  }
  return (
    <ConfirmDialog
      open={item !== null}
      title={`Delete ${item?.programName ?? 'this program'} from ${firstName}’s history?`}
      confirmLabel="Delete for good"
      loading={remove.isPending}
      confirmDisabled={typed.trim().toUpperCase() !== 'DELETE'}
      onConfirm={() => item && remove.mutate(item.enrollmentId)}
      onClose={close}
    >
      {item && (
        <>
          <p>Everything {firstName} logged on it is deleted for good:</p>
          <ImpactList impact={item.impact} />
          <p className="mt-3 text-[14px]">
            The program itself stays in your library, and your chat with {firstName} isn’t touched.
          </p>
          <div className="mt-4">
            <Field label="Type DELETE to confirm" hint="This can’t be undone.">
              {(id) => (
                <Input
                  id={id}
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  placeholder="DELETE"
                  autoComplete="off"
                  className="font-bold tracking-wider uppercase"
                />
              )}
            </Field>
          </div>
        </>
      )}
      {remove.isError && (
        <p role="alert" className="mt-3 font-semibold text-danger">
          {remove.error instanceof ApiError
            ? remove.error.message
            : 'Could not delete it. Try again.'}
        </p>
      )}
    </ConfirmDialog>
  )
}
