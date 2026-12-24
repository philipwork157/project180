import { ApiError, api, exerciseBuilderQuery, putExercise } from '@project180/client'
import {
  EQUIPMENT_LABELS,
  type ExerciseBuildResult,
  MUSCLE_GROUP_LABELS,
  TRACKING_TYPE_LABELS,
} from '@project180/shared'
import { Button, DictateButton, Drawer, Field, Spinner, Textarea, toast } from '@project180/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Sparkles } from 'lucide-react'
import { useState } from 'react'

const EXAMPLES = [
  '4 kettlebell exercises for glutes',
  'Nordic curl, Copenhagen plank, Pallof press',
  'Mobility drills for hips and thoracic spine before squats',
  '5 home cardio drills with no equipment',
]

/**
 * "Build with Claude" on the Exercises page: shown when building exercises with Claude is on
 * and the site has a Claude key. It only adds new exercises: private to your business, or for the
 * shared library's own staff (`shared`), for every business.
 */
export function BuildExercisesWithClaude({ shared = false }: { shared?: boolean }) {
  const available = useExerciseBuilder()
  const [open, setOpen] = useState(false)
  if (!available) return null
  return (
    <>
      <Button
        variant="secondary"
        icon={<Sparkles className="size-5" aria-hidden />}
        onClick={() => setOpen(true)}
      >
        Build with Claude
      </Button>
      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title="Build exercises with Claude"
        description="Name the exercises or describe what you need. Claude fills in the details; you check and change them in the exercise drawer."
      >
        {open && <ExerciseBuilderForm shared={shared} onClose={() => setOpen(false)} />}
      </Drawer>
    </>
  )
}

/** Is building exercises with Claude switched on for this site? */
export function useExerciseBuilder() {
  return useQuery(exerciseBuilderQuery).data?.available ?? false
}

/**
 * The form and its result. Also used inline by the workout and program builders to add the
 * exercises Claude wanted but the library didn't have (`initialPrompt` lists them).
 */
export function ExerciseBuilderForm({
  initialPrompt = '',
  onClose,
  doneLabel = 'Done',
  shared = false,
}: {
  initialPrompt?: string
  /** You build for the shared library: new exercises reach every business. */
  shared?: boolean
  onClose: () => void
  doneLabel?: string
}) {
  const queryClient = useQueryClient()
  const [prompt, setPrompt] = useState(initialPrompt)
  const [error, setError] = useState<string>()
  const [result, setResult] = useState<ExerciseBuildResult | null>(null)
  const build = useMutation({
    mutationFn: () =>
      api<ExerciseBuildResult>('/exercise-builder', { method: 'POST', body: { prompt } }),
    onSuccess: (r) => {
      for (const e of r.created) putExercise(queryClient, e, true)
      void queryClient.invalidateQueries({ queryKey: ['exercises'] })
      toast({
        title:
          r.created.length === 0
            ? 'Nothing new to add'
            : `${r.created.length} ${r.created.length === 1 ? 'exercise' : 'exercises'} added`,
        description: r.created.length === 0 ? 'Your library already has them.' : undefined,
      })
      setResult(r)
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : 'Couldn’t reach the server. Try again.'),
  })

  if (result)
    return (
      <ExerciseBuildDone
        result={result}
        onAgain={() => {
          setResult(null)
          setPrompt('')
        }}
        onClose={onClose}
        doneLabel={doneLabel}
      />
    )

  const tooShort = prompt.trim().length < 3
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        setError(undefined)
        if (!tooShort) build.mutate()
      }}
    >
      <Field
        label="Which exercises?"
        hint="Name them, or say what you need (muscle, equipment, level). Up to 12 at a time."
        error={error}
      >
        {(id) => (
          <Textarea
            id={id}
            rows={4}
            maxLength={1000}
            placeholder="e.g. 4 kettlebell exercises for glutes"
            value={prompt}
            disabled={build.isPending}
            onChange={(e) => setPrompt(e.target.value)}
          />
        )}
      </Field>
      <DictateButton
        value={prompt}
        onChange={setPrompt}
        maxLength={1000}
        disabled={build.isPending}
      />
      {!initialPrompt && (
        <div className="flex flex-col gap-2">
          <span className="font-extrabold text-[11px] text-ink-muted uppercase tracking-[0.08em]">
            Try one
          </span>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                disabled={build.isPending}
                onClick={() => setPrompt(ex)}
                className="min-h-10 rounded-pill bg-surface-raised px-4 py-2 text-left font-semibold text-[13px] transition hover:ring-[1.5px] hover:ring-border-strong hover:ring-inset active:scale-[0.98] disabled:opacity-50"
              >
                {ex}
              </button>
            ))}
          </div>
        </div>
      )}
      {build.isPending && (
        <p
          className="flex items-center gap-3 rounded-md bg-surface-raised p-4 text-[14px]"
          aria-live="polite"
        >
          <Spinner />
          Claude is writing the exercises. This takes 10 to 30 seconds.
        </p>
      )}
      <p className="text-[13px] text-ink-muted">
        Your description and the names of your exercises are sent to Claude. Nothing about your
        clients is. It only adds new exercises,{' '}
        {shared ? 'shared with every business straight away' : 'private to your business'}; nothing
        you already have changes. Names your library already has are skipped.
      </p>
      <div className="flex flex-wrap items-center justify-end gap-3">
        <Button variant="ghost" onClick={onClose} disabled={build.isPending}>
          Cancel
        </Button>
        <Button
          type="submit"
          loading={build.isPending}
          disabled={tooShort}
          icon={<Sparkles className="size-4" aria-hidden />}
        >
          Add exercises
        </Button>
      </div>
    </form>
  )
}

