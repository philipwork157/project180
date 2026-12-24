import {
  ApiError,
  api,
  meQuery,
  planQuery,
  rememberLocalOwner,
  sessionQuery,
  swapOptionsQuery,
} from '@project180/client'
import {
  type Board,
  buildBoard,
  type FinishResult,
  formatDuration,
  GROUP_KIND_LABELS,
  groupResultLabel,
  groupSummary,
  nextSet,
  reviveBoard,
  type SessionDetail,
  type SetState,
  uniqueExercises,
  usesTimer,
  WORKOUT_SECTION_LABELS,
  type WorkoutExerciseItem,
  type WorkoutGroup,
} from '@project180/shared'
import { Button, ConfirmDialog } from '@project180/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, Navigate, redirect, useNavigate } from '@tanstack/react-router'
import { Check, ChevronDown, CloudOff, RotateCcw, Square, Timer } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Celebration } from '../components/celebration'
import { Elapsed } from '../components/elapsed'
import { IntervalTimer } from '../components/interval-timer'
import { RestTimer } from '../components/rest-timer'
import { SwapSheet } from '../components/swap-sheet'
import { WodTimer } from '../components/wod-timer'
import { type Block, toBlocks } from '../components/workout-blocks'
import { ExerciseCard } from '../components/workout-exercise-card'
import { FinishSheet, StopSheet } from '../components/workout-finish'
import { useHeartbeat } from '../lib/use-heartbeat'
import { useSetSync } from '../lib/use-set-sync'

export const Route = createFileRoute('/workout/$sessionId')({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery)
    if (!me) throw redirect({ to: '/login' })
    if (me.mustChangePassword) throw redirect({ to: '/choose-password' })
    // The sets typed here are kept on this phone for this person only.
    rememberLocalOwner(me.id)
    return { me }
  },
  component: WorkoutPage,
})

const storageKey = (id: number) => `project180-workout-${id}`

/** AMRAP and for-time scores by group number, kept next to the board until the workout ends. */
const resultsKey = (id: number) => `${storageKey(id)}-results`
function loadResults(id: number): Record<number, string> {
  try {
    return JSON.parse(localStorage.getItem(resultsKey(id)) ?? '{}') as Record<number, string>
  } catch {
    return {}
  }
}

function loadBoard(session: SessionDetail): Board {
  try {
    const raw = localStorage.getItem(storageKey(session.id))
    // A save that was on its way when the app closed never finished: send it again.
    if (raw) return reviveBoard(JSON.parse(raw) as Board)
  } catch {
    // Storage unavailable: start from the server's copy.
  }
  return buildBoard(session)
}

function WorkoutPage() {
  const { sessionId } = Route.useParams()
  useHeartbeat()
  const session = useQuery(sessionQuery(Number(sessionId)))
  if (session.isError) {
    return (
      <div className="mx-auto max-w-md p-6 pt-safe">
        <p className="font-bold">That workout couldn’t be loaded.</p>
        <Link to="/" className="mt-3 inline-block font-bold text-brand-text">
          Back to today
        </Link>
      </div>
    )
  }
  if (!session.data) return <div className="min-h-dvh animate-pulse bg-bg" />
  // Finished or discarded (e.g. reopened with Back): it can't be logged any more.
  if (session.data.status !== 'in_progress') return <Navigate to="/" replace />
  return <ActiveWorkout key={session.data.id} session={session.data} />
}

