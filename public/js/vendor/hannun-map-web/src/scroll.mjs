// Rows are measured rectangles in display order. Return the original object.
export function pickSearchScrollRow(rows, list, scroll, horizontal = false) {
  if (!rows.length) return null
  if (horizontal) {
    let best = null, width = 0
    for (const row of rows) {
      if (row.left >= list.right) break
      const visible = Math.min(row.right, list.right) - Math.max(row.left, list.left)
      if (visible > width) {
        best = row
        width = visible
      }
    }
    return best
  }
  if (scroll.scrollTop <= 2) return rows[0]
  const end = scroll.scrollHeight > scroll.clientHeight &&
    scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2
  let last = null
  for (const row of rows) {
    if (row.top >= list.bottom) break
    if (row.bottom <= list.top) continue
    if (!end && row.bottom > list.top + 55) return row
    last = row
  }
  return last ?? (end ? rows.at(-1) : null)
}
