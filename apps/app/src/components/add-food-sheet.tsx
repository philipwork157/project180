import {
  ApiError,
  foodFavouritesQuery,
  foodRecentQuery,
  foodSetupQuery,
  savedMealsQuery,
} from '@project180/client'
import {
  type BarcodeProduct,
  type FoodSearchResult,
  MEAL_LABELS,
  type Meal,
  scaleExtras,
  scaleLabel,
} from '@project180/shared'
import { Button, Spinner } from '@project180/ui'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Camera, PenLine, ScanBarcode, Star, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  type FoodDraftItem,
  SEARCH_MIN_CHARS,
  useAddFood,
  useBarcodeLookup,
  useDescribeFood,
  useFavourite,
  useLogSavedMeal,
  usePhotoEstimate,
} from '../lib/food'
import { DescribeForm, QuickAdd, SavedMealsList } from './add-food-forms'
import { AddWays, RecentList, SearchBox, SearchResults } from './add-food-search'
import { BarcodeScanner } from './barcode-scanner'
import { FoodForm, MealPicker } from './food-form'
import { PhotoReview, type ReviewDraft } from './food-photo-review'
import { Sheet } from './sheet'

type Step =
  | { kind: 'menu' }
  | { kind: 'form'; initial?: Partial<FoodDraftItem> }
  | { kind: 'quick' }
  | { kind: 'reading' }
  | { kind: 'describe'; text: string }
  | { kind: 'thinking'; text: string }
  | { kind: 'scan'; error?: string }
  | { kind: 'looking'; code: string }
  | { kind: 'missing'; code: string; message: string }
  | {
      kind: 'review'
      draft: ReviewDraft
      source: 'photo' | 'barcode' | 'search' | 'describe'
      credit?: BarcodeProduct['source']
    }

/** A product's label values as a draft: one food, the printed serving (or 100 g) to start. */
function productDraft(
  product: Pick<BarcodeProduct, 'name' | 'brand' | 'per100g' | 'servingG'>,
): ReviewDraft {
  const grams = product.servingG ?? 100
  const amount = scaleLabel(product.per100g, grams)
  return {
    kind: 'label',
    items: [
      {
        name: product.brand ? `${product.name} (${product.brand})` : product.name,
        grams,
        ...amount,
        ...scaleExtras(product.per100g, grams),
        confidence: 'high',
      },
    ],
    label: { per100g: product.per100g, servingG: product.servingG },
    note: null,
  }
}

/** Add food to a day: take a photo, type it in, or pick something eaten lately. */
export function AddFoodSheet({
  open,
  date,
  meal,
  onClose,
}: {
  open: boolean
  date: string
  /** The meal it opens on (the person can change it). */
  meal: Meal
  onClose: () => void
}) {
  return (
    <Sheet open={open} onClose={onClose} label="Add food">
      {open && <AddFood date={date} initialMeal={meal} onDone={onClose} />}
    </Sheet>
  )
}