function ActiveWorkout({ session }: { session: SessionDetail }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const exercises = uniqueExercises(session.exercises)
  const [board, setBoard] = useState<Board>(() => loadBoard(session))
  const [rest, setRest] = useState<{ endsAt: number; total: number } | null>(null)
  const [finishing, setFinishing] = useState(false)
  const [result, setResult] = useState<FinishResult | null>(null)
  const [intervals, setIntervals] = useState<number | null>(null)
  // AMRAP and for-time scores, offered as the workout's note when finishing.
  const [results, setResults] = useState(() => loadResults(session.id))
  const [confirmRestart, setConfirmRestart] = useState(false)
  const [stopping, setStopping] = useState(false)
  const restart = useMutation({
    mutationFn: async () => {
      // Nothing may still be on its way, or it would land after the clean start.
      await sync.flush()
      return api<{ session: SessionDetail }>(`/sessions/${session.id}/restart`, { method: 'POST' })
    },
    onSuccess: ({ session: fresh }) => {
      setResults({})
      setRest(null)
      sync.reset()
      setBoard(buildBoard(fresh))
      queryClient.setQueryData(sessionQuery(session.id).queryKey, fresh)
      void queryClient.invalidateQueries({ queryKey: ['plan'] })
      setConfirmRestart(false)
      navigator.vibrate?.([20, 40, 20])
      window.scrollTo({ top: 0, behavior: 'smooth' })
    },
  })
  const boardRef = useRef(board)
  boardRef.current = board

  // Keep typed-in numbers if the app is closed mid-workout.
  useEffect(() => {
    try {
      localStorage.setItem(storageKey(session.id), JSON.stringify(board))
    } catch {
      // Private mode: nothing to do.
    }
  }, [board, session.id])
  useEffect(() => {
    try {
      localStorage.setItem(resultsKey(session.id), JSON.stringify(results))
    } catch {
      // Private mode: nothing to do.
    }
  }, [results, session.id])

  useWakeLock()

  const patchSet = useCallback(
    (exerciseId: number, clientUuid: string, patch: Partial<SetState>) => {
      setBoard((b) => ({
        ...b,
        [exerciseId]: (b[exerciseId] ?? []).map((s) =>
          s.clientUuid === clientUuid ? { ...s, ...patch } : s,
        ),
      }))
    },
    [],
  )

  // Follows the session: a swap can bring in a new warm-up exercise.
  const warmUps = useRef(new Set<number>())
  warmUps.current = new Set(
    session.exercises.filter((e) => e.section === 'warm_up').map((e) => e.exerciseId),
  )
  const sync = useSetSync({
    sessionId: session.id,
    boardRef,
    patchSet,
    isWarmup: (exerciseId) => warmUps.current.has(exerciseId),
  })
  const pushSet = sync.push

  const groupOf = (ex: WorkoutExerciseItem) =>
    ex.supersetGroup !== null
      ? session.groups.find((g) => g.groupNumber === ex.supersetGroup)
      : undefined

  function startRest(seconds: number) {
    if (seconds > 0) setRest({ endsAt: Date.now() + seconds * 1000, total: seconds })
  }

  function toggle(ex: WorkoutExerciseItem, set: SetState) {
    if (set.done) {
      void sync.untick(ex.exerciseId, set.clientUuid)
      return
    }
    navigator.vibrate?.(30)
    const done = { ...set, done: true }
    patchSet(ex.exerciseId, set.clientUuid, { done: true })
    void pushSet(ex.exerciseId, done)
    const group = groupOf(ex)
    if (!group) return startRest(ex.restSeconds)
    // In a superset or circuit, rest only once the whole round is done.
    if (usesTimer(group.kind)) return
    const roundDone = exercises
      .filter((e) => e.supersetGroup === group.groupNumber && e.exerciseId !== ex.exerciseId)
      .every((e) => {
        // An exercise with no set this round (swapped out partway) doesn't hold it up.
        const other = boardRef.current[e.exerciseId]?.find((s) => s.setNumber === set.setNumber)
        return !other || other.done
      })
    if (roundDone) startRest(group.restSeconds ?? 0)
  }

  /**
   * A group timer finished (or stopped): log every set of the rounds that were done. An AMRAP
   * can go past the planned rounds, so extra rounds add sets (copying the last one's numbers).
   */
  function logIntervals(group: WorkoutGroup, roundsDone: number) {
    for (const ex of exercises.filter((e) => e.supersetGroup === group.groupNumber)) {
      const timed = ex.trackingType === 'time' || ex.trackingType === 'distance_time'
      const seconds = group.kind === 'interval' || group.kind === 'emom' ? group.workSeconds : null
      const sets = boardRef.current[ex.exerciseId] ?? []
      const timePatch = timed && seconds ? { seconds: String(seconds) } : {}
      for (const s of sets) {
        if (s.done || s.setNumber > roundsDone) continue
        const patch = { done: true, ...timePatch }
        patchSet(ex.exerciseId, s.clientUuid, patch)
        void pushSet(ex.exerciseId, { ...s, ...patch })
      }
      const extra: SetState[] = []
      while (sets.length + extra.length < roundsDone)
        extra.push({ ...nextSet([...sets, ...extra]), done: true, ...timePatch })
      if (extra.length) {
        setBoard((b) => ({ ...b, [ex.exerciseId]: [...(b[ex.exerciseId] ?? []), ...extra] }))
        for (const set of extra) void pushSet(ex.exerciseId, set)
      }
    }
  }

  function addSet(ex: WorkoutExerciseItem) {
    setBoard((b) => {
      const sets = b[ex.exerciseId] ?? []
      return { ...b, [ex.exerciseId]: [...sets, nextSet(sets)] }
    })
  }

  /**
   * Before finishing or swapping: retries sets that failed to save and waits for everything still
   * sending. Refuses while any set still hasn't reached the server, so it is never lost.
   */
  async function flushSets() {
    const unsaved = await sync.flush()
    if (unsaved > 0)
      throw new Error(
        `${unsaved} ${unsaved === 1 ? 'set hasn’t' : 'sets haven’t'} saved yet. Check your signal and try again: nothing is lost.`,
      )
  }

  /** Ticks every untouched set that has numbers in it, and waits for them to save. */
  async function logAllSets() {
    const saves: Promise<void>[] = []
    for (const ex of exercises) {
      for (const s of boardRef.current[ex.exerciseId] ?? []) {
        if (s.done || !(s.weight || s.reps || s.seconds || s.distance || s.metres)) continue
        patchSet(ex.exerciseId, s.clientUuid, { done: true })
        saves.push(pushSet(ex.exerciseId, { ...s, done: true }))
      }
    }
    await Promise.all(saves)
  }

  // Swapping an exercise (machine taken, no equipment). The options load now, so the sheet
  // opens instantly even with poor signal.
  useEffect(() => {
    void queryClient.prefetchQuery(swapOptionsQuery)
  }, [queryClient])
  const [swapping, setSwapping] = useState<WorkoutExerciseItem | null>(null)
  const swap = useMutation({
    mutationFn: async ({ from, to }: { from: number; to: number }) => {
      // The server keeps logged sets with the exercise they were done on: send them first.
      await flushSets()
      return api<{ session: SessionDetail }>(`/sessions/${session.id}/swap`, {
        method: 'POST',
        body: { exerciseId: from, replacementId: to },
      })
    },
    onSuccess: ({ session: fresh }, { from, to }) => {
      // Both exercises get fresh rows (targets, last time); every other card keeps what's typed.
      const rebuilt = buildBoard(fresh)
      setBoard((b) => {
        const next: Board = {}
        for (const ex of uniqueExercises(fresh.exercises)) {
          const id = ex.exerciseId
          next[id] = (id === from || id === to ? rebuilt[id] : b[id]) ?? rebuilt[id] ?? []
        }
        return next
      })
      queryClient.setQueryData(sessionQuery(session.id).queryKey, fresh)
      // "You used before" changes: refresh it in the background.
      void queryClient.invalidateQueries({ queryKey: swapOptionsQuery.queryKey })
      navigator.vibrate?.(20)
      setSwapping(null)
    },
  })
  const loggedOn = (exerciseId: number) => (board[exerciseId] ?? []).filter((s) => s.done).length

  const allSets = Object.values(board).flat()
  const doneCount = allSets.filter((s) => s.done).length
  const unsynced = allSets.filter((s) => s.done && s.sync !== 'idle').length

  function done() {
    try {
      localStorage.removeItem(storageKey(session.id))
      localStorage.removeItem(resultsKey(session.id))
    } catch {
      // ignore
    }
    clearActive()
    // Leave straight away (replace: Back shouldn't reopen it); the rest refreshes in the background.
    void navigate({ to: '/', replace: true })
    void queryClient.invalidateQueries({ queryKey: ['plan'] })
    void queryClient.invalidateQueries({ queryKey: ['stats'] })
    void queryClient.invalidateQueries({ queryKey: ['sessions'] })
  }

  /**
   * The server has closed this session: drop the "workout in progress" bar from the cached plan
   * now, instead of waiting for the plan to download again.
   */
  function clearActive() {
    queryClient.setQueryData(planQuery.queryKey, (old) =>
      old && old.activeSession?.id === session.id ? { ...old, activeSession: null } : old,
    )
  }

  return (
    <div className="min-h-dvh bg-bg pb-40">
      <header className="sticky top-0 z-20 border-border border-b bg-surface/95 px-4 pt-safe pb-3 backdrop-blur md:px-8 lg:px-12">
        <div className="flex w-full items-center gap-2 pt-2">
          <Link
            to="/"
            className="inline-flex h-11 items-center gap-1.5 rounded-pill bg-surface-raised pr-4 pl-3 font-bold text-[15px] transition hover:text-brand-text active:scale-95"
          >
            <ChevronDown className="size-5" aria-hidden />
            Minimise
          </Link>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => setConfirmRestart(true)}
            className="inline-flex h-11 items-center gap-1.5 rounded-pill px-3 font-bold text-[15px] text-ink-muted transition hover:bg-danger/10 hover:text-danger active:scale-95 sm:px-4"
          >
            <RotateCcw className="size-[18px]" aria-hidden />
            <span className="max-sm:sr-only">Start over</span>
          </button>
          <button
            type="button"
            onClick={() => setStopping(true)}
            className="inline-flex h-11 items-center gap-1.5 rounded-pill px-3 font-bold text-[15px] text-ink-muted transition hover:bg-danger/10 hover:text-danger active:scale-95 sm:px-4"
          >
            <Square className="size-[16px]" aria-hidden />
            <span className="max-sm:sr-only">Stop</span>
          </button>
          <Button
            variant="lime"
            onClick={() => setFinishing(true)}
            icon={<Check className="size-[18px]" aria-hidden />}
          >
            Finish
          </Button>
        </div>
        <div className="mt-3 flex w-full flex-wrap items-end justify-between gap-x-4 gap-y-1">
          <h1 className="min-w-0 truncate font-display font-extrabold text-[24px] leading-tight md:text-[28px]">
            {session.workoutName ?? 'Workout'}
          </h1>
          <p className="flex items-center gap-3 font-semibold text-[14px] text-ink-muted">
            <span className="inline-flex items-center gap-1.5 text-steel-text">
              <Timer className="size-4" aria-hidden />
              <Elapsed
                since={session.startedAt}
                className="tabular font-bold font-display text-[17px]"
              />
            </span>
            <span className="tabular">
              <b className="text-ink">{doneCount}</b>/{allSets.length} sets
            </span>
            {unsynced > 0 && (
              <span className="inline-flex items-center gap-1 text-sand-text">
                <CloudOff className="size-3.5" aria-hidden />
                {unsynced} saving
              </span>
            )}
          </p>
        </div>
        <div className="mt-3 h-2 w-full overflow-hidden rounded-pill bg-surface-raised">
          <motion.div
            className="h-full rounded-pill bg-lime"
            initial={false}
            animate={{ width: `${allSets.length ? (doneCount / allSets.length) * 100 : 0}%` }}
            transition={{ type: 'spring', stiffness: 200, damping: 26 }}
          />
        </div>
      </header>

      <main className="grid w-full grid-cols-1 items-start gap-4 px-4 pt-4 md:px-8 lg:grid-cols-2 lg:px-12 2xl:grid-cols-3">
        {toBlocks(exercises, session.groups).map((block, bi, blocks) => {
          const sectionOf = (b: Block) =>
            b.type === 'single' ? b.exercise.section : (b.items[0]?.exercise.section ?? 'main')
          const hasParts = exercises.some((e) => e.section !== 'main')
          const heading =
            hasParts && (bi === 0 || sectionOf(blocks[bi - 1] as Block) !== sectionOf(block)) ? (
              <h2
                key={`h-${sectionOf(block)}`}
                className="col-span-full mt-2 flex items-baseline gap-3 font-extrabold text-[12px] uppercase tracking-[0.16em] first:mt-0"
              >
                {WORKOUT_SECTION_LABELS[sectionOf(block)]}
                {sectionOf(block) === 'warm_up' && (
                  <span className="font-semibold text-[12px] text-ink-muted normal-case tracking-normal">
                    Not counted in your volume or records
                  </span>
                )}
              </h2>
            ) : null
          const card = (ex: WorkoutExerciseItem, i: number, grouped = false) => (
            <ExerciseCard
              key={ex.exerciseId}
              index={i}
              exercise={ex}
              grouped={grouped}
              sets={board[ex.exerciseId] ?? []}
              previous={session.previous[ex.exerciseId] ?? []}
              onToggle={(set) => toggle(ex, set)}
              onEdit={(set, patch) => patchSet(ex.exerciseId, set.clientUuid, patch)}
              onCommit={(set) => set.done && void pushSet(ex.exerciseId, set)}
              onAddSet={() => addSet(ex)}
              onSwap={() => {
                swap.reset()
                setSwapping(ex)
              }}
            />
          )
          if (block.type === 'single')
            return heading
              ? [heading, card(block.exercise, block.index)]
              : card(block.exercise, block.index)
          const g = block.group
          return [
            heading,
            <section
              key={`g${g.groupNumber}`}
              className="col-span-full rounded-xl bg-brand-soft p-3 md:p-4"
            >
              <div className="mb-3 flex flex-wrap items-center gap-3 px-1">
                <span className="grid size-9 place-items-center rounded-full bg-brand font-display font-extrabold text-on-brand">
                  {block.letter}
                </span>
                <div className="min-w-0 flex-1 basis-56">
                  <h2 className="font-bold text-[17px] text-brand-text">
                    {GROUP_KIND_LABELS[g.kind]}
                    {g.kind !== 'amrap' && ` · ${g.rounds} ${g.rounds === 1 ? 'round' : 'rounds'}`}
                  </h2>
                  <p className="font-semibold text-[13px] text-ink-muted">
                    {g.kind === 'superset' || g.kind === 'circuit'
                      ? `Do them back to back, then rest ${g.restSeconds ? formatDuration(g.restSeconds) : 'as needed'}`
                      : groupSummary(g, block.items.length)}
                  </p>
                </div>
                {results[g.groupNumber] && (
                  <p className="w-full rounded-md bg-surface px-3 py-2 font-bold text-[14px] text-brand-text">
                    {results[g.groupNumber]}
                  </p>
                )}
                {usesTimer(g.kind) && (
                  <Button
                    variant="primary"
                    className="w-full sm:w-auto"
                    icon={<Timer className="size-[18px]" aria-hidden />}
                    onClick={() => setIntervals(g.groupNumber)}
                  >
                    Start timer
                  </Button>
                )}
              </div>
              <div className="grid items-start gap-3 lg:grid-cols-2 2xl:grid-cols-3">
                {block.items.map(({ exercise, index }) => card(exercise, index, true))}
              </div>
            </section>,
          ]
        })}
        {exercises.length === 0 && (
          <p className="col-span-full rounded-lg bg-surface p-6 text-center text-ink-muted">
            This workout has no exercises yet.
          </p>
        )}
        <Button
          variant="lime"
          size="lg"
          block
          className="col-span-full mt-2"
          onClick={() => setFinishing(true)}
        >
          Finish workout
        </Button>
      </main>

      <AnimatePresence>
        {rest && (
          <RestTimer
            key="rest"
            endsAt={rest.endsAt}
            total={rest.total}
            onAdjust={(s) =>
              setRest((r) =>
                r ? { ...r, endsAt: r.endsAt + s * 1000, total: Math.max(1, r.total + s) } : r,
              )
            }
            onClose={() => setRest(null)}
          />
        )}
      </AnimatePresence>

      <ConfirmDialog
        open={confirmRestart}
        title="Start this workout over?"
        confirmLabel="Yes, start over"
        loading={restart.isPending}
        onConfirm={() => restart.mutate()}
        onClose={() => {
          setConfirmRestart(false)
          restart.reset()
        }}
      >
        <p>Everything from this session is wiped and you start fresh:</p>
        <ul className="mt-3 flex flex-col gap-2 rounded-md bg-danger/10 p-4 font-semibold text-[15px] text-ink">
          <li className="flex items-center gap-2">
            <RotateCcw className="size-4 text-danger" aria-hidden />
            {doneCount === 0
              ? 'No sets logged yet'
              : `${doneCount} logged ${doneCount === 1 ? 'set is' : 'sets are'} deleted`}
          </li>
          <li className="flex items-center gap-2">
            <Timer className="size-4 text-danger" aria-hidden />
            The timer goes back to 0:00 (now <Elapsed since={session.startedAt} />)
          </li>
        </ul>
        <p className="mt-3 font-bold text-danger">This can’t be undone.</p>
        {restart.isError && (
          <p role="alert" className="mt-2 font-semibold text-danger">
            {restart.error instanceof ApiError
              ? restart.error.message
              : 'No connection. Try again in a moment.'}
          </p>
        )}
      </ConfirmDialog>

      <AnimatePresence>
        {intervals !== null &&
          (() => {
            const g = session.groups.find((x) => x.groupNumber === intervals)
            if (!g) return null
            const members = exercises.filter((e) => e.supersetGroup === intervals)
            const name = session.workoutName ?? 'Workout'
            if (g.kind === 'amrap' || g.kind === 'for_time')
              return (
                <WodTimer
                  key="wod"
                  title={`${name} · ${GROUP_KIND_LABELS[g.kind]}`}
                  kind={g.kind}
                  exercises={members.map((m) => m.exerciseName)}
                  rounds={g.rounds}
                  capSeconds={g.kind === 'amrap' ? (g.workSeconds ?? 720) : g.workSeconds}
                  onFinish={(r) => {
                    logIntervals(g, r.rounds)
                    setResults((x) => ({ ...x, [g.groupNumber]: groupResultLabel(g, r) }))
                  }}
                  onClose={() => setIntervals(null)}
                />
              )
            const emom = g.kind === 'emom'
            const work = g.workSeconds ?? (emom ? 60 : 20)
            return (
              <IntervalTimer
                key="intervals"
                title={`${name} · ${emom ? 'EMOM' : 'intervals'}`}
                exercises={members.map((m) => m.exerciseName)}
                rounds={g.rounds}
                workSeconds={work}
                restSeconds={emom ? 0 : (g.restSeconds ?? 10)}
                subtitle={emom ? groupSummary(g, members.length) : undefined}
                onFinish={(n) => logIntervals(g, n)}
                onClose={() => setIntervals(null)}
              />
            )
          })()}
      </AnimatePresence>

      <SwapSheet
        exercise={swapping}
        inWorkout={exercises.map((e) => e.exerciseId)}
        logged={swapping ? loggedOn(swapping.exerciseId) : 0}
        pendingId={swap.isPending ? (swap.variables?.to ?? null) : null}
        error={
          swap.isError
            ? swap.error instanceof Error
              ? swap.error.message
              : 'No connection. Try again when you have signal.'
            : null
        }
        onSwap={(to) => swapping && swap.mutate({ from: swapping.exerciseId, to })}
        onClose={() => !swap.isPending && setSwapping(null)}
      />

      <StopSheet
        open={stopping}
        onClose={() => setStopping(false)}
        sessionId={session.id}
        doneCount={doneCount}
        onFinish={() => {
          setStopping(false)
          setFinishing(true)
        }}
        onCancelled={done}
      />

      <FinishSheet
        open={finishing}
        onClose={() => setFinishing(false)}
        sessionId={session.id}
        doneCount={doneCount}
        totalCount={allSets.length}
        unsynced={unsynced}
        onLogAll={logAllSets}
        onFlush={flushSets}
        suggestedNotes={Object.values(results).join('\n')}
        onFinished={(r) => {
          clearActive()
          setFinishing(false)
          setRest(null)
          setResult(r)
        }}
        onDiscarded={done}
      />

      {result && (
        <Celebration title={session.workoutName ?? 'Workout'} result={result} onDone={done} />
      )}
    </div>
  )
}

/** Keeps the screen on during a workout (where the browser supports it). */
function useWakeLock() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    const request = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> }
        }
        lock = (await nav.wakeLock?.request('screen')) ?? null
      } catch {
        // Not supported or denied: the screen just follows normal sleep.
      }
    }
    void request()
    const onVisible = () => document.visibilityState === 'visible' && void request()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      void lock?.release()
    }
  }, [])
}
