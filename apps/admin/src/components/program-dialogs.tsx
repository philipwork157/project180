import { ApiError, api, personProgressQuery } from '@project180/client'
import type { EnrollmentImpact, PersonProgress } from '@project180/shared'
import { Button, ConfirmDialog, DatePicker, Field, Input, toast } from '@project180/ui'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Dumbbell, Heart, MessageSquare, Scale } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { firstNameOf, invalidatePerson, shortDate } from './program-dates'

/**
 * Move the program's start date (day 1). Nothing logged is deleted: the calendar shifts, and
 * workouts already done stay done. To start over from nothing, use Reset progress.
 */
export function StartDateForm({
  userId,
  name,
  progress,
  onDone,
}: {
  userId: number
  name: string
  progress: PersonProgress
  onDone: () => void
}) {
  const queryClient = useQueryClient()
  const [startDate, setStartDate] = useState(progress.plan.today)
  const firstName = name.split(' ')[0] ?? name
  const move = useMutation({
    mutationFn: () =>
      api(`/admin/users/${userId}/program/start-date`, { method: 'POST', body: { startDate } }),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: personProgressQuery(userId).queryKey }),
        queryClient.invalidateQueries({ queryKey: ['enrollments'] }),
      ])
      toast({
        title: 'Start date changed',
        description: `${progress.plan.enrollment.programName} now starts ${shortDate(startDate)}.`,
      })
      onDone()
    },
  })
  const unchanged = startDate === progress.plan.enrollment.startDate
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        move.mutate()
      }}
    >
      <p className="text-[15px] text-ink-muted">
        Day 1 of the program moves to this date and the rest of the calendar follows. Workouts{' '}
        {firstName} already logged are kept.
      </p>
      <Field
        label="Day 1 of the program"
        hint={`Now ${shortDate(progress.plan.enrollment.startDate)}`}
      >
        {(id) => <DatePicker id={id} value={startDate} onChange={setStartDate} />}
      </Field>
      {move.isError && (
        <p role="alert" className="font-semibold text-danger">
          {move.error instanceof ApiError ? move.error.message : 'Could not save. Try again.'}
        </p>
      )}
      <Button type="submit" size="lg" loading={move.isPending} disabled={unchanged}>
        Save start date
      </Button>
    </form>
  )
}

export function ResetProgramDialog({
  open,
  onClose,
  userId,
  name,
  progress,
}: {
  open: boolean
  onClose: () => void
  userId: number
  name: string
  progress: PersonProgress
}) {
  const queryClient = useQueryClient()
  const [startDate, setStartDate] = useState(progress.plan.today)
  const [typed, setTyped] = useState('')
  const reset = useMutation({
    mutationFn: () =>
      api(`/admin/users/${userId}/reset-program`, { method: 'POST', body: { startDate } }),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: personProgressQuery(userId).queryKey }),
        queryClient.invalidateQueries({ queryKey: ['enrollments'] }),
      ])
      toast({
        title: 'Program reset',
        description: `${firstName} starts again on ${shortDate(startDate)}.`,
      })
      close()
    },
  })
  const firstName = name.split(' ')[0] ?? name
  const { impact } = progress

  function close() {
    setTyped('')
    reset.reset()
    onClose()
  }

  return (
    <ConfirmDialog
      open={open}
      title={`Reset ${firstName}’s program?`}
      confirmLabel="Reset everything"
      loading={reset.isPending}
      confirmDisabled={typed.trim().toUpperCase() !== 'RESET'}
      onConfirm={() => reset.mutate()}
      onClose={close}
    >
      <p>
        <b className="text-ink">{progress.plan.enrollment.programName}</b> starts again from day
        one. Everything {firstName} logged on it is deleted for good:
      </p>
      <ImpactList impact={impact} />
      <div className="mt-4 flex flex-col gap-4">
        <Field label="Start again on">
          {(id) => <DatePicker id={id} value={startDate} onChange={setStartDate} />}
        </Field>
        <Field label="Type RESET to confirm" hint="This can’t be undone.">
          {(id) => (
            <Input
              id={id}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="RESET"
              autoComplete="off"
              className="font-bold tracking-wider uppercase"
            />
          )}
        </Field>
      </div>
      {reset.isError && (
        <p role="alert" className="mt-3 font-semibold text-danger">
          {reset.error instanceof ApiError ? reset.error.message : 'Could not reset. Try again.'}
        </p>
      )}
    </ConfirmDialog>
  )
}