function AddFood({
  date,
  initialMeal,
  onDone,
}: {
  date: string
  initialMeal: Meal
  onDone: () => void
}) {
  const [meal, setMeal] = useState(initialMeal)
  const [step, setStep] = useState<Step>({ kind: 'menu' })
  // Kept while looking at a result, so Back shows the same list.
  const [query, setQuery] = useState('')
  const [preview, setPreview] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const setup = useQuery(foodSetupQuery).data
  const recent = useQuery(foodRecentQuery).data ?? []
  const estimate = usePhotoEstimate()
  const describe = useDescribeFood()
  const favourites = useQuery(foodFavouritesQuery).data ?? []
  const { star, unstar } = useFavourite()
  const lookup = useBarcodeLookup()
  const add = useAddFood(onDone)
  const meals = useQuery(savedMealsQuery).data ?? []
  const logMeal = useLogSavedMeal(onDone)

  // Frees the preview photo's memory when it changes or the sheet closes.
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview)
    },
    [preview],
  )

  const onPhoto = (file: File | undefined) => {
    if (!file) return
    setPreview(URL.createObjectURL(file))
    setStep({ kind: 'reading' })
    estimate.mutate(
      // No note: the review step is where a wrong guess gets fixed.
      { file, hint: '' },
      {
        onSuccess: (draft) => setStep({ kind: 'review', draft, source: 'photo' }),
        onError: () => setStep({ kind: 'menu' }),
      },
    )
  }

  const onDescribe = (text: string) => {
    setStep({ kind: 'thinking', text })
    describe.mutate(text, {
      onSuccess: (draft) => setStep({ kind: 'review', draft, source: 'describe' }),
      onError: () => setStep({ kind: 'describe', text }),
    })
  }

  const onPickResult = (food: FoodSearchResult) =>
    setStep({ kind: 'review', draft: productDraft(food), source: 'search', credit: food.source })

  const onCode = (code: string) => {
    setStep({ kind: 'looking', code })
    lookup.mutate(code, {
      onSuccess: (product) =>
        setStep({
          kind: 'review',
          draft: productDraft(product),
          source: 'barcode',
          credit: product.source,
        }),
      onError: (err) =>
        err instanceof ApiError && err.status === 404
          ? setStep({ kind: 'missing', code, message: err.message })
          : setStep({
              kind: 'scan',
              error:
                err instanceof ApiError
                  ? err.message
                  : 'Couldn’t look that up. Check your signal and try again.',
            }),
    })
  }

  const back =
    step.kind === 'form' ||
    step.kind === 'describe' ||
    step.kind === 'review' ||
    step.kind === 'scan' ||
    step.kind === 'missing' ? (
      <button
        type="button"
        onClick={() => {
          add.reset()
          setStep({ kind: 'menu' })
        }}
        className="-ml-2 inline-flex h-11 items-center gap-2 self-start rounded-sm px-2 font-bold text-[14px] text-ink-muted"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Back
      </button>
    ) : null

  return (
    <div className="flex flex-col gap-5 pb-6">
      {/* The phone's own camera (or photo library). Always here, so "Take another photo" works. */}
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          onPhoto(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {back}
      <div>
        <h2 className="font-display font-extrabold text-[24px] leading-7">
          {step.kind === 'review'
            ? step.source === 'photo' || step.source === 'describe'
              ? 'Check the estimate'
              : 'Check the amount'
            : step.kind === 'describe' || step.kind === 'thinking'
              ? 'Describe what you ate'
              : step.kind === 'scan' || step.kind === 'looking'
                ? 'Scan a barcode'
                : `Add to ${MEAL_LABELS[meal]}`}
        </h2>
        {step.kind === 'review' && (
          <p className="mt-1 text-[14px] text-ink-muted">
            {step.source === 'search'
              ? 'From the food database. Set how much you ate, then save.'
              : step.source === 'barcode'
                ? 'From the product’s label. Set how much you ate, then save.'
                : step.source === 'describe'
                  ? 'Estimated from what you wrote. Fix anything that looks off, then save.'
                  : 'These are estimates from your photo. Fix anything that looks off, then save.'}
          </p>
        )}
      </div>
      {step.kind !== 'reading' &&
        step.kind !== 'thinking' &&
        step.kind !== 'scan' &&
        step.kind !== 'looking' && <MealPicker value={meal} onChange={setMeal} />}

      {step.kind === 'menu' && (setup?.search || recent.length > 0) && (
        <SearchBox value={query} onChange={setQuery} canSearch={!!setup?.search} />
      )}

      {step.kind === 'menu' && query.trim().length >= SEARCH_MIN_CHARS && (
        <SearchResults
          query={query}
          canSearch={!!setup?.search}
          recent={recent}
          onPickRecent={(f) => setStep({ kind: 'form', initial: f })}
          onPick={onPickResult}
          onTypeIn={() => setStep({ kind: 'form', initial: { name: query.trim() } })}
        />
      )}

      {step.kind === 'menu' && query.trim().length < SEARCH_MIN_CHARS && (
        <>
          <AddWays
            photos={!!setup?.photos}
            barcode={!!setup?.barcode}
            onPhoto={() => fileInput.current?.click()}
            onScan={() => setStep({ kind: 'scan' })}
            onType={() => setStep({ kind: 'form' })}
            onDescribe={() => setStep({ kind: 'describe', text: '' })}
          />
          {estimate.isError && (
            <p
              role="alert"
              className="rounded-md bg-danger/10 p-3 font-semibold text-[14px] text-danger"
            >
              {estimate.error instanceof ApiError
                ? estimate.error.message
                : 'Couldn’t send the photo. Check your signal and try again.'}
            </p>
          )}
          <Button
            variant="ghost"
            className="self-start"
            icon={<Zap className="size-4" aria-hidden />}
            onClick={() => setStep({ kind: 'quick' })}
          >
            Quick add calories
          </Button>
          {meals.length > 0 && (
            <SavedMealsList
              meals={meals}
              busyId={logMeal.isPending ? (logMeal.variables?.id ?? null) : null}
              error={logMeal.isError ? 'Couldn’t add it. Check your signal and try again.' : null}
              onPick={(m) => logMeal.mutate({ id: m.id, date, meal })}
            />
          )}
          {favourites.length > 0 && (
            <RecentList
              title="Favourites"
              icon={<Star className="size-3.5" aria-hidden />}
              foods={favourites}
              starred={() => true}
              onStar={(f) => {
                const fav = favourites.find((x) => x.name === f.name)
                if (fav) unstar.mutate(fav.id)
              }}
              onPick={(f) => setStep({ kind: 'form', initial: f })}
            />
          )}
          {recent.length > 0 && (
            <RecentList
              foods={recent}
              starred={(f) => favourites.some((x) => x.name === f.name)}
              onStar={(f) => {
                const fav = favourites.find((x) => x.name === f.name)
                if (fav) unstar.mutate(fav.id)
                else star.mutate(f)
              }}
              onPick={(f) => setStep({ kind: 'form', initial: f })}
            />
          )}
          {(star.isError || unstar.isError) && (
            <p role="alert" className="font-semibold text-[13px] text-danger">
              {star.error instanceof ApiError
                ? star.error.message
                : 'Couldn’t change your favourites. Try again.'}
            </p>
          )}
        </>
      )}

      {step.kind === 'quick' && (
        <QuickAdd
          saving={add.isPending}
          error={add.isError ? 'Couldn’t save. Check your signal and try again.' : null}
          onSubmit={(food) => add.mutate({ date, meal, source: 'manual', entries: [food] })}
        />
      )}

      {step.kind === 'form' && (
        <FoodForm
          initial={step.initial}
          submitLabel="Save food"
          saving={add.isPending}
          error={add.isError ? 'Couldn’t save. Check your signal and try again.' : null}
          onSubmit={(food) => add.mutate({ date, meal, source: 'manual', entries: [food] })}
        />
      )}

      {step.kind === 'describe' && (
        <DescribeForm
          initial={step.text}
          error={
            describe.isError
              ? describe.error instanceof ApiError
                ? describe.error.message
                : 'Couldn’t work it out. Check your signal and try again.'
              : null
          }
          onSubmit={onDescribe}
        />
      )}

      {step.kind === 'thinking' && (
        <div className="flex flex-col items-center gap-3 py-10" aria-live="polite">
          <p className="inline-flex items-center gap-3 font-bold text-[15px]">
            <Spinner />
            Working it out…
          </p>
          <p className="max-w-sm text-center text-[13px] text-ink-muted">“{step.text}”</p>
        </div>
      )}

      {step.kind === 'reading' && (
        <div className="flex flex-col items-center gap-4 py-6" aria-live="polite">
          {preview && (
            <img
              src={preview}
              alt=""
              className="aspect-square w-40 rounded-lg object-cover shadow-card"
            />
          )}
          <p className="inline-flex items-center gap-3 font-bold text-[15px]">
            <Spinner />
            Reading your photo…
          </p>
          <p className="text-center text-[13px] text-ink-muted">This takes a few seconds.</p>
        </div>
      )}

      {step.kind === 'scan' && (
        <>
          {step.error && (
            <p
              role="alert"
              className="rounded-md bg-danger/10 p-3 font-semibold text-[14px] text-danger"
            >
              {step.error}
            </p>
          )}
          <BarcodeScanner onCode={onCode} />
        </>
      )}

      {step.kind === 'looking' && (
        <div className="flex flex-col items-center gap-3 py-10" aria-live="polite">
          <p className="inline-flex items-center gap-3 font-bold text-[15px]">
            <Spinner />
            Looking up {step.code}…
          </p>
        </div>
      )}

      {step.kind === 'missing' && (
        <div className="flex flex-col gap-4">
          <p className="rounded-md bg-surface-raised p-4 text-[15px]">
            {step.message}
            <span className="tabular mt-1 block text-[13px] text-ink-muted">
              Barcode {step.code}
            </span>
          </p>
          {setup?.photos && (
            <Button
              size="lg"
              block
              icon={<Camera className="size-5" aria-hidden />}
              onClick={() => fileInput.current?.click()}
            >
              Photograph the label
            </Button>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Button
              variant="secondary"
              size="lg"
              block
              icon={<ScanBarcode className="size-5" aria-hidden />}
              onClick={() => setStep({ kind: 'scan' })}
            >
              Scan another
            </Button>
            <Button
              variant="secondary"
              size="lg"
              block
              icon={<PenLine className="size-5" aria-hidden />}
              onClick={() => setStep({ kind: 'form' })}
            >
              Type it in
            </Button>
          </div>
        </div>
      )}

      {step.kind === 'review' && (
        <PhotoReview
          // A new draft (another photo or barcode) starts a fresh review.
          key={step.credit ? `${step.credit.provider}-${step.draft.items[0]?.name}` : 'photo'}
          draft={step.draft}
          credit={step.credit}
          retakeLabel={
            step.source === 'barcode'
              ? 'Scan another'
              : step.source === 'search'
                ? 'Search again'
                : step.source === 'describe'
                  ? 'Describe it again'
                  : 'Take another photo'
          }
          saving={add.isPending}
          error={add.isError ? 'Couldn’t save. Check your signal and try again.' : null}
          onRetake={() => {
            if (step.source === 'barcode') return setStep({ kind: 'scan' })
            if (step.source === 'search') return setStep({ kind: 'menu' })
            if (step.source === 'describe') return setStep({ kind: 'describe', text: '' })
            setStep({ kind: 'menu' })
            fileInput.current?.click()
          }}
          onSave={(entries) => add.mutate({ date, meal, source: step.source, entries })}
        />
      )}
    </div>
  )
}
