<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import api from '../api/axios'
import Swal from 'sweetalert2'
import AdminBookingDaySchedulePanel from './AdminBookingDaySchedulePanel.vue'
import { BOOKING_STATUS, bookingStatusLabel } from '../constants/bookingStatus'
import {
  normalizeShopOpenHour,
  normalizeShopLastBookingHour,
  normalizeBookingSlotHours,
  normalizeBookingMinGapMinutes,
  resolveEffectiveMinGapMinutes,
  buildVisibleBookingSlots,
  canBookVisibleSlot,
  slotStartMinutes,
  slotEndMinutes,
  slotLabel,
  formatHmLabel,
  toMinutesFromHm,
  availableStartHoursForDay,
  availableStartMinutesForHour,
  maxEndMinutesForDayHourStart,
  maxEndMinutesForDayHourEdit,
} from '../utils/bookingSlots'
import {
  CAL_ROW_H,
  addDaysYmd,
  assignLanes as assignLanesUtil,
  bookingRangeM as bookingRangeMUtil,
  contiguousHours,
  formatDateKey,
  rangesOverlap,
  snapMinutes,
  styleForMinutes as styleForMinutesUtil,
} from '../utils/nailBookingCalendar'

const props = defineProps({
  active: { type: Boolean, default: true },
  staffEnabled: { type: Boolean, default: false },
})

const emit = defineEmits([
  'add-booking',
  'edit-booking',
  'complete-booking',
  'confirm-payment',
  'cancel-unpaid',
  'cancel-paid',
  'restore-booking',
  'delete-booking',
  'changed',
])

const MAX_DAYS = 90
const DAYS_KEY = 'nail-admin-booking-calendar-days'
const dayChoices = [3, 7, 10, 31]
const loading = ref(false)
const saving = ref(false)
const errorText = ref('')
const days = ref(savedDays())
const bgn = ref(bangkokToday())
const bookings = ref([])
const blocks = ref([])
const closures = ref([])
const dayHoursMonth = ref([])
const openHour = ref(9)
const lastBookingHour = ref(18)
const slotHours = ref(1)
const displayMode = ref('slots_2h')
const extendByServices = ref(false)
const minGapEnabled = ref(false)
const minGapMinutes = ref(60)
const detail = ref(null)
const dayPanel = ref(null)
const hoursEditorDay = ref('')
const dayHourFormOpen = ref(false)
const dayHourEditingId = ref(null)
const dayHourEditOriginalEndM = ref(null)
const dayHourStartH = ref(9)
const dayHourStartM = ref(0)
const dayHourEndH = ref(10)
const dayHourEndM = ref(0)
const dayHourSaving = ref(false)
const dayHourGenerating = ref(false)
const dayHourError = ref('')
const dayHourNotice = ref('')
const hourOptions = Array.from({ length: 24 }, (_, i) => i)
const minuteOptions = Array.from({ length: 60 }, (_, i) => i)
const staffFilter = ref('')
const staffList = ref([])
const staffInitialized = ref(false)
const drag = ref(null)
const dropAt = ref(null)
let dragData = null

const effectiveMinGap = computed(() =>
  resolveEffectiveMinGapMinutes(minGapEnabled.value, minGapMinutes.value)
)

const swal = Swal.mixin({
  customClass: { container: 'swal-over-app-modal' },
})

const kindLabel = {
  booked: BOOKING_STATUS.pending.label,
  unconfirmed: BOOKING_STATUS.awaiting_payment.label,
  done: BOOKING_STATUS.done.label,
  cancelled: BOOKING_STATUS.cancelled.label,
  closed: 'ปิดไม่ให้จอง',
  empty: 'ว่าง',
  history: 'ย้อนหลัง',
}

function bangkokToday() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
}

function clampDays(value) {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n) || n < 1) return 0
  return Math.min(MAX_DAYS, n)
}

function savedDays() {
  try {
    return clampDays(localStorage.getItem(DAYS_KEY)) || 10
  } catch {
    return 10
  }
}

function weekday(ymd) {
  const [y, m, d] = ymd.split('-').map(Number)
  return ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'][new Date(y, m - 1, d).getDay()]
}

function monthLabel(ymd, index) {
  if (index === 0 || ymd.endsWith('-01')) {
    const [y, m] = ymd.split('-').map(Number)
    return `${m}/${String(y).slice(2)}`
  }
  return ''
}

function pad2(n) {
  return String(Number(n) || 0).padStart(2, '0')
}

function timeLabel(item) {
  const parts = timeParts(item)
  return parts.end ? `${parts.start}–${parts.end}` : parts.start
}

/** แยกเวลาเริ่ม/จบ — บนมือถือขึ้นคนละบรรทัดจะไม่โดนตัด */
function timeParts(item) {
  const sh = Number(item.start_hour)
  const sm = Number(item.start_minute ?? 0)
  const start = `${pad2(sh)}:${pad2(sm)}`
  if (item.end_hour == null || Number.isNaN(Number(item.end_hour))) {
    return { start, end: '' }
  }
  const eh = Number(item.end_hour)
  const em = Number(item.end_minute ?? 0)
  return { start, end: `${pad2(eh)}:${pad2(em)}` }
}

function openLabelParts(label) {
  const raw = String(label || '')
  const m = raw.match(/^(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})/)
  if (m) return { start: m[1], end: m[2] }
  return { start: raw, end: '' }
}

function membershipPayLabel(item) {
  if (item?.paid_via === 'membership_visits') return 'เมมเบอร์ครั้ง'
  if (item?.paid_via === 'membership_credits') return 'เมมเบอร์เครดิต'
  return ''
}

function isVisitMember(item) {
  return item?.paid_via === 'membership_visits'
}

function isCreditMember(item) {
  return item?.paid_via === 'membership_credits'
}

function kindOf(status) {
  if (status === 'awaiting_payment') return 'unconfirmed'
  if (status === 'pending') return 'booked'
  if (status === 'done') return 'done'
  if (status === 'cancelled') return 'cancelled'
  return 'booked'
}

const scrollRef = ref(null)
const slipPreviewUrl = ref('')
const slipLoadFailed = ref(false)
let slipObjectUrl = ''
let slipLoadToken = 0

function clearSlipPreview() {
  if (slipObjectUrl) {
    URL.revokeObjectURL(slipObjectUrl)
    slipObjectUrl = ''
  }
  slipPreviewUrl.value = ''
  slipLoadFailed.value = false
}

async function loadDetailSlipImage() {
  const token = ++slipLoadToken
  const item = detail.value
  const filename = item?.status === 'awaiting_payment' ? String(item.slip_filename || '') : ''
  if (!filename) {
    clearSlipPreview()
    return
  }
  slipLoadFailed.value = false
  try {
    const { data } = await api.get(
      `/api/admin/bookings/payment-slips/files/${encodeURIComponent(filename)}`,
      { responseType: 'blob', params: { v: filename } }
    )
    if (token !== slipLoadToken) return
    if (slipObjectUrl) URL.revokeObjectURL(slipObjectUrl)
    slipObjectUrl = URL.createObjectURL(data)
    slipPreviewUrl.value = slipObjectUrl
  } catch {
    if (token !== slipLoadToken) return
    if (slipObjectUrl) {
      URL.revokeObjectURL(slipObjectUrl)
      slipObjectUrl = ''
    }
    slipPreviewUrl.value = ''
    slipLoadFailed.value = true
  }
}
const rowH = ref(CAL_ROW_H)
const dayW = ref(128)
const roomW = ref(72)
let resizeObserver = null

function bookingRangeM(item) {
  return bookingRangeMUtil(item, normalizeBookingSlotHours(slotHours.value))
}

function measureBoard() {
  const el = scrollRef.value
  if (!el || !props.active) return
  const headH = el.querySelector('.cal-head')?.offsetHeight || 44
  const availH = Math.max(180, el.clientHeight - headH)
  const nHours = Math.max(1, hours.value.length)
  // บีบความสูงแถวให้ชั่วโมงทั้งหมดอยู่ในจอ — เลื่อนลงน้อยลง
  rowH.value = Math.max(26, Math.min(52, Math.floor(availH / nHours)))

  const narrow = typeof window !== 'undefined' && window.innerWidth < 720
  roomW.value = narrow ? 48 : 72
  const availW = Math.max(160, el.clientWidth - roomW.value)
  const nDays = Math.max(1, dates.value.length)
  const minDay = narrow ? 58 : 96
  const idealDay = narrow ? 76 : 128
  if (nDays * minDay <= availW) {
    // พอดีจอแนวนอน — ไม่ต้องเลื่อนซ้ายขวา
    dayW.value = Math.max(minDay, Math.floor(availW / nDays))
  } else {
    // โชว์ประมาณ 3–5 วันต่อจอ แล้วค่อยปัดดูวันถัดไป
    const visible = narrow
      ? Math.min(nDays, Math.max(3, Math.floor(availW / minDay)))
      : Math.max(4, Math.floor(availW / idealDay))
    dayW.value = Math.max(minDay, Math.floor(availW / Math.min(nDays, visible)))
  }
}

async function scheduleMeasure() {
  await nextTick()
  measureBoard()
}

const today = computed(() => bangkokToday())

const dates = computed(() => {
  const list = []
  for (let i = 0; i < days.value; i += 1) list.push(addDaysYmd(bgn.value, i))
  return list
})

const weekendDays = computed(() => {
  const set = new Set()
  for (const day of dates.value) {
    const [y, m, d] = day.split('-').map(Number)
    const wd = new Date(y, m - 1, d).getDay()
    if (wd === 0 || wd === 6) set.add(day)
  }
  return set
})

const rangeLabel = computed(() => {
  if (!dates.value.length) return ''
  const a = dates.value[0]
  const b = dates.value[dates.value.length - 1]
  const past = a < today.value ? ' · รวมย้อนหลัง' : ''
  return a === b ? `${a}${past}` : `${a} → ${b}${past}`
})

const hours = computed(() => {
  const start = normalizeShopOpenHour(openHour.value)
  const last = normalizeShopLastBookingHour(lastBookingHour.value, start, slotHours.value)
  const endExclusive = last + normalizeBookingSlotHours(slotHours.value)
  const set = new Set()
  for (let h = start; h < endExclusive; h += 1) set.add(h)

  // รวมชั่วโมงที่มีคิวจริง (รวมย้อนหลังนอกเวลาเปิดปกติ)
  for (const item of visibleBookings.value) {
    const { startM, endM } = bookingRangeM(item)
    const fromH = Math.floor(startM / 60)
    const toH = Math.max(fromH, Math.ceil(endM / 60) - 1)
    for (let h = fromH; h <= toH; h += 1) set.add(h)
  }
  // รวมช่วงเวลาเฉพาะวัน / ช่องว่างลูกค้า
  for (const windows of dayHoursByDate.value.values()) {
    for (const w of windows || []) {
      const a = Number(w.start_hour) * 60 + Number(w.start_minute ?? 0)
      const b = Number(w.end_hour) * 60 + Number(w.end_minute ?? 0)
      const fromH = Math.floor(a / 60)
      const toH = Math.max(fromH, Math.ceil(b / 60) - 1)
      for (let h = fromH; h <= toH; h += 1) set.add(h)
    }
  }
  return contiguousHours(set)
})

