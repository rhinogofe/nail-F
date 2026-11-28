<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import api from '../api/axios'

const props = defineProps({
  active: { type: Boolean, default: false },
})

const KIND_LABEL = { wheel: 'วงล้อ', egg: 'ทุบไข่', lottery: 'ล็อตเตอรี่' }

const loading = ref(false)
const saving = ref(false)
const errorMessage = ref('')
const notice = ref('')
const game = ref(null)
const prizes = ref([])
const plays = ref([])
const form = ref(emptyForm())

function emptyForm() {
  const end = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
  end.setMinutes(end.getMinutes() - end.getTimezoneOffset())
  return {
    kind: 'wheel',
    play_cost: 10,
    ends_at: end.toISOString().slice(0, 16),
    prizes: [
      { name: '', weight: 50, points_reward: 0 },
      { name: '', weight: 50, points_reward: 0 },
    ],
  }
}

const drawNumbers = reactive({})
const drawing = ref(false)
const chanceTotal = computed(() => form.value.prizes.reduce((sum, item) => sum + (Number(item.weight) || 0), 0))
const isLimited = computed(() => form.value.kind === 'egg')
const isLottery = computed(() => form.value.kind === 'lottery')
const minPrizes = computed(() => (isLimited.value || isLottery.value ? 1 : 2))

function addPrize() {
  if (form.value.prizes.length >= 8) return
  if (isLottery.value) {
    form.value.prizes.push({ name: `รางวัลที่ ${form.value.prizes.length + 1}`, weight: 1, points_reward: '' })
    return
  }
  if (isLimited.value) {
    form.value.prizes.push({ name: '', weight: 1, quantity: 1, points_reward: 0 })
    return
  }
  const used = form.value.prizes.reduce((sum, item) => sum + (Number(item.weight) || 0), 0)
  form.value.prizes.push({ name: '', weight: used >= 100 ? 1 : Math.max(1, 100 - used), points_reward: 0 })
}

