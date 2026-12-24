import { ApiError, api, workoutQuery } from '@project180/client'
import {
  type Exercise,
  isBusinessAdmin,
  type WorkoutDetail,
  type WorkoutInput,
  type WorkoutSection,
} from '@project180/shared'
import { Button, Card, Field, IconButton, Input, Textarea, toast } from '@project180/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Archive, ArrowLeft, Copy, Trash2, UserRound } from 'lucide-react'
import { AnimatePresence, Reorder } from 'motion/react'
import { useState } from 'react'
import { DeleteForGood } from '../../components/delete-for-good'
import { HistoryControls, useDraftBackup, useDraftHistory } from '../../components/draft-history'
import { useUnsavedChangesGuard } from '../../components/unsaved-changes'
import {
  type Draft,
  EMPTY,
  estimateMinutes,
  fromWorkout,
  GROUP_LETTERS,
  type GroupSettings,
  newRow,
  normalizeGroups,
  type Row,
  sortBySection,
  toInput,
} from '../../components/workout-draft'
import { ExercisePicker } from '../../components/workout-exercise-picker'
import { ExerciseRow } from '../../components/workout-exercise-row'

export const Route = createFileRoute('/_dash/workouts_/$workoutId')({
  component: WorkoutEditorPage,
})

function WorkoutEditorPage() {
  const { workoutId } = Route.useParams()
  const { me } = Route.useRouteContext()
  const isNew = workoutId === 'new'
  const workout = useQuery({ ...workoutQuery(Number(workoutId)), enabled: !isNew })
  if (!isNew && !workout.data) {
    return (
      <p className="p-8 font-semibold text-ink-muted">
        {workout.isError ? 'Workout not found.' : 'Loading…'}
      </p>
    )
  }
  return (
    <Builder
      key={workoutId}
      id={isNew ? null : Number(workoutId)}
      initial={workout.data ? fromWorkout(workout.data) : EMPTY}
      canEdit={
        !workout.data ||
        (workout.data.clientId !== null
          ? workout.data.clientCoachId === me.id || workout.data.clientId === me.id
          : workout.data.createdBy === me.id || isBusinessAdmin(me.role))
      }
      clientName={
        workout.data?.clientId != null ? (workout.data.clientName ?? 'this client') : null
      }
    />
  )
}