const activeStaffList = computed(() =>
  (staffList.value || []).filter((s) => s.is_active !== false)
)

/** วันปิดรับคิว: shop = ปิดทั้งร้าน, staff = ปิดเฉพาะช่างที่เลือก */
const closedDayMeta = computed(() => {
  const map = {}
  const staffId = staffFilter.value
  for (const item of closures.value || []) {
    const key = formatDateKey(item.schedule_date)
    if (!key) continue
    if (!map[key]) map[key] = { shop: false, staff: false }
    if (!item.staff_id) {
      map[key].shop = true
    } else if (staffId && String(item.staff_id) === String(staffId)) {
      map[key].staff = true
    }
  }
  return map
})

const closedDays = computed(() => {
  const map = {}
  const staffId = staffFilter.value
  for (const [key, meta] of Object.entries(closedDayMeta.value)) {
    if (meta.shop) map[key] = true
    else if (staffId && meta.staff) map[key] = true
  }
  return map
})

/** ช่วงเวลาเฉพาะวันของช่าง/ร้าน — ใช้ทำช่องนอกเวลาเป็นสีแดง */
const dayHoursByDate = computed(() => {
  const map = new Map()
  for (const item of dayHoursMonth.value || []) {
    const key = formatDateKey(item.schedule_date)
    if (!key) continue
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(item)
  }
  return map
})

function hourInsideDayHours(day, hour) {
  const windows = dayHoursByDate.value.get(day)
  if (!windows?.length) return true // ไม่ได้ตั้งเฉพาะวัน = ใช้เวลาเปิดร้าน (ทุกช่องในตาราง)
  const startM = hour * 60
  const endM = (hour + 1) * 60
  return windows.some((w) => {
    const a = Number(w.start_hour) * 60 + Number(w.start_minute ?? 0)
    const b = Number(w.end_hour) * 60 + Number(w.end_minute ?? 0)
    return startM < b && endM > a
  })
}

const visibleBookings = computed(() => {
  const from = dates.value[0]
  const to = dates.value[dates.value.length - 1]
  const staffId = staffFilter.value
  return (bookings.value || []).filter((item) => {
    const date = formatDateKey(item.booking_date)
    if (!date || date < from || date > to) return false
    if (staffId) {
      if (String(item.staff_id || '') !== String(staffId)) return false
    }
    return true
  })
})

const blocksByDate = computed(() => {
  const map = new Map()
  for (const item of blocks.value || []) {
    const date = formatDateKey(item.block_date)
    if (!date) continue
    if (!map.has(date)) map.set(date, [])
    map.get(date).push(item)
  }
  return map
})

const timelineStartHour = computed(() => hours.value[0] ?? 9)
const timelineEndHour = computed(() => {
  const last = hours.value[hours.value.length - 1]
  return last == null ? 19 : last + 1
})
const timelineStartM = computed(() => timelineStartHour.value * 60)
const timelineHeightPx = computed(() => Math.max(rowH.value, hours.value.length * rowH.value))
const boardStyle = computed(() => ({
  '--room-w': `${roomW.value}px`,
  '--day-w': `${dayW.value}px`,
  '--row-h': `${rowH.value}px`,
}))

function clampRangeToTimeline(startM, endM) {
  const a = Math.max(timelineStartM.value, startM)
  const b = Math.min(timelineEndHour.value * 60, endM)
  if (b <= a) return null
  return { startM: a, endM: b }
}

function styleForMinutes(startM, endM, lane = 0, laneCount = 1) {
  return styleForMinutesUtil(startM, endM, timelineStartM.value, rowH.value, lane, laneCount)
}

/** จัดเลนเมื่อคิวซ้อนกัน — คิวต่อกันนาทีชนกันอยู่เลนเดียวกัน */
function assignLanes(items) {
  const { placed, laneCount } = assignLanesUtil(items, normalizeBookingSlotHours(slotHours.value))
  return placed.map((p) => {
    const clipped = clampRangeToTimeline(p.startM, p.endM)
    if (!clipped) return null
    return {
      item: p.item,
      startM: clipped.startM,
      endM: clipped.endM,
      lane: p.lane,
      laneCount,
      kind: kindOf(p.item.status),
      time: timeParts(p.item),
      style: styleForMinutes(clipped.startM, clipped.endM, p.lane, laneCount),
    }
  }).filter(Boolean)
}

function blockedRangesForDay(day) {
  const ranges = []
  if (closedDays.value[day]) {
    ranges.push({
      startM: timelineStartM.value,
      endM: timelineEndHour.value * 60,
      block: null,
      reason: 'closed-day',
    })
    return ranges
  }

  const windows = dayHoursByDate.value.get(day)
  if (windows?.length) {
    const open = windows
      .map((w) => ({
        startM: Number(w.start_hour) * 60 + Number(w.start_minute ?? 0),
        endM: Number(w.end_hour) * 60 + Number(w.end_minute ?? 0),
      }))
      .sort((a, b) => a.startM - b.startM)
    let cursor = timelineStartM.value
    const endLimit = timelineEndHour.value * 60
    for (const w of open) {
      if (w.startM > cursor) {
        ranges.push({ startM: cursor, endM: Math.min(w.startM, endLimit), block: null, reason: 'outside-hours' })
      }
      cursor = Math.max(cursor, w.endM)
    }
    if (cursor < endLimit) {
      ranges.push({ startM: cursor, endM: endLimit, block: null, reason: 'outside-hours' })
    }
  }

  for (const block of blocksByDate.value.get(day) || []) {
    if (block.is_full_day) {
      ranges.push({
        startM: timelineStartM.value,
        endM: timelineEndHour.value * 60,
        block,
        reason: 'block',
      })
      continue
    }
    const start = Number(block.start_hour) * 60
    const end = Number(block.end_hour) * 60
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
      ranges.push({ startM: start, endM: end, block, reason: 'block' })
    }
  }
  return ranges
    .map((r) => {
      const clipped = clampRangeToTimeline(r.startM, r.endM)
      if (!clipped) return null
      return {
        ...r,
        ...clipped,
        style: styleForMinutes(clipped.startM, clipped.endM, 0, 1),
      }
    })
    .filter(Boolean)
}

function isHourBlocked(day, hour) {
  if (closedDays.value[day]) return { full: true, block: null, reason: 'closed-day' }
  if (!hourInsideDayHours(day, hour)) {
    return { full: false, block: null, reason: 'outside-hours' }
  }
  const list = blocksByDate.value.get(day) || []
  for (const block of list) {
    if (block.is_full_day) return { full: true, block, reason: 'block' }
    const start = Number(block.start_hour)
    const end = Number(block.end_hour)
    if (Number.isFinite(start) && Number.isFinite(end) && hour >= start && hour < end) {
      return { full: false, block, reason: 'block' }
    }
  }
  return null
}

/** พารามิเตอร์ช่องเวลาแบบเดียวกับหน้าจองลูกค้า */
function slotParamsForDay(day, excludeBookingId = null) {
  const dayBookings = (bookings.value || []).filter(
    (b) => formatDateKey(b.booking_date) === day
      && (!staffFilter.value || String(b.staff_id || '') === String(staffFilter.value))
  )
  return {
    openHour: openHour.value,
    lastBookingHour: lastBookingHour.value,
    extras: [],
    dayWindows: dayHoursByDate.value.get(day) || [],
    blocks: blocksByDate.value.get(day) || [],
    bookings: dayBookings,
    displayMode: displayMode.value,
    slotHours: normalizeBookingSlotHours(slotHours.value),
    extendByServices: extendByServices.value,
    minGapMinutes: effectiveMinGap.value,
    excludeBookingId,
  }
}

/** ช่องว่างที่ลูกค้าจองได้ — แสดงสีเขียว */
function availableOpenSlotsForDay(day, excludeBookingId = null) {
  if (closedDays.value[day]) return []
  const params = slotParamsForDay(day, excludeBookingId)
  return buildVisibleBookingSlots(params).filter((slot) => canBookVisibleSlot(slot, params))
}

function openSlotBarsForDay(day, excludeBookingId = null) {
  return availableOpenSlotsForDay(day, excludeBookingId)
    .map((slot) => {
      const startM = slotStartMinutes(slot)
      const endM = slotEndMinutes(slot)
      const clipped = clampRangeToTimeline(startM, endM)
      if (!clipped) return null
      const label = slotLabel(slot)
      const parts = openLabelParts(label)
      return {
        slot,
        startM: clipped.startM,
        endM: clipped.endM,
        label,
        timeStart: parts.start,
        timeEnd: parts.end,
        style: styleForMinutes(clipped.startM, clipped.endM, 0, 1),
      }
    })
    .filter(Boolean)
}

/** วางคิวได้เฉพาะจุดเริ่มช่องว่าง (แบบลูกค้า) */
function findSnapOpenSlot(day, startM, excludeBookingId = null) {
  const slots = availableOpenSlotsForDay(day, excludeBookingId)
  if (!slots.length) return null
  const containing = slots.find((s) => {
    const a = slotStartMinutes(s)
    const b = slotEndMinutes(s)
    return startM >= a && startM < b
  })
  if (containing) return containing
  let best = null
  let bestDist = Infinity
  for (const s of slots) {
    const d = Math.abs(slotStartMinutes(s) - startM)
    if (d < bestDist) {
      bestDist = d
      best = s
    }
  }
  if (best && bestDist <= 50) return best
  return null
}

const dayTimelines = computed(() => {
  // อ่าน rowH เพื่อให้แถบคำนวณใหม่เมื่อความสูงแถวเปลี่ยนตามจอ
  const _row = rowH.value
  void _row
  const excludeId = drag.value?.item?.id ?? null
  return dates.value.map((day) => {
    // แถบตารางไม่รวมยกเลิก — ดู/คืนสถานะจากแผงชั่วโมงว่าง (รายการคิวช่วงนี้)
    const dayItems = visibleBookings.value.filter(
      (item) => formatDateKey(item.booking_date) === day && item.status !== 'cancelled'
    )
    return {
      day,
      weekend: weekendDays.value.has(day),
      past: day < today.value,
      closed: Boolean(closedDays.value[day]),
      bars: assignLanes(dayItems),
      blocks: blockedRangesForDay(day),
      opens: openSlotBarsForDay(day, excludeId),
    }
  })
})

function applyDays(value, input) {
  const next = clampDays(value) || days.value
  if (input) input.value = String(next)
  if (next === days.value) return
  days.value = next
  try { localStorage.setItem(DAYS_KEY, String(next)) } catch { /* ignore */ }
  load()
}

function shiftRange(dir) {
  bgn.value = addDaysYmd(bgn.value, dir * days.value)
  load()
}

function goToday() {
  bgn.value = bangkokToday()
  load()
}

function goPastWeek() {
  bgn.value = addDaysYmd(bangkokToday(), -7)
  if (days.value < 7) days.value = 7
  load()
}

function monthsInRange() {
  const set = new Set()
  for (const day of dates.value) set.add(day.slice(0, 7))
  return [...set]
}

