import type {
  MainMarketSettings,
  MarketKey,
  Player,
  StrengthMode,
} from '../types/trading'
import { MARKET_COLUMNS } from '../types/trading'
import {
  type FilteredCellRow,
  type TradingFixtureBundle,
} from './cellFilters'
import type { TradingTier } from './tradingTier'
import {
  isMainSectionVisibleForTier,
  shouldShowPlayerMarketsForTier,
} from './tradingTier'
import {
  buildMainMarketHealthSnapshot,
  type MainMarketColumnIssue,
  type MainMarketColumnStatus,
} from './mainMarketHealth'
import {
  buildMarketHealthSnapshot,
  getCellHealthStatus,
  type CellHealthIssue,
  type CellHealthStatus,
} from './marketHealth'
import {
  calculatePriceFromStrength,
  getEffectiveStrength,
} from './pricing'
import { comparePlayersDefaultOrder } from './playerSort'
import { proposalKey, type ProposalMap } from './proposals'

export interface MainMarketAlertBundle {
  fixtureId: string
  fixtureLabel: string
  competition: string
  settings: MainMarketSettings
}

export type AlertSource = 'main' | 'player'

export type AlertKind =
  | 'unpriced'
  | 'price'
  | 'line'
  | 'multiple'
  | 'suspended'

export interface AggregatedAlert {
  id: string
  source: AlertSource
  kind: AlertKind
  title: string
  subtitle: string
  detail: string
  fixtureLabel?: string
  competition?: string
  teamBadge?: string
  team?: Player['team']
}

export interface AlertsSnapshot {
  total: number
  mainCount: number
  playerCount: number
  byKind: Record<AlertKind, number>
  alerts: AggregatedAlert[]
  overallStatus: 'healthy' | 'attention' | 'critical'
}

const ALERT_KIND_PRIORITY: Record<AlertKind, number> = {
  unpriced: 0,
  multiple: 1,
  price: 2,
  line: 3,
  suspended: 4,
}

function playerKind(status: CellHealthStatus): AlertKind | null {
  switch (status) {
    case 'unpriced':
    case 'price':
    case 'line':
    case 'multiple':
    case 'suspended':
      return status
    default:
      return null
  }
}

function mainKind(status: MainMarketColumnStatus): AlertKind | null {
  switch (status) {
    case 'unpriced':
    case 'price':
    case 'suspended':
      return status
    default:
      return null
  }
}

function fromPlayerIssue(issue: CellHealthIssue): AggregatedAlert | null {
  const kind = playerKind(issue.status)
  if (!kind) return null

  return {
    id: `player:${issue.playerId}:${issue.marketKey}`,
    source: 'player',
    kind,
    title: issue.playerName,
    subtitle: issue.marketLabel,
    detail: issue.detail,
    teamBadge: issue.teamBadge,
    team: issue.team,
  }
}

function fromMainIssue(issue: MainMarketColumnIssue): AggregatedAlert | null {
  const kind = mainKind(issue.status)
  if (!kind) return null

  return {
    id: `main:${issue.marketKey}:${issue.columnIndex}`,
    source: 'main',
    kind,
    title: issue.marketLabel,
    subtitle: `${issue.sectionLabel} · ${issue.columnLabel}`,
    detail: issue.detail,
  }
}

function emptyByKind(): Record<AlertKind, number> {
  return {
    unpriced: 0,
    price: 0,
    line: 0,
    multiple: 0,
    suspended: 0,
  }
}

export function buildAlertsSnapshot(
  players: Player[],
  _proposals: ProposalMap,
  strengthMode: StrengthMode,
  maxStrengthInMatch: number,
  mainMarkets: MainMarketSettings,
  tier: TradingTier,
): AlertsSnapshot {
  const alerts: AggregatedAlert[] = []

  if (shouldShowPlayerMarketsForTier(tier) && players.length > 0) {
    // Committed strengths only — pending proposals must not clear open alerts.
    const playerSnapshot = buildMarketHealthSnapshot(
      players,
      {},
      strengthMode,
      maxStrengthInMatch,
    )

    for (const issue of playerSnapshot.issues) {
      const alert = fromPlayerIssue(issue)
      if (alert) alerts.push(alert)
    }
  }

  const mainSnapshot = buildMainMarketHealthSnapshot(mainMarkets)
  for (const issue of mainSnapshot.issues) {
    if (!isMainSectionVisibleForTier(tier, issue.sectionId)) continue
    const alert = fromMainIssue(issue)
    if (alert) alerts.push(alert)
  }

  alerts.sort(
    (a, b) =>
      ALERT_KIND_PRIORITY[a.kind] - ALERT_KIND_PRIORITY[b.kind] ||
      a.source.localeCompare(b.source) ||
      a.title.localeCompare(b.title) ||
      a.subtitle.localeCompare(b.subtitle),
  )

  const byKind = emptyByKind()
  let mainCount = 0
  let playerCount = 0

  for (const alert of alerts) {
    byKind[alert.kind] += 1
    if (alert.source === 'main') mainCount += 1
    else playerCount += 1
  }

  const total = alerts.length
  let overallStatus: AlertsSnapshot['overallStatus'] = 'healthy'
  if (byKind.unpriced > 0 || total >= 10) {
    overallStatus = 'critical'
  } else if (total > 0) {
    overallStatus = 'attention'
  }

  return {
    total,
    mainCount,
    playerCount,
    byKind,
    alerts,
    overallStatus,
  }
}

