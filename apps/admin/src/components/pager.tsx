import { Button } from '@project180/ui'

/** The foot of a long list: which rows are showing, and Previous / Next. Nothing for one page. */
export function Pager({
  page,
  pageSize,
  total,
  noun,
  onPage,
}: {
  page: number
  pageSize: number
  total: number
  /** What the rows are, e.g. "recipes". */
  noun: string
  onPage: (page: number) => void
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (pages === 1) return null
  return (
    <nav
      aria-label={`Pages of ${noun}`}
      className="flex flex-col items-center gap-3 border-border border-t px-5 py-3 sm:flex-row sm:justify-between"
    >
      <p className="tabular font-semibold text-[13px] text-ink-muted">
        {(page - 1) * pageSize + 1}–{Math.min(total, page * pageSize)} of {total} {noun}
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          className="h-11 sm:h-9"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Previous
        </Button>
        <span className="tabular min-w-24 text-center font-bold text-[13px]">
          Page {page} of {pages}
        </span>
        <Button
          variant="secondary"
          size="sm"
          className="h-11 sm:h-9"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          Next
        </Button>
      </div>
    </nav>
  )
}
