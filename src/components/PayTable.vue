<script setup>
defineProps({
  compact: { type: Boolean, default: false },
  symbols: { type: Array, required: true },
})
</script>

<template>
  <section class="pay" :class="{ compact }" aria-label="ตารางอัตราจ่าย">
    <h3>อัตราจ่าย</h3>
    <ul>
      <li v-for="item in symbols" :key="item.id">
        <span class="combo" :class="{ seven: item.emoji === '7' }">{{ item.emoji }}{{ item.emoji }}{{ item.emoji }}</span>
        <span class="name">{{ item.name }}</span>
        <strong>x{{ item.multiplier }}</strong>
      </li>
      <li class="pair">
        <span class="combo">ออกซ้ำ 2 ช่อง</span>
        <span class="name">คืนเงินแทง</span>
        <strong>x1</strong>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.pay {
  font-family: Kanit, "Noto Sans Thai", sans-serif;
  padding: 14px 16px 16px;
  border-radius: 16px;
  background: #2a1844;
  color: #f7e9c8;
  border: 1px solid #e8b04a;
}
.pay h3 {
  margin: 0 0 10px;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.02em;
}
.pay ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 6px;
}
.pay li {
  display: grid;
  grid-template-columns: auto 1fr auto;
  gap: 8px;
  align-items: center;
  min-height: 32px;
  padding: 4px 8px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.06);
  font-size: 13px;
}
.combo { letter-spacing: 0.04em; }
.combo.seven {
  font-weight: 800;
  color: #ff8a80;
  letter-spacing: 0.08em;
}
.name { color: #d8c6a0; }
.pay strong {
  font-variant-numeric: tabular-nums;
  color: #e8b04a;
}
.pair .combo { font-size: 12px; }
@media (prefers-color-scheme: light) {
  .pay {
    background: #fff8ee;
    color: #3a2410;
  }
  .pay li { background: #f3e6c8; }
  .name { color: #6a4a22; }
}
</style>
