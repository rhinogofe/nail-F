<script setup>
import { computed, onMounted, ref } from 'vue'
import api from '../api/axios'
import BottomNav from '../components/BottomNav.vue'
import BrandMark from '../components/BrandMark.vue'
import AccountMenuDrawer from '../components/AccountMenuDrawer.vue'
import { useAuthStore } from '../stores/auth'
import eggBasket from '../assets/eggall.png'
import eggSingle from '../assets/eggsiggle.png'

const KIND_LABEL = { wheel: 'วงล้อ', egg: 'ทุบไข่', lottery: 'ล็อตเตอรี่' }
const COLORS = ['#C4847A', '#D4AF7A', '#6B8FA3', '#5B8C6A', '#C45C5C', '#8B6BB0', '#C49A3C', '#4C7C8A']

const auth = useAuthStore()
const loading = ref(true)
const playing = ref(false)
const errorMessage = ref('')
const game = ref(null)
const prizes = ref([])
const points = ref(0)
const history = ref([])
const result = ref(null)
const wheelRotation = ref(0)
const crackedEgg = ref(-1)
const ticketOpen = ref(false)
const eggOpen = ref(false)

const kindLabel = computed(() => KIND_LABEL[game.value?.kind] || '')
const soldOut = computed(() => {
  if (!game.value || game.value.kind === 'wheel') return false
  return prizes.value.length > 0 && prizes.value.every((item) => Number(item.quantity_remaining) <= 0)
})
const canPlay = computed(() => Boolean(game.value) && !soldOut.value && points.value >= Number(game.value.play_cost) && !playing.value)
const wheelSlices = computed(() => {
  const list = prizes.value
  const total = list.reduce((sum, item) => sum + Number(item.weight || 0), 0) || 1
  let cursor = 0
  return list.map((item, index) => {
    const sweep = (Number(item.weight || 0) / total) * 360
    const start = cursor
    cursor += sweep
    return {
      id: item.id,
      name: item.name,
      start,
      end: cursor,
      center: start + sweep / 2,
      color: COLORS[index % COLORS.length],
    }
  })
})
const wheelBackground = computed(() => {
  if (!wheelSlices.value.length) return '#eee'
  const stops = wheelSlices.value.map((slice) => `${slice.color} ${slice.start}deg ${slice.end}deg`)
  return `conic-gradient(${stops.join(',')})`
})

function formatWhen(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })
}

async function loadGame() {
  loading.value = true
  errorMessage.value = ''
  try {
    const { data } = await api.get('/api/prizes/current')
    game.value = data?.game || null
    prizes.value = data?.prizes || []
    points.value = Number(data?.points) || 0
    history.value = data?.history || []
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดเกมไม่สำเร็จ'
  } finally {
    loading.value = false
  }
}

function spinTo(prizeId) {
  const slice = wheelSlices.value.find((item) => item.id === prizeId) || wheelSlices.value[0]
  const center = slice?.center || 0
  const current = wheelRotation.value
  const base = current - (current % 360)
  wheelRotation.value = base + 5 * 360 + (360 - center)
}

async function play(eggIndex = 0) {
  if (!canPlay.value) return
  playing.value = true
  errorMessage.value = ''
  result.value = null
  ticketOpen.value = false
  try {
    const { data } = await api.post('/api/prizes/play')
    points.value = Number(data.points_balance) || 0
    if (Array.isArray(data.prizes)) prizes.value = data.prizes
    if (auth.user) auth.user = { ...auth.user, total_points: points.value }
    if (game.value.kind === 'wheel') spinTo(data.prize?.id)
    if (game.value.kind === 'egg') crackedEgg.value = eggIndex
    if (game.value.kind === 'lottery') {
      crackedEgg.value = eggIndex
      ticketOpen.value = true
    }
    window.setTimeout(() => {
      result.value = data
      history.value = [{
        prize_name: data.prize?.name,
        points_spent: data.points_spent,
        points_won: data.points_won,
        created_at: new Date().toISOString(),
      }, ...history.value].slice(0, 8)
      playing.value = false
    }, game.value.kind === 'wheel' ? 3200 : 700)
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'เล่นไม่สำเร็จ'
    playing.value = false
  }
}

function openEggs() {
  if (soldOut.value) return
  eggOpen.value = true
}

function closeEggs() {
  if (playing.value) return
  eggOpen.value = false
  resetRound()
}

