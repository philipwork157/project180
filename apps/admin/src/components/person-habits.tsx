import { ApiError, api, personHabitsQuery } from '@project180/client'
import {
  type ChecklistKind,
  type Habit,
  type HabitDayStatus,
  type HabitInput,
  type HabitWeek,
  type HabitWeekRow,
  habitTitle,
  habitWeekRows,
  MAX_HABITS,
  stepsLabel,
  WEEKDAY_SHORT,
  weekdayIndex,
} from '@project180/shared'
import {
  Button,
  Card,
  ConfirmDialog,
  cn,
  Drawer,
  HabitForm,
  IconButton,
  StepGoalForm,
  toast,
} from '@project180/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, Check, Droplet, Footprints, Pencil, Plus, Sparkles } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useCanChange } from './can-change'
import { WaterGoalForm } from './person-water'

const KIND_ICON: Record<ChecklistKind, ReactNode> = {
  water: <Droplet aria-hidden />,
  steps: <Footprints aria-hidden />,
  activity: <Activity aria-hidden />,
  custom: <Sparkles aria-hidden />,
}

const KIND_TINT: Record<ChecklistKind, string> = {
  water: 'bg-steel/20 text-steel-text',
  steps: 'bg-clay/20 text-clay-text',
  activity: 'bg-clay/20 text-clay-text',
  custom: 'bg-sand/20 text-sand-text',
}

const STATUS_LABEL: Record<HabitDayStatus, string> = {
  done: 'done',
  missed: 'not done',
  open: 'not done yet',
  off: 'not due',
}

type Editing = { at: 'water' } | { at: 'steps' } | { at: 'habit'; habit: Habit | null }

const firstNameOf = (name: string) => name.split(' ')[0] ?? name