async function load() {
  if (!props.active) return
  loading.value = true
  errorText.value = ''
  try {
    const monthList = monthsInRange()
    const staffParams = staffFilter.value ? { staff_id: staffFilter.value } : {}
    const tasks = [
      api.get('/api/admin/bookings'),
      api.get('/api/admin/settings/shop-hours'),
      api.get('/api/admin/staff').catch(() => ({ data: [] })),
      api.get('/api/admin/settings/booking-display').catch(() => ({ data: {} })),
      api.get('/api/admin/settings/booking-slot-hours').catch(() => ({ data: {} })),
      api.get('/api/admin/settings/extend-booking-by-services').catch(() => ({ data: {} })),
      api.get('/api/admin/settings/booking-min-gap').catch(() => ({ data: {} })),
      ...monthList.map((month) => api.get('/api/admin/blocks', { params: { month } })),
      ...monthList.map((month) => api.get('/api/admin/day-closures', { params: { month, ...staffParams } })),
      ...monthList.map((month) => api.get('/api/admin/day-hours', { params: { month, ...staffParams } })),
    ]
    const results = await Promise.all(tasks)
    const bookingsRes = results[0]
    const hoursRes = results[1]
    const staffRes = results[2]
    const displayRes = results[3]
    const slotHoursRes = results[4]
    const extendRes = results[5]
    const minGapRes = results[6]
    const n = monthList.length
    const blockResList = results.slice(7, 7 + n)
    const closureResList = results.slice(7 + n, 7 + 2 * n)
    const dayHoursResList = results.slice(7 + 2 * n)

    bookings.value = Array.isArray(bookingsRes.data) ? bookingsRes.data : []
    syncOpenDetail()
    staffList.value = Array.isArray(staffRes.data) ? staffRes.data : []
    openHour.value = normalizeShopOpenHour(hoursRes.data?.open_hour)
    slotHours.value = normalizeBookingSlotHours(
      slotHoursRes.data?.slot_hours ?? hoursRes.data?.slot_hours
    )
    lastBookingHour.value = normalizeShopLastBookingHour(
      hoursRes.data?.last_booking_hour,
      openHour.value,
      slotHours.value
    )
    displayMode.value = displayRes.data?.display_mode === 'slots_2h' ? 'slots_2h' : 'normal'
    extendByServices.value = extendRes.data?.enabled === true
    minGapEnabled.value = minGapRes.data?.enabled === true
    minGapMinutes.value = normalizeBookingMinGapMinutes(minGapRes.data?.minutes)
    blocks.value = blockResList.flatMap((res) => res.data || [])
    closures.value = closureResList.flatMap((res) => res.data || [])
    dayHoursMonth.value = dayHoursResList.flatMap((res) => res.data || [])

    // ครั้งแรกที่มีช่าง — เลือกช่างคนแรกให้เป็นตารางของตัวเอง
    if (props.staffEnabled && !staffInitialized.value && activeStaffList.value.length) {
      staffInitialized.value = true
      staffFilter.value = activeStaffList.value[0].id
      const staffMonthParams = { staff_id: staffFilter.value }
      const [cRes, hRes] = await Promise.all([
        Promise.all(monthList.map((month) => api.get('/api/admin/day-closures', { params: { month, ...staffMonthParams } }))),
        Promise.all(monthList.map((month) => api.get('/api/admin/day-hours', { params: { month, ...staffMonthParams } }))),
      ])
      closures.value = cRes.flatMap((res) => res.data || [])
      dayHoursMonth.value = hRes.flatMap((res) => res.data || [])
    } else if (props.staffEnabled && activeStaffList.value.length) {
      staffInitialized.value = true
    }
  } catch (err) {
    errorText.value = err?.response?.data?.error || 'โหลดปฏิทินไม่สำเร็จ'
  } finally {
    loading.value = false
  }
}

function selectStaff(id) {
  const next = id === '' || id == null ? '' : id
  if (String(staffFilter.value || '') === String(next || '')) return
  staffFilter.value = next
  staffInitialized.value = true
  closeDrawer()
  load()
}

function syncOpenDetail() {
  if (!detail.value?.id) return
  const fresh = bookings.value.find((item) => item.id === detail.value.id)
  if (!fresh) return
  detail.value = {
    ...detail.value,
    ...fresh,
    day: detail.value.day || formatDateKey(fresh.booking_date),
    kind: kindOf(fresh.status),
  }
}

function openBookingDetail(item, day, event) {
  event?.stopPropagation?.()
  dayPanel.value = null
  hoursEditorDay.value = ''
  closeDayHourForm()
  detail.value = {
    ...item,
    day: day || formatDateKey(item.booking_date),
    kind: kindOf(item.status),
  }
}

function bookingsInHour(day, hour) {
  const start = Number(hour) * 60
  const end = start + 60
  return visibleBookings.value.filter((item) => {
    if (formatDateKey(item.booking_date) !== day) return false
    const r = bookingRangeM(item)
    return rangesOverlap(start, end, r.startM, r.endM)
  })
}

function openEmptyPanel(day, hour) {
  detail.value = null
  hoursEditorDay.value = ''
  closeDayHourForm()
  dayPanel.value = {
    day,
    hour,
    closedDay: Boolean(closedDays.value[day]),
    blocked: isHourBlocked(day, hour),
    past: day < today.value,
    bookings: bookingsInHour(day, hour),
  }
}

function refreshDayPanel() {
  if (!dayPanel.value) return
  const { day, hour } = dayPanel.value
  dayPanel.value = {
    day,
    hour,
    closedDay: Boolean(closedDays.value[day]),
    blocked: isHourBlocked(day, hour),
    past: day < today.value,
    bookings: bookingsInHour(day, hour),
  }
}

function closeDrawer() {
  detail.value = null
  dayPanel.value = null
  hoursEditorDay.value = ''
  dayHourError.value = ''
  dayHourNotice.value = ''
  closeDayHourForm()
}

function canDragBooking(item) {
  if (!item) return false
  if (saving.value || loading.value) return false
  if (item.status === 'done' || item.status === 'cancelled') return false
  return true
}

function endDrag() {
  dragData = null
  drag.value = null
  dropAt.value = null
}

function onDragEnd() {
  // ให้ drop ทำงานก่อน — บางเบราว์เซอร์ยิง dragend ก่อน/คู่กับ drop
  setTimeout(() => {
    if (!saving.value) endDrag()
  }, 50)
}

function minutesFromDayCol(colEl, clientY) {
  if (!colEl) return timelineStartM.value
  const rect = colEl.getBoundingClientRect()
  const y = Math.max(0, Math.min(rect.height, clientY - rect.top))
  const raw = timelineStartM.value + (y / rowH.value) * 60
  return snapMinutes(raw, 5)
}

function dayColFromEvent(event) {
  return event.currentTarget?.closest?.('.day-col') || event.currentTarget
}

function onDayColClick(day, event) {
  if (event.target.closest('.bar')) return
  const mins = minutesFromDayCol(event.currentTarget, event.clientY)
  openEmptyPanel(day, Math.floor(mins / 60))
}

function clampDropStartM(startM, durationM) {
  const minStart = timelineStartM.value
  const maxEnd = timelineEndHour.value * 60
  const maxStart = Math.max(minStart, maxEnd - Math.max(15, durationM || 15))
  let next = snapMinutes(startM, 5)
  if (next < minStart) next = minStart
  if (next > maxStart) next = snapMinutes(maxStart, 5)
  return next
}

/** จุดปล่อย = ตำแหน่งเมาส์ − จุดที่กดบนแถบ (ลากขึ้น/ลงเท่าไหร่ แถบเลื่อนตาม) */
function dropStartFromEvent(moving, event) {
  const col = dayColFromEvent(event)
  const cursorM = minutesFromDayCol(col, event.clientY)
  const offset = Number(moving?.grabOffsetM) || 0
  return clampDropStartM(cursorM - offset, moving?.durationM)
}

function onDragStart(item, day, event) {
  if (!canDragBooking(item)) {
    event.preventDefault()
    return
  }
  const range = bookingRangeM(item)
  const col = event.currentTarget?.closest?.('.day-col') || dayColFromEvent(event)
  const grabM = minutesFromDayCol(col, event.clientY)
  dragData = {
    item,
    fromDay: day,
    fromStartM: range.startM,
    durationM: Math.max(15, range.endM - range.startM),
    grabOffsetM: Math.max(0, grabM - range.startM),
  }
  drag.value = dragData
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', String(item.id))
}

function dropCheck(moving, day, rawStartM) {
  if (!moving) return { ok: false, reason: '', startM: rawStartM }
  if (closedDays.value[day]) {
    return { ok: false, reason: 'วันนี้ปิดไม่รับคิว', startM: rawStartM }
  }
  // ต้องวางที่ช่องว่างสีเขียว — จุดเริ่มแบบเดียวกับที่ลูกค้าจองได้
  const snap = findSnapOpenSlot(day, rawStartM, moving.item.id)
  if (!snap) {
    return {
      ok: false,
      reason: 'วางบนช่องสีเขียว (ว่าง) เท่านั้น — ช่องเดียวกับที่ลูกค้าเห็น',
      startM: rawStartM,
    }
  }
  const startM = slotStartMinutes(snap)
  const endM = startM + moving.durationM
  if (day === moving.fromDay && Math.abs(startM - moving.fromStartM) < 5) {
    return { ok: false, reason: '', startM, slot: snap }
  }
  const others = visibleBookings.value.filter(
    (b) => formatDateKey(b.booking_date) === day
      && b.id !== moving.item.id
      && b.status !== 'cancelled'
  )
  for (const b of others) {
    const r = bookingRangeM(b)
    if (rangesOverlap(startM, endM, r.startM, r.endM)) {
      return { ok: false, reason: 'ทับกับคิวอื่น', startM, slot: snap }
    }
  }
  return { ok: true, reason: '', startM, slot: snap }
}

function onDayDragOver(day, event) {
  if (!dragData) return
  event.preventDefault()
  event.stopPropagation()
  const rawStartM = dropStartFromEvent(dragData, event)
  const check = dropCheck(dragData, day, rawStartM)
  event.dataTransfer.dropEffect = check.ok ? 'move' : 'none'
  dropAt.value = { day, startM: check.startM ?? rawStartM, ok: check.ok }
}

function formatHmFromMinutes(totalM) {
  const m = ((Number(totalM) % 60) + 60) % 60
  const h = Math.floor(Number(totalM) / 60)
  return `${pad2(h)}:${pad2(m)}`
}

async function onDayDrop(day, event) {
  event.preventDefault()
  event.stopPropagation()
  const moving = dragData
  if (!moving) return
  const rawStartM = dropStartFromEvent(moving, event)
  const check = dropCheck(moving, day, rawStartM)
  // เคลียร์หลังตรวจแล้วเท่านั้น
  endDrag()
  if (!check.ok) {
    if (check.reason) {
      await swal.fire({ icon: 'info', title: 'ย้ายคิวไม่ได้', text: check.reason })
    }
    return
  }
  const startM = check.startM
  const hour = Math.floor(startM / 60)
  const minute = ((startM % 60) + 60) % 60
  const slotEnd = check.slot ? slotEndMinutes(check.slot) : null
  const fromLabel = `${moving.fromDay} ${timeLabel(moving.item)}`
  const toEndM = slotEnd != null && slotEnd > startM
    ? slotEnd
    : startM + moving.durationM
  const toLabel = `${day} ${formatHmFromMinutes(startM)}–${formatHmFromMinutes(toEndM)}`
  const guest = moving.item.user_name || 'คิวนี้'
  const confirm = await swal.fire({
    title: 'ยืนยันย้ายคิว?',
    html: `<div style="text-align:left;line-height:1.55">
      <div><b>${guest}</b></div>
      <div>จาก: ${fromLabel}</div>
      <div>ไป: ${toLabel}</div>
    </div>`,
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'ย้ายคิว',
    cancelButtonText: 'ยกเลิก',
  })
  if (!confirm.isConfirmed) return
  await moveBooking(moving.item, day, hour, minute, slotEnd)
}