function resetRound() {
  result.value = null
  crackedEgg.value = -1
  ticketOpen.value = false
}

onMounted(loadGame)
</script>

<template>
  <div class="app-page app-page--nav prize-page">
    <header class="app-header page-head">
      <BrandMark />
      <div class="page-head-row">
        <div>
          <h1 class="app-page-title">สุ่มรางวัล</h1>
          <p class="muted">ใช้แต้มของสาขานี้</p>
        </div>
        <AccountMenuDrawer />
      </div>
    </header>

    <main class="prize-main">
      <div v-if="loading" class="state-card">
        <i class="ti ti-loader-2 state-card-icon" aria-hidden="true"></i>
        <p class="state-card-title">กำลังโหลดเกม</p>
      </div>
      <template v-else>
        <p v-if="errorMessage" class="note warn">{{ errorMessage }}</p>
        <p v-if="!game" class="note">สาขานี้ยังไม่เปิดเกมสุ่มรางวัล</p>
        <template v-else>
          <section class="balance">
            <span>แต้มที่มี {{ points.toLocaleString('th-TH') }}</span>
            <strong>{{ kindLabel }} · {{ game.play_cost }} แต้ม/ครั้ง</strong>
            <span>ถึง {{ formatWhen(game.ends_at) }}</span>
          </section>

          <section v-if="game.kind === 'wheel'" class="stage">
            <div class="pointer" aria-hidden="true"></div>
            <div class="wheel" :style="{ background: wheelBackground, transform: `rotate(${wheelRotation}deg)` }">
              <span v-for="slice in wheelSlices" :key="slice.id" class="wheel-label" :style="{ transform: `rotate(${slice.center}deg)` }">
                {{ slice.name }}
              </span>
            </div>
            <button type="button" class="btn primary" :disabled="!canPlay" @click="play()">
              {{ playing ? 'กำลังหมุน...' : 'หมุนวงล้อ' }}
            </button>
          </section>

          <ul v-if="game.kind !== 'wheel'" class="stock">
            <li v-for="item in prizes" :key="item.id">
              {{ item.name }} · {{ item.weight }}% · เหลือ {{ item.quantity_remaining }}
              <template v-if="Number(item.points_reward) > 0"> · {{ item.points_reward }} แต้ม</template>
            </li>
          </ul>
          <p v-if="soldOut" class="note warn">รางวัลหมดแล้ว</p>

          <section v-if="game.kind === 'egg'" class="stage egg-stage">
            <button type="button" class="basket-btn" :disabled="soldOut" @click="openEggs">
              <img :src="eggBasket" alt="ตะกร้าไข่" class="egg-basket" />
            </button>
            <p class="muted">แตะตะกร้าเพื่อเลือกไข่</p>
          </section>

          <section v-if="game.kind === 'lottery'" class="stage eggs">
            <button
              v-for="index in 6"
              :key="`lot-${index}`"
              type="button"
              class="ticket"
              :class="{ open: ticketOpen && crackedEgg === index - 1 }"
              :disabled="!canPlay && crackedEgg !== index - 1"
              @click="play(index - 1)"
            >
              <span v-if="ticketOpen && crackedEgg === index - 1 && result">{{ result.prize?.name }}</span>
              <span v-else>{{ index }}</span>
            </button>
          </section>

          <p v-if="result && game.kind !== 'egg'" class="note ok">
            <template v-if="result.prize?.name === 'ไม่ได้รางวัล'">ไม่ได้รางวัล</template>
            <template v-else>ได้ {{ result.prize?.name }}</template>
            <template v-if="result.points_won"> · +{{ result.points_won }} แต้ม</template>
            <button type="button" class="btn" @click="resetRound">เล่นต่อ</button>
          </p>
          <p v-else-if="points < Number(game.play_cost)" class="note warn">แต้มไม่พอ</p>

          <section v-if="history.length">
            <h2>ครั้งล่าสุด</h2>
            <p v-for="(item, index) in history" :key="index" class="muted">
              {{ item.prize_name }} · ใช้ {{ item.points_spent }} แต้ม
            </p>
          </section>
        </template>
      </template>
    </main>
    <BottomNav active="prizes" />
    <Teleport to="body">
      <div v-if="eggOpen" class="egg-modal" @click.self="closeEggs">
        <div class="egg-dialog" role="dialog" aria-modal="true" aria-label="เลือกไข่">
          <button type="button" class="egg-close" :disabled="playing" @click="closeEggs">ปิด</button>
          <button type="button" class="egg" :disabled="!canPlay || Boolean(result)" @click="play(0)">
            <img :src="eggSingle" alt="ไข่" />
            <span v-if="result">+{{ Number(result.points_won) || 0 }} แต้ม</span>
          </button>
          <p v-if="playing" class="muted">กำลังเปิดไข่...</p>
          <p v-else-if="!result && !canPlay" class="muted">{{ soldOut ? 'รางวัลหมดแล้ว' : 'แต้มไม่พอ' }}</p>
          <p v-else-if="!result" class="muted">แตะไข่เพื่อใช้ {{ game.play_cost }} แต้ม</p>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.page-head-row { display: flex; justify-content: space-between; gap: var(--space-3); }
