import {
  ACTIVITY_KIND_LABELS,
  ACTIVITY_KINDS,
  type ActivityKind,
  daysLabel,
  EVERY_DAY,
  type Habit,
  type HabitInput,
  type HabitKind,
  MAX_ACTIVITY_MINUTES,
  MAX_HABIT_LABEL,
  MAX_STEP_GOAL,
  MIN_STEP_GOAL,
  STEP_GOAL_PRESETS,
  stepsLabel,
  WEEKDAY_SHORT,
  WEEKDAYS,
  WEEKENDS,
} from '@project180/shared'
import { type FormEvent, type ReactNode, useState } from 'react'
import { Button } from './button'
import { ChoiceChips, MultiChoiceChips } from './choice'
import { Field, Input, Select } from './field'

// The forms behind daily habits, the same in the phone app (in a sheet) and the dashboard (in a
// drawer): one habit (an activity or anything else, on which days) and the daily step goal.

const KIND_OPTIONS: Array<{ value: HabitKind; label: string }> = [
  { value: 'activity', label: 'An activity' },
  { value: 'custom', label: 'Something else' },
]

type DayPick = 'every' | 'weekdays' | 'weekends' | 'pick'

const DAY_OPTIONS: Array<{ value: DayPick; label: string }> = [
  { value: 'every', label: 'Every day' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekends', label: 'Weekends' },
  { value: 'pick', label: 'Pick days' },
]

const WEEKDAY_OPTIONS = WEEKDAY_SHORT.map((label, i) => ({ value: String(i), label }))

const pickFor = (days: number): DayPick =>
  days === EVERY_DAY
    ? 'every'
    : days === WEEKDAYS
      ? 'weekdays'
      : days === WEEKENDS
        ? 'weekends'
        : 'pick'

const maskFor = (pick: DayPick, picked: string[]) =>
  pick === 'every'
    ? EVERY_DAY
    : pick === 'weekdays'
      ? WEEKDAYS
      : pick === 'weekends'
        ? WEEKENDS
        : picked.reduce((mask, i) => mask | (1 << Number(i)), 0)

const bitsOf = (days: number) =>
  WEEKDAY_SHORT.map((_, i) => String(i)).filter((i) => ((days >> Number(i)) & 1) === 1)

/**
 * Add or change a habit. An activity is logged on Fuel with its calories when ticked; anything
 * else ("8 hours sleep", "Stretch 10 minutes") is just ticked off.
 */
export function HabitForm({
  habit,
  saving,
  error,
  submitLabel,
  onSubmit,
  extra,
}: {
  habit: Habit | null
  saving: boolean
  error?: string | null
  submitLabel?: string
  onSubmit: (input: HabitInput) => void
  /** Shown under the save button (e.g. Remove). */
  extra?: ReactNode
}) {
  const [kind, setKind] = useState<HabitKind>(habit?.kind ?? 'activity')
  const [activity, setActivity] = useState<ActivityKind>(habit?.activityKind ?? 'walk')
  const [minutes, setMinutes] = useState(String(habit?.minutes ?? 30))
  const [label, setLabel] = useState(habit?.label ?? '')
  const [pick, setPick] = useState<DayPick>(pickFor(habit?.days ?? EVERY_DAY))
  const [picked, setPicked] = useState<string[]>(habit ? bitsOf(habit.days) : [])
  const mins = Number(minutes)
  const badMinutes = !Number.isInteger(mins) || mins < 1 || mins > MAX_ACTIVITY_MINUTES
  const days = maskFor(pick, picked)
  const invalid = days === 0 || (kind === 'activity' ? badMinutes : label.trim().length === 0)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (invalid) return
    onSubmit(
      kind === 'activity'
        ? { kind, activityKind: activity, minutes: mins, label: label.trim() || null, days }
        : { kind, label: label.trim(), days },
    )
  }

  return (
    <form className="flex flex-col gap-5" onSubmit={submit}>
      <ChoiceChips
        label="What kind of habit"
        options={KIND_OPTIONS}
        value={kind}
        onChange={(v) => v && setKind(v)}
      />
      {kind === 'activity' ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Field label="Activity">
            {(id) => (
              <Select
                id={id}
                value={activity}
                onChange={(e) => setActivity(e.target.value as ActivityKind)}
              >
                {ACTIVITY_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {ACTIVITY_KIND_LABELS[k]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="Minutes"
            error={minutes !== '' && badMinutes ? `1 to ${MAX_ACTIVITY_MINUTES}` : undefined}
          >
            {(id) => (
              <Input
                id={id}
                inputMode="numeric"
                enterKeyHint="done"
                autoComplete="off"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value.replace(/\D/g, ''))}
                className="tabular"
              />
            )}
          </Field>
        </div>
      ) : null}
      <Field
        label={kind === 'activity' ? 'Name (optional)' : 'What to do'}
        hint={
          kind === 'activity'
            ? 'Ticking it logs the activity on Fuel, so its calories count.'
            : 'For example “8 hours sleep” or “Stretch 10 minutes”.'
        }
      >
        {(id) => (
          <Input
            id={id}
            value={label}
            maxLength={MAX_HABIT_LABEL}
            placeholder={kind === 'activity' ? 'e.g. Morning ride' : 'e.g. 8 hours sleep'}
            onChange={(e) => setLabel(e.target.value)}
          />
        )}
      </Field>
      <div className="flex flex-col gap-3">
        <p className="font-bold text-[13px] text-ink">Which days</p>
        <ChoiceChips
          label="Which days"
          options={DAY_OPTIONS}
          value={pick}
          onChange={(v) => {
            if (!v) return
            // Picking days starts from what was chosen (Weekdays, Weekends), or from no days
            // after "Every day", so a tap adds a day instead of taking one away.
            if (v === 'pick' && pick !== 'pick')
              setPicked(pick === 'every' ? [] : bitsOf(maskFor(pick, [])))
            setPick(v)
          }}
        />
        {pick === 'pick' && (
          <MultiChoiceChips
            label="Pick the days"
            options={WEEKDAY_OPTIONS}
            value={picked}
            onChange={setPicked}
          />
        )}
        <p className="font-semibold text-[13px] text-ink-muted">
          {days === 0 ? 'Pick at least one day.' : daysLabel(days)}
        </p>
      </div>
      {error && (
        <p role="alert" className="font-semibold text-[14px] text-danger">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" block disabled={invalid} loading={saving}>
        {submitLabel ?? (habit ? 'Save habit' : 'Add habit')}
      </Button>
      {extra}
    </form>
  )
}

const STEP_OPTIONS = STEP_GOAL_PRESETS.map((n) => ({ value: String(n), label: stepsLabel(n) }))

/** The daily step goal: pick one or type your own. */
export function StepGoalForm({
  steps,
  saving,
  error,
  onSubmit,
}: {
  steps: number | null
  saving: boolean
  error?: string | null
  onSubmit: (steps: number | null) => void
}) {
  const [text, setText] = useState(String(steps ?? 10000))
  const n = Number(text)
  const invalid = !Number.isInteger(n) || n < MIN_STEP_GOAL || n > MAX_STEP_GOAL
  const preset = STEP_OPTIONS.some((o) => o.value === text) ? text : null

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!invalid) onSubmit(n)
      }}
    >
      <ChoiceChips
        label="Pick a goal"
        options={STEP_OPTIONS}
        value={preset}
        onChange={(v) => v && setText(v)}
        className="no-scrollbar flex-nowrap overflow-x-auto [&>button]:shrink-0 [&>button]:whitespace-nowrap"
      />
      <Field
        label="Steps a day"
        hint={`Between ${stepsLabel(MIN_STEP_GOAL)} and ${stepsLabel(MAX_STEP_GOAL)}.`}
        error={text !== '' && invalid ? 'Enter a number of steps, e.g. 10000' : undefined}
      >
        {(id) => (
          <Input
            id={id}
            inputMode="numeric"
            enterKeyHint="done"
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value.replace(/\D/g, ''))}
            className="tabular"
          />
        )}
      </Field>
      {error && (
        <p role="alert" className="font-semibold text-[14px] text-danger">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" block disabled={invalid} loading={saving}>
        Save goal
      </Button>
      {steps !== null && (
        <Button
          type="button"
          variant="ghost"
          className="self-center"
          disabled={saving}
          onClick={() => onSubmit(null)}
        >
          Remove the goal
        </Button>
      )}
    </form>
  )
}
