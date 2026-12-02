import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type {
  MainMarketSectionId,
  MainMarketSectionStatus,
  MainMarketSettings,
} from '../types/trading'
import type { AlertKind } from '../lib/alerts'
import type { MainMarketAlertBundle } from '../lib/alerts'
import type { TradingTier } from '../lib/tradingTier'
import { isMainSectionVisibleForTier } from '../lib/tradingTier'
import {
  adjustStrength,
  formatLine,
  formatPrice,
  formatStrength,
  parseStrengthInput,
  validateMainMarketPriceColumn,
} from '../lib/pricing'
import {
  getMainMarketSection,
  getMarketStrengthSlots,
} from '../lib/mainMarkets'
import {
  buildMainMarketHealthSnapshot,
  type MainMarketColumnIssue,
  type MainMarketColumnStatus,
} from '../lib/mainMarketHealth'
import {
  compareSortValues,
  nextSortState,
  type SortDirection,
} from '../lib/tableSort'
import {
  TABLE_BODY_CLASS,
  TABLE_CELL_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_MICRO_META_CLASS,
  TABLE_PRICE_PRIMARY_CLASS,
  TABLE_PRICE_SECONDARY_CLASS,
  tableStrengthInputClass,
} from '../lib/tableTypography'
import { BookmakerLogo } from './BookmakerLogo'
import { SortableTableHeader } from './SortableTableHeader'
import { TruncatedText } from './TruncatedText'

type MainIssueSortKey =
  | 'fixture'
  | 'section'
  | 'market'
  | 'outcome'
  | 'ourPrice'
  | 'bookmaker'
  | 'issue'

const MAIN_ISSUE_PRIORITY: Record<
  Exclude<MainMarketColumnStatus, 'healthy' | 'closed'>,
  number
> = {
  unpriced: 0,
  price: 1,
  suspended: 2,
}

interface MainMarketIssuesPanelProps {
  settings?: MainMarketSettings
  bundles?: MainMarketAlertBundle[]
  tier: TradingTier
  kindFilter?: AlertKind | 'all'
  embedded?: boolean
  title?: string
  description?: string
  onApplySectionStrength: (
    sectionId: MainMarketSectionId,
    slotIndex: number,
    strength: number,
    fixtureId?: string,
  ) => void
}

type VisibleMainIssue = MainMarketColumnIssue & {
  fixtureId?: string
  fixtureLabel?: string
  competition?: string
  strengths: number[]
}

const ISSUE_BADGE: Record<
  Exclude<MainMarketColumnStatus, 'healthy' | 'closed'>,
  { label: string; className: string }
> = {
  unpriced: { label: 'Unpriced', className: 'bg-app-issue-red-bg text-app-issue-red-text' },
  price: { label: 'Price drift', className: 'bg-app-issue-price-bg text-app-issue-price-text' },
  suspended: { label: 'Suspended', className: 'bg-app-issue-amber-bg text-app-issue-amber-text' },
}

function strengthGridColumns(slotCount: number): number {
  if (slotCount <= 3) return slotCount
  if (slotCount <= 6) return 3
  return 4
}

