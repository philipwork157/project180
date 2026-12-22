import { habitDayQuery } from '@project180/client'
import {
  type ChecklistItem,
  type ChecklistKind,
  type HabitDay,
  habitChecklist,
  MAX_ACTIVITY_MINUTES,
  MAX_STEPS,
} from '@project180/shared'
import { Button, cn, Field, Input } from '@project180/ui'
import { useQuery } from '@tanstack/react-query'
import { Activity, Check, Droplet, Footprints, ListChecks, Pencil, Sparkles } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { type ToggleVars, useToggleChecklist } from '../lib/habits'
import { MyHabitsSheet } from './my-habits'
import { Sheet } from './sheet'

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

const SPRING = { type: 'spring', stiffness: 520, damping: 26 } as const

/** On a laptop (Today), as many columns as fill every row evenly: 4 → 4, 6 → 3, 5 → 3 + 2. */
function wideColumns(count: number) {
  if (count <= 2) return ''
  if (count % 4 === 0) return 'xl:grid-cols-4'
  return 'xl:grid-cols-3'
}

/**
 * The day's checklist: water, steps and the habits due, each ticked off in one tap instead of
 * typing numbers, and unticked with another. Water tops up to the goal, steps go to the goal and
 * an activity is logged with its calories, so Fuel and the coach see real numbers; unticking takes
 * back only what the tick added. "Did more?" changes what was logged. Anyone can add their own
 * here; what their coach set shows locked in the editor.
 */
export function HabitsCard({
  date,
  isToday,
  wide = false,
}: {
  date: string
  isToday: boolean
  /** Up to four columns on a laptop (Today) instead of two (Fuel's narrower column). */
  wide?: boolean
}) {
  const query = useQuery(habitDayQuery(date))
  const [editing, setEditing] = useState(false)
  const day = query.data
  if (!day) return null
  const items = habitChecklist(day)

  return (
    <section
      aria-label="Daily habits"
      className={cn(
        'flex flex-col gap-4 rounded-lg bg-surface p-5 shadow-card md:p-6',
        !wide && 'md:col-span-2',
      )}
    >
      {items.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-text">
            <ListChecks className="size-5" aria-hidden />
          </span>
          <div className="flex min-w-0 flex-1 basis-52 flex-col gap-1">
            <h2 className="font-bold text-[17px]">Daily habits</h2>
            <p className="text-[14px] text-ink-muted">
              Set a water and step goal, or anything else you want to do each day, and tick them off
              here in one tap.
            </p>
          </div>
          <Button variant="secondary" className="max-sm:w-full" onClick={() => setEditing(true)}>
            Set up habits
          </Button>
        </div>
      ) : (
        <Checklist
          day={day}
          items={items}
          isToday={isToday}
          wide={wide}
          onEdit={() => setEditing(true)}
        />
      )}
      <MyHabitsSheet open={editing} day={day} onClose={() => setEditing(false)} />
    </section>
  )
}