function ExerciseBuildDone({
  result,
  onAgain,
  onClose,
  doneLabel,
}: {
  result: ExerciseBuildResult
  onAgain: () => void
  onClose: () => void
  doneLabel: string
}) {
  const n = result.created.length
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-3 rounded-md bg-surface-raised p-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-lime text-on-lime">
          <Check className="size-5" strokeWidth={3} aria-hidden />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-bold text-[15px]">
            {n === 0 ? 'Nothing new to add' : `Added ${n} ${n === 1 ? 'exercise' : 'exercises'}`}
          </p>
          <p className="text-[14px] text-ink-muted">
            {n === 0
              ? 'Your library already has everything you asked for.'
              : `${
                  result.created.some((e) => e.shared)
                    ? 'They’re in the shared library now, for every business.'
                    : 'They’re new in your library, private to your business.'
                } Open one under Exercises to add a photo or video, or change anything.`}
          </p>
        </div>
      </div>
      {n > 0 && (
        <ul className="flex w-full flex-col">
          {result.created.map((e) => (
            <li
              key={e.id}
              className="flex flex-col gap-1 border-border border-t py-2.5 first:border-t-0"
            >
              <span className="font-semibold text-[14px]">{e.name}</span>
              <span className="text-[13px] text-ink-muted">
                {MUSCLE_GROUP_LABELS[e.muscleGroup]} · {EQUIPMENT_LABELS[e.equipment]} ·{' '}
                {TRACKING_TYPE_LABELS[e.trackingType]}
              </span>
            </li>
          ))}
        </ul>
      )}
      {result.skipped.length > 0 && (
        <p className="text-[14px] text-ink-muted">
          Already in your library, so skipped: {result.skipped.join(', ')}.
        </p>
      )}
      {result.note && <p className="text-[14px] text-ink-muted">{result.note}</p>}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <Button variant="ghost" onClick={onAgain}>
          Add more
        </Button>
        <Button onClick={onClose}>{doneLabel}</Button>
      </div>
    </div>
  )
}

/**
 * The "Not in your library" box on a workout or program build: lists what Claude wanted and,
 * when exercise building is on, lets the coach add them with Claude right there.
 */
export function MissingExercises({ missing, swapHint }: { missing: string[]; swapHint: string }) {
  const available = useExerciseBuilder()
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState(false)
  if (missing.length === 0) return null
  if (adding)
    return (
      <div className="flex flex-col gap-4 rounded-md bg-surface-raised p-4">
        <p className="font-bold text-[15px]">Add the missing exercises</p>
        <ExerciseBuilderForm
          initialPrompt={`Add these exercises: ${missing.join(', ')}`}
          doneLabel="Back"
          onClose={() => {
            setAdding(false)
            setAdded(true)
          }}
        />
      </div>
    )
  return (
    <div className="flex flex-col gap-3 rounded-md bg-sand/20 p-4 text-[14px]">
      <div className="flex flex-col gap-1">
        <p className="font-bold text-sand-text">Not in your library</p>
        <p>
          Claude would also have used: {missing.join(', ')}.{' '}
          {added
            ? swapHint
            : `Nothing was added${available ? '' : '; add them under Exercises if you want them'}.`}
        </p>
      </div>
      {available && !added && (
        <Button
          variant="secondary"
          size="sm"
          className="self-start"
          icon={<Sparkles className="size-4" aria-hidden />}
          onClick={() => setAdding(true)}
        >
          Add them with Claude
        </Button>
      )}
    </div>
  )
}
