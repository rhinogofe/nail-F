<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import Swal from 'sweetalert2'
import api from '../api/axios'
import { SYMBOLS, slotPrizeName } from '../constants/symbols'
import AdminSwitch from './AdminSwitch.vue'

const props = defineProps({
  active: { type: Boolean, default: false },
})

const KIND_LABEL = { wheel: 'วงล้อ', egg: 'ทุบไข่', lottery: 'ล็อตเตอรี่', slot: 'สล็อต' }
const KIND_ICON = { wheel: 'ti-circle-dashed', egg: 'ti-egg', lottery: 'ti-ticket', slot: 'ti-dice' }

const loading = ref(false)
const saving = ref(false)
const editing = ref(false)
const errorMessage = ref('')
const notice = ref('')
const game = ref(null)
const prizes = ref([])
const plays = ref([])
const form = ref(emptyForm())
const pastGames = ref([])
const pastLoading = ref(false)
const archiveOpen = ref(false)
const archiveLoading = ref(false)
const archiveDeleting = ref(false)
const archiveGame = ref(null)
const archivePrizes = ref([])
const archivePlays = ref([])

function emptyForm() {
  const end = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
  end.setMinutes(end.getMinutes() - end.getTimezoneOffset())
  return {
    kind: 'wheel',
    play_cost: 10,
    ticket_source: 'points',
    ends_at: end.toISOString().slice(0, 16),
    prizes: [
      { name: '', weight: 50, points_reward: 0, reward_type: 'points', coupon_discount_percent: 20 },
      { name: '', weight: 50, points_reward: 0, reward_type: 'points', coupon_discount_percent: 20 },
    ],
  }
}

function blankPrize(extra = {}) {
  return {
    name: '',
    weight: 1,
    points_reward: 0,
    reward_type: 'points',
    coupon_discount_percent: 20,
    ...extra,
  }
}

function rewardChip(item, kind) {
  if (item?.reward_type === 'coupon') {
    const pct = Number(item.coupon_discount_percent) || 0
    return pct > 0 ? `คูปองลด ${pct}%` : 'คูปอง'
  }
  if (!(Number(item?.points_reward) > 0)) return ''
  return kind === 'slot' ? `x${item.points_reward}` : `${item.points_reward} แต้ม`
}

const drawNumbers = reactive({})
const drawing = ref(false)
const chanceTotal = computed(() => form.value.prizes.reduce((sum, item) => sum + (Number(item.weight) || 0), 0))
const missChance = computed(() => Math.max(0, 100 - chanceTotal.value))
const isLimited = computed(() => form.value.kind === 'egg')
const isLottery = computed(() => form.value.kind === 'lottery')
const isSlot = computed(() => form.value.kind === 'slot')
const formBookingTickets = computed({
  get: () => isLottery.value && form.value.ticket_source === 'booking',
  set: (on) => { form.value.ticket_source = on ? 'booking' : 'points' },
})
const liveBookingTickets = computed(() => game.value?.kind === 'lottery' && game.value?.ticket_source === 'booking')
const ticketSourceSaving = ref(false)

async function setLiveTicketSource(on) {
  if (!game.value || ticketSourceSaving.value) return
  const next = on ? 'booking' : 'points'
  const prev = game.value.ticket_source
  game.value.ticket_source = next
  ticketSourceSaving.value = true
  errorMessage.value = ''
  notice.value = ''
  try {
    const { data } = await api.patch(`/api/admin/prizes/games/${game.value.id}/ticket-source`, { ticket_source: next })
    game.value.ticket_source = data?.ticket_source || next
    notice.value = data?.message || ''
  } catch (err) {
    game.value.ticket_source = prev
    errorMessage.value = err?.response?.data?.error || 'เปลี่ยนโหมดไม่สำเร็จ'
  } finally {
    ticketSourceSaving.value = false
  }
}
const minPrizes = computed(() => (isLimited.value || isLottery.value ? 1 : 2))
const liveKind = computed(() => KIND_LABEL[game.value?.kind] || game.value?.kind || '')
const playsAsTable = computed(() => plays.value.length > 20)
const archivePlaysAsTable = computed(() => archivePlays.value.length > 20)
const STATUS_LABEL = { active: 'กำลังเปิด', ended: 'สิ้นสุดแล้ว', cancelled: 'ยกเลิกแล้ว' }

function stockPct(item) {
  const total = Number(item.quantity) || 0
  const left = Number(item.quantity_remaining) || 0
  if (total <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((left / total) * 100)))
}

function addPrize() {
  if (form.value.prizes.length >= 8) return
  if (isLottery.value) {
    form.value.prizes.push(blankPrize({
      name: `รางวัลที่ ${form.value.prizes.length + 1}`,
      points_reward: '',
    }))
    return
  }
  if (isLimited.value) {
    form.value.prizes.push(blankPrize({ quantity: 1 }))
    return
  }
  const used = form.value.prizes.reduce((sum, item) => sum + (Number(item.weight) || 0), 0)
  form.value.prizes.push(blankPrize({ weight: used >= 100 ? 1 : Math.max(1, 100 - used) }))
}

function removePrize(index) {
  if (form.value.prizes.length <= minPrizes.value) return
  form.value.prizes.splice(index, 1)
}

function slotPrizesFromDefaults() {
  const weights = [17, 17, 17, 17, 16, 16]
  return SYMBOLS.map((item, index) => ({
    name: slotPrizeName(item),
    weight: weights[index],
    points_reward: item.multiplier,
  }))
}

function setKind(kind) {
  form.value.kind = kind
  if (kind === 'slot') {
    form.value.prizes = slotPrizesFromDefaults()
    form.value.play_cost = 10
  }
}

