import { exercisesQuery } from '@project180/client'
import {
  formatDuration,
  HR_ZONES,
  hrZone,
  MUSCLE_GROUP_LABELS,
  RPE_LABELS,
  WORKOUT_SECTION_LABELS,
  WORKOUT_SECTIONS,
  type WorkoutSection,
} from '@project180/shared'
import { Chip, cn, IconButton, Input, MUSCLE_GROUP_TONE, Select } from '@project180/ui'
import { useQuery } from '@tanstack/react-query'
import {
  Check,
  GripVertical,
  HeartPulse,
  Link2,
  ListOrdered,
  StickyNote,
  Unlink,
  X,
} from 'lucide-react'
import { Reorder, useDragControls } from 'motion/react'
import type { ReactNode } from 'react'
import { Stepper } from './controls'
import { VideoButton } from './video-dialog'
import {
  fillReps,
  type GroupSettings,
  parsePace,
  type Row,
  type RowGroup,
  showPace,
} from './workout-draft'
import { GroupHeader, SectionHeading } from './workout-group-header'

export const REST_OPTIONS = [0, 30, 45, 60, 90, 120, 150, 180, 240, 300]

export function ExerciseRow({
  row,
  index,
  sectionStart,
  disabled,
  group,
  hasNext,
  linkedToNext,
  onLinkNext,
  onUnlinkNext,
  onGroupChange,
  onUngroup,
  onChange,
  onRemove,
}: {
  row: Row
  index: number
  /** First row of a warm-up / main / cool-down part: show its heading. */
  sectionStart: boolean
  disabled: boolean
  group: RowGroup | null
  hasNext: boolean
  linkedToNext: boolean
  onLinkNext: () => void
  onUnlinkNext: () => void
  onGroupChange: (patch: Partial<GroupSettings>) => void
  onUngroup: () => void
  onChange: (patch: Partial<Row>) => void
  onRemove: () => void
}) {
  const controls = useDragControls()
  const hasVideo = Boolean(
    useQuery(exercisesQuery()).data?.find((e) => e.id === row.exerciseId)?.videoUrl,
  )
  const timed = row.trackingType === 'time' || row.trackingType === 'distance_time'
  // In a group every exercise is done once per round.
  const setCount = group ? group.settings.rounds : (row.targetSets ?? 1)
  const parse = (v: string) => {
    const n = Number.parseInt(v, 10)
    return Number.isNaN(n) ? null : n
  }

  return (
    <Reorder.Item
      value={row}
      // Animate position only: a full layout animation squashes the card while a note opens.
      layout="position"
      dragListener={false}
      dragControls={controls}
      initial={{ opacity: 0, y: -8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: 40, transition: { duration: 0.15 } }}
      className={cn(
        'relative flex flex-col',
        group ? 'pl-4' : '',
        !group || group.last ? 'pb-3' : '',
      )}
    >
      {group && (
        <span
          aria-hidden
          className={cn(
            'absolute left-0 w-1 bg-brand',
            group.first ? 'top-0 rounded-t-full' : 'top-0',
            group.last ? 'bottom-3 rounded-b-full' : 'bottom-0',
          )}
        />
      )}
      {sectionStart && <SectionHeading section={row.section} />}
      {group?.first && (
        <GroupHeader
          group={group}
          disabled={disabled}
          onChange={onGroupChange}
          onUngroup={onUngroup}
        />
      )}
      <div className="rounded-lg bg-surface p-4 shadow-card">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3 @6xl:flex-nowrap">
          {/* Identity: grip, number, name */}
          <div className="flex min-w-0 flex-1 basis-56 items-center gap-3 self-center">
            <button
              type="button"
              aria-label={`Drag to reorder ${row.exerciseName}`}
              onPointerDown={(e) => !disabled && controls.start(e)}
              className="grid h-10 w-6 shrink-0 cursor-grab touch-none place-items-center text-ink-muted active:cursor-grabbing"
            >
              <GripVertical className="size-5" aria-hidden />
            </button>
            <span className="tabular grid size-8 shrink-0 place-items-center rounded-full bg-brand-soft font-extrabold text-[13px] text-brand-text">
              {index + 1}
            </span>
            <div className="min-w-0">
              <p className="truncate font-bold text-[16px]">{row.exerciseName}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <Chip tone={MUSCLE_GROUP_TONE[row.muscleGroup]} className="h-6 text-[12px]">
                  {MUSCLE_GROUP_LABELS[row.muscleGroup]}
                </Chip>
                {row.trackingType === 'weight_reps' && (
                  <button
                    type="button"
                    aria-pressed={row.bodyweight}
                    disabled={disabled}
                    onClick={() => onChange({ bodyweight: !row.bodyweight })}
                    title="Bodyweight: they log reps only, no weight"
                    className={cn(
                      'inline-flex h-6 items-center gap-1 rounded-pill px-2.5 font-bold text-[12px] transition',
                      row.bodyweight
                        ? 'bg-lime text-on-lime'
                        : 'border border-border-strong border-dashed text-ink-muted hover:text-ink',
                    )}
                  >
                    {row.bodyweight && <Check className="size-3" strokeWidth={3} aria-hidden />}
                    Bodyweight
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Targets: every control is 40px tall under an 11px label, so they line up */}
          {!group && (
            <RowField label="Sets">
              <Stepper
                label="sets"
                value={row.targetSets}
                min={1}
                max={20}
                onChange={(v) =>
                  onChange(
                    row.repsPerSet
                      ? { targetSets: v, repsPerSet: fillReps(row.repsPerSet, v ?? 1) }
                      : { targetSets: v },
                  )
                }
              />
            </RowField>
          )}

          {group?.settings.kind === 'interval' ? null : timed && row.muscleGroup === 'cardio' ? (
            <RowField label="Minutes">
              <Input
                // Re-mount when the value changes elsewhere, so the box shows it.
                key={row.targetSeconds ?? 'none'}
                compact
                className="tabular w-20 text-center font-bold"
                inputMode="decimal"
                placeholder="10"
                disabled={disabled}
                defaultValue={row.targetSeconds != null ? +(row.targetSeconds / 60).toFixed(2) : ''}
                onBlur={(e) => {
                  const n = Number.parseFloat(e.target.value.replace(',', '.'))
                  onChange({
                    targetSeconds: Number.isFinite(n) && n > 0 ? Math.round(n * 60) : null,
                  })
                }}
                aria-label="Target minutes, without stopping"
              />
            </RowField>
          ) : timed ? (
            <RowField label="Seconds">
              <Input
                compact
                className="tabular w-20 text-center font-bold"
                inputMode="numeric"
                disabled={disabled}
                value={row.targetSeconds ?? ''}
                onChange={(e) => onChange({ targetSeconds: parse(e.target.value) })}
                aria-label="Target seconds"
              />
            </RowField>
          ) : row.trackingType === 'weight_distance' ? (
            <RowField label="Metres">
              <Input
                compact
                className="tabular w-20 text-center font-bold"
                inputMode="numeric"
                placeholder="50"
                disabled={disabled}
                value={row.targetDistanceKm != null ? Math.round(row.targetDistanceKm * 1000) : ''}
                onChange={(e) => {
                  const m = parse(e.target.value)
                  onChange({ targetDistanceKm: m != null ? m / 1000 : null })
                }}
                aria-label="Target distance in metres"
              />
            </RowField>
          ) : (
            <RowField label="Reps">
              {/* Same width in both modes, so every row's columns line up. */}
              <div className="flex w-[150px] items-center gap-1.5">
                {row.repsPerSet ? (
                  <span
                    className="tabular flex h-10 min-w-0 flex-1 items-center justify-center truncate rounded-sm border border-border-strong px-2 font-bold text-[14px]"
                    title="Reps for each set: edit them below"
                  >
                    {fillReps(row.repsPerSet, setCount).join(' · ')}
                  </span>
                ) : (
                  <>
                    <Input
                      compact
                      className="tabular w-12 px-0 text-center font-bold"
                      inputMode="numeric"
                      placeholder="min"
                      disabled={disabled}
                      value={row.targetRepsMin ?? ''}
                      onChange={(e) => onChange({ targetRepsMin: parse(e.target.value) })}
                      aria-label="Minimum reps"
                    />
                    <span className="text-ink-muted">–</span>
                    <Input
                      compact
                      className="tabular w-12 px-0 text-center font-bold"
                      inputMode="numeric"
                      placeholder="max"
                      disabled={disabled}
                      value={row.targetRepsMax ?? ''}
                      onChange={(e) => onChange({ targetRepsMax: parse(e.target.value) })}
                      aria-label="Maximum reps"
                    />
                  </>
                )}
                {!disabled && (
                  <IconButton
                    size="sm"
                    label={
                      row.repsPerSet
                        ? 'Use one range for every set'
                        : 'Set the reps set by set (12, 10, 10, 8)'
                    }
                    icon={<ListOrdered aria-hidden />}
                    active={Boolean(row.repsPerSet)}
                    aria-pressed={Boolean(row.repsPerSet)}
                    className="shrink-0"
                    onClick={() =>
                      onChange(
                        row.repsPerSet
                          ? { repsPerSet: null }
                          : {
                              repsPerSet: Array.from(
                                { length: setCount },
                                () => row.targetRepsMax ?? row.targetRepsMin ?? 10,
                              ),
                            },
                      )
                    }
                  />
                )}
              </div>
            </RowField>
          )}

          {!group && (
            <RowField label="Rest">
              <Select
                compact
                className="w-28"
                value={row.restSeconds}
                disabled={disabled}
                onChange={(e) => onChange({ restSeconds: Number(e.target.value) })}
              >
                {REST_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s === 0 ? 'None' : formatDuration(s)}
                  </option>
                ))}
              </Select>
            </RowField>
          )}

          {(row.trackingType === 'distance_time' || row.trackingType === 'time') &&
            group?.settings.kind !== 'interval' && (
              <>
                {row.trackingType === 'distance_time' && (
                  <>
                    <RowField label="Distance (km)">
                      <Input
                        compact
                        className="tabular w-20 text-center font-bold"
                        inputMode="decimal"
                        disabled={disabled}
                        defaultValue={row.targetDistanceKm ?? ''}
                        onBlur={(e) => {
                          const n = Number.parseFloat(e.target.value.replace(',', '.'))
                          onChange({ targetDistanceKm: Number.isFinite(n) ? n : null })
                        }}
                        aria-label="Target distance in km"
                      />
                    </RowField>
                    <RowField label="Pace (/km)">
                      <Input
                        compact
                        className="tabular w-20 text-center font-bold"
                        placeholder="5:30"
                        disabled={disabled}
                        defaultValue={showPace(row.targetPaceSeconds)}
                        onBlur={(e) => onChange({ targetPaceSeconds: parsePace(e.target.value) })}
                        aria-label="Target pace per km, minutes:seconds"
                      />
                    </RowField>
                  </>
                )}
                <RowField label="Heart-rate zone">
                  <Select
                    compact
                    className="w-48"
                    value={row.targetHrZone ?? ''}
                    disabled={disabled}
                    onChange={(e) =>
                      onChange({ targetHrZone: e.target.value ? Number(e.target.value) : null })
                    }
                    aria-label="Heart-rate zone"
                  >
                    <option value="">Any</option>
                    {([1, 2, 3, 4, 5] as const).map((z) => (
                      <option key={z} value={z}>
                        Zone {z} · {HR_ZONES[z].name}
                      </option>
                    ))}
                  </Select>
                </RowField>
                <RowField label="Power (% FTP)">
                  <NumberBox
                    value={row.targetPowerPct}
                    min={30}
                    max={200}
                    placeholder="90"
                    disabled={disabled}
                    onChange={(targetPowerPct) => onChange({ targetPowerPct })}
                    label="Target power as a percent of FTP"
                  />
                </RowField>
                <RowField label="Cadence">
                  <NumberBox
                    value={row.targetCadence}
                    min={20}
                    max={220}
                    placeholder="90"
                    disabled={disabled}
                    onChange={(targetCadence) => onChange({ targetCadence })}
                    label="Target cadence, rpm or steps a minute"
                  />
                </RowField>
                {row.trackingType === 'distance_time' && (
                  <RowField label="Climb (m)">
                    <NumberBox
                      value={row.targetElevationM}
                      min={0}
                      max={10_000}
                      placeholder="300"
                      disabled={disabled}
                      onChange={(targetElevationM) => onChange({ targetElevationM })}
                      label="Target climb in metres"
                    />
                  </RowField>
                )}
              </>
            )}

          <RowField label="Effort">
            <Select
              compact
              className="w-44"
              value={row.targetRpe ?? ''}
              disabled={disabled}
              onChange={(e) =>
                onChange({ targetRpe: e.target.value ? Number(e.target.value) : null })
              }
              aria-label="How hard it should feel (RPE)"
            >
              <option value="">Any</option>
              {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  RPE {n} · {RPE_LABELS[n]}
                </option>
              ))}
            </Select>
          </RowField>

          <RowField label="Part">
            <Select
              compact
              className="w-32"
              value={row.section}
              disabled={disabled}
              onChange={(e) => onChange({ section: e.target.value as WorkoutSection })}
            >
              {WORKOUT_SECTIONS.map((sct) => (
                <option key={sct} value={sct}>
                  {WORKOUT_SECTION_LABELS[sct]}
                </option>
              ))}
            </Select>
          </RowField>

          {!disabled && (
            <div className="ml-auto flex h-10 items-center gap-1">
              <VideoButton
                exerciseId={row.exerciseId}
                name={row.exerciseName}
                hasVideo={hasVideo}
              />
              <IconButton
                label={row.showNotes ? 'Hide note' : 'Add a note'}
                icon={<StickyNote aria-hidden />}
                size="sm"
                className={cn(row.notes && 'text-sand-text')}
                onClick={() => onChange({ showNotes: !row.showNotes })}
              />
              <IconButton
                label="Remove from workout"
                icon={<X aria-hidden />}
                size="sm"
                tone="danger"
                onClick={onRemove}
              />
            </div>
          )}
        </div>
        {hrZone(row.targetHrZone) && (
          <p className="mt-3 flex items-start gap-2 rounded-md bg-steel/10 px-3 py-2.5 text-[13px]">
            <HeartPulse className="mt-0.5 size-4 shrink-0 text-steel-text" aria-hidden />
            <span>
              <span className="font-bold">
                Zone {row.targetHrZone} · {hrZone(row.targetHrZone)?.name} (
                {hrZone(row.targetHrZone)?.percent} of max heart rate).
              </span>{' '}
              {hrZone(row.targetHrZone)?.feel}
            </span>
          </p>
        )}
        {row.repsPerSet && !timed && (
          <div className="mt-3 flex flex-wrap items-end gap-2 rounded-md bg-surface-raised px-3 py-2.5">
            <span className="mr-1 self-center font-extrabold text-[11px] text-ink-muted uppercase tracking-[0.08em]">
              Reps per set
            </span>
            {fillReps(row.repsPerSet, setCount).map((n, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: one box per set number
              <div key={i} className="flex flex-col items-center gap-1">
                <span className="font-bold text-[11px] text-ink-muted" aria-hidden>
                  Set {i + 1}
                </span>
                <Input
                  aria-label={`Set ${i + 1} reps`}
                  compact
                  className="tabular w-12 px-0 text-center font-bold"
                  inputMode="numeric"
                  disabled={disabled}
                  value={row.repsPerSet?.[i] ?? ''}
                  placeholder={String(n)}
                  onChange={(e) => {
                    const next = [...fillReps(row.repsPerSet ?? [], setCount)] as Array<
                      number | null
                    >
                    next[i] = parse(e.target.value)
                    onChange({ repsPerSet: next })
                  }}
                />
              </div>
            ))}
            <span className="self-center pl-1 text-[12px] text-ink-muted">
              Change the number of sets with Sets.
            </span>
          </div>
        )}
        {row.showNotes && (
          <Input
            className="mt-3"
            aria-label={`Note for ${row.exerciseName}`}
            placeholder="e.g. Pause 1 second at the bottom"
            value={row.notes}
            disabled={disabled}
            onChange={(e) => onChange({ notes: e.target.value })}
          />
        )}
      </div>
      {hasNext && !disabled && (
        <div className={cn('flex h-8 items-center', group && !group.last ? '' : '-mb-1')}>
          <button
            type="button"
            onClick={linkedToNext ? onUnlinkNext : onLinkNext}
            title={
              linkedToNext
                ? 'Do these two separately again'
                : 'Do this and the next exercise back to back. Then pick superset, circuit or intervals, and the rounds.'
            }
            className={cn(
              'mx-auto inline-flex h-7 items-center gap-1.5 rounded-pill px-3 font-bold text-[12px] transition',
              linkedToNext
                ? 'text-ink-muted hover:bg-danger/10 hover:text-danger'
                : 'text-ink-muted opacity-70 hover:bg-brand-soft hover:text-brand-text hover:opacity-100',
            )}
          >
            {linkedToNext ? (
              <Unlink className="size-3.5" aria-hidden />
            ) : (
              <Link2 className="size-3.5" aria-hidden />
            )}
            {linkedToNext ? 'Split from next' : 'Superset with next'}
          </button>
        </div>
      )}
    </Reorder.Item>
  )
}

/** A small whole-number box: saves on blur, empty or out of range clears it. */
function NumberBox({
  value,
  min,
  max,
  placeholder,
  disabled,
  label,
  onChange,
}: {
  value: number | null
  min: number
  max: number
  placeholder: string
  disabled?: boolean
  label: string
  onChange: (value: number | null) => void
}) {
  return (
    <Input
      compact
      className="tabular w-20 text-center font-bold"
      inputMode="numeric"
      placeholder={placeholder}
      disabled={disabled}
      // A new value from outside (undo, AI builder) shows straight away.
      key={value ?? 'empty'}
      defaultValue={value ?? ''}
      onBlur={(e) => {
        const n = Number.parseInt(e.target.value, 10)
        const next = Number.isFinite(n) && n >= min && n <= max ? n : null
        if (next !== value) onChange(next)
        else e.target.value = value?.toString() ?? ''
      }}
      aria-label={label}
    />
  )
}

export function RowField({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex shrink-0 flex-col gap-1.5">
      <span className="font-extrabold text-[11px] text-ink-muted uppercase leading-[14px] tracking-[0.08em]">
        {label}
      </span>
      {children}
    </div>
  )
}
