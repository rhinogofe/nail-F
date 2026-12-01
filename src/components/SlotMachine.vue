<script setup>
import SlotReel from './SlotReel.vue'
import PayTable from './PayTable.vue'
import { useSlot } from '../composables/useSlot'

const props = defineProps({
  prizes: { type: Array, default: () => [] },
  points: { type: Number, default: 0 },
  minPlay: { type: Number, default: 1 },
  onSpin: { type: Function, required: true },
})

const emit = defineEmits(['error'])

const {
  BETS,
  symbols,
  balance,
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
} = useSlot({
  prizeSource: () => props.prizes,
  balance: () => props.points,
  minBalance: () => props.minPlay,
  onSpin: async (stake) => {
    try {
      return await props.onSpin(stake)
    } catch (err) {
      emit('error', err?.response?.data?.error || 'หมุนไม่สำเร็จ')
      throw err
    }
  },
})
</script>

<template>
  <div class="slot-root">
    <article class="machine">
      <header class="balance">
        <span>แต้มคงเหลือ</span>
        <strong>{{ balance.toLocaleString('th-TH') }}</strong>
      </header>

      <div class="window" aria-label="ช่องหมุน">
        <SlotReel
          v-for="(symbol, index) in reels"
          :key="index"
          :symbol="symbol"
          :spinning="spinning[index]"
          :win="win[index]"
        />
      </div>

      <p class="result" aria-live="polite">{{ message }}</p>

      <div class="bets" role="group" aria-label="เลือกเงินแทง">
        <button
          v-for="amount in BETS"
          :key="amount"
          type="button"
          class="bet"
          :class="{ on: bet === amount }"
          :disabled="busy || balance < amount"
          @click="setBet(amount)"
        >
          แทง {{ amount.toLocaleString('th-TH') }}
        </button>
      </div>

      <p v-if="needsMorePoints" class="low-points">
        แต้มไม่พอเล่น · ต้องมีอย่างน้อย {{ Math.max(minPlay, BETS[0]).toLocaleString('th-TH') }} แต้มจากการจอง
      </p>
      <button
        type="button"
        class="spin"
        :disabled="!canSpin"
        @click="spin"
      >
        {{ busy ? 'กำลังหมุน' : 'หมุน' }}
      </button>
    </article>

    <PayTable :symbols="symbols" />
  </div>
</template>

<style scoped>
.slot-root {
  font-family: Kanit, "Noto Sans Thai", sans-serif;
  width: min(100%, 420px);
  margin: 0 auto;
  display: grid;
  gap: 14px;
}
.machine {
  padding: 18px 16px 20px;
  border-radius: 24px;
  background:
    linear-gradient(180deg, #4a2a78 0%, #2b1548 58%, #1c0d32 100%);
  border: 3px solid #e8b04a;
  box-shadow:
    0 14px 0 #8a5a12,
    0 22px 28px rgba(40, 16, 8, 0.35),
    inset 0 1px 0 rgba(255, 220, 140, 0.45);
  color: #fff6d8;
}
.balance {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  margin-bottom: 14px;
  padding: 8px 12px;
  border-radius: 12px;
  background: rgba(0, 0, 0, 0.28);
  border: 1px solid rgba(232, 176, 74, 0.45);
}
.balance span {
  font-size: 13px;
  color: #e8c98a;
}
.balance strong {
  font-size: 1.6rem;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
  color: #ffe38a;
}
.window {
  display: flex;
  justify-content: center;
  gap: 10px;
  padding: 14px 10px;
  border-radius: 18px;
  background: #14081f;
  box-shadow: inset 0 8px 16px rgba(0, 0, 0, 0.45);
}
.result {
  min-height: 2.4em;
  margin: 12px 0 0;
  text-align: center;
  font-size: 14px;
  font-weight: 500;
  color: #ffe9b0;
}
.low-points {
  margin: 0 0 10px;
  text-align: center;
  font-size: 13px;
  color: #e8c98a;
}
.bets {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin: 12px 0 14px;
}
.bet,
.spin,
.reset {
  font-family: inherit;
  font-weight: 600;
  cursor: pointer;
  border-radius: 12px;
}
.bet {
  min-height: 44px;
  border: 2px solid #e8b04a;
  background: #3a2260;
  color: #ffe9b0;
}
.bet.on {
  background: #e8b04a;
  color: #3a1d08;
}
.spin,
.reset {
  width: 100%;
  min-height: 56px;
  font-size: 22px;
  letter-spacing: 0.04em;
  border: 0;
  color: #fff;
}
.spin {
  background: linear-gradient(180deg, #ff5a5a 0%, #c4122a 100%);
  box-shadow: 0 7px 0 #7a0c18;
}
.spin:active:not(:disabled) {
  transform: translateY(4px);
  box-shadow: 0 3px 0 #7a0c18;
}
.reset {
  background: linear-gradient(180deg, #6ecf7a 0%, #2f8a44 100%);
  box-shadow: 0 7px 0 #1d5a28;
  font-size: 16px;
}
.bet:disabled,
.spin:disabled,
.reset:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  transform: none;
}
.bet:focus-visible,
.spin:focus-visible,
.reset:focus-visible {
  outline: 3px solid #7ee0ff;
  outline-offset: 3px;
}
@media (prefers-color-scheme: light) {
  .machine {
    background: linear-gradient(180deg, #5a3488 0%, #34185a 100%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .spin:active:not(:disabled) { transform: none; }
}
</style>
