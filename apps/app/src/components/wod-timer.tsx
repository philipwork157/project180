import { formatDuration } from '@project180/shared'
import { Button } from '@project180/ui'
import { Check, Pause, Play, Plus, X } from 'lucide-react'
import { motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'

export interface WodResult {
  rounds: number
  /** For time: how long it took (or the cap). AMRAP: the cap. */
  seconds: number
  capped: boolean
}

const READY_SECONDS = 5

/** A short beep (silently skipped where audio isn't allowed). */
function useBeep() {
  const ctx = useRef<AudioContext | null>(null)
  return useCallback((freq: number, ms = 120) => {
    try {
      ctx.current ??= new AudioContext()
      const osc = ctx.current.createOscillator()
      const gain = ctx.current.createGain()
      osc.frequency.value = freq
      gain.gain.value = 0.08
      osc.connect(gain).connect(ctx.current.destination)
      osc.start()
      osc.stop(ctx.current.currentTime + ms / 1000)
    } catch {
      // No audio: the vibration and colours still carry it.
    }
  }, [])
}

/**
 * Full-screen timer for an AMRAP (counts down the time cap; tap "Round done" after each round)
 * or a for-time block (counts up until the last round, or the cap). Charcoal in both themes,
 * lime while the clock runs.
 */
export function WodTimer({
  title,
  kind,
  exercises,
  rounds,
  capSeconds,
  onFinish,
  onClose,
}: {
  title: string
  kind: 'amrap' | 'for_time'
  exercises: string[]
  /** For time: the rounds to do. AMRAP: only a rough target. */
  rounds: number
  /** AMRAP: always set. For time: null = no cap. */
  capSeconds: number | null
  /** Called once with the result, so the sets can be logged. */
  onFinish: (result: WodResult) => void
  onClose: () => void
}) {
  const beep = useBeep()
  const [startAt] = useState(() => Date.now() + READY_SECONDS * 1000)
  const [pausedMs, setPausedMs] = useState(0)
  const [pausedAt, setPausedAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [done, setDone] = useState<WodResult | null>(null)
  const [roundsDone, setRoundsDone] = useState(0)
  const finished = useRef(false)
  const lastBeep = useRef<number | null>(null)

  const clockNow = pausedAt ?? now
  const elapsed = Math.max(0, (clockNow - startAt - pausedMs) / 1000)
  const ready = clockNow < startAt
  const readyLeft = Math.ceil((startAt - clockNow) / 1000)
  const left = capSeconds != null ? Math.max(0, capSeconds - elapsed) : null

  const finish = useCallback(
    (result: WodResult) => {
      if (finished.current) return
      finished.current = true
      setDone(result)
      navigator.vibrate?.([200, 80, 200, 80, 400])
      beep(990, 400)
      onFinish(result)
    },
    [beep, onFinish],
  )

  useEffect(() => {
    if (done || pausedAt !== null) return
    const id = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(id)
  }, [done, pausedAt])

  // Beeps: the last 3 seconds of the get-ready count and of the cap.
  useEffect(() => {
    if (done || pausedAt !== null) return
    const tick = ready ? readyLeft : left != null ? Math.ceil(left) : null
    if (tick != null && tick <= 3 && tick > 0 && lastBeep.current !== tick) {
      lastBeep.current = tick
      beep(660)
    }
  }, [ready, readyLeft, left, done, pausedAt, beep])

  // Time's up.
  useEffect(() => {
    if (done || ready || left === null || left > 0) return
    finish({ rounds: roundsDone, seconds: capSeconds ?? 0, capped: kind === 'for_time' })
  }, [done, ready, left, finish, roundsDone, capSeconds, kind])

  function roundDone() {
    if (ready || done) return
    const n = roundsDone + 1
    setRoundsDone(n)
    navigator.vibrate?.(60)
    beep(880, 150)
    if (kind === 'for_time' && n >= rounds)
      finish({ rounds: n, seconds: Math.round(elapsed), capped: false })
  }

  function togglePause() {
    if (pausedAt === null) setPausedAt(Date.now())
    else {
      setPausedMs((p) => p + (Date.now() - pausedAt))
      setNow(Date.now())
      setPausedAt(null)
    }
  }

  function stop() {
    if (!finished.current && roundsDone > 0) {
      finished.current = true
      onFinish({ rounds: roundsDone, seconds: Math.round(elapsed), capped: false })
    }
    onClose()
  }

  const shown = ready
    ? String(readyLeft)
    : formatDuration(kind === 'amrap' ? (left ?? 0) : Math.floor(elapsed))
  const color = ready ? '#f5f3ed' : 'var(--lime)'
  const subtitle =
    kind === 'amrap'
      ? `As many rounds as you can in ${formatDuration(capSeconds ?? 0)}`
      : `${rounds} ${rounds === 1 ? 'round' : 'rounds'} for time${capSeconds ? ` · cap ${formatDuration(capSeconds)}` : ''}`

  return (
    <motion.div
      role="dialog"
      aria-modal
      aria-label={`${title} timer`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex flex-col bg-[#202321] px-5 pt-safe pb-safe text-[#f5f3ed]"
    >
      <div className="flex items-center justify-between gap-3 py-3">
        <div className="min-w-0">
          <p className="font-extrabold text-[11px] text-lime uppercase tracking-[0.2em]">{title}</p>
          <p className="mt-0.5 font-semibold text-[14px] text-[#f5f3ed]/70">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={stop}
          aria-label="Stop the timer"
          className="grid size-11 shrink-0 place-items-center rounded-full bg-[#f5f3ed]/10 transition active:scale-95"
        >
          <X className="size-5" aria-hidden />
        </button>
      </div>

      <div className="flex flex-1 flex-col items-center justify-center gap-6 md:flex-row md:gap-16">
        <div className="flex flex-col items-center gap-4">
          <p
            className="font-display font-extrabold text-[15px] uppercase tracking-[0.3em]"
            style={{ color }}
          >
            {done
              ? done.capped
                ? 'Time cap'
                : 'Done'
              : ready
                ? 'Get ready'
                : kind === 'amrap'
                  ? 'Time left'
                  : 'Time'}
          </p>
          {done ? (
            <motion.span
              initial={{ scale: 0.4 }}
              animate={{ scale: [0.4, 1.15, 1] }}
              className="grid size-28 place-items-center rounded-full bg-lime text-on-lime"
            >
              <Check className="size-14" strokeWidth={3} aria-hidden />
            </motion.span>
          ) : (
            <span className="metric text-[88px] leading-none md:text-[120px]" aria-live="off">
              {shown}
            </span>
          )}
          <p className="font-display font-extrabold text-[28px] leading-8" aria-live="polite">
            {done && kind === 'for_time' && !done.capped
              ? `${formatDuration(done.seconds)} for ${done.rounds} ${done.rounds === 1 ? 'round' : 'rounds'}`
              : `${roundsDone} ${roundsDone === 1 ? 'round' : 'rounds'}${kind === 'for_time' ? ` of ${rounds}` : ''}`}
          </p>
        </div>

        <ol className="flex w-full max-w-sm flex-col gap-2 rounded-lg bg-[#f5f3ed]/5 p-4">
          <li className="font-extrabold text-[11px] text-[#f5f3ed]/60 uppercase tracking-[0.08em]">
            Each round
          </li>
          {exercises.map((name, i) => (
            <li
              key={`${name}#${exercises.slice(0, i).filter((n) => n === name).length}`}
              className="flex items-center gap-3 font-semibold text-[16px]"
            >
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#f5f3ed]/10 font-bold text-[12px]">
                {i + 1}
              </span>
              {name}
            </li>
          ))}
        </ol>
      </div>

      <div className="flex items-center justify-center gap-3 py-6">
        {done ? (
          <Button variant="lime" size="lg" className="w-full max-w-sm" onClick={onClose}>
            Logged. Back to the workout
          </Button>
        ) : (
          <>
            <button
              type="button"
              onClick={togglePause}
              aria-label={pausedAt === null ? 'Pause' : 'Resume'}
              className="grid size-14 place-items-center rounded-full bg-[#f5f3ed]/10 transition active:scale-95"
            >
              {pausedAt === null ? (
                <Pause className="size-6 fill-current" aria-hidden />
              ) : (
                <Play className="size-6 fill-current" aria-hidden />
              )}
            </button>
            <Button
              variant="lime"
              size="lg"
              className="min-h-16 flex-1 text-[18px] md:max-w-sm md:flex-none md:px-12"
              disabled={ready || pausedAt !== null}
              icon={<Plus className="size-5" aria-hidden />}
              onClick={roundDone}
            >
              Round done
            </Button>
          </>
        )}
      </div>
    </motion.div>
  )
}
