import { computed, onBeforeUnmount, ref, unref, watch } from 'vue'
import {
  BETS,
  SYMBOLS,
  evaluateSlot,
  nextAffordableBet,
  randomSymbol,
  symbolsFromPrizes,
} from '../constants/symbols'

const TICK_MS = 70
const FIRST_STOP_MS = 900
const STOP_GAP_MS = 450

function readReactiveValue(source) {
  if (typeof source === 'function') return source()
  return unref(source)
}

export function useSlot({ prizeSource, balance, onSpin, minBalance = 1 }) {
  const table = computed(() => {
    const source = readReactiveValue(prizeSource)
    if (Array.isArray(source) && source.length) return symbolsFromPrizes(source)
    return SYMBOLS
  })
  const faces = () => table.value
  const shopPoints = computed(() => Math.max(0, Math.round(Number(readReactiveValue(balance)) || 0)))
  const minPlay = computed(() => Math.max(1, Math.round(Number(readReactiveValue(minBalance)) || 1)))
  const bet = ref(BETS[0])
  const reels = ref(SYMBOLS.slice(0, 3).map((item) => item.emoji))
  const spinning = ref([false, false, false])
  const win = ref([false, false, false])
  const message = ref('เลือกเงินแทง แล้วกดหมุน')
  const busy = ref(false)
  const timers = []

  const canSpin = computed(() => (
    !busy.value
    && shopPoints.value >= minPlay.value
    && shopPoints.value >= bet.value
    && shopPoints.value >= BETS[0]
  ))
  const needsMorePoints = computed(() => shopPoints.value < Math.max(minPlay.value, BETS[0]))

  watch(shopPoints, () => settleBet())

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
    bet.value = nextAffordableBet(shopPoints.value, bet.value)
  }

  function setBet(value) {
    if (busy.value) return
    const next = Math.round(Number(value))
    if (!BETS.includes(next) || shopPoints.value < next) return
    bet.value = next
  }

  function finishSpin(finalReels, serverPayout) {
    spinning.value = [false, false, false]
    reels.value = [...finalReels]
    const result = evaluateSlot(finalReels, bet.value, faces())
    const payout = Math.max(0, Math.round(Number(serverPayout)))
    win.value = result.matched
    if (result.kind === 'triple') {
      message.value = `ออก ${finalReels[0]} สามช่อง! ได้ ${payout.toLocaleString('th-TH')} แต้ม`
    } else if (result.kind === 'pair') {
      message.value = `ออกซ้ำสองช่อง คืนเงินแทง ${payout.toLocaleString('th-TH')} แต้ม`
    } else {
      message.value = 'ไม่ตรง เสียเงินแทง'
    }
    busy.value = false
    settleBet()
  }

  async function spin() {
    if (!canSpin.value || typeof onSpin !== 'function') return
    clearTimers()
    busy.value = true
    win.value = [false, false, false]
    message.value = 'กำลังหมุน...'
    spinning.value = [true, true, true]

    let finalReels
    let payout = 0
    try {
      const data = await onSpin(bet.value)
      finalReels = Array.isArray(data?.reels) && data.reels.length === 3
        ? data.reels
        : [randomSymbol(Math.random, faces()), randomSymbol(Math.random, faces()), randomSymbol(Math.random, faces())]
      payout = Number(data?.points_won) || 0
    } catch (err) {
      busy.value = false
      spinning.value = [false, false, false]
      message.value = err?.response?.data?.error || 'หมุนไม่สำเร็จ'
      throw err
    }

    if (reducedMotion()) {
      finishSpin(finalReels, payout)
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
        if (index === 2) finishSpin(finalReels, payout)
      }, delay))
    })
  }

  onBeforeUnmount(clearTimers)

  return {
    BETS,
    symbols: table,
    balance: shopPoints,
    bet,
    reels,
    spinning,
    win,
    message,
    busy,
    canSpin,
    needsMorePoints,
    minPlay,
    setBet,
    spin,
  }
}