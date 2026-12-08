/** Pure helpers for admin nail booking calendar timeline */

export const CAL_ROW_H = 48
export const CAL_DAY_W = 128
export const CAL_ROOM_W = 72
export const CAL_ROOM_W_NARROW = 64

/**
 * Stretch day columns to fill the board when they fit (phone / iPad / desktop).
 * Extra days still scroll sideways with a readable minimum width.
 */
export function measureCalendarColumns({ viewportW, nDays, narrow }) {
  const roomW = narrow ? CAL_ROOM_W_NARROW : CAL_ROOM_W
  const inner = Math.max(160, Math.max(0, Number(viewportW) || 0) - roomW)
  const days = Math.max(1, Number(nDays) || 1)
  const minDay = narrow ? 88 : 96
  if (days * minDay <= inner) {
    return { dayW: Math.max(minDay, Math.floor(inner / days)), roomW }
  }
  const target = narrow ? Math.min(CAL_DAY_W, Math.max(minDay, Math.floor(inner / Math.min(days, 3)))) : CAL_DAY_W
  const visible = Math.max(narrow ? 2 : 4, Math.floor(inner / target))
  return {
    dayW: Math.max(minDay, Math.floor(inner / Math.min(days, visible))),
    roomW,
  }
}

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

export const CAL_BAR_INSET_X = 4

export function barInsetY(spanPx) {
  if (spanPx >= 40) return 4
  if (spanPx >= 22) return 3
  return 2
}

export function styleForMinutes(startM, endM, timelineStartM, rowH = CAL_ROW_H, lane = 0, laneCount = 1) {
  const span = Math.max(0, ((endM - startM) / 60) * rowH)
  const insetY = barInsetY(span)
  const top = ((startM - timelineStartM) / 60) * rowH + insetY
  const height = Math.max(12, span - insetY * 2)
  return {
    top: `${top}px`,
    height: `${height}px`,
    left: `calc(${(lane / laneCount) * 100}% + ${CAL_BAR_INSET_X}px)`,
    width: `calc(${100 / laneCount}% - ${CAL_BAR_INSET_X * 2}px)`,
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

/** Backend day-hours rejects hour 24; 23:59 is the last valid end. */
export const MAX_DAY_MINUTE = 23 * 60 + 59

export function hourFromBlockedRange(startM, endM, clickM) {
  const a = Number(startM)
  const b = Number(endM)
  const raw = Number.isFinite(Number(clickM)) ? Number(clickM) : a
  const clamped = Math.max(a, Math.min(raw, Math.max(a, b - 1)))
  return Math.floor(clamped / 60)
}

export function slotRangeForHour(hour, blocked = null) {
  const h = Number(hour) || 0
  const hourStart = h * 60
  const hourEnd = hourStart + 60
  const startM = blocked?.startM != null
    ? Math.max(hourStart, Number(blocked.startM))
    : hourStart
  const endM = blocked?.endM != null
    ? Math.min(hourEnd, Number(blocked.endM))
    : hourEnd
  if (endM <= startM) return { startM: hourStart, endM: hourEnd }
  return { startM, endM }
}

export function dayHourPayloadFromMinutes(startM, endM) {
  let a = Math.round(Number(startM))
  let b = Math.round(Number(endM))
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  if (a < 0) a = 0
  if (b > MAX_DAY_MINUTE) b = MAX_DAY_MINUTE
  if (a >= b) return null
  return {
    start_hour: Math.floor(a / 60),
    start_minute: a % 60,
    end_hour: Math.floor(b / 60),
    end_minute: b % 60,
  }
}

/** Overlapping ranges merge; adjacent 10:00–11:00 and 11:00–12:00 stay separate. */
export function mergeDayHourRanges(ranges) {
  const sorted = [...(ranges || [])]
    .filter((r) => Number.isFinite(Number(r?.startM)) && Number.isFinite(Number(r?.endM)) && Number(r.endM) > Number(r.startM))
    .map((r) => ({ startM: Number(r.startM), endM: Number(r.endM) }))
    .sort((a, b) => a.startM - b.startM || a.endM - b.endM)
  const merged = []
  for (const r of sorted) {
    const last = merged[merged.length - 1]
    if (last && r.startM < last.endM) last.endM = Math.max(last.endM, r.endM)
    else merged.push({ startM: r.startM, endM: r.endM })
  }
  return merged.map((r) => dayHourPayloadFromMinutes(r.startM, r.endM)).filter(Boolean)
}
