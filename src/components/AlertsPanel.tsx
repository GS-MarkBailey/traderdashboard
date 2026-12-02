import {
  useCallback,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'
import type {
  MainMarketSectionId,
  MainMarketSettings,
  MarketKey,
  Player,
  StrengthMode,
} from '../types/trading'
import { MARKET_COLUMNS } from '../types/trading'
import type { TradingTier } from '../lib/tradingTier'
import {
  buildAlertsSnapshot,
  buildMainMarketAlertIssues,
  buildPlayerAlertRows,
  withResolvedAlertsRemoved,
  type AlertKind,
  type AlertSource,
  type AlertsSnapshot,
  type MainMarketAlertBundle,
} from '../lib/alerts'
import type { FilteredCellRow } from '../lib/cellFilters'
import {
  buildAttentionCellKeys,
  findNextAttentionCellKey,
  findNextCellKey,
  focusStrengthInput,
} from '../lib/cellNavigation'
import { getCellHealthStatus, getMaxStrengthInMatch } from '../lib/marketHealth'
import {
  applyProposalsToPlayers,
  mergePendingProposal,
  parseProposalKey,
  proposalKey,
  type ProposalMap,
  type ProposalSummary,
} from '../lib/proposals'
import {
  calculatePriceFromStrength,
  formatPrice,
  getEffectiveStrength,
  strengthChangesPrice,
} from '../lib/pricing'
import {
  getMainSectionForPlayerMarket,
  getMainSectionStatusForPlayerMarket,
  isMainSectionLocked,
  isPlayerMarketEffectivelySuspended,
  syncMainSectionStrengthsFromPlayerMarket,
} from '../lib/mainMarketPlayerSync'
import { TABLE_MICRO_META_CLASS } from '../lib/tableTypography'
import { CombinedAlertsTable } from './CombinedAlertsTable'
import { MainMarketIssuesPanel } from './MainMarketIssuesPanel'
import { PlayerListTable } from './PlayerListTable'
import { ProposalsPopover } from './ProposalsPopover'

interface CellHandlers {
  onProposeStrength: (strength: number) => void
  onSubmitProposals: (strength: number) => void
  onNavigateToNextAttention: (pendingStrength?: number) => void
  onSuspendedChange: (suspended: boolean) => void
}

interface AlertsPanelProps {
  players?: Player[]
  setPlayers?: Dispatch<SetStateAction<Player[]>>
  proposals?: ProposalMap
  setProposals?: Dispatch<SetStateAction<ProposalMap>>
  setMainMarkets?: Dispatch<SetStateAction<MainMarketSettings>>
  strengthMode?: StrengthMode
  mainMarkets?: MainMarketSettings
  tier: TradingTier
  snapshot?: AlertsSnapshot
  mainMarketBundles?: MainMarketAlertBundle[]
  playerIssueRows?: FilteredCellRow[]
  showFixtureColumns?: boolean
  description?: string
  getCellHandlers?: (
    playerId: string,
    marketKey: MarketKey,
    cellKey: string,
  ) => CellHandlers
  getMarketSuspensionProps?: (
    marketKey: MarketKey,
    marketSuspended: boolean,
  ) => {
    mainSectionLocked: boolean
    effectivelySuspended: boolean
  }
  onApplyMainMarketSectionStrength?: (
    sectionId: MainMarketSectionId,
    slotIndex: number,
    strength: number,
    fixtureId?: string,
  ) => void
  proposalSummaries?: ProposalSummary[]
  onConfirmAllProposals?: () => void
  onRejectAllProposals?: () => void
  onRejectProposal?: (key: string) => void
}

type SourceFilter = 'all' | AlertSource
type KindFilter = 'all' | AlertKind

const SOURCE_FILTERS: { value: SourceFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'main', label: 'Main markets' },
  { value: 'player', label: 'Player markets' },
]

const KIND_FILTERS: { value: KindFilter; label: string }[] = [
  { value: 'all', label: 'All types' },
  { value: 'unpriced', label: 'Unpriced' },
  { value: 'price', label: 'Price drift' },
  { value: 'line', label: 'Line' },
  { value: 'multiple', label: 'Price + Line' },
  { value: 'suspended', label: 'Suspended' },
]