/** Alert membership uses committed strength so pending proposals do not hide rows. */
function playerCellKind(
  player: Player,
  marketKey: MarketKey,
  strengthMode: StrengthMode,
  maxStrengthInMatch: number,
): AlertKind | null {
  const market = player.markets[marketKey]
  const ourPrice = calculatePriceFromStrength(
    getEffectiveStrength(market.strength, strengthMode, maxStrengthInMatch),
  )
  return playerKind(getCellHealthStatus(market, ourPrice))
}

export function buildPlayerAlertRows(
  players: Player[],
  _proposals: ProposalMap,
  strengthMode: StrengthMode,
  maxStrengthInMatch: number,
  options?: {
    fixtureId?: string
    fixtureLabel?: string
    competition?: string
    kindFilter?: AlertKind | 'all'
  },
): FilteredCellRow[] {
  const kindFilter = options?.kindFilter ?? 'all'
  const rows: FilteredCellRow[] = []

  for (const player of [...players].sort(comparePlayersDefaultOrder)) {
    for (const column of MARKET_COLUMNS) {
      const kind = playerCellKind(
        player,
        column.key,
        strengthMode,
        maxStrengthInMatch,
      )
      if (!kind) continue
      if (kindFilter !== 'all' && kind !== kindFilter) continue

      rows.push({
        player,
        marketKey: column.key,
        marketLabel: column.label,
        cellKey: proposalKey(player.id, column.key),
        fixtureId: options?.fixtureId,
        fixtureLabel: options?.fixtureLabel,
        competition: options?.competition,
      })
    }
  }

  return rows
}

export function buildTradingPlayerAlertRows(
  bundles: TradingFixtureBundle[],
  proposals: ProposalMap,
  strengthMode: StrengthMode,
  maxStrengthInMatch: number,
  kindFilter: AlertKind | 'all' = 'all',
): FilteredCellRow[] {
  const rows: FilteredCellRow[] = []

  for (const bundle of bundles) {
    rows.push(
      ...buildPlayerAlertRows(
        bundle.players,
        proposals,
        strengthMode,
        maxStrengthInMatch,
        {
          fixtureId: bundle.fixtureId,
          fixtureLabel: `${bundle.fixture.homeTeam} vs ${bundle.fixture.awayTeam}`,
          competition: bundle.competition,
          kindFilter,
        },
      ),
    )
  }

  return rows.sort(
    (left, right) =>
      (left.competition ?? '').localeCompare(right.competition ?? '') ||
      (left.fixtureId ?? '').localeCompare(right.fixtureId ?? '') ||
      comparePlayersDefaultOrder(left.player, right.player) ||
      left.marketLabel.localeCompare(right.marketLabel),
  )
}

export function buildMainMarketAlertBundles(
  bundles: TradingFixtureBundle[],
): MainMarketAlertBundle[] {
  return bundles.map((bundle) => ({
    fixtureId: bundle.fixtureId,
    fixtureLabel: `${bundle.fixture.homeTeam} vs ${bundle.fixture.awayTeam}`,
    competition: bundle.competition,
    settings: bundle.mainMarkets,
  }))
}

export interface MainMarketAlertIssue {
  id: string
  fixtureId?: string
  fixtureLabel?: string
  competition?: string
  sectionId: MainMarketColumnIssue['sectionId']
  sectionLabel: string
  sectionStatus: MainMarketColumnIssue['sectionStatus']
  marketKey: MainMarketColumnIssue['marketKey']
  marketLabel: string
  columnLabel: string
  columnIndex: number
  strengthSlotIndex: number
  strengths: number[]
  kind: AlertKind
  detail: string
  bm0: number | null
  primary: number | null
  bookmaker: MainMarketColumnIssue['bookmaker']
}

function mainIssueMatchesKind(
  status: MainMarketColumnStatus,
  kindFilter: AlertKind | 'all',
): boolean {
  if (kindFilter === 'all') return true
  if (kindFilter === 'line' || kindFilter === 'multiple') return false
  return status === kindFilter
}