function removePrize(index) {
  if (form.value.prizes.length <= minPrizes.value) return
  form.value.prizes.splice(index, 1)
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
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดเกมไม่สำเร็จ'
  } finally {
    loading.value = false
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

async function startGame() {
  if (saving.value) return
  if (!isLottery.value && isLimited.value && chanceTotal.value > 100) {
    errorMessage.value = `โอกาสออกรวมกันต้องไม่เกิน 100% ตอนนี้ได้ ${chanceTotal.value}%`
    return
  }
  if (!isLottery.value && !isLimited.value && chanceTotal.value !== 100) {
    errorMessage.value = `โอกาสออกรวมกันต้องได้ 100% ตอนนี้ได้ ${chanceTotal.value}%`
    return
  }
  if (isLottery.value) {
    const next = form.value.prizes.map((item, index) => ({
      name: String(item.name || '').trim() || `รางวัลที่ ${index + 1}`,
      weight: 1,
      points_reward: Math.round(Number(item.points_reward)),
    }))
    if (!next.length || next.some((item) => !Number.isInteger(item.points_reward) || item.points_reward < 1)) {
      errorMessage.value = 'ใส่แต้มรางวัลอย่างน้อย 1 ทุกรางวัล'
      return
    }
    form.value.prizes = next
  }
  saving.value = true
  errorMessage.value = ''
  notice.value = ''
  try {
    await api.post('/api/admin/prizes/games', {
      kind: form.value.kind,
      play_cost: Number(form.value.play_cost),
      ends_at: new Date(form.value.ends_at).toISOString(),
      prizes: form.value.prizes.map((item) => ({
        name: item.name,
        weight: Number(item.weight),
        quantity: isLimited.value ? Number(item.quantity) : null,
        points_reward: Number(item.points_reward || 0),
      })),
    })
    notice.value = 'เปิดเกมแล้ว'
    form.value = emptyForm()
    await loadCurrent()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'เปิดเกมไม่สำเร็จ'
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
  if (kind === 'lottery') {
    if (!form.value.prizes.length) {
      form.value.prizes = [{ name: 'รางวัลที่ 1', weight: 1, points_reward: '' }]
    }
    form.value.prizes.forEach((item, index) => {
      if (!String(item.name || '').trim()) item.name = `รางวัลที่ ${index + 1}`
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
    <div class="admin-section-head">
      <h3>สุ่มรางวัล</h3>
      <p class="muted">เปิดได้ครั้งละ 1 แบบ ต้องกำหนดเวลาสิ้นสุด หรือกดยกเลิกก่อนเลือกรูปแบบใหม่</p>
    </div>
    <p v-if="errorMessage" class="note warn">{{ errorMessage }}</p>
    <p v-if="notice" class="note ok">{{ notice }}</p>
    <p v-if="loading" class="muted">กำลังโหลด...</p>

    <section v-else-if="game?.status === 'active'" class="card">
      <h4>{{ KIND_LABEL[game.kind] || game.kind }} กำลังเปิด</h4>
      <p class="muted">ใช้ {{ game.play_cost }} แต้มต่อการเล่น · สิ้นสุด {{ formatWhen(game.ends_at) }}</p>
      <ul>
        <li v-for="item in prizes" :key="item.id">
          <template v-if="game.kind === 'lottery'">{{ item.name }} · ได้ {{ item.points_reward }} แต้ม</template>
          <template v-else>
            {{ item.name }} · โอกาส {{ item.weight }}%
            <template v-if="game.kind !== 'wheel'"> · เหลือ {{ item.quantity_remaining }} จาก {{ item.quantity }}</template>
            <template v-if="Number(item.points_reward) > 0"> · ได้ {{ item.points_reward }} แต้ม</template>
          </template>
        </li>
      </ul>
      <div v-if="game.kind === 'lottery'" class="draw-list">
        <div v-for="item in prizes" :key="item.id" class="draw-box">
          <p v-if="item.winning_number" class="muted">{{ item.name }} · {{ item.points_reward }} แต้ม · เลขที่ออก {{ item.winning_number }}</p>
          <template v-else>
            <p class="muted">{{ item.name }} · {{ item.points_reward }} แต้ม · เลขที่ถูกมากรอกทีหลังได้</p>
            <button type="button" class="btn primary" :disabled="drawing || !plays.length" @click="drawGame(item, true)">สุ่มจากเลขที่ลูกค้ามี</button>
            <label>
              หรือกรอกเลข 6 หลัก
              <input v-model="drawNumbers[item.id]" class="admin-input" maxlength="6" inputmode="numeric" placeholder="000000" />
            </label>
            <button type="button" class="btn" :disabled="drawing" @click="drawGame(item, false)">ออกเลขรางวัลนี้</button>
          </template>
        </div>
      </div>
      <button type="button" class="btn" :disabled="saving" @click="cancelGame">ยกเลิกเกมนี้</button>
      <h4>{{ game.kind === 'lottery' ? 'ใบลอตเตอรี่' : 'ผู้ที่เล่นล่าสุด' }}</h4>
      <p v-if="!plays.length" class="muted">ยังไม่มีคนเล่น</p>
      <ul>
        <li v-for="(play, index) in plays" :key="index">
          <template v-if="game.kind === 'lottery'">
            {{ play.user_name }} · {{ play.ticket_number }}
            <template v-if="play.lottery_result === 'won'"> · ถูกรางวัล {{ play.prize_name }}</template>
            <template v-else-if="game.drawn_at"> · ไม่ถูก</template>
          </template>
          <template v-else>{{ play.user_name }} ได้ {{ play.prize_name }}</template>
        </li>
      </ul>
    </section>

    <form v-else class="card" @submit.prevent="startGame">
      <p v-if="game" class="muted">เกมก่อนหน้า{{ game.status === 'cancelled' ? 'ถูกยกเลิก' : 'สิ้นสุดแล้ว' }} เลือกรูปแบบใหม่ได้</p>
      <label>
        รูปแบบ
        <select v-model="form.kind" class="admin-input">
          <option value="wheel">วงล้อ</option>
          <option value="egg">ทุบไข่</option>
          <option value="lottery">ล็อตเตอรี่</option>
        </select>
      </label>
      <label>
        แต้มต่อการเล่น
        <input v-model.number="form.play_cost" class="admin-input" type="number" min="1" step="1" required />
      </label>
      <label>
        สิ้นสุดเมื่อ
        <input v-model="form.ends_at" class="admin-input" type="datetime-local" required />
      </label>
      <div v-for="(item, index) in form.prizes" :key="index" class="prize-row">
        <label>
          ชื่อรางวัล
          <input v-model="item.name" class="admin-input" maxlength="40" required />
        </label>
        <label v-if="!isLottery">
          โอกาสออก (%)
          <input v-model.number="item.weight" class="admin-input" type="number" min="1" max="100" step="1" required />
        </label>
        <label v-if="isLimited">
          จำนวนรางวัล
          <input v-model.number="item.quantity" class="admin-input" type="number" min="1" step="1" required />
        </label>
        <label>
          {{ isLottery ? 'แต้มรางวัล' : 'แต้มที่ลูกค้าได้' }}
          <input v-model.number="item.points_reward" class="admin-input" type="number" :min="isLottery ? 1 : 0" step="1" :required="isLottery" />
        </label>
        <button type="button" class="btn" :disabled="form.prizes.length <= minPrizes" @click="removePrize(index)">ลบ</button>
      </div>
      <div class="actions">
        <button type="button" class="btn" :disabled="form.prizes.length >= 8" @click="addPrize">เพิ่มรางวัล</button>
        <button type="submit" class="btn primary" :disabled="saving">เปิดเกม</button>
      </div>
      <p v-if="isLottery" class="muted">เพิ่มได้หลายรางวัล เช่น รางวัลที่ 1 ได้ 100 แต้ม รางวัลที่ 2 ได้ 50 แต้ม เลขที่ถูกของแต่ละรางวัลมากรอกทีหลัง ลูกค้าเห็นแต้มตอนซื้อ</p>
      <p v-else-if="isLimited" class="muted" :class="{ 'chance-warn': chanceTotal > 100 }">
        รวมโอกาสออก {{ chanceTotal }}% ที่เหลือ {{ Math.max(0, 100 - chanceTotal) }}% คือไม่ได้รางวัล
        แต่ละครั้งมีโอกาสตามเปอร์เซ็นต์นี้จนกว่าจำนวนรางวัลของชิ้นนั้นจะหมด
      </p>
      <p v-else class="muted" :class="{ 'chance-warn': chanceTotal !== 100 }">รวมโอกาสออก {{ chanceTotal }}% ต้องได้ 100%</p>
      <p v-if="!isLottery" class="muted">แต้มที่ได้เป็น 0 แปลว่าเป็นของรางวัลที่สาขาจัดให้เอง</p>
    </form>
  </div>
</template>

<style scoped>
.prize-admin { display: flex; flex-direction: column; gap: 12px; }
.card, .note {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 12px;
  background: var(--color-surface-elevated);
}
.card { display: flex; flex-direction: column; gap: 10px; }
.card label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
.prize-row, .actions { display: flex; gap: 8px; flex-wrap: wrap; }
.prize-row label { display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 120px; font-size: 13px; }
.prize-row .btn { align-self: end; }
.draw-list, .draw-box { display: flex; flex-direction: column; gap: 8px; }
.muted { margin: 0; color: var(--color-text-muted); font-size: 13px; }
.chance-warn { color: var(--color-error); font-weight: 700; }
.note { margin: 0; }
.note.ok { background: color-mix(in srgb, var(--color-success) 16%, white); }
.note.warn { background: color-mix(in srgb, var(--color-error) 14%, white); }
ul { margin: 0; padding-left: 18px; }
h4 { margin: 0; }
</style>
