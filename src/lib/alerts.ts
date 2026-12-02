import type {
  MainMarketSettings,
  Player,
  StrengthMode,
} from '../types/trading'
import type { TradingFixtureBundle } from './cellFilters'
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
  type CellHealthIssue,
  type CellHealthStatus,
} from './marketHealth'
import type { ProposalMap } from './proposals'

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
  proposals: ProposalMap,
  strengthMode: StrengthMode,
  maxStrengthInMatch: number,
  mainMarkets: MainMarketSettings,
  tier: TradingTier,
): AlertsSnapshot {
  const alerts: AggregatedAlert[] = []

  if (shouldShowPlayerMarketsForTier(tier) && players.length > 0) {
    const playerSnapshot = buildMarketHealthSnapshot(
      players,
      proposals,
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
