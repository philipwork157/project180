import { ApiError, habitDayQuery } from '@project180/client'
import {
  daysLabel,
  formatWater,
  type Habit,
  type HabitDay,
  habitTitle,
  MAX_HABITS,
  stepsLabel,
  todayIn,
} from '@project180/shared'
import { Button, ConfirmDialog, cn, HabitForm, StepGoalForm } from '@project180/ui'
import { useQuery } from '@tanstack/react-query'
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Droplet,
  Footprints,
  ListChecks,
  Lock,
  Plus,
  Sparkles,
} from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useRemoveHabit, useSaveHabit, useStepGoal } from '../lib/habits'
import { Sheet } from './sheet'
import { WaterGoalForm } from './water-card'

type View =
  | { at: 'list' }
  | { at: 'water' }
  | { at: 'steps' }
  | { at: 'habit'; habit: Habit | null }

const errorText = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Couldn’t save. Check your signal and try again.'

/**
 * Your daily habits: the water and step goals and anything else to tick off each day. What your
 * coach set is shown but locked (they change it); everything else is yours to set up.
 */
export function MyHabitsSheet({
  open,
  day,
  onClose,
}: {
  open: boolean
  day: HabitDay
  onClose: () => void
}) {
  const [view, setView] = useState<View>({ at: 'list' })
  const close = () => {
    onClose()
    setView({ at: 'list' })
  }
  return (
    <Sheet open={open} onClose={close} label="Daily habits">
      <div className="flex flex-col gap-5 pb-6">
        {view.at === 'list' ? (
          <HabitList day={day} onOpen={setView} />
        ) : (
          <>
            <Button
              variant="ghost"
              size="sm"
              className="-ml-2 h-11 self-start px-2"
              icon={<ChevronLeft className="size-4" aria-hidden />}
              onClick={() => setView({ at: 'list' })}
            >
              Daily habits
            </Button>
            {view.at === 'water' && (
              <WaterGoalForm goalMl={day.waterGoalMl} onDone={() => setView({ at: 'list' })} />
            )}
            {view.at === 'steps' && (
              <StepGoalView steps={day.stepGoal} onDone={() => setView({ at: 'list' })} />
            )}
            {view.at === 'habit' && (
              <HabitView habit={view.habit} onDone={() => setView({ at: 'list' })} />
            )}
          </>
        )}
      </div>
    </Sheet>
  )
}

function HabitList({ day, onOpen }: { day: HabitDay; onOpen: (view: View) => void }) {
  const coach = day.coachName?.split(' ')[0] || 'your coach'
  // With a coach, what they set is theirs: shown here, but only they change it.
  const byCoach = `Set by ${coach}`
  const coachOwns = (habit: Habit) => day.coachName !== null && habit.byCoach
  return (
    <>
      <div className="flex flex-col gap-1">
        <h2 className="font-display font-extrabold text-[24px] leading-7">Daily habits</h2>
        <p className="text-[14px] text-ink-muted">
          They show on Today and Fuel as a checklist: one tap when it’s done, no typing.
          {day.coachName !== null && ` What ${coach} set stays as it is; add your own as well.`}
        </p>
      </div>
      <ul className="flex w-full flex-col">
        <Row
          icon={<Droplet aria-hidden />}
          tint="bg-steel/20 text-steel-text"
          title={day.waterGoalMl === null ? 'Water' : `Drink ${formatWater(day.waterGoalMl)}`}
          detail={
            day.waterGoalMl === null
              ? 'No goal yet'
              : day.waterGoalLocked
                ? `Every day · ${byCoach}`
                : 'Every day'
          }
          action={day.waterGoalMl === null ? 'Set a goal' : 'Change'}
          onClick={day.waterGoalLocked ? undefined : () => onOpen({ at: 'water' })}
        />
        <Row
          icon={<Footprints aria-hidden />}
          tint="bg-clay/20 text-clay-text"
          title={day.stepGoal === null ? 'Steps' : `Walk ${stepsLabel(day.stepGoal)}`}
          detail={
            day.stepGoal === null
              ? 'No goal yet'
              : day.stepGoalLocked
                ? `Every day · ${byCoach}`
                : 'Every day'
          }
          action={day.stepGoal === null ? 'Set a goal' : 'Change'}
          onClick={day.stepGoalLocked ? undefined : () => onOpen({ at: 'steps' })}
        />
        {day.habits.map((habit) => (
          <Row
            key={habit.id}
            icon={habit.kind === 'activity' ? <Activity aria-hidden /> : <Sparkles aria-hidden />}
            tint={
              habit.kind === 'activity' ? 'bg-clay/20 text-clay-text' : 'bg-sand/20 text-sand-text'
            }
            title={habitTitle(habit)}
            detail={
              coachOwns(habit) ? `${daysLabel(habit.days)} · ${byCoach}` : daysLabel(habit.days)
            }
            action="Change"
            onClick={coachOwns(habit) ? undefined : () => onOpen({ at: 'habit', habit })}
          />
        ))}
      </ul>
      <Button
        variant="secondary"
        size="lg"
        block
        disabled={day.habits.length >= MAX_HABITS}
        icon={<Plus className="size-5" aria-hidden />}
        onClick={() => onOpen({ at: 'habit', habit: null })}
      >
        Add a habit
      </Button>
      {day.habits.length >= MAX_HABITS && (
        <p className="text-center text-[13px] text-ink-muted">
          That’s {MAX_HABITS} habits. Remove one to add another.
        </p>
      )}
    </>
  )
}

