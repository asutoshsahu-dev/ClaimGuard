import { useState, type ReactNode, type UIEvent } from 'react'

/**
 * Lightweight fixed-row virtual scroller for large lists (activates cleanly above threshold).
 */
export function VirtualList<T>({
  items,
  rowHeight,
  containerHeight = 560,
  overscan = 6,
  renderRow,
  getKey,
  className = '',
}: {
  items: T[]
  rowHeight: number
  containerHeight?: number
  overscan?: number
  renderRow: (item: T, index: number) => ReactNode
  getKey: (item: T, index: number) => string
  className?: string
}) {
  const [scrollTop, setScrollTop] = useState(0)

  if (items.length <= 40) {
    return (
      <div className={className}>
        {items.map((item, idx) => (
          <div key={getKey(item, idx)}>{renderRow(item, idx)}</div>
        ))}
      </div>
    )
  }

  const totalHeight = items.length * rowHeight
  const startIdx = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan)
  const visibleCount = Math.ceil(containerHeight / rowHeight) + overscan * 2
  const endIdx = Math.min(items.length, startIdx + visibleCount)

  const handleScroll = (e: UIEvent<HTMLDivElement>) => {
    setScrollTop(e.currentTarget.scrollTop)
  }

  return (
    <div
      onScroll={handleScroll}
      style={{ maxHeight: containerHeight, overflowY: 'auto' }}
      className={className}
    >
      <div style={{ height: totalHeight, position: 'relative' }}>
        <div
          style={{
            position: 'absolute',
            top: startIdx * rowHeight,
            left: 0,
            right: 0,
          }}
        >
          {items.slice(startIdx, endIdx).map((item, offset) => {
            const idx = startIdx + offset
            return (
              <div key={getKey(item, idx)} style={{ height: rowHeight }}>
                {renderRow(item, idx)}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
