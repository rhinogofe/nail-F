<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import api from '../api/axios'
import Swal from 'sweetalert2'
import { BOOKING_STATUS, bookingStatusLabel } from '../constants/bookingStatus'
import {
  normalizeShopOpenHour,
  normalizeShopLastBookingHour,
  normalizeBookingSlotHours,
} from '../utils/bookingSlots'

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
const dayChoices = [7, 10, 31]
const loading = ref(false)
const saving = ref(false)
const errorText = ref('')
const days = ref(savedDays())
const bgn = ref(bangkokToday())
const bookings = ref([])
const blocks = ref([])
const closures = ref([])
const openHour = ref(9)
const lastBookingHour = ref(18)
const slotHours = ref(1)
const detail = ref(null)
const dayPanel = ref(null)
const staffFilter = ref('')
const staffList = ref([])
const drag = ref(null)
const dropAt = ref(null)
let dragData = null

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

function addDaysYmd(ymd, n) {
  const [y, m, d] = String(ymd).split('-').map(Number)
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + n))
  return dt.toISOString().slice(0, 10)
}

function formatDateKey(value) {
  if (!value) return ''
  if (typeof value === 'string') return value.slice(0, 10)
  try {
    return new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
  } catch {
    return ''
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
  const sh = Number(item.start_hour)
  const sm = Number(item.start_minute ?? 0)
  const eh = item.end_hour != null ? Number(item.end_hour) : null
  const em = Number(item.end_minute ?? 0)
  if (eh == null || Number.isNaN(eh)) return `${pad2(sh)}:${pad2(sm)}`
  return `${pad2(sh)}:${pad2(sm)}–${pad2(eh)}:${pad2(em)}`
}

function kindOf(status) {
  if (status === 'awaiting_payment') return 'unconfirmed'
  if (status === 'pending') return 'booked'
  if (status === 'done') return 'done'
  if (status === 'cancelled') return 'cancelled'
  return 'booked'
}

function bookingStartHour(item) {
  return Number(item.start_hour)
}

function bookingSpanHours(item) {
  const startM = Number(item.start_hour) * 60 + Number(item.start_minute ?? 0)
  let endM
  if (item.end_hour != null) {
    endM = Number(item.end_hour) * 60 + Number(item.end_minute ?? 0)
  } else {
    endM = startM + normalizeBookingSlotHours(slotHours.value) * 60
  }
  const span = Math.max(1, Math.ceil((endM - startM) / 60))
  return span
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
    const sh = bookingStartHour(item)
    if (Number.isInteger(sh)) {
      for (let h = sh; h < sh + bookingSpanHours(item); h += 1) set.add(h)
    }
  }
  return [...set].filter((h) => h >= 0 && h <= 23).sort((a, b) => a - b)
})

const closedDays = computed(() => {
  const map = {}
  for (const item of closures.value || []) {
    const key = formatDateKey(item.schedule_date)
    if (key && !item.staff_id) map[key] = true
  }
  return map
})

const visibleBookings = computed(() => {
  const from = dates.value[0]
  const to = dates.value[dates.value.length - 1]
  const staffId = staffFilter.value
  return (bookings.value || []).filter((item) => {
    const date = formatDateKey(item.booking_date)
    if (!date || date < from || date > to) return false
    if (staffId && String(item.staff_id || '') !== String(staffId)) return false
    return true
  })
})