function Row({
  icon,
  tint,
  title,
  detail,
  action,
  onClick,
}: {
  icon: ReactNode
  tint: string
  title: string
  detail: string
  action: string
  /** None: their coach set it, so it's shown with a lock instead. */
  onClick?: () => void
}) {
  const body = (
    <>
      <span
        className={cn('grid size-10 shrink-0 place-items-center rounded-full [&_svg]:size-5', tint)}
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-semibold text-[15px]">{title}</span>
        <span className="text-[13px] text-ink-muted">{detail}</span>
      </span>
      {onClick ? (
        <span className="inline-flex shrink-0 items-center gap-1 font-bold text-[14px] text-brand-text">
          {action}
          <ChevronRight className="size-4" aria-hidden />
        </span>
      ) : (
        <Lock className="size-4 shrink-0 text-ink-muted" aria-label="Set by your coach" />
      )}
    </>
  )
  const row = '-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 py-2'
  return (
    <li className="border-border border-t first:border-t-0">
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className={cn(row, 'text-left transition hover:bg-surface-raised active:scale-[0.99]')}
        >
          {body}
        </button>
      ) : (
        <div className={row}>{body}</div>
      )}
    </li>
  )
}

function StepGoalView({ steps, onDone }: { steps: number | null; onDone: () => void }) {
  const save = useStepGoal(onDone)
  return (
    <>
      <div>
        <h2 className="font-display font-extrabold text-[24px] leading-7">Daily step goal</h2>
        <p className="mt-1 text-[14px] text-ink-muted">
          Tick it off on the checklist, or type your steps when you did more.
        </p>
      </div>
      <StepGoalForm
        steps={steps}
        saving={save.isPending}
        error={save.isError ? errorText(save.error) : null}
        onSubmit={(n) => save.mutate(n)}
      />
    </>
  )
}

function HabitView({ habit, onDone }: { habit: Habit | null; onDone: () => void }) {
  const save = useSaveHabit(onDone)
  const remove = useRemoveHabit(onDone)
  const [removing, setRemoving] = useState(false)
  return (
    <>
      <h2 className="font-display font-extrabold text-[24px] leading-7">
        {habit ? 'Change habit' : 'Add a habit'}
      </h2>
      <HabitForm
        habit={habit}
        saving={save.isPending}
        error={save.isError ? errorText(save.error) : null}
        onSubmit={(input) => save.mutate({ id: habit?.id ?? null, input })}
        extra={
          habit && (
            <Button
              type="button"
              variant="ghost"
              className="self-center text-danger"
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
          “{habitTitle(habit)}” comes off your checklist. Activities you already logged stay on
          Fuel.
        </ConfirmDialog>
      )}
    </>
  )
}

/** Profile: your daily habits at a glance, with the editor one tap away. */
export function HabitsSetting({ timezone }: { timezone: string }) {
  const day = useQuery(habitDayQuery(todayIn(timezone))).data
  const [open, setOpen] = useState(false)
  if (!day) return null
  const count =
    (day.waterGoalMl === null ? 0 : 1) + (day.stepGoal === null ? 0 : 1) + day.habits.length
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg bg-surface p-5 shadow-card">
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-text">
        <ListChecks className="size-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-bold text-[15px]">Daily habits</p>
        <p className="mt-1 text-[14px] text-ink-muted">
          {count === 0
            ? 'Water, steps and anything else to tick off each day.'
            : `${count} on your checklist each day, on Today and Fuel.`}
        </p>
      </div>
      <Button variant="secondary" className="max-sm:w-full" onClick={() => setOpen(true)}>
        {count === 0 ? 'Set up' : 'Change'}
      </Button>
      <MyHabitsSheet open={open} day={day} onClose={() => setOpen(false)} />
    </div>
  )
}
