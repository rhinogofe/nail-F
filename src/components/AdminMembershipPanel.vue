<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import api from '../api/axios'
import AdminCalendarStatChips from './AdminCalendarStatChips.vue'
import { useShopRoute } from '../composables/useShopRoute'
import { useShopRealtime } from '../composables/useShopRealtime'

const thMonths = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
const serviceWeekdays = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']

function todayYmd() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function todayYm() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function buildCalendarWeeks(monthYm) {
  const [y, m] = monthYm.split('-').map(Number)
  const lastDay = new Date(y, m, 0).getDate()
  const startPad = new Date(y, m - 1, 1).getDay()
  const weeks = []
  let week = Array.from({ length: startPad }, () => null)

  for (let day = 1; day <= lastDay; day++) {
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    week.push({ day, iso, isToday: iso === todayYmd() })
    if (week.length === 7) {
      weeks.push(week)
      week = []
    }
  }
  if (week.length) {
    while (week.length < 7) week.push(null)
    weeks.push(week)
  }
  return weeks
}

const { shopSlug } = useShopRoute()

const props = defineProps({
  active: { type: Boolean, default: false },
})

const packages = ref([])
const orders = ref([])
const slipUrls = ref({})
const loading = ref(false)
const saving = ref(false)
const errorMessage = ref('')
const notice = ref('')
const editingId = ref('')
const formOpen = ref(false)
const giftOpen = ref(false)
const form = ref(emptyForm())
const gift = ref(emptyGift())
const members = ref([])
const memberQuery = ref('')
const memberLoading = ref(false)

const usageMonth = ref(todayYm())
const usageDaySummary = ref({})
const usageMonthVisitCount = ref(0)
const usageMonthCreditQueueCount = ref(0)
const usageMonthCreditsUsed = ref(0)
const usageLoading = ref(false)

function emptyForm() {
  return { name: '', kind: 'visits', price: 0, quantity: 10, valid_days: '', is_active: true }
}

function emptyGift() {
  return { package_id: '', user_id: '', user_name: '' }
}

function validDaysText(item) {
  const days = Number(item?.valid_days)
  if (!Number.isInteger(days) || days < 1) return 'ไม่หมดอายุ'
  return `ใช้ได้ ${days} วันหลังได้รับ`
}

function expiresText(item) {
  if (!item?.expires_at) return ''
  const date = new Date(item.expires_at)
  if (Number.isNaN(date.getTime())) return ''
  return `หมดอายุ ${date.toLocaleDateString('th-TH', { dateStyle: 'medium' })}`
}

function kindLabel(kind) {
  return kind === 'credits' ? 'เครดิต' : 'จำนวนครั้ง'
}

function quantityText(item) {
  const unit = item.kind === 'credits' ? 'เครดิต' : 'ครั้ง'
  return `${Number(item.quantity).toLocaleString('th-TH')} ${unit}`
}

function priceText(item) {
  return `${Number(item.price).toLocaleString('th-TH')} บาท`
}

function statusLabel(item) {
  if (item.status === 'pending') return item.slip_status === 'pending' ? 'สลิปรอตรวจ' : 'รอยืนยัน'
  if (item.status === 'active') return 'ใช้งานอยู่'
  return 'ปฏิเสธแล้ว'
}

function remainingText(item) {
  if (item.status !== 'active') return ''
  const left = Number(item.kind === 'credits' ? item.credits_remaining : item.visits_remaining) || 0
  if (left <= 0) return ''
  const unit = item.kind === 'credits' ? 'เครดิต' : 'ครั้ง'
  return `เหลือ ${left.toLocaleString('th-TH')} ${unit}`
}

const pendingOrders = computed(() => (orders.value || []).filter((item) => item.status === 'pending'))
const settledOrders = computed(() => (orders.value || []).filter((item) => item.status !== 'pending'))

function clearSlipUrls() {
  for (const url of Object.values(slipUrls.value)) URL.revokeObjectURL(url)
  slipUrls.value = {}
}

async function loadSlipPreviews(list) {
  clearSlipUrls()
  const next = {}
  await Promise.all((list || []).filter((item) => item.slip_filename).map(async (item) => {
    try {
      const { data } = await api.get(`/api/admin/membership/orders/${item.id}/slip`, {
        responseType: 'blob',
        params: { v: item.slip_filename },
      })
      next[item.id] = URL.createObjectURL(data)
    } catch {
      next[item.id] = ''
    }
  }))
  slipUrls.value = next
}