async function loadPastGames() {
  if (!props.active) return
  pastLoading.value = true
  try {
    const { data } = await api.get('/api/admin/prizes/games/history')
    pastGames.value = data?.games || []
  } catch (err) {
    if (!errorMessage.value) {
      errorMessage.value = err?.response?.data?.error || 'โหลดประวัติเกมเก่าไม่สำเร็จ'
    }
  } finally {
    pastLoading.value = false
  }
}

async function loadCurrent() {
  if (!props.active) return
  loading.value = true
  errorMessage.value = ''
  try {
    const { data } = await api.get('/api/admin/prizes/current')
    game.value = data?.game || null
    prizes.value = data?.prizes || []
    plays.value = data?.plays || []
    if (game.value?.status !== 'active') editing.value = false
    await loadPastGames()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดเกมไม่สำเร็จ'
  } finally {
    loading.value = false
  }
}

async function openArchive(item) {
  if (!item?.id || archiveLoading.value) return
  archiveLoading.value = true
  errorMessage.value = ''
  try {
    const { data } = await api.get(`/api/admin/prizes/games/${item.id}`)
    archiveGame.value = data?.game || null
    archivePrizes.value = data?.prizes || []
    archivePlays.value = data?.plays || []
    archiveOpen.value = true
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดรายละเอียดเกมไม่สำเร็จ'
  } finally {
    archiveLoading.value = false
  }
}

function closeArchive() {
  archiveOpen.value = false
  archiveGame.value = null
  archivePrizes.value = []
  archivePlays.value = []
}

async function deleteArchiveGame() {
  if (!archiveGame.value || archiveDeleting.value) return
  if (archiveGame.value.status === 'active') {
    errorMessage.value = 'เกมที่ยังเปิดอยู่ ยกเลิกก่อนแล้วค่อยลบประวัติ'
    return
  }
  const kind = KIND_LABEL[archiveGame.value.kind] || archiveGame.value.kind
  const confirmed = await Swal.fire({
    title: 'ลบประวัติเกมนี้?',
    text: `จะลบ${kind}และประวัติการเล่นทั้งหมดของรอบนี้ออกจากเซิร์ฟเวอร์`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ลบประวัติ',
    cancelButtonText: 'ยกเลิก',
    confirmButtonColor: '#b42318',
    customClass: { container: 'swal-over-app-modal' },
  })
  if (!confirmed.isConfirmed) return
  archiveDeleting.value = true
  errorMessage.value = ''
  notice.value = ''
  try {
    const { data } = await api.delete(`/api/admin/prizes/games/${archiveGame.value.id}`)
    notice.value = data?.message || 'ลบประวัติเกมแล้ว'
    closeArchive()
    await loadPastGames()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ลบประวัติไม่สำเร็จ'
  } finally {
    archiveDeleting.value = false
  }
}

async function drawGame(prize, fromCustomers) {
  if (!game.value || !prize || drawing.value) return
  const typed = String(drawNumbers[prize.id] || '').trim()
  if (!fromCustomers && !/^\d{6}$/.test(typed)) {
    errorMessage.value = 'เลขรางวัลต้องเป็นตัวเลข 6 หลัก'
    return
  }
  drawing.value = true
  errorMessage.value = ''
  notice.value = ''
  try {
    const body = { prize_id: prize.id }
    if (!fromCustomers) body.number = typed
    const { data } = await api.post(`/api/admin/prizes/games/${game.value.id}/draw`, body)
    const winners = Number(data?.winner_count) || 0
    notice.value = winners
      ? `${prize.name} ออกเลข ${data.winning_number} มีผู้ถูก ${winners} ใบ`
      : `${prize.name} ออกเลข ${data.winning_number} ไม่มีใบที่ถูก`
    drawNumbers[prize.id] = ''
    await loadCurrent()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ออกรางวัลไม่สำเร็จ'
  } finally {
    drawing.value = false
  }
}

function validateFormBeforeSave() {
  if (!isSlot.value && !isLottery.value && isLimited.value && chanceTotal.value > 100) {
    errorMessage.value = `โอกาสออกรวมกันต้องไม่เกิน 100% ตอนนี้ได้ ${chanceTotal.value}%`
    return false
  }
  if (!isSlot.value && !isLottery.value && !isLimited.value && chanceTotal.value !== 100) {
    errorMessage.value = `โอกาสออกรวมกันต้องได้ 100% ตอนนี้ได้ ${chanceTotal.value}%`
    return false
  }
  if (isSlot.value) {
    if (chanceTotal.value !== 100) {
      errorMessage.value = `โอกาสออกรวมกันต้องได้ 100% ตอนนี้ได้ ${chanceTotal.value}%`
      return false
    }
    const playCost = Math.round(Number(form.value.play_cost))
    if (!Number.isInteger(playCost) || playCost < 1) {
      errorMessage.value = 'กำหนดแต้มขั้นต่ำอย่างน้อย 1'
      return false
    }
    const next = slotPrizesFromDefaults().map((item, index) => ({
      ...item,
      weight: Math.round(Number(form.value.prizes[index]?.weight)),
      points_reward: Math.round(Number(form.value.prizes[index]?.points_reward)),
    }))
    if (next.some((item) => !Number.isInteger(item.weight) || item.weight < 1 || item.weight > 100)) {
      errorMessage.value = 'โอกาสออกต้องเป็น 1 ถึง 100 ทุกสัญลักษณ์'
      return false
    }
    if (next.some((item) => !Number.isInteger(item.points_reward) || item.points_reward < 1)) {
      errorMessage.value = 'ใส่ตัวคูณอย่างน้อย 1 ทุกสัญลักษณ์'
      return false
    }
    form.value.prizes = next
  }
  if (isLottery.value) {
    const next = form.value.prizes.map((item, index) => {
      const rewardType = item.reward_type === 'coupon' ? 'coupon' : 'points'
      return {
        name: String(item.name || '').trim() || `รางวัลที่ ${index + 1}`,
        weight: 1,
        reward_type: rewardType,
        points_reward: rewardType === 'coupon' ? 0 : Math.round(Number(item.points_reward)),
        coupon_discount_percent: rewardType === 'coupon'
          ? Math.round(Number(item.coupon_discount_percent))
          : null,
      }
    })
    if (!next.length) {
      errorMessage.value = 'ต้องมีรางวัลอย่างน้อย 1 รายการ'
      return false
    }
    if (next.some((item) => item.reward_type === 'points' && (!Number.isInteger(item.points_reward) || item.points_reward < 1))) {
      errorMessage.value = 'ใส่แต้มรางวัลอย่างน้อย 1 หรือเลือกเป็นคูปอง'
      return false
    }
    if (next.some((item) => item.reward_type === 'coupon' && (!Number.isInteger(item.coupon_discount_percent) || item.coupon_discount_percent < 1 || item.coupon_discount_percent > 100))) {
      errorMessage.value = 'คูปองต้องระบุส่วนลด 1 ถึง 100%'
      return false
    }
    form.value.prizes = next
  } else if (!isSlot.value) {
    for (const item of form.value.prizes) {
      if (item.reward_type !== 'coupon') continue
      const discount = Math.round(Number(item.coupon_discount_percent))
      if (!Number.isInteger(discount) || discount < 1 || discount > 100) {
        errorMessage.value = 'คูปองต้องระบุส่วนลด 1 ถึง 100%'
        return false
      }
    }
  }
  return true
}