const bookingsByDateHour = computed(() => {
  const map = new Map()
  for (const item of visibleBookings.value) {
    if (item.status === 'cancelled') continue
    const date = formatDateKey(item.booking_date)
    const hour = bookingStartHour(item)
    const key = `${date}|${hour}`
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(item)
  }
  for (const list of map.values()) {
    list.sort((a, b) => Number(a.start_minute ?? 0) - Number(b.start_minute ?? 0))
  }
  return map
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

function isHourBlocked(day, hour) {
  if (closedDays.value[day]) return { full: true, block: null }
  const list = blocksByDate.value.get(day) || []
  for (const block of list) {
    if (block.is_full_day) return { full: true, block }
    const start = Number(block.start_hour)
    const end = Number(block.end_hour)
    if (Number.isFinite(start) && Number.isFinite(end) && hour >= start && hour < end) {
      return { full: false, block }
    }
  }
  return null
}

/** สร้างเซลล์ต่อคอลัมน์วัน: rowspan ตามชั่วโมงที่ถูกครอบ */
const segmentsByDate = computed(() => {
  const map = new Map()
  const hourList = hours.value
  for (const day of dates.value) {
    const segs = []
    let i = 0
    while (i < hourList.length) {
      const hour = hourList[i]
      const blocked = isHourBlocked(day, hour)
      const list = bookingsByDateHour.value.get(`${day}|${hour}`) || []

      if (blocked) {
        let end = i
        while (end + 1 < hourList.length && isHourBlocked(day, hourList[end + 1])) end += 1
        segs.push({
          day,
          hour,
          index: i,
          span: end - i + 1,
          kind: 'blocked',
          block: blocked.block,
          bookings: [],
          weekend: weekendDays.value.has(day),
          past: day < today.value,
        })
        i = end + 1
        continue
      }

      if (list.length) {
        const span = Math.max(...list.map((item) => bookingSpanHours(item)))
        const endHour = hour + span
        let end = i
        while (end + 1 < hourList.length && hourList[end + 1] < endHour) end += 1
        segs.push({
          day,
          hour,
          index: i,
          span: end - i + 1,
          kind: 'booking',
          bookings: list,
          weekend: weekendDays.value.has(day),
          past: day < today.value,
        })
        i = end + 1
        continue
      }

      segs.push({
        day,
        hour,
        index: i,
        span: 1,
        kind: 'empty',
        bookings: [],
        weekend: weekendDays.value.has(day),
        past: day < today.value,
      })
      i += 1
    }
    map.set(day, segs)
  }
  return map
})

function segsFor(day) {
  return segmentsByDate.value.get(day) || []
}

/** ตารางชั่วโมง×วัน: null = ถูก rowspan จากแถวก่อนหน้าครอบแล้ว */
const gridRows = computed(() => {
  const hourList = hours.value
  const dayList = dates.value
  const covered = new Set()
  return hourList.map((hour, hi) => {
    const cells = dayList.map((day) => {
      const key = `${day}|${hour}`
      if (covered.has(key)) return null
      const seg = segsFor(day).find((s) => s.hour === hour)
      if (!seg) {
        return {
          day,
          hour,
          index: hi,
          span: 1,
          kind: 'empty',
          bookings: [],
          weekend: weekendDays.value.has(day),
          past: day < today.value,
        }
      }
      for (let s = 0; s < seg.span; s += 1) {
        const h = hourList[hi + s]
        if (h != null) covered.add(`${day}|${h}`)
      }
      return seg
    })
    return { hour, cells }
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
    const tasks = [
      api.get('/api/admin/bookings'),
      api.get('/api/admin/settings/shop-hours'),
      api.get('/api/admin/staff').catch(() => ({ data: [] })),
      ...monthList.map((month) => api.get('/api/admin/blocks', { params: { month } })),
      ...monthList.map((month) => api.get('/api/admin/day-closures', { params: { month } })),
    ]
    const results = await Promise.all(tasks)
    const bookingsRes = results[0]
    const hoursRes = results[1]
    const staffRes = results[2]
    const blockResList = results.slice(3, 3 + monthList.length)
    const closureResList = results.slice(3 + monthList.length)

    bookings.value = Array.isArray(bookingsRes.data) ? bookingsRes.data : []
    staffList.value = Array.isArray(staffRes.data) ? staffRes.data : []
    openHour.value = normalizeShopOpenHour(hoursRes.data?.open_hour)
    slotHours.value = normalizeBookingSlotHours(hoursRes.data?.slot_hours)
    lastBookingHour.value = normalizeShopLastBookingHour(
      hoursRes.data?.last_booking_hour,
      openHour.value,
      slotHours.value
    )
    blocks.value = blockResList.flatMap((res) => res.data || [])
    closures.value = closureResList.flatMap((res) => res.data || [])
  } catch (err) {
    errorText.value = err?.response?.data?.error || 'โหลดปฏิทินไม่สำเร็จ'
  } finally {
    loading.value = false
  }
}

function openBookingDetail(item, day, event) {
  event?.stopPropagation?.()
  dayPanel.value = null
  detail.value = {
    ...item,
    day: day || formatDateKey(item.booking_date),
    kind: kindOf(item.status),
  }
}

function openEmptyPanel(day, hour) {
  detail.value = null
  dayPanel.value = {
    day,
    hour,
    closedDay: Boolean(closedDays.value[day]),
    blocked: isHourBlocked(day, hour),
    past: day < today.value,
  }
}

function onCellClick(seg) {
  if (seg.kind === 'booking' && seg.bookings.length === 1) {
    openBookingDetail(seg.bookings[0], seg.day)
    return
  }
  if (seg.kind === 'booking' && seg.bookings.length > 1) {
    dayPanel.value = {
      day: seg.day,
      hour: seg.hour,
      closedDay: false,
      blocked: null,
      past: seg.past,
      bookings: seg.bookings,
    }
    detail.value = null
    return
  }
  openEmptyPanel(seg.day, seg.hour)
}

function closeDrawer() {
  detail.value = null
  dayPanel.value = null
}

function canDragBooking(item) {
  if (!item) return false
  if (saving.value || loading.value) return false
  // ทำเสร็จแล้วลากย้ายไม่ได้ · ยกเลิกก็ไม่ลาก
  if (item.status === 'done' || item.status === 'cancelled') return false
  return true
}

function endDrag() {
  dragData = null
  drag.value = null
  dropAt.value = null
}

function onDragStart(item, seg, event) {
  if (!canDragBooking(item)) {
    event.preventDefault()
    return
  }
  dragData = {
    item,
    fromDay: seg.day,
    fromHour: seg.hour,
    span: bookingSpanHours(item),
  }
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', String(item.id))
  setTimeout(() => { if (dragData) drag.value = dragData }, 0)
}

function dropCheck(seg) {
  const moving = dragData
  if (!moving) return { ok: false, reason: '' }
  if (seg.kind === 'blocked' || closedDays.value[seg.day]) {
    return { ok: false, reason: 'ช่วงนี้ปิดไม่ให้จอง' }
  }
  if (seg.day === moving.fromDay && seg.hour === moving.fromHour) {
    return { ok: false, reason: '' }
  }
  // ชนคิวอื่นในชั่วโมงปลายทาง (ไม่นับตัวเอง)
  const existing = bookingsByDateHour.value.get(`${seg.day}|${seg.hour}`) || []
  const conflict = existing.some((b) => b.id !== moving.item.id && b.status !== 'cancelled')
  if (conflict) return { ok: false, reason: 'มีคิวอื่นอยู่แล้ว' }
  return { ok: true, reason: '' }
}

function dropClass(seg) {
  if (!drag.value) return ''
  const check = dropCheck(seg)
  if (!check.ok && !check.reason) return ''
  return check.ok ? 'drop-ok' : 'drop-bad'
}

function onDragOver(seg, event) {
  if (!dragData) return
  event.preventDefault()
  const check = dropCheck(seg)
  event.dataTransfer.dropEffect = check.ok ? 'move' : 'none'
  dropAt.value = { day: seg.day, hour: seg.hour, ok: check.ok }
}

async function onDrop(seg, event) {
  event.preventDefault()
  const moving = dragData
  endDrag()
  if (!moving) return
  const check = dropCheck(seg)
  if (!check.ok) {
    if (check.reason) {
      await swal.fire({ icon: 'info', title: 'ย้ายคิวไม่ได้', text: check.reason })
    }
    return
  }
  await moveBooking(moving.item, seg.day, seg.hour)
}

async function moveBooking(item, day, hour) {
  saving.value = true
  errorText.value = ''
  try {
    await api.patch(`/api/admin/bookings/${item.id}`, {
      total: item.total != null && item.total !== '' ? Number(item.total) : 0,
      booking_date: day,
      start_hour: hour,
      start_minute: Number(item.start_minute ?? 0),
    })
    await load()
    emit('changed')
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
    closeDrawer()
    await load()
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
    closeDrawer()
    await load()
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

async function toggleDayClosure() {
  if (!dayPanel.value || saving.value) return
  const closing = !dayPanel.value.closedDay
  const ok = await swal.fire({
    title: closing ? 'ปิดไม่รับคิวทั้งวัน?' : 'เปิดรับคิวทั้งวันอีกครั้ง?',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: closing ? 'ปิดทั้งวัน' : 'เปิดรับคิว',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return
  saving.value = true
  try {
    await api.post('/api/admin/day-closures', {
      schedule_date: dayPanel.value.day,
      closed: closing,
    })
    dayPanel.value = { ...dayPanel.value, closedDay: closing }
    await load()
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
  () => props.active,
  (on) => {
    if (on) load()
    else closeDrawer()
  }
)

onMounted(() => {
  if (props.active) load()
})

defineExpose({ reload: load, closeDrawer })
</script>

<template>
  <section class="pms-cal nail-cal" aria-label="ปฏิทินจอง">
    <div class="cal-toolbar">
      <div>
        <h2>ปฏิทินจอง <span>{{ hours.length }} ชม. · {{ dates.length }} วัน</span></h2>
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
      <label v-if="staffEnabled && staffList.length" class="grow">ช่าง
        <select v-model="staffFilter">
          <option value="">ทุกช่าง</option>
          <option v-for="s in staffList.filter((x) => x.is_active !== false)" :key="s.id" :value="s.id">
            {{ s.name }}
          </option>
        </select>
      </label>
      <button type="button" :disabled="loading || saving" @click="load">รีเฟรช</button>
    </div>

    <p v-if="errorText" class="cal-error">{{ errorText }} <button type="button" @click="load">ลองอีกครั้ง</button></p>

    <div class="cal-scroll" :aria-busy="loading">
      <table v-if="hours.length && dates.length">
        <thead>
          <tr class="head-days">
            <th class="sticky-room">เวลา</th>
            <th
              v-for="(day, index) in dates"
              :key="day"
              :class="{ weekend: weekendDays.has(day), today: day === today, past: day < today }"
            >
              <small class="month">{{ monthLabel(day, index) }}</small>
              <b>{{ day.slice(8) }}</b>
              <small>{{ weekday(day) }}</small>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in gridRows" :key="`h-${row.hour}`">
            <th class="sticky-room">
              <b>{{ pad2(row.hour) }}:00</b>
              <small>– {{ pad2(row.hour + 1) }}:00</small>
            </th>
            <template v-for="(seg, di) in row.cells" :key="`${dates[di]}-${row.hour}`">
              <td
                v-if="seg"
                :rowspan="seg.span"
                :class="[
                  seg.kind === 'empty' ? 'empty' : 'stay',
                  dropClass(seg),
                  {
                    weekend: seg.weekend,
                    past: seg.past,
                    blocked: seg.kind === 'blocked',
                    dragging: drag && drag.fromDay === seg.day && drag.fromHour === seg.hour,
                  },
                ]"
                :title="seg.kind === 'blocked'
                  ? 'ปิดไม่ให้จอง'
                  : (seg.bookings[0]?.user_name || (seg.past ? 'ย้อนหลัง · ว่าง' : 'ว่าง'))"
                @click="onCellClick(seg)"
                @dragover="onDragOver(seg, $event)"
                @drop="onDrop(seg, $event)"
              >
                <template v-if="seg.kind === 'blocked'">
                  <div class="bar ooo">
                    <span class="guest">ปิด</span>
                  </div>
                </template>
                <template v-else-if="seg.kind === 'booking'">
                  <div
                    v-for="item in seg.bookings.slice(0, 3)"
                    :key="item.id"
                    class="bar stack"
                    :class="[kindOf(item.status), { past: seg.past && item.status === 'done' }]"
                    :draggable="canDragBooking(item)"
                    @dragstart="onDragStart(item, seg, $event)"
                    @dragend="endDrag"
                    @click="openBookingDetail(item, seg.day, $event)"
                  >
                    <span class="guest">
                      {{ timeLabel(item) }} {{ item.user_name || '-' }}
                      <template v-if="item.staff_name"> · {{ item.staff_name }}</template>
                    </span>
                  </div>
                  <div v-if="seg.bookings.length > 3" class="more">+{{ seg.bookings.length - 3 }}</div>
                </template>
                <i v-if="seg.day === today" class="today-line" style="left: 0"></i>
              </td>
            </template>
          </tr>
        </tbody>
      </table>
      <p v-else-if="!loading" class="cal-empty">ไม่มีช่วงเวลาในปฏิทิน</p>
      <p v-if="loading" class="cal-loading">กำลังโหลดปฏิทิน…</p>
    </div>

    <footer class="cal-legend">
      <span><i class="booked"></i>{{ BOOKING_STATUS.pending.label }}</span>
      <span><i class="unconfirmed"></i>{{ BOOKING_STATUS.awaiting_payment.label }}</span>
      <span><i class="done"></i>{{ BOOKING_STATUS.done.label }}</span>
      <span><i class="ooo"></i>ปิดไม่ให้จอง</span>
      <small>
        ซ้าย = เวลา · บน = วันที่ · กดแถบเพื่อแก้ไข · ลากย้ายคิวได้ (ยกเว้นทำเสร็จ) · กดช่องว่างเพื่อเพิ่มคิวหรือปิดเวลา · กดย้อนหลังเพื่อดูอดีต
      </small>
    </footer>

    <Transition name="drawer">
      <div v-if="detail || dayPanel" class="drawer-wrap" @click.self="closeDrawer">
        <aside class="drawer" role="dialog" aria-modal="true">
          <header class="drawer-head">
            <div>
              <span v-if="detail" class="chip" :class="detail.kind">{{ kindLabel[detail.kind] }}</span>
              <span v-else class="chip" :class="dayPanel.blocked || dayPanel.closedDay ? 'ooo' : 'new'">
                {{ dayPanel.blocked || dayPanel.closedDay ? 'ปิดไม่ให้จอง' : (dayPanel.past ? 'ย้อนหลัง' : 'ว่าง') }}
              </span>
              <h3>{{ detail ? (detail.user_name || 'คิว') : `${pad2(dayPanel.hour)}:00` }}</h3>
              <p v-if="detail">{{ timeLabel(detail) }} · {{ detail.day }}</p>
              <p v-else>{{ dayPanel.day }} · จัดการคิว / ปิดเวลา</p>
            </div>
            <button type="button" class="icon-btn" aria-label="ปิด" @click="closeDrawer">✕</button>
          </header>

          <div class="drawer-body">
            <template v-if="detail">
              <section class="card">
                <p class="guest-name">{{ detail.user_name || '-' }}</p>
                <dl>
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
                <p v-if="detail.status === 'done'" class="note">คิวทำเสร็จแล้ว — ลากย้ายไม่ได้</p>
                <p v-else-if="canDragBooking(detail)" class="note ok">ลากแถบในตารางเพื่อย้ายวัน/เวลาได้</p>
              </section>
            </template>

            <template v-else-if="dayPanel">
              <section class="card">
                <h4>{{ dayPanel.day }} · {{ pad2(dayPanel.hour) }}:00–{{ pad2(dayPanel.hour + 1) }}:00</h4>
                <p v-if="dayPanel.closedDay" class="note warn">วันนี้ปิดไม่รับคิวทั้งวัน</p>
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
                >{{ dayPanel.closedDay ? 'เปิดรับคิวทั้งวันอีกครั้ง' : 'ปิดไม่รับคิวทั้งวัน' }}</button>
              </section>

              <section v-if="dayPanel.bookings?.length" class="card">
                <h4>คิวช่วงนี้</h4>
                <ul class="lines">
                  <li v-for="item in dayPanel.bookings" :key="item.id">
                    <button type="button" class="link" @click="openBookingDetail(item, dayPanel.day)">
                      {{ timeLabel(item) }} · {{ item.user_name || '-' }}
                      <small>{{ bookingStatusLabel(item.status) }}</small>
                    </button>
                  </li>
                </ul>
              </section>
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
            <template v-else>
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
.pms-cal { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.cal-toolbar { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: end; }
.cal-toolbar h2 { margin: 0; font-size: 16px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.cal-toolbar h2 span, .cal-legend i { border-radius: 4px; }
.cal-toolbar h2 span { background: #e7eef8; color: #0a5a96; font-size: 11px; padding: 1px 7px; }
.cal-toolbar p, .cal-legend small { margin: 2px 0 0; color: #6d7f96; font-size: 12px; }
.cal-toolbar label { display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: #5c6f86; }
.cal-toolbar input, .cal-toolbar select, .cal-toolbar button {
  height: 36px; border: 1px solid #d4e0ee; border-radius: 7px; background: #fff; padding: 0 8px; font: inherit;
}
.days-field { display: flex; flex-direction: column; gap: 4px; }
.days-row { display: flex; gap: 4px; flex-wrap: wrap; }
.days-row input[type="number"] { width: 64px; text-align: center; font-weight: 600; }
.days-row button { min-width: 36px; padding: 0 6px; color: #5c6f86; cursor: pointer; }
.days-row button:disabled { cursor: default; opacity: .6; }
.cal-toolbar .grow { flex: 1; min-width: 140px; }
.cal-toolbar .grow input, .cal-toolbar .grow select { width: 100%; }
.cal-toolbar button.on { background: #001529; color: #fff; }
.cal-error { margin: 0; color: #9b2335; font-size: 13px; }
.cal-scroll {
  --room-w: 72px;
  overflow: auto;
  max-height: max(360px, calc(100vh - 210px));
  max-height: max(360px, calc(100dvh - 210px));
  border: 1px solid #e1e8f2;
  border-radius: 12px;
  background: #fff;
}
table { border-collapse: separate; border-spacing: 0; min-width: 100%; font-size: 12px; }
th, td {
  border-bottom: 1px solid #e6edf5;
  border-right: 1px solid #eef2f7;
  height: 40px;
  min-width: 120px;
  padding: 0;
  white-space: nowrap;
  position: relative;
  vertical-align: top;
}
thead { position: sticky; top: 0; z-index: 3; }
thead th { background: #f7fafc; text-align: center; }
.head-days th { height: 46px; }
.head-days th.past { background: #f3f1ea; }
.sticky-room {
  position: sticky; left: 0; z-index: 2;
  width: var(--room-w); min-width: var(--room-w); max-width: var(--room-w);
  box-sizing: border-box; padding: 4px 8px; background: #fff;
  border-right-color: #d4e0ee; text-align: left;
}
thead .sticky-room { background: #f7fafc; color: #5c6f86; font-size: 11px; font-weight: 600; }
tbody .sticky-room b { display: block; font-size: 13px; line-height: 1.15; font-variant-numeric: tabular-nums; }
tbody .sticky-room small { display: block; color: #6d7f96; font-size: 10px; font-weight: 500; }
tbody tr:hover .sticky-room { background: #eaf2fb; }
.head-days th b { display: block; font-size: 13px; line-height: 1.1; }
.head-days th small { display: block; color: #6d7f96; font-weight: 500; line-height: 1.1; }
.head-days th small.month { min-height: 12px; color: #0a5a96; font-weight: 700; }
.head-days th.weekend { background: #eef2f8; }
.head-days th.today { background: #0a5a96; color: #fff; }
.head-days th.today small { color: #dbeafb; }
td { cursor: pointer; }
td.empty.weekend { background: #f4f7fb; }
td.empty.past { background: #faf8f4; }
td.empty:hover { background: #e9f2fc; }
td.blocked { background: #fff1f0; }
td.stay { height: auto; min-height: 40px; padding-bottom: 2px; }
.bar {
  position: relative;
  margin: 3px 2px;
  min-height: 24px;
  display: flex;
  align-items: center;
  border: 1px solid transparent;
  border-radius: 6px;
}
.bar.stack { position: relative; inset: auto; }
.bar.booked { background: #f4f58a; border-color: #d6d74c; }
.bar.unconfirmed { background: #b9dcff; border-color: #86bdf0; }
.bar.done { background: #c8f0d8; border-color: #7dcea0; }
.bar.done.past, .bar.past { background: #ead48a; border-color: #cdb150; }
.bar.cancelled { background: #e8edf3; border-color: #c5ced8; }
.bar.ooo { background: #ffb3b8; border-color: #ec7f88; }
td.stay:hover .bar { box-shadow: 0 0 0 2px rgba(10, 90, 150, .28); }
.guest {
  min-width: 0; max-width: 100%; box-sizing: border-box;
  padding: 0 7px; overflow: hidden; text-overflow: ellipsis;
  font-size: 11px; font-weight: 700; color: #142033;
}
.more { padding: 0 8px 4px; font-size: 10px; font-weight: 700; color: #0a5a96; }
.bar[draggable="true"] { cursor: grab; }
.bar[draggable="true"]:active { cursor: grabbing; }
td.dragging .bar { opacity: .45; }
td.empty.drop-ok, td.stay.drop-ok {
  background: #d8f3e2;
  box-shadow: inset 0 2px 0 #1f9d55, inset 0 -2px 0 #1f9d55;
}
td.empty.drop-bad, td.stay.drop-bad, td.blocked.drop-bad {
  background: #fde3e3;
  box-shadow: inset 0 2px 0 #c62828, inset 0 -2px 0 #c62828;
}
.today-line {
  position: absolute; top: 0; bottom: -1px; width: 2px;
  background: #0a5a96; pointer-events: none; z-index: 1;
}
.cal-empty, .cal-loading { padding: 28px; text-align: center; color: #6d7f96; }
.cal-legend { display: flex; flex-wrap: wrap; gap: 10px 14px; align-items: center; font-size: 12px; }
.cal-legend i { width: 14px; height: 14px; display: inline-block; margin-right: 4px; vertical-align: -2px; }
.cal-legend .booked { background: #f4f58a; }
.cal-legend .unconfirmed { background: #b9dcff; }
.cal-legend .done { background: #c8f0d8; }
.cal-legend .ooo { background: #ffb3b8; }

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
.chip.booked { background: #f4f58a; }
.chip.unconfirmed { background: #b9dcff; }
.chip.done { background: #c8f0d8; }
.chip.cancelled { background: #e8edf3; }
.chip.ooo { background: #ffb3b8; }
.chip.new { background: #d9f2e5; }
.chip.history { background: #ead48a; }
.drawer-body {
  flex: 1; min-height: 0; overflow-y: auto;
  padding: 16px 20px; display: flex; flex-direction: column; gap: 12px;
}
.card {
  background: #fff; border: 1px solid #e1e8f2; border-radius: 14px;
  padding: 14px 16px; display: grid; gap: 10px;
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
  height: 44px; padding: 0 18px; border: 1px solid #001529; border-radius: 11px;
  background: #001529; color: #fff; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer;
}
.btn.ghost { background: #fff; color: #142033; border-color: #cfdbe9; }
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
</style>