function Checklist({
  day,
  items,
  isToday,
  wide,
  onEdit,
}: {
  day: HabitDay
  items: ChecklistItem[]
  isToday: boolean
  wide: boolean
  onEdit?: () => void
}) {
  const toggle = useToggleChecklist()
  // A tap shows at once; the server's answer replaces it.
  const [pending, setPending] = useState<Record<string, boolean>>({})
  const [note, setNote] = useState<{ key: string; text: string } | null>(null)
  const [more, setMore] = useState<ChecklistItem | null>(null)
  const isDone = (item: ChecklistItem) => pending[item.key] ?? item.done
  const done = items.filter(isDone).length
  const total = items.length
  const all = done === total
  const reduce = useReducedMotion() ?? false
  // Everything done: a burst of confetti from the badge and a buzz (not on first load).
  const [cheers, setCheers] = useState(0)
  const wasAll = useRef(all)
  useEffect(() => {
    if (all && !wasAll.current && total > 0) {
      setCheers((n) => n + 1)
      buzz([12, 60, 24])
    }
    wasAll.current = all
  }, [all, total])

  function tap(item: ChecklistItem) {
    const now = isDone(item)
    // Water or steps they logged themselves are theirs: the checklist never takes them away.
    if (now && !item.canUndo && pending[item.key] === undefined) {
      setNote({
        key: item.key,
        text: isToday
          ? 'You logged this yourself. Change it on Fuel.'
          : 'You logged this yourself. Change it below.',
      })
      return
    }
    setNote(null)
    const on = !now
    if (on) buzz(10)
    setPending((p) => ({ ...p, [item.key]: on }))
    const vars: ToggleVars = {
      key: item.key,
      kind: item.kind,
      date: day.date,
      on,
      habitId: item.habit?.id,
      clientUuid: crypto.randomUUID(),
    }
    toggle.mutate(vars, {
      onSettled: () =>
        setPending((p) => {
          if (p[item.key] !== on) return p
          const { [item.key]: _, ...rest } = p
          return rest
        }),
    })
  }

  return (
    <>
      <header className="flex items-center gap-3">
        <span
          className={cn(
            'relative grid size-10 shrink-0 place-items-center rounded-full transition-colors',
            all ? 'bg-lime text-on-lime' : 'bg-brand-soft text-brand-text',
          )}
        >
          {!reduce && cheers > 0 && <Confetti key={cheers} />}
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              key={all ? 'all' : 'some'}
              initial={{ scale: 0.3, rotate: -30, opacity: 0 }}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              exit={{ scale: 0.3, opacity: 0 }}
              transition={SPRING}
              className="grid place-items-center"
            >
              {all ? (
                <Check className="size-5" strokeWidth={3} aria-hidden />
              ) : (
                <ListChecks className="size-5" aria-hidden />
              )}
            </motion.span>
          </AnimatePresence>
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="font-bold text-[17px]">
            {isToday ? 'Today’s habits' : 'Habits this day'}
          </h2>
          <p className="text-[13px] text-ink-muted" aria-live="polite">
            {all ? (
              <span className="font-bold text-lime-text">All {total} done. Nice work.</span>
            ) : (
              <>
                <span className="tabular font-bold text-ink">
                  {done} of {total}
                </span>{' '}
                done · tap a habit when you’ve done it
              </>
            )}
          </p>
        </div>
        {onEdit && (
          <Button
            variant="ghost"
            size="sm"
            className="h-11 shrink-0 px-3"
            icon={<Pencil className="size-4" aria-hidden />}
            onClick={onEdit}
          >
            Edit
          </Button>
        )}
      </header>
      {/* The numbers above say the same for screen readers. */}
      <div aria-hidden className="h-2 w-full overflow-hidden rounded-pill bg-surface-raised">
        <motion.div
          className="h-full rounded-pill bg-lime"
          initial={false}
          animate={{ width: `${total ? (done / total) * 100 : 0}%` }}
          transition={{ type: 'spring', stiffness: 140, damping: 22 }}
        />
      </div>
      <ul className={cn('grid grid-cols-1 gap-2 sm:grid-cols-2', wide && wideColumns(total))}>
        {items.map((item) => (
          <ChecklistRow
            key={item.key}
            item={item}
            done={isDone(item)}
            note={note?.key === item.key ? note.text : null}
            loggedMinutes={day.ticks.find((t) => t.habitId === item.habit?.id)?.minutes}
            onTap={() => tap(item)}
            onMore={() => setMore(item)}
          />
        ))}
      </ul>
      {toggle.isError && (
        <p role="alert" className="font-semibold text-[13px] text-danger">
          Couldn’t save that. Check your signal and try again.
        </p>
      )}
      <Sheet open={more !== null} onClose={() => setMore(null)} label="Did more">
        {more && <DidMoreForm item={more} day={day} onDone={() => setMore(null)} />}
      </Sheet>
    </>
  )
}

/**
 * One habit: the whole row is the button. The round box on the right shows a faint tick on hover;
 * ticking fills it with a spring, draws the tick, sends out a lime ring and sweeps the row lime.
 */
