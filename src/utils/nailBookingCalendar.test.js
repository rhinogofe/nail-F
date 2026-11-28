import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  addDaysYmd,
  assignLanes,
  bookingRangeM,
  contiguousHours,
  formatDateKey,
  rangesOverlap,
  snapMinutes,
  styleForMinutes,
} from './nailBookingCalendar.js'

describe('nailBookingCalendar helpers', () => {
  it('addDaysYmd keeps calendar dates without UTC shift', () => {
    assert.equal(addDaysYmd('2026-11-28', 1), '2026-11-29')
    assert.equal(addDaysYmd('2026-11-30', 1), '2026-12-01')
    assert.equal(addDaysYmd('2026-11-28', -7), '2026-11-21')
  })

  it('formatDateKey keeps YYYY-MM-DD prefix', () => {
    assert.equal(formatDateKey('2026-11-28'), '2026-11-28')
    assert.equal(formatDateKey('2026-11-28T00:00:00.000Z'), '2026-11-28')
  })

  it('bookingRangeM uses exact minutes and defaults duration', () => {
    assert.deepEqual(
      bookingRangeM({ start_hour: 17, start_minute: 30, end_hour: 18, end_minute: 30 }),
      { startM: 17 * 60 + 30, endM: 18 * 60 + 30 }
    )
    assert.deepEqual(
      bookingRangeM({ start_hour: 10, start_minute: 0 }, 2),
      { startM: 600, endM: 720 }
    )
  })

  it('contiguousHours fills gaps for timeline alignment', () => {
    assert.deepEqual(contiguousHours(new Set([8, 10, 11, 12])), [8, 9, 10, 11, 12])
  })

  it('adjacent queues share an edge without overlap', () => {
    const a = bookingRangeM({ start_hour: 17, start_minute: 30, end_hour: 18, end_minute: 30 })
    const b = bookingRangeM({ start_hour: 18, start_minute: 30, end_hour: 19, end_minute: 40 })
    assert.equal(rangesOverlap(a.startM, a.endM, b.startM, b.endM), false)
    assert.equal(a.endM, b.startM)
  })

  it('assignLanes keeps abutting bookings in same lane', () => {
    const items = [
      { id: 1, start_hour: 17, start_minute: 30, end_hour: 18, end_minute: 30 },
      { id: 2, start_hour: 18, start_minute: 30, end_hour: 19, end_minute: 40 },
    ]
    const { placed, laneCount } = assignLanes(items)
    assert.equal(laneCount, 1)
    assert.deepEqual(placed.map((p) => p.lane), [0, 0])
  })

  it('assignLanes splits overlapping bookings into lanes', () => {
    const items = [
      { id: 1, start_hour: 10, start_minute: 0, end_hour: 12, end_minute: 0 },
      { id: 2, start_hour: 11, start_minute: 0, end_hour: 13, end_minute: 0 },
    ]
    const { placed, laneCount } = assignLanes(items)
    assert.equal(laneCount, 2)
    assert.equal(new Set(placed.map((p) => p.lane)).size, 2)
  })

  it('styleForMinutes positions 17:30–18:30 with 48px height when ROW=48', () => {
    const startM = 17 * 60 + 30
    const endM = 18 * 60 + 30
    const style = styleForMinutes(startM, endM, 10 * 60, 48)
    assert.equal(style.top, `${((startM - 600) / 60) * 48}px`)
    assert.equal(style.height, '48px')
  })

  it('snapMinutes rounds to 5', () => {
    assert.equal(snapMinutes(17 * 60 + 32), 17 * 60 + 30)
    assert.equal(snapMinutes(17 * 60 + 33), 17 * 60 + 35)
  })
})