function prizePayload() {
  return form.value.prizes.map((item) => {
    const rewardType = isSlot.value ? 'points' : (item.reward_type === 'coupon' ? 'coupon' : 'points')
    return {
      name: item.name,
      weight: Number(item.weight),
      quantity: isLimited.value ? Number(item.quantity) : null,
      reward_type: rewardType,
      points_reward: rewardType === 'coupon' ? 0 : Number(item.points_reward || 0),
      coupon_discount_percent: rewardType === 'coupon' ? Number(item.coupon_discount_percent || 0) : null,
    }
  })
}

function beginEdit() {
  if (!game.value || game.value.status !== 'active') return
  const end = new Date(game.value.ends_at)
  const local = Number.isNaN(end.getTime())
    ? emptyForm().ends_at
    : new Date(end.getTime() - end.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  form.value = {
    kind: game.value.kind,
    play_cost: Number(game.value.play_cost) || 10,
    ticket_source: game.value.ticket_source === 'booking' ? 'booking' : 'points',
    ends_at: local,
    prizes: (prizes.value || []).map((item) => ({
      name: item.name,
      weight: Number(item.weight) || 1,
      quantity: item.quantity == null ? 1 : Number(item.quantity),
      points_reward: Number(item.points_reward) || 0,
      reward_type: item.reward_type === 'coupon' ? 'coupon' : 'points',
      coupon_discount_percent: Number(item.coupon_discount_percent) || 20,
    })),
  }
  if (game.value.kind === 'slot' && form.value.prizes.length !== SYMBOLS.length) {
    form.value.prizes = slotPrizesFromDefaults().map((item, index) => ({
      ...item,
      weight: Number(prizes.value[index]?.weight) || item.weight,
      points_reward: Number(prizes.value[index]?.points_reward) || item.points_reward,
    }))
  }
  editing.value = true
  errorMessage.value = ''
  notice.value = ''
}

function cancelEdit() {
  editing.value = false
  form.value = emptyForm()
  errorMessage.value = ''
}

async function startGame() {
  if (saving.value) return
  if (!validateFormBeforeSave()) return
  saving.value = true
  errorMessage.value = ''
  notice.value = ''
  try {
    await api.post('/api/admin/prizes/games', {
      kind: form.value.kind,
      play_cost: Number(form.value.play_cost),
      ticket_source: formBookingTickets.value ? 'booking' : 'points',
      ends_at: new Date(form.value.ends_at).toISOString(),
      prizes: prizePayload(),
    })
    notice.value = 'เปิดเกมแล้ว'
    form.value = emptyForm()
    editing.value = false
    await loadCurrent()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'เปิดเกมไม่สำเร็จ'
  } finally {
    saving.value = false
  }
}

async function saveGameEdit() {
  if (!game.value || saving.value) return
  if (!validateFormBeforeSave()) return
  saving.value = true
  errorMessage.value = ''
  notice.value = ''
  try {
    const { data } = await api.patch(`/api/admin/prizes/games/${game.value.id}`, {
      kind: game.value.kind,
      play_cost: Number(form.value.play_cost),
      ticket_source: formBookingTickets.value ? 'booking' : 'points',
      ends_at: new Date(form.value.ends_at).toISOString(),
      prizes: prizePayload(),
    })
    notice.value = data?.message || 'บันทึกการแก้ไขแล้ว'
    editing.value = false
    form.value = emptyForm()
    await loadCurrent()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'บันทึกไม่สำเร็จ'
  } finally {
    saving.value = false
  }
}

async function cancelGame() {
  if (!game.value || saving.value) return
  saving.value = true
  errorMessage.value = ''
  notice.value = ''
  try {
    const { data } = await api.post(`/api/admin/prizes/games/${game.value.id}/cancel`)
    notice.value = data?.message || 'ยกเลิกเกมแล้ว'
    editing.value = false
    form.value = emptyForm()
    await loadCurrent()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ยกเลิกไม่สำเร็จ'
  } finally {
    saving.value = false
  }
}

function formatWhen(iso) {
  if (!iso) return '-'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })
}

