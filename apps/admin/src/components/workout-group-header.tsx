import {
  EMOM_INTERVALS,
  formatDuration,
  GROUP_KIND_HINTS,
  GROUP_KIND_LABELS,
  GROUP_KINDS,
  type GroupKind,
  groupSummary,
  switchGroupKind,
  TIME_CAPS,
  WORKOUT_SECTION_LABELS,
  type WorkoutSection,
} from '@project180/shared'
import { Button, Select } from '@project180/ui'
import { Unlink } from 'lucide-react'
import { Stepper } from './controls'
import type { GroupSettings, RowGroup } from './workout-draft'
import { REST_OPTIONS, RowField } from './workout-exercise-row'

const SECTION_HINTS: Record<WorkoutSection, string> = {
  warm_up: 'Gets the body ready. Not counted in volume or records.',
  main: 'The workout itself.',
  cool_down: 'Stretch and bring the heart rate down.',
}

export function SectionHeading({ section }: { section: WorkoutSection }) {
  return (
    <div className="mt-3 mb-2 flex items-baseline gap-3 first:mt-0">
      <h3 className="font-extrabold text-[12px] text-ink uppercase tracking-[0.16em]">
        {WORKOUT_SECTION_LABELS[section]}
      </h3>
      <span className="font-semibold text-[12px] text-ink-muted">{SECTION_HINTS[section]}</span>
    </div>
  )
}

const INTERVAL_WORK = [10, 15, 20, 30, 40, 45, 60]
const INTERVAL_REST = [0, 5, 10, 15, 20, 30, 45, 60]

/** Above the first exercise of a group: what kind, how many rounds, and the timing. */
export function GroupHeader({
  group,
  disabled,
  onChange,
  onUngroup,
}: {
  group: RowGroup
  disabled: boolean
  onChange: (patch: Partial<GroupSettings>) => void
  onUngroup: () => void
}) {
  const g = group.settings
  const capSelect = (label: string, allowNone: boolean) => (
    <RowField label={label}>
      <Select
        compact
        className="w-28"
        aria-label={label}
        value={g.workSeconds ?? 0}
        disabled={disabled}
        onChange={(e) => {
          const n = Number(e.target.value)
          onChange({ workSeconds: n === 0 ? null : n })
        }}
      >
        {allowNone && <option value={0}>No cap</option>}
        {TIME_CAPS.map((s) => (
          <option key={s} value={s}>
            {formatDuration(s)}
          </option>
        ))}
      </Select>
    </RowField>
  )
  return (
    <div className="mb-2 flex flex-wrap items-end gap-x-4 gap-y-3 rounded-lg bg-brand-soft px-4 py-3">
      <div className="flex min-w-0 items-center gap-2 self-center">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand font-display font-extrabold text-[14px] text-on-brand">
          {group.letter}
        </span>
        <div className="min-w-0">
          <p className="font-bold text-[15px] text-brand-text">{GROUP_KIND_LABELS[g.kind]}</p>
          <p className="font-semibold text-[12px] text-ink-muted">
            {group.size} exercises · {groupSummary(g, group.size)}
          </p>
        </div>
      </div>
      <RowField label="Type">
        <Select
          compact
          className="w-36"
          value={g.kind}
          disabled={disabled}
          aria-label="Group type"
          title={GROUP_KIND_HINTS[g.kind]}
          onChange={(e) => onChange(switchGroupKind(g, e.target.value as GroupKind))}
        >
          {GROUP_KINDS.map((k) => (
            <option key={k} value={k}>
              {GROUP_KIND_LABELS[k]}
            </option>
          ))}
        </Select>
      </RowField>
      {g.kind !== 'amrap' && (
        <RowField label="Rounds">
          <Stepper
            label="rounds"
            value={g.rounds}
            min={1}
            max={50}
            onChange={(v) => onChange({ rounds: v ?? 1 })}
          />
        </RowField>
      )}
      {g.kind === 'interval' && (
        <>
          <RowField label="Work">
            <Select
              compact
              className="w-24"
              value={g.workSeconds ?? 20}
              disabled={disabled}
              onChange={(e) => onChange({ workSeconds: Number(e.target.value) })}
            >
              {INTERVAL_WORK.map((s) => (
                <option key={s} value={s}>
                  {s}s
                </option>
              ))}
            </Select>
          </RowField>
          <RowField label="Rest">
            <Select
              compact
              className="w-24"
              value={g.restSeconds ?? 10}
              disabled={disabled}
              onChange={(e) => onChange({ restSeconds: Number(e.target.value) })}
            >
              {INTERVAL_REST.map((s) => (
                <option key={s} value={s}>
                  {s === 0 ? 'None' : `${s}s`}
                </option>
              ))}
            </Select>
          </RowField>
        </>
      )}
      {g.kind === 'emom' && (
        <RowField label="Every">
          <Select
            compact
            className="w-24"
            aria-label="Every"
            value={g.workSeconds ?? 60}
            disabled={disabled}
            onChange={(e) => onChange({ workSeconds: Number(e.target.value) })}
          >
            {EMOM_INTERVALS.map((s) => (
              <option key={s} value={s}>
                {formatDuration(s)}
              </option>
            ))}
          </Select>
        </RowField>
      )}
      {g.kind === 'amrap' && capSelect('Time', false)}
      {g.kind === 'for_time' && capSelect('Time cap', true)}
      {(g.kind === 'superset' || g.kind === 'circuit') && (
        <RowField label="Rest after round">
          <Select
            compact
            className="w-28"
            value={g.restSeconds ?? 90}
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
      {!disabled && (
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto h-10"
          icon={<Unlink className="size-4" aria-hidden />}
          onClick={onUngroup}
        >
          Ungroup
        </Button>
      )}
    </div>
  )
}
