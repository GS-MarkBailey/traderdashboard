import { useClearOnScroll } from '../hooks/useClearOnScroll'
import { useCallback, useState, type MouseEvent } from 'react'

interface GeniusSportsMarkProps {
  size?: 'xs' | 'sm' | 'md'
  showTooltip?: boolean
}

interface TooltipAnchor {
  x: number
  y: number
}

function markClass(size: 'xs' | 'sm' | 'md') {
  if (size === 'xs') return 'h-[11px] w-[11px]'
  if (size === 'md') return 'h-[24px] w-[24px]'
  return 'h-[14px] w-[14px]'
}

export function GeniusSportsMark({
  size = 'sm',
  showTooltip = true,
}: GeniusSportsMarkProps) {
  const [anchor, setAnchor] = useState<TooltipAnchor | null>(null)

  const clearAnchor = useCallback(() => {
    setAnchor(null)
  }, [])

  useClearOnScroll(clearAnchor, anchor !== null)

  const showPopover = (event: MouseEvent<HTMLSpanElement>) => {
    if (!showTooltip) return
    const rect = event.currentTarget.getBoundingClientRect()
    setAnchor({
      x: rect.left + rect.width / 2,
      y: rect.bottom,
    })
  }

  return (
    <>
      <span
        className="relative inline-flex shrink-0 align-middle"
        onMouseEnter={showPopover}
        onMouseLeave={clearAnchor}
      >
        <img
          src="/genius-sports-mark.png"
          alt="Genius Sports"
          title="Genius Sports"
          className={`${markClass(size)} shrink-0 object-contain dark:hidden`}
        />
        <img
          src="/genius-sports-mark-white.png"
          alt=""
          aria-hidden
          title="Genius Sports"
          className={`${markClass(size)} hidden shrink-0 object-contain dark:block`}
        />
      </span>

      {anchor ? (
        <div
          className="pointer-events-none fixed z-[100] -translate-x-1/2 whitespace-nowrap"
          style={{
            left: anchor.x,
            top: anchor.y + 6,
            transform: 'translateX(-50%)',
          }}
        >
          <span className="rounded-lg border border-app-border bg-app-surface px-2.5 py-1.5 text-[11px] font-medium text-app-text-secondary shadow-lg">
            Genius Sports
          </span>
        </div>
      ) : null}
    </>
  )
}