.prize-main { display: flex; flex-direction: column; gap: var(--space-4); padding: var(--space-4); }
.balance, .note {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-elevated);
}
.note.ok { background: color-mix(in srgb, var(--color-success) 16%, white); }
.note.warn { background: color-mix(in srgb, var(--color-error) 14%, white); }
.stage { display: flex; flex-direction: column; align-items: center; gap: var(--space-3); }
.pointer {
  width: 0;
  height: 0;
  border-left: 10px solid transparent;
  border-right: 10px solid transparent;
  border-top: 16px solid var(--color-text-primary);
  margin-bottom: -8px;
  z-index: 1;
}
.wheel {
  width: min(100%, 280px);
  aspect-ratio: 1;
  border-radius: 50%;
  border: 8px solid var(--color-surface-elevated);
  box-shadow: var(--shadow-md);
  position: relative;
  transition: transform 3s cubic-bezier(.15,.7,.1,1);
}
.wheel-label {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 42%;
  transform-origin: 0 0;
  font-size: 11px;
  font-weight: 700;
  color: white;
  text-shadow: 0 1px 2px rgba(0,0,0,.35);
}
.eggs { display: grid; grid-template-columns: repeat(3, 1fr); width: 100%; }
.egg-stage { width: 100%; align-items: center; }
.egg-stage .muted { width: 100%; text-align: center; }
.basket-btn {
  display: block;
  width: min(72vw, 280px);
  margin-inline: auto;
  border: none;
  padding: 0;
  background: transparent;
  cursor: pointer;
}
.basket-btn:disabled { cursor: default; opacity: .55; }
.egg-basket { width: 100%; height: auto; display: block; margin-inline: auto; }
.egg-modal {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(20, 12, 8, .46);
}
.egg-dialog {
  position: relative;
  width: min(100%, 320px);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 28px 16px 22px;
  border-radius: 24px;
  background: #fff;
  animation: egg-pop .35s cubic-bezier(.2, 1.4, .4, 1);
}
.egg-close {
  position: absolute;
  top: 10px;
  right: 12px;
  border: none;
  background: transparent;
  font: inherit;
  cursor: pointer;
}
.egg {
  position: relative;
  width: min(100%, 180px);
  border: none;
  padding: 0;
  background: transparent;
  cursor: pointer;
}
.egg:disabled { cursor: default; }
.egg img {
  width: 100%;
  height: auto;
  display: block;
  filter: drop-shadow(0 8px 10px rgba(80, 50, 10, .22));
  transition: transform .2s ease, opacity .2s ease;
}
.egg:active img { transform: scale(.94); }
.egg span {
  position: absolute;
  left: 0;
  right: 0;
  top: 42%;
  font-weight: 800;
  font-size: 22px;
  line-height: 1.2;
  text-align: center;
  color: #6b3e12;
  text-shadow: 0 1px 0 rgba(255,255,255,.9);
}
@keyframes egg-pop {
  from { transform: scale(.62); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
.ticket {
  border: none;
  width: 100%;
  border-radius: var(--radius-md);
  min-height: 88px;
  background: var(--color-primary);
  color: white;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
.ticket.open { background: var(--color-surface-elevated); color: var(--color-text-primary); border: 2px solid var(--color-primary); }
.stock { margin: 0; padding-left: 18px; }
.muted { margin: 0; color: var(--color-text-muted); font-size: var(--text-caption); }
h2 { margin: 0; font-size: 1rem; }
</style>
