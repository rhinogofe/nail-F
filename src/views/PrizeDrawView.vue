<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import api from '../api/axios'
import BottomNav from '../components/BottomNav.vue'
import BrandMark from '../components/BrandMark.vue'
import AccountMenuDrawer from '../components/AccountMenuDrawer.vue'
import { useAuthStore } from '../stores/auth'
import eggBasket from '../assets/eggall.png'
import eggSingle from '../assets/eggsiggle.png'
import SlotMachine from '../components/SlotMachine.vue'

const KIND_LABEL = { wheel: 'วงล้อ', egg: 'ทุบไข่', lottery: 'ล็อตเตอรี่', slot: 'สล็อต' }
const KIND_ICON = { wheel: 'ti-circle-dashed', egg: 'ti-egg', lottery: 'ti-ticket', slot: 'ti-dice' }
const COLORS = ['#c4122a', '#c48a1a', '#2f8a44', '#3d6bdb', '#8b2fc9', '#d45c1c', '#1d7a8a', '#b71c5c']

const auth = useAuthStore()
const route = useRoute()
const bookingLink = computed(() => `/${route.params.shopSlug || localStorage.getItem('shopSlug') || 'default'}/bookings`)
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
const eggOpen = ref(false)
const wheelOpen = ref(false)
let playTimer = 0

const kindLabel = computed(() => KIND_LABEL[game.value?.kind] || '')
const kindIcon = computed(() => KIND_ICON[game.value?.kind] || 'ti-gift')
const soldOut = computed(() => {
  if (!game.value || game.value.kind !== 'egg') return false
  return prizes.value.length > 0 && prizes.value.every((item) => Number(item.quantity_remaining) <= 0)
})
const lotteryTickets = computed(() => history.value.filter((item) => item.ticket_number && item.game_id === game.value?.id))
const bookingTickets = computed(() => game.value?.kind === 'lottery' && game.value?.ticket_source === 'booking')
const canPlay = computed(() => Boolean(game.value) && !bookingTickets.value && !soldOut.value && !game.value.drawn_at && points.value >= Number(game.value.play_cost) && !playing.value)
const recentPlays = computed(() => history.value
  .filter((item) => !item.ticket_number && (!game.value?.id || item.game_id === game.value.id))
  .slice(0, 8))
