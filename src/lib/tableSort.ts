export type SortDirection = 'asc' | 'desc'

export function nextSortState<K extends string>(
  currentKey: K | null,
  currentDirection: SortDirection,
  clickedKey: K,
): { key: K; direction: SortDirection } {
  if (currentKey === clickedKey) {
    return {
      key: clickedKey,
      direction: currentDirection === 'asc' ? 'desc' : 'asc',
    }
  }

  return { key: clickedKey, direction: 'asc' }
}

export function compareSortValues(
  left: string | number | null | undefined,
  right: string | number | null | undefined,
  direction: SortDirection,
): number {
  const leftEmpty = left === null || left === undefined || left === ''
  const rightEmpty = right === null || right === undefined || right === ''

  if (leftEmpty && rightEmpty) return 0
  if (leftEmpty) return 1
  if (rightEmpty) return -1

  let result = 0
  if (typeof left === 'number' && typeof right === 'number') {
    result = left - right
  } else {
    result = String(left).localeCompare(String(right), undefined, {
      numeric: true,
      sensitivity: 'base',
    })
  }

  return direction === 'asc' ? result : -result
}
