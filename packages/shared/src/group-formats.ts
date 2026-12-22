// How each kind of exercise group runs: superset and circuit (back to back, rest after the
// round), intervals (Tabata: work, rest, next), EMOM (every interval, the next exercise), AMRAP
// (as many rounds as you can in a time cap) and for time (the rounds as fast as you can, with an
// optional cap). One place for the defaults, limits, wording and time estimates, so the coach's
// builder, the quick-workout builder, the Claude builder and the workout screen agree.
import type { GroupKind } from './enums'
import { formatDuration } from './format'

export interface GroupSettings {
  kind: GroupKind
  rounds: number
  /** interval: work per exercise; emom: each interval; amrap: the time cap; for_time: the cap or null. */
  workSeconds: number | null
  /** superset/circuit: rest after each round; interval: rest after each exercise; else null. */
  restSeconds: number | null
}

/** Kinds the workout screen runs with a full-screen timer. */
export const TIMER_GROUP_KINDS: readonly GroupKind[] = ['interval', 'emom', 'amrap', 'for_time']
export const usesTimer = (kind: GroupKind): boolean => TIMER_GROUP_KINDS.includes(kind)

/** A line under the type picker so the coach knows what each one means. */
export const GROUP_KIND_HINTS: Record<GroupKind, string> = {
  superset: 'Two exercises back to back, then rest',
  circuit: 'Several exercises back to back, then rest',
  interval: 'Work, rest, next exercise (Tabata)',
  emom: 'Every minute on the minute: the next exercise when the clock turns',
  amrap: 'As many rounds as you can before the time is up',
  for_time: 'All the rounds as fast as you can',
}

/** Choices for the EMOM interval and the AMRAP / for-time cap, in seconds. */
export const EMOM_INTERVALS = [30, 45, 60, 90, 120, 180] as const
export const TIME_CAPS = [300, 420, 600, 720, 900, 1200, 1500, 1800, 2400, 3600] as const

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)))

/** Keeps a group's numbers sensible for its kind (and clears the ones it doesn't use). */
export function tidyGroup(g: GroupSettings): GroupSettings {
  const rounds = clamp(g.rounds || 1, 1, 50)
  switch (g.kind) {
    case 'interval':
      return {
        kind: g.kind,
        rounds,
        workSeconds: clamp(g.workSeconds ?? 20, 5, 3600),
        restSeconds: clamp(g.restSeconds ?? 10, 0, 3600),
      }
    case 'emom':
      return {
        kind: g.kind,
        rounds,
        workSeconds: clamp(g.workSeconds ?? 60, 15, 600),
        restSeconds: null,
      }
    case 'amrap':
      return {
        kind: g.kind,
        rounds,
        workSeconds: clamp(g.workSeconds ?? 720, 60, 3600),
        restSeconds: null,
      }
    case 'for_time':
      return {
        kind: g.kind,
        rounds,
        workSeconds: g.workSeconds == null ? null : clamp(g.workSeconds, 60, 3600),
        restSeconds: null,
      }
    default:
      return {
        kind: g.kind,
        rounds,
        workSeconds: null,
        restSeconds: clamp(g.restSeconds ?? 90, 0, 3600),
      }
  }
}

/** Switching type: each kind starts from its usual numbers (Tabata 8 × 20/10, EMOM 1:00, AMRAP 12:00). */
export function switchGroupKind(g: GroupSettings, kind: GroupKind): GroupSettings {
  if (kind === g.kind) return tidyGroup(g)
  const was = g.kind
  switch (kind) {
    case 'interval':
      return tidyGroup({
        kind,
        rounds: Math.max(g.rounds, 8),
        workSeconds: was === 'interval' ? g.workSeconds : 20,
        restSeconds: g.restSeconds != null && g.restSeconds <= 60 ? g.restSeconds : 10,
      })
    case 'emom':
      return tidyGroup({ kind, rounds: Math.max(g.rounds, 5), workSeconds: 60, restSeconds: null })
    case 'amrap':
      return tidyGroup({ kind, rounds: g.rounds, workSeconds: 720, restSeconds: null })
    case 'for_time':
      return tidyGroup({ kind, rounds: g.rounds, workSeconds: 1200, restSeconds: null })
    default:
      return tidyGroup({
        kind,
        rounds: g.rounds,
        workSeconds: null,
        restSeconds: usesTimer(was) ? 90 : (g.restSeconds ?? 90),
      })
  }
}

const clock = (s: number) => formatDuration(s)

/** One line saying how the group is done, for the workout screen and the builders. */
export function groupSummary(g: GroupSettings, members = 1): string {
  const t = tidyGroup(g)
  const rounds = `${t.rounds} ${t.rounds === 1 ? 'round' : 'rounds'}`
  switch (t.kind) {
    case 'interval':
      return `${t.workSeconds}s work, ${t.restSeconds}s rest, each exercise in turn`
    case 'emom': {
      const every = t.workSeconds === 60 ? 'Every minute' : `Every ${clock(t.workSeconds ?? 60)}`
      const total = clock((t.workSeconds ?? 60) * t.rounds * Math.max(1, members))
      return members > 1
        ? `${every}, the next exercise · ${rounds} (${total})`
        : `${every} on the minute · ${total}`
    }
    case 'amrap':
      return `As many rounds as you can in ${clock(t.workSeconds ?? 720)}`
    case 'for_time':
      return t.workSeconds
        ? `${rounds} as fast as you can · cap ${clock(t.workSeconds)}`
        : `${rounds} as fast as you can`
    default:
      return `Back to back, then rest ${t.restSeconds ? clock(t.restSeconds) : 'as needed'}`
  }
}

/** How long the group takes, for "about N minutes". memberSeconds: each exercise's time per set. */
export function groupSeconds(g: GroupSettings, memberSeconds: number[]): number {
  const t = tidyGroup(g)
  const n = Math.max(1, memberSeconds.length)
  const work = memberSeconds.reduce((a, s) => a + s, 0)
  switch (t.kind) {
    case 'interval':
      return t.rounds * n * ((t.workSeconds ?? 20) + (t.restSeconds ?? 10))
    case 'emom':
      return t.rounds * n * (t.workSeconds ?? 60)
    case 'amrap':
      return t.workSeconds ?? 720
    case 'for_time':
      return t.workSeconds ?? t.rounds * work
    default:
      return t.rounds * (work + (t.restSeconds ?? 90))
  }
}

/** How a for-time or AMRAP result reads, e.g. "AMRAP 12:00: 5 rounds" or "For time: 14:32". */
export function groupResultLabel(
  g: Pick<GroupSettings, 'kind' | 'workSeconds'>,
  result: { rounds: number; seconds: number | null; capped?: boolean },
): string {
  const rounds = `${result.rounds} ${result.rounds === 1 ? 'round' : 'rounds'}`
  if (g.kind === 'amrap') return `AMRAP ${clock(g.workSeconds ?? 720)}: ${rounds}`
  if (g.kind === 'for_time')
    return result.capped || result.seconds == null
      ? `For time: capped at ${clock(g.workSeconds ?? 0)}, ${rounds}`
      : `For time: ${clock(result.seconds)} (${rounds})`
  return rounds
}
