<script setup>
import { computed } from 'vue'

const props = defineProps({
  symbol: { type: String, required: true },
  spinning: { type: Boolean, default: false },
  win: { type: Boolean, default: false },
})

const isSeven = computed(() => props.symbol === '7')
</script>

<template>
  <div class="reel" :class="{ spinning, win, seven: isSeven }" role="img" :aria-label="symbol">
    <span class="glyph" :class="{ 'is-seven': isSeven }">{{ symbol }}</span>
  </div>
</template>

<style scoped>
.reel {
  display: grid;
  place-items: center;
  width: 92px;
  height: 108px;
  padding: 10px;
  box-sizing: border-box;
  overflow: hidden;
  border-radius: 16px;
  background: #f6ecd4;
  box-shadow:
    inset 0 2px 0 rgba(255, 255, 255, 0.72),
    inset 0 -6px 10px rgba(90, 50, 10, 0.12),
    0 1px 0 rgba(255, 220, 140, 0.4);
  transition: box-shadow 0.2s ease, filter 0.12s ease;
}
.glyph {
  display: grid;
  place-items: center;
  max-width: 100%;
  max-height: 100%;
  font-size: 48px;
  line-height: 1;
  filter: drop-shadow(0 2px 0 rgba(80, 40, 0, 0.08));
}
.glyph.is-seven {
  font-family: Kanit, "Noto Sans Thai", sans-serif;
  font-size: 52px;
  font-weight: 800;
  color: #b71c1c;
  letter-spacing: -0.04em;
  text-shadow:
    0 2px 0 #7a1018,
    0 0 10px rgba(232, 176, 74, 0.35);
  filter: none;
}
.reel.spinning .glyph {
  filter: blur(2px);
}
.reel.win {
  box-shadow:
    0 0 0 3px #3dce6a,
    0 0 18px rgba(61, 206, 106, 0.85),
    inset 0 2px 0 rgba(255, 255, 255, 0.72);
}
@media (prefers-reduced-motion: reduce) {
  .reel.spinning .glyph { filter: none; }
}
</style>
