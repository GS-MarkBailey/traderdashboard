import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type {
  MainMarketSectionId,
  MainMarketSectionStatus,
  MarketKey,
  StrengthMode,
} from '../types/trading'
import type {
  AlertKind,
  MainMarketAlertIssue,
} from '../lib/alerts'
import type { FilteredCellRow } from '../lib/cellFilters'
import {
  getMainMarketSection,
} from '../lib/mainMarkets'
import { getCellHealthStatus } from '../lib/marketHealth'
import {
  adjustStrength,
  calculatePriceFromStrength,
  formatLine,
  formatPrice,
  formatStrength,
  getEffectiveStrength,
  parseStrengthInput,
} from '../lib/pricing'
import type { ProposalMap } from '../lib/proposals'
import { useMarketCellEditor } from '../hooks/useMarketCellEditor'
import {
  compareSortValues,
  nextSortState,
  type SortDirection,
} from '../lib/tableSort'
import {
  TABLE_BODY_CLASS,
  TABLE_CELL_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_LABEL_CLASS,
  TABLE_PLAYER_NAME_CLASS,
  TABLE_PRICE_PRIMARY_CLASS,
  TABLE_PRICE_SECONDARY_CLASS,
  TABLE_PRICE_STRIKE_CLASS,
  tableStrengthInputClass,
  tableTeamBadgeClass,
} from '../lib/tableTypography'
import { BookmakerLogo } from './BookmakerLogo'
import { SortableTableHeader } from './SortableTableHeader'
import { TruncatedText } from './TruncatedText'

type CombinedSortKey =
  | 'source'
  | 'fixture'
  | 'item'
  | 'market'
  | 'issue'
  | 'ourPrice'
  | 'primary'

const ISSUE_SORT_PRIORITY: Record<AlertKind, number> = {
  unpriced: 0,
  multiple: 1,
  price: 2,
  line: 3,
  suspended: 4,
}

function fixtureSortKey(
  competition?: string,
  fixtureId?: string,
  fixtureLabel?: string,
): string {
  return `${competition ?? ''}\0${fixtureId ?? ''}\0${fixtureLabel ?? ''}`.trim()
}

function FixtureCell({
  fixtureId,
  fixtureLabel,
  competition,
}: {
  fixtureId?: string
  fixtureLabel?: string
  competition?: string
}) {
  const title = fixtureLabel || fixtureId || '—'
  const metaParts = [
    competition,
    fixtureLabel && fixtureId ? fixtureId : null,
  ].filter(Boolean)

  return (
    <div className="min-w-0">
      <TruncatedText className="block font-medium text-app-text">
        {title}
      </TruncatedText>
      {metaParts.length > 0 ? (
        <TruncatedText className="mt-0.5 block text-app-text-muted">
          {metaParts.join(' · ')}
        </TruncatedText>
      ) : null}
    </div>
  )
}

interface CellHandlers {
  onProposeStrength: (strength: number) => void
  onSubmitProposals: (strength: number) => void
  onNavigateToNextAttention: (pendingStrength?: number) => void
  onSuspendedChange: (suspended: boolean) => void
}

export type CombinedAlertsLayout = 'table' | 'cards'

interface CombinedAlertsTableProps {
  playerRows: FilteredCellRow[]
  mainIssues: MainMarketAlertIssue[]
  proposals: ProposalMap
  strengthMode: StrengthMode
  maxStrengthInMatch: number
  showFixtureColumns?: boolean
  layout?: CombinedAlertsLayout
  getCellHandlers: (
    playerId: string,
    marketKey: MarketKey,
    cellKey: string,
  ) => CellHandlers
  getMarketSuspensionProps: (
    marketKey: MarketKey,
    marketSuspended: boolean,
  ) => {
    mainSectionLocked: boolean
    effectivelySuspended: boolean
  }
  onApplyMainStrength?: (
    sectionId: MainMarketSectionId,
    slotIndex: number,
    strength: number,
    fixtureId?: string,
  ) => void
}

