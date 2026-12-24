import { api, exercisesQuery, putExercise } from '@project180/client'
import {
  type Exercise,
  MUSCLE_GROUP_LABELS,
  MUSCLE_GROUPS,
  type MuscleGroup,
  matchesExercise,
  WORKOUT_SECTION_LABELS,
  WORKOUT_SECTIONS,
  type WorkoutSection,
} from '@project180/shared'
import { Button, Card, cn, MUSCLE_GROUP_TONE } from '@project180/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { type KeyboardEvent, useMemo, useState } from 'react'
import { SearchInput, Segmented } from './controls'
import { VideoButton } from './video-dialog'

/** Search, filter by muscle, click to add. Enter adds the top match. */
export function ExercisePicker({
  onAdd,
  addTo,
  onAddTo,
}: {
  onAdd: (e: Exercise) => void
  addTo: WorkoutSection
  onAddTo: (section: WorkoutSection) => void
}) {
  const queryClient = useQueryClient()
  const exercises = useQuery(exercisesQuery())
  const [search, setSearch] = useState('')
  const [group, setGroup] = useState<MuscleGroup | null>(null)
  const [flash, setFlash] = useState<number | null>(null)

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase()
    // Shared exercises this business hid stay out of the picker (workouts using one still show it).
    const found = (exercises.data ?? []).filter(
      (e) => !e.hidden && (!group || e.muscleGroup === group) && matchesExercise(e, q),
    )
    // Name matches first, then ones found by their search words.
    return q
      ? [
          ...found.filter((e) => e.name.toLowerCase().includes(q)),
          ...found.filter((e) => !e.name.toLowerCase().includes(q)),
        ]
      : found
  }, [exercises.data, search, group])
  const exact = matches.some((e) => e.name.toLowerCase() === search.trim().toLowerCase())

  const create = useMutation({
    mutationFn: (name: string) =>
      api<{ exercise: Exercise }>('/exercises', {
        method: 'POST',
        body: { name, muscleGroup: group ?? 'full_body' },
      }),
  })

  function add(e: Exercise) {
    onAdd(e)
    setFlash(e.id)
    setTimeout(() => setFlash(null), 600)
  }

  async function quickCreate() {
    const name = search.trim()
    if (!name) return
    const { exercise } = await create.mutateAsync(name)
    putExercise(queryClient, exercise, true)
    void queryClient.invalidateQueries({ queryKey: ['exercises'] })
    add(exercise)
    setSearch('')
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const first = matches[0]
    if (first) add(first)
    else void quickCreate()
  }

  return (
    <Card className="xl:sticky xl:top-8">
      <h2 className="font-bold text-[17px]">Add exercises</h2>
      <p className="mt-1 mb-3 text-[13px] text-ink-muted">
        Click to add. Enter adds the top match.
      </p>
      <div className="mb-3">
        <Segmented
          label="Add to"
          value={addTo}
          onChange={onAddTo}
          options={WORKOUT_SECTIONS.map((sct) => ({
            value: sct,
            label: WORKOUT_SECTION_LABELS[sct],
          }))}
        />
      </div>
      <SearchInput
        placeholder="Search or type a new name"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onKeyDown={onKeyDown}
        autoFocus
      />
      <div className="mt-3 flex flex-wrap gap-1.5">
        {MUSCLE_GROUPS.map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={group === g}
            onClick={() => setGroup(group === g ? null : g)}
            className={cn(
              'h-7 rounded-pill px-3 font-bold text-[12px] transition',
              group === g
                ? 'bg-brand text-on-brand'
                : 'bg-surface-raised text-ink-muted hover:text-ink',
            )}
          >
            {MUSCLE_GROUP_LABELS[g]}
          </button>
        ))}
      </div>
      <ul className="-mx-2 mt-3 max-h-[52vh] overflow-y-auto">
        {matches.map((e) => (
          <li key={e.id} className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => add(e)}
              className={cn(
                'flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-2 text-left transition hover:bg-surface-raised',
                flash === e.id && 'bg-lime/30',
              )}
            >
              <span
                className={cn(
                  'size-2.5 shrink-0 rounded-full',
                  toneDot[MUSCLE_GROUP_TONE[e.muscleGroup]],
                )}
              />
              <span className="flex-1 truncate font-semibold text-[15px]">{e.name}</span>
              <Plus className="size-4 text-brand-text" aria-hidden />
            </button>
            <VideoButton exerciseId={e.id} name={e.name} hasVideo={Boolean(e.videoUrl)} />
          </li>
        ))}
      </ul>
      {search.trim() && !exact && (
        <Button
          variant="secondary"
          block
          className="mt-3"
          loading={create.isPending}
          icon={<Plus className="size-4" aria-hidden />}
          onClick={quickCreate}
        >
          Create “{search.trim()}”{group ? ` (${MUSCLE_GROUP_LABELS[group]})` : ''}
        </Button>
      )}
      {matches.length === 0 && !search.trim() && (
        <p className="mt-3 text-[14px] text-ink-muted">
          No exercises yet. Type a name to create one.
        </p>
      )}
    </Card>
  )
}

const toneDot: Record<string, string> = {
  neutral: 'bg-ink-muted',
  brand: 'bg-brand',
  lime: 'bg-lime',
  clay: 'bg-clay',
  steel: 'bg-steel',
  sand: 'bg-sand',
  mauve: 'bg-mauve',
}