async function moveBooking(item, day, hour, minute = 0, openSlotEndM = null) {
  saving.value = true
  errorText.value = ''
  try {
    const totalNum = Number(item.total)
    const payload = {
      total: Number.isFinite(totalNum) && totalNum >= 0 ? totalNum : 0,
      booking_date: day,
      start_hour: Number(hour),
      start_minute: Number(minute) || 0,
    }
    const newStart = Number(hour) * 60 + (Number(minute) || 0)
    // วางบนช่องว่างลูกค้า → ใช้ช่วงเวลานั้น (เช่น 15:00–17:00)
    if (openSlotEndM != null && openSlotEndM > newStart) {
      payload.end_hour = Math.floor(openSlotEndM / 60)
      payload.end_minute = ((openSlotEndM % 60) + 60) % 60
    } else if (item.end_hour != null) {
      const { startM, endM } = bookingRangeM(item)
      const duration = Math.max(15, endM - startM)
      const newEnd = newStart + duration
      payload.end_hour = Math.floor(newEnd / 60)
      payload.end_minute = newEnd % 60
    }
    await api.patch(`/api/admin/bookings/${item.id}`, payload)
    await load()
    emit('changed')
    const endLabel = payload.end_hour != null
      ? `${pad2(payload.end_hour)}:${pad2(payload.end_minute || 0)}`
      : ''
    const when = endLabel
      ? `${day} ${pad2(payload.start_hour)}:${pad2(payload.start_minute || 0)}–${endLabel}`
      : `${day} ${pad2(payload.start_hour)}:${pad2(payload.start_minute || 0)}`
    await swal.fire({
      icon: 'success',
      title: 'ย้ายคิวสำเร็จ',
      text: `${item.user_name || 'คิว'} → ${when}`,
      timer: 1800,
      showConfirmButton: false,
    })
  } catch (err) {
    errorText.value = err?.response?.data?.error || 'ย้ายคิวไม่สำเร็จ'
    await swal.fire({
      icon: 'error',
      title: 'ย้ายคิวไม่สำเร็จ',
      text: errorText.value,
    })
  } finally {
    saving.value = false
  }
}