function IssueStrengthSlotInput({
  sectionId,
  slotIndex,
  line,
  outcomeLabel,
  strength,
  status,
  highlighted,
  fixtureId,
  onApply,
}: {
  sectionId: MainMarketSectionId
  slotIndex: number
  line: number
  outcomeLabel: string
  strength: number
  status: MainMarketSectionStatus
  highlighted: boolean
  fixtureId?: string
  onApply: MainMarketIssuesPanelProps['onApplySectionStrength']
}) {
  const [draft, setDraft] = useState(formatStrength(strength))
  const [focused, setFocused] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const onApplyRef = useRef(onApply)
  onApplyRef.current = onApply
  const isEditable = status === 'trading'

  useEffect(() => {
    if (!focused) {
      setDraft(formatStrength(strength))
    }
  }, [strength, focused])

  useEffect(() => {
    const input = inputRef.current
    if (!input || !isEditable) return

    const onWheel = (event: WheelEvent) => {
      if (document.activeElement !== input) return

      event.preventDefault()
      event.stopPropagation()
      if (event.deltaY === 0) return

      const direction = event.deltaY < 0 ? 1 : -1
      const step = event.shiftKey ? 0.001 : 0.0001
      const next = adjustStrength(parseStrengthInput(input.value), direction * step)
      setDraft(formatStrength(next))
      onApplyRef.current(sectionId, slotIndex, next, fixtureId)
    }

    input.addEventListener('wheel', onWheel, { passive: false })
    return () => input.removeEventListener('wheel', onWheel)
  }, [sectionId, slotIndex, fixtureId, isEditable])

  const commit = () => {
    const next = parseStrengthInput(draft)
    setDraft(formatStrength(next))
    onApply(sectionId, slotIndex, next, fixtureId)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!isEditable) return

    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const direction = event.key === 'ArrowUp' ? 1 : -1
      const step = event.shiftKey ? 0.001 : 0.0001
      const next = adjustStrength(parseStrengthInput(draft), direction * step)
      setDraft(formatStrength(next))
      onApply(sectionId, slotIndex, next, fixtureId)
      return
    }

    if (event.key === 'Enter') {
      event.preventDefault()
      commit()
      event.currentTarget.blur()
    }

    if (event.key === 'Escape') {
      event.preventDefault()
      setDraft(formatStrength(strength))
      event.currentTarget.blur()
    }
  }

  const hasValue = parseStrengthInput(draft) > 0

  return (
    <div
      className={`flex w-full min-w-0 flex-col items-center rounded-md border px-1 py-1 ${
        highlighted
          ? 'border-app-issue-red-border bg-app-strength-highlight ring-1 ring-inset ring-app-issue-red-ring'
          : 'border-app-border bg-app-muted'
      }`}
    >
      <span className="text-[9px] font-semibold leading-none text-app-text-muted">
        {outcomeLabel}
      </span>
      <span className="mt-0.5 text-[9px] leading-none tabular-nums text-app-text-faint">
        {formatLine(line)}
      </span>
      <input
        ref={inputRef}
        type="text"
        inputMode="decimal"
        value={draft}
        onChange={(event) => {
          if (!isEditable) return
          setDraft(event.target.value)
          if (event.target.value.trim() !== '') {
            onApply(
              sectionId,
              slotIndex,
              parseStrengthInput(event.target.value),
              fixtureId,
            )
          }
        }}
        onFocus={() => {
          if (!isEditable) return
          setFocused(true)
        }}
        onBlur={() => {
          if (!isEditable) return
          setFocused(false)
          commit()
        }}
        onKeyDown={handleKeyDown}
        readOnly={status === 'closed'}
        disabled={status === 'suspended'}
        className={`mt-1 ${tableStrengthInputClass(hasValue)}`}
        aria-label={`${getMainMarketSection(sectionId).label} ${outcomeLabel} strength`}
      />
    </div>
  )
}

function IssueSectionStrengthInputs({
  issue,
  strengths,
  fixtureId,
  onApply,
}: {
  issue: MainMarketColumnIssue
  strengths: number[]
  fixtureId?: string
  onApply: MainMarketIssuesPanelProps['onApplySectionStrength']
}) {
  const marketSlots = getMarketStrengthSlots(issue.marketKey, issue.sectionId)
  const columns = strengthGridColumns(marketSlots.length)

  return (
    <div
      className="grid w-full gap-1.5"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {marketSlots.map((slot) => (
        <IssueStrengthSlotInput
          key={`${issue.marketKey}-${slot.slotIndex}`}
          sectionId={issue.sectionId}
          slotIndex={slot.slotIndex}
          line={slot.line}
          outcomeLabel={slot.outcomeLabel}
          strength={strengths[slot.slotIndex] ?? 0}
          status={issue.sectionStatus}
          highlighted={slot.slotIndex === issue.strengthSlotIndex}
          fixtureId={fixtureId}
          onApply={onApply}
        />
      ))}
    </div>
  )
}

function priceCellClass(
  kind: 'bm0' | 'primary',
  validation: ReturnType<typeof validateMainMarketPriceColumn>,
): string {
  if (kind === 'bm0' && validation.hasZeroStrength) {
    return 'rounded bg-app-issue-red-bg'
  }

  if (validation.hasPriceIssue) {
    return 'rounded bg-app-issue-price-bg'
  }

  return ''
}

function matchesKindFilter(
  status: MainMarketColumnStatus,
  kindFilter: AlertKind | 'all',
): boolean {
  if (kindFilter === 'all') return true
  if (kindFilter === 'line' || kindFilter === 'multiple') return false
  return status === kindFilter
}