function ChecklistRow({
  item,
  done,
  note,
  loggedMinutes,
  onTap,
  onMore,
}: {
  item: ChecklistItem
  done: boolean
  note: string | null
  loggedMinutes: number | null | undefined
  onTap: () => void
  onMore: () => void
}) {
  const reduce = useReducedMotion() ?? false
  // A ring goes out each time it's ticked (not on first load, not when unticked).
  const [bursts, setBursts] = useState(0)
  const was = useRef(done)
  useEffect(() => {
    if (done && !was.current) setBursts((n) => n + 1)
    was.current = done
  }, [done])
  const locked = done && !item.canUndo
  const noCalories = item.kind === 'activity' && done && loggedMinutes === null
  const more =
    item.kind === 'steps'
      ? done
        ? 'Did more?'
        : 'Type steps'
      : item.kind === 'activity' && done
        ? 'Did more?'
        : null
  // The line under the title: a note after a tap, else done (and how to undo), else progress.
  const detail = note
    ? note
    : locked
      ? `${item.detail ?? 'Done'} · from your log`
      : done
        ? noCalories
          ? 'Done · weigh in to count its calories'
          : loggedMinutes && loggedMinutes !== item.habit?.minutes
            ? `Did ${loggedMinutes} min · tap to undo`
            : 'Done · tap to undo'
        : item.detail

  return (
    <li className="relative flex">
      <motion.button
        type="button"
        aria-pressed={done}
        aria-label={`${item.title}: ${done ? 'done' : 'not done yet'}`}
        onClick={onTap}
        whileTap={reduce ? undefined : { scale: 0.97 }}
        className={cn(
          'group relative flex min-h-[72px] w-full flex-1 items-center gap-3 overflow-hidden rounded-md p-3 text-left outline-none ring-1 ring-inset transition-[box-shadow,background-color] duration-200 focus-visible:ring-2 focus-visible:ring-brand',
          done
            ? 'bg-surface-raised ring-lime/50'
            : 'bg-surface-raised ring-transparent hover:ring-border-strong',
          // Room under the title for "Did more?", which sits over the row (a button can't hold one).
          more && 'pb-11',
        )}
      >
        {/* The lime sweep across the row when it's done. */}
        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-0 origin-left bg-lime/15"
          initial={false}
          animate={{ scaleX: done ? 1 : 0, opacity: done ? 1 : 0 }}
          transition={reduce ? { duration: 0 } : { duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        />
        <span
          className={cn(
            'relative grid size-10 shrink-0 place-items-center rounded-full [&_svg]:size-5',
            KIND_TINT[item.kind],
          )}
        >
          {KIND_ICON[item.kind]}
        </span>
        <span className="relative flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-semibold text-[15px] leading-5">{item.title}</span>
          <AnimatePresence initial={false} mode="wait">
            {detail && (
              <motion.span
                key={detail}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                className={cn(
                  'text-[13px]',
                  note
                    ? 'font-semibold text-ink'
                    : done && !locked
                      ? 'font-bold text-lime-text'
                      : 'text-ink-muted',
                )}
              >
                {detail}
              </motion.span>
            )}
          </AnimatePresence>
        </span>
        <CheckBox done={done} bursts={bursts} reduce={reduce} />
      </motion.button>
      {more && (
        <Button
          variant="ghost"
          size="sm"
          className="absolute bottom-0 left-[60px] h-11 px-2 text-[13px]"
          onClick={onMore}
        >
          {more}
        </Button>
      )}
    </li>
  )
}

/** A short tap on phones that can (Android); iPhones don't let web apps vibrate. */
function buzz(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern)
  } catch {
    // Some browsers refuse it without a recent tap: no buzz then.
  }
}

const CONFETTI_COLOURS = ['bg-lime', 'bg-steel', 'bg-clay', 'bg-sand', 'bg-brand']

/**
 * All done for the day: a ring pulses out from the badge and a handful of confetti flies out and
 * falls. Pure decoration (the "All done" line says it for screen readers).
 */
function Confetti() {
  const pieces = Array.from({ length: 18 }, (_, i) => {
    const angle = (i / 18) * Math.PI * 2 + (i % 3) * 0.2
    const reach = 46 + (i % 4) * 14
    return {
      x: Math.cos(angle) * reach,
      y: Math.sin(angle) * reach * 0.8,
      spin: (i % 2 ? 1 : -1) * (180 + i * 20),
      colour: CONFETTI_COLOURS[i % CONFETTI_COLOURS.length],
      round: i % 3 === 0,
    }
  })
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 z-10">
      <motion.span
        className="absolute inset-0 rounded-full bg-lime"
        initial={{ scale: 1, opacity: 0.5 }}
        animate={{ scale: 3.2, opacity: 0 }}
        transition={{ duration: 0.8, ease: 'easeOut' }}
      />
      {pieces.map((p, i) => (
        <motion.span
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed set of pieces, never reordered
          key={i}
          className={cn(
            'absolute top-1/2 left-1/2 -mt-1 -ml-1',
            p.round ? 'size-2 rounded-full' : 'h-2.5 w-1.5 rounded-[2px]',
            p.colour,
          )}
          initial={{ x: 0, y: 0, scale: 0.4, opacity: 1, rotate: 0 }}
          animate={{
            x: [0, p.x, p.x * 1.1],
            y: [0, p.y, p.y + 40],
            scale: [0.4, 1, 0.9],
            opacity: [1, 1, 0],
            rotate: p.spin,
          }}
          transition={{
            duration: 1.1,
            times: [0, 0.45, 1],
            ease: 'easeOut',
            delay: (i % 5) * 0.02,
          }}
        />
      ))}
    </span>
  )
}