const STATUS_BANNER = {
  healthy: {
    label: 'Healthy',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  },
  attention: {
    label: 'Needs attention',
    className: 'border-amber-200 bg-amber-50 text-app-issue-amber-text',
  },
  critical: {
    label: 'Critical',
    className: 'border-red-200 bg-red-50 text-app-issue-price-text',
  },
} as const

function FilterChip({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean
  label: string
  count?: number
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
        active
          ? 'border-app-text bg-app-text text-app-surface'
          : 'border-app-border bg-app-surface text-app-text-secondary hover:border-app-input-border hover:text-app-text'
      }`}
    >
      {label}
      {count !== undefined ? (
        <span
          className={`tabular-nums ${
            active ? 'text-app-surface/80' : 'text-app-text-muted'
          }`}
        >
          {count}
        </span>
      ) : null}
    </button>
  )
}

function rowMatchesKind(
  row: FilteredCellRow,
  kindFilter: KindFilter,
  proposals: ProposalMap,
  strengthMode: StrengthMode,
  maxStrengthInMatch: number,
): boolean {
  if (kindFilter === 'all') return true

  const market = row.player.markets[row.marketKey]
  const strength =
    proposals[proposalKey(row.player.id, row.marketKey)]?.strength ?? market.strength
  const ourPrice = calculatePriceFromStrength(
    getEffectiveStrength(strength, strengthMode, maxStrengthInMatch),
  )
  return getCellHealthStatus(market, ourPrice) === kindFilter
}

export function AlertsPanel({
  players = [],
  setPlayers,
  proposals = {},
  setProposals,
  setMainMarkets,
  strengthMode = 'absolute',
  mainMarkets,
  tier,
  snapshot: snapshotProp,
  mainMarketBundles: mainMarketBundlesProp,
  playerIssueRows: playerIssueRowsProp,
  showFixtureColumns = false,
  description = 'Aggregated main market and player market issues — edit strengths inline to resolve',
  getCellHandlers: getCellHandlersProp,
  getMarketSuspensionProps: getMarketSuspensionPropsProp,
  onApplyMainMarketSectionStrength: onApplyMainMarketSectionStrengthProp,
  proposalSummaries: proposalSummariesProp,
  onConfirmAllProposals,
  onRejectAllProposals,
  onRejectProposal,
}: AlertsPanelProps) {
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all')
  const [kindFilter, setKindFilter] = useState<KindFilter>('all')
  const [resolvedIds, setResolvedIds] = useState<Set<string>>(() => new Set())

  const maxStrengthInMatch = useMemo(
    () => getMaxStrengthInMatch(players, proposals),
    [players, proposals],
  )

  const rawSnapshot = useMemo(() => {
    if (snapshotProp) return snapshotProp
    if (!mainMarkets) {
      return {
        total: 0,
        mainCount: 0,
        playerCount: 0,
        byKind: {
          unpriced: 0,
          price: 0,
          line: 0,
          multiple: 0,
          suspended: 0,
        },
        alerts: [],
        overallStatus: 'healthy' as const,
      }
    }

    return buildAlertsSnapshot(
      players,
      proposals,
      strengthMode,
      maxStrengthInMatch,
      mainMarkets,
      tier,
    )
  }, [
    snapshotProp,
    players,
    proposals,
    strengthMode,
    maxStrengthInMatch,
    mainMarkets,
    tier,
  ])

  const snapshot = useMemo(
    () => withResolvedAlertsRemoved(rawSnapshot, resolvedIds),
    [rawSnapshot, resolvedIds],
  )

  const resolvedCount = useMemo(() => {
    let count = 0
    for (const alert of rawSnapshot.alerts) {
      if (resolvedIds.has(alert.id)) count += 1
    }
    return count
  }, [rawSnapshot.alerts, resolvedIds])

  const filteredPlayerIssueRows = useMemo(() => {
    const rows =
      playerIssueRowsProp ??
      buildPlayerAlertRows(players, proposals, strengthMode, maxStrengthInMatch, {
        kindFilter: 'all',
      })

    return rows.filter((row) =>
      rowMatchesKind(row, kindFilter, proposals, strengthMode, maxStrengthInMatch),
    )
  }, [
    playerIssueRowsProp,
    players,
    proposals,
    strengthMode,
    maxStrengthInMatch,
    kindFilter,
  ])

  const mainMarketBundles = useMemo((): MainMarketAlertBundle[] => {
    if (mainMarketBundlesProp) return mainMarketBundlesProp
    if (!mainMarkets) return []
    return [
      {
        fixtureId: '',
        fixtureLabel: '',
        competition: '',
        settings: mainMarkets,
      },
    ]
  }, [mainMarketBundlesProp, mainMarkets])

  const mainKindFilter: AlertKind | 'all' =
    kindFilter === 'line' || kindFilter === 'multiple' ? 'all' : kindFilter

  const filteredMainAlertIssues = useMemo(() => {
    if (sourceFilter === 'player') return []
    if (
      kindFilter === 'line' ||
      kindFilter === 'multiple'
    ) {
      return []
    }
    return buildMainMarketAlertIssues(
      mainMarketBundles,
      tier,
      mainKindFilter,
    )
  }, [mainMarketBundles, tier, mainKindFilter, sourceFilter, kindFilter])

  const combinedPlayerRows = useMemo(() => {
    if (sourceFilter === 'main') return []
    return filteredPlayerIssueRows
  }, [sourceFilter, filteredPlayerIssueRows])

  const orderedCellKeys = useMemo(
    () => filteredPlayerIssueRows.map((row) => row.cellKey),
    [filteredPlayerIssueRows],
  )

  const localProposeStrength = useCallback(
    (playerId: string, marketKey: MarketKey, strength: number) => {
      if (!setProposals) return
      const player = players.find((entry) => entry.id === playerId)
      const committedStrength = player?.markets[marketKey].strength ?? 0
      const key = proposalKey(playerId, marketKey)

      setProposals((current) => {
        const hasPriceChange = strengthChangesPrice(
          committedStrength,
          strength,
          strengthMode,
          maxStrengthInMatch,
        )

        if (!hasPriceChange) {
          if (!(key in current)) return current
          const { [key]: _, ...rest } = current
          return rest
        }

        return { ...current, [key]: { strength } }
      })
    },
    [players, strengthMode, maxStrengthInMatch, setProposals],
  )

  const localSubmitAllProposals = useCallback(
    (pending?: { playerId: string; marketKey: MarketKey; strength: number }) => {
      if (!setProposals || !setPlayers) return

      setProposals((currentProposals) => {
        setPlayers((currentPlayers) => {
          const toApply = mergePendingProposal(
            currentProposals,
            pending,
            currentPlayers,
            strengthMode,
            maxStrengthInMatch,
          )

          if (Object.keys(toApply).length === 0) {
            return currentPlayers
          }

          const nextPlayers = applyProposalsToPlayers(currentPlayers, toApply)

          if (setMainMarkets) {
            setMainMarkets((currentMain) => {
              let nextMain = currentMain
              for (const key of Object.keys(toApply)) {
                const { marketKey } = parseProposalKey(key)
                nextMain = syncMainSectionStrengthsFromPlayerMarket(
                  nextMain,
                  nextPlayers,
                  marketKey,
                )
              }
              return nextMain
            })
          }

          return nextPlayers
        })

        return {}
      })
    },
    [setProposals, setPlayers, setMainMarkets, strengthMode, maxStrengthInMatch],
  )

  const localNavigateToNextAttention = useCallback(
    (
      currentKey: string,
      pending?: { playerId: string; marketKey: MarketKey; strength: number },
    ) => {
      const visiblePlayers = [
        ...new Map(
          filteredPlayerIssueRows.map((row) => [row.player.id, row.player]),
        ).values(),
      ]

      const attentionKeys = buildAttentionCellKeys(
        visiblePlayers,
        new Set(
          Object.keys(
            mergePendingProposal(
              proposals,
              pending,
              visiblePlayers,
              strengthMode,
              maxStrengthInMatch,
            ),
          ),
        ),
        strengthMode,
        maxStrengthInMatch,
      )

      const visibleAttentionKeys = new Set(
        [...attentionKeys].filter((key) => orderedCellKeys.includes(key)),
      )

      const nextKey = findNextAttentionCellKey(
        orderedCellKeys,
        visibleAttentionKeys,
        currentKey,
      )
      if (nextKey) {
        requestAnimationFrame(() => focusStrengthInput(nextKey))
      }
    },
    [
      filteredPlayerIssueRows,
      orderedCellKeys,
      proposals,
      strengthMode,
      maxStrengthInMatch,
    ],
  )

  const localHandleSuspendedChange = useCallback(
    (playerId: string, marketKey: MarketKey, suspended: boolean) => {
      if (!setPlayers) return

      if (mainMarkets) {
        const sectionId = getMainSectionForPlayerMarket(marketKey)
        if (sectionId) {
          const sectionStatus = mainMarkets.sectionStatus[sectionId] ?? 'trading'
          if (isMainSectionLocked(sectionStatus)) return
        }
      }

      setPlayers((currentPlayers) =>
        currentPlayers.map((player) => {
          if (player.id !== playerId) return player
          return {
            ...player,
            markets: {
              ...player.markets,
              [marketKey]: {
                ...player.markets[marketKey],
                suspended,
              },
            },
          }
        }),
      )
    },
    [setPlayers, mainMarkets],
  )

  const getCellHandlers = useCallback(
    (playerId: string, marketKey: MarketKey, cellKey: string): CellHandlers => {
      if (getCellHandlersProp) {
        return getCellHandlersProp(playerId, marketKey, cellKey)
      }

      return {
        onProposeStrength: (strength) =>
          localProposeStrength(playerId, marketKey, strength),
        onSubmitProposals: (strength) => {
          localSubmitAllProposals({ playerId, marketKey, strength })
          const nextKey = findNextCellKey(orderedCellKeys, cellKey)
          if (nextKey) {
            requestAnimationFrame(() => focusStrengthInput(nextKey))
          }
        },
        onNavigateToNextAttention: (pendingStrength) =>
          localNavigateToNextAttention(
            cellKey,
            pendingStrength === undefined
              ? undefined
              : { playerId, marketKey, strength: pendingStrength },
          ),
        onSuspendedChange: (suspended) =>
          localHandleSuspendedChange(playerId, marketKey, suspended),
      }
    },
    [
      getCellHandlersProp,
      localProposeStrength,
      localSubmitAllProposals,
      orderedCellKeys,
      localNavigateToNextAttention,
      localHandleSuspendedChange,
    ],
  )

  const getMarketSuspensionProps = useCallback(
    (marketKey: MarketKey, marketSuspended: boolean) => {
      if (getMarketSuspensionPropsProp) {
        return getMarketSuspensionPropsProp(marketKey, marketSuspended)
      }

      if (!mainMarkets) {
        return {
          mainSectionLocked: false,
          effectivelySuspended: marketSuspended,
        }
      }

      const sectionStatus = getMainSectionStatusForPlayerMarket(mainMarkets, marketKey)
      return {
        mainSectionLocked: isMainSectionLocked(sectionStatus),
        effectivelySuspended: isPlayerMarketEffectivelySuspended(
          marketSuspended,
          sectionStatus,
        ),
      }
    },
    [getMarketSuspensionPropsProp, mainMarkets],
  )

  const proposalSummaries = useMemo((): ProposalSummary[] => {
    if (proposalSummariesProp) return proposalSummariesProp

    const playerById = new Map(players.map((player) => [player.id, player]))
    const marketLabelByKey = new Map(
      MARKET_COLUMNS.map((column) => [column.key, column.label]),
    )
    const summaries: ProposalSummary[] = []

    for (const [key, proposal] of Object.entries(proposals)) {
      const { playerId, marketKey } = parseProposalKey(key)
      const player = playerById.get(playerId)
      if (!player) continue

      const market = player.markets[marketKey]
      summaries.push({
        key,
        playerId,
        playerName: player.name,
        teamBadge: player.teamBadge,
        marketKey,
        marketLabel: marketLabelByKey.get(marketKey) ?? marketKey,
        committedStrength: market.strength,
        proposedStrength: proposal.strength,
        committedPrice: formatPrice(
          calculatePriceFromStrength(
            getEffectiveStrength(market.strength, strengthMode, maxStrengthInMatch),
          ),
        ),
        proposedPrice: formatPrice(
          calculatePriceFromStrength(
            getEffectiveStrength(proposal.strength, strengthMode, maxStrengthInMatch),
          ),
        ),
      })
    }

    return summaries.sort((left, right) =>
      left.playerName.localeCompare(right.playerName),
    )
  }, [
    proposalSummariesProp,
    players,
    proposals,
    strengthMode,
    maxStrengthInMatch,
  ])

  const canEditPlayers =
    Boolean(getCellHandlersProp) || Boolean(setPlayers && setProposals)
  const canEditMain = Boolean(onApplyMainMarketSectionStrengthProp)

  const showPlayerSection = sourceFilter !== 'main'
  const showMainSection =
    sourceFilter !== 'player' &&
    (kindFilter === 'all' ||
      kindFilter === 'unpriced' ||
      kindFilter === 'price' ||
      kindFilter === 'suspended')

  const banner = STATUS_BANNER[snapshot.overallStatus]

  const confirmAll =
    onConfirmAllProposals ??
    (setPlayers && setProposals ? () => localSubmitAllProposals() : undefined)
  const rejectAll =
    onRejectAllProposals ??
    (setProposals ? () => setProposals({}) : undefined)
  const rejectOne =
    onRejectProposal ??
    (setProposals
      ? (key: string) =>
          setProposals((current) => {
            if (!(key in current)) return current
            const { [key]: _, ...rest } = current
            return rest
          })
      : undefined)

  const showProposals =
    proposalSummaries.length > 0 && confirmAll && rejectAll && rejectOne

  return (
    <div className="min-w-0 w-full bg-app-surface">
      <div className="border-b border-app-border px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[13px] font-semibold text-app-text">Alerts</h2>
            <p className={`mt-1 ${TABLE_MICRO_META_CLASS}`}>{description}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {showProposals ? (
              <ProposalsPopover
                proposals={proposalSummaries}
                disabled={false}
                visible
                onConfirmAll={confirmAll}
                onRejectAll={rejectAll}
                onRejectOne={rejectOne}
              />
            ) : null}
            {resolvedCount > 0 ? (
              <button
                type="button"
                onClick={() => setResolvedIds(new Set())}
                className="inline-flex items-center rounded-md border border-app-border bg-app-surface px-2.5 py-1 text-[11px] font-medium text-app-text-secondary transition-colors hover:border-app-input-border hover:text-app-text"
              >
                Restore {resolvedCount.toLocaleString()} dismissed
              </button>
            ) : null}
            <span
              className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-medium ${banner.className}`}
            >
              {banner.label}
            </span>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg border border-app-border bg-app-muted px-3 py-2">
            <p className="text-[10px] font-medium uppercase tracking-wide text-app-text-muted">
              Total
            </p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-app-text">
              {snapshot.total}
            </p>
          </div>
          <div className="rounded-lg border border-app-border bg-app-muted px-3 py-2">
            <p className="text-[10px] font-medium uppercase tracking-wide text-app-text-muted">
              Main markets
            </p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-app-text">
              {snapshot.mainCount}
            </p>
          </div>
          <div className="rounded-lg border border-app-border bg-app-muted px-3 py-2">
            <p className="text-[10px] font-medium uppercase tracking-wide text-app-text-muted">
              Player markets
            </p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-app-text">
              {snapshot.playerCount}
            </p>
          </div>
          <div className="rounded-lg border border-app-border bg-app-muted px-3 py-2">
            <p className="text-[10px] font-medium uppercase tracking-wide text-app-text-muted">
              Player rows
            </p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-app-text">
              {showPlayerSection ? filteredPlayerIssueRows.length : 0}
            </p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {SOURCE_FILTERS.map((filter) => (
            <FilterChip
              key={filter.value}
              active={sourceFilter === filter.value}
              label={filter.label}
              count={
                filter.value === 'all'
                  ? snapshot.total
                  : filter.value === 'main'
                    ? snapshot.mainCount
                    : snapshot.playerCount
              }
              onClick={() => setSourceFilter(filter.value)}
            />
          ))}
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          {KIND_FILTERS.map((filter) => {
            const count =
              filter.value === 'all'
                ? snapshot.total
                : snapshot.byKind[filter.value]
            if (filter.value !== 'all' && count === 0) return null

            return (
              <FilterChip
                key={filter.value}
                active={kindFilter === filter.value}
                label={filter.label}
                count={count}
                onClick={() => setKindFilter(filter.value)}
              />
            )
          })}
        </div>
      </div>

      {snapshot.total === 0 ? (
        <div className="px-4 py-12 text-center text-sm text-app-text-muted sm:px-6">
          {resolvedCount > 0
            ? 'All alerts dismissed.'
            : 'No open alerts — main and player markets look healthy.'}
        </div>
      ) : (
        <div className="flex flex-col gap-6 p-4 sm:px-6 sm:pb-6">
          {(canEditPlayers || canEditMain) &&
          (combinedPlayerRows.length > 0 || filteredMainAlertIssues.length > 0 || sourceFilter === 'all') ? (
            <section className="min-w-0 w-full">
              <div className="mb-3">
                <h3 className="text-[13px] font-semibold text-app-text">
                  All issues
                </h3>
                <p className={`mt-1 ${TABLE_MICRO_META_CLASS}`}>
                  Combined main and player market issues. Main market strength
                  shows every section parameter (multiple lines/slots).
                </p>
              </div>
              <CombinedAlertsTable
                playerRows={combinedPlayerRows}
                mainIssues={filteredMainAlertIssues}
                proposals={proposals}
                strengthMode={strengthMode}
                maxStrengthInMatch={maxStrengthInMatch}
                showFixtureColumns={showFixtureColumns}
                getCellHandlers={getCellHandlers}
                getMarketSuspensionProps={getMarketSuspensionProps}
                onApplyMainStrength={onApplyMainMarketSectionStrengthProp}
              />
            </section>
          ) : null}

          {showPlayerSection ? (
            <section className="min-w-0 w-full">
              <div className="mb-3">
                <h3 className="text-[13px] font-semibold text-app-text">
                  Player market issues
                </h3>
                <p className={`mt-1 ${TABLE_MICRO_META_CLASS}`}>
                  {filteredPlayerIssueRows.length === 0
                    ? 'No player market issues match the current filters.'
                    : `${filteredPlayerIssueRows.length} issue row${filteredPlayerIssueRows.length === 1 ? '' : 's'} — same controls as Player Props`}
                </p>
              </div>
              {canEditPlayers ? (
                <PlayerListTable
                  rows={filteredPlayerIssueRows}
                  proposals={proposals}
                  strengthMode={strengthMode}
                  maxStrengthInMatch={maxStrengthInMatch}
                  showFixtureColumns={showFixtureColumns}
                  getCellHandlers={getCellHandlers}
                  getMarketSuspensionProps={getMarketSuspensionProps}
                />
              ) : (
                <div className="rounded-xl border border-dashed border-app-input-border px-4 py-8 text-center text-sm text-app-text-muted">
                  Player editing is unavailable in this view.
                </div>
              )}
            </section>
          ) : null}

          {showMainSection ? (
            canEditMain ? (
              <MainMarketIssuesPanel
                bundles={mainMarketBundles}
                tier={tier}
                kindFilter={mainKindFilter}
                embedded
                title="Main market issues"
                onApplySectionStrength={onApplyMainMarketSectionStrengthProp!}
              />
            ) : (
              <section className="min-w-0 w-full">
                <div className="mb-3">
                  <h3 className="text-[13px] font-semibold text-app-text">
                    Main market issues
                  </h3>
                </div>
                <div className="rounded-xl border border-dashed border-app-input-border px-4 py-8 text-center text-sm text-app-text-muted">
                  Main market editing is unavailable in this view.
                </div>
              </section>
            )
          ) : null}
        </div>
      )}
    </div>
  )
}
