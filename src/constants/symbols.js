/** สัญลักษณ์สล็อตและตัวคูณเมื่อออกซ้ำ 3 ช่อง */
export const BETS = [10, 50, 100]

export const SYMBOLS = [
  { id: 'seven', emoji: '7', name: 'เซเว่น', multiplier: 50 },
  { id: 'gem', emoji: '💎', name: 'เพชร', multiplier: 25 },
  { id: 'star', emoji: '⭐', name: 'ดาว', multiplier: 15 },
  { id: 'bell', emoji: '🔔', name: 'กระดิ่ง', multiplier: 10 },
  { id: 'lemon', emoji: '🍋', name: 'เลมอน', multiplier: 6 },
  { id: 'cherry', emoji: '🍒', name: 'เชอร์รี', multiplier: 5 },
]

export function slotPrizeName(item) {
  return `${item.emoji} ${item.name}`
}

export function symbolsFromPrizes(prizes) {
  return SYMBOLS.map((item, index) => {
    const row = Array.isArray(prizes) ? prizes[index] : null
    const multiplier = Math.round(Number(row?.points_reward ?? row?.multiplier ?? item.multiplier))
    const weight = Math.round(Number(row?.weight ?? 0))
    return {
      ...item,
      multiplier: Number.isInteger(multiplier) && multiplier >= 1 ? multiplier : item.multiplier,
      weight: Number.isInteger(weight) && weight > 0 ? weight : 1,
    }
  })
}

export function randomSymbol(random = Math.random, table = SYMBOLS) {
  const list = table?.length ? table : SYMBOLS
  const total = list.reduce((sum, item) => sum + Math.max(0, Number(item.weight) || 0), 0)
  if (total <= 0) {
    const index = Math.min(list.length - 1, Math.floor(random() * list.length))
    return list[index].emoji
  }
  let roll = random() * total
  for (const item of list) {
    roll -= Math.max(0, Number(item.weight) || 0)
    if (roll < 0) return item.emoji
  }
  return list[list.length - 1].emoji
}

export function pickFinalReels(random = Math.random, table = SYMBOLS) {
  return [randomSymbol(random, table), randomSymbol(random, table), randomSymbol(random, table)]
}

export function findSymbol(emoji, table = SYMBOLS) {
  return (table || SYMBOLS).find((item) => item.emoji === emoji) || null
}

/** คำนวณรางวัลจาก 3 ช่องหลังหยุดหมุน */
export function evaluateSlot(reels, bet, table = SYMBOLS) {
  const stake = Math.max(0, Math.round(Number(bet) || 0))
  const [a, b, c] = reels || []
  if (!a || !b || !c) {
    return { payout: 0, kind: 'lose', multiplier: 0, matched: [] }
  }
  if (a === b && b === c) {
    const multiplier = findSymbol(a, table)?.multiplier || 0
    return {
      payout: stake * multiplier,
      kind: 'triple',
      multiplier,
      matched: [true, true, true],
    }
  }
  if (a === b || b === c || a === c) {
    return {
      payout: stake,
      kind: 'pair',
      multiplier: 1,
      matched: [a === b || a === c, a === b || b === c, b === c || a === c],
    }
  }
  return { payout: 0, kind: 'lose', multiplier: 0, matched: [false, false, false] }
}

export function nextAffordableBet(balance, currentBet, bets = BETS) {
  const coins = Math.max(0, Math.round(Number(balance) || 0))
  const wanted = Math.round(Number(currentBet) || bets[0])
  if (coins >= wanted && bets.includes(wanted)) return wanted
  const cheaper = [...bets].filter((item) => item <= coins).sort((a, b) => b - a)
  return cheaper[0] || bets[0]
}
