import { useMemo, useState } from 'react'
import type { MarketKey, StrengthMode } from '../types/trading'
import type { FilteredCellRow } from '../lib/cellFilters'
import {
  calculatePriceFromStrength,
  getEffectiveStrength,
} from '../lib/pricing'
import type { ProposalMap } from '../lib/proposals'
import {
  compareSortValues,
  nextSortState,
  type SortDirection,
} from '../lib/tableSort'
import { TABLE_BODY_CLASS, TABLE_HEAD_CELL_CLASS } from '../lib/tableTypography'
import { MarketListRow } from './MarketListRow'
import { SortableTableHeader } from './SortableTableHeader'
import { TruncatedText } from './TruncatedText'

interface CellHandlers {
  onProposeStrength: (strength: number) => void
  onSubmitProposals: (strength: number) => void
  onNavigateToNextAttention: (pendingStrength?: number) => void
  onSuspendedChange: (suspended: boolean) => void
}

interface PlayerListTableProps {
  rows: FilteredCellRow[]
  proposals: ProposalMap
  strengthMode: StrengthMode
  maxStrengthInMatch: number
  showFixtureColumns?: boolean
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
}

type PlayerSortKey =
  | 'fixtureId'
  | 'competition'
  | 'active'
  | 'player'
  | 'team'
  | 'market'
  | 'strength'
  | 'stats'
  | 'ourPrice'
  | 'primaryPrice'
  | 'bookmaker'
  | 'avgPrice'
  | 'ourLine'
  | 'primaryLine'

const BASE_LIST_COLUMNS: Array<{
  key: PlayerSortKey
  label: string
  width: string
  sortable: boolean
}> = [
  { key: 'active', label: '', width: '3.5%', sortable: true },
  { key: 'player', label: 'Player', width: '10%', sortable: true },
  { key: 'team', label: 'Team', width: '5%', sortable: true },
  { key: 'market', label: 'Market', width: '9%', sortable: true },
  { key: 'strength', label: 'Strength', width: '8%', sortable: true },
  { key: 'stats', label: 'Stats', width: '5%', sortable: true },
  { key: 'ourPrice', label: 'Our Price', width: '8%', sortable: true },
  { key: 'primaryPrice', label: 'Primary', width: '7%', sortable: true },
  { key: 'bookmaker', label: 'Book', width: '6%', sortable: true },
  { key: 'avgPrice', label: 'Average', width: '7%', sortable: true },
  { key: 'ourLine', label: 'Our Line', width: '8%', sortable: true },
  { key: 'primaryLine', label: 'Primary Line', width: '9%', sortable: true },
]

const FIXTURE_LIST_COLUMNS: Array<{
  key: PlayerSortKey
  label: string
  width: string
  sortable: boolean
}> = [
  { key: 'fixtureId', label: 'Fixture ID', width: '9%', sortable: true },
  { key: 'competition', label: 'Competition', width: '10%', sortable: true },
]

function sortValueForRow(
  row: FilteredCellRow,
  key: PlayerSortKey,
  proposals: ProposalMap,
  strengthMode: StrengthMode,
  maxStrengthInMatch: number,
): string | number | null {
  const market = row.player.markets[row.marketKey]
  const strength = proposals[row.cellKey]?.strength ?? market.strength

  switch (key) {
    case 'fixtureId':
      return row.fixtureId ?? null
    case 'competition':
      return row.competition ?? null
    case 'active':
      return market.suspended ? 1 : 0
    case 'player':
      return row.player.name
    case 'team':
      return row.player.teamBadge
    case 'market':
      return row.marketLabel
    case 'strength':
      return strength
    case 'stats':
      return market.statsCount
    case 'ourPrice':
      return calculatePriceFromStrength(
        getEffectiveStrength(strength, strengthMode, maxStrengthInMatch),
      )
    case 'primaryPrice':
      return market.primaryPrice
    case 'bookmaker':
      return market.bookmaker
    case 'avgPrice':
      return market.averagePrice
    case 'ourLine':
      return market.ourLine
    case 'primaryLine':
      return market.primaryLine
  }
}

