// Profile: the 5 pm reminder when today's goals aren't all done. On unless turned off. It's
// pushed (when notifications are on) and always shows in the bell, because many phones never turn
// push on.
import { api, habitDayQuery } from '@project180/client'
import { type HabitDay, todayIn } from '@project180/shared'
import { cn } from '@project180/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ListChecks } from 'lucide-react'

export function GoalReminderSetting({ timezone }: { timezone: string }) {
  const queryClient = useQueryClient()
  const on = useQuery(habitDayQuery(todayIn(timezone))).data?.reminders ?? true
  // Every cached day carries the setting: flip them all.
  const flip = (next: boolean) =>
    queryClient.setQueriesData<HabitDay>({ queryKey: ['habits', 'day'] }, (day) =>
      day ? { ...day, reminders: next } : day,
    )
  const save = useMutation({
    mutationFn: (next: boolean) =>
      api<{ on: boolean }>('/me/habits/reminders', { method: 'PUT', body: { on: next } }),
    // Flip at once; put it back if the save fails.
    onMutate: flip,
    onError: (_e, next) => flip(!next),
  })
  return (
    <div className="flex items-center gap-3 rounded-lg bg-surface p-5 shadow-card">
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-text">
        <ListChecks className="size-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p id="goal-reminder-label" className="font-bold text-[15px]">
          Remind me about my goals
        </p>
        <p className="mt-1 text-[14px] text-ink-muted">
          At 5 pm, if your water, steps or habits aren’t all done that day.
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby="goal-reminder-label"
        disabled={save.isPending}
        onClick={() => save.mutate(!on)}
        className="grid h-11 w-14 shrink-0 place-items-center"
      >
        <span
          className={cn(
            'relative block h-7 w-12 rounded-pill transition-colors',
            on ? 'bg-brand' : 'bg-border-strong',
          )}
        >
          <span
            className={cn(
              'absolute top-0.5 left-0 size-6 rounded-full shadow-card transition-transform',
              on ? 'translate-x-[22px] bg-on-brand' : 'translate-x-0.5 bg-surface',
            )}
          />
        </span>
      </button>
    </div>
  )
}