const usageMonthLabel = computed(() => {
  const [y, m] = usageMonth.value.split('-').map(Number)
  return `${thMonths[m - 1]} ${y + 543}`
})

const usageCalendarWeeks = computed(() => buildCalendarWeeks(usageMonth.value))

const usageLegendItems = [
  { key: 'visits', icon: 'ti-ticket', title: 'คิวครั้ง', tone: 'primary' },
  { key: 'credits', icon: 'ti-coin', title: 'เครดิตใช้', tone: 'warning' },
]

function usageDayStats(iso) {
  return usageDaySummary.value[iso] || {
    visit_count: 0,
    credit_queue_count: 0,
    credits_used: 0,
  }
}

function usageDayHasData(iso) {
  const stats = usageDayStats(iso)
  return stats.visit_count > 0 || stats.credit_queue_count > 0 || stats.credits_used > 0
}

function formatUsageCount(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return ''
  return n.toLocaleString('th-TH')
}

function formatUsageCreditsCell(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return ''
  if (n >= 10000) return `${Math.round(n / 1000)}k`
  if (n >= 1000) {
    const k = n / 1000
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1).replace(/\.0$/, '')}k`
  }
  return n.toLocaleString('th-TH')
}

function usageDayChipItems(iso) {
  const stats = usageDayStats(iso)
  return [
    {
      key: 'visits',
      icon: 'ti-ticket',
      value: stats.visit_count,
      text: formatUsageCount(stats.visit_count),
      title: `คิวเมมเบอร์ครั้ง ${formatUsageCount(stats.visit_count)} คิว`,
      tone: 'primary',
    },
    {
      key: 'credits',
      icon: 'ti-coin',
      value: stats.credits_used,
      text: formatUsageCreditsCell(stats.credits_used),
      title: `เครดิตใช้ ${formatUsageCount(stats.credits_used)}`,
      tone: 'warning',
    },
  ]
}

function shiftUsageMonth(delta) {
  const [y, m] = usageMonth.value.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  usageMonth.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  void loadUsageSummary()
}

async function loadUsageSummary() {
  if (!props.active) return
  usageLoading.value = true
  try {
    const { data } = await api.get('/api/admin/membership/usage-summary', {
      params: { month: usageMonth.value },
    })
    const map = {}
    for (const row of data?.days || []) map[row.date] = row
    usageDaySummary.value = map
    usageMonthVisitCount.value = Number(data?.month_visit_count) || 0
    usageMonthCreditQueueCount.value = Number(data?.month_credit_queue_count) || 0
    usageMonthCreditsUsed.value = Number(data?.month_credits_used) || 0
  } catch {
    usageDaySummary.value = {}
    usageMonthVisitCount.value = 0
    usageMonthCreditQueueCount.value = 0
    usageMonthCreditsUsed.value = 0
  } finally {
    usageLoading.value = false
  }
}

async function loadAll() {
  if (!props.active) return
  loading.value = true
  errorMessage.value = ''
  try {
    const [packageRes, orderRes] = await Promise.all([
      api.get('/api/admin/membership/packages'),
      api.get('/api/admin/membership/orders'),
    ])
    packages.value = packageRes.data?.packages || []
    orders.value = orderRes.data?.orders || []
    await loadSlipPreviews(orders.value)
    await loadUsageSummary()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดเมมเบอร์ไม่สำเร็จ'
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editingId.value = ''
  form.value = emptyForm()
  errorMessage.value = ''
  formOpen.value = true
}

function editPackage(item) {
  editingId.value = item.id
  form.value = {
    name: item.name,
    kind: item.kind,
    price: Number(item.price),
    quantity: Number(item.quantity),
    valid_days: item.valid_days || '',
    is_active: item.is_active !== false,
  }
  errorMessage.value = ''
  formOpen.value = true
}

function closeForm() {
  if (saving.value) return
  formOpen.value = false
  editingId.value = ''
  form.value = emptyForm()
}

async function savePackage() {
  if (saving.value) return
  saving.value = true
  errorMessage.value = ''
  notice.value = ''
  const payload = {
    name: form.value.name,
    kind: form.value.kind,
    price: Number(form.value.price),
    quantity: Number(form.value.quantity),
    valid_days: Number.isInteger(Number(form.value.valid_days)) && Number(form.value.valid_days) > 0 ? Number(form.value.valid_days) : null,
    is_active: form.value.is_active,
  }
  try {
    if (editingId.value) {
      await api.patch(`/api/admin/membership/packages/${editingId.value}`, payload)
      notice.value = 'บันทึกแพ็กเกจแล้ว'
    } else {
      await api.post('/api/admin/membership/packages', payload)
      notice.value = 'สร้างแพ็กเกจแล้ว'
    }
    formOpen.value = false
    editingId.value = ''
    form.value = emptyForm()
    await loadAll()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'บันทึกไม่สำเร็จ'
  } finally {
    saving.value = false
  }
}

async function removePackage(item) {
  errorMessage.value = ''
  notice.value = ''
  try {
    const { data } = await api.delete(`/api/admin/membership/packages/${item.id}`)
    notice.value = data?.message || 'ลบแพ็กเกจแล้ว'
    if (editingId.value === item.id) closeForm()
    await loadAll()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ลบไม่สำเร็จ'
  }
}

async function confirmOrder(item) {
  errorMessage.value = ''
  try {
    const { data } = await api.post(`/api/admin/membership/orders/${item.id}/confirm`)
    notice.value = data?.message || 'เปิดใช้แล้ว'
    await loadAll()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ยืนยันไม่สำเร็จ'
  }
}

async function searchMembers() {
  memberLoading.value = true
  try {
    const { data } = await api.get('/api/admin/membership/members', {
      params: { q: memberQuery.value.trim() },
    })
    members.value = data?.members || []
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ค้นหาสมาชิกไม่สำเร็จ'
  } finally {
    memberLoading.value = false
  }
}

function openGift() {
  gift.value = emptyGift()
  memberQuery.value = ''
  members.value = []
  errorMessage.value = ''
  giftOpen.value = true
  void searchMembers()
}

function closeGift() {
  if (saving.value) return
  giftOpen.value = false
  gift.value = emptyGift()
}

function pickMember(item) {
  gift.value.user_id = item.id
  gift.value.user_name = item.name
}

async function giftMembership() {
  if (saving.value) return
  if (!gift.value.package_id || !gift.value.user_id) {
    errorMessage.value = 'เลือกแพ็กเกจและสมาชิก'
    return
  }
  saving.value = true
  errorMessage.value = ''
  notice.value = ''
  try {
    const { data } = await api.post('/api/admin/membership/gift', {
      package_id: gift.value.package_id,
      user_id: gift.value.user_id,
    })
    notice.value = data?.message || 'มอบเมมเบอร์แล้ว'
    giftOpen.value = false
    gift.value = emptyGift()
    await loadAll()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'มอบเมมเบอร์ไม่สำเร็จ'
  } finally {
    saving.value = false
  }
}

async function rejectOrder(item) {
  errorMessage.value = ''
  try {
    const { data } = await api.post(`/api/admin/membership/orders/${item.id}/reject`)
    notice.value = data?.message || 'ปฏิเสธแล้ว'
    await loadAll()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ปฏิเสธไม่สำเร็จ'
  }
}

watch(() => props.active, (open) => {
  if (open) void loadAll()
})
useShopRealtime({
  enabled: computed(() => props.active),
  shopSlug,
  auth: true,
  onChange: (event) => {
    if (!props.active) return
    if (event?.type === 'membership_slip') void loadAll()
    if (event?.type === 'booking' || event?.type === 'completed') void loadUsageSummary()
  },
})

onMounted(() => {
  if (props.active) void loadAll()
})
onUnmounted(clearSlipUrls)
</script>

<template>
  <div class="member-admin">
    <div class="member-head">
      <div class="admin-section-head">
        <h3>เมมเบอร์</h3>
        <p class="muted">แพ็กเกจจำนวนครั้งหรือเครดิตของสาขานี้ ตรวจสลิปแล้วเปิดใช้ให้ลูกค้า</p>
      </div>
      <div class="actions">
        <button type="button" class="btn" :disabled="!packages.length" @click="openGift">มอบเมมเบอร์</button>
        <button type="button" class="btn primary" @click="openCreate">เพิ่มแพ็คเกจ</button>
      </div>
    </div>
    <p v-if="errorMessage && !formOpen && !giftOpen" class="note warn">{{ errorMessage }}</p>
    <p v-if="notice" class="note ok">{{ notice }}</p>

    <section class="block usage-block">
      <div class="block-head">
        <h4>การใช้เมมเบอร์รายเดือน</h4>
      </div>
      <p class="muted usage-hint">คิวที่จ่ายด้วยเมมเบอร์ (ทำเสร็จแล้ว) แยกแบบครั้งกับเครดิต</p>

      <div class="usage-cal-nav">
        <button type="button" class="btn usage-cal-nav-btn" :disabled="loading" @click="shiftUsageMonth(-1)" aria-label="เดือนก่อนหน้า">
          <i class="ti ti-chevron-left" aria-hidden="true"></i>
        </button>
        <span class="usage-cal-month">{{ usageMonthLabel }}</span>
        <button type="button" class="btn usage-cal-nav-btn" :disabled="loading" @click="shiftUsageMonth(1)" aria-label="เดือนถัดไป">
          <i class="ti ti-chevron-right" aria-hidden="true"></i>
        </button>
      </div>

      <div v-if="usageLoading && !loading" class="muted load-line">กำลังโหลดปฏิทิน…</div>

      <template v-else>
        <div class="usage-cal-weekdays">
          <span v-for="wd in serviceWeekdays" :key="`usage-wd-${wd}`" class="usage-cal-wd">{{ wd }}</span>
        </div>
        <div class="usage-cal-grid">
          <div v-for="(week, wi) in usageCalendarWeeks" :key="`usage-week-${wi}`" class="usage-cal-week">
            <div
              v-for="(cell, ci) in week"
              :key="`usage-${wi}-${ci}`"
              class="usage-cal-day"
              :class="{
                empty: !cell,
                today: cell?.isToday,
                'has-usage': cell && usageDayHasData(cell.iso),
              }"
            >
              <span v-if="cell" class="usage-cal-num">{{ cell.day }}</span>
              <AdminCalendarStatChips
                v-if="cell && usageDayHasData(cell.iso)"
                :items="usageDayChipItems(cell.iso)"
              />
            </div>
          </div>
        </div>
        <div class="usage-cal-legend" role="group" aria-label="คำอธิบายปฏิทินเมมเบอร์">
          <AdminCalendarStatChips legend :items="usageLegendItems" />
        </div>
        <div class="usage-month-summary">
          <div class="usage-summary-item">
            <i class="ti ti-ticket" aria-hidden="true"></i>
            <div>
              <span class="usage-summary-label">คิวเมมเบอร์ครั้ง</span>
              <strong>{{ usageMonthVisitCount.toLocaleString('th-TH') }} คิว</strong>
            </div>
          </div>
          <div class="usage-summary-item">
            <i class="ti ti-coin" aria-hidden="true"></i>
            <div>
              <span class="usage-summary-label">คิวเมมเบอร์เครดิต</span>
              <strong>{{ usageMonthCreditQueueCount.toLocaleString('th-TH') }} คิว · {{ usageMonthCreditsUsed.toLocaleString('th-TH') }} เครดิต</strong>
            </div>
          </div>
        </div>
      </template>
    </section>

    <p v-if="loading" class="muted load-line">กำลังโหลดเมมเบอร์…</p>

    <template v-else>
      <section class="block">
        <div class="block-head">
          <h4>คำขอที่รอตรวจ</h4>
          <span v-if="pendingOrders.length" class="count">{{ pendingOrders.length }}</span>
        </div>
        <p v-if="!pendingOrders.length" class="empty">ยังไม่มีสลิปรอตรวจ</p>
        <ul v-else class="list">
          <li v-for="item in pendingOrders" :key="item.id" class="order-card is-pending">
            <div class="order-top">
              <div class="who">
                <span class="chip pending">{{ statusLabel(item) }}</span>
                <strong>{{ item.user_name || 'ลูกค้า' }}</strong>
                <p>{{ item.package_name }} · {{ quantityText(item) }} · {{ priceText(item) }}</p>
              </div>
              <div class="actions">
                <button type="button" class="btn primary" @click="confirmOrder(item)">ยืนยัน</button>
                <button type="button" class="btn" @click="rejectOrder(item)">ปฏิเสธ</button>
              </div>
            </div>
            <a v-if="slipUrls[item.id]" :href="slipUrls[item.id]" target="_blank" rel="noopener noreferrer" class="slip-link">
              <img :src="slipUrls[item.id]" alt="สลิปที่ลูกค้าส่ง" class="slip-preview" />
            </a>
            <p v-else-if="item.slip_filename" class="muted">โหลดรูปสลิปไม่ได้</p>
            <p v-else class="muted">ยังไม่มีสลิป</p>
          </li>
        </ul>
      </section>

      <section class="block">
        <div class="block-head">
          <h4>แพ็กเกจ</h4>
        </div>
        <p v-if="!packages.length" class="empty">ยังไม่มีแพ็กเกจ กดเพิ่มแพ็คเกจด้านบน</p>
        <ul v-else class="pkg-grid">
          <li v-for="item in packages" :key="item.id" class="pkg-card" :class="{ off: item.is_active === false }">
            <div class="pkg-meta">
              <span class="chip kind">{{ kindLabel(item.kind) }}</span>
              <span class="chip" :class="item.is_active === false ? 'off' : 'on'">{{ item.is_active === false ? 'ปิดขาย' : 'เปิดขาย' }}</span>
            </div>
            <strong>{{ item.name }}</strong>
            <p class="qty">{{ quantityText(item) }}</p>
            <p class="price">{{ priceText(item) }}</p>
            <p class="life">{{ validDaysText(item) }}</p>
            <div class="actions">
              <button type="button" class="btn" @click="editPackage(item)">แก้ไข</button>
              <button type="button" class="btn danger-quiet" @click="removePackage(item)">ลบ</button>
            </div>
          </li>
        </ul>
      </section>

      <section v-if="settledOrders.length" class="block">
        <div class="block-head">
          <h4>ประวัติคำขอ</h4>
        </div>
        <ul class="list history">
          <li v-for="item in settledOrders" :key="item.id" class="order-card settled">
            <div class="order-top">
              <div class="who">
                <span class="chip" :class="item.status">{{ statusLabel(item) }}</span>
                <strong>{{ item.user_name || 'ลูกค้า' }}</strong>
                <p>
                  {{ item.package_name }} · {{ quantityText(item) }} · {{ priceText(item) }}
                  <template v-if="remainingText(item)"> · {{ remainingText(item) }}</template>
                  <template v-if="expiresText(item)"> · {{ expiresText(item) }}</template>
                </p>
              </div>
            </div>
          </li>
        </ul>
      </section>
    </template>
    <Teleport to="body">
      <div v-if="formOpen" class="member-modal" @click.self="closeForm">
        <form class="member-dialog" @submit.prevent="savePackage">
          <h3>{{ editingId ? 'แก้ไขแพ็คเกจ' : 'เพิ่มแพ็คเกจ' }}</h3>
          <p v-if="errorMessage" class="note warn">{{ errorMessage }}</p>
          <label>
            ชื่อแพ็กเกจ
            <input v-model="form.name" class="admin-input" maxlength="80" required />
          </label>
          <label>
            ประเภท
            <select v-model="form.kind" class="admin-input" :disabled="!!editingId">
              <option value="visits">จำนวนครั้ง</option>
              <option value="credits">เครดิต</option>
            </select>
          </label>
          <label>
            ราคา (บาท)
            <input v-model.number="form.price" class="admin-input" type="number" min="0" step="1" required />
          </label>
          <label>
            {{ form.kind === 'credits' ? 'จำนวนเครดิต' : 'จำนวนครั้ง' }}
            <input v-model.number="form.quantity" class="admin-input" type="number" min="1" step="1" required />
          </label>
          <label>
            ใช้ได้กี่วันหลังได้รับ
            <input v-model.number="form.valid_days" class="admin-input" type="number" min="1" max="3650" step="1" placeholder="เว้นว่างถ้าไม่หมดอายุ" />
          </label>
          <label class="check">
            <input v-model="form.is_active" type="checkbox" />
            เปิดขาย
          </label>
          <div class="actions">
            <button type="button" class="btn" :disabled="saving" @click="closeForm">ยกเลิก</button>
            <button type="submit" class="btn primary" :disabled="saving">
              {{ saving ? 'กำลังบันทึก...' : 'บันทึก' }}
            </button>
          </div>
        </form>
      </div>
      <div v-if="giftOpen" class="member-modal" @click.self="closeGift">
        <form class="member-dialog" @submit.prevent="giftMembership">
          <h3>มอบเมมเบอร์</h3>
          <p v-if="errorMessage" class="note warn">{{ errorMessage }}</p>
          <label>
            แพ็กเกจ
            <select v-model="gift.package_id" class="admin-input" required>
              <option value="">เลือกแพ็กเกจ</option>
              <option v-for="item in packages.filter((row) => row.is_active !== false)" :key="item.id" :value="item.id">
                {{ item.name }} · {{ quantityText(item) }} · {{ validDaysText(item) }}
              </option>
            </select>
          </label>
          <label>
            ค้นหาสมาชิกในร้าน
            <input v-model="memberQuery" class="admin-input" placeholder="ชื่อ เบอร์ หรืออีเมล" @keydown.enter.prevent="searchMembers" />
          </label>
          <button type="button" class="btn" :disabled="memberLoading" @click="searchMembers">
            {{ memberLoading ? 'กำลังค้นหา...' : 'ค้นหา' }}
          </button>
          <p v-if="gift.user_name" class="muted">เลือกแล้ว {{ gift.user_name }}</p>
          <ul class="list member-pick">
            <li v-for="item in members" :key="item.id">
              <div>
                <strong>{{ item.name }}</strong>
                <p class="muted">{{ item.phone || item.email || '' }}</p>
              </div>
              <button type="button" class="btn" @click="pickMember(item)">เลือก</button>
            </li>
          </ul>
          <div class="actions">
            <button type="button" class="btn" :disabled="saving" @click="closeGift">ยกเลิก</button>
            <button type="submit" class="btn primary" :disabled="saving || !gift.package_id || !gift.user_id">
              {{ saving ? 'กำลังมอบ...' : 'มอบเมมเบอร์' }}
            </button>
          </div>
        </form>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.member-admin { display: flex; flex-direction: column; gap: 20px; }
.usage-hint { margin: -4px 0 8px; font-size: 13px; }
.usage-cal-nav {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  margin-bottom: 8px;
}
.usage-cal-nav-btn {
  min-width: 40px;
  min-height: 40px;
  padding: 0;
}
.usage-cal-month {
  min-width: 160px;
  text-align: center;
  font-size: 16px;
  font-weight: 700;
}
.usage-cal-weekdays {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 4px;
  margin-bottom: 4px;
}
.usage-cal-wd {
  text-align: center;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-muted);
}
.usage-cal-grid { display: flex; flex-direction: column; gap: 4px; }
.usage-cal-week {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 4px;
}
.usage-cal-day {
  min-height: 58px;
  min-width: 0;
  border: 1px solid var(--color-border);
  border-radius: 10px;
  background: var(--color-surface-elevated);
  padding: 6px 2px;
}
.usage-cal-day.empty { border: none; background: transparent; min-height: 0; }
.usage-cal-day.today { border-color: var(--color-primary); }
.usage-cal-day.has-usage {
  background: color-mix(in srgb, var(--color-primary) 8%, var(--color-surface-elevated));
}
.usage-cal-num {
  display: block;
  text-align: center;
  font-size: 13px;
  font-weight: 700;
}
.usage-cal-legend { margin-top: 8px; }
.usage-month-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 10px;
  margin-top: 12px;
}
.usage-summary-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 14px;
  border: 1px solid var(--color-border);
  background: color-mix(in srgb, var(--color-primary) 6%, #fff);
}
.usage-summary-item i { font-size: 20px; color: var(--color-primary); margin-top: 2px; }
.usage-summary-label {
  display: block;
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-bottom: 2px;
}
.usage-summary-item strong { font-size: 15px; font-variant-numeric: tabular-nums; }
.member-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
}
.member-head .btn i { font-size: 16px; }
.block { display: flex; flex-direction: column; gap: 10px; }
.block-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.block-head h4 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
}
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
.empty, .load-line {
  margin: 0;
  padding: 18px 16px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--color-primary) 6%, #fff);
  color: var(--color-text-secondary);
  font-size: 13px;
}
.pkg-grid {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 10px;
}
.pkg-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 14px 16px 12px;
  border: 1px solid color-mix(in srgb, var(--color-primary) 16%, var(--color-border));
  border-radius: 16px;
  background:
    linear-gradient(165deg, color-mix(in srgb, var(--color-primary) 14%, #fff) 0%, #fff 42%);
  box-shadow: 0 1px 2px rgba(48, 28, 18, 0.06);
}
.pkg-card.off { opacity: 0.72; filter: grayscale(0.15); }
.pkg-meta { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 4px; }
.pkg-card strong { font-size: 16px; line-height: 1.25; }
.pkg-card .qty { margin: 0; font-size: 13px; color: var(--color-text-secondary); }
.pkg-card .price {
  margin: 4px 0 0;
  font-size: 20px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
}
.pkg-card .life { margin: 0 0 8px; font-size: 12px; color: var(--color-text-secondary); }
.chip {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  background: color-mix(in srgb, var(--color-primary) 12%, #fff);
  color: var(--color-primary-dark);
}
.chip.kind { background: color-mix(in srgb, var(--color-primary) 18%, #fff); }
.chip.on { background: color-mix(in srgb, var(--color-success) 16%, #fff); color: #14633a; }
.chip.off { background: #f1ece8; color: #6b5e56; }
.chip.pending { background: color-mix(in srgb, var(--color-primary) 18%, #fff); }
.chip.active { background: color-mix(in srgb, var(--color-success) 16%, #fff); color: #14633a; }
.chip.rejected { background: #f1ece8; color: #6b5e56; }
.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.order-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  border: 1px solid var(--color-border);
  border-radius: 16px;
  background: var(--color-surface-elevated);
}
.order-card.is-pending {
  border-color: color-mix(in srgb, var(--color-primary) 28%, var(--color-border));
  box-shadow: 0 2px 8px rgba(48, 28, 18, 0.06);
}
.order-card.settled { opacity: 0.88; }
.order-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}
.who { min-width: 0; display: grid; gap: 4px; }
.who strong { font-size: 16px; }
.who p { margin: 0; font-size: 13px; color: var(--color-text-secondary); line-height: 1.4; }
.slip-link { display: block; width: fit-content; max-width: 100%; }
.slip-preview {
  display: block;
  width: min(100%, 280px);
  max-height: 180px;
  object-fit: contain;
  background: #f6f1ed;
  border-radius: 12px;
  border: 1px solid var(--color-border);
}
.actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.actions .btn {
  min-height: 40px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
.btn.danger-quiet { color: #9a4458; }
.muted { margin: 2px 0 0; color: var(--color-text-secondary); font-size: 13px; }
.note {
  margin: 0;
  padding: 10px 14px;
  border: 1px solid var(--color-border);
  border-radius: 12px;
}
.note.ok { background: color-mix(in srgb, var(--color-success) 16%, white); }
.note.warn { background: color-mix(in srgb, var(--color-error) 14%, white); }
.member-modal {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(20, 12, 8, .46);
}
.member-dialog {
  width: min(100%, 420px);
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0;
  padding: 20px;
  border-radius: 20px;
  background: var(--color-surface-elevated, #fff);
  box-shadow: 0 10px 28px rgba(40, 22, 12, .18);
  animation: member-pop .28s cubic-bezier(.2, 1.3, .4, 1);
}
.member-dialog h3 { margin: 0; }
.member-dialog label, .check {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}
.check { flex-direction: row; align-items: center; }
.member-dialog .actions { justify-content: flex-end; }
@keyframes member-pop {
  from { transform: scale(.96); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
.member-pick { max-height: 220px; overflow: auto; }
.member-pick li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: center;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: var(--color-surface-elevated);
}
@media (max-width: 720px) {
  .member-head .actions { width: 100%; }
  .member-head .actions .btn { flex: 1; }
  .order-top { flex-direction: column; }
  .order-top .actions { width: 100%; }
  .order-top .actions .btn { flex: 1; }
}
</style>