export function PlayerListTable({
  rows,
  proposals,
  strengthMode,
  maxStrengthInMatch,
  showFixtureColumns = false,
  getCellHandlers,
  getMarketSuspensionProps,
}: PlayerListTableProps) {
  const [sortKey, setSortKey] = useState<PlayerSortKey>(
    showFixtureColumns ? 'fixtureId' : 'player',
  )
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc')

  const listColumns = showFixtureColumns
    ? [...FIXTURE_LIST_COLUMNS, ...BASE_LIST_COLUMNS]
    : BASE_LIST_COLUMNS

  const handleSort = (key: PlayerSortKey) => {
    const next = nextSortState(sortKey, sortDirection, key)
    setSortKey(next.key)
    setSortDirection(next.direction)
  }

  const sortedRows = useMemo(() => {
    return [...rows].sort((left, right) => {
      const primary = compareSortValues(
        sortValueForRow(
          left,
          sortKey,
          proposals,
          strengthMode,
          maxStrengthInMatch,
        ),
        sortValueForRow(
          right,
          sortKey,
          proposals,
          strengthMode,
          maxStrengthInMatch,
        ),
        sortDirection,
      )
      if (primary !== 0) return primary

      return (
        left.player.name.localeCompare(right.player.name) ||
        left.marketLabel.localeCompare(right.marketLabel) ||
        left.cellKey.localeCompare(right.cellKey)
      )
    })
  }, [rows, proposals, strengthMode, maxStrengthInMatch, sortKey, sortDirection])

  return (
    <div className="w-full max-w-full overflow-x-auto rounded-xl border border-app-border bg-app-surface">
      <table
        className={`w-full table-fixed border-collapse text-left ${TABLE_BODY_CLASS} ${
          showFixtureColumns ? 'min-w-[72rem]' : ''
        }`}
      >
        <colgroup>
          {listColumns.map((column) => (
            <col key={column.key} style={{ width: column.width }} />
          ))}
        </colgroup>
        <thead>
          <tr className="bg-app-muted">
            {listColumns.map((column) =>
              column.sortable ? (
                <SortableTableHeader
                  key={column.key}
                  label={column.label}
                  columnKey={column.key}
                  activeKey={sortKey}
                  direction={sortDirection}
                  onSort={handleSort}
                  className={`sticky top-0 z-10 ${TABLE_HEAD_CELL_CLASS}`}
                  srOnly={!column.label}
                />
              ) : (
                <th
                  key={column.key}
                  className={`sticky top-0 z-10 ${TABLE_HEAD_CELL_CLASS}`}
                >
                  {column.label ? (
                    <TruncatedText className="block">{column.label}</TruncatedText>
                  ) : (
                    <span className="sr-only">Active</span>
                  )}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {sortedRows.length === 0 ? (
            <tr>
              <td
                colSpan={listColumns.length}
                className="border border-app-border px-4 py-12 text-center text-sm text-app-text-muted"
              >
                No cells match the current filters.
              </td>
            </tr>
          ) : (
            sortedRows.map(
              ({ player, marketKey, marketLabel, cellKey, fixtureId, competition }) => {
                const market = player.markets[marketKey]
                const suspensionProps = getMarketSuspensionProps(
                  marketKey,
                  market.suspended,
                )

                return (
                  <MarketListRow
                    key={cellKey}
                    player={player}
                    marketKey={marketKey}
                    marketLabel={marketLabel}
                    cellKey={cellKey}
                    fixtureId={fixtureId}
                    competition={competition}
                    showFixtureColumns={showFixtureColumns}
                    proposedStrength={proposals[cellKey]?.strength ?? null}
                    strengthMode={strengthMode}
                    maxStrengthInMatch={maxStrengthInMatch}
                    mainSectionLocked={suspensionProps.mainSectionLocked}
                    effectivelySuspended={suspensionProps.effectivelySuspended}
                    handlers={getCellHandlers(player.id, marketKey, cellKey)}
                  />
                )
              },
            )
          )}
        </tbody>
      </table>
    </div>
  )
}
