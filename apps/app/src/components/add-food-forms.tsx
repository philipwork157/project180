import { gramsLabel, kcalLabel, type SavedMeal } from '@project180/shared'
import { Button, ConfirmDialog, Field, IconButton, Input, Spinner, Textarea } from '@project180/ui'
import { Bookmark, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { type FoodDraftItem, parseAmount, useDeleteSavedMeal } from '../lib/food'
import { AmountInput } from './food-form'

/** "Describe": what you ate in your own words, worked out into foods to check. */
export function DescribeForm({
  initial,
  error,
  onSubmit,
}: {
  initial: string
  error: string | null
  onSubmit: (text: string) => void
}) {
  const [text, setText] = useState(initial)
  const ready = text.trim().length >= 2
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) onSubmit(text.trim())
      }}
    >
      <Field label="What did you eat?" hint="Amounts help: “2 eggs”, “a cup”, “150 g”.">
        {(id) => (
          <Textarea
            id={id}
            rows={3}
            maxLength={500}
            autoFocus
            placeholder="2 scrambled eggs, a slice of toast with butter and a coffee with milk"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        )}
      </Field>
      {error && (
        <p
          role="alert"
          className="rounded-md bg-danger/10 p-3 font-semibold text-[14px] text-danger"
        >
          {error}
        </p>
      )}
      <Button
        type="submit"
        size="lg"
        block
        disabled={!ready}
        icon={<Sparkles className="size-5" aria-hidden />}
      >
        Work it out
      </Button>
      <p className="text-center text-[12px] text-ink-muted">Counts as one of today’s photos.</p>
    </form>
  )
}

/** Your saved meals: one tap logs the whole meal. */
export function SavedMealsList({
  meals,
  busyId,
  error,
  onPick,
}: {
  meals: SavedMeal[]
  busyId: number | null
  error: string | null
  onPick: (m: SavedMeal) => void
}) {
  const [deleting, setDeleting] = useState<SavedMeal | null>(null)
  const remove = useDeleteSavedMeal()
  return (
    <section className="flex flex-col gap-2">
      <h3 className="inline-flex items-center gap-2 font-extrabold text-[11px] text-ink-muted uppercase tracking-[0.08em]">
        <Bookmark className="size-3.5" aria-hidden />
        My meals
      </h3>
      <ul className="flex w-full flex-col">
        {meals.map((m) => (
          <li key={m.id} className="flex items-center gap-2 border-border border-b">
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => onPick(m)}
              className="group flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2.5 text-left transition active:scale-[0.99]"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-semibold text-[15px]">{m.name}</span>
                <span className="tabular truncate text-[13px] text-ink-muted">
                  {m.items.length} {m.items.length === 1 ? 'food' : 'foods'} · {kcalLabel(m.kcal)}{' '}
                  kcal · {gramsLabel(m.proteinG)} g protein
                </span>
              </span>
              <span
                aria-hidden
                className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-text transition group-hover:bg-brand group-hover:text-on-brand"
              >
                {busyId === m.id ? <Spinner /> : <Plus className="size-5" />}
              </span>
            </button>
            <IconButton
              label={`Delete ${m.name}`}
              icon={<Trash2 aria-hidden />}
              tone="danger"
              className="size-11"
              onClick={() => setDeleting(m)}
            />
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="font-semibold text-[14px] text-danger">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={deleting !== null}
        title={`Delete ${deleting?.name ?? 'this meal'}?`}
        confirmLabel="Delete"
        onConfirm={() => {
          if (deleting) remove.mutate(deleting.id)
          setDeleting(null)
        }}
        onClose={() => setDeleting(null)}
      >
        <p>It comes off My meals. Foods you already logged with it stay.</p>
      </ConfirmDialog>
    </section>
  )
}

/** Just a number of calories (and protein, if known): for when you don't know the details. */
export function QuickAdd({
  saving,
  error,
  onSubmit,
}: {
  saving: boolean
  error: string | null
  onSubmit: (food: FoodDraftItem) => void
}) {
  const [kcal, setKcal] = useState('')
  const [protein, setProtein] = useState('')
  const [name, setName] = useState('')
  const [clientUuid] = useState(() => crypto.randomUUID())
  const k = parseAmount(kcal)
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (k === null || k <= 0) return
        onSubmit({
          clientUuid,
          name: name.trim() || 'Quick add',
          grams: null,
          kcal: k,
          proteinG: parseAmount(protein) ?? 0,
          carbsG: null,
          fatG: null,
        })
      }}
    >
      <p className="text-[14px] text-ink-muted">
        Don’t know the details? Add the calories and move on.
      </p>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Calories (kcal)">
          {(id) => <AmountInput id={id} value={kcal} onChange={setKcal} />}
        </Field>
        <Field label="Protein (g)" hint="Optional">
          {(id) => <AmountInput id={id} value={protein} onChange={setProtein} />}
        </Field>
      </div>
      <Field label="What was it?" hint="Optional">
        {(id) => (
          <Input
            id={id}
            maxLength={120}
            placeholder="Quick add"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
      </Field>
      {error && (
        <p
          role="alert"
          className="rounded-md bg-danger/10 p-3 font-semibold text-[14px] text-danger"
        >
          {error}
        </p>
      )}
      <Button type="submit" size="lg" block loading={saving} disabled={k === null || k <= 0}>
        Add {k ? `${kcalLabel(k)} kcal` : 'calories'}
      </Button>
    </form>
  )
}