const SORT_OPTIONS: Array<{ key: CombinedSortKey; label: string }> = [
  { key: 'issue', label: 'Issue' },
  { key: 'source', label: 'Source' },
  { key: 'fixture', label: 'Fixture' },
  { key: 'item', label: 'Item' },
  { key: 'market', label: 'Market' },
  { key: 'ourPrice', label: 'Our Price' },
  { key: 'primary', label: 'Primary' },
]

function FieldLabel({ children }: { children: string }) {
  return (
    <p className="text-[9px] font-semibold uppercase tracking-wide text-app-text-muted">
      {children}
    </p>
  )
}

const KIND_BADGE: Record<AlertKind, { label: string; className: string }> = {
  unpriced: {
    label: 'Unpriced',
    className: 'bg-app-issue-red-bg text-app-issue-red-text',
  },
  price: {
    label: 'Price drift',
    className: 'bg-app-issue-price-bg text-app-issue-price-text',
  },
  line: {
    label: 'Line',
    className: 'bg-app-issue-price-bg text-app-issue-price-text',
  },
  multiple: {
    label: 'Price + Line',
    className: 'bg-app-issue-soft text-app-issue-price-text',
  },
  suspended: {
    label: 'Suspended',
    className: 'bg-app-issue-amber-bg text-app-issue-amber-text',
  },
}

type CombinedRow =
  | {
      type: 'player'
      sortKey: string
      row: FilteredCellRow
      kind: AlertKind
    }
  | {
      type: 'main'
      sortKey: string
      issue: MainMarketAlertIssue
    }

function strengthGridColumns(slotCount: number): number {
  if (slotCount <= 3) return slotCount
  if (slotCount <= 6) return 3
  return 4
}

function MultiParameterStrengthEditor({
  sectionId,
  strengths,
  status,
  highlightedSlotIndex,
  fixtureId,
  onApply,
}: {
  sectionId: MainMarketSectionId
  strengths: number[]
  status: MainMarketSectionStatus
  highlightedSlotIndex: number
  fixtureId?: string
  onApply: NonNullable<CombinedAlertsTableProps['onApplyMainStrength']>
}) {
  const section = getMainMarketSection(sectionId)
  const slots = useMemo(
    () =>
      Array.from({ length: section.strengthSlotCount }, (_, slotIndex) => ({
        slotIndex,
        line: section.strengthLines[slotIndex] ?? 0.5,
      })),
    [section],
  )
  const columns = strengthGridColumns(slots.length)

  return (
    <div
      className="grid w-full min-w-[9rem] gap-1"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {slots.map((slot) => (
        <MainStrengthSlotInput
          key={`${sectionId}-${slot.slotIndex}`}
          sectionId={sectionId}
          slotIndex={slot.slotIndex}
          line={slot.line}
          strength={strengths[slot.slotIndex] ?? 0}
          status={status}
          highlighted={slot.slotIndex === highlightedSlotIndex}
          fixtureId={fixtureId}
          onApply={onApply}
        />
      ))}
    </div>
  )
}