export function buildMainMarketAlertIssues(
  bundles: MainMarketAlertBundle[],
  tier: TradingTier,
  kindFilter: AlertKind | 'all' = 'all',
): MainMarketAlertIssue[] {
  const issues: MainMarketAlertIssue[] = []

  for (const bundle of bundles) {
    const snapshot = buildMainMarketHealthSnapshot(bundle.settings)
    for (const issue of snapshot.issues) {
      if (!isMainSectionVisibleForTier(tier, issue.sectionId)) continue
      const kind = mainKind(issue.status)
      if (!kind) continue
      if (!mainIssueMatchesKind(issue.status, kindFilter)) continue

      issues.push({
        id: `${bundle.fixtureId || 'local'}:main:${issue.marketKey}:${issue.columnIndex}`,
        fixtureId: bundle.fixtureId || undefined,
        fixtureLabel: bundle.fixtureLabel || undefined,
        competition: bundle.competition || undefined,
        sectionId: issue.sectionId,
        sectionLabel: issue.sectionLabel,
        sectionStatus: issue.sectionStatus,
        marketKey: issue.marketKey,
        marketLabel: issue.marketLabel,
        columnLabel: issue.columnLabel,
        columnIndex: issue.columnIndex,
        strengthSlotIndex: issue.strengthSlotIndex,
        strengths: bundle.settings.sectionStrengths[issue.sectionId] ?? [],
        kind,
        detail: issue.detail,
        bm0: issue.bm0,
        primary: issue.primary,
        bookmaker: issue.bookmaker,
      })
    }
  }

  return issues
}

export function withResolvedAlertsRemoved(
  snapshot: AlertsSnapshot,
  resolvedIds: ReadonlySet<string>,
): AlertsSnapshot {
  if (resolvedIds.size === 0) return snapshot

  const alerts = snapshot.alerts.filter((alert) => !resolvedIds.has(alert.id))
  if (alerts.length === snapshot.alerts.length) return snapshot

  const byKind = emptyByKind()
  let mainCount = 0
  let playerCount = 0

  for (const alert of alerts) {
    byKind[alert.kind] += 1
    if (alert.source === 'main') mainCount += 1
    else playerCount += 1
  }

  const total = alerts.length
  let overallStatus: AlertsSnapshot['overallStatus'] = 'healthy'
  if (byKind.unpriced > 0 || total >= 10) {
    overallStatus = 'critical'
  } else if (total > 0) {
    overallStatus = 'attention'
  }

  return {
    total,
    mainCount,
    playerCount,
    byKind,
    alerts,
    overallStatus,
  }
}

export function buildTradingAlertsSnapshot(
  bundles: TradingFixtureBundle[],
  proposals: ProposalMap,
  strengthMode: StrengthMode,
  maxStrengthInMatch: number,
  tier: TradingTier,
): AlertsSnapshot {
  const alerts: AggregatedAlert[] = []

  for (const bundle of bundles) {
    const fixtureLabel = `${bundle.fixture.homeTeam} vs ${bundle.fixture.awayTeam}`
    const fixtureSnapshot = buildAlertsSnapshot(
      bundle.players,
      proposals,
      strengthMode,
      maxStrengthInMatch,
      bundle.mainMarkets,
      tier,
    )

    for (const alert of fixtureSnapshot.alerts) {
      alerts.push({
        ...alert,
        id: `${bundle.fixtureId}:${alert.id}`,
        fixtureLabel,
        competition: bundle.competition,
      })
    }
  }

  alerts.sort(
    (a, b) =>
      ALERT_KIND_PRIORITY[a.kind] - ALERT_KIND_PRIORITY[b.kind] ||
      (a.competition ?? '').localeCompare(b.competition ?? '') ||
      (a.fixtureLabel ?? '').localeCompare(b.fixtureLabel ?? '') ||
      a.source.localeCompare(b.source) ||
      a.title.localeCompare(b.title) ||
      a.subtitle.localeCompare(b.subtitle),
  )

  const byKind = emptyByKind()
  let mainCount = 0
  let playerCount = 0

  for (const alert of alerts) {
    byKind[alert.kind] += 1
    if (alert.source === 'main') mainCount += 1
    else playerCount += 1
  }

  const total = alerts.length
  let overallStatus: AlertsSnapshot['overallStatus'] = 'healthy'
  if (byKind.unpriced > 0 || total >= 10) {
    overallStatus = 'critical'
  } else if (total > 0) {
    overallStatus = 'attention'
  }

  return {
    total,
    mainCount,
    playerCount,
    byKind,
    alerts,
    overallStatus,
  }
}