/** The round tick box: empty ring (faint tick on hover), or lime with a tick that draws itself. */
function CheckBox({ done, bursts, reduce }: { done: boolean; bursts: number; reduce: boolean }) {
  return (
    <span aria-hidden className="relative grid size-9 shrink-0 place-items-center">
      <AnimatePresence>
        {!reduce && bursts > 0 && (
          <motion.span
            key={bursts}
            className="absolute inset-0 rounded-full ring-2 ring-lime"
            initial={{ scale: 0.9, opacity: 0.9 }}
            animate={{ scale: 2.1, opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.6, ease: 'easeOut' }}
          />
        )}
      </AnimatePresence>
      <span
        className={cn(
          'absolute inset-0 rounded-full border-2 transition-colors duration-200',
          done ? 'border-lime' : 'border-border-strong group-hover:border-brand-text',
        )}
      />
      <motion.span
        className="absolute inset-0 rounded-full bg-lime"
        initial={false}
        animate={{ scale: done ? 1 : 0 }}
        transition={reduce ? { duration: 0 } : SPRING}
      />
      <svg viewBox="0 0 24 24" className="relative size-5" fill="none" aria-hidden>
        {/* A faint tick on hover says "tap to tick this off". */}
        {!done && (
          <path
            d="M5 12.5l4.5 4.5L19 7.5"
            stroke="currentColor"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-ink-muted opacity-0 transition-opacity group-hover:opacity-40"
          />
        )}
        <motion.path
          d="M5 12.5l4.5 4.5L19 7.5"
          stroke="currentColor"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-on-lime"
          initial={false}
          animate={{ pathLength: done ? 1 : 0, opacity: done ? 1 : 0 }}
          transition={
            reduce ? { duration: 0 } : { duration: 0.3, delay: done ? 0.12 : 0, ease: 'easeOut' }
          }
        />
      </svg>
    </span>
  )
}

/** Steps typed in, or an activity's real minutes: replaces what the tick logged. */
function DidMoreForm({
  item,
  day,
  onDone,
}: {
  item: ChecklistItem
  day: HabitDay
  onDone: () => void
}) {
  const isSteps = item.kind === 'steps'
  const logged = day.ticks.find((t) => t.habitId === item.habit?.id)?.minutes
  const start = isSteps ? (day.steps ?? day.stepGoal ?? 0) : (logged ?? item.habit?.minutes ?? 30)
  const [text, setText] = useState(String(start))
  const save = useToggleChecklist(onDone)
  const n = Number(text)
  const max = isSteps ? MAX_STEPS : MAX_ACTIVITY_MINUTES
  const invalid = !Number.isInteger(n) || n < 1 || n > max

  return (
    <form
      className="flex flex-col gap-5 pb-6"
      onSubmit={(e) => {
        e.preventDefault()
        if (invalid) return
        save.mutate({
          key: item.key,
          kind: item.kind,
          date: day.date,
          on: true,
          habitId: item.habit?.id,
          clientUuid: crypto.randomUUID(),
          ...(isSteps ? { steps: n } : { minutes: n }),
        })
      }}
    >
      <div>
        <h2 className="font-display font-extrabold text-[24px] leading-7">
          {isSteps ? 'Your steps' : 'How long did you go?'}
        </h2>
        <p className="mt-1 text-[14px] text-ink-muted">
          {isSteps
            ? 'Type what your phone or watch says. It replaces the day’s steps.'
            : `${item.title}. Change the minutes and the calories follow.`}
        </p>
      </div>
      <Field
        label={isSteps ? 'Steps' : 'Minutes'}
        error={text !== '' && invalid ? `1 to ${max.toLocaleString('en-ZA')}` : undefined}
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
      {save.isError && (
        <p role="alert" className="font-semibold text-[14px] text-danger">
          Couldn’t save. Check your signal and try again.
        </p>
      )}
      <Button type="submit" size="lg" block disabled={invalid} loading={save.isPending}>
        Save
      </Button>
    </form>
  )
}
