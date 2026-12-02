import { useCallback, useMemo, useState } from 'react'
import type { MainMarketSettings, Player, StrengthMode } from '../types/trading'
import type { TradingTier } from '../lib/tradingTier'
import {
  buildAlertsSnapshot,
  withResolvedAlertsRemoved,
  type AlertKind,
  type AlertSource,
  type AggregatedAlert,
  type AlertsSnapshot,
} from '../lib/alerts'
import { getMaxStrengthInMatch } from '../lib/marketHealth'
import type { ProposalMap } from '../lib/proposals'
import {
  TABLE_BODY_CLASS,
  TABLE_CELL_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_MICRO_META_CLASS,
} from '../lib/tableTypography'
import { TruncatedText } from './TruncatedText'

interface AlertsPanelProps {
  players?: Player[]
  proposals?: ProposalMap
  strengthMode?: StrengthMode
  mainMarkets?: MainMarketSettings
  tier: TradingTier
  snapshot?: AlertsSnapshot
  description?: string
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

const SOURCE_BADGE: Record<AlertSource, { label: string; className: string }> = {
  main: {
    label: 'Main',
    className: 'bg-app-subtle text-app-text-secondary',
  },
  player: {
    label: 'Player',
    className: 'bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200',
  },
}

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

function AlertRow({
  alert,
  showFixture,
  onResolve,
}: {
  alert: AggregatedAlert
  showFixture: boolean
  onResolve: (id: string) => void
}) {
  const kindBadge = KIND_BADGE[alert.kind]
  const sourceBadge = SOURCE_BADGE[alert.source]

  return (
    <tr className="border-t border-app-border hover:bg-app-muted">
      <td className={TABLE_CELL_CLASS}>
        <span
          className={`inline-flex rounded px-2 py-0.5 text-[10px] font-medium ${sourceBadge.className}`}
        >
          {sourceBadge.label}
        </span>
      </td>
      {showFixture ? (
        <td className={`${TABLE_CELL_CLASS} text-app-text-secondary`}>
          <div className="min-w-0">
            <TruncatedText className="block font-medium text-app-text">
              {alert.fixtureLabel ?? '—'}
            </TruncatedText>
            {alert.competition ? (
              <TruncatedText className="mt-0.5 block text-app-text-muted">
                {alert.competition}
              </TruncatedText>
            ) : null}
          </div>
        </td>
      ) : null}
      <td className={TABLE_CELL_CLASS}>
        <div className="flex min-w-0 items-center gap-1.5">
          {alert.teamBadge ? (
            <span
              className={`inline-flex shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${
                alert.team === 'home'
                  ? 'bg-red-100 text-app-issue-red-text'
                  : 'bg-blue-100 text-blue-800'
              }`}
            >
              {alert.teamBadge}
            </span>
          ) : null}
          <TruncatedText className="font-medium text-app-text">
            {alert.title}
          </TruncatedText>
        </div>
      </td>
      <td className={`${TABLE_CELL_CLASS} text-app-text-secondary`}>
        <TruncatedText className="block">{alert.subtitle}</TruncatedText>
      </td>
      <td className={TABLE_CELL_CLASS}>
        <span
          className={`inline-flex rounded px-2 py-0.5 text-[10px] font-medium ${kindBadge.className}`}
        >
          {kindBadge.label}
        </span>
      </td>
      <td className={`${TABLE_CELL_CLASS} text-app-text-muted`}>
        <TruncatedText className="block">{alert.detail}</TruncatedText>
      </td>
      <td className={`${TABLE_CELL_CLASS} text-right`}>
        <button
          type="button"
          onClick={() => onResolve(alert.id)}
          className="inline-flex items-center rounded-md border border-app-border bg-app-surface px-2.5 py-1 text-[11px] font-medium text-app-text transition-colors hover:border-app-input-border hover:bg-app-muted"
        >
          Resolve
        </button>
      </td>
    </tr>
  )
}

export function AlertsPanel({
  players = [],
  proposals = {},
  strengthMode = 'absolute',
  mainMarkets,
  tier,
  snapshot: snapshotProp,
  description = 'Aggregated main market and player market issues for this fixture',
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

  const showFixture = snapshot.alerts.some((alert) => Boolean(alert.fixtureLabel))

  const filteredAlerts = useMemo(
    () =>
      snapshot.alerts.filter((alert) => {
        if (sourceFilter !== 'all' && alert.source !== sourceFilter) return false
        if (kindFilter !== 'all' && alert.kind !== kindFilter) return false
        return true
      }),
    [snapshot.alerts, sourceFilter, kindFilter],
  )

  const resolveAlert = useCallback((id: string) => {
    setResolvedIds((prev) => {
      if (prev.has(id)) return prev
      const next = new Set(prev)
      next.add(id)
      return next
    })
  }, [])

  const resolveFiltered = useCallback(() => {
    if (filteredAlerts.length === 0) return
    setResolvedIds((prev) => {
      const next = new Set(prev)
      for (const alert of filteredAlerts) next.add(alert.id)
      return next
    })
  }, [filteredAlerts])

  const restoreResolved = useCallback(() => {
    setResolvedIds(new Set())
  }, [])

  const banner = STATUS_BANNER[snapshot.overallStatus]

  return (
    <div className="min-w-0 w-full bg-app-surface">
      <div className="border-b border-app-border px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[13px] font-semibold text-app-text">Alerts</h2>
            <p className={`mt-1 ${TABLE_MICRO_META_CLASS}`}>{description}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {resolvedCount > 0 ? (
              <button
                type="button"
                onClick={restoreResolved}
                className="inline-flex items-center rounded-md border border-app-border bg-app-surface px-2.5 py-1 text-[11px] font-medium text-app-text-secondary transition-colors hover:border-app-input-border hover:text-app-text"
              >
                Restore {resolvedCount.toLocaleString()} resolved
              </button>
            ) : null}
            {filteredAlerts.length > 0 ? (
              <button
                type="button"
                onClick={resolveFiltered}
                className="inline-flex items-center rounded-md border border-app-border bg-app-surface px-2.5 py-1 text-[11px] font-medium text-app-text transition-colors hover:border-app-input-border hover:bg-app-muted"
              >
                Resolve all
                {sourceFilter !== 'all' || kindFilter !== 'all'
                  ? ` (${filteredAlerts.length.toLocaleString()})`
                  : ''}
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
              Showing
            </p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-app-text">
              {filteredAlerts.length}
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

      {filteredAlerts.length === 0 ? (
        <div className="px-4 py-12 text-center text-sm text-app-text-muted sm:px-6">
          {snapshot.total === 0
            ? resolvedCount > 0
              ? 'All alerts resolved.'
              : 'No open alerts — main and player markets look healthy.'
            : 'No alerts match the current filters.'}
        </div>
      ) : (
        <div className="p-4 sm:px-6 sm:pb-6">
          <div className="w-full max-w-full overflow-x-auto rounded-xl border border-app-border bg-app-surface">
            <table
              className={`w-full min-w-[40rem] border-collapse text-left ${TABLE_BODY_CLASS}`}
            >
              <thead>
                <tr className="bg-app-muted">
                  <th className={TABLE_HEAD_CELL_CLASS}>Source</th>
                  {showFixture ? (
                    <th className={TABLE_HEAD_CELL_CLASS}>Fixture</th>
                  ) : null}
                  <th className={TABLE_HEAD_CELL_CLASS}>Item</th>
                  <th className={TABLE_HEAD_CELL_CLASS}>Market</th>
                  <th className={TABLE_HEAD_CELL_CLASS}>Issue</th>
                  <th className={TABLE_HEAD_CELL_CLASS}>Detail</th>
                  <th className={`${TABLE_HEAD_CELL_CLASS} text-right`}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredAlerts.map((alert) => (
                  <AlertRow
                    key={alert.id}
                    alert={alert}
                    showFixture={showFixture}
                    onResolve={resolveAlert}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
