import { ApiError } from '@project180/client'
import {
  type FoodSearchResult,
  gramsLabel,
  kcalLabel,
  normalizeFoodQuery,
  type RecentFood,
} from '@project180/shared'
import { Button, cn, IconButton, Input, Spinner } from '@project180/ui'
import {
  Camera,
  History,
  MessageSquareText,
  PenLine,
  Plus,
  ScanBarcode,
  Search,
  Star,
  X,
} from 'lucide-react'
import { useFoodSearch } from '../lib/food'

/** The search box at the top of Add food: the food database, and foods eaten lately. */
export function SearchBox({
  value,
  onChange,
  canSearch,
}: {
  value: string
  onChange: (value: string) => void
  canSearch: boolean
}) {
  return (
    <div className="relative">
      <Search
        className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-ink-muted"
        aria-hidden
      />
      <Input
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={60}
        aria-label={canSearch ? 'Search foods' : 'Search foods you’ve had'}
        placeholder={canSearch ? 'Search foods, e.g. eggs' : 'Search foods you’ve had'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // Enter just closes the phone's keyboard; the search runs as you type.
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        className="pr-12 pl-11 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <IconButton
          label="Clear search"
          icon={<X aria-hidden />}
          className="absolute top-0 right-0 size-11"
          onClick={() => onChange('')}
        />
      )}
    </div>
  )
}

