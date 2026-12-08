import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  addDaysYmd,
  assignLanes,
  bookingRangeM,
  CAL_DAY_W,
  contiguousHours,
  dayHourPayloadFromMinutes,
  mergeDayHourRanges,
  measureCalendarColumns,
  formatDateKey,
  hourFromBlockedRange,
  rangesOverlap,
  slotRangeForHour,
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

  it('styleForMinutes insets 17:30–18:30 so hour slots leave a visible gap', () => {
    const startM = 17 * 60 + 30
    const endM = 18 * 60 + 30
    const style = styleForMinutes(startM, endM, 10 * 60, 48)
    assert.equal(style.top, `${((startM - 600) / 60) * 48 + 4}px`)
    assert.equal(style.height, '40px')
  })

  it('snapMinutes rounds to 5', () => {
    assert.equal(snapMinutes(17 * 60 + 32), 17 * 60 + 30)
    assert.equal(snapMinutes(17 * 60 + 33), 17 * 60 + 35)
  })

  it('hourFromBlockedRange uses the clicked hour inside a red bar', () => {
    assert.equal(hourFromBlockedRange(11 * 60 + 30, 20 * 60, 14 * 60 + 20), 14)
    assert.equal(hourFromBlockedRange(11 * 60 + 30, 12 * 60, 11 * 60 + 45), 11)
    assert.equal(hourFromBlockedRange(9 * 60, 10 * 60 + 30, 9 * 60), 9)
  })

  it('slotRangeForHour clips a long red bar to the clicked hour', () => {
    assert.deepEqual(
      slotRangeForHour(14, { startM: 11 * 60 + 30, endM: 20 * 60 }),
      { startM: 14 * 60, endM: 15 * 60 }
    )
  })

  it('slotRangeForHour keeps a 30-minute red gap', () => {
    assert.deepEqual(
      slotRangeForHour(11, { startM: 11 * 60 + 30, endM: 12 * 60 }),
      { startM: 11 * 60 + 30, endM: 12 * 60 }
    )
  })

  it('dayHourPayloadFromMinutes posts 11:30-12:00 as-is', () => {
    assert.deepEqual(
      dayHourPayloadFromMinutes(11 * 60 + 30, 12 * 60),
      { start_hour: 11, start_minute: 30, end_hour: 12, end_minute: 0 }
    )
  })

  it('dayHourPayloadFromMinutes clamps 23:00-24:00 to 23:59', () => {
    assert.deepEqual(
      dayHourPayloadFromMinutes(23 * 60, 24 * 60),
      { start_hour: 23, start_minute: 0, end_hour: 23, end_minute: 59 }
    )
  })

  it('mergeDayHourRanges keeps adjacent table slots separate', () => {
    const windows = mergeDayHourRanges([
      { startM: 10 * 60, endM: 11 * 60 },
      { startM: 11 * 60, endM: 12 * 60 },
      { startM: 20 * 60 + 30, endM: 21 * 60 },
    ])
    assert.equal(windows.length, 3)
    assert.deepEqual(windows[0], { start_hour: 10, start_minute: 0, end_hour: 11, end_minute: 0 })
    assert.deepEqual(windows[2], { start_hour: 20, start_minute: 30, end_hour: 21, end_minute: 0 })
  })

  it('phone calendar stretches days when few fit the screen', () => {
    const phoneFew = measureCalendarColumns({ viewportW: 390, nDays: 2, narrow: true })
    assert.equal(phoneFew.roomW, 64)
    assert.ok(phoneFew.dayW >= 88)
    assert.ok(64 + phoneFew.dayW * 2 <= 390)
  })

  it('phone calendar scrolls sideways when many days overflow', () => {
    const phone = measureCalendarColumns({ viewportW: 390, nDays: 10, narrow: true })
    assert.equal(phone.roomW, 64)
    assert.ok(phone.dayW >= 88)
    assert.ok(64 + phone.dayW * 10 > 390)
  })

  it('desktop calendar still stretches days when they fit', () => {
    const wide = measureCalendarColumns({ viewportW: 1400, nDays: 7, narrow: false })
    assert.ok(wide.dayW >= 96)
    assert.equal(wide.roomW, 72)
  })

  it('mergeDayHourRanges merges overlapping booked and open slots', () => {
    const windows = mergeDayHourRanges([
      { startM: 11 * 60, endM: 12 * 60 },
      { startM: 11 * 60, endM: 13 * 60 },
    ])
    assert.deepEqual(windows, [
      { start_hour: 11, start_minute: 0, end_hour: 13, end_minute: 0 },
    ])
  })
})
