import { computed, onBeforeUnmount, ref } from 'vue'
import {
  BETS,
  START_BALANCE,
  SYMBOLS,
  evaluateSlot,
  nextAffordableBet,
  pickFinalReels,
  randomSymbol,
  symbolsFromPrizes,
} from '../constants/symbols'

const TICK_MS = 70
const FIRST_STOP_MS = 900
const STOP_GAP_MS = 450

export function useSlot(prizeSource) {
  const table = computed(() => {
    if (typeof prizeSource === 'function') return symbolsFromPrizes(prizeSource())
    return SYMBOLS
  })
  const faces = () => table.value
  const balance = ref(START_BALANCE)
  const bet = ref(BETS[0])
  const reels = ref(SYMBOLS.slice(0, 3).map((item) => item.emoji))
  const spinning = ref([false, false, false])
  const win = ref([false, false, false])
  const message = ref('เลือกเงินแทง แล้วกดหมุน')
  const busy = ref(false)
  const timers = []

  const canSpin = computed(() => !busy.value && balance.value >= bet.value && balance.value >= BETS[0])
  const needsReset = computed(() => balance.value < BETS[0])

  function track(id) {
    timers.push(id)
    return id
  }

  function clearTimers() {
    while (timers.length) {
      const id = timers.pop()
      window.clearInterval(id)
      window.clearTimeout(id)
    }
  }

  function reducedMotion() {
    return typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }

  function settleBet() {
    bet.value = nextAffordableBet(balance.value, bet.value)
  }

  function setBet(value) {
    if (busy.value) return
    const next = Math.round(Number(value))
    if (!BETS.includes(next) || balance.value < next) return
    bet.value = next
  }

  function finishSpin(finalReels) {
    spinning.value = [false, false, false]
    reels.value = [...finalReels]
    const result = evaluateSlot(finalReels, bet.value, faces())
    // บวกเหรียญรางวัลหลังช่องสุดท้ายหยุด
    balance.value += result.payout
    win.value = result.matched
    if (result.kind === 'triple') {
      message.value = `ออก ${finalReels[0]} สามช่อง! ได้ ${result.payout.toLocaleString('th-TH')} เหรียญ`
    } else if (result.kind === 'pair') {
      message.value = `ออกซ้ำสองช่อง คืนเงินแทง ${result.payout.toLocaleString('th-TH')} เหรียญ`
    } else {
      message.value = 'ไม่ตรง เสียเงินแทง'
    }
    busy.value = false
    settleBet()
  }

  function spin() {
    if (!canSpin.value) return
    clearTimers()
    busy.value = true
    win.value = [false, false, false]
    // หักเงินแทงทันที แล้วสุ่มผลลัพธ์สุดท้ายไว้ล่วงหน้า
    balance.value -= bet.value
    const finalReels = pickFinalReels(Math.random, faces())
    message.value = 'กำลังหมุน...'
    spinning.value = [true, true, true]

    if (reducedMotion()) {
      finishSpin(finalReels)
      return
    }

    const tickers = [0, 1, 2].map((index) => track(window.setInterval(() => {
      const next = [...reels.value]
      next[index] = randomSymbol(Math.random, faces())
      reels.value = next
    }, TICK_MS)))

    ;[0, 1, 2].forEach((index) => {
      const delay = FIRST_STOP_MS + index * STOP_GAP_MS
      track(window.setTimeout(() => {
        window.clearInterval(tickers[index])
        const next = [...reels.value]
        next[index] = finalReels[index]
        reels.value = next
        spinning.value = spinning.value.map((on, i) => (i === index ? false : on))
        if (index === 2) finishSpin(finalReels)
      }, delay))
    })
  }

  function reset() {
    if (busy.value) return
    clearTimers()
    balance.value = START_BALANCE
    bet.value = BETS[0]
    reels.value = SYMBOLS.slice(0, 3).map((item) => item.emoji)
    spinning.value = [false, false, false]
    win.value = [false, false, false]
    message.value = 'เริ่มใหม่ด้วย 1,000 เหรียญ'
    busy.value = false
  }

  onBeforeUnmount(clearTimers)

  return {
    BETS,
    symbols: table,
    balance,
    bet,
    reels,
    spinning,
    win,
    message,
    busy,
    canSpin,
    needsReset,
    setBet,
    spin,
    reset,
  }
}
