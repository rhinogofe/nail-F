/** Pure helpers for admin nail booking calendar timeline */

export const CAL_ROW_H = 48

export function addDaysYmd(ymd, n) {
  const [y, m, d] = String(ymd).split('-').map(Number)
  const dt = new Date(y, (m || 1) - 1, (d || 1) + Number(n || 0))
  const yy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

export function formatDateKey(value) {
  if (!value) return ''
  const s = String(value)
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
  try {
    return new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
  } catch {
    return ''
  }
}

export function bookingRangeM(item, slotHours = 1) {
  const startM = Number(item.start_hour) * 60 + Number(item.start_minute ?? 0)
  let endM
  if (item.end_hour != null) {
    endM = Number(item.end_hour) * 60 + Number(item.end_minute ?? 0)
  } else {
    endM = startM + Number(slotHours || 1) * 60
  }
  if (!Number.isFinite(endM) || endM <= startM) endM = startM + 30
  return { startM, endM }
}

/** Fill gaps so timeline px math matches hour labels */
export function contiguousHours(hourSet) {
  const list = [...hourSet].filter((h) => Number.isInteger(h) && h >= 0 && h <= 23).sort((a, b) => a - b)
  if (!list.length) return list
  const out = []
  for (let h = list[0]; h <= list[list.length - 1]; h += 1) out.push(h)
  return out
}

export function styleForMinutes(startM, endM, timelineStartM, rowH = CAL_ROW_H, lane = 0, laneCount = 1) {
  const top = ((startM - timelineStartM) / 60) * rowH
  const height = Math.max(14, ((endM - startM) / 60) * rowH)
  return {
    top: `${top}px`,
    height: `${height}px`,
    left: `calc(${(lane / laneCount) * 100}% + 2px)`,
    width: `calc(${100 / laneCount}% - 4px)`,
  }
}

export function assignLanes(items, slotHours = 1) {
  const sorted = [...items].sort(
    (a, b) => bookingRangeM(a, slotHours).startM - bookingRangeM(b, slotHours).startM
  )
  const laneEnds = []
  const placed = []
  for (const item of sorted) {
    const { startM, endM } = bookingRangeM(item, slotHours)
    let lane = laneEnds.findIndex((end) => end <= startM + 0.5)
    if (lane < 0) {
      lane = laneEnds.length
      laneEnds.push(endM)
    } else {
      laneEnds[lane] = endM
    }
    placed.push({ item, startM, endM, lane })
  }
  return { placed, laneCount: Math.max(1, laneEnds.length) }
}

export function rangesOverlap(a0, a1, b0, b1) {
  return a0 < b1 && b0 < a1
}

export function snapMinutes(raw, step = 5) {
  return Math.round(Number(raw) / step) * step
}