export function ArchiveProgramDialog({
  open,
  onClose,
  userId,
  name,
  progress,
}: {
  open: boolean
  onClose: () => void
  userId: number
  name: string
  progress: PersonProgress
}) {
  const queryClient = useQueryClient()
  const firstName = firstNameOf(name)
  const programName = progress.plan.enrollment.programName
  const archive = useMutation({
    mutationFn: () => api(`/admin/users/${userId}/program/archive`, { method: 'POST' }),
    onSuccess: () => {
      void invalidatePerson(queryClient, userId)
      toast({
        title: 'Program archived',
        description: `${programName} and its history are under Past programs.`,
      })
      onClose()
    },
  })
  return (
    <ConfirmDialog
      open={open}
      title={`Archive ${programName}?`}
      tone="primary"
      confirmLabel="Archive program"
      loading={archive.isPending}
      onConfirm={() => archive.mutate()}
      onClose={() => {
        archive.reset()
        onClose()
      }}
    >
      <p>
        It comes off {firstName}’s calendar, but nothing is deleted: {progress.impact.sessions}{' '}
        {progress.impact.sessions === 1 ? 'workout' : 'workouts'} and every set stay in {firstName}
        ’s history and under Past programs here.
      </p>
      <p className="mt-2">
        You can restart it later from Past programs: pick up where {firstName} left off, or start
        again.
      </p>
      {archive.isError && (
        <p role="alert" className="mt-3 font-semibold text-danger">
          {archive.error instanceof ApiError
            ? archive.error.message
            : 'Could not archive it. Try again.'}
        </p>
      )}
    </ConfirmDialog>
  )
}

export function RemoveProgramDialog({
  open,
  onClose,
  userId,
  name,
  progress,
}: {
  open: boolean
  onClose: () => void
  userId: number
  name: string
  progress: PersonProgress
}) {
  const queryClient = useQueryClient()
  const [typed, setTyped] = useState('')
  const firstName = name.split(' ')[0] ?? name
  const programName = progress.plan.enrollment.programName
  const remove = useMutation({
    mutationFn: () => api(`/admin/users/${userId}/program`, { method: 'DELETE' }),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: personProgressQuery(userId).queryKey }),
        queryClient.invalidateQueries({ queryKey: ['enrollments'] }),
      ])
      toast({ title: 'Program removed', description: `${firstName} no longer has ${programName}.` })
      close()
    },
  })
  const { impact } = progress

  function close() {
    setTyped('')
    remove.reset()
    onClose()
  }

  return (
    <ConfirmDialog
      open={open}
      title={`Remove ${programName} from ${firstName}?`}
      confirmLabel="Remove program and data"
      loading={remove.isPending}
      confirmDisabled={typed.trim().toUpperCase() !== 'REMOVE'}
      onConfirm={() => remove.mutate()}
      onClose={close}
    >
      <p>
        {firstName}’s calendar is cleared and everything {firstName} logged on this program is
        deleted for good:
      </p>
      <ImpactList impact={impact} />
      <p className="mt-3 text-[14px]">
        The program itself stays in your library, and you can assign {firstName} a new one
        afterwards. Your chat with {firstName} isn’t touched.
      </p>
      <div className="mt-4">
        <Field label="Type REMOVE to confirm" hint="This can’t be undone.">
          {(id) => (
            <Input
              id={id}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="REMOVE"
              autoComplete="off"
              className="font-bold tracking-wider uppercase"
            />
          )}
        </Field>
      </div>
      {remove.isError && (
        <p role="alert" className="mt-3 font-semibold text-danger">
          {remove.error instanceof ApiError
            ? remove.error.message
            : 'Could not remove it. Try again.'}
        </p>
      )}
    </ConfirmDialog>
  )
}

/** What's deleted for good: workouts, sets, weigh-ins, and your likes and comments on them. */
export function ImpactList({ impact }: { impact: EnrollmentImpact }) {
  return (
    <ul className="mt-3 flex flex-col gap-2 rounded-md bg-danger/10 p-4 font-semibold text-[15px] text-ink">
      <Impact
        icon={<CalendarClock aria-hidden />}
        n={impact.sessions}
        one="workout"
        many="workouts"
      />
      <Impact
        icon={<Dumbbell aria-hidden />}
        n={impact.loggedSets}
        one="logged set"
        many="logged sets"
      />
      {impact.checkins > 0 && (
        <Impact icon={<Scale aria-hidden />} n={impact.checkins} one="weigh-in" many="weigh-ins" />
      )}
      {impact.likes > 0 && (
        <Impact icon={<Heart aria-hidden />} n={impact.likes} one="like" many="likes" />
      )}
      {impact.comments > 0 && (
        <Impact
          icon={<MessageSquare aria-hidden />}
          n={impact.comments}
          one="comment on a workout"
          many="comments on workouts"
        />
      )}
    </ul>
  )
}

function Impact({ icon, n, one, many }: { icon: ReactNode; n: number; one: string; many: string }) {
  return (
    <li className="flex items-center gap-2.5 [&_svg]:size-4 [&_svg]:text-danger">
      {icon}
      <span>
        <b className="tabular">{n}</b> {n === 1 ? one : many}
      </span>
    </li>
  )
}
