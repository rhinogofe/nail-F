import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { evaluateSlot, nextAffordableBet, pickFinalReels, symbolsFromPrizes } from './symbols.js'

describe('slot payouts', () => {
  it('pays the multiplier for three matching symbols', () => {
    const result = evaluateSlot(['7', '7', '7'], 10)
    assert.equal(result.kind, 'triple')
    assert.equal(result.payout, 500)
    assert.deepEqual(result.matched, [true, true, true])
  })

  it('uses admin multipliers from the prize list', () => {
    const table = symbolsFromPrizes([{ points_reward: 80 }])
    const result = evaluateSlot(['7', '7', '7'], 10, table)
    assert.equal(result.payout, 800)
  })

  it('returns the bet for two matching symbols', () => {
    const result = evaluateSlot(['🍒', '🍒', '🍋'], 50)
    assert.equal(result.kind, 'pair')
    assert.equal(result.payout, 50)
    assert.deepEqual(result.matched, [true, true, false])
  })

  it('pays nothing when no symbols match', () => {
    const result = evaluateSlot(['7', '💎', '⭐'], 100)
    assert.equal(result.kind, 'lose')
    assert.equal(result.payout, 0)
  })

  it('drops the bet to what the balance can cover', () => {
    assert.equal(nextAffordableBet(40, 100), 10)
    assert.equal(nextAffordableBet(80, 100), 50)
    assert.equal(nextAffordableBet(1000, 50), 50)
  })

  it('picks three reel faces', () => {
    assert.equal(pickFinalReels(() => 0).length, 3)
  })
})