/** Matches for what's typed: foods eaten lately first, then the food database. */
export function SearchResults({
  query,
  canSearch,
  recent,
  onPickRecent,
  onPick,
  onTypeIn,
}: {
  query: string
  canSearch: boolean
  recent: RecentFood[]
  onPickRecent: (f: RecentFood) => void
  onPick: (f: FoodSearchResult) => void
  onTypeIn: () => void
}) {
  const search = useFoodSearch(query, canSearch)
  const typed = normalizeFoodQuery(query)
  const mine = recent.filter((f) => normalizeFoodQuery(f.name).includes(typed)).slice(0, 3)
  const results = search.data ?? []
  // Only "nothing found" once the answer is for what's in the box now.
  const answered = !search.searching && !search.isPlaceholderData && search.isSuccess
  const credits = [...new Set(results.map((r) => r.source.label))]

  return (
    <div className="flex flex-col gap-5">
      {mine.length > 0 && <RecentList title="You’ve had" foods={mine} onPick={onPickRecent} />}
      {canSearch && (
        <section className="flex flex-col gap-2" aria-busy={search.searching}>
          <h3 className="inline-flex min-h-5 items-center gap-2 font-extrabold text-[11px] text-ink-muted uppercase tracking-[0.08em]">
            <Search className="size-3.5" aria-hidden />
            Food database
            {search.searching && <Spinner className="size-3.5" />}
          </h3>
          {search.isError && !search.searching ? (
            <p
              role="alert"
              className="rounded-md bg-danger/10 p-3 font-semibold text-[14px] text-danger"
            >
              {search.error instanceof ApiError
                ? search.error.message
                : 'Couldn’t search. Check your signal and try again.'}
            </p>
          ) : answered && results.length === 0 ? (
            <p className="rounded-md bg-surface-raised p-4 text-[15px]">
              Nothing found for “{query.trim()}”. Try another word, or type it in.
            </p>
          ) : (
            <ul
              className={cn(
                'flex w-full flex-col transition-opacity',
                search.isPlaceholderData && 'opacity-60',
              )}
            >
              {results.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() => onPick(f)}
                    className="flex min-h-14 w-full items-center gap-3 border-border border-b py-2.5 text-left transition active:scale-[0.99]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 font-semibold text-[15px]">{f.name}</span>
                      <span className="tabular mt-0.5 block truncate text-[13px] text-ink-muted">
                        {f.brand ? `${f.brand} · ` : ''}
                        {kcalLabel(f.per100g.kcal)} kcal · {gramsLabel(f.per100g.proteinG)} g
                        protein per 100 g
                      </span>
                    </span>
                    <span
                      aria-hidden
                      className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-text"
                    >
                      <Plus className="size-5" />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {credits.length > 0 && (
            <p className="text-[12px] text-ink-muted">Food data from {credits.join(' and ')}</p>
          )}
        </section>
      )}
      <Button
        variant="secondary"
        size="lg"
        block
        icon={<PenLine className="size-5" aria-hidden />}
        onClick={onTypeIn}
      >
        Type in “{query.trim()}”
      </Button>
    </div>
  )
}

const WAY_COLUMNS = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-2 md:grid-cols-4',
} as const

/**
 * The ways to add food, side by side as equal tiles so the choice reads at a glance.
 * The photo is the quickest, so it carries the brand fill; the others are quiet.
 */
export function AddWays({
  photos,
  barcode,
  onPhoto,
  onScan,
  onType,
  onDescribe,
}: {
  photos: boolean
  barcode: boolean
  onPhoto: () => void
  onScan: () => void
  onType: () => void
  onDescribe: () => void
}) {
  const ways = [
    photos && {
      key: 'photo',
      icon: Camera,
      label: 'Photo',
      hint: 'Meal or label',
      onClick: onPhoto,
      primary: true,
    },
    barcode && {
      key: 'barcode',
      icon: ScanBarcode,
      label: 'Barcode',
      hint: 'Packaged food',
      onClick: onScan,
      primary: false,
    },
    // Same Claude as photos (and the same daily limit): only where photos work.
    photos && {
      key: 'describe',
      icon: MessageSquareText,
      label: 'Describe',
      hint: 'Say what you ate',
      onClick: onDescribe,
      primary: false,
    },
    {
      key: 'type',
      icon: PenLine,
      label: 'Type it in',
      hint: 'Enter by hand',
      onClick: onType,
      primary: false,
    },
  ].filter((w) => !!w)

  return (
    <div className="flex flex-col gap-2">
      <div
        className={cn('grid gap-2 md:gap-3', WAY_COLUMNS[ways.length as keyof typeof WAY_COLUMNS])}
      >
        {ways.map(({ key, icon: Icon, label, hint, onClick, primary }) => (
          <button
            key={key}
            type="button"
            onClick={onClick}
            className={cn(
              'group flex min-h-[104px] min-w-0 flex-col items-center justify-center gap-2 rounded-lg px-2 py-4 text-center transition duration-150 active:scale-[0.97] md:min-h-0 md:flex-row md:justify-start md:gap-4 md:px-5 md:py-5 md:text-left',
              primary
                ? 'bg-brand text-on-brand shadow-brand hover:bg-brand-pressed'
                : 'bg-surface-raised text-ink ring-[1.5px] ring-transparent ring-inset hover:ring-border-strong',
            )}
          >
            <span
              className={cn(
                'grid size-11 shrink-0 place-items-center rounded-full md:size-12',
                primary ? 'bg-on-brand/12' : 'bg-surface',
              )}
            >
              <Icon className="size-[22px]" aria-hidden />
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-bold text-[15px] leading-tight md:text-[16px]">{label}</span>
              <span
                className={cn(
                  'text-[12px] leading-tight md:text-[13px]',
                  primary ? 'text-on-brand/75' : 'text-ink-muted',
                )}
              >
                {hint}
              </span>
            </span>
          </button>
        ))}
      </div>
      {photos && (
        <p className="text-[12px] text-ink-muted">
          Photos are read for the numbers, then thrown away.
        </p>
      )}
    </div>
  )
}

export function RecentList({
  foods,
  onPick,
  title = 'Recent',
  icon = <History className="size-3.5" aria-hidden />,
  starred,
  onStar,
}: {
  foods: RecentFood[]
  onPick: (f: RecentFood) => void
  title?: string
  icon?: React.ReactNode
  /** Favourites: whether a food is starred, and starring or unstarring it. */
  starred?: (f: RecentFood) => boolean
  onStar?: (f: RecentFood) => void
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="inline-flex items-center gap-2 font-extrabold text-[11px] text-ink-muted uppercase tracking-[0.08em]">
        {icon}
        {title}
      </h3>
      <ul className="flex w-full flex-col">
        {foods.slice(0, 8).map((f) => (
          <li key={f.name} className="flex items-center gap-1 border-border border-b">
            <button
              type="button"
              onClick={() => onPick(f)}
              className="group flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2.5 text-left transition active:scale-[0.99]"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-4">
                <span className="min-w-0 truncate font-semibold text-[15px] sm:flex-1">
                  {f.name}
                </span>
                <span className="tabular shrink-0 text-[13px] text-ink-muted">
                  {kcalLabel(f.kcal)} kcal · {gramsLabel(f.proteinG)} g protein
                </span>
              </span>
              <span
                aria-hidden
                className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-text transition group-hover:bg-brand group-hover:text-on-brand"
              >
                <Plus className="size-5" />
              </span>
            </button>
            {onStar && (
              <IconButton
                label={starred?.(f) ? `Unstar ${f.name}` : `Star ${f.name}`}
                icon={
                  <Star aria-hidden className={cn(starred?.(f) && 'fill-current text-lime-text')} />
                }
                className="size-11 shrink-0"
                onClick={() => onStar(f)}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