export function MainMarketIssuesPanel({
  settings,
  bundles,
  tier,
  kindFilter = 'all',
  embedded = false,
  title = 'Main market issues',
  description,
  onApplySectionStrength,
}: MainMarketIssuesPanelProps) {
  const resolvedBundles = useMemo((): MainMarketAlertBundle[] => {
    if (bundles && bundles.length > 0) return bundles
    if (!settings) return []
    return [
      {
        fixtureId: '',
        fixtureLabel: '',
        competition: '',
        settings,
      },
    ]
  }, [bundles, settings])

  const showFixture = resolvedBundles.some((bundle) => Boolean(bundle.fixtureLabel))

  const [sortKey, setSortKey] = useState<MainIssueSortKey>('issue')
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc')

  const handleSort = (key: MainIssueSortKey) => {
    const next = nextSortState(sortKey, sortDirection, key)
    setSortKey(next.key)
    setSortDirection(next.direction)
  }

  const visibleIssues = useMemo(() => {
    const issues: VisibleMainIssue[] = []

    for (const bundle of resolvedBundles) {
      const snapshot = buildMainMarketHealthSnapshot(bundle.settings)
      for (const issue of snapshot.issues) {
        if (!isMainSectionVisibleForTier(tier, issue.sectionId)) continue
        if (!matchesKindFilter(issue.status, kindFilter)) continue

        issues.push({
          ...issue,
          fixtureId: bundle.fixtureId || undefined,
          fixtureLabel: bundle.fixtureLabel || undefined,
          competition: bundle.competition || undefined,
          strengths: bundle.settings.sectionStrengths[issue.sectionId] ?? [],
        })
      }
    }

    return issues.sort((left, right) => {
      const valueFor = (issue: VisibleMainIssue): string | number | null => {
        switch (sortKey) {
          case 'fixture':
            return `${issue.competition ?? ''} ${issue.fixtureLabel ?? ''}`.trim()
          case 'section':
            return issue.sectionLabel
          case 'market':
            return issue.marketLabel
          case 'outcome':
            return issue.columnLabel
          case 'ourPrice':
            return issue.bm0
          case 'bookmaker':
            return issue.bookmaker
          case 'issue':
            return MAIN_ISSUE_PRIORITY[
              issue.status as Exclude<MainMarketColumnStatus, 'healthy' | 'closed'>
            ]
        }
      }

      const primary = compareSortValues(
        valueFor(left),
        valueFor(right),
        sortDirection,
      )
      if (primary !== 0) return primary

      return (
        left.sectionLabel.localeCompare(right.sectionLabel) ||
        left.marketLabel.localeCompare(right.marketLabel) ||
        left.columnIndex - right.columnIndex
      )
    })
  }, [resolvedBundles, tier, kindFilter, sortKey, sortDirection])

  const summary =
    description ??
    (visibleIssues.length === 0
      ? 'No open issues.'
      : `${visibleIssues.length} active issue${visibleIssues.length === 1 ? '' : 's'} — edit strengths inline to resolve`)

  const table = (
    <div className="w-full max-w-full overflow-x-auto rounded-xl border border-app-border bg-app-surface">
      <table
        className={`w-full min-w-[52rem] border-collapse text-left ${TABLE_BODY_CLASS}`}
      >
        <thead>
          <tr className="bg-app-muted">
            {showFixture ? (
              <SortableTableHeader
                label="Fixture"
                columnKey="fixture"
                activeKey={sortKey}
                direction={sortDirection}
                onSort={handleSort}
              />
            ) : null}
            <SortableTableHeader
              label="Section"
              columnKey="section"
              activeKey={sortKey}
              direction={sortDirection}
              onSort={handleSort}
            />
            <SortableTableHeader
              label="Market"
              columnKey="market"
              activeKey={sortKey}
              direction={sortDirection}
              onSort={handleSort}
            />
            <SortableTableHeader
              label="Outcome"
              columnKey="outcome"
              activeKey={sortKey}
              direction={sortDirection}
              onSort={handleSort}
            />
            <th className={`${TABLE_HEAD_CELL_CLASS} min-w-[10rem]`}>Strength</th>
            <SortableTableHeader
              label="Our price"
              columnKey="ourPrice"
              activeKey={sortKey}
              direction={sortDirection}
              onSort={handleSort}
            />
            <SortableTableHeader
              label="Bookmaker"
              columnKey="bookmaker"
              activeKey={sortKey}
              direction={sortDirection}
              onSort={handleSort}
            />
            <SortableTableHeader
              label="Issue"
              columnKey="issue"
              activeKey={sortKey}
              direction={sortDirection}
              onSort={handleSort}
            />
          </tr>
        </thead>
        <tbody>
          {visibleIssues.length === 0 ? (
            <tr>
              <td
                colSpan={showFixture ? 8 : 7}
                className="border border-app-border px-4 py-12 text-center text-sm text-app-text-muted"
              >
                All main market columns are healthy.
              </td>
            </tr>
          ) : (
            visibleIssues.map((issue) => {
              const validation = validateMainMarketPriceColumn(issue.bm0, issue.primary)
              const badge =
                ISSUE_BADGE[
                  issue.status as Exclude<MainMarketColumnStatus, 'healthy' | 'closed'>
                ]

              return (
                <tr
                  key={`${issue.fixtureId ?? ''}:${issue.marketKey}-${issue.columnIndex}`}
                  className="border-t border-app-border hover:bg-app-muted"
                >
                  {showFixture ? (
                    <td className={`${TABLE_CELL_CLASS} text-app-text-secondary`}>
                      <div className="min-w-0">
                        <TruncatedText className="block font-medium text-app-text">
                          {issue.fixtureLabel ?? '—'}
                        </TruncatedText>
                        {issue.competition ? (
                          <TruncatedText className="mt-0.5 block text-app-text-muted">
                            {issue.competition}
                          </TruncatedText>
                        ) : null}
                      </div>
                    </td>
                  ) : null}
                  <td className={`${TABLE_CELL_CLASS} font-medium text-app-text`}>
                    {issue.sectionLabel}
                  </td>
                  <td className={`${TABLE_CELL_CLASS} text-app-text-secondary`}>
                    {issue.marketLabel}
                  </td>
                  <td className={`${TABLE_CELL_CLASS} text-app-text-secondary`}>
                    {issue.columnLabel}
                  </td>
                  <td className={`${TABLE_CELL_CLASS} min-w-[10rem]`}>
                    <IssueSectionStrengthInputs
                      issue={issue}
                      strengths={issue.strengths}
                      fixtureId={issue.fixtureId}
                      onApply={onApplySectionStrength}
                    />
                  </td>
                  <td className={TABLE_CELL_CLASS}>
                    <span
                      className={`inline-block px-1 py-0.5 tabular-nums ${TABLE_PRICE_PRIMARY_CLASS} ${priceCellClass('bm0', validation)}`}
                    >
                      {formatPrice(issue.bm0)}
                    </span>
                  </td>
                  <td className={TABLE_CELL_CLASS}>
                    <div className="flex min-w-0 items-center gap-1.5">
                      <BookmakerLogo bookmaker={issue.bookmaker} size="xs" />
                      <span
                        className={`tabular-nums ${TABLE_PRICE_SECONDARY_CLASS} ${priceCellClass('primary', validation)} px-1 py-0.5`}
                      >
                        {formatPrice(issue.primary)}
                      </span>
                    </div>
                  </td>
                  <td className={TABLE_CELL_CLASS}>
                    <span
                      className={`inline-flex rounded px-2 py-0.5 text-[10px] font-medium ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </td>
                </tr>
              )
            })
          )}
        </tbody>
      </table>
    </div>
  )

  if (embedded) {
    return (
      <section className="min-w-0 w-full">
        <div className="mb-3">
          <h3 className="text-[13px] font-semibold text-app-text">{title}</h3>
          <p className={`mt-1 ${TABLE_MICRO_META_CLASS}`}>{summary}</p>
        </div>
        {table}
      </section>
    )
  }

  return (
    <div className="min-w-0 w-full bg-app-surface">
      <div className="border-b border-app-border px-4 py-3 sm:px-6">
        <h2 className="text-[13px] font-semibold text-app-text">{title}</h2>
        <p className={`mt-1 ${TABLE_MICRO_META_CLASS}`}>{summary}</p>
      </div>

      <div className="p-4 sm:px-6 sm:pb-6">{table}</div>
    </div>
  )
}