watch(() => form.value.kind, (kind) => {
  if (kind === 'slot') {
    form.value.prizes = slotPrizesFromDefaults()
    form.value.play_cost = 10
    return
  }
  if (kind === 'lottery') {
    if (!form.value.prizes.length) {
      form.value.prizes = [blankPrize({ name: 'รางวัลที่ 1', points_reward: '' })]
    }
    form.value.prizes.forEach((item, index) => {
      if (!String(item.name || '').trim()) item.name = `รางวัลที่ ${index + 1}`
      if (!item.reward_type) item.reward_type = 'points'
      if (item.coupon_discount_percent == null) item.coupon_discount_percent = 20
    })
    return
  }
  if (kind !== 'egg') return
  form.value.prizes.forEach((item) => {
    if (!item.quantity) item.quantity = 1
  })
})
watch(() => props.active, (open) => {
  if (open) void loadCurrent()
})
onMounted(() => {
  if (props.active) void loadCurrent()
})
</script>

<template>
  <div class="prize-admin">
    <div class="member-head">
      <div>
        <h3>สุ่มรางวัล</h3>
        <p class="muted">เปิดได้ครั้งละ 1 แบบ ต้องกำหนดเวลาสิ้นสุด หรือกดยกเลิกก่อนเลือกรูปแบบใหม่</p>
      </div>
    </div>
    <p v-if="errorMessage" class="note warn">{{ errorMessage }}</p>
    <p v-if="notice" class="note ok">{{ notice }}</p>
    <p v-if="loading" class="load-line">กำลังโหลด...</p>

    <template v-else>
    <section v-if="game?.status === 'active' && !editing" class="live-game">
      <header class="live-head">
        <span class="chip on">กำลังเปิด</span>
        <span class="chip kind">
          <i class="ti" :class="KIND_ICON[game.kind]" aria-hidden="true"></i>
          {{ liveKind }}
        </span>
      </header>
      <p class="live-cost">
        <template v-if="liveBookingTickets">ได้ 1 ใบต่อคิวที่ยืนยันชำระแล้ว</template>
        <template v-else-if="game.kind === 'slot'">
          แต้มขั้นต่ำ {{ Number(game.play_cost).toLocaleString('th-TH') }} · แทง 10 / 50 / 100
        </template>
        <template v-else>{{ Number(game.play_cost).toLocaleString('th-TH') }} แต้มต่อการเล่น</template>
      </p>
      <p class="muted">สิ้นสุด {{ formatWhen(game.ends_at) }}</p>
      <div v-if="game.kind === 'lottery' && !game.drawn_at" class="ticket-source-box">
        <AdminSwitch
          :model-value="liveBookingTickets"
          :disabled="ticketSourceSaving"
          label="แจกลอตเตอรี่ให้คิวที่ยืนยันชำระแล้ว"
          :hint="liveBookingTickets
            ? 'ลูกค้าซื้อด้วยแต้มไม่ได้ · คิวที่ยืนยันชำระก่อนเปิดโหมดนี้จะไม่ได้ใบ'
            : 'ปิดอยู่ · ลูกค้าใช้แต้มซื้อลอตเตอรี่'"
          @update:model-value="setLiveTicketSource"
        />
      </div>
      <p v-if="game.kind === 'slot'" class="muted">ใช้แต้มจากการจอง · ออกซ้ำ 3 ช่องคูณตามตาราง</p>

      <ul class="prize-cards">
        <li v-for="item in prizes" :key="item.id">
          <div class="prize-top">
            <strong>{{ item.name }}</strong>
            <span v-if="rewardChip(item, game.kind)" class="chip">{{ rewardChip(item, game.kind) }}</span>
          </div>
          <p v-if="item.reward_type === 'coupon'" class="muted">หมดอายุตามวันสิ้นสุดเกม</p>
          <p v-if="game.kind === 'lottery'" class="muted">
            {{ item.winning_number ? `เลขที่ออก ${item.winning_number}` : 'ยังไม่ออกเลข' }}
          </p>
          <p v-else-if="game.kind === 'slot'" class="muted">โอกาสออก {{ item.weight }}% · ออกซ้ำ 3 ช่อง</p>
          <template v-else>
            <p class="muted">โอกาส {{ item.weight }}%</p>
            <p v-if="game.kind === 'egg'" class="muted">เหลือ {{ item.quantity_remaining }} จาก {{ item.quantity }}</p>
            <div v-if="game.kind === 'egg'" class="stock-bar" aria-hidden="true">
              <i :style="{ width: `${stockPct(item)}%` }" />
            </div>
          </template>
        </li>
      </ul>

      <div v-if="game.kind === 'lottery'" class="draw-list">
        <article v-for="item in prizes" :key="item.id" class="draw-box">
          <h4>{{ item.name }}</h4>
          <p class="muted">{{ rewardChip(item, 'lottery') || '—' }}</p>
          <p v-if="item.winning_number" class="drawn-num">เลขที่ออก {{ item.winning_number }}</p>
          <template v-else>
            <button type="button" class="btn primary" :disabled="drawing || !plays.length" @click="drawGame(item, true)">
              สุ่มจากเลขที่ลูกค้ามี
            </button>
            <label>
              หรือกรอกเลข 6 หลัก
              <input v-model="drawNumbers[item.id]" class="admin-input" maxlength="6" inputmode="numeric" placeholder="000000" />
            </label>
            <button type="button" class="btn" :disabled="drawing" @click="drawGame(item, false)">ออกเลขรางวัลนี้</button>
          </template>
        </article>
      </div>

      <div class="actions">
        <button type="button" class="btn" :disabled="saving || Boolean(game.drawn_at)" @click="beginEdit">แก้ไข</button>
        <button type="button" class="btn danger-quiet" :disabled="saving" @click="cancelGame">ยกเลิกเกมนี้</button>
      </div>

      <section class="block">
        <div class="block-head">
          <h4>{{ game.kind === 'lottery' ? 'ใบลอตเตอรี่' : 'ประวัติการเล่น' }}</h4>
          <span v-if="plays.length" class="count">{{ plays.length }}</span>
        </div>
        <p v-if="!plays.length" class="empty">ยังไม่มีคนเล่น</p>
        <div v-else-if="playsAsTable" class="play-table-wrap">
          <table class="play-table">
            <thead>
              <tr>
                <th>ผู้เล่น</th>
                <th v-if="game.kind === 'lottery'">เลข</th>
                <th>ผล</th>
                <th>แต้ม</th>
                <th>เวลา</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(play, index) in plays" :key="index">
                <td>{{ play.user_name || '-' }}</td>
                <td v-if="game.kind === 'lottery'" class="mono">
                  {{ play.ticket_number || '-' }}
                  <span v-if="play.from_booking" class="from-booking">จากคิว</span>
                </td>
                <td>
                  <template v-if="game.kind === 'lottery'">
                    <template v-if="play.lottery_result === 'won'">ถูก · {{ play.prize_name }}</template>
                    <template v-else-if="game.drawn_at">ไม่ถูก</template>
                    <template v-else>รอออกผล</template>
                  </template>
                  <template v-else>{{ play.prize_name || 'ไม่ได้รางวัล' }}</template>
                </td>
                <td class="mono">
                  <template v-if="game.kind === 'lottery'">
                    <template v-if="play.lottery_result === 'won' && play.reward_type === 'coupon'">
                      คูปองลด {{ play.coupon_discount_percent || 0 }}%{{ play.coupon_code ? ` · ${play.coupon_code}` : '' }}
                    </template>
                    <template v-else-if="play.lottery_result === 'won'">
                      +{{ Number(play.points_won || 0).toLocaleString('th-TH') }}
                    </template>
                    <template v-else>—</template>
                  </template>
                  <template v-else-if="play.reward_type === 'coupon'">
                    คูปองลด {{ play.coupon_discount_percent || 0 }}%{{ play.coupon_code ? ` · ${play.coupon_code}` : '' }}
                  </template>
                  <template v-else>
                    -{{ Number(play.points_spent || 0).toLocaleString('th-TH') }}
                    <template v-if="Number(play.points_won) > 0"> / +{{ Number(play.points_won).toLocaleString('th-TH') }}</template>
                  </template>
                </td>
                <td class="muted-cell">{{ formatWhen(play.created_at) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul v-else class="play-list">
          <li v-for="(play, index) in plays" :key="index">
            <strong>{{ play.user_name }}</strong>
            <span v-if="game.kind === 'lottery'">
              {{ play.ticket_number }}
              <span v-if="play.from_booking" class="from-booking">จากคิว</span>
              <template v-if="play.lottery_result === 'won'">
                · ถูก {{ play.prize_name }}
                <template v-if="play.reward_type === 'coupon'"> · คูปองลด {{ play.coupon_discount_percent || 0 }}%</template>
                <template v-else-if="Number(play.points_won) > 0"> · +{{ Number(play.points_won).toLocaleString('th-TH') }} แต้ม</template>
              </template>
              <template v-else-if="game.drawn_at"> · ไม่ถูก</template>
              <template v-else> · รอออกผล</template>
              · {{ formatWhen(play.created_at) }}
            </span>
            <span v-else>
              ได้ {{ play.prize_name }}
              <template v-if="play.reward_type === 'coupon'"> · คูปองลด {{ play.coupon_discount_percent || 0 }}%{{ play.coupon_code ? ` (${play.coupon_code})` : '' }}</template>
              · {{ formatWhen(play.created_at) }}
            </span>
          </li>
        </ul>
      </section>
    </section>

    <form v-else class="create-form" @submit.prevent="editing ? saveGameEdit() : startGame()">
      <p v-if="editing" class="empty">แก้ไขเกม{{ liveKind }}ที่เปิดอยู่ · เปลี่ยนรูปแบบไม่ได้</p>
      <p v-else class="empty">ยังไม่มีเกมเปิดอยู่ เลือกรูปแบบด้านล่าง · ดูรอบเก่าได้ที่ประวัติเกมย้อนหลัง</p>
      <div v-if="!editing" class="kind-picks" role="radiogroup" aria-label="รูปแบบ">
        <button
          v-for="kind in ['wheel', 'egg', 'lottery', 'slot']"
          :key="kind"
          type="button"
          class="kind-pick"
          :class="{ on: form.kind === kind }"
          @click="setKind(kind)"
        >
          <i class="ti" :class="KIND_ICON[kind]" aria-hidden="true"></i>
          {{ KIND_LABEL[kind] }}
        </button>
      </div>
      <p v-else class="chip kind edit-kind">
        <i class="ti" :class="KIND_ICON[form.kind]" aria-hidden="true"></i>
        {{ KIND_LABEL[form.kind] }}
      </p>
      <div v-if="isLottery" class="ticket-source-box">
        <AdminSwitch
          v-model="formBookingTickets"
          label="แจกลอตเตอรี่ให้คิวที่ยืนยันชำระแล้ว"
          :hint="formBookingTickets
            ? 'ได้ 1 ใบต่อคิวอัตโนมัติ · ลูกค้าซื้อด้วยแต้มไม่ได้'
            : 'ปิดอยู่ · ลูกค้าใช้แต้มซื้อลอตเตอรี่'"
        />
      </div>
      <div class="form-grid">
        <label v-if="!formBookingTickets">
          {{ isSlot ? 'แต้มขั้นต่ำที่ต้องมี (จากการจอง)' : 'แต้มต่อการเล่น' }}
          <input v-model.number="form.play_cost" class="admin-input" type="number" min="1" step="1" required />
        </label>
        <label>
          สิ้นสุดเมื่อ
          <input v-model="form.ends_at" class="admin-input" type="datetime-local" required />
        </label>
      </div>
      <p v-if="isSlot" class="muted">ลูกค้าใช้แต้มจากการจอง · แทง 10 / 50 / 100 · ตั้งโอกาสออกรวม 100% และตัวคูณเมื่อออกซ้ำ 3 ช่อง</p>
      <template v-if="isSlot">
        <div v-for="(item, index) in form.prizes" :key="item.name" class="prize-edit">
          <div class="prize-edit-head">
            <strong>{{ item.name }}</strong>
          </div>
          <div class="form-grid">
            <label>
              โอกาสออก (%)
              <input v-model.number="item.weight" class="admin-input" type="number" min="1" max="100" step="1" required />
            </label>
            <label>
              คูณเมื่อออก 3 ช่อง
              <input v-model.number="item.points_reward" class="admin-input" type="number" min="1" max="9999" step="1" required />
            </label>
          </div>
        </div>
        <div class="chance-box" :class="{ warn: chanceTotal !== 100 }">
          <p>รวมโอกาสออก {{ chanceTotal }}% ต้องได้ 100%</p>
        </div>
      </template>
      <template v-else>
      <div v-for="(item, index) in form.prizes" :key="index" class="prize-edit">
        <div class="prize-edit-head">
          <strong>รางวัลที่ {{ index + 1 }}</strong>
          <button type="button" class="btn" :disabled="form.prizes.length <= minPrizes" @click="removePrize(index)">ลบ</button>
        </div>
        <label>
          ชื่อรางวัล
          <input v-model="item.name" class="admin-input" maxlength="40" required />
        </label>
        <div class="form-grid">
          <label v-if="!isLottery">
            โอกาสออก (%)
            <input v-model.number="item.weight" class="admin-input" type="number" min="1" max="100" step="1" required />
          </label>
          <label v-if="isLimited">
            จำนวนรางวัล
            <input v-model.number="item.quantity" class="admin-input" type="number" min="1" step="1" required />
          </label>
          <label>
            ประเภทรางวัล
            <select v-model="item.reward_type" class="admin-input">
              <option value="points">แต้ม</option>
              <option value="coupon">คูปองส่วนลด</option>
            </select>
          </label>
          <label v-if="item.reward_type !== 'coupon'">
            {{ isLottery ? 'แต้มรางวัล' : 'แต้มที่ลูกค้าได้' }}
            <input v-model.number="item.points_reward" class="admin-input" type="number" :min="isLottery ? 1 : 0" step="1" :required="isLottery" />
          </label>
          <label v-else>
            ส่วนลดคูปอง (%)
            <input v-model.number="item.coupon_discount_percent" class="admin-input" type="number" min="1" max="100" step="1" required />
          </label>
        </div>
        <p v-if="item.reward_type === 'coupon'" class="muted">คูปองจากรางวัลหมดอายุตามวันสิ้นสุดเกม</p>
      </div>
      </template>
      <div class="actions">
        <button v-if="!isSlot" type="button" class="btn" :disabled="form.prizes.length >= 8" @click="addPrize">เพิ่มรางวัล</button>
        <button v-if="editing" type="button" class="btn" :disabled="saving" @click="cancelEdit">ยกเลิกแก้ไข</button>
        <button type="submit" class="btn primary" :disabled="saving">
          {{ editing ? 'บันทึกการแก้ไข' : 'เปิดเกม' }}
        </button>
      </div>
      <p v-if="isSlot" class="muted">ออกซ้ำ 2 ช่องยังคืนเงินแทง (x1) เสมอ</p>
      <p v-else-if="isLottery" class="muted">เพิ่มได้หลายรางวัล เลือกเป็นแต้มหรือคูปองได้ · คูปองหมดอายุตามวันสิ้นสุดเกม · เลขที่ถูกมากรอกทีหลัง</p>
      <div v-else-if="isLimited" class="chance-box" :class="{ warn: chanceTotal > 100 }">
        <p>รวมโอกาสออก {{ chanceTotal }}% · ที่เหลือ {{ missChance }}% คือไม่ได้รางวัล</p>
        <div class="stock-bar" aria-hidden="true">
          <i :style="{ width: `${Math.min(100, chanceTotal)}%` }" />
        </div>
        <p v-if="editing" class="muted">แก้จำนวนได้ แต่ต้องไม่น้อยกว่าที่แจกไปแล้ว · ของที่เหลือจะปรับตามจำนวนใหม่</p>
        <p v-else class="muted">แต่ละครั้งมีโอกาสตามเปอร์เซ็นต์นี้จนกว่าจำนวนรางวัลของชิ้นนั้นจะหมด</p>
      </div>
      <div v-else class="chance-box" :class="{ warn: chanceTotal !== 100 }">
        <p>รวมโอกาสออก {{ chanceTotal }}% ต้องได้ 100%</p>
        <div class="stock-bar" aria-hidden="true">
          <i :style="{ width: `${Math.min(100, chanceTotal)}%` }" />
        </div>
      </div>
      <p v-if="!isLottery && !isSlot" class="muted">แต้มที่ได้เป็น 0 แปลว่าเป็นของรางวัลที่สาขาจัดให้เอง · คูปองจากรางวัลหมดอายุตามวันสิ้นสุดเกม</p>
    </form>

    <section class="past-block">
      <div class="block-head">
        <h4>ประวัติเกมย้อนหลัง</h4>
        <span v-if="pastGames.length" class="count">{{ pastGames.length }}</span>
      </div>
      <p class="muted">ดูรอบที่จบหรือยกเลิกแล้ว · ลบได้เพื่อไม่ให้ข้อมูลรกเซิร์ฟเวอร์</p>
      <p v-if="pastLoading" class="empty">กำลังโหลดประวัติ...</p>
      <p v-else-if="!pastGames.length" class="empty">ยังไม่มีเกมเก่า</p>
      <ul v-else class="past-list">
        <li v-for="item in pastGames" :key="item.id">
          <button type="button" class="past-item" :disabled="archiveLoading" @click="openArchive(item)">
            <span class="past-main">
              <strong>
                <i class="ti" :class="KIND_ICON[item.kind]" aria-hidden="true"></i>
                {{ KIND_LABEL[item.kind] || item.kind }}
              </strong>
              <span class="chip">{{ STATUS_LABEL[item.status] || item.status }}</span>
            </span>
            <span class="past-meta">
              {{ Number(item.play_count || 0).toLocaleString('th-TH') }} ครั้ง
              · เปิด {{ formatWhen(item.created_at) }}
            </span>
          </button>
        </li>
      </ul>
    </section>
    </template>

    <Teleport to="body">
      <div v-if="archiveOpen && archiveGame" class="archive-backdrop" @click.self="closeArchive">
        <div class="archive-modal" role="dialog" aria-modal="true" aria-labelledby="archive-title">
          <header class="archive-head">
            <div>
              <h3 id="archive-title">
                <i class="ti" :class="KIND_ICON[archiveGame.kind]" aria-hidden="true"></i>
                {{ KIND_LABEL[archiveGame.kind] || archiveGame.kind }}
              </h3>
              <p class="muted">
                {{ STATUS_LABEL[archiveGame.status] || archiveGame.status }}
                · เปิด {{ formatWhen(archiveGame.created_at) }}
                · สิ้นสุด {{ formatWhen(archiveGame.ends_at) }}
              </p>
            </div>
            <button type="button" class="btn" @click="closeArchive">ปิด</button>
          </header>

          <ul class="prize-cards archive-prizes">
            <li v-for="item in archivePrizes" :key="item.id">
              <div class="prize-top">
                <strong>{{ item.name }}</strong>
                <span v-if="rewardChip(item, archiveGame.kind)" class="chip">{{ rewardChip(item, archiveGame.kind) }}</span>
              </div>
              <p v-if="archiveGame.kind !== 'lottery'" class="muted">โอกาส {{ item.weight }}%</p>
              <p v-if="archiveGame.kind === 'egg'" class="muted">เหลือ {{ item.quantity_remaining }} จาก {{ item.quantity }}</p>
              <p v-if="item.winning_number" class="muted">เลขที่ออก {{ item.winning_number }}</p>
            </li>
          </ul>

          <section class="block">
            <div class="block-head">
              <h4>ประวัติการเล่น</h4>
              <span v-if="archivePlays.length" class="count">{{ archivePlays.length }}</span>
            </div>
            <p v-if="!archivePlays.length" class="empty">ไม่มีผู้เล่นในรอบนี้</p>
            <div v-else-if="archivePlaysAsTable" class="play-table-wrap">
              <table class="play-table">
                <thead>
                  <tr>
                    <th>ผู้เล่น</th>
                    <th v-if="archiveGame.kind === 'lottery'">เลข</th>
                    <th>ผล</th>
                    <th>แต้ม</th>
                    <th>เวลา</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(play, index) in archivePlays" :key="index">
                    <td>{{ play.user_name || '-' }}</td>
                    <td v-if="archiveGame.kind === 'lottery'" class="mono">{{ play.ticket_number || '-' }}</td>
                    <td>
                      <template v-if="archiveGame.kind === 'lottery'">
                        <template v-if="play.lottery_result === 'won'">ถูก · {{ play.prize_name }}</template>
                        <template v-else-if="archiveGame.drawn_at">ไม่ถูก</template>
                        <template v-else>รอออกผล</template>
                      </template>
                      <template v-else>{{ play.prize_name || 'ไม่ได้รางวัล' }}</template>
                    </td>
                    <td class="mono">
                      <template v-if="archiveGame.kind === 'lottery'">
                        {{ play.lottery_result === 'won' ? `+${Number(play.points_won || 0).toLocaleString('th-TH')}` : '—' }}
                      </template>
                      <template v-else>
                        -{{ Number(play.points_spent || 0).toLocaleString('th-TH') }}
                        <template v-if="Number(play.points_won) > 0"> / +{{ Number(play.points_won).toLocaleString('th-TH') }}</template>
                      </template>
                    </td>
                    <td class="muted-cell">{{ formatWhen(play.created_at) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <ul v-else class="play-list">
              <li v-for="(play, index) in archivePlays" :key="index">
                <strong>{{ play.user_name }}</strong>
                <span v-if="archiveGame.kind === 'lottery'">
                  {{ play.ticket_number }}
                  <template v-if="play.lottery_result === 'won'"> · ถูก {{ play.prize_name }}</template>
                  <template v-else-if="archiveGame.drawn_at"> · ไม่ถูก</template>
                  · {{ formatWhen(play.created_at) }}
                </span>
                <span v-else>ได้ {{ play.prize_name }} · {{ formatWhen(play.created_at) }}</span>
              </li>
            </ul>
          </section>

          <div class="actions archive-actions">
            <button type="button" class="btn danger-quiet" :disabled="archiveDeleting" @click="deleteArchiveGame">
              ลบประวัติเกมนี้
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.prize-admin { display: flex; flex-direction: column; gap: 20px; }
.member-head h3 { margin: 0; }
.muted { margin: 2px 0 0; color: var(--color-text-secondary); font-size: 13px; }
.load-line, .empty {
  margin: 0;
  padding: 18px 16px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--color-primary) 6%, #fff);
  color: var(--color-text-secondary);
  font-size: 13px;
}
.note {
  margin: 0;
  padding: 10px 14px;
  border: 1px solid var(--color-border);
  border-radius: 12px;
}
.note.ok { background: color-mix(in srgb, var(--color-success) 16%, white); }
.note.warn { background: color-mix(in srgb, var(--color-error) 14%, white); }
.live-game, .create-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
  border-radius: 18px;
  border: 1px solid color-mix(in srgb, var(--color-primary) 16%, var(--color-border));
  background: linear-gradient(165deg, color-mix(in srgb, var(--color-primary) 10%, #fff) 0%, #fff 38%);
}
.live-head { display: flex; gap: 8px; flex-wrap: wrap; }
.live-cost {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
}
.ticket-source-box {
  padding: 10px 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-elevated);
}
.from-booking {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 7px;
  border-radius: 999px;
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  color: var(--color-primary);
  background: color-mix(in srgb, var(--color-primary) 12%, transparent);
  vertical-align: 1px;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  background: color-mix(in srgb, var(--color-primary) 12%, #fff);
  color: var(--color-primary-dark);
}
.chip.on { background: color-mix(in srgb, var(--color-success) 16%, #fff); color: #14633a; }
.chip.kind { background: color-mix(in srgb, var(--color-primary) 18%, #fff); }
.edit-kind { align-self: flex-start; height: 34px; padding: 0 12px; font-size: 13px; }
.prize-cards, .play-list, .draw-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 10px;
}
.prize-cards {
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
}
.prize-cards li, .draw-box, .prize-edit {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 14px;
  border-radius: 16px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
}
.prize-top { display: flex; justify-content: space-between; gap: 8px; align-items: flex-start; }
.prize-top strong, .draw-box h4, .prize-edit-head strong { margin: 0; font-size: 15px; }
.draw-box h4 { font-size: 16px; }
.drawn-num {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.12em;
  font-variant-numeric: tabular-nums;
}
.stock-bar {
  height: 8px;
  border-radius: 999px;
  background: #f1ece8;
  overflow: hidden;
}
.stock-bar i {
  display: block;
  height: 100%;
  background: var(--color-primary);
}
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
.actions .btn, .draw-box .btn {
  min-height: 40px;
}
.btn.danger-quiet { color: #9a4458; }
.block { display: flex; flex-direction: column; gap: 10px; }
.block-head { display: flex; align-items: baseline; gap: 8px; }
.block-head h4 { margin: 0; font-size: 15px; font-weight: 700; }
.count {
  min-width: 22px;
  height: 22px;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--color-primary);
  color: var(--color-on-primary);
  font-size: 12px;
  font-weight: 700;
  display: inline-grid;
  place-items: center;
}
.play-list li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--color-surface-elevated);
  border: 1px solid var(--color-border);
}
.play-list strong { font-size: 14px; }
.play-list span { color: var(--color-text-secondary); font-size: 13px; text-align: right; }
.play-table-wrap {
  max-height: min(420px, 55vh);
  overflow: auto;
  border: 1px solid var(--color-border);
  border-radius: 14px;
  background: var(--color-surface-elevated);
  -webkit-overflow-scrolling: touch;
}
.play-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.play-table th,
.play-table td {
  padding: 10px 12px;
  text-align: left;
  border-bottom: 1px solid var(--color-border);
  vertical-align: top;
}
.play-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: color-mix(in srgb, var(--color-primary) 10%, #fff);
  font-size: 12px;
  font-weight: 700;
  color: var(--color-text-secondary);
  white-space: nowrap;
}
.play-table tbody tr:last-child td { border-bottom: 0; }
.play-table .mono {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.play-table .muted-cell {
  color: var(--color-text-secondary);
  white-space: nowrap;
  font-size: 12px;
}
.kind-picks { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
@media (min-width: 640px) {
  .kind-picks { grid-template-columns: repeat(4, 1fr); }
}
.kind-pick {
  min-height: 48px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border: 1px solid var(--color-border);
  border-radius: 14px;
  background: #fff;
  color: var(--color-text-primary);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
.kind-pick i { font-size: 18px; }
.kind-pick.on {
  border-color: color-mix(in srgb, var(--color-primary) 40%, var(--color-border));
  background: color-mix(in srgb, var(--color-primary) 12%, #fff);
  color: var(--color-primary-dark);
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 10px;
}
.create-form label, .draw-box label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}
.prize-edit-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.chance-box {
  display: grid;
  gap: 8px;
  padding: 12px 14px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--color-primary) 8%, #fff);
}
.chance-box p { margin: 0; font-size: 13px; }
.chance-box.warn { background: color-mix(in srgb, var(--color-error) 12%, white); color: var(--color-error); }
.past-block {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border-radius: 18px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
}
.past-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
}
.past-item {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;
  border: 1px solid var(--color-border);
  border-radius: 14px;
  background: #fff;
  text-align: left;
  font: inherit;
  color: inherit;
  cursor: pointer;
}
.past-item:hover {
  border-color: color-mix(in srgb, var(--color-primary) 35%, var(--color-border));
  background: color-mix(in srgb, var(--color-primary) 6%, #fff);
}
.past-item:disabled { opacity: .6; cursor: wait; }
.past-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.past-main strong {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
}
.past-meta {
  color: var(--color-text-secondary);
  font-size: 12px;
}
.archive-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2200;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgba(20, 16, 14, 0.45);
}
.archive-modal {
  width: min(720px, 100%);
  max-height: min(86vh, 900px);
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
  border-radius: 18px;
  background: #fff;
  border: 1px solid var(--color-border);
  box-shadow: 0 18px 40px rgba(28, 20, 16, 0.18);
}
.archive-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
}
.archive-head h3 {
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 18px;
}
.archive-prizes { margin-top: 2px; }
.archive-actions { justify-content: flex-end; }
</style>
