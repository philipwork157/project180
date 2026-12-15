// Daily habits on the phone: ticking shows at once (the card keeps the tap until the server
// answers) and the server's day replaces it. Ticking water, steps or an activity also changes the
// food log or the water card, so those refresh behind it.
import { api, foodDayQuery, habitDayQuery } from '@project180/client'
import type { ChecklistKind, HabitDay, HabitInput } from '@project180/shared'
import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query'

/** Something changed water, steps or activities: the checklist reloads in the background. */
export function refreshHabits(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ['habits'] })
}

export type ToggleVars = {
  key: string
  kind: ChecklistKind
  date: string
  /** true = tick, false = untick. */
  on: boolean
  habitId?: number
  /** Made once per tap, so a retry never adds twice. */
  clientUuid: string
  /** "Did more": an activity's minutes or the day's steps. */
  minutes?: number
  steps?: number
}

function request({ kind, date, on, habitId, clientUuid, minutes, steps }: ToggleVars) {
  const path =
    kind === 'water'
      ? '/me/habits/water/tick'
      : kind === 'steps'
        ? '/me/habits/steps/tick'
        : `/me/habits/${habitId}/tick`
  if (!on) return api<{ day: HabitDay }>(`${path}?date=${date}`, { method: 'DELETE' })
  const body =
    kind === 'water'
      ? { date, clientUuid }
      : kind === 'steps'
        ? { date, steps }
        : { date, clientUuid, minutes }
  return api<{ day: HabitDay }>(path, { method: 'POST', body })
}

/**
 * Ticks or unticks one item on the checklist: water (tops the day up to the goal), steps (to the
 * goal), an activity (logged with its calories) or anything else. Taps run one after another,
 * so a quick tick-untick always ends the way the last tap left it. The food log and water card
 * for that day refresh behind it.
 */
export function useToggleChecklist(onSaved?: () => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: ['habits', 'toggle'],
    scope: { id: 'habits' },
    mutationFn: request,
    onMutate: ({ on }) => navigator.vibrate?.(on ? [12, 40, 18] : 10),
    onSuccess: ({ day }, { kind }) => {
      qc.setQueryData(habitDayQuery(day.date).queryKey, day)
      if (kind !== 'custom') {
        void qc.invalidateQueries(foodDayQuery(day.date))
        void qc.invalidateQueries({ queryKey: ['food', 'summary'] })
        void qc.invalidateQueries({ queryKey: ['water'] })
      }
      onSaved?.()
    },
    onError: (_e, { date }) => void qc.invalidateQueries(habitDayQuery(date)),
  })
}

/** Add (no id) or change a habit of your own. The reply is today's day; other days reload. */
export function useSaveHabit(onSaved?: () => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: number | null; input: HabitInput }) =>
      api<{ day: HabitDay }>(id === null ? '/me/habits' : `/me/habits/${id}`, {
        method: id === null ? 'POST' : 'PUT',
        body: input,
      }),
    onSuccess: ({ day }) => {
      qc.setQueryData(habitDayQuery(day.date).queryKey, day)
      refreshHabits(qc)
      onSaved?.()
    },
  })
}

export function useRemoveHabit(onRemoved?: () => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api<{ day: HabitDay }>(`/me/habits/${id}`, { method: 'DELETE' }),
    onSuccess: ({ day }) => {
      qc.setQueryData(habitDayQuery(day.date).queryKey, day)
      refreshHabits(qc)
      onRemoved?.()
    },
  })
}

/** Your daily step goal (null removes it). Every day you have open shows it at once. */
export function useStepGoal(onSaved?: () => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (steps: number | null) =>
      api<{ steps: number | null }>('/me/habits/step-goal', { method: 'PUT', body: { steps } }),
    onSuccess: ({ steps }) => {
      qc.setQueriesData<HabitDay>({ queryKey: ['habits', 'day'] }, (day) =>
        day ? { ...day, stepGoal: steps } : day,
      )
      onSaved?.()
    },
  })
}