const dayName = (date: string) =>
  new Intl.DateTimeFormat('en-ZA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`))

/**
 * A client's daily habits on their Overview: the water and step goals and the habits you add
 * ("Cycle 45 min", "8 hours sleep"), each with the last 7 days. They tick these off in the app;
 * water and steps count from what they log, and a ticked activity is logged with its calories.
 */
export function HabitsCard({ userId, name }: { userId: number; name: string }) {
  const canChange = useCanChange()
  const query = useQuery(personHabitsQuery(userId))
  const [editing, setEditing] = useState<Editing | null>(null)
  const week = query.data
  const first = firstNameOf(name)
  const rows = week ? habitWeekRows(week) : []
  const byKey = new Map(rows.map((r) => [r.key, r]))
  const close = () => setEditing(null)

  return (
    <Card className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
          <h2 className="font-bold text-[17px]">Daily habits</h2>
          <p className="text-[14px] text-ink-muted">
            What {first} ticks off each day in the app, over the last 7 days. Water and steps count
            from what they log; ticking an activity logs it with its calories.
          </p>
        </div>
        {canChange && (
          <Button
            variant="secondary"
            className="max-sm:w-full"
            icon={<Plus className="size-4" aria-hidden />}
            disabled={!week || week.habits.length >= MAX_HABITS}
            onClick={() => setEditing({ at: 'habit', habit: null })}
          >
            Add habit
          </Button>
        )}
      </div>

      {query.isError ? (
        <p className="rounded-md bg-surface-raised p-4 text-[14px] text-ink-muted">
          Couldn’t load their habits. Try again.
        </p>
      ) : !week ? (
        <div className="h-40 animate-pulse rounded-md bg-surface-raised" />
      ) : (
        <>
          <ul className="flex w-full flex-col">
            <GoalRow
              row={byKey.get('water')}
              kind="water"
              empty="Water · no daily goal"
              week={week}
              onEdit={() => setEditing({ at: 'water' })}
            />
            <GoalRow
              row={byKey.get('steps')}
              kind="steps"
              empty="Steps · no daily goal"
              week={week}
              onEdit={() => setEditing({ at: 'steps' })}
            />
            {rows
              .filter((r) => r.habit)
              .map((row) => (
                <HabitRow
                  key={row.key}
                  row={row}
                  week={week}
                  onEdit={() => row.habit && setEditing({ at: 'habit', habit: row.habit })}
                />
              ))}
          </ul>
          {week.habits.length === 0 && (
            <p className="rounded-md bg-surface-raised p-4 text-[14px] text-ink-muted">
              {canChange
                ? `No habits yet. Add an activity like “Cycle 45 min” on set days, or anything else like “8 hours sleep”, and ${first} ticks it off on Today and Fuel.`
                : 'No habits yet.'}
            </p>
          )}
        </>
      )}

      <Drawer
        open={editing?.at === 'water'}
        onClose={close}
        title="Daily water goal"
        description={`How much ${first} aims to drink a day. It's on their checklist, and they can change it in the app too.`}
      >
        {editing?.at === 'water' && week && (
          <WaterGoalForm userId={userId} name={name} goalMl={week.waterGoalMl} onDone={close} />
        )}
      </Drawer>
      <Drawer
        open={editing?.at === 'steps'}
        onClose={close}
        title="Daily step goal"
        description={`How many steps ${first} aims for a day. They tick it off, or type their steps when they did more.`}
      >
        {editing?.at === 'steps' && week && (
          <StepGoalDrawer userId={userId} name={name} steps={week.stepGoal} onDone={close} />
        )}
      </Drawer>
      <Drawer
        open={editing?.at === 'habit'}
        onClose={close}
        title={editing?.at === 'habit' && editing.habit ? 'Change habit' : 'Add a habit'}
        description={`${first} sees it on their checklist on the days you pick.`}
      >
        {editing?.at === 'habit' && (
          <HabitDrawer userId={userId} name={name} habit={editing.habit} onDone={close} />
        )}
      </Drawer>
    </Card>
  )
}

function GoalRow({
  row,
  kind,
  empty,
  week,
  onEdit,
}: {
  row: HabitWeekRow | undefined
  kind: 'water' | 'steps'
  empty: string
  week: HabitWeek
  onEdit: () => void
}) {
  const canChange = useCanChange()
  if (row) return <HabitRow row={row} week={week} onEdit={onEdit} />
  return (
    <li className="flex min-h-16 items-center gap-3 border-border border-t py-3 first:border-t-0">
      <span
        className={cn(
          'grid size-10 shrink-0 place-items-center rounded-full [&_svg]:size-5',
          KIND_TINT[kind],
        )}
      >
        {KIND_ICON[kind]}
      </span>
      <p className="min-w-0 flex-1 font-semibold text-[15px] text-ink-muted">{empty}</p>
      {canChange && (
        <Button variant="secondary" size="sm" onClick={onEdit}>
          Set goal
        </Button>
      )}
    </li>
  )
}

function HabitRow({
  row,
  week,
  onEdit,
}: {
  row: HabitWeekRow
  week: HabitWeek
  onEdit: () => void
}) {
  const canChange = useCanChange()
  return (
    <li className="flex flex-col gap-3 border-border border-t py-3 first:border-t-0 md:flex-row md:items-center md:gap-5">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span
          className={cn(
            'grid size-10 shrink-0 place-items-center rounded-full [&_svg]:size-5',
            KIND_TINT[row.kind],
          )}
        >
          {KIND_ICON[row.kind]}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="font-semibold text-[15px]">{row.title}</p>
          <p className="text-[13px] text-ink-muted">
            {row.habit && !row.habit.byCoach ? `${row.schedule} · Added themselves` : row.schedule}
          </p>
        </div>
        {canChange && (
          <IconButton
            label={`Change ${row.title}`}
            icon={<Pencil aria-hidden />}
            className="size-11 shrink-0 md:hidden"
            onClick={onEdit}
          />
        )}
      </div>
      <div className="flex items-center gap-3 md:gap-4">
        <ol className="flex gap-1 md:gap-1.5" aria-label={`${row.title}, last 7 days`}>
          {row.days.map((d) => (
            <li
              key={d.date}
              className="flex w-6 flex-col items-center gap-1 md:w-7"
              title={`${dayName(d.date)}: ${STATUS_LABEL[d.status]}`}
            >
              <span className="font-bold text-[11px] text-ink-muted" aria-hidden>
                {WEEKDAY_SHORT[weekdayIndex(d.date)]?.charAt(0)}
              </span>
              <span
                className={cn(
                  'grid size-6 place-items-center rounded-full',
                  d.status === 'done' && 'bg-lime text-on-lime',
                  d.status === 'missed' && 'bg-clay/25',
                  d.status === 'open' && 'ring-2 ring-border-strong ring-inset',
                  d.status === 'off' && 'bg-surface-raised',
                  d.date === week.today && 'outline-2 outline-brand-text outline-offset-2',
                )}
              >
                {d.status === 'done' && <Check className="size-3.5" strokeWidth={3} aria-hidden />}
                <span className="sr-only">
                  {dayName(d.date)}: {STATUS_LABEL[d.status]}
                </span>
              </span>
            </li>
          ))}
        </ol>
        <p className="shrink-0 whitespace-nowrap text-[13px] text-ink-muted md:w-24">
          {row.due === 0 ? (
            'Nothing due yet'
          ) : (
            <>
              <span className="font-bold text-ink">
                {row.done} of {row.due}
              </span>{' '}
              days
            </>
          )}
        </p>
      </div>
      {canChange && (
        <IconButton
          label={`Change ${row.title}`}
          icon={<Pencil aria-hidden />}
          className="size-11 shrink-0 max-md:hidden"
          onClick={onEdit}
        />
      )}
    </li>
  )
}

function useWeekReply(userId: number) {
  const queryClient = useQueryClient()
  return (week: HabitWeek) => queryClient.setQueryData(personHabitsQuery(userId).queryKey, week)
}

const failed = (err: unknown) =>
  toast({
    tone: 'error',
    title: 'Couldn’t save it',
    description: err instanceof ApiError ? err.message : undefined,
  })

function StepGoalDrawer({
  userId,
  name,
  steps,
  onDone,
}: {
  userId: number
  name: string
  steps: number | null
  onDone: () => void
}) {
  const reply = useWeekReply(userId)
  const save = useMutation({
    mutationFn: (next: number | null) =>
      api<{ week: HabitWeek }>(`/admin/users/${userId}/habits/step-goal`, {
        method: 'PUT',
        body: { steps: next },
      }),
    onSuccess: ({ week }) => {
      reply(week)
      toast({
        title: week.stepGoal === null ? 'Step goal removed' : 'Step goal saved',
        description: week.stepGoal === null ? name : `${name}: ${stepsLabel(week.stepGoal)} a day`,
      })
      onDone()
    },
    onError: failed,
  })
  return <StepGoalForm steps={steps} saving={save.isPending} onSubmit={(n) => save.mutate(n)} />
}

function HabitDrawer({
  userId,
  name,
  habit,
  onDone,
}: {
  userId: number
  name: string
  habit: Habit | null
  onDone: () => void
}) {
  const reply = useWeekReply(userId)
  const [removing, setRemoving] = useState(false)
  const base = `/admin/users/${userId}/habits`
  const save = useMutation({
    mutationFn: (input: HabitInput) =>
      api<{ week: HabitWeek }>(habit ? `${base}/${habit.id}` : base, {
        method: habit ? 'PUT' : 'POST',
        body: input,
      }),
    onSuccess: ({ week }, input) => {
      reply(week)
      toast({
        title: habit ? 'Habit saved' : 'Habit added',
        description: `${name}: ${habitTitle({
          kind: input.kind,
          label: input.label ?? null,
          activityKind: input.kind === 'activity' ? input.activityKind : null,
          minutes: input.kind === 'activity' ? input.minutes : null,
        })}`,
      })
      onDone()
    },
    onError: failed,
  })
  const remove = useMutation({
    mutationFn: (id: number) => api<{ week: HabitWeek }>(`${base}/${id}`, { method: 'DELETE' }),
    onSuccess: ({ week }) => {
      reply(week)
      toast({ title: 'Habit removed', description: habit ? habitTitle(habit) : undefined })
      setRemoving(false)
      onDone()
    },
    onError: failed,
  })

  return (
    <>
      <HabitForm
        habit={habit}
        saving={save.isPending}
        onSubmit={(input) => save.mutate(input)}
        extra={
          habit && (
            <Button
              type="button"
              variant="ghost"
              className="self-center text-danger hover:bg-danger/10"
              onClick={() => setRemoving(true)}
            >
              Remove this habit
            </Button>
          )
        }
      />
      {habit && (
        <ConfirmDialog
          open={removing}
          title="Remove this habit?"
          confirmLabel="Remove"
          loading={remove.isPending}
          onConfirm={() => remove.mutate(habit.id)}
          onClose={() => setRemoving(false)}
        >
          “{habitTitle(habit)}” comes off {firstNameOf(name)}’s checklist, with its ticks.
          Activities they logged stay on their food log.
        </ConfirmDialog>
      )}
    </>
  )
}
