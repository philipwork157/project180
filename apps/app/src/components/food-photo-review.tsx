import { ApiError } from '@project180/client'
import {
  type BarcodeProduct,
  type FoodPhotoDraft,
  gramsLabel,
  kcalLabel,
  kjLabel,
  type NutrientKey,
  type Nutrients,
  perGram,
  scaleExtras,
  scaleLabel,
  sumMacros,
} from '@project180/shared'
import { Button, Chip, Field, IconButton, Input } from '@project180/ui'
import { Camera, Plus, Search, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'
import {
  amountText,
  type FoodDraftItem,
  followGrams,
  lookUpFood,
  type NutrientText,
  nutrientText,
  parseAmount,
  parseNutrients,
} from '../lib/food'
import { AmountInput } from './food-form'

/** A draft to check: from a photo, or from a barcode (which has no photo count). */
export type ReviewDraft = Omit<FoodPhotoDraft, 'photosLeft'> & { photosLeft?: number }

interface ReviewRow {
  clientUuid: string
  name: string
  grams: string
  numbers: NutrientText
  /** Per-gram values: change the grams and every number follows (null without a weight). */
  basis: Nutrients | null
  low: boolean
  /** Fibre, sugar and sodium shown. */
  more: boolean
  /** The name it came with: renaming it offers "Look it up". */
  original: string
  /** Where "Look it up" found the numbers. */
  found?: string
}

const rowOf = (i: FoodPhotoDraft['items'][number]): ReviewRow => ({
  clientUuid: crypto.randomUUID(),
  name: i.name,
  grams: amountText(i.grams),
  numbers: nutrientText(i),
  basis: perGram(i, i.grams),
  low: i.confidence === 'low',
  more: false,
  original: i.name,
})

const itemOf = (r: ReviewRow): FoodDraftItem => {
  const n = parseNutrients(r.numbers)
  return {
    clientUuid: r.clientUuid,
    name: r.name.trim(),
    grams: parseAmount(r.grams),
    kcal: n.kcal ?? 0,
    proteinG: n.proteinG ?? 0,
    carbsG: n.carbsG,
    fatG: n.fatG,
    fibreG: n.fibreG,
    sugarG: n.sugarG,
    sodiumMg: n.sodiumMg,
  }
}

/** The editable draft from a photo. A nutrition label gets one "how much did you eat" box. */
export function PhotoReview({
  draft,
  credit,
  retakeLabel,
  saving,
  error,
  onRetake,
  onSave,
}: {
  draft: ReviewDraft
  /** Where a barcode product's data came from (some licences require the credit). */
  credit?: BarcodeProduct['source']
  retakeLabel: string
  saving: boolean
  error: string | null
  onRetake: () => void
  onSave: (entries: FoodDraftItem[]) => void
}) {
  const [rows, setRows] = useState<ReviewRow[]>(() => draft.items.map(rowOf))
  const label = draft.kind === 'label' ? draft.label : null
  const [eaten, setEaten] = useState(() => amountText(label?.servingG ?? (label ? 100 : null)))
  const [looking, setLooking] = useState<string | null>(null)
  const [lookError, setLookError] = useState<string | null>(null)

  if (draft.kind === 'not_food' || rows.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <p className="rounded-md bg-surface-raised p-4 text-[15px]">
          {draft.kind === 'not_food'
            ? 'That doesn’t look like food. Try another photo.'
            : 'Nothing left to save. Take another photo or type it in.'}
        </p>
        <Button size="lg" block icon={<Camera className="size-5" aria-hidden />} onClick={onRetake}>
          {retakeLabel}
        </Button>
      </div>
    )
  }

  // "Look it up": real numbers for the (renamed) food at its amount: the food database first,
  // Claude only when the database knows nothing.
  const lookUp = async (i: number) => {
    const r = rows[i]
    if (!r?.name.trim()) return
    setLooking(r.clientUuid)
    setLookError(null)
    try {
      const res = await lookUpFood(r.name, parseAmount(r.grams))
      setRow(i, (row) => ({
        ...row,
        grams: amountText(res.grams),
        numbers: nutrientText(res.numbers),
        basis: perGram(res.numbers, res.grams) ?? row.basis,
        low: false,
        original: row.name,
        found: res.from,
      }))
    } catch (err) {
      setLookError(
        err instanceof ApiError ? err.message : `Couldn’t find “${r.name}”. Check the numbers.`,
      )
    } finally {
      setLooking(null)
    }
  }
  const setRow = (i: number, change: (r: ReviewRow) => ReviewRow) =>
    setRows((list) => list.map((r, n) => (n === i ? change(r) : r)))
  const rename = (i: number) => (name: string) => setRow(i, (r) => ({ ...r, name }))
  // Change the grams and every number follows; change a number and it's kept as typed.
  const onGrams = (i: number) => (grams: string) =>
    setRow(i, (r) => ({ ...r, ...followGrams(r, { grams }) }))
  const onNumber = (i: number, key: NutrientKey) => (value: string) =>
    setRow(i, (r) => ({ ...r, ...followGrams(r, { key, value }) }))
  // A label: the one food follows the amount eaten, from the label's own values per 100 g.
  const onEaten = (value: string) => {
    setEaten(value)
    const grams = parseAmount(value)
    if (!label || grams === null) return
    const numbers = { ...scaleLabel(label.per100g, grams), ...scaleExtras(label.per100g, grams) }
    setRows((list) =>
      list.map((r, n) =>
        n === 0
          ? {
              ...r,
              grams: amountText(grams),
              numbers: nutrientText(numbers),
              basis: perGram(numbers, grams) ?? r.basis,
            }
          : r,
      ),
    )
  }
  const items = rows.map(itemOf)
  const totals = sumMacros(items)
  const named = items.every((i) => i.name)

  return (
    <div className="flex flex-col gap-5">
      {draft.note && (
        <p className="rounded-md bg-sand/20 p-3 text-[14px] text-sand-text">{draft.note}</p>
      )}
      {label && (
        <div className="flex flex-col gap-4 rounded-md bg-surface-raised p-4">
          <p className="text-[14px] text-ink-muted">
            Label per 100 g:{' '}
            <span className="tabular text-ink">
              {kcalLabel(label.per100g.kcal)} kcal ({kjLabel(label.per100g.kcal)} kJ) ·{' '}
              {gramsLabel(label.per100g.proteinG)} g protein · {gramsLabel(label.per100g.carbsG)} g
              carbs · {gramsLabel(label.per100g.fatG)} g fat
            </span>
          </p>
          <Field label="How much did you eat? (g)">
            {(id) => <AmountInput id={id} value={eaten} onChange={onEaten} />}
          </Field>
        </div>
      )}
      <ul className="flex w-full flex-col gap-3">
        {rows.map((r, i) => (
          <li key={r.clientUuid} className="flex flex-col gap-3 rounded-lg bg-surface-raised p-4">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  aria-label="Food"
                  value={r.name}
                  maxLength={120}
                  onChange={(e) => rename(i)(e.target.value)}
                  className="bg-surface font-semibold"
                />
              </div>
              <IconButton
                label={`Remove ${r.name || 'food'}`}
                icon={<Trash2 aria-hidden />}
                tone="danger"
                className="size-11"
                onClick={() => setRows((list) => list.filter((_, n) => n !== i))}
              />
            </div>
            {r.low && (
              <Chip tone="sand" className="self-start">
                Not sure about this one: check it
              </Chip>
            )}
            {(r.name.trim() !== r.original || r.low) && r.name.trim() && (
              <Button
                variant="secondary"
                size="sm"
                className="h-11 self-start"
                loading={looking === r.clientUuid}
                icon={<Search className="size-4" aria-hidden />}
                onClick={() => void lookUp(i)}
              >
                Look up “{r.name.trim().slice(0, 30)}”
              </Button>
            )}
            {r.found && <p className="text-[12px] text-ink-muted">Numbers from {r.found}.</p>}
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              <SmallAmount
                label="Grams"
                value={r.grams}
                onChange={onGrams(i)}
                onBlur={() =>
                  setRow(i, (row) => ({ ...row, ...followGrams(row, { settle: true }) }))
                }
              />
              <SmallAmount label="kcal" value={r.numbers.kcal} onChange={onNumber(i, 'kcal')} />
              <SmallAmount
                label="Protein g"
                value={r.numbers.proteinG}
                onChange={onNumber(i, 'proteinG')}
              />
              <SmallAmount
                label="Carbs g"
                value={r.numbers.carbsG}
                onChange={onNumber(i, 'carbsG')}
              />
              <SmallAmount label="Fat g" value={r.numbers.fatG} onChange={onNumber(i, 'fatG')} />
            </div>
            {r.more ? (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                <SmallAmount
                  label="Fibre g"
                  value={r.numbers.fibreG}
                  onChange={onNumber(i, 'fibreG')}
                />
                <SmallAmount
                  label="Sugar g"
                  value={r.numbers.sugarG}
                  onChange={onNumber(i, 'sugarG')}
                />
                <SmallAmount
                  label="Sodium mg"
                  value={r.numbers.sodiumMg}
                  onChange={onNumber(i, 'sodiumMg')}
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setRow(i, (row) => ({ ...row, more: true }))}
                className="-my-1 flex min-h-11 items-center gap-1 self-start font-semibold text-[13px] text-brand-text"
              >
                <Plus className="size-4" aria-hidden />
                Fibre, sugar and sodium
              </button>
            )}
            <p className="text-[12px] text-ink-muted">
              <span className="tabular font-semibold text-ink">
                {kjLabel(items[i]?.kcal ?? 0)} kJ
              </span>{' '}
              ·{' '}
              {r.basis
                ? 'Change the grams and the numbers follow.'
                : 'Add the grams to scale the numbers.'}
            </p>
          </li>
        ))}
      </ul>
      {lookError && (
        <p role="alert" className="font-semibold text-[13px] text-danger">
          {lookError}
        </p>
      )}
      <p className="tabular text-center font-semibold text-[14px] text-ink-muted">
        Adds {kcalLabel(totals.kcal)} kcal ({kjLabel(totals.kcal)} kJ) ·{' '}
        {gramsLabel(totals.proteinG)} g protein
      </p>
      {error && (
        <p
          role="alert"
          className="rounded-md bg-danger/10 p-3 font-semibold text-[14px] text-danger"
        >
          {error}
        </p>
      )}
      <Button size="lg" block loading={saving} disabled={!named} onClick={() => onSave(items)}>
        Save {items.length === 1 ? 'food' : `${items.length} foods`}
      </Button>
      {credit && (
        <p className="text-center text-[13px] text-ink-muted">
          Product data from{' '}
          {credit.url ? (
            <a
              href={credit.url}
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-brand-text underline underline-offset-2"
            >
              {credit.label}
            </a>
          ) : (
            credit.label
          )}
        </p>
      )}
      {draft.photosLeft !== undefined && draft.photosLeft <= 3 && (
        <p className="text-center text-[13px] text-ink-muted">
          {draft.photosLeft === 0
            ? 'That was your last photo for today.'
            : `${draft.photosLeft} photo${draft.photosLeft === 1 ? '' : 's'} left today.`}
        </p>
      )}
    </div>
  )
}

function SmallAmount({
  label,
  value,
  onChange,
  onBlur,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
}) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label
        htmlFor={id}
        className="font-extrabold text-[11px] text-ink-muted uppercase tracking-[0.08em]"
      >
        {label}
      </label>
      <AmountInput id={id} value={value} onChange={onChange} onBlur={onBlur} />
    </div>
  )
}