const wheelSlices = computed(() => {
  const list = prizes.value
  if (!list.length) return []
  const total = list.reduce((sum, item) => sum + Number(item.weight || 0), 0) || list.length
  let cursor = 0
  return list.map((item, index) => {
    const sweep = (Number(item.weight || 0) / total) * 360
    const start = cursor
    const center = start + sweep / 2
    cursor += sweep
    const rad = (center - 90) * (Math.PI / 180)
    const radius = sweep < 24 ? 30 : 34
    return {
      id: item.id,
      name: item.name,
      start,
      end: cursor,
      center,
      sweep,
      color: COLORS[index % COLORS.length],
      labelStyle: {
        left: `${50 + radius * Math.cos(rad)}%`,
        top: `${50 + radius * Math.sin(rad)}%`,
        fontSize: sweep < 28 ? '10px' : '12px',
      },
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

function formatPoints(value) {
  return Number(value || 0).toLocaleString('th-TH')
}

function formatExpiryShort(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })
}

function rewardLabel(item) {
  if (!item) return ''
  if (item.reward_type === 'coupon' || item.coupon_code) {
    const pct = Number(item.coupon_discount_percent ?? item.prize?.coupon_discount_percent) || 0
    const code = item.coupon_code || item.prize?.coupon_code || ''
    const until = formatExpiryShort(item.coupon_expires_at || item.prize?.coupon_expires_at)
    const parts = [`คูปองลด ${pct}%`]
    if (code) parts.push(code)
    if (until) parts.push(`ถึง ${until}`)
    return parts.join(' · ')
  }
  const points = Number(item.points_won ?? item.points_reward ?? 0)
  if (points > 0) return `+${formatPoints(points)} แต้ม`
  return ''
}

function prizeRewardLabel(item) {
  if (!item) return ''
  if (item.reward_type === 'coupon') {
    const pct = Number(item.coupon_discount_percent) || 0
    return pct > 0 ? `คูปองลด ${pct}%` : 'คูปอง'
  }
  if (Number(item.points_reward) > 0) return `${formatPoints(item.points_reward)} แต้ม`
  return ''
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

function spinDurationMs() {
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 0
  return 3200
}

function rememberPlay(data) {
  history.value = [{
    prize_name: data.prize?.name,
    points_spent: data.points_spent,
    points_won: data.points_won,
    reward_type: data.reward_type || data.prize?.reward_type || 'points',
    coupon_code: data.coupon_code || data.prize?.coupon_code || null,
    coupon_discount_percent: data.coupon_discount_percent ?? data.prize?.coupon_discount_percent ?? null,
    coupon_expires_at: data.coupon_expires_at || data.prize?.coupon_expires_at || null,
    created_at: new Date().toISOString(),
    game_id: game.value?.id,
  }, ...history.value.filter((item) => !game.value?.id || item.game_id === game.value.id)].slice(0, 8)
}

function closeWheelResult() {
  wheelOpen.value = false
}

async function spinSlot(bet) {
  const { data } = await api.post('/api/prizes/play', { bet })
  points.value = Number(data.points_balance) || 0
  if (auth.user) auth.user = { ...auth.user, total_points: points.value }
  rememberPlay(data)
  return data
}

async function play(eggIndex = 0) {
  if (!canPlay.value) return
  playing.value = true
  errorMessage.value = ''
  result.value = null
  wheelOpen.value = false
  try {
    const { data } = await api.post('/api/prizes/play')
    points.value = Number(data.points_balance) || 0
    if (game.value.kind !== 'lottery' && Array.isArray(data.prizes)) prizes.value = data.prizes
    if (auth.user) auth.user = { ...auth.user, total_points: points.value }
    if (game.value.kind === 'wheel') {
      spinTo(data.prize?.id)
      playTimer = window.setTimeout(() => {
        result.value = data
        rememberPlay(data)
        wheelOpen.value = true
        playing.value = false
      }, spinDurationMs())
      return
    }
    if (game.value.kind === 'lottery') {
      history.value = [{
        ticket_number: data.ticket_number,
        lottery_result: null,
        game_id: game.value.id,
        prize_name: data.ticket_number,
        points_spent: data.points_spent,
        points_won: 0,
        created_at: new Date().toISOString(),
      }, ...history.value]
      playing.value = false
      return
    }
    if (game.value.kind === 'egg') crackedEgg.value = eggIndex
    playTimer = window.setTimeout(() => {
      result.value = data
      rememberPlay(data)
      playing.value = false
    }, 700)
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
}

onMounted(loadGame)
onBeforeUnmount(() => {
  window.clearTimeout(playTimer)
})
</script>

<template>
  <div class="app-page app-page--nav prize-page">
    <header class="app-header page-head">
      <BrandMark />
      <div class="page-head-row">
        <div>
          <h1 class="app-page-title">สุ่มรางวัล</h1>
          <p class="muted">ใช้แต้มของสาขานี้ (ได้จากการจอง)</p>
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
        <div v-if="!game" class="empty-game">
          <i class="ti ti-gift" aria-hidden="true"></i>
          <p>สาขานี้ยังไม่เปิดเกมสุ่มรางวัล</p>
        </div>
        <template v-else>
          <section class="hero" :class="{ 'hero-slot': game.kind === 'slot' }">
            <div class="hero-points">
              <span>แต้มที่มี</span>
              <strong>{{ formatPoints(points) }}</strong>
            </div>
            <div class="hero-meta">
              <span class="kind-chip">
                <i class="ti" :class="kindIcon" aria-hidden="true"></i>
                {{ kindLabel }}
              </span>
              <p v-if="game.kind === 'slot'">
                แทง 10 / 50 / 100 แต้ม · ต้องมีอย่างน้อย {{ formatPoints(game.play_cost) }} แต้ม
              </p>
              <p v-else-if="bookingTickets">ได้ 1 ใบต่อคิวที่ชำระเงินแล้ว</p>
              <p v-else>{{ formatPoints(game.play_cost) }} แต้ม/ครั้ง</p>
              <p>ถึง {{ formatWhen(game.ends_at) }}</p>
            </div>
          </section>

          <section v-if="game.kind === 'wheel'" class="stage">
            <article class="cabinet">
              <div class="wheel-wrap">
                <div class="pointer" aria-hidden="true"></div>
                <div class="wheel" :style="{ background: wheelBackground, transform: `rotate(${wheelRotation}deg)` }">
                  <span
                    v-for="slice in wheelSlices"
                    :key="slice.id"
                    class="wheel-label"
                    :style="slice.labelStyle"
                  >{{ slice.name }}</span>
                  <i class="hub" aria-hidden="true"></i>
                </div>
              </div>
              <button type="button" class="spin-cta" :disabled="!canPlay" @click="play()">
                {{ playing ? 'กำลังหมุน' : 'หมุนวงล้อ' }}
              </button>
            </article>
          </section>

          <section v-if="game.kind === 'slot'" class="stage slot-stage">
            <SlotMachine
              :prizes="prizes"
              :points="points"
              :min-play="Number(game.play_cost)"
              :on-spin="spinSlot"
              @error="(msg) => { errorMessage = msg }"
            />
          </section>

          <section v-if="game.kind === 'egg'" class="stage egg-stage">
            <article class="cabinet">
              <button type="button" class="basket-btn" :disabled="soldOut" @click="openEggs">
                <img :src="eggBasket" alt="ตะกร้าไข่" class="egg-basket" />
              </button>
              <p class="hint">แตะตะกร้าเพื่อเลือกไข่</p>
            </article>
          </section>

          <section v-if="game.kind === 'lottery'" class="stage lot-stage">
            <article class="cabinet">
              <button v-if="!game.drawn_at && !bookingTickets" type="button" class="spin-cta" :disabled="!canPlay" @click="play()">
                {{ playing ? 'กำลังซื้อ' : 'ซื้อลอตเตอรี่' }}
              </button>
              <p v-if="game.drawn_at" class="hint">ออกรางวัลครบแล้ว</p>
              <template v-else-if="bookingTickets">
                <RouterLink :to="bookingLink" class="spin-cta">จองคิวรับลอตเตอรี่</RouterLink>
                <p class="hint">
                  จองคิวและชำระเงินแล้ว รับลอตเตอรี่อัตโนมัติ 1 ใบต่อคิว
                  · คุณมี {{ lotteryTickets.length }} ใบในรอบนี้
                </p>
              </template>
              <p v-else class="hint">ซื้อแล้วได้เลข 6 หลัก เลขที่ถูกของแต่ละรางวัลจะมากรอกทีหลัง</p>
              <div v-if="lotteryTickets.length" class="ticket-list">
                <article
                  v-for="(ticket, index) in lotteryTickets"
                  :key="`${ticket.ticket_number}-${index}`"
                  class="lot-card"
                  :class="{ win: ticket.lottery_result === 'won', lose: game.drawn_at && ticket.lottery_result !== 'won' }"
                >
                  <strong>{{ ticket.ticket_number }}</strong>
                  <span v-if="ticket.lottery_result === 'won'">
                    ถูกรางวัล · {{ ticket.prize_name }}
                    <template v-if="rewardLabel(ticket)"> · {{ rewardLabel(ticket) }}</template>
                  </span>
                  <span v-else-if="game.drawn_at">ไม่ถูก</span>
                  <span v-else>รอประกาศ</span>
                </article>
              </div>
            </article>
          </section>

          <ul v-if="game.kind === 'lottery' || game.kind === 'egg'" class="prize-grid">
            <li v-for="item in prizes" :key="item.id" :class="{ gone: game.kind === 'egg' && Number(item.quantity_remaining) <= 0 }">
              <strong>{{ item.name }}</strong>
              <span v-if="game.kind === 'egg'">เหลือ {{ item.quantity_remaining }}</span>
              <span v-if="prizeRewardLabel(item)">{{ prizeRewardLabel(item) }}</span>
            </li>
          </ul>
          <p v-if="soldOut" class="note warn">รางวัลหมดแล้ว</p>
          <p v-if="game.kind !== 'slot' && prizes.some((item) => item.reward_type === 'coupon')" class="hint">
            คูปองจากรางวัลหมดอายุตามวันสิ้นสุดเกม · ดูได้ที่โปรไฟล์
          </p>

          <p v-if="game.kind !== 'slot' && !bookingTickets && !game.drawn_at && points < Number(game.play_cost)" class="note warn">แต้มไม่พอ</p>

          <section v-if="game.kind !== 'lottery' && game.kind !== 'slot' && recentPlays.length" class="history">
            <h2>ครั้งล่าสุด</h2>
            <ul>
              <li v-for="(item, index) in recentPlays" :key="index">
                <strong>{{ item.prize_name }}</strong>
                <span>ใช้ {{ formatPoints(item.points_spent) }} แต้ม<template v-if="rewardLabel(item)"> · {{ rewardLabel(item) }}</template></span>
              </li>
            </ul>
          </section>
        </template>
      </template>
    </main>
    <BottomNav active="prizes" />
    <Teleport to="body">
      <div v-if="wheelOpen && result" class="egg-modal" @click.self="closeWheelResult">
        <div class="egg-dialog wheel-dialog" role="dialog" aria-modal="true" aria-labelledby="wheel-result-title">
          <button type="button" class="egg-close" @click="closeWheelResult">ปิด</button>
          <p id="wheel-result-title" class="wheel-prize">{{ result.prize?.name || 'ไม่ได้รางวัล' }}</p>
          <p class="wheel-points">
            <template v-if="result.reward_type === 'coupon' || result.prize?.reward_type === 'coupon'">
              {{ rewardLabel(result) || 'ได้คูปอง' }}
            </template>
            <template v-else>+{{ formatPoints(result.points_won) }} แต้ม</template>
          </p>
          <p v-if="result.reward_type === 'coupon' || result.prize?.reward_type === 'coupon'" class="hint">ดูคูปองได้ที่โปรไฟล์</p>
          <button type="button" class="spin-cta" @click="closeWheelResult">ตกลง</button>
        </div>
      </div>
      <div v-if="eggOpen" class="egg-modal" @click.self="closeEggs">
        <div class="egg-dialog" role="dialog" aria-modal="true" aria-label="เลือกไข่">
          <button type="button" class="egg-close" :disabled="playing" @click="closeEggs">ปิด</button>
          <button type="button" class="egg" :class="{ cracked: crackedEgg >= 0 }" :disabled="!canPlay || Boolean(result)" @click="play(0)">
            <img :src="eggSingle" alt="ไข่" />
            <span v-if="result" class="egg-result">
              <b>{{ result.prize?.name || 'ไม่ได้รางวัล' }}</b>
              <small>
                <template v-if="result.reward_type === 'coupon' || result.prize?.reward_type === 'coupon'">
                  {{ rewardLabel(result) || 'ได้คูปอง' }}
                </template>
                <template v-else>+{{ formatPoints(result.points_won) }} แต้ม</template>
              </small>
            </span>
          </button>
          <p v-if="playing" class="hint">กำลังเปิดไข่...</p>
          <p v-else-if="result" class="egg-outcome">
            {{ result.prize?.name || 'ไม่ได้รางวัล' }}
            <template v-if="result.reward_type === 'coupon' || result.prize?.reward_type === 'coupon'">
              · {{ rewardLabel(result) || 'ได้คูปอง' }}
            </template>
            <template v-else> · +{{ formatPoints(result.points_won) }} แต้ม</template>
          </p>
          <p v-else-if="!canPlay" class="hint">{{ soldOut ? 'รางวัลหมดแล้ว' : 'แต้มไม่พอ' }}</p>
          <p v-else class="hint">แตะไข่เพื่อใช้ {{ formatPoints(game.play_cost) }} แต้ม</p>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.prize-page,
.egg-modal {
  --prize-gold: #e8b04a;
  --prize-gold-deep: #8a5a12;
  --prize-purple: #2b1548;
  --prize-purple-mid: #4a2a78;
  --prize-ink: #1c0d32;
  --prize-cream: #fff6d8;
  --prize-muted: #e8c98a;
}
.page-head-row { display: flex; justify-content: space-between; gap: var(--space-3); }
.prize-main {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  padding: var(--space-4);
  font-family: Kanit, "Noto Sans Thai", sans-serif;
}
.muted, .hint {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-caption);
}
.cabinet .hint { color: var(--prize-muted); }
.hint { text-align: center; }
.note {
  margin: 0;
  padding: 12px 14px;
  border: 1px solid var(--prize-gold);
  border-radius: 14px;
  background: #fff8ee;
  color: #3a2410;
}
.note.warn { background: #3a1020; border-color: #e8b04a; color: #ffe9b0; }
.empty-game {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 36px 16px;
  border-radius: 24px;
  background: linear-gradient(180deg, var(--prize-purple-mid) 0%, var(--prize-ink) 100%);
  border: 3px solid var(--prize-gold);
  box-shadow: 0 10px 0 var(--prize-gold-deep);
  color: var(--prize-cream);
  text-align: center;
}
.empty-game i { font-size: 32px; color: var(--prize-gold); }
.hero {
  display: grid;
  grid-template-columns: 1.1fr .9fr;
  gap: 12px;
  align-items: stretch;
}
.hero-slot { grid-template-columns: 1fr; }
.prize-main > * { min-width: 0; overflow-wrap: anywhere; }
.hero > * { min-width: 0; }
.slot-stage { width: 100%; }
.hero-points,
.hero-meta {
  padding: 14px 16px;
  border-radius: 18px;
  border: 2px solid var(--prize-gold);
  background: linear-gradient(180deg, var(--prize-purple-mid) 0%, var(--prize-purple) 100%);
  box-shadow: 0 6px 0 var(--prize-gold-deep);
  color: var(--prize-cream);
}
.hero-points span,
.hero-meta p {
  color: var(--prize-muted);
  font-size: 13px;
}
.hero-points strong {
  display: block;
  margin-top: 6px;
  font-size: 2rem;
  letter-spacing: -0.04em;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  color: #ffe38a;
}
.hero-meta {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
}
.hero-meta p { margin: 0; }
.kind-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: fit-content;
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--prize-gold);
  color: #3a1d08;
  font-size: 12px;
  font-weight: 700;
}
.stage { display: flex; flex-direction: column; align-items: center; gap: 14px; width: 100%; }
.cabinet {
  width: min(100%, 420px);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  padding: 18px 16px 20px;
  border-radius: 24px;
  background: linear-gradient(180deg, var(--prize-purple-mid) 0%, var(--prize-purple) 58%, var(--prize-ink) 100%);
  border: 3px solid var(--prize-gold);
  box-shadow:
    0 14px 0 var(--prize-gold-deep),
    0 22px 28px rgba(40, 16, 8, 0.35),
    inset 0 1px 0 rgba(255, 220, 140, 0.45);
  color: var(--prize-cream);
}
.spin-cta {
  width: 100%;
  min-height: 56px;
  border: 0;
  border-radius: 12px;
  font-family: inherit;
  font-size: 22px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: #fff;
  background: linear-gradient(180deg, #ff5a5a 0%, #c4122a 100%);
  box-shadow: 0 7px 0 #7a0c18;
  cursor: pointer;
}
a.spin-cta {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  text-decoration: none;
}
.spin-cta:active:not(:disabled) {
  transform: translateY(4px);
  box-shadow: 0 3px 0 #7a0c18;
}
.spin-cta:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  transform: none;
}
.spin-cta:focus-visible {
  outline: 3px solid #7ee0ff;
  outline-offset: 3px;
}
.wheel-wrap {
  position: relative;
  width: min(100%, 280px);
  padding: 12px;
  border-radius: 50%;
  background: #14081f;
  box-shadow: inset 0 8px 16px rgba(0, 0, 0, 0.45);
}
.pointer {
  position: absolute;
  left: 50%;
  top: 4px;
  z-index: 2;
  width: 0;
  height: 0;
  margin-left: -11px;
  border-left: 11px solid transparent;
  border-right: 11px solid transparent;
  border-top: 18px solid var(--prize-gold);
  filter: drop-shadow(0 2px 2px rgba(0,0,0,.4));
}
.wheel {
  width: 100%;
  aspect-ratio: 1;
  border-radius: 50%;
  border: 8px solid var(--prize-gold);
  box-shadow:
    0 8px 0 var(--prize-gold-deep),
    inset 0 0 0 3px #3a1d08;
  position: relative;
  transition: transform 3s cubic-bezier(.15,.7,.1,1);
}
.wheel-label {
  position: absolute;
  z-index: 1;
  width: 4.8em;
  transform: translate(-50%, -50%);
  font-weight: 800;
  line-height: 1.15;
  color: #fff;
  text-align: center;
  text-shadow: 0 1px 2px rgba(0, 0, 0, .7), 0 0 8px rgba(0, 0, 0, .4);
  overflow-wrap: anywhere;
  pointer-events: none;
}
.hub {
  position: absolute;
  z-index: 0;
  inset: 42%;
  border-radius: 50%;
  background: radial-gradient(circle at 40% 35%, #fff6d8, var(--prize-gold) 58%, var(--prize-gold-deep));
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255,255,255,.6);
}
.prize-grid {
  list-style: none;
  margin: 0 auto;
  padding: 14px 16px 16px;
  width: min(100%, 420px);
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  border-radius: 16px;
  background: var(--prize-purple);
  color: var(--prize-cream);
  border: 1px solid var(--prize-gold);
  box-sizing: border-box;
}
.prize-grid li {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.06);
}
.prize-grid strong {
  font-size: 15px;
  line-height: 1.25;
}
.prize-grid span {
  color: var(--prize-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.prize-grid .gone { opacity: .45; }
.egg-stage { width: 100%; }
.basket-btn {
  display: block;
  width: min(100%, 260px);
  margin-inline: auto;
  border: 3px solid var(--prize-gold);
  border-radius: 24px;
  padding: 8px;
  background: #14081f;
  box-shadow: inset 0 8px 16px rgba(0, 0, 0, 0.45);
  cursor: pointer;
}
.basket-btn:disabled { cursor: default; opacity: .55; }
.basket-btn:focus-visible {
  outline: 3px solid #7ee0ff;
  outline-offset: 3px;
}
.egg-basket { width: 100%; height: auto; display: block; border-radius: 16px; }
.lot-stage { width: 100%; }
.ticket-list { display: flex; flex-direction: column; gap: 8px; width: 100%; }
.lot-card {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 14px 16px;
  border-radius: 14px;
  border: 1px solid var(--prize-gold);
  background:
    radial-gradient(circle at 0 50%, var(--prize-ink) 8px, transparent 8.5px),
    linear-gradient(90deg, #3a2260 0 14px, #2a1844 14px);
  color: var(--prize-cream);
  font-weight: 700;
  letter-spacing: .12em;
}
.lot-card.win {
  background:
    radial-gradient(circle at 0 50%, var(--prize-ink) 8px, transparent 8.5px),
    linear-gradient(90deg, #2f8a44 0 14px, #1d5a28 14px);
}
.lot-card.lose { color: var(--prize-muted); }
.lot-card span { letter-spacing: 0; font-size: 13px; font-weight: 600; text-align: right; color: var(--prize-muted); }
.lot-card.win span { color: #d8f5de; }
.history h2 { margin: 0 0 10px; font-size: 1rem; }
.history ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.history li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--prize-purple);
  border: 1px solid var(--prize-gold);
  color: var(--prize-cream);
}
.history strong { font-size: 14px; }
.history span { color: var(--prize-muted); font-size: 12px; }
.egg-modal {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(12, 4, 20, .62);
  font-family: Kanit, "Noto Sans Thai", sans-serif;
}
.egg-dialog {
  position: relative;
  width: min(100%, 340px);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 28px 18px 22px;
  border-radius: 24px;
  background: linear-gradient(180deg, var(--prize-purple-mid) 0%, var(--prize-ink) 100%);
  border: 3px solid var(--prize-gold);
  box-shadow: 0 14px 0 var(--prize-gold-deep), 0 22px 40px rgba(0,0,0,.4);
  color: var(--prize-cream);
  animation: egg-pop .35s cubic-bezier(.2, 1.4, .4, 1);
}
.egg-close {
  position: absolute;
  top: 10px;
  right: 12px;
  min-height: 40px;
  min-width: 40px;
  border: none;
  background: transparent;
  font: inherit;
  color: var(--prize-gold);
  cursor: pointer;
}
.egg-close:focus-visible {
  outline: 3px solid #7ee0ff;
  outline-offset: 2px;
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
  filter: drop-shadow(0 8px 10px rgba(0, 0, 0, .35));
  transition: transform .2s ease;
}
.egg:active img { transform: scale(.94); }
.egg-result {
  position: absolute;
  left: 8px;
  right: 8px;
  top: 38%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  font-weight: 800;
  font-size: 16px;
  line-height: 1.15;
  text-align: center;
  color: #3a1d08;
  text-shadow: 0 1px 0 rgba(255,255,255,.9);
}
.egg-result small { font-size: 13px; font-weight: 700; }
.egg-outcome { margin: 0; font-weight: 700; text-align: center; color: var(--prize-cream); }
.egg-dialog .hint { color: var(--prize-muted); }
.wheel-dialog { gap: 10px; padding: 36px 22px 24px; text-align: center; }
.wheel-prize {
  margin: 8px 0 0;
  font-size: 22px;
  font-weight: 800;
  line-height: 1.25;
  color: var(--prize-cream);
}
.wheel-points {
  margin: 0 0 8px;
  font-size: 16px;
  font-weight: 700;
  color: var(--prize-gold);
  font-variant-numeric: tabular-nums;
}
@keyframes egg-pop {
  from { transform: scale(.62); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
@media (max-width: 380px) {
  .hero { grid-template-columns: 1fr; }
  .prize-grid { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  .wheel { transition: none; }
  .egg-dialog { animation: none; }
  .spin-cta:active:not(:disabled) { transform: none; }
}
</style>
