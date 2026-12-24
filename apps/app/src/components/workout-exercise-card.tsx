import { myProfileQuery } from '@project180/client'
import {
  enduranceTargets,
  formatDuration,
  hrZone,
  hrZoneLabel,
  MUSCLE_GROUP_LABELS,
  type PreviousSet,
  repsLabel,
  type SessionDetail,
  type SetState,
  toNumber,
  type WorkoutExerciseItem,
} from '@project180/shared'
import { Button, Chip, cn, IconButton, Input, MUSCLE_GROUP_TONE } from '@project180/ui'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeftRight,
  ArrowUp,
  Check,
  HeartPulse,
  Plus,
  StickyNote,
  TrendingUp,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { Fragment, useEffect, useState } from 'react'
import { useExerciseHowTo } from './exercise-how-to'

export function ExerciseCard({
  index,
  grouped = false,
  exercise: ex,
  sets,
  previous,
  onToggle,
  onEdit,
  onCommit,
  onAddSet,
  onSwap,
}: {
  index: number
  /** Inside a superset/circuit block: flatter card, no rest line. */
  grouped?: boolean
  exercise: WorkoutExerciseItem
  sets: SetState[]
  previous: SessionDetail['previous'][number]
  onToggle: (set: SetState) => void
  onEdit: (set: SetState, patch: Partial<SetState>) => void
  onCommit: (set: SetState) => void
  onAddSet: () => void
  /** Machine taken, no equipment: pick another exercise. */
  onSwap: () => void
}) {
  const [showNote, setShowNote] = useState(false)
  const distance = ex.trackingType === 'distance_time'
  // A sled, carry or sandbag: kg and metres.
  const carry = ex.trackingType === 'weight_distance'
  const timed = ex.trackingType === 'time' || distance
  // Cardio time is logged in minutes (a 20-minute ride), everything else in seconds.
  const inMinutes = ex.muscleGroup === 'cardio'
  // Bodyweight in this workout: reps only, even if the exercise usually has a weight.
  const repsOnly = ex.trackingType === 'reps' || ex.bodyweight
  const complete = sets.length > 0 && sets.every((s) => s.done)
  // Their own heart rate and FTP turn "Zone 2" and "90% FTP" into beats and watts.
  const me = useQuery({ ...myProfileQuery, staleTime: 10 * 60_000 }).data ?? null
  const endurance = enduranceTargets(ex, me)
  const zoneBpm = hrZoneLabel(ex.targetHrZone, me?.maxHr, me?.restingHr)
  // Cardio can also log heart rate, watts and climb from a watch or bike computer.
  const [extras, setExtras] = useState(() => sets.some((s) => s.hr || s.watts || s.climb))
  const base = carry
    ? `${ex.targetSets} × ${ex.targetDistanceM != null ? `${Math.round(ex.targetDistanceM)} m` : '–'}`
    : distance && ex.targetDistanceM != null
      ? `${ex.targetSets} × ${formatKm(ex.targetDistanceM)}`
      : timed
        ? ex.targetSeconds == null
          ? `${ex.targetSets} × –`
          : ex.targetSets === 1
            ? timeLabel(ex.targetSeconds)
            : `${ex.targetSets} × ${timeLabel(ex.targetSeconds)}`
        : ex.targetRepsPerSet?.length
          ? `${repsLabel(ex)} reps${ex.bodyweight ? ' · bodyweight' : ''}`
          : `${ex.targetSets} × ${repsLabel(ex)}${repsLabel(ex) === 'max' ? ' reps' : ''}${ex.bodyweight ? ' · bodyweight' : ''}`
  // Each target stays in one piece ("145–159 bpm"), the line only breaks between them.
  const target = [base, ...endurance].map((t, i) => (
    <span key={t} className="whitespace-nowrap">
      {i > 0 && ' · '}
      {t}
    </span>
  ))
  // Progressive overload: every set hit its target (or the top of the range) last time, so suggest going heavier.
  const topReps = ex.targetRepsMax ?? ex.targetRepsMin
  const targetFor = (i: number) => ex.targetRepsPerSet?.[i] ?? topReps ?? 0
  const heaviest = Math.max(0, ...previous.map((p) => p.weightKg ?? 0))
  const goHeavier =
    !timed &&
    !repsOnly &&
    topReps !== null &&
    heaviest > 0 &&
    previous.length >= ex.targetSets &&
    previous.every((p, i) => (p.reps ?? 0) >= targetFor(i))
  const suggestion = heaviest + (heaviest >= 20 ? 2.5 : 1)
  const howTo = useExerciseHowTo(ex)
  // Only the columns this exercise logs; "Previous" only once there's a last time to show.
  const hasPrevious = previous.some((p) => previousLabel(p, timed, repsOnly, carry) !== null)
  const fields: string[] = carry
    ? ['kg', 'Metres']
    : distance
      ? ['km', inMinutes ? 'Minutes' : 'Seconds']
      : timed
        ? [inMinutes ? 'Minutes' : 'Seconds']
        : repsOnly
          ? ['Reps']
          : ['kg', 'Reps']
  // Last time stays narrow, right next to the set number; the inputs take the rest of the row,
  // so a wide card never has an empty gap in the middle. No last time: no column at all.
  const rowColumns = {
    gridTemplateColumns: [
      '28px',
      ...(hasPrevious ? ['minmax(4.5rem,7.5rem)'] : []),
      ...fields.map(() => 'minmax(0,1fr)'),
      '48px',
    ].join(' '),
  }

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index, 6) * 0.04 }}
      className={cn(
        'rounded-lg bg-surface p-4 transition',
        !grouped && 'shadow-card',
        complete && 'ring-2 ring-lime',
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            'tabular grid size-8 shrink-0 place-items-center rounded-full font-extrabold text-[13px]',
            complete ? 'bg-lime text-on-lime' : 'bg-brand-soft text-brand-text',
          )}
        >
          {complete ? <Check className="size-4" strokeWidth={3} aria-hidden /> : index + 1}
        </span>
        {howTo.thumbnail}
        <div className="min-w-0 flex-1">
          <h2 className="font-bold text-[18px] leading-6">{ex.exerciseName}</h2>
          {ex.swappedFrom && (
            <p className="mt-0.5 flex items-center gap-1.5 font-semibold text-[13px] text-ink-muted">
              <ArrowLeftRight className="size-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">Swapped from {ex.swappedFrom.exerciseName}</span>
            </p>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Chip tone={MUSCLE_GROUP_TONE[ex.muscleGroup]} className="h-6 text-[12px]">
              {MUSCLE_GROUP_LABELS[ex.muscleGroup]}
            </Chip>
            <span className="font-semibold text-[13px] text-ink-muted">
              {target}
              {!grouped && (
                <span className="whitespace-nowrap">
                  {' '}
                  · rest {ex.restSeconds ? formatDuration(ex.restSeconds) : 'none'}
                </span>
              )}
            </span>
            {howTo.watchButton}
          </div>
          {goHeavier && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-pill bg-lime/15 px-3 py-1 font-bold text-[13px] text-lime-text">
              <TrendingUp className="size-4 shrink-0" aria-hidden />
              {ex.targetRepsPerSet?.length
                ? 'Every set hit its target'
                : `${topReps} reps on every set`}{' '}
              last time. Try {suggestion} kg
            </p>
          )}
        </div>
        {!complete && (
          <IconButton
            label="Swap exercise"
            icon={<ArrowLeftRight aria-hidden />}
            size="lg"
            className="-mt-1 -mr-1 bg-transparent"
            onClick={onSwap}
          />
        )}
        {ex.notes && (
          <button
            type="button"
            aria-label="Show note"
            aria-expanded={showNote}
            onClick={() => setShowNote(!showNote)}
            className="grid size-9 place-items-center rounded-sm text-sand-text"
          >
            <StickyNote className="size-5" aria-hidden />
          </button>
        )}
      </div>
      {hrZone(ex.targetHrZone) && (
        <p className="mt-3 rounded-md bg-steel/10 p-3 text-[14px]">
          <span className="font-bold">
            Zone {ex.targetHrZone}
            {zoneBpm && ` (${zoneBpm})`}:
          </span>{' '}
          {hrZone(ex.targetHrZone)?.feel}
        </p>
      )}
      {showNote && ex.notes && (
        <p className="mt-3 rounded-md bg-sand/15 p-3 text-[14px]">{ex.notes}</p>
      )}

      <div
        style={rowColumns}
        className={cn(
          ROW_GRID,
          'mt-4 px-1 font-extrabold text-[11px] text-ink-muted uppercase tracking-[0.08em]',
        )}
      >
        <span>Set</span>
        {hasPrevious && <span className="pl-1">Last time</span>}
        {fields.map((f) => (
          <span key={f} className="text-center">
            {f}
          </span>
        ))}
        <span />
      </div>
      <ul className="mt-1 flex flex-col gap-2">
        {sets.map((s, i) => {
          const prev = previous[i]
          const prevText = previousLabel(prev, timed, repsOnly, carry)
          const gain =
            !timed && !repsOnly && prev?.weightKg ? (toNumber(s.weight) ?? 0) - prev.weightKg : 0
          return (
            <Fragment key={s.clientUuid}>
              <li
                style={rowColumns}
                className={cn(
                  ROW_GRID,
                  'rounded-md p-1 transition-colors',
                  s.done && 'bg-surface-raised',
                )}
              >
                <span className="tabular pl-1.5 font-bold font-display text-[18px] text-ink-muted">
                  {s.setNumber}
                </span>
                {prev && prevText ? (
                  <button
                    type="button"
                    aria-label={`Use last time's numbers for set ${s.setNumber}: ${prevText}`}
                    onClick={() => {
                      const patch = {
                        weight: prev.weightKg?.toString() ?? s.weight,
                        reps: prev.reps?.toString() ?? s.reps,
                        seconds: prev.durationSeconds?.toString() ?? s.seconds,
                        distance:
                          prev.distanceM != null
                            ? String(Math.round(prev.distanceM) / 1000)
                            : s.distance,
                        metres:
                          carry && prev.distanceM != null
                            ? String(Math.round(prev.distanceM))
                            : s.metres,
                      }
                      navigator.vibrate?.(10)
                      onEdit(s, patch)
                      onCommit({ ...s, ...patch })
                    }}
                    className="tabular h-12 min-w-0 truncate rounded-sm px-1 text-left font-semibold text-[14px] text-ink-muted transition hover:bg-surface-raised hover:text-ink active:scale-95"
                  >
                    {prevText}
                  </button>
                ) : hasPrevious ? (
                  <span />
                ) : null}
                {distance ? (
                  <NumberCell
                    label={`Set ${s.setNumber} distance in km`}
                    decimal
                    value={s.distance ?? ''}
                    onChange={(v) => onEdit(s, { distance: v })}
                    onBlur={() => onCommit(s)}
                  />
                ) : timed ? (
                  <TimeCell set={s} minutes={inMinutes} onEdit={onEdit} onCommit={onCommit} />
                ) : repsOnly ? null : (
                  <div className="relative min-w-0">
                    <NumberCell
                      label={`Set ${s.setNumber} weight in kg`}
                      decimal
                      value={s.weight}
                      onChange={(v) => onEdit(s, { weight: v })}
                      onBlur={() => onCommit(s)}
                    />
                    <AnimatePresence>
                      {gain > 0 && (
                        <motion.span
                          key="gain"
                          initial={{ opacity: 0, scale: 0.5, y: 4 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.5 }}
                          className="tabular -top-2 pointer-events-none absolute right-1 inline-flex items-center gap-0.5 rounded-pill bg-lime px-1.5 py-px font-extrabold text-[10px] text-on-lime shadow-card"
                        >
                          <ArrowUp className="size-2.5" strokeWidth={3.5} aria-hidden />
                          {+gain.toFixed(2)} kg
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>
                )}
                {carry ? (
                  <NumberCell
                    label={`Set ${s.setNumber} distance in metres`}
                    value={s.metres ?? ''}
                    onChange={(v) => onEdit(s, { metres: v })}
                    onBlur={() => onCommit(s)}
                  />
                ) : distance ? (
                  <TimeCell set={s} minutes={inMinutes} onEdit={onEdit} onCommit={onCommit} />
                ) : timed ? null : (
                  <NumberCell
                    label={`Set ${s.setNumber} reps`}
                    value={s.reps}
                    onChange={(v) => onEdit(s, { reps: v })}
                    onBlur={() => onCommit(s)}
                  />
                )}
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  aria-pressed={s.done}
                  aria-label={s.done ? `Undo set ${s.setNumber}` : `Complete set ${s.setNumber}`}
                  onClick={() => onToggle(s)}
                  className={cn(
                    'relative grid size-12 place-items-center rounded-sm transition-colors',
                    s.done
                      ? 'bg-lime text-on-lime'
                      : 'bg-surface-raised text-ink-muted ring-[1.5px] ring-border-strong ring-inset',
                  )}
                >
                  <motion.span
                    key={s.done ? 'done' : 'todo'}
                    initial={s.done ? { scale: 0.5 } : false}
                    animate={{ scale: [0.5, 1.2, 1] }}
                    transition={{ duration: 0.4 }}
                  >
                    <Check className="size-6" strokeWidth={3} aria-hidden />
                  </motion.span>
                  {s.sync === 'failed' && (
                    <span
                      className="-top-1 -right-1 absolute size-3 rounded-full bg-sand ring-2 ring-surface"
                      title="Not saved yet"
                    />
                  )}
                </motion.button>
              </li>
              {timed && extras && (
                <li className="grid grid-cols-3 gap-1.5 pb-1 pl-9 sm:gap-2">
                  <ExtraCell
                    label="Avg HR"
                    aria={`Set ${s.setNumber} average heart rate`}
                    value={s.hr ?? ''}
                    onChange={(hr) => onEdit(s, { hr })}
                    onBlur={() => onCommit(s)}
                  />
                  <ExtraCell
                    label="Watts"
                    aria={`Set ${s.setNumber} average watts`}
                    value={s.watts ?? ''}
                    onChange={(watts) => onEdit(s, { watts })}
                    onBlur={() => onCommit(s)}
                  />
                  <ExtraCell
                    label="Climb m"
                    aria={`Set ${s.setNumber} climb in metres`}
                    value={s.climb ?? ''}
                    onChange={(climb) => onEdit(s, { climb })}
                    onBlur={() => onCommit(s)}
                  />
                </li>
              )}
            </Fragment>
          )
        })}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          icon={<Plus className="size-4" aria-hidden />}
          onClick={onAddSet}
        >
          Add set
        </Button>
        {timed && (
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={extras}
            icon={<HeartPulse className="size-4 text-steel-text" aria-hidden />}
            onClick={() => setExtras(!extras)}
          >
            {extras ? 'Hide heart rate & power' : 'Add heart rate & power'}
          </Button>
        )}
      </div>
      {howTo.sheet}
    </motion.section>
  )
}

/** Columns come from each card's `rowColumns` (only what that exercise logs). */
const ROW_GRID = 'grid items-center gap-1.5 sm:gap-2'

/** What you did on this set last time, e.g. "40 × 10". */
const formatKm = (m: number) => `${Math.round(m) / 1000} km`

function previousLabel(
  p: PreviousSet | undefined,
  timed: boolean,
  repsOnly: boolean,
  carry = false,
): string | null {
  if (!p) return null
  if (carry)
    return p.distanceM != null || p.weightKg != null
      ? `${p.weightKg ?? '–'} × ${p.distanceM != null ? Math.round(p.distanceM) : '–'} m`
      : null
  if (p.distanceM != null)
    return `${formatKm(p.distanceM)}${p.durationSeconds ? ` · ${formatDuration(p.durationSeconds)}` : ''}`
  if (timed) return p.durationSeconds !== null ? timeLabel(p.durationSeconds) : null
  if (repsOnly || p.weightKg === null) return p.reps !== null ? `${p.reps} reps` : null
  return `${p.weightKg} × ${p.reps ?? '–'}`
}

/** "20 min", "1:30", "45s". */
function timeLabel(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  return seconds % 60 === 0 ? `${seconds / 60} min` : formatDuration(seconds)
}

/** A set's time, typed in minutes for cardio (kept as seconds underneath) or in seconds. */
function TimeCell({
  set,
  minutes,
  onEdit,
  onCommit,
}: {
  set: SetState
  minutes: boolean
  onEdit: (set: SetState, patch: Partial<SetState>) => void
  onCommit: (set: SetState) => void
}) {
  const [text, setText] = useState(() => {
    const n = toNumber(set.seconds)
    return n === null ? '' : String(+(n / 60).toFixed(2))
  })
  // Filled from elsewhere (last time's numbers): show the new value.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the stored value changes
  useEffect(() => {
    const n = toNumber(set.seconds)
    const typed = toNumber(text)
    if (n === null ? typed !== null : typed === null || Math.round(typed * 60) !== n) {
      setText(n === null ? '' : String(+(n / 60).toFixed(2)))
    }
  }, [set.seconds])
  if (!minutes) {
    return (
      <NumberCell
        label={`Set ${set.setNumber} seconds`}
        value={set.seconds}
        onChange={(v) => onEdit(set, { seconds: v })}
        onBlur={() => onCommit(set)}
      />
    )
  }
  return (
    <NumberCell
      label={`Set ${set.setNumber} minutes`}
      decimal
      value={text}
      onChange={(v) => {
        setText(v)
        const n = toNumber(v)
        onEdit(set, { seconds: n === null ? '' : String(Math.round(n * 60)) })
      }}
      onBlur={() => onCommit(set)}
    />
  )
}

/** A small optional box under a cardio set (heart rate, watts, climb), with its label inside. */
function ExtraCell({
  label,
  aria,
  value,
  onChange,
  onBlur,
}: {
  label: string
  aria: string
  value: string
  onChange: (value: string) => void
  onBlur: () => void
}) {
  // The label sits inside the box on the left, so each small box says what it is.
  return (
    <span className="relative block min-w-0">
      <span
        aria-hidden
        className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-2.5 font-extrabold text-[10px] text-ink-muted uppercase tracking-[0.06em]"
      >
        {label}
      </span>
      <Input
        aria-label={aria}
        inputMode="numeric"
        value={value}
        placeholder="–"
        onFocus={(e) => e.target.select()}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
        onBlur={onBlur}
        className="tabular pr-2.5 pl-16 text-right font-bold font-display text-[17px] ring-border"
      />
    </span>
  )
}

function NumberCell({
  label,
  value,
  decimal = false,
  onChange,
  onBlur,
}: {
  label: string
  value: string
  decimal?: boolean
  onChange: (value: string) => void
  onBlur: () => void
}) {
  return (
    <Input
      aria-label={label}
      inputMode={decimal ? 'decimal' : 'numeric'}
      value={value}
      placeholder="–"
      onFocus={(e) => e.target.select()}
      onChange={(e) => onChange(e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))}
      onBlur={onBlur}
      className="tabular h-12 px-0 text-center font-bold font-display text-[22px] ring-border"
    />
  )
}