function Builder({
  id,
  initial,
  canEdit,
  clientName,
}: {
  id: number | null
  initial: Draft
  canEdit: boolean
  /** Set when this is a client's personal copy. */
  clientName: string | null
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { draft, setDraft, undo, redo, canUndo, canRedo } = useDraftHistory<Draft>(initial)
  const [savedDraft, setSavedDraft] = useState<Draft>(initial)
  const [saved, setSaved] = useState(() => JSON.stringify(toInput(initial)))
  const [error, setError] = useState<string>()
  const [deleting, setDeleting] = useState(false)
  const dirty = JSON.stringify(toInput(draft)) !== saved

  const update = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const updateRow = (key: string, patch: Partial<Row>) =>
    setDraft((d) => {
      const rows = d.rows.map((r) => (r.key === key ? { ...r, ...patch } : r))
      // Moving to another part: re-sort, and leave any group it was in.
      if (!patch.section) return { ...d, rows }
      return normalizeGroups({
        ...d,
        rows: sortBySection(rows.map((r) => (r.key === key ? { ...r, group: null } : r))),
      })
    })
  const [addTo, setAddTo] = useState<WorkoutSection>('main')
  const removeRow = (key: string) =>
    setDraft((d) => normalizeGroups({ ...d, rows: d.rows.filter((r) => r.key !== key) }))

  /** Joins row i with the row after it into one group (or extends/merges groups). */
  const linkNext = (i: number) =>
    setDraft((d) => {
      const a = d.rows[i]
      const b = d.rows[i + 1]
      if (!a || !b) return d
      const used = Object.keys(d.groups).map(Number)
      const target = a.group ?? b.group ?? Math.max(0, ...used) + 1
      const groups = { ...d.groups }
      if (!groups[target]) {
        const timed = a.trackingType === 'time' || a.trackingType === 'distance_time'
        groups[target] = {
          kind: timed ? 'interval' : 'superset',
          rounds: a.targetSets ?? 3,
          workSeconds: timed ? 20 : null,
          restSeconds: timed ? 10 : 90,
        }
      }
      const merge = b.group !== null && b.group !== target ? b.group : null
      const rows = d.rows.map((r, j) =>
        j === i || j === i + 1 || (merge !== null && r.group === merge)
          ? { ...r, group: target }
          : r,
      )
      return normalizeGroups({ ...d, rows, groups })
    })

  /** Splits a group between row i and the row after it. */
  const unlinkNext = (i: number) =>
    setDraft((d) => {
      const g = d.rows[i]?.group
      if (g == null) return d
      const fresh = Math.max(0, ...Object.keys(d.groups).map(Number)) + 1
      const rows = d.rows.map((r, j) => (j > i && r.group === g ? { ...r, group: fresh } : r))
      const groups = { ...d.groups, [fresh]: { ...(d.groups[g] as GroupSettings) } }
      return normalizeGroups({ ...d, rows, groups })
    })

  const updateGroup = (n: number, patch: Partial<GroupSettings>) =>
    setDraft((d) => ({
      ...d,
      groups: { ...d.groups, [n]: { ...(d.groups[n] as GroupSettings), ...patch } },
    }))
  const ungroup = (n: number) =>
    setDraft((d) =>
      normalizeGroups({
        ...d,
        rows: d.rows.map((r) => (r.group === n ? { ...r, group: null } : r)),
      }),
    )
  const addExercise = (e: Exercise) =>
    setDraft((d) => ({ ...d, rows: sortBySection([...d.rows, newRow(e, addTo)]) }))

  // Warn before leaving with unsaved changes.
  const guard = useUnsavedChangesGuard(dirty, 'workout')
  // A safety copy of unsaved changes in this browser (closed tab, crash, refresh).
  const backup = useDraftBackup(`project180-draft-workout-${id ?? 'new'}`, draft, dirty, (d) =>
    setDraft(d),
  )

  const save = useMutation({
    mutationFn: (input: WorkoutInput) =>
      id
        ? api<{ workout: WorkoutDetail }>(`/workouts/${id}`, { method: 'PUT', body: input })
        : api<{ workout: WorkoutDetail }>('/workouts', { method: 'POST', body: input }),
  })
  const archive = useMutation({ mutationFn: () => api(`/workouts/${id}`, { method: 'DELETE' }) })
  const duplicate = useMutation({
    mutationFn: () =>
      api<{ workout: WorkoutDetail }>(`/workouts/${id}/duplicate`, { method: 'POST' }),
  })

  async function onSave() {
    if (!draft.name.trim()) return setError('Give the workout a name')
    setError(undefined)
    try {
      const input = toInput(draft)
      const { workout } = await save.mutateAsync(input)
      setSaved(JSON.stringify(input))
      setSavedDraft(draft)
      toast({ title: 'Changes saved', description: input.name })
      void queryClient.invalidateQueries({ queryKey: ['workouts'] })
      if (!id)
        await navigate({
          to: '/workouts/$workoutId',
          params: { workoutId: String(workout.id) },
          replace: true,
        })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the workout.')
    }
  }

  const estimate = estimateMinutes(draft.rows, draft.groups)
  const totalSets = draft.rows.reduce(
    (a, r) => a + ((r.group !== null ? draft.groups[r.group]?.rounds : r.targetSets) ?? 0),
    0,
  )

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center gap-3">
        <Link
          to={clientName ? '/users' : '/workouts'}
          className="grid size-11 place-items-center rounded-sm bg-surface-raised"
          aria-label={clientName ? 'Back to people' : 'Back to workouts'}
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <input
          aria-label="Workout name"
          value={draft.name}
          onChange={(e) => update({ name: e.target.value })}
          placeholder="Name this workout, e.g. Leg Day A"
          // biome-ignore lint/a11y/noAutofocus: a new workout starts by naming it
          autoFocus={!id}
          disabled={!canEdit}
          className="min-w-0 flex-1 bg-transparent font-display font-extrabold text-[30px] leading-[38px] tracking-tight outline-none placeholder:text-ink-muted/60"
        />
        <span aria-live="polite" className="font-semibold text-[13px] text-ink-muted">
          {dirty ? 'Unsaved changes' : null}
        </span>
        {id && canEdit && (
          <>
            <IconButton
              label="Make a private copy"
              icon={<Copy aria-hidden />}
              size="lg"
              onClick={async () => {
                const { workout } = await duplicate.mutateAsync()
                toast({ title: 'Copy made', description: workout.name })
                void queryClient.invalidateQueries({ queryKey: ['workouts'] })
                await navigate({
                  to: '/workouts/$workoutId',
                  params: { workoutId: String(workout.id) },
                })
              }}
            />
            <IconButton
              label="Archive: hides it from lists, history is kept"
              icon={<Archive aria-hidden />}
              size="lg"
              onClick={async () => {
                await archive.mutateAsync()
                guard.allowLeave()
                toast({
                  title: 'Archived',
                  description: `${draft.name} is hidden. Restore it from Archived.`,
                })
                void queryClient.invalidateQueries({ queryKey: ['workouts'] })
                await navigate({ to: '/workouts' })
              }}
            />
            <IconButton
              label="Delete for good"
              icon={<Trash2 aria-hidden />}
              size="lg"
              tone="danger"
              onClick={() => setDeleting(true)}
            />
          </>
        )}
        {canEdit && (
          <HistoryControls
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={undo}
            onRedo={redo}
            dirty={dirty}
            onDiscard={() => setDraft(savedDraft)}
            what="workout"
          />
        )}
        {canEdit && (
          <Button onClick={onSave} loading={save.isPending} disabled={!dirty && Boolean(id)}>
            {id ? 'Save' : 'Create workout'}
          </Button>
        )}
      </header>
      {clientName && (
        <p className="flex flex-wrap items-center gap-2 rounded-md bg-brand-soft px-4 py-3 font-semibold text-[14px] text-brand-text">
          <UserRound className="size-4 shrink-0" aria-hidden />
          {clientName}’s own version of this workout. Changes only affect {clientName.split(' ')[0]}
          .
        </p>
      )}
      {backup.banner}
      {error && (
        <p role="alert" className="-mt-3 font-semibold text-[14px] text-danger">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* A container: exercise rows lay out by the space they actually get, not the window. */}
        <section
          aria-label="Exercises in this workout"
          className="@container flex min-w-0 flex-col gap-3"
        >
          <div className="flex flex-wrap items-center gap-2 font-semibold text-[13px] text-ink-muted">
            <span className="tabular">
              {draft.rows.length} {draft.rows.length === 1 ? 'exercise' : 'exercises'}
            </span>
            ·
            <span className="tabular">
              {totalSets} {totalSets === 1 ? 'set' : 'sets'}
            </span>
            ·<span>about {estimate} min</span>
          </div>
          {draft.rows.length === 0 ? (
            <div className="grid place-items-center rounded-lg border-2 border-border border-dashed px-6 py-16 text-center">
              <p className="font-bold text-[17px]">Add your first exercise</p>
              <p className="mt-1 max-w-sm text-[15px] text-ink-muted">
                Pick from the list on the right. Each one lands here with 3 sets of 8–12 and 90
                seconds rest; adjust as you go.
              </p>
            </div>
          ) : (
            <Reorder.Group
              axis="y"
              values={draft.rows}
              onReorder={(rows) =>
                setDraft((d) => normalizeGroups({ ...d, rows: sortBySection(rows) }))
              }
              className="flex flex-col"
            >
              <AnimatePresence initial={false}>
                {draft.rows.map((row, index) => {
                  const prev = draft.rows[index - 1]
                  const next = draft.rows[index + 1]
                  const inGroup = row.group !== null
                  const first = inGroup && prev?.group !== row.group
                  const last = inGroup && next?.group !== row.group
                  return (
                    <ExerciseRow
                      key={row.key}
                      row={row}
                      index={index}
                      sectionStart={
                        prev?.section !== row.section &&
                        (draft.rows.some((r) => r.section !== 'main') || row.section !== 'main')
                      }
                      disabled={!canEdit}
                      group={
                        row.group !== null && draft.groups[row.group]
                          ? {
                              number: row.group,
                              letter: GROUP_LETTERS[row.group - 1] ?? String(row.group),
                              settings: draft.groups[row.group] as GroupSettings,
                              first,
                              last,
                              size: draft.rows.filter((r) => r.group === row.group).length,
                            }
                          : null
                      }
                      hasNext={next !== undefined && next.section === row.section}
                      linkedToNext={inGroup && next?.group === row.group}
                      onLinkNext={() => linkNext(index)}
                      onUnlinkNext={() => unlinkNext(index)}
                      onGroupChange={(patch) => row.group !== null && updateGroup(row.group, patch)}
                      onUngroup={() => row.group !== null && ungroup(row.group)}
                      onChange={(patch) => updateRow(row.key, patch)}
                      onRemove={() => removeRow(row.key)}
                    />
                  )
                })}
              </AnimatePresence>
            </Reorder.Group>
          )}

          <Card className="mt-3">
            <h2 className="mb-4 font-bold text-[17px]">Details</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Estimated time"
                hint={`Leave empty to use the estimate (${estimate} min)`}
              >
                {(fid) => (
                  <Input
                    id={fid}
                    inputMode="numeric"
                    placeholder={`${estimate}`}
                    value={draft.estimatedMinutes ?? ''}
                    disabled={!canEdit}
                    onChange={(e) => {
                      const n = Number.parseInt(e.target.value, 10)
                      update({ estimatedMinutes: Number.isNaN(n) ? null : n })
                    }}
                  />
                )}
              </Field>
              <div className="sm:col-span-2">
                <Field label="Description" hint="Optional: the goal or a warm-up reminder">
                  {(fid) => (
                    <Textarea
                      id={fid}
                      value={draft.description}
                      disabled={!canEdit}
                      onChange={(e) => update({ description: e.target.value })}
                    />
                  )}
                </Field>
              </div>
            </div>
          </Card>
        </section>

        {canEdit && <ExercisePicker onAdd={addExercise} addTo={addTo} onAddTo={setAddTo} />}
      </div>
      <DeleteForGood
        kind="workout"
        item={deleting && id ? { id, name: draft.name || 'this workout' } : null}
        onClose={() => setDeleting(false)}
        onDeleted={() => {
          guard.allowLeave()
          void navigate({ to: '/workouts' })
        }}
      />
      {guard.dialog}
    </div>
  )
}
