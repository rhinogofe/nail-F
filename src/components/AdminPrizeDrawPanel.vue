<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import api from '../api/axios'
import { SYMBOLS, slotPrizeName } from '../constants/symbols'

const props = defineProps({
  active: { type: Boolean, default: false },
})

const KIND_LABEL = { wheel: 'วงล้อ', egg: 'ทุบไข่', lottery: 'ล็อตเตอรี่', slot: 'สล็อต' }
const KIND_ICON = { wheel: 'ti-circle-dashed', egg: 'ti-egg', lottery: 'ti-ticket', slot: 'ti-dice' }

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
const missChance = computed(() => Math.max(0, 100 - chanceTotal.value))
const isLimited = computed(() => form.value.kind === 'egg')
const isLottery = computed(() => form.value.kind === 'lottery')
const isSlot = computed(() => form.value.kind === 'slot')
const minPrizes = computed(() => (isLimited.value || isLottery.value ? 1 : 2))
const liveKind = computed(() => KIND_LABEL[game.value?.kind] || game.value?.kind || '')

function stockPct(item) {
  const total = Number(item.quantity) || 0
  const left = Number(item.quantity_remaining) || 0
  if (total <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((left / total) * 100)))
}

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
  if (!isSlot.value && !isLottery.value && isLimited.value && chanceTotal.value > 100) {
    errorMessage.value = `โอกาสออกรวมกันต้องไม่เกิน 100% ตอนนี้ได้ ${chanceTotal.value}%`
    return
  }
  if (!isSlot.value && !isLottery.value && !isLimited.value && chanceTotal.value !== 100) {
    errorMessage.value = `โอกาสออกรวมกันต้องได้ 100% ตอนนี้ได้ ${chanceTotal.value}%`
    return
  }
  if (isSlot.value) {
    if (chanceTotal.value !== 100) {
      errorMessage.value = `โอกาสออกรวมกันต้องได้ 100% ตอนนี้ได้ ${chanceTotal.value}%`
      return
    }
    const playCost = Math.round(Number(form.value.play_cost))
    if (!Number.isInteger(playCost) || playCost < 1) {
      errorMessage.value = 'กำหนดแต้มขั้นต่ำอย่างน้อย 1'
      return
    }
    const next = slotPrizesFromDefaults().map((item, index) => ({
      ...item,
      weight: Math.round(Number(form.value.prizes[index]?.weight)),
      points_reward: Math.round(Number(form.value.prizes[index]?.points_reward)),
    }))
    if (next.some((item) => !Number.isInteger(item.weight) || item.weight < 1 || item.weight > 100)) {
      errorMessage.value = 'โอกาสออกต้องเป็น 1 ถึง 100 ทุกสัญลักษณ์'
      return
    }
    if (next.some((item) => !Number.isInteger(item.points_reward) || item.points_reward < 1)) {
      errorMessage.value = 'ใส่ตัวคูณอย่างน้อย 1 ทุกสัญลักษณ์'
      return
    }
    form.value.prizes = next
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
  if (kind === 'slot') {
    form.value.prizes = slotPrizesFromDefaults()
    form.value.play_cost = 10
    return
  }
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
    <div class="member-head">
      <div>
        <h3>สุ่มรางวัล</h3>
        <p class="muted">เปิดได้ครั้งละ 1 แบบ ต้องกำหนดเวลาสิ้นสุด หรือกดยกเลิกก่อนเลือกรูปแบบใหม่</p>
      </div>
    </div>
    <p v-if="errorMessage" class="note warn">{{ errorMessage }}</p>
    <p v-if="notice" class="note ok">{{ notice }}</p>
    <p v-if="loading" class="load-line">กำลังโหลด...</p>

    <section v-else-if="game?.status === 'active'" class="live-game">
      <header class="live-head">
        <span class="chip on">กำลังเปิด</span>
        <span class="chip kind">
          <i class="ti" :class="KIND_ICON[game.kind]" aria-hidden="true"></i>
          {{ liveKind }}
        </span>
      </header>
      <p class="live-cost">
        {{ game.kind === 'slot'
          ? `แต้มขั้นต่ำ ${Number(game.play_cost).toLocaleString('th-TH')} · แทง 10 / 50 / 100`
          : `${Number(game.play_cost).toLocaleString('th-TH')} แต้มต่อการเล่น` }}
      </p>
      <p class="muted">สิ้นสุด {{ formatWhen(game.ends_at) }}</p>
      <p v-if="game.kind === 'slot'" class="muted">ใช้แต้มจากการจอง · ออกซ้ำ 3 ช่องคูณตามตาราง</p>

      <ul class="prize-cards">
        <li v-for="item in prizes" :key="item.id">
          <div class="prize-top">
            <strong>{{ item.name }}</strong>
            <span v-if="Number(item.points_reward) > 0" class="chip">
              {{ game.kind === 'slot' ? `x${item.points_reward}` : `${item.points_reward} แต้ม` }}
            </span>
          </div>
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
          <p class="muted">{{ item.points_reward }} แต้ม</p>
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
        <button type="button" class="btn danger-quiet" :disabled="saving" @click="cancelGame">ยกเลิกเกมนี้</button>
      </div>

      <section v-if="game.kind !== 'slot'" class="block">
        <div class="block-head">
          <h4>{{ game.kind === 'lottery' ? 'ใบลอตเตอรี่' : 'ผู้ที่เล่นล่าสุด' }}</h4>
          <span v-if="plays.length" class="count">{{ plays.length }}</span>
        </div>
        <p v-if="!plays.length" class="empty">ยังไม่มีคนเล่น</p>
        <ul v-else class="play-list">
          <li v-for="(play, index) in plays" :key="index">
            <strong>{{ play.user_name }}</strong>
            <span v-if="game.kind === 'lottery'">
              {{ play.ticket_number }}
              <template v-if="play.lottery_result === 'won'"> · ถูกรางวัล {{ play.prize_name }}</template>
              <template v-else-if="game.drawn_at"> · ไม่ถูก</template>
            </span>
            <span v-else>ได้ {{ play.prize_name }}</span>
          </li>
        </ul>
      </section>
    </section>

    <form v-else class="create-form" @submit.prevent="startGame">
      <p v-if="game" class="empty">เกมก่อนหน้า{{ game.status === 'cancelled' ? 'ถูกยกเลิก' : 'สิ้นสุดแล้ว' }} เลือกรูปแบบใหม่ได้</p>
      <div class="kind-picks" role="radiogroup" aria-label="รูปแบบ">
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
      <div class="form-grid">
        <label>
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
            {{ isLottery ? 'แต้มรางวัล' : 'แต้มที่ลูกค้าได้' }}
            <input v-model.number="item.points_reward" class="admin-input" type="number" :min="isLottery ? 1 : 0" step="1" :required="isLottery" />
          </label>
        </div>
      </div>
      </template>
      <div class="actions">
        <button v-if="!isSlot" type="button" class="btn" :disabled="form.prizes.length >= 8" @click="addPrize">เพิ่มรางวัล</button>
        <button type="submit" class="btn primary" :disabled="saving">เปิดเกม</button>
      </div>
      <p v-if="isSlot" class="muted">ออกซ้ำ 2 ช่องยังคืนเงินแทง (x1) เสมอ</p>
      <p v-else-if="isLottery" class="muted">เพิ่มได้หลายรางวัล เช่น รางวัลที่ 1 ได้ 100 แต้ม รางวัลที่ 2 ได้ 50 แต้ม เลขที่ถูกของแต่ละรางวัลมากรอกทีหลัง ลูกค้าเห็นแต้มตอนซื้อ</p>
      <div v-else-if="isLimited" class="chance-box" :class="{ warn: chanceTotal > 100 }">
        <p>รวมโอกาสออก {{ chanceTotal }}% · ที่เหลือ {{ missChance }}% คือไม่ได้รางวัล</p>
        <div class="stock-bar" aria-hidden="true">
          <i :style="{ width: `${Math.min(100, chanceTotal)}%` }" />
        </div>
        <p class="muted">แต่ละครั้งมีโอกาสตามเปอร์เซ็นต์นี้จนกว่าจำนวนรางวัลของชิ้นนั้นจะหมด</p>
      </div>
      <div v-else class="chance-box" :class="{ warn: chanceTotal !== 100 }">
        <p>รวมโอกาสออก {{ chanceTotal }}% ต้องได้ 100%</p>
        <div class="stock-bar" aria-hidden="true">
          <i :style="{ width: `${Math.min(100, chanceTotal)}%` }" />
        </div>
      </div>
      <p v-if="!isLottery && !isSlot" class="muted">แต้มที่ได้เป็น 0 แปลว่าเป็นของรางวัลที่สาขาจัดให้เอง</p>
    </form>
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
</style>
