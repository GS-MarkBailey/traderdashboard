import { TABLE_HEAD_CELL_CLASS } from '../lib/tableTypography'
import type { SortDirection } from '../lib/tableSort'
import { TruncatedText } from './TruncatedText'

interface SortableTableHeaderProps<K extends string> {
  label: string
  columnKey: K
  activeKey: K | null
  direction: SortDirection
  onSort: (key: K) => void
  className?: string
  srOnly?: boolean
}

export function SortableTableHeader<K extends string>({
  label,
  columnKey,
  activeKey,
  direction,
  onSort,
  className = TABLE_HEAD_CELL_CLASS,
  srOnly = false,
}: SortableTableHeaderProps<K>) {
  const active = activeKey === columnKey
  const ariaSort = active
    ? direction === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none'

  const marker = active ? (direction === 'asc' ? '▲' : '▼') : '◇'

  if (srOnly || !label) {
    return (
      <th className={className} aria-sort={ariaSort}>
        <button
          type="button"
          onClick={() => onSort(columnKey)}
          className="inline-flex items-center justify-center text-[9px] text-app-text-faint hover:text-app-text"
          aria-label={`Sort by ${label || 'active'}`}
        >
          <span className="sr-only">{label || 'Active'}</span>
          <span aria-hidden>{marker}</span>
        </button>
      </th>
    )
  }

  return (
    <th className={className} aria-sort={ariaSort}>
      <button
        type="button"
        onClick={() => onSort(columnKey)}
        className={`inline-flex max-w-full items-center gap-1 text-left transition-colors hover:text-app-text ${
          active ? 'text-app-text' : 'text-inherit'
        }`}
      >
        <TruncatedText className="block">{label}</TruncatedText>
        <span
          className={`shrink-0 text-[9px] tabular-nums ${
            active ? 'text-app-text' : 'text-app-text-faint'
          }`}
          aria-hidden
        >
          {marker}
        </span>
      </button>
    </th>
  )
}