function MainStrengthSlotInput({
  sectionId,
  slotIndex,
  line,
  strength,
  status,
  highlighted,
  fixtureId,
  onApply,
}: {
  sectionId: MainMarketSectionId
  slotIndex: number
  line: number
  strength: number
  status: MainMarketSectionStatus
  highlighted: boolean
  fixtureId?: string
  onApply: NonNullable<CombinedAlertsTableProps['onApplyMainStrength']>
}) {
  const [draft, setDraft] = useState(formatStrength(strength))
  const [focused, setFocused] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const onApplyRef = useRef(onApply)
  onApplyRef.current = onApply
  const isEditable = status === 'trading'

  useEffect(() => {
    if (!focused) setDraft(formatStrength(strength))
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
      <span className="text-[9px] leading-none tabular-nums text-app-text-muted">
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
        className={`mt-0.5 ${tableStrengthInputClass(hasValue)}`}
        aria-label={`${getMainMarketSection(sectionId).label} line ${formatLine(line)} strength`}
      />
    </div>
  )
}

function PlayerCombinedRow({
  row,
  kind,
  showFixture,
  proposedStrength,
  strengthMode,
  maxStrengthInMatch,
  handlers,
  mainSectionLocked,
  effectivelySuspended,
}: {
  row: FilteredCellRow
  kind: AlertKind
  showFixture: boolean
  proposedStrength: number | null
  strengthMode: StrengthMode
  maxStrengthInMatch: number
  handlers: CellHandlers
  mainSectionLocked: boolean
  effectivelySuspended: boolean
}) {
  const market = row.player.markets[row.marketKey]
  const editor = useMarketCellEditor({
    cellKey: row.cellKey,
    market,
    proposedStrength,
    strengthMode,
    maxStrengthInMatch,
    effectivelySuspended,
    onProposeStrength: handlers.onProposeStrength,
    onSubmitProposals: handlers.onSubmitProposals,
    onNavigateToNextAttention: handlers.onNavigateToNextAttention,
  })
  const kindBadge = KIND_BADGE[kind]

  return (
    <tr className={`border-t border-app-border ${editor.rowBg}`}>
      <td className={TABLE_CELL_CLASS}>
        <span className="inline-flex rounded px-2 py-0.5 text-[10px] font-medium bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200">
          Player
        </span>
      </td>
      {showFixture ? (
        <td className={`${TABLE_CELL_CLASS} text-app-text-secondary`}>
          <FixtureCell
            fixtureId={row.fixtureId}
            fixtureLabel={row.fixtureLabel}
            competition={row.competition}
          />
        </td>
      ) : null}
      <td className={TABLE_CELL_CLASS}>
        <div className="flex min-w-0 items-center gap-1.5">
          <span className={tableTeamBadgeClass(row.player.team)}>
            {row.player.teamBadge}
          </span>
          <TruncatedText className={TABLE_PLAYER_NAME_CLASS}>
            {row.player.name}
          </TruncatedText>
        </div>
      </td>
      <td className={`${TABLE_CELL_CLASS} ${TABLE_LABEL_CLASS}`}>
        <TruncatedText className="block">{row.marketLabel}</TruncatedText>
      </td>
      <td className={`${TABLE_CELL_CLASS} text-center`}>
        <label
          className={`inline-flex items-center justify-center ${mainSectionLocked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
        >
          <input
            type="checkbox"
            checked={!market.suspended}
            disabled={mainSectionLocked}
            onChange={(e) => handlers.onSuspendedChange(!e.target.checked)}
            className="h-3 w-3 rounded-[2px] border-[#cbd5e1] text-[#2563eb] focus:ring-[#2563eb] focus:ring-offset-0 disabled:cursor-not-allowed"
            aria-label="Market active"
          />
        </label>
      </td>
      <td className={TABLE_CELL_CLASS}>
        <input
          ref={editor.strengthInputRef}
          type="text"
          inputMode="decimal"
          data-strength-input
          data-cell-key={row.cellKey}
          value={editor.strengthDraft}
          onChange={(e) => editor.handleStrengthChange(e.target.value)}
          onFocus={editor.handleStrengthFocus}
          onBlur={editor.handleStrengthBlur}
          onKeyDown={editor.handleStrengthKeyDown}
          onKeyUp={editor.handleStrengthKeyUp}
          className={tableStrengthInputClass(editor.hasStrengthValue)}
          aria-label="Strength"
        />
      </td>
      <td className={TABLE_CELL_CLASS}>
        {editor.showAsProposed && editor.committedPrice !== editor.ourPrice ? (
          <span className="flex min-w-0 items-baseline gap-1">
            <TruncatedText className={TABLE_PRICE_STRIKE_CLASS}>
              {formatPrice(editor.committedPrice)}
            </TruncatedText>
            <TruncatedText className={TABLE_PRICE_PRIMARY_CLASS}>
              {formatPrice(editor.ourPrice)}
            </TruncatedText>
          </span>
        ) : (
          <span className={TABLE_PRICE_PRIMARY_CLASS}>
            {formatPrice(editor.ourPrice)}
          </span>
        )}
      </td>
      <td className={TABLE_CELL_CLASS}>
        <span className={TABLE_PRICE_SECONDARY_CLASS}>
          {formatPrice(market.primaryPrice)}
        </span>
      </td>
      <td className={TABLE_CELL_CLASS}>
        <span
          className={`inline-flex rounded px-2 py-0.5 text-[10px] font-medium ${kindBadge.className}`}
        >
          {kindBadge.label}
        </span>
      </td>
    </tr>
  )
}

function MainCombinedRow({
  issue,
  showFixture,
  onApply,
}: {
  issue: MainMarketAlertIssue
  showFixture: boolean
  onApply?: CombinedAlertsTableProps['onApplyMainStrength']
}) {
  const kindBadge = KIND_BADGE[issue.kind]

  return (
    <tr className="border-t border-app-border hover:bg-app-muted">
      <td className={TABLE_CELL_CLASS}>
        <span className="inline-flex rounded px-2 py-0.5 text-[10px] font-medium bg-app-subtle text-app-text-secondary">
          Main
        </span>
      </td>
      {showFixture ? (
        <td className={`${TABLE_CELL_CLASS} text-app-text-secondary`}>
          <FixtureCell
            fixtureId={issue.fixtureId}
            fixtureLabel={issue.fixtureLabel}
            competition={issue.competition}
          />
        </td>
      ) : null}
      <td className={TABLE_CELL_CLASS}>
        <div className="min-w-0">
          <TruncatedText className={`block ${TABLE_PLAYER_NAME_CLASS}`}>
            {issue.marketLabel}
          </TruncatedText>
          <TruncatedText className="mt-0.5 block text-app-text-muted">
            {issue.columnLabel}
          </TruncatedText>
        </div>
      </td>
      <td className={`${TABLE_CELL_CLASS} ${TABLE_LABEL_CLASS}`}>
        <TruncatedText className="block">{issue.sectionLabel}</TruncatedText>
      </td>
      <td className={`${TABLE_CELL_CLASS} text-center text-app-text-muted`}>
        —
      </td>
      <td className={`${TABLE_CELL_CLASS} min-w-[10rem]`}>
        {onApply ? (
          <MultiParameterStrengthEditor
            sectionId={issue.sectionId}
            strengths={issue.strengths}
            status={issue.sectionStatus}
            highlightedSlotIndex={issue.strengthSlotIndex}
            fixtureId={issue.fixtureId}
            onApply={onApply}
          />
        ) : (
          <span className="text-app-text-muted">—</span>
        )}
      </td>
      <td className={TABLE_CELL_CLASS}>
        <span className={TABLE_PRICE_PRIMARY_CLASS}>{formatPrice(issue.bm0)}</span>
      </td>
      <td className={TABLE_CELL_CLASS}>
        <div className="flex min-w-0 items-center gap-1.5">
          <BookmakerLogo bookmaker={issue.bookmaker} size="xs" />
          <span className={TABLE_PRICE_SECONDARY_CLASS}>
            {formatPrice(issue.primary)}
          </span>
        </div>
      </td>
      <td className={TABLE_CELL_CLASS}>
        <span
          className={`inline-flex rounded px-2 py-0.5 text-[10px] font-medium ${kindBadge.className}`}
        >
          {kindBadge.label}
        </span>
      </td>
    </tr>
  )
}

function PlayerCombinedCard({
  row,
  kind,
  showFixture,
  proposedStrength,
  strengthMode,
  maxStrengthInMatch,
  handlers,
  mainSectionLocked,
  effectivelySuspended,
}: {
  row: FilteredCellRow
  kind: AlertKind
  showFixture: boolean
  proposedStrength: number | null
  strengthMode: StrengthMode
  maxStrengthInMatch: number
  handlers: CellHandlers
  mainSectionLocked: boolean
  effectivelySuspended: boolean
}) {
  const market = row.player.markets[row.marketKey]
  const editor = useMarketCellEditor({
    cellKey: row.cellKey,
    market,
    proposedStrength,
    strengthMode,
    maxStrengthInMatch,
    effectivelySuspended,
    onProposeStrength: handlers.onProposeStrength,
    onSubmitProposals: handlers.onSubmitProposals,
    onNavigateToNextAttention: handlers.onNavigateToNextAttention,
  })
  const kindBadge = KIND_BADGE[kind]

  return (
    <article
      className={`flex min-w-0 flex-col gap-3 rounded-xl border border-app-border p-3 ${editor.rowBg}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex rounded px-2 py-0.5 text-[10px] font-medium bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200">
          Player
        </span>
        <span
          className={`inline-flex rounded px-2 py-0.5 text-[10px] font-medium ${kindBadge.className}`}
        >
          {kindBadge.label}
        </span>
      </div>

      {showFixture ? (
        <div>
          <FieldLabel>Fixture</FieldLabel>
          <div className="mt-1">
            <FixtureCell
              fixtureId={row.fixtureId}
              fixtureLabel={row.fixtureLabel}
              competition={row.competition}
            />
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <FieldLabel>Item</FieldLabel>
          <div className="mt-1 flex min-w-0 items-center gap-1.5">
            <span className={tableTeamBadgeClass(row.player.team)}>
              {row.player.teamBadge}
            </span>
            <TruncatedText className={TABLE_PLAYER_NAME_CLASS}>
              {row.player.name}
            </TruncatedText>
          </div>
        </div>
        <div className="min-w-0">
          <FieldLabel>Market</FieldLabel>
          <TruncatedText className={`mt-1 block ${TABLE_LABEL_CLASS}`}>
            {row.marketLabel}
          </TruncatedText>
        </div>
      </div>

      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-end gap-3">
        <div>
          <FieldLabel>Active</FieldLabel>
          <label
            className={`mt-1 inline-flex items-center ${mainSectionLocked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
          >
            <input
              type="checkbox"
              checked={!market.suspended}
              disabled={mainSectionLocked}
              onChange={(e) => handlers.onSuspendedChange(!e.target.checked)}
              className="h-3 w-3 rounded-[2px] border-[#cbd5e1] text-[#2563eb] focus:ring-[#2563eb] focus:ring-offset-0 disabled:cursor-not-allowed"
              aria-label="Market active"
            />
          </label>
        </div>
        <div className="min-w-0">
          <FieldLabel>Strength</FieldLabel>
          <input
            ref={editor.strengthInputRef}
            type="text"
            inputMode="decimal"
            data-strength-input
            data-cell-key={row.cellKey}
            value={editor.strengthDraft}
            onChange={(e) => editor.handleStrengthChange(e.target.value)}
            onFocus={editor.handleStrengthFocus}
            onBlur={editor.handleStrengthBlur}
            onKeyDown={editor.handleStrengthKeyDown}
            onKeyUp={editor.handleStrengthKeyUp}
            className={`mt-1 ${tableStrengthInputClass(editor.hasStrengthValue)}`}
            aria-label="Strength"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <FieldLabel>Our Price</FieldLabel>
          <div className="mt-1">
            {editor.showAsProposed && editor.committedPrice !== editor.ourPrice ? (
              <span className="flex min-w-0 items-baseline gap-1">
                <TruncatedText className={TABLE_PRICE_STRIKE_CLASS}>
                  {formatPrice(editor.committedPrice)}
                </TruncatedText>
                <TruncatedText className={TABLE_PRICE_PRIMARY_CLASS}>
                  {formatPrice(editor.ourPrice)}
                </TruncatedText>
              </span>
            ) : (
              <span className={TABLE_PRICE_PRIMARY_CLASS}>
                {formatPrice(editor.ourPrice)}
              </span>
            )}
          </div>
        </div>
        <div>
          <FieldLabel>Primary</FieldLabel>
          <span className={`mt-1 inline-block ${TABLE_PRICE_SECONDARY_CLASS}`}>
            {formatPrice(market.primaryPrice)}
          </span>
        </div>
      </div>
    </article>
  )
}

function MainCombinedCard({
  issue,
  showFixture,
  onApply,
}: {
  issue: MainMarketAlertIssue
  showFixture: boolean
  onApply?: CombinedAlertsTableProps['onApplyMainStrength']
}) {
  const kindBadge = KIND_BADGE[issue.kind]

  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-xl border border-app-border bg-app-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex rounded px-2 py-0.5 text-[10px] font-medium bg-app-subtle text-app-text-secondary">
          Main
        </span>
        <span
          className={`inline-flex rounded px-2 py-0.5 text-[10px] font-medium ${kindBadge.className}`}
        >
          {kindBadge.label}
        </span>
      </div>

      {showFixture ? (
        <div>
          <FieldLabel>Fixture</FieldLabel>
          <div className="mt-1">
            <FixtureCell
              fixtureId={issue.fixtureId}
              fixtureLabel={issue.fixtureLabel}
              competition={issue.competition}
            />
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <FieldLabel>Item</FieldLabel>
          <TruncatedText className={`mt-1 block ${TABLE_PLAYER_NAME_CLASS}`}>
            {issue.marketLabel}
          </TruncatedText>
          <TruncatedText className="mt-0.5 block text-app-text-muted">
            {issue.columnLabel}
          </TruncatedText>
        </div>
        <div className="min-w-0">
          <FieldLabel>Market</FieldLabel>
          <TruncatedText className={`mt-1 block ${TABLE_LABEL_CLASS}`}>
            {issue.sectionLabel}
          </TruncatedText>
        </div>
      </div>

      <div>
        <FieldLabel>Strength</FieldLabel>
        <div className="mt-1">
          {onApply ? (
            <MultiParameterStrengthEditor
              sectionId={issue.sectionId}
              strengths={issue.strengths}
              status={issue.sectionStatus}
              highlightedSlotIndex={issue.strengthSlotIndex}
              fixtureId={issue.fixtureId}
              onApply={onApply}
            />
          ) : (
            <span className="text-app-text-muted">—</span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <FieldLabel>Our Price</FieldLabel>
          <span className={`mt-1 inline-block ${TABLE_PRICE_PRIMARY_CLASS}`}>
            {formatPrice(issue.bm0)}
          </span>
        </div>
        <div>
          <FieldLabel>Primary</FieldLabel>
          <div className="mt-1 flex min-w-0 items-center gap-1.5">
            <BookmakerLogo bookmaker={issue.bookmaker} size="xs" />
            <span className={TABLE_PRICE_SECONDARY_CLASS}>
              {formatPrice(issue.primary)}
            </span>
          </div>
        </div>
      </div>
    </article>
  )
}

function inferPlayerKind(
  row: FilteredCellRow,
  strengthMode: StrengthMode,
  maxStrengthInMatch: number,
): AlertKind {
  const market = row.player.markets[row.marketKey]
  const ourPrice = calculatePriceFromStrength(
    getEffectiveStrength(market.strength, strengthMode, maxStrengthInMatch),
  )
  const status = getCellHealthStatus(market, ourPrice)
  return status === 'healthy' ? 'price' : status
}

export function CombinedAlertsTable({
  playerRows,
  mainIssues,
  proposals,
  strengthMode,
  maxStrengthInMatch,
  showFixtureColumns = false,
  layout = 'table',
  getCellHandlers,
  getMarketSuspensionProps,
  onApplyMainStrength,
}: CombinedAlertsTableProps) {
  const showFixture =
    showFixtureColumns ||
    playerRows.some((row) =>
      Boolean(row.fixtureId || row.fixtureLabel || row.competition),
    ) ||
    mainIssues.some((issue) =>
      Boolean(issue.fixtureId || issue.fixtureLabel || issue.competition),
    )

  const [sortKey, setSortKey] = useState<CombinedSortKey>('issue')
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc')

  const handleSort = (key: CombinedSortKey) => {
    const next = nextSortState(sortKey, sortDirection, key)
    setSortKey(next.key)
    setSortDirection(next.direction)
  }

  const combinedRows = useMemo((): CombinedRow[] => {
    const rows: CombinedRow[] = []

    for (const row of playerRows) {
      const kind = inferPlayerKind(row, strengthMode, maxStrengthInMatch)
      rows.push({
        type: 'player',
        sortKey: `${fixtureSortKey(row.competition, row.fixtureId, row.fixtureLabel)}:${row.player.name}:${row.marketLabel}`,
        row,
        kind,
      })
    }

    for (const issue of mainIssues) {
      rows.push({
        type: 'main',
        sortKey: `${fixtureSortKey(issue.competition, issue.fixtureId, issue.fixtureLabel)}:${issue.marketLabel}:${issue.columnLabel}`,
        issue,
      })
    }

    const valueFor = (
      entry: CombinedRow,
      key: CombinedSortKey,
    ): string | number | null => {
      if (entry.type === 'player') {
        const market = entry.row.player.markets[entry.row.marketKey]
        const proposalStrength = proposals[entry.row.cellKey]?.strength
        const strength = proposalStrength ?? market.strength
        const ourPrice = calculatePriceFromStrength(
          getEffectiveStrength(strength, strengthMode, maxStrengthInMatch),
        )

        switch (key) {
          case 'source':
            return 'Player'
          case 'fixture':
            return fixtureSortKey(
              entry.row.competition,
              entry.row.fixtureId,
              entry.row.fixtureLabel,
            )
          case 'item':
            return entry.row.player.name
          case 'market':
            return entry.row.marketLabel
          case 'issue':
            return ISSUE_SORT_PRIORITY[entry.kind]
          case 'ourPrice':
            return ourPrice
          case 'primary':
            return market.primaryPrice
        }
      }

      switch (key) {
        case 'source':
          return 'Main'
        case 'fixture':
          return fixtureSortKey(
            entry.issue.competition,
            entry.issue.fixtureId,
            entry.issue.fixtureLabel,
          )
        case 'item':
          return `${entry.issue.marketLabel} ${entry.issue.columnLabel}`
        case 'market':
          return entry.issue.sectionLabel
        case 'issue':
          return ISSUE_SORT_PRIORITY[entry.issue.kind]
        case 'ourPrice':
          return entry.issue.bm0
        case 'primary':
          return entry.issue.primary
      }
    }

    return rows.sort((left, right) => {
      const primary = compareSortValues(
        valueFor(left, sortKey),
        valueFor(right, sortKey),
        sortDirection,
      )
      if (primary !== 0) return primary

      // Keep sources interleaved on ties (except when sorting by Source itself).
      if (sortKey !== 'source') {
        const byItem = compareSortValues(
          valueFor(left, 'item'),
          valueFor(right, 'item'),
          'asc',
        )
        if (byItem !== 0) return byItem

        const byMarket = compareSortValues(
          valueFor(left, 'market'),
          valueFor(right, 'market'),
          'asc',
        )
        if (byMarket !== 0) return byMarket
      }

      return left.sortKey.localeCompare(right.sortKey)
    })
  }, [
    playerRows,
    mainIssues,
    proposals,
    strengthMode,
    maxStrengthInMatch,
    sortKey,
    sortDirection,
  ])

  const colCount = showFixture ? 9 : 8

  const renderEntry = (entry: CombinedRow) => {
    if (entry.type === 'player') {
      const { row, kind } = entry
      const market = row.player.markets[row.marketKey]
      const suspension = getMarketSuspensionProps(row.marketKey, market.suspended)
      const shared = {
        row,
        kind,
        showFixture,
        proposedStrength: proposals[row.cellKey]?.strength ?? null,
        strengthMode,
        maxStrengthInMatch,
        handlers: getCellHandlers(row.player.id, row.marketKey, row.cellKey),
        mainSectionLocked: suspension.mainSectionLocked,
        effectivelySuspended: suspension.effectivelySuspended,
      }

      return layout === 'cards' ? (
        <PlayerCombinedCard key={`player:${row.cellKey}`} {...shared} />
      ) : (
        <PlayerCombinedRow key={`player:${row.cellKey}`} {...shared} />
      )
    }

    return layout === 'cards' ? (
      <MainCombinedCard
        key={entry.issue.id}
        issue={entry.issue}
        showFixture={showFixture}
        onApply={onApplyMainStrength}
      />
    ) : (
      <MainCombinedRow
        key={entry.issue.id}
        issue={entry.issue}
        showFixture={showFixture}
        onApply={onApplyMainStrength}
      />
    )
  }

  if (layout === 'cards') {
    const visibleSortOptions = showFixture
      ? SORT_OPTIONS
      : SORT_OPTIONS.filter((option) => option.key !== 'fixture')

    return (
      <div className="min-w-0 w-full">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-medium text-app-text-muted">
            Sort by
          </span>
          <div className="flex flex-wrap gap-1.5">
            {visibleSortOptions.map((option) => {
              const active = sortKey === option.key
              return (
                <button
                  key={option.key}
                  type="button"
                  onClick={() => handleSort(option.key)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'border-app-text bg-app-text text-app-surface'
                      : 'border-app-border bg-app-surface text-app-text-secondary hover:border-app-input-border hover:text-app-text'
                  }`}
                >
                  {option.label}
                  {active ? (
                    <span aria-hidden>{sortDirection === 'asc' ? '▲' : '▼'}</span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>

        {combinedRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-app-input-border px-4 py-12 text-center text-sm text-app-text-muted">
            No issues match the current filters.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {combinedRows.map((entry) => renderEntry(entry))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="w-full max-w-full overflow-x-auto rounded-xl border border-app-border bg-app-surface">
      <table
        className={`w-full min-w-[56rem] border-collapse text-left ${TABLE_BODY_CLASS}`}
      >
        <thead>
          <tr className="bg-app-muted">
            <SortableTableHeader
              label="Source"
              columnKey="source"
              activeKey={sortKey}
              direction={sortDirection}
              onSort={handleSort}
            />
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
              label="Item"
              columnKey="item"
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
            <th className={TABLE_HEAD_CELL_CLASS}>
              <span className="sr-only">Active</span>
            </th>
            <th className={`${TABLE_HEAD_CELL_CLASS} min-w-[10rem]`}>
              Strength
            </th>
            <SortableTableHeader
              label="Our Price"
              columnKey="ourPrice"
              activeKey={sortKey}
              direction={sortDirection}
              onSort={handleSort}
            />
            <SortableTableHeader
              label="Primary"
              columnKey="primary"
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
          {combinedRows.length === 0 ? (
            <tr>
              <td
                colSpan={colCount}
                className="border border-app-border px-4 py-12 text-center text-sm text-app-text-muted"
              >
                No issues match the current filters.
              </td>
            </tr>
          ) : (
            combinedRows.map((entry) => renderEntry(entry))
          )}
        </tbody>
      </table>
    </div>
  )
}
