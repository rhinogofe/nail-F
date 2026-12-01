import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { bookingShortenFloorMinutes, evaluateShortenEnd, shortenEndHourOptions } from './bookingSlots.js'

describe('booking shorten minutes', () => {
  it('accepts any minute at or after the service floor', () => {
    const startM = 12 * 60
    const floor = bookingShortenFloorMinutes(true, 60)
    const choice = evaluateShortenEnd({
      startM,
      currentEndM: 14 * 60,
      endHour: 13,
      endMinute: 40,
      minDurationMinutes: floor,
    })
    assert.equal(choice.ok, true)
    assert.equal(choice.endHour, 13)
    assert.equal(choice.endMinute, 40)
  })

  it('accepts an exact off-grid service end such as 12:50', () => {
    const choice = evaluateShortenEnd({
      startM: 12 * 60,
      currentEndM: 14 * 60,
      endHour: 12,
      endMinute: 50,
      minDurationMinutes: bookingShortenFloorMinutes(true, 50),
    })
    assert.equal(choice.ok, true)
    assert.equal(choice.endMinute, 50)
  })

  it('rejects a minute shorter than the service total', () => {
    const choice = evaluateShortenEnd({
      startM: 12 * 60,
      currentEndM: 14 * 60,
      endHour: 12,
      endMinute: 40,
      minDurationMinutes: bookingShortenFloorMinutes(true, 60),
    })
    assert.match(choice.error, /13:00/)
  })

  it('rejects a minute outside 0–59', () => {
    const choice = evaluateShortenEnd({
      startM: 12 * 60,
      currentEndM: 14 * 60,
      endHour: 13,
      endMinute: 70,
      minDurationMinutes: 15,
    })
    assert.match(choice.error, /0–59/)
  })

  it('offers every hour that still has a shorter minute', () => {
    assert.deepEqual(shortenEndHourOptions(12 * 60, 14 * 60, 60), [13])
    assert.deepEqual(shortenEndHourOptions(12 * 60, 14 * 60, 15), [12, 13])
  })
})