async function blockHour() {
  if (!dayPanel.value || saving.value) return
  const { day, hour } = dayPanel.value
  const ok = await swal.fire({
    title: 'ปิดไม่ให้จองเวลานี้?',
    text: `${day} เวลา ${pad2(hour)}:00–${pad2(hour + 1)}:00`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ปิดช่วงนี้',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return
  saving.value = true
  try {
    await api.post('/api/admin/blocks', {
      block_date: day,
      is_full_day: false,
      start_hour: hour,
      end_hour: hour + 1,
      note: 'ปิดจากปฏิทินจอง',
    })
    await load()
    refreshDayPanel()
    emit('changed')
  } catch (err) {
    await swal.fire({
      icon: 'error',
      title: 'ปิดเวลาไม่สำเร็จ',
      text: err?.response?.data?.error || 'บันทึกไม่สำเร็จ',
    })
  } finally {
    saving.value = false
  }
}

async function unblockHour() {
  if (!dayPanel.value?.blocked?.block || saving.value) return
  const block = dayPanel.value.blocked.block
  const ok = await swal.fire({
    title: 'เปิดให้จองช่วงนี้?',
    text: 'ลบรายการปิดเวลานี้',
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'เปิดให้จอง',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return
  saving.value = true
  try {
    await api.delete(`/api/admin/blocks/${block.id}`)
    await load()
    refreshDayPanel()
    emit('changed')
  } catch (err) {
    await swal.fire({
      icon: 'error',
      title: 'เปิดเวลาไม่สำเร็จ',
      text: err?.response?.data?.error || 'บันทึกไม่สำเร็จ',
    })
  } finally {
    saving.value = false
  }
}

async function toggleDayClosure(dayArg) {
  const day = typeof dayArg === 'string' ? dayArg : dayPanel.value?.day
  if (!day || saving.value) return
  const meta = closedDayMeta.value[day] || { shop: false, staff: false }
  const closing = !closedDays.value[day]
  const forStaff = Boolean(staffFilter.value)

  // แท็บช่างเห็นวันปิดทั้งร้าน — ต้องไปแท็บทั้งร้านเพื่อเปิด
  if (!closing && forStaff && meta.shop) {
    await swal.fire({
      icon: 'info',
      title: 'วันนี้ปิดทั้งร้าน',
      text: 'สลับไปแท็บ «ทั้งร้าน» แล้วเปิดรับคิวอีกครั้ง',
    })
    return
  }

  const ok = await swal.fire({
    title: closing
      ? (forStaff ? 'ปิดไม่รับคิวทั้งวันของช่างนี้?' : 'ปิดไม่รับคิวทั้งวัน?')
      : (forStaff ? 'เปิดรับคิวทั้งวันของช่างนี้อีกครั้ง?' : 'เปิดรับคิวทั้งวันอีกครั้ง?'),
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: closing ? 'ปิดทั้งวัน' : 'เปิดรับคิว',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return
  saving.value = true
  try {
    const body = {
      schedule_date: day,
      closed: closing,
    }
    // แท็บช่าง = ปิด/เปิดเฉพาะช่าง ไม่กระทบทั้งร้าน
    if (staffFilter.value) body.staff_id = staffFilter.value
    await api.post('/api/admin/day-closures', body)
    await load()
    refreshDayPanel()
    emit('changed')
  } catch (err) {
    await swal.fire({
      icon: 'error',
      title: 'บันทึกไม่สำเร็จ',
      text: err?.response?.data?.error || 'บันทึกสถานะรับคิวไม่สำเร็จ',
    })
  } finally {
    saving.value = false
  }
}

function requestAdd() {
  if (!dayPanel.value) return
  emit('add-booking', {
    date: dayPanel.value.day,
    staffId: staffFilter.value || '',
    startHour: dayPanel.value.hour,
  })
}

const selectedStaffName = computed(() => {
  if (!staffFilter.value) return 'ทั้งร้าน'
  return activeStaffList.value.find((s) => String(s.id) === String(staffFilter.value))?.name || 'ช่าง'
})

function dayHoursRequestParams(extra = {}) {
  const params = { ...extra }
  if (staffFilter.value) params.staff_id = staffFilter.value
  return params
}

const editorHours = computed(() => {
  if (!hoursEditorDay.value) return []
  return (dayHoursByDate.value.get(hoursEditorDay.value) || [])
    .map((row) => ({
      ...row,
      start_hour: Number(row.start_hour),
      start_minute: Number(row.start_minute ?? 0),
      end_hour: Number(row.end_hour),
      end_minute: Number(row.end_minute ?? 0),
    }))
    .sort(
      (a, b) =>
        toMinutesFromHm(a.start_hour, a.start_minute) - toMinutesFromHm(b.start_hour, b.start_minute)
    )
})

const editorMeta = computed(() => closedDayMeta.value[hoursEditorDay.value] || { shop: false, staff: false })
const editorShopClosed = computed(() => Boolean(editorMeta.value.shop))
const editorStaffClosed = computed(() => Boolean(staffFilter.value) && Boolean(editorMeta.value.staff))
const editorDayClosed = computed(() => editorShopClosed.value || editorStaffClosed.value)
const canToggleEditorClosure = computed(() => !staffFilter.value || !editorShopClosed.value)

const editorEmptyHint = computed(() => {
  if (editorShopClosed.value) return 'วันนี้ทั้งร้านไม่รับคิว'
  if (editorStaffClosed.value) return 'ช่างคนนี้ไม่รับคิววันนี้'
  if (!staffFilter.value) return 'วันนี้ใช้เวลาเปิด-ปิดปกติ กดเพิ่มช่วงเวลาเพื่อตั้งเวลาเฉพาะวันนี้'
  return `วันนี้ยังใช้เวลาของทั้งร้าน จนกว่าจะตั้งเวลาของ${selectedStaffName.value}`
})

const dayHoursExceptEditing = computed(() => {
  if (!dayHourEditingId.value) return editorHours.value
  return editorHours.value.filter((item) => item.id !== dayHourEditingId.value)
})

const dayHourAvailableStartHours = computed(() => availableStartHoursForDay(dayHoursExceptEditing.value))
const dayHourAvailableStartMinutes = computed(() =>
  availableStartMinutesForHour(dayHourStartH.value, dayHoursExceptEditing.value)
)
const dayHourCanAddMore = computed(() => dayHourAvailableStartHours.value.length > 0)

const dayHourMaxEndM = computed(() => {
  const startM = toMinutesFromHm(dayHourStartH.value, dayHourStartM.value)
  if (dayHourEditingId.value != null && dayHourEditOriginalEndM.value != null) {
    return maxEndMinutesForDayHourEdit(startM, dayHoursExceptEditing.value, {
      editingId: dayHourEditingId.value,
      originalEndM: dayHourEditOriginalEndM.value,
      allWindows: editorHours.value,
    })
  }
  return maxEndMinutesForDayHourStart(startM, dayHoursExceptEditing.value)
})

const dayHourEndHourOptions = computed(() => {
  const startM = toMinutesFromHm(dayHourStartH.value, dayHourStartM.value)
  const maxEndM = dayHourMaxEndM.value
  return hourOptions.filter((h) => {
    const hourStartM = h * 60
    const hourEndM = h * 60 + 59
    return hourEndM > startM && hourStartM <= maxEndM && h <= 23
  })
})

const dayHourEndMinuteOptions = computed(() => {
  const startM = toMinutesFromHm(dayHourStartH.value, dayHourStartM.value)
  const maxEndM = dayHourMaxEndM.value
  const endH = dayHourEndH.value
  return minuteOptions.filter((m) => {
    const endM = toMinutesFromHm(endH, m)
    return endM > startM && endM <= maxEndM
  })
})

function defaultDayHourEndFromStart(startM, maxEndM) {
  const preferred = startM + 60
  if (preferred <= maxEndM) return preferred
  if (maxEndM > startM) return maxEndM
  return Math.min(startM + 1, maxEndM)
}

function applyDayHourEndMinutes(endM) {
  dayHourEndH.value = Math.floor(endM / 60)
  dayHourEndM.value = endM % 60
}

function syncDayHourEndAfterStartChange() {
  const startM = toMinutesFromHm(dayHourStartH.value, dayHourStartM.value)
  const maxEndM = dayHourMaxEndM.value
  const endM = toMinutesFromHm(dayHourEndH.value, dayHourEndM.value)
  if (endM <= startM || endM > maxEndM) {
    applyDayHourEndMinutes(defaultDayHourEndFromStart(startM, maxEndM))
  }
}

function clampDayHourEndAfterStart() {
  const startM = toMinutesFromHm(dayHourStartH.value, dayHourStartM.value)
  const maxEndM = dayHourMaxEndM.value
  const endM = toMinutesFromHm(dayHourEndH.value, dayHourEndM.value)
  if (endM <= startM || endM > maxEndM) {
    applyDayHourEndMinutes(defaultDayHourEndFromStart(startM, maxEndM))
    return
  }
  const allowedMinutes = dayHourEndMinuteOptions.value
  if (!allowedMinutes.includes(dayHourEndM.value)) {
    dayHourEndM.value = allowedMinutes[0] ?? 0
  }
  const allowedHours = dayHourEndHourOptions.value
  if (!allowedHours.includes(dayHourEndH.value)) {
    dayHourEndH.value = allowedHours[0] ?? 23
    clampDayHourEndAfterStart()
  }
}

function formatDayHourRange(item) {
  return `${formatHmLabel(item.start_hour, item.start_minute ?? 0)} – ${formatHmLabel(item.end_hour, item.end_minute ?? 0)}`
}

function closeDayHourForm() {
  dayHourFormOpen.value = false
  dayHourEditingId.value = null
  dayHourEditOriginalEndM.value = null
}

function openDayHoursEditor(day) {
  if (!day || saving.value || dayHourSaving.value) return
  detail.value = null
  dayPanel.value = null
  hoursEditorDay.value = day
  dayHourError.value = ''
  dayHourNotice.value = ''
  closeDayHourForm()
}

function openDayHourForm() {
  dayHourEditingId.value = null
  dayHourEditOriginalEndM.value = null
  const available = dayHourAvailableStartHours.value
  if (!available.length) {
    dayHourError.value = 'ไม่มีช่วงเวลาว่างเหลือในวันนี้'
    return
  }
  dayHourStartH.value = available[0]
  dayHourStartM.value = availableStartMinutesForHour(available[0], dayHoursExceptEditing.value)[0] ?? 0
  const startM = toMinutesFromHm(dayHourStartH.value, dayHourStartM.value)
  const maxEndM = maxEndMinutesForDayHourStart(startM, dayHoursExceptEditing.value)
  applyDayHourEndMinutes(defaultDayHourEndFromStart(startM, maxEndM))
  dayHourFormOpen.value = true
  dayHourError.value = ''
  dayHourNotice.value = ''
}

function openDayHourEdit(item) {
  dayHourEditingId.value = item.id
  dayHourEditOriginalEndM.value = toMinutesFromHm(item.end_hour, item.end_minute ?? 0)
  dayHourStartH.value = item.start_hour
  dayHourStartM.value = item.start_minute ?? 0
  dayHourEndH.value = item.end_hour
  dayHourEndM.value = item.end_minute ?? 0
  dayHourFormOpen.value = true
  dayHourError.value = ''
  dayHourNotice.value = ''
}

async function reloadAfterDayHourChange() {
  await load()
  emit('changed')
}

async function generateFullDayHours() {
  if (!hoursEditorDay.value || dayHourGenerating.value) return
  let replace = false
  if (editorHours.value.length) {
    const ok = await swal.fire({
      title: 'แทนที่ช่วงเวลาทั้งวัน?',
      text: 'จะลบช่วงเวลาเดิมแล้วสร้างใหม่ตามเวลาเปิด-ปิดปกติและความยาวคิว',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'สร้างใหม่',
      cancelButtonText: 'ยกเลิก',
    })
    if (!ok.isConfirmed) return
    replace = true
  }
  dayHourGenerating.value = true
  dayHourError.value = ''
  dayHourNotice.value = ''
  try {
    const { data } = await api.post('/api/admin/day-hours/generate-full-day', {
      schedule_date: hoursEditorDay.value,
      replace,
      ...dayHoursRequestParams(),
    })
    dayHourNotice.value = `สร้างช่วงเวลาทั้งวัน ${data.count} รายการแล้ว`
    closeDayHourForm()
    await reloadAfterDayHourChange()
  } catch (err) {
    dayHourError.value = err?.response?.data?.error || 'สร้างช่วงเวลาทั้งวันไม่สำเร็จ'
  } finally {
    dayHourGenerating.value = false
  }
}

async function saveDayHourEntry() {
  if (!hoursEditorDay.value || dayHourSaving.value) return
  const startM = toMinutesFromHm(dayHourStartH.value, dayHourStartM.value)
  const endM = toMinutesFromHm(dayHourEndH.value, dayHourEndM.value)
  if (endM <= startM) {
    dayHourError.value = 'เวลาสิ้นสุดต้องหลังเวลาเริ่ม'
    return
  }
  if (endM > toMinutesFromHm(23, 59)) {
    dayHourError.value = 'เวลาสิ้นสุดต้องไม่เกิน 23:59'
    return
  }
  dayHourSaving.value = true
  dayHourError.value = ''
  dayHourNotice.value = ''
  try {
    if (dayHourEditingId.value) {
      const { data } = await api.patch(`/api/admin/day-hours/${dayHourEditingId.value}`, {
        start_hour: dayHourStartH.value,
        start_minute: dayHourStartM.value,
        end_hour: dayHourEndH.value,
        end_minute: dayHourEndM.value,
      })
      dayHourNotice.value = data.cascaded
        ? 'บันทึกแล้ว · เลื่อนช่วงถัดไปให้อัตโนมัติ'
        : 'บันทึกช่วงเวลาแล้ว'
    } else {
      await api.post('/api/admin/day-hours', {
        schedule_date: hoursEditorDay.value,
        start_hour: dayHourStartH.value,
        start_minute: dayHourStartM.value,
        end_hour: dayHourEndH.value,
        end_minute: dayHourEndM.value,
        ...dayHoursRequestParams(),
      })
      dayHourNotice.value = 'บันทึกช่วงเวลาจองแล้ว'
    }
    closeDayHourForm()
    await reloadAfterDayHourChange()
  } catch (err) {
    dayHourError.value = err?.response?.data?.error || 'บันทึกช่วงเวลาไม่สำเร็จ'
  } finally {
    dayHourSaving.value = false
  }
}

async function removeDayHourEntry(id) {
  const ok = await swal.fire({
    title: 'ยืนยันลบช่วงเวลา',
    text: 'ลบช่วงเวลาจองนี้ใช่ไหม',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ลบ',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return
  dayHourError.value = ''
  dayHourNotice.value = ''
  try {
    await api.delete(`/api/admin/day-hours/${id}`)
    dayHourNotice.value = 'ลบช่วงเวลาแล้ว'
    closeDayHourForm()
    await reloadAfterDayHourChange()
  } catch (err) {
    dayHourError.value = err?.response?.data?.error || 'ลบช่วงเวลาไม่สำเร็จ'
  }
}

watch(dayHourStartH, () => {
  if (!dayHourFormOpen.value) return
  const allowed = dayHourAvailableStartMinutes.value
  if (!allowed.includes(dayHourStartM.value)) {
    dayHourStartM.value = allowed[0] ?? 0
  }
  syncDayHourEndAfterStartChange()
})

watch(dayHourStartM, () => {
  if (!dayHourFormOpen.value) return
  const allowed = dayHourAvailableStartMinutes.value
  if (!allowed.includes(dayHourStartM.value)) {
    dayHourStartM.value = allowed[0] ?? 0
  }
  syncDayHourEndAfterStartChange()
})

watch(dayHourEndH, () => {
  if (!dayHourFormOpen.value) return
  clampDayHourEndAfterStart()
})

function requestEdit() {
  if (!detail.value) return
  emit('edit-booking', detail.value)
}

function requestComplete() {
  if (!detail.value) return
  emit('complete-booking', detail.value)
}

function requestConfirmPayment() {
  if (!detail.value) return
  emit('confirm-payment', detail.value.id)
}

function requestCancelUnpaid() {
  if (!detail.value) return
  emit('cancel-unpaid', detail.value.id)
}

function requestCancelPaid() {
  if (!detail.value) return
  emit('cancel-paid', detail.value.id)
}

function requestRestore() {
  if (!detail.value) return
  emit('restore-booking', detail.value)
}

function requestDelete() {
  if (!detail.value) return
  emit('delete-booking', detail.value.id)
}

watch(
  () => `${detail.value?.id || ''}|${detail.value?.status || ''}|${detail.value?.slip_filename || ''}`,
  () => { void loadDetailSlipImage() }
)

watch(
  () => props.active,
  (on) => {
    if (on) {
      load()
      scheduleMeasure()
    } else {
      closeDrawer()
    }
  }
)

watch([hours, dates, loading], () => {
  if (props.active) scheduleMeasure()
})

onMounted(async () => {
  if (props.active) load()
  await nextTick()
  if (typeof ResizeObserver !== 'undefined' && scrollRef.value) {
    resizeObserver = new ResizeObserver(() => measureBoard())
    resizeObserver.observe(scrollRef.value)
  }
  window.addEventListener('resize', measureBoard)
  measureBoard()
})

onBeforeUnmount(() => {
  clearSlipPreview()
  resizeObserver?.disconnect?.()
  resizeObserver = null
  window.removeEventListener('resize', measureBoard)
})

defineExpose({ reload: load, closeDrawer })
</script>

<template>
  <section class="pms-cal nail-cal" aria-label="ปฏิทินจอง">
    <div class="cal-toolbar">
      <div class="cal-title">
        <h2>
          ปฏิทินจอง
          <span>{{ hours.length }} ชม. · {{ dates.length }} วัน</span>
          <span v-if="staffEnabled && activeStaffList.length">{{ selectedStaffName }}</span>
        </h2>
        <p>{{ rangeLabel }}</p>
      </div>
      <div class="days-field">
        <label for="nailCalDays">จำนวนวัน (1–{{ MAX_DAYS }})</label>
        <div class="days-row">
          <input
            id="nailCalDays"
            :value="days"
            type="number"
            min="1"
            :max="MAX_DAYS"
            step="1"
            inputmode="numeric"
            :disabled="loading"
            @change="applyDays($event.target.value, $event.target)"
          >
          <button
            v-for="n in dayChoices"
            :key="n"
            type="button"
            :class="{ on: days === n }"
            :disabled="loading"
            :aria-pressed="days === n"
            @click="applyDays(n)"
          >{{ n }}</button>
        </div>
      </div>
      <div class="days-field">
        <label for="nailCalBgn">ตั้งแต่วันที่</label>
        <div class="days-row">
          <button type="button" aria-label="ช่วงก่อนหน้า" :disabled="loading" @click="shiftRange(-1)">‹</button>
          <input id="nailCalBgn" v-model="bgn" type="date" :disabled="loading" @change="load">
          <button type="button" aria-label="ช่วงถัดไป" :disabled="loading" @click="shiftRange(1)">›</button>
          <button type="button" :disabled="loading" @click="goToday">วันนี้</button>
          <button type="button" :disabled="loading" title="ดูย้อนหลัง 7 วัน" @click="goPastWeek">ย้อนหลัง</button>
        </div>
      </div>
      <button type="button" :disabled="loading || saving" @click="load">รีเฟรช</button>
    </div>

    <div
      v-if="staffEnabled && activeStaffList.length"
      class="staff-tabs"
      role="tablist"
      aria-label="เลือกช่าง"
    >
      <button
        type="button"
        role="tab"
        :class="{ on: !staffFilter }"
        :aria-selected="!staffFilter"
        :disabled="loading"
        @click="selectStaff('')"
      >ทั้งร้าน</button>
      <button
        v-for="s in activeStaffList"
        :key="s.id"
        type="button"
        role="tab"
        :class="{ on: String(staffFilter) === String(s.id) }"
        :aria-selected="String(staffFilter) === String(s.id)"
        :disabled="loading"
        @click="selectStaff(s.id)"
      >{{ s.name }}</button>
    </div>

    <p v-if="errorText" class="cal-error">{{ errorText }} <button type="button" @click="load">ลองอีกครั้ง</button></p>

    <div ref="scrollRef" class="cal-scroll" :style="boardStyle" :aria-busy="loading">
      <div v-if="hours.length && dates.length" class="cal-board">
        <div class="cal-head">
          <div class="sticky-room head-label">เวลา</div>
          <div
            v-for="(day, index) in dates"
            :key="`h-${day}`"
            class="day-head"
            :class="{ weekend: weekendDays.has(day), today: day === today, past: day < today }"
          >
            <small class="month">{{ monthLabel(day, index) }}</small>
            <b>{{ day.slice(8) }}</b>
            <small>{{ weekday(day) }}</small>
            <button
              type="button"
              class="day-hours-btn"
              :class="{
                on: (dayHoursByDate.get(day) || []).length > 0,
                current: hoursEditorDay === day,
              }"
              :disabled="loading || saving"
              :aria-pressed="hoursEditorDay === day"
              aria-label="แก้ไขเวลาทั้งวัน"
              title="แก้ไขเวลาทั้งวัน"
              @click.stop="openDayHoursEditor(day)"
            >
              <span>แก้ไข</span>
              <span>เวลา</span>
            </button>
          </div>
        </div>

        <div
          class="cal-body"
          :class="{ 'is-dragging': !!drag }"
          :style="{ height: `${timelineHeightPx}px` }"
        >
          <div class="time-rail sticky-room">
            <div
              v-for="hour in hours"
              :key="`t-${hour}`"
              class="time-label"
              :style="{ height: `${rowH}px` }"
            >
              <b>{{ pad2(hour) }}:00</b>
            </div>
          </div>

          <div
            v-for="col in dayTimelines"
            :key="col.day"
            class="day-col"
            :class="{
              weekend: col.weekend,
              past: col.past,
              closed: col.closed,
              'drop-ok': dropAt?.day === col.day && dropAt?.ok,
              'drop-bad': dropAt?.day === col.day && dropAt && !dropAt.ok,
            }"
            @click="onDayColClick(col.day, $event)"
            @dragover="onDayDragOver(col.day, $event)"
            @drop="onDayDrop(col.day, $event)"
          >
            <div
              v-for="hour in hours"
              :key="`g-${col.day}-${hour}`"
              class="hour-line"
              :style="{ height: `${rowH}px` }"
            />

            <div
              v-for="(blk, bi) in col.blocks"
              :key="`b-${col.day}-${bi}`"
              class="bar ooo blocked-bar"
              :style="blk.style"
              :title="blk.reason === 'closed-day' ? 'ปิดทั้งวัน' : 'ปิดไม่ให้จอง'"
              @click.stop="openEmptyPanel(col.day, Math.floor(blk.startM / 60))"
            >
              <span class="guest">ปิด</span>
            </div>

            <div
              v-for="(open, oi) in col.opens"
              :key="`o-${col.day}-${oi}-${open.label}`"
              class="bar open-slot"
              :style="open.style"
              :title="`ว่าง ${open.label}`"
              @click.stop="openEmptyPanel(col.day, Math.floor(open.startM / 60))"
              @dragover="onDayDragOver(col.day, $event)"
              @drop="onDayDrop(col.day, $event)"
            >
              <span class="guest">
                <span class="guest-time">
                  <span>{{ open.timeStart }}</span>
                  <span v-if="open.timeEnd">–{{ open.timeEnd }}</span>
                </span>
                <span class="guest-who">ว่าง</span>
              </span>
            </div>

            <div
              v-for="bar in col.bars"
              :key="bar.item.id"
              class="bar"
              :class="[
                bar.kind,
                {
                  past: col.past && bar.item.status === 'done',
                  dragging: drag?.item?.id === bar.item.id,
                },
              ]"
              :style="bar.style"
              :draggable="canDragBooking(bar.item)"
              :title="`${timeLabel(bar.item)} ${bar.item.user_name || ''} ${membershipPayLabel(bar.item)}`"
              @dragstart="onDragStart(bar.item, col.day, $event)"
              @dragend="onDragEnd"
              @dragover="onDayDragOver(col.day, $event)"
              @drop="onDayDrop(col.day, $event)"
              @click.stop="openBookingDetail(bar.item, col.day, $event)"
            >
              <span class="guest">
                <span class="guest-time">
                  <span>{{ bar.time.start }}</span>
                  <span v-if="bar.time.end">–{{ bar.time.end }}</span>
                </span>
                <span class="guest-who" :class="{ 'member-visit-name': isVisitMember(bar.item), 'member-credit-name': isCreditMember(bar.item) }">
                  {{ bar.item.user_name || '-' }}
                  <template v-if="membershipPayLabel(bar.item)"> · {{ membershipPayLabel(bar.item) }}</template>
                  <template v-if="!staffFilter && bar.item.staff_name"> · {{ bar.item.staff_name }}</template>
                </span>
              </span>
            </div>

            <i v-if="col.day === today" class="today-line" />
          </div>
        </div>
      </div>
      <p v-else-if="!loading" class="cal-empty">ไม่มีช่วงเวลาในปฏิทิน</p>
      <p v-if="loading" class="cal-loading">กำลังโหลดปฏิทิน…</p>
    </div>

    <footer class="cal-legend">
      <span><i class="open"></i>ว่าง (แบบลูกค้า)</span>
      <span><i class="booked"></i>{{ BOOKING_STATUS.pending.label }}</span>
      <span><i class="unconfirmed"></i>{{ BOOKING_STATUS.awaiting_payment.label }}</span>
      <span><i class="done"></i>{{ BOOKING_STATUS.done.label }}</span>
      <span class="member-visit-name">ชื่อน้ำเงิน = เมมเบอร์ครั้ง</span>
      <span class="member-credit-name">ชื่อเขียว = เมมเบอร์เครดิต</span>
      <span><i class="ooo"></i>ปิดไม่ให้จอง</span>
      <small>
        เขียวอ่อน = ว่าง · เหลือง = รอทำ · น้ำเงิน = รอชำระ · เขียวเข้ม = จบคิว · แดง = ปิดไม่ให้จอง · ลากคิวไปวางบนช่องว่างเท่านั้น
      </small>
    </footer>

    <Transition name="drawer">
      <div v-if="detail || dayPanel || hoursEditorDay" class="drawer-wrap" @click.self="closeDrawer">
        <aside class="drawer" role="dialog" aria-modal="true" :aria-labelledby="hoursEditorDay ? 'day-hours-editor-title' : undefined">
          <header class="drawer-head">
            <div>
              <template v-if="detail">
                <span class="chip" :class="detail.kind">{{ kindLabel[detail.kind] }}</span>
                <h3 :class="{ 'member-visit-name': isVisitMember(detail), 'member-credit-name': isCreditMember(detail) }">{{ detail.user_name || 'คิว' }}</h3>
                <p>{{ timeLabel(detail) }} · {{ detail.day }}</p>
              </template>
              <template v-else-if="hoursEditorDay">
                <span class="chip new">เวลาจอง</span>
                <h3 id="day-hours-editor-title">แก้ไขเวลาทั้งวัน</h3>
                <p>{{ hoursEditorDay }} · {{ selectedStaffName }}</p>
              </template>
              <template v-else>
                <span class="chip" :class="dayPanel.blocked || dayPanel.closedDay ? 'ooo' : 'new'">
                  {{ dayPanel.blocked || dayPanel.closedDay ? 'ปิดไม่ให้จอง' : (dayPanel.past ? 'ย้อนหลัง' : 'ว่าง') }}
                </span>
                <h3>{{ pad2(dayPanel.hour) }}:00</h3>
                <p>{{ dayPanel.day }} · จัดการคิว / ปิดเวลา</p>
              </template>
            </div>
            <button type="button" class="icon-btn" aria-label="ปิด" @click="closeDrawer">✕</button>
          </header>

          <div class="drawer-body">
            <template v-if="detail">
              <section class="card">
                <p class="guest-name" :class="{ 'member-visit-name': isVisitMember(detail), 'member-credit-name': isCreditMember(detail) }">{{ detail.user_name || '-' }}</p>
                <dl>
                  <div v-if="membershipPayLabel(detail)"><dt>ชำระ</dt><dd>{{ membershipPayLabel(detail) }}</dd></div>
                  <div><dt>สถานะ</dt><dd>{{ bookingStatusLabel(detail.status) }}</dd></div>
                  <div><dt>เวลา</dt><dd>{{ timeLabel(detail) }}</dd></div>
                  <div><dt>วันที่</dt><dd>{{ detail.day }}</dd></div>
                  <div><dt>ช่าง</dt><dd>{{ detail.staff_name || '-' }}</dd></div>
                  <div v-if="detail.user_phone"><dt>โทร</dt><dd>{{ detail.user_phone }}</dd></div>
                  <div v-if="detail.nail_options?.length">
                    <dt>บริการ</dt>
                    <dd>{{ detail.nail_options.map((o) => o.option_name).join(', ') }}</dd>
                  </div>
                </dl>
                <div v-if="detail.status === 'awaiting_payment'" class="slip-box">
                  <p class="slip-label">สลิป</p>
                  <img v-if="slipPreviewUrl" :src="slipPreviewUrl" alt="สลิปการชำระ" class="slip-img" />
                  <p v-else-if="detail.slip_filename && slipLoadFailed" class="muted">โหลดรูปสลิปไม่ได้</p>
                  <p v-else class="muted">ยังไม่มีสลิป</p>
                </div>
                <p v-if="detail.status === 'done'" class="note">คิวทำเสร็จแล้ว — ลากย้ายไม่ได้</p>
                <p v-else-if="canDragBooking(detail)" class="note ok">ลากแถบในตารางเพื่อย้ายวัน/เวลาได้</p>
              </section>
            </template>

            <template v-else-if="dayPanel">
              <section class="card">
                <h4>{{ dayPanel.day }} · {{ pad2(dayPanel.hour) }}:00–{{ pad2(dayPanel.hour + 1) }}:00</h4>
                <p v-if="dayPanel.closedDay" class="note warn">
                  {{
                    staffFilter && closedDayMeta[dayPanel.day]?.shop
                      ? 'วันนี้ปิดไม่รับคิวทั้งร้าน'
                      : staffFilter
                        ? 'วันนี้ช่างนี้ปิดไม่รับคิว'
                        : 'วันนี้ปิดไม่รับคิวทั้งวัน'
                  }}
                </p>
                <p v-else-if="dayPanel.blocked" class="note warn">ช่วงเวลานี้ถูกปิดไม่ให้จอง</p>
                <p v-else-if="dayPanel.past" class="note">ช่วงย้อนหลัง — ดูประวัติหรือเพิ่มคิวย้อนหลังได้</p>
                <p v-else class="note ok">ว่าง — เพิ่มคิวหรือปิดไม่ให้จองช่วงนี้ได้</p>

                <button
                  v-if="dayPanel.blocked?.block && !dayPanel.closedDay"
                  type="button"
                  class="btn ghost wide"
                  :disabled="saving"
                  @click="unblockHour"
                >เปิดให้จองช่วงนี้</button>
                <button
                  v-else-if="!dayPanel.closedDay && !dayPanel.blocked"
                  type="button"
                  class="btn ghost wide"
                  :disabled="saving"
                  @click="blockHour"
                >ปิดไม่ให้จองเวลานี้</button>
                <button
                  type="button"
                  class="btn ghost wide"
                  :disabled="saving"
                  @click="toggleDayClosure"
                >{{
                  dayPanel.closedDay
                    ? (staffFilter && closedDayMeta[dayPanel.day]?.shop
                      ? 'วันนี้ปิดทั้งร้าน (เปิดที่แท็บทั้งร้าน)'
                      : 'เปิดรับคิวทั้งวันอีกครั้ง')
                    : (staffFilter ? 'ปิดไม่รับคิวทั้งวันของช่างนี้' : 'ปิดไม่รับคิวทั้งวัน')
                }}</button>
                <button
                  type="button"
                  class="btn ghost wide"
                  :disabled="saving"
                  @click="openDayHoursEditor(dayPanel.day)"
                >แก้ไขเวลาทั้งวัน</button>
              </section>

              <section v-if="dayPanel.bookings?.length" class="card">
                <h4>คิวช่วงนี้</h4>
                <ul class="lines">
                  <li v-for="item in dayPanel.bookings" :key="item.id">
                    <button type="button" class="link" @click="openBookingDetail(item, dayPanel.day)">
                      {{ timeLabel(item) }} · <span :class="{ 'member-visit-name': isVisitMember(item), 'member-credit-name': isCreditMember(item) }">{{ item.user_name || '-' }}</span>
                      <small v-if="membershipPayLabel(item)">{{ membershipPayLabel(item) }}</small>
                      <small>{{ bookingStatusLabel(item.status) }}</small>
                    </button>
                  </li>
                </ul>
              </section>
            </template>

            <template v-else-if="hoursEditorDay">
              <p v-if="dayHourNotice" class="note ok">{{ dayHourNotice }}</p>
              <p v-if="dayHourError" class="note warn">{{ dayHourError }}</p>
              <AdminBookingDaySchedulePanel
                compact
                inline-edit
                :show-intro="false"
                :hours="editorHours"
                :empty-hint="editorEmptyHint"
                :staff-scoped="!!staffFilter"
                :shop-closed="editorShopClosed"
                :day-closed="editorDayClosed"
                :form-open="dayHourFormOpen"
                :editing-id="dayHourEditingId"
                :can-add-more="dayHourCanAddMore"
                :can-toggle-closure="canToggleEditorClosure"
                :closure-saving="saving"
                :generating="dayHourGenerating"
                :saving="dayHourSaving"
                :start-hour="dayHourStartH"
                :start-minute="dayHourStartM"
                :end-hour="dayHourEndH"
                :end-minute="dayHourEndM"
                :start-hour-options="dayHourAvailableStartHours"
                :start-minute-options="dayHourAvailableStartMinutes"
                :end-hour-options="dayHourEndHourOptions"
                :end-minute-options="dayHourEndMinuteOptions"
                :format-range="formatDayHourRange"
                @update:start-hour="dayHourStartH = $event"
                @update:start-minute="dayHourStartM = $event"
                @update:end-hour="dayHourEndH = $event"
                @update:end-minute="dayHourEndM = $event"
                @toggle-closure="toggleDayClosure(hoursEditorDay)"
                @generate-full-day="generateFullDayHours"
                @open-add="openDayHourForm"
                @edit="openDayHourEdit"
                @remove="removeDayHourEntry"
                @save="saveDayHourEntry"
                @cancel-form="closeDayHourForm"
              />
            </template>
          </div>

          <footer class="drawer-foot">
            <template v-if="detail">
              <button type="button" class="btn ghost" @click="closeDrawer">ปิด</button>
              <button
                v-if="detail.status !== 'cancelled'"
                type="button"
                class="btn ghost"
                @click="requestEdit"
              >แก้ไข</button>
              <button
                v-if="detail.status === 'awaiting_payment'"
                type="button"
                class="btn ghost"
                @click="requestConfirmPayment"
              >ยืนยันชำระ</button>
              <button
                v-if="detail.status === 'awaiting_payment'"
                type="button"
                class="btn ghost"
                @click="requestCancelUnpaid"
              >ยกเลิก</button>
              <button
                v-if="detail.status === 'pending'"
                type="button"
                class="btn"
                @click="requestComplete"
              >จบคิว</button>
              <button
                v-if="detail.status === 'pending'"
                type="button"
                class="btn ghost"
                @click="requestCancelPaid"
              >ยกเลิก</button>
              <button
                v-if="detail.status === 'cancelled'"
                type="button"
                class="btn"
                @click="requestRestore"
              >คืนสถานะ</button>
              <button
                v-if="detail.status === 'cancelled'"
                type="button"
                class="btn ghost"
                @click="requestDelete"
              >ลบ</button>
            </template>
            <template v-else-if="hoursEditorDay">
              <button type="button" class="btn ghost" @click="closeDrawer">ปิด</button>
            </template>
            <template v-else-if="dayPanel">
              <button type="button" class="btn ghost" @click="closeDrawer">ปิด</button>
              <button
                type="button"
                class="btn"
                :disabled="dayPanel.closedDay || !!dayPanel.blocked"
                @click="requestAdd"
              >เพิ่มคิว</button>
            </template>
          </footer>
        </aside>
      </div>
    </Transition>
  </section>
</template>

<style scoped>
.pms-cal {
  --q-booked: #f4f58a;
  --q-booked-line: #d4d24a;
  --q-done: #1b6b3a;
  --q-done-line: #14532d;
  --q-wait: #b9dcff;
  --q-wait-line: #6aa4e8;
  --q-closed: #e23b3b;
  --q-closed-line: #b91c1c;
  --q-closed-wash: #fde8e8;
  --q-today: #DFE5F5;
  --q-today-line: #4F5E88;
  --q-open: #d9f5e4;
  --q-open-line: #7dcea0;
  --q-open-text: #14633a;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  /* เต็มความสูงจอลบแถบแอดมินด้านบน — ตารางยืด/หดเอง */
  min-height: min(720px, calc(100dvh - 11rem - env(safe-area-inset-bottom, 0px)));
  height: calc(100dvh - 11rem - env(safe-area-inset-bottom, 0px));
  max-height: calc(100dvh - 9.5rem - env(safe-area-inset-bottom, 0px));
}
.cal-toolbar { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: end; flex: none; }
.cal-title { min-width: 0; flex: 1 1 140px; }
.cal-toolbar h2 { margin: 0; font-size: 16px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.cal-toolbar h2 span, .cal-legend i { border-radius: 4px; }
.cal-toolbar h2 span { background: var(--q-today); color: var(--q-today-line); font-size: 11px; padding: 1px 7px; }
.cal-toolbar p, .cal-legend small { margin: 2px 0 0; color: var(--color-text-secondary); font-size: 12px; }
.cal-toolbar label { display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: var(--color-text-secondary); }
.cal-toolbar input, .cal-toolbar select, .cal-toolbar button {
  height: 36px; border: 1px solid var(--color-border); border-radius: 7px; background: var(--color-surface-elevated); padding: 0 8px; font: inherit; color: var(--color-text-primary);
}
.days-field { display: flex; flex-direction: column; gap: 4px; }
.days-row { display: flex; gap: 4px; flex-wrap: wrap; }
.days-row input[type="number"] { width: 64px; text-align: center; font-weight: 600; }
.days-row button { min-width: 36px; padding: 0 6px; color: var(--color-text-secondary); cursor: pointer; }
.days-row button:disabled { cursor: default; opacity: .6; }
.cal-toolbar .grow { flex: 1; min-width: 140px; }
.cal-toolbar .grow input, .cal-toolbar .grow select { width: 100%; }
.cal-toolbar button.on {
  background: var(--q-today);
  border-color: var(--q-today-line);
  color: var(--color-text-primary);
}
.cal-error { margin: 0; color: var(--color-error); font-size: 13px; flex: none; }
.staff-tabs {
  display: flex;
  flex-wrap: nowrap;
  gap: 6px;
  padding: 2px 0 4px;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
  flex: none;
}
.staff-tabs button {
  height: 34px;
  padding: 0 12px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface-elevated);
  color: var(--color-text-secondary);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  flex: none;
  white-space: nowrap;
}
.staff-tabs button.on {
  background: var(--q-today);
  border-color: var(--q-today-line);
  color: var(--color-text-primary);
}
.staff-tabs button:disabled { opacity: .55; cursor: default; }

.cal-scroll {
  --room-w: 72px;
  --day-w: 128px;
  --row-h: 48px;
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: var(--color-surface-elevated);
  touch-action: pan-x pan-y;
}
.cal-board { min-width: max-content; font-size: 12px; width: max-content; }
.cal-head {
  position: sticky; top: 0; z-index: 4;
  display: flex; background: var(--color-surface); border-bottom: 1px solid var(--color-border);
}
.cal-head .sticky-room,
.cal-head .day-head {
  flex: none;
  box-sizing: border-box;
  text-align: center;
  padding: 6px 4px;
  border-right: 1px solid var(--color-border);
}
.cal-head .sticky-room {
  width: var(--room-w); min-width: var(--room-w);
  position: sticky; left: 0; z-index: 5;
  background: var(--color-surface); color: var(--color-text-secondary); font-size: 11px; font-weight: 600;
}
.day-head { width: var(--day-w); min-width: var(--day-w); color: var(--color-text-primary); }
.day-head b { display: block; font-size: 13px; line-height: 1.1; }
.day-head small { display: block; color: var(--color-text-secondary); font-weight: 500; line-height: 1.1; }
.day-head small.month { min-height: 12px; color: var(--color-text-secondary); font-weight: 700; }
.day-head.weekend { background: var(--color-surface-muted); }
.day-head.past { background: var(--color-surface-muted); }
.day-head.today {
  background: var(--q-today);
  color: var(--color-text-primary);
  box-shadow: inset 0 -2px 0 var(--q-today-line);
}
.day-head.today small { color: var(--q-today-line); }
.day-hours-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 100%;
  margin-top: 4px;
  min-height: 28px;
  padding: 2px 1px;
  border: 1px solid color-mix(in srgb, var(--q-today-line) 45%, white);
  border-radius: 7px;
  background: var(--color-surface-elevated);
  color: var(--q-today-line);
  font: inherit;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.15;
  cursor: pointer;
}
.day-hours-btn:hover:not(:disabled) { background: var(--q-today); }
.day-hours-btn:focus-visible { outline: 2px solid var(--q-today-line); outline-offset: 1px; }
.day-hours-btn:disabled { opacity: 0.5; cursor: default; }
.day-hours-btn.on {
  background: var(--q-today);
  border-color: var(--q-today-line);
  color: var(--color-text-primary);
}
.day-head.today .day-hours-btn {
  background: var(--color-surface-elevated);
  color: var(--q-today-line);
  border-color: color-mix(in srgb, var(--q-today-line) 40%, white);
}
.day-head.today .day-hours-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--q-today) 70%, white); }
.day-head.today .day-hours-btn.on {
  background: var(--q-today-line);
  color: #fff;
  border-color: var(--q-today-line);
}
.day-head.today .day-hours-btn:focus-visible { outline-color: var(--q-today-line); }
.day-hours-btn.current { box-shadow: inset 0 0 0 1px currentColor; }

.cal-body { display: flex; position: relative; }
.time-rail {
  position: sticky; left: 0; z-index: 3;
  width: var(--room-w); min-width: var(--room-w);
  background: var(--color-surface-elevated); border-right: 1px solid var(--color-border); box-sizing: border-box;
}
.time-label {
  box-sizing: border-box;
  padding: 4px 8px;
  border-bottom: 1px solid var(--color-border);
  color: var(--color-text-secondary);
}
.time-label b { display: block; font-size: 12px; font-variant-numeric: tabular-nums; }

.day-col {
  position: relative;
  flex: none;
  width: var(--day-w); min-width: var(--day-w);
  border-right: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
  cursor: crosshair;
}
.day-col.weekend { background: var(--color-surface); }
.day-col.past { background: var(--color-surface-muted); }
.day-col.closed { background: var(--q-closed-wash); }
.day-col.drop-ok { background: var(--q-open); }
.day-col.drop-bad { background: var(--q-closed-wash); }
.hour-line {
  box-sizing: border-box;
  border-bottom: 1px solid var(--color-border);
  pointer-events: none;
}

.bar {
  position: absolute;
  z-index: 2;
  box-sizing: border-box;
  display: flex;
  align-items: flex-start;
  padding-top: 2px;
  border: 1px solid transparent;
  border-radius: 6px;
  overflow: hidden;
  cursor: pointer;
}
.bar.booked {
  background: var(--q-booked);
  border-color: var(--q-booked-line);
}
.bar.unconfirmed {
  background: var(--q-wait);
  border-color: var(--q-wait-line);
}
.bar.done {
  background: var(--q-done);
  border-color: var(--q-done-line);
}
.bar.done .guest { color: #fff; }
.bar.done .guest-who { opacity: 1; }
.bar.done .member-visit-name,
.bar.done .guest-who.member-visit-name { color: #dbeafe; }
.bar.done .member-credit-name,
.bar.done .guest-who.member-credit-name { color: #bbf7d0; }
.bar.cancelled { background: var(--color-surface-muted); border-color: var(--color-border-strong); }
.bar.ooo {
  background: var(--q-closed);
  border-color: var(--q-closed-line);
  z-index: 1; opacity: .92; cursor: pointer;
}
.bar.ooo .guest { color: #fff; }
.bar.open-slot {
  background: var(--q-open);
  border-color: var(--q-open-line);
  z-index: 1;
  opacity: .95;
  cursor: pointer;
}
.bar.open-slot .guest {
  color: var(--q-open-text);
  font-weight: 700;
}
.bar:hover { box-shadow: 0 0 0 2px color-mix(in srgb, var(--q-today-line) 35%, transparent); z-index: 3; }
.guest {
  min-width: 0; max-width: 100%; box-sizing: border-box;
  padding: 1px 6px; overflow: hidden;
  font-size: 11px; font-weight: 700; color: var(--color-text-primary);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: flex-start;
  gap: 0;
  line-height: 1.15;
  white-space: normal;
}
.guest-time {
  display: flex;
  flex-flow: row wrap;
  align-items: baseline;
  max-width: 100%;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
}
.guest-time > span {
  white-space: nowrap;
}
.guest-who {
  display: block;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 600;
  opacity: .92;
}
.member-visit-name,
.guest-who.member-visit-name {
  color: #1d4ed8;
  font-weight: 700;
}
.member-credit-name,
.guest-who.member-credit-name {
  color: #0f766e;
  font-weight: 700;
}
.bar[draggable="true"] { cursor: grab; }
.bar[draggable="true"]:active { cursor: grabbing; }
.bar.dragging { opacity: .4; }
/* ระหว่างลาก ให้วางลงพื้นวันได้ ไม่โดนแถบอื่นบัง */
.cal-body.is-dragging .bar:not(.dragging) { pointer-events: none; }
.cal-body.is-dragging .blocked-bar,
.cal-body.is-dragging .open-slot { pointer-events: none; }
.today-line {
  position: absolute; top: 0; bottom: 0; left: 0; width: 2px;
  background: var(--q-today-line); pointer-events: none; z-index: 1;
}
.cal-empty, .cal-loading { padding: 28px; text-align: center; color: var(--color-text-secondary); }
.cal-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
  font-size: 12px;
  flex: none;
}
.cal-legend i { width: 14px; height: 14px; display: inline-block; margin-right: 4px; vertical-align: -2px; }
.cal-legend .open { background: var(--q-open); border: 1px solid var(--q-open-line); box-sizing: border-box; }
.cal-legend .booked { background: var(--q-booked); border: 1px solid var(--q-booked-line); box-sizing: border-box; }
.cal-legend .unconfirmed { background: var(--q-wait); border: 1px solid var(--q-wait-line); box-sizing: border-box; }
.cal-legend .done { background: var(--q-done); border: 1px solid var(--q-done-line); box-sizing: border-box; }
.cal-legend .ooo { background: var(--q-closed); border: 1px solid var(--q-closed-line); box-sizing: border-box; }

.drawer-wrap {
  position: fixed; inset: 0; z-index: 70;
  display: flex; justify-content: flex-end;
  background: rgba(0, 21, 41, .32);
}
.drawer {
  width: min(460px, 100%); height: 100%;
  display: flex; flex-direction: column;
  background: #f5f8fc; color: #142033;
  box-shadow: -12px 0 32px rgba(0, 21, 41, .16);
}
.drawer-head {
  display: flex; justify-content: space-between; align-items: flex-start; gap: 12px;
  padding: 18px 20px 14px; background: #fff; border-bottom: 1px solid #e1e8f2;
}
.drawer-head h3 { margin: 8px 0 0; font-size: 22px; line-height: 1.2; }
.drawer-head p { margin: 2px 0 0; color: #6d7f96; font-size: 13px; }
.icon-btn {
  width: 36px; height: 36px; flex: none;
  border: 1px solid #d4e0ee; border-radius: 10px;
  background: #fff; color: #44566c; font-size: 14px; cursor: pointer;
}
.chip {
  display: inline-block; padding: 3px 10px; border-radius: 999px;
  font-size: 12px; font-weight: 700; color: #142033;
}
.chip.booked { background: var(--q-booked); }
.chip.unconfirmed { background: var(--q-wait); }
.chip.done { background: var(--q-done); color: #fff; }
.chip.cancelled { background: var(--color-surface-muted); }
.chip.ooo { background: var(--q-closed); color: #fff; }
.chip.new { background: var(--q-open); color: var(--q-open-text); }
.chip.history { background: var(--q-done); color: #fff; }
.drawer-body {
  flex: 1; min-height: 0; overflow-y: auto;
  padding: 16px 20px; display: flex; flex-direction: column; gap: 12px;
}
.card {
  background: #fff; border: 1px solid #e1e8f2; border-radius: 14px;
  padding: 14px 16px; display: grid; gap: 10px;
}
.slip-box { display: grid; gap: 8px; }
.slip-label { margin: 0; font-size: 13px; font-weight: 700; }
.slip-img {
  display: block;
  width: 100%;
  max-height: 320px;
  object-fit: contain;
  border-radius: 12px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-muted);
}
.card h4 { margin: 0; font-size: 14px; }
.guest-name { margin: 0; font-size: 17px; font-weight: 700; overflow-wrap: anywhere; }
.card dl { margin: 0; display: grid; gap: 7px; }
.card dl div { display: flex; justify-content: space-between; gap: 16px; font-size: 14px; }
.card dt { color: #6d7f96; flex: none; }
.card dd { margin: 0; text-align: right; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.note {
  margin: 0; padding: 10px 14px; border-radius: 12px;
  background: #eaf1f9; color: #2c4460; font-size: 13px; line-height: 1.5;
}
.note.warn { background: #fff3e0; color: #8a4b00; }
.note.ok { background: #e6f6ec; color: #0c6b34; }
.lines { list-style: none; margin: 0; padding: 0; }
.lines li {
  display: flex; justify-content: space-between; align-items: baseline; gap: 12px;
  padding: 8px 0; border-top: 1px solid #eef2f7; font-size: 14px;
}
.lines li:first-child { border-top: 0; padding-top: 0; }
.lines small { display: block; color: #8494a8; font-size: 11px; }
.link {
  border: 0; background: none; padding: 0; text-align: left;
  color: #0061a1; font: inherit; cursor: pointer;
}
.btn {
  height: 44px; padding: 0 18px; border: 1px solid var(--color-primary); border-radius: 11px;
  background: var(--color-primary); color: var(--color-on-primary); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer;
}
.btn.ghost { background: var(--color-surface-elevated); color: var(--color-text-primary); border-color: var(--color-border-strong); }
.btn.wide { width: 100%; }
.btn:disabled { opacity: .45; cursor: not-allowed; }
.drawer-foot {
  display: flex; flex-wrap: wrap; gap: 10px;
  padding: 14px 20px; background: #fff; border-top: 1px solid #e1e8f2;
}
.drawer-foot .btn { flex: 1; min-width: 96px; }
.drawer-enter-active, .drawer-leave-active { transition: opacity .18s ease; }
.drawer-enter-active .drawer, .drawer-leave-active .drawer { transition: transform .18s ease; }
.drawer-enter-from, .drawer-leave-to { opacity: 0; }
.drawer-enter-from .drawer, .drawer-leave-to .drawer { transform: translateX(24px); }
@media (prefers-reduced-motion: reduce) {
  .drawer-enter-active, .drawer-leave-active,
  .drawer-enter-active .drawer, .drawer-leave-active .drawer { transition: none; }
}

@media (max-width: 720px) {
  .pms-cal {
    height: calc(100dvh - 10.5rem - env(safe-area-inset-bottom, 0px));
    max-height: calc(100dvh - 9rem - env(safe-area-inset-bottom, 0px));
    min-height: 360px;
    gap: 6px;
  }
  .cal-toolbar {
    gap: 6px;
  }
  .cal-toolbar h2 {
    font-size: 15px;
  }
  .cal-toolbar input,
  .cal-toolbar select,
  .cal-toolbar button {
    height: 32px;
    font-size: 13px;
  }
  .days-row input[type="number"] {
    width: 52px;
  }
  .day-head {
    padding: 4px 2px;
  }
  .day-head b {
    font-size: 12px;
  }
  .day-head small {
    font-size: 10px;
  }
  .time-label {
    padding: 2px 4px;
  }
  .time-label b {
    font-size: 11px;
  }
  .guest {
    font-size: 10px;
    padding: 1px 3px;
    gap: 0;
    line-height: 1.05;
  }
  .guest-time {
    font-size: 10px;
    line-height: 1.05;
  }
  .guest-who {
    font-size: 9px;
    margin-top: 1px;
  }
  .cal-legend small {
    display: none;
  }
  .drawer {
    width: 100%;
  }
}
</style>
