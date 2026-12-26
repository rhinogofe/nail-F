<script setup>
import { computed, nextTick, onActivated, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Swal from 'sweetalert2'
import { dismissBlockingOverlays, scheduleOverlayCleanup } from '../utils/dismissBlockingOverlays'
import { resetPageScroll, getPageScrollTop } from '../utils/pageScroll'
import { lockBodyScroll, releaseAllBodyScrollLocks, unlockBodyScroll } from '../utils/bodyScrollLock'
import { useAuthStore } from '../stores/auth'
import { useBookingStore } from '../stores/booking'
import { useCoupons } from '../composables/useCoupons'
import BottomNav from '../components/BottomNav.vue'
import AccountMenuDrawer from '../components/AccountMenuDrawer.vue'
import api from '../api/axios'
import { colorForDate, dayTintStyle } from '../utils/nailOptionHelpers'
import {
  buildVisibleBookingSlots,
  canBookVisibleSlot,
  shouldUseDynamicCustomDaySlots,
  buildDynamicTimelineSlots,
  isDynamicSlotAvailable,
  getExtendedSlotBlockReason,
  computeEffectiveBookingSlot,
  slotTimeLabel as formatSlotTimeLabel,
  slotLabel,
  hourToSlot,
  slotKey,
  findBookingForSlot,
  bookingRowToSlot,
  formatSlotDuration,
  sumOptionDurationMinutes,
  formatDurationMinutes,
} from '../utils/bookingSlots'
import { useUnpaidCountdown } from '../composables/useUnpaidCountdown'
import { useShopRoute } from '../composables/useShopRoute'
import { useShopRealtime } from '../composables/useShopRealtime'
import { useUiSettingsStore } from '../stores/uiSettings'
import { useShopFeaturesStore } from '../stores/shopFeatures'
import { formatUiText } from '../utils/formatUiText'
import { bookingStatusLabel } from '../constants/bookingStatus'
import BrandMark from '../components/BrandMark.vue'
import {
  buildBookableCategories,
  optionsForCategory,
  resolveLocationMapUrl,
  UNCategorized_CATEGORY_ID,
} from '../utils/bookingOptionsResponse'

const router = useRouter()
const route = useRoute()
const { shopPath, shopSlug } = useShopRoute()
const ui = useUiSettingsStore()
const shopFeatures = useShopFeaturesStore()
const auth = useAuthStore()
const bookingStore = useBookingStore()
const unpaidCountdown = useUnpaidCountdown(() => ({
  enabled: bookingStore.unpaidAutoCancelEnabled,
  expireHours: bookingStore.unpaidExpireHours,
}))
let expiryRefreshPending = false
const { loadMyCoupons, redeemCoupon, showMyCoupons, couponSettings, canRedeem, loadCouponSettings } = useCoupons()

const selectedDate = ref(toLocalYmd(new Date()))
const busy = ref(false)
const cancelInFlight = ref(null)
const errorMessage = ref('')
const successMessage = ref('')
const showModal = ref(false)
const pendingCancelId = ref(null)
const sheetStep = ref('confirm')
const pendingSlot = ref(null)
const selectedOptionIds = ref([])
const selectedCategoryId = ref('')

// ─── Staff ───────────────────────────────────────────────────────────────────
const selectedStaffId = ref(null)
const staffList = computed(() => bookingStore.staff || [])
const hasStaff = computed(() => shopFeatures.staffEnabled && staffList.value.length > 0)
/** ร้านมีช่าง → แสดงแถบวันหลังเลือกช่างเท่านั้น */
const showBookingDateStrip = computed(() => !hasStaff.value || !!selectedStaffId.value)

/** แอดมินหลักเปิดฟังก์ชันให้สาขา → ใช้ทันที */
const bookingDayStripStatusActive = computed(() => shopFeatures.bookingDayStripStatusEnabled)

const dateNavHintText = computed(() => {
  const short = ui.get('ui_date_nav_hint', 'เลื่อนแถบวันที่หรือกดลูกศรเพื่อดูวันถัดไป')
  if (!bookingDayStripStatusActive.value) return short
  return `${short} · วันที่สีแดงคิวเต็ม สีเขียวยังมีช่วงที่จองได้`
})

// bookings ที่กรองตามช่าง → ใช้คำนวณ slot availability
const bookingsForSlot = computed(() => {
  const all = bookings.value
  if (!hasStaff.value || !selectedStaffId.value) return all
  return all.filter((b) => b.staff_id === selectedStaffId.value)
})

// ตัวกรองบริการตามช่าง (ถ้าร้านมีช่าง และเลือกช่างแล้ว)
const staffFilteredOptionIds = computed(() => {
  if (!hasStaff.value || !selectedStaffId.value) return null
  const s = staffList.value.find((s) => s.id === selectedStaffId.value)
  return s ? new Set(s.nailoption_ids) : null
})

function refreshDayHours() {
  const staffId = hasStaff.value ? selectedStaffId.value || undefined : undefined
  return bookingStore.fetchDayHoursForDate(selectedDate.value, staffId)
}

async function selectStaff(staffId) {
  if (selectedStaffId.value === staffId) return
  const isFirstStaffSelection = hasStaff.value && selectedStaffId.value == null
  selectedStaffId.value = staffId
  selectedOptionIds.value = []
  selectedCategoryId.value = ''
  errorMessage.value = ''
  bookingStore.$patch({ dayClosedByDate: {}, dayHoursByDate: {}, stripAvailabilityByDate: {} })
  try {
    await refreshDayHours()
    if (isFirstStaffSelection && !isDateBookable(selectedDate.value)) {
      const nextOpen = findFirstOpenDate(todayDate)
      if (nextOpen) selectedDate.value = nextOpen
    }
    await loadDate()
    void prefetchStripAvailability()
    await nextTick()
    scrollActiveDayIntoView('auto')
  } catch {
    /* รอบถัดไปโพลล์ใหม่ */
  }
}
// ─────────────────────────────────────────────────────────────────────────────
const serviceError = ref('')
const selectedServicesExpanded = ref(false)
/** กัน ghost click บนมือถือหลังเปลี่ยนหมวด (นิ้วปล่อยทับรายการแรกของหมวดใหม่) */
const categorySwitchGuardUntil = ref(0)

const isSlots2hMode = computed(() => bookingStore.bookingDisplayMode === 'slots_2h')

const bookings = computed(() => bookingStore.bookingsByDate[selectedDate.value] || [])
const blockedSlots = computed(() => bookingStore.blocksByDate[selectedDate.value] || [])
const extraHoursForDate = computed(() => bookingStore.extraHoursByDate[selectedDate.value] || [])
const dayHoursForDate = computed(() => bookingStore.dayHoursByDate[selectedDate.value] || [])
const usesCustomDayHours = computed(() => dayHoursForDate.value.length > 0)
// ถ้าร้านมีช่างและเลือกช่างแล้ว → กรองเฉพาะบริการที่ช่างนั้นทำได้
const nailOptions = computed(() => {
  const all = bookingStore.nailOptions || []
  if (!staffFilteredOptionIds.value) return all
  return all.filter((opt) => opt.is_required || staffFilteredOptionIds.value.has(opt.id))
})
const serviceCategories = computed(() => bookingStore.serviceCategories || [])
const bookableCategories = computed(() =>
  buildBookableCategories(serviceCategories.value, nailOptions.value)
)
const hasCategoryStep = computed(() => bookableCategories.value.length > 1)
const requiredOptions = computed(() => nailOptions.value.filter((opt) => opt.is_required))
const categoryOptions = computed(() => {
  if (!hasCategoryStep.value && !selectedCategoryId.value) {
    return nailOptions.value.filter((opt) => !opt.is_required)
  }
  if (!selectedCategoryId.value) return []
  return optionsForCategory(nailOptions.value, selectedCategoryId.value)
})
const selectedOptionalServices = computed(() => {
  const requiredIds = new Set(requiredOptions.value.map((opt) => opt.id))
  return nailOptions.value.filter(
    (opt) => selectedOptionIds.value.includes(opt.id) && !requiredIds.has(opt.id)
  )
})
const selectedServicesTotalPrice = computed(() => {
  const sum = selectedOptionalServices.value.reduce((acc, opt) => acc + (Number(opt.price) || 0), 0)
  return sum > 0 ? sum : null
})
const selectedServicesForDisplay = computed(() => {
  const ids = new Set(selectedOptionIds.value.map(String))
  return nailOptions.value.filter((opt) => ids.has(String(opt.id)))
})
const selectedServicesTotalMinutes = computed(() =>
  sumOptionDurationMinutes(nailOptions.value, selectedOptionIds.value)
)
const selectedServicesTotalDurationLabel = computed(() =>
  formatDurationMinutes(selectedServicesTotalMinutes.value)
)
const selectedServicesSummaryLine = computed(() => {
  const count = selectedServicesForDisplay.value.length
  const parts = [`${count} บริการ`, selectedServicesTotalDurationLabel.value]
  if (selectedServicesTotalPrice.value != null) {
    parts.push(`${selectedServicesTotalPrice.value.toLocaleString('th-TH')} บาท`)
  }
  return parts.join(' · ')
})
function categorySelectionCount(categoryId) {
  return selectedOptionalServices.value.filter((opt) => {
    const catId = opt.category_id || UNCategorized_CATEGORY_ID
    return catId === categoryId
  }).length
}
const todayDate = startOfDay(new Date())
// bookUntilDate = วันสิ้นสุดจาก API (ขยายตามวันนี้ หรือล็อกตามที่แอดมินตั้ง)
const maxBookDate = computed(() => {
  if (bookingStore.bookUntilDate && /^\d{4}-\d{2}-\d{2}$/.test(bookingStore.bookUntilDate)) {
    return parseYmdLocal(bookingStore.bookUntilDate)
  }
  return addDays(todayDate, Math.max(0, bookingStore.advanceDays - 1))
})
const dayStripRef = ref(null)
const categoryStripRef = ref(null)
const stripScroll = ref({ left: 0, width: 0, scrollWidth: 0 })
const stripDragState = ref({
  active: false,
  moved: false,
  startX: 0,
  startScrollLeft: 0,
  pointerId: null,
})
const categoryStripDragState = ref({
  active: false,
  moved: false,
  startX: 0,
  startScrollLeft: 0,
  targetCategoryId: null,
  pointerId: null,
})
/** Fallback only — live updates come from SSE; keep this light and infrequent. */
const POLL_INTERVAL_MS = 120_000
const SETTINGS_REALTIME_TYPES = new Set(['settings', 'options', 'schedule'])
let pollTimer = null
let stripResizeTimer = null
let submitInFlight = false
let realtimeRefreshInFlight = false

const weekdayNames = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']
const thMonths = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม']

function updateStripScroll() {
  const el = dayStripRef.value
  if (!el) return
  stripScroll.value = {
    left: el.scrollLeft,
    width: el.clientWidth,
    scrollWidth: el.scrollWidth,
  }
}

function scheduleStripMeasure() {
  clearTimeout(stripResizeTimer)
  stripResizeTimer = setTimeout(() => {
    updateStripScroll()
  }, 150)
}

function scrollActiveDayIntoView(behavior = 'smooth') {
  nextTick(() => {
    const strip = dayStripRef.value
    if (!strip) return
    const active = strip.querySelector('.day-pill.active') || strip.querySelector('.day-pill.today')
    active?.scrollIntoView({ inline: 'center', block: 'nearest', behavior })
    updateStripScroll()
  })
}

function scrollDayStrip(direction) {
  const el = dayStripRef.value
  if (!el) return
  const step = Math.max(180, el.clientWidth * 0.85)
  el.scrollBy({ left: direction * step, behavior: 'smooth' })
}

function onStripPointerDown(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return
  const el = dayStripRef.value
  if (!el) return
  stripDragState.value = {
    active: true,
    moved: false,
    startX: e.clientX,
    startScrollLeft: el.scrollLeft,
    pointerId: e.pointerId,
  }
}

function onStripPointerMove(e) {
  if (!stripDragState.value.active || e.pointerId !== stripDragState.value.pointerId) return
  const el = dayStripRef.value
  if (!el) return
  const dx = e.clientX - stripDragState.value.startX
  if (!stripDragState.value.moved && Math.abs(dx) > 10) {
    stripDragState.value.moved = true
    el.setPointerCapture(e.pointerId)
  }
  if (!stripDragState.value.moved) return
  e.preventDefault()
  el.scrollLeft = stripDragState.value.startScrollLeft - dx
}

let suppressDayPillClick = false

function onStripPointerUp(e) {
  if (!stripDragState.value.active || e.pointerId !== stripDragState.value.pointerId) return
  const el = dayStripRef.value
  const { moved } = stripDragState.value
  resetStripDragState()
  try {
    if (el?.hasPointerCapture?.(e.pointerId)) {
      el.releasePointerCapture(e.pointerId)
    }
  } catch {
    /* ignore */
  }
  updateStripScroll()
  if (moved) {
    // A drag can still end with a click on the pill under the pointer; ignore that one.
    suppressDayPillClick = true
    setTimeout(() => { suppressDayPillClick = false }, 0)
  }
}

function onDayPillClick(iso) {
  if (suppressDayPillClick) return
  selectDate(iso)
}

const weekdayFullNames = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์']

function dayPillAriaLabel(day) {
  const d = parseYmdLocal(day.iso)
  const parts = [`วัน${weekdayFullNames[d.getDay()]}ที่ ${d.getDate()} ${thMonths[d.getMonth()]} ${d.getFullYear() + 543}`]
  if (day.isToday) parts.push('วันนี้')
  if (hasBookingOnDay(day.iso)) parts.push('มีคิวของคุณ')
  return parts.join(' · ')
}

function resetCategoryStripDragState() {
  const el = categoryStripRef.value
  const pointerId = categoryStripDragState.value.pointerId
  categoryStripDragState.value = {
    active: false,
    moved: false,
    startX: 0,
    startScrollLeft: 0,
    targetCategoryId: null,
    pointerId: null,
  }
  if (el && pointerId != null) {
    try {
      if (el.hasPointerCapture?.(pointerId)) {
        el.releasePointerCapture(pointerId)
      }
    } catch {
      /* ignore */
    }
  }
}

function onCategoryStripPointerDown(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return
  const el = categoryStripRef.value
  if (!el) return
  const pill = e.target.closest?.('.category-pill')
  categoryStripDragState.value = {
    active: true,
    moved: false,
    startX: e.clientX,
    startScrollLeft: el.scrollLeft,
    targetCategoryId: pill?.dataset?.categoryId ?? null,
    pointerId: e.pointerId,
  }
}

function onCategoryStripPointerMove(e) {
  if (!categoryStripDragState.value.active || e.pointerId !== categoryStripDragState.value.pointerId) return
  const el = categoryStripRef.value
  if (!el) return
  const dx = e.clientX - categoryStripDragState.value.startX
  if (!categoryStripDragState.value.moved && Math.abs(dx) > 10) {
    categoryStripDragState.value.moved = true
    categoryStripDragState.value.targetCategoryId = null
    el.setPointerCapture(e.pointerId)
  }
  if (!categoryStripDragState.value.moved) return
  e.preventDefault()
  el.scrollLeft = categoryStripDragState.value.startScrollLeft - dx
}

function onCategoryStripPointerUp(e) {
  if (!categoryStripDragState.value.active || e.pointerId !== categoryStripDragState.value.pointerId) return
  const { moved, targetCategoryId } = categoryStripDragState.value
  resetCategoryStripDragState()
  if (!moved && targetCategoryId != null) {
    e.preventDefault()
    e.stopPropagation()
    selectBookingCategory(targetCategoryId)
  }
}

function blockGhostClickAfterCategorySwitch(e) {
  if (Date.now() < categorySwitchGuardUntil.value) {
    e.preventDefault()
    e.stopPropagation()
  }
}

function onCategoryStripWheel(e) {
  const el = categoryStripRef.value
  if (!el || el.scrollWidth <= el.clientWidth + 1) return
  if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
  e.preventDefault()
  el.scrollLeft += e.deltaY
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}
function addDays(date, days) {
  const d = new Date(date); d.setDate(d.getDate() + days); return d
}
function toLocalYmd(date) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`
}
function parseYmdLocal(ymd) {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function todayYmd() {
  return toLocalYmd(todayDate)
}

function maxBookYmd() {
  return toLocalYmd(maxBookDate.value)
}

/** วันนี้อยู่ในช่วงจองล่วงหน้าและไม่ถูกปิดทั้งวัน */
function isDateBookable(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false
  const today = todayYmd()
  const max = maxBookYmd()
  if (iso < today || iso > max) return false
  if (isClosedDay(iso)) return false
  return true
}

const canShowBookingSlots = computed(() => isDateBookable(selectedDate.value))

function stripDaySlotFill(iso) {
  if (!showBookingDateStrip.value || !bookingDayStripStatusActive.value) return null
  const status = bookingStore.stripAvailabilityByDate[iso]
  return status === 'open' || status === 'full' ? status : null
}

const stripDays = computed(() => {
  // ผูกกับ API สรุปสถานะวัน (สีเขียว/แดง)
  const _stripAvailability = bookingStore.stripAvailabilityByDate
  void _stripAvailability
  const items = []
  let cursor = new Date(todayDate)
  while (cursor <= maxBookDate.value) {
    const iso = toLocalYmd(cursor)
    if (!isClosedDay(iso)) {
      const tintColor = colorForDate(bookingStore.allNailOptions, iso)
      items.push({
        iso,
        day: cursor.getDate(),
        label: weekdayNames[cursor.getDay()],
        isToday: iso === toLocalYmd(todayDate),
        tintColor,
        slotFill: stripDaySlotFill(iso),
      })
    }
    cursor = addDays(cursor, 1)
  }
  return items
})

let stripPrefetchToken = 0
async function prefetchStripAvailability() {
  if (!showBookingDateStrip.value || !bookingDayStripStatusActive.value) return
  const token = ++stripPrefetchToken
  const from = todayYmd()
  const to = maxBookYmd()
  const staffId = hasStaff.value ? selectedStaffId.value || undefined : undefined
  try {
    await bookingStore.fetchStripAvailability(from, to, staffId)
    if (token !== stripPrefetchToken) return
  } catch {
    /* ปิดฟังก์ชันหรือเน็ต error — แถบวันยังใช้ได้โดยไม่มีสี */
    if (token === stripPrefetchToken) {
      bookingStore.stripAvailabilityByDate = {}
    }
  }
}

const slotBuildParams = computed(() => ({
  openHour: bookingStore.shopOpenHour,
  lastBookingHour: bookingStore.shopLastBookingHour,
  extras: extraHoursForDate.value,
  dayWindows: dayHoursForDate.value,
  blocks: blockedSlots.value,
  bookings: bookingsForSlot.value,
  displayMode: bookingStore.bookingDisplayMode,
  slotHours: bookingStore.bookingSlotHours,
  extendByServices: bookingStore.extendBookingByServices,
  minGapMinutes: bookingStore.effectiveMinGapMinutes,
}))

function dynamicSlotParams() {
  return {
    ...slotBuildParams.value,
    dayWindows: dayHoursForDate.value,
    allowPastClose: bookingStore.extendBookingPastClose,
  }
}

const selectedDateLabel = computed(() => {
  const d = parseYmdLocal(selectedDate.value)
  return `${d.getDate()} ${thMonths[d.getMonth()]} ${d.getFullYear() + 543}`
})
const monthLabel = computed(() => {
  const d = parseYmdLocal(selectedDate.value)
  return `${thMonths[d.getMonth()]} ${d.getFullYear() + 543}`
})
const pendingTimeLabel = computed(() => {
  const slot = effectiveBookingSlot.value || pendingSlot.value
  if (!slot) return ''
  return `${slotLabel(slot)} น.`
})
const effectiveBookingSlot = computed(() => {
  const base = pendingSlot.value
  if (!base) return null
  return computeEffectiveBookingSlot(
    base,
    nailOptions.value,
    selectedOptionIds.value,
    bookingStore.bookingSlotHours,
    bookingStore.extendBookingByServices,
  )
})
const slotDurationLabel = computed(() => {
  const slot = effectiveBookingSlot.value || pendingSlot.value
  if (slot) {
    return formatSlotDuration(slot, bookingStore.bookingSlotHours)
  }
  return `${bookingStore.bookingSlotHours} ชั่วโมง`
})
const serviceDurationExtendHint = computed(() => {
  if (!bookingStore.extendBookingByServices || !pendingSlot.value) return ''
  const base = pendingSlot.value
  const effective = effectiveBookingSlot.value
  if (!effective || slotKey(base) === slotKey(effective)) return ''
  if (serviceExtendBlockReason.value) return ''
  const mins = sumOptionDurationMinutes(nailOptions.value, selectedOptionIds.value)
  const baseMins = bookingStore.bookingSlotHours * 60
  if (mins <= baseMins) return ''
  return `บริการรวม ${formatSlotDuration(effective, bookingStore.bookingSlotHours)} — ปรับเวลาจองเป็น ${slotLabel(effective)} น.`
})

function resolveExtendBlockMessage(reason) {
  if (reason === 'next_booking') {
    return 'เวลารวมบริการของท่านยาวกว่าเวลาคิวเนื่องจากมีคิวต่อถัดไปไม่สามารถขยายเวลาได้'
  }
  if (reason === 'closing_time') {
    return 'เวลารวมบริการของท่านยาวกว่าเวลาคิวเนื่องจากชนเวลาปิดร้านไม่สามารถขยายเวลาได้'
  }
  return ''
}

const serviceExtendBlockReason = computed(() => {
  if (!bookingStore.extendBookingByServices || !pendingSlot.value) return null
  if (!selectedOptionIds.value.length) return null
  const base = pendingSlot.value
  const extended = effectiveBookingSlot.value
  if (!extended) return null
  return getExtendedSlotBlockReason(base, extended, dynamicSlotParams())
})

const serviceExtendBlockMessage = computed(() =>
  resolveExtendBlockMessage(serviceExtendBlockReason.value)
)
const requiredLocationLabel = computed(() =>
  nailOptions.value
    .filter(opt => opt.is_required)
    .map(opt => opt.option_name)
    .join(', ')
)
const requiredLocationMapUrl = computed(() =>
  resolveLocationMapUrl(
    nailOptions.value.filter((opt) => opt.is_required).map((opt) => opt.option_name),
    bookingStore.serviceLocations
  )
)
const hasSelectedServices = computed(() => selectedOptionIds.value.length > 0)
const canSubmitBooking = computed(() => {
  const required = requiredOptions.value
  const requiredOk = !required.length || required.every((opt) => selectedOptionIds.value.includes(opt.id))
  if (!requiredOk) return false

  if (serviceExtendBlockReason.value) return false

  if (hasCategoryStep.value) {
    return selectedOptionalServices.value.length > 0
  }

  return hasSelectedServices.value
})

function applyRequiredOptionDefaults() {
  const requiredIds = nailOptions.value.filter(opt => opt.is_required).map(opt => opt.id)
  selectedOptionIds.value = [...new Set([...selectedOptionIds.value, ...requiredIds])]
}

function missingRequiredOptionNames() {
  return nailOptions.value
    .filter(opt => opt.is_required && !selectedOptionIds.value.includes(opt.id))
    .map(opt => opt.option_name)
}

function formatOptionDuration(opt) {
  return formatDurationMinutes(opt?.duration_min)
}

function occupiedSlotLabel(status) {
  return bookingStatusLabel(status, { audience: 'customer' }) || 'ไม่ว่าง'
}

function occupiedSlotStatusClass(status) {
  if (status === 'awaiting_payment') return 'status-awaiting'
  if (status === 'pending' || status === 'done') return 'status-paid'
  return ''
}

const canGoPrev = computed(() => stripScroll.value.left > 4)
const canGoNext = computed(() => (
  stripScroll.value.left + stripScroll.value.width < stripScroll.value.scrollWidth - 4
))

function isClosedDay(date) {
  // 1) บล็อกทั้งวัน (แท็บเวลา → ปิดทีละวัน)
  if ((bookingStore.blocksByDate[date] || []).some((b) => b.is_full_day)) return true
  const closure = bookingStore.dayClosuresByDate[date]
  // 2) ปิดไม่รับคิวทั้งร้าน (ปฏิทินจอง / เวลาเปิด-ปิดเฉพาะวัน)
  if (closure?.shop) return true
  // 3) เลือกช่างแล้ว — ซ่อนวันที่ช่างนั้นปิดรับคิว
  if (hasStaff.value && selectedStaffId.value) {
    if (closure?.staffIds?.includes(String(selectedStaffId.value))) return true
    if (bookingStore.dayClosedByDate[date]) return true
  }
  // 4) ไม่มีระบบช่าง — ใช้ธงปิดรายวันที่โหลดมา
  if (!hasStaff.value && bookingStore.dayClosedByDate[date]) return true
  return false
}
function findFirstOpenDate(fromDate) {
  let cursor = startOfDay(fromDate)
  while (cursor <= maxBookDate.value) {
    const iso = toLocalYmd(cursor)
    if (!isClosedDay(iso)) return iso
    cursor = addDays(cursor, 1)
  }
  return null
}
function alignWindowToDate(iso) {
  scrollActiveDayIntoView()
}
function activeBookings() {
  return bookingsForSlot.value.filter(b => b.status !== 'cancelled')
}
function bookingForSlot(slot) {
  const key = slotKey(slot)
  const exact = activeBookings().find(
    (b) => slotKey(bookingRowToSlot(b, bookingStore.bookingSlotHours)) === key
  )
  if (exact) return exact
  return findBookingForSlot(slot, activeBookings(), bookingStore.bookingSlotHours)
}

function canBook(slot) {
  return canBookVisibleSlot(slot, {
    ...slotBuildParams.value,
    dayWindows: dayHoursForDate.value,
    blocks: blockedSlots.value,
    bookings: bookingsForSlot.value,
    extendByServices: bookingStore.extendBookingByServices,
  })
}

const selectedStaffDayClosed = computed(() => {
  if (hasStaff.value && selectedStaffId.value) return isClosedDay(selectedDate.value)
  return Boolean(bookingStore.dayClosedByDate[selectedDate.value])
})

const closedDayMessage = computed(() => {
  if (hasStaff.value && selectedStaffId.value) return 'ช่างคนนี้ไม่รับคิววันนี้'
  return 'วันนี้ร้านไม่รับคิว'
})

const visibleSlots = computed(() => {
  if (!canShowBookingSlots.value) return []
  // ถ้าร้านมีช่างแต่ยังไม่เลือก → ไม่แสดง slot
  if (hasStaff.value && !selectedStaffId.value) return []
  if (selectedStaffDayClosed.value) return []
  return buildVisibleBookingSlots({
    ...slotBuildParams.value,
    dayWindows: dayHoursForDate.value,
    blocks: blockedSlots.value,
    bookings: bookingsForSlot.value,
    extendByServices: bookingStore.extendBookingByServices,
  })
})
function hasBookingOnDay(iso) {
  return (bookingStore.bookingsByDate[iso] || []).length > 0
}

async function loadDate() {
  errorMessage.value = ''
  successMessage.value = ''
  try {
    const beforeDate = selectedDate.value
    await Promise.all([
      bookingStore.fetchByDate(selectedDate.value),
      bookingStore.fetchNailOptions(selectedDate.value).catch(() => []),
      refreshDayHours(),
    ])
    if (isClosedDay(beforeDate)) {
      await refreshBlocksAndEnsureSelection(true)
      if (!isClosedDay(selectedDate.value)) { await loadDate(); return }
      bookingStore.bookingsByDate[selectedDate.value] = []
      errorMessage.value = ui.get('ui_closed_day_error', 'ช่วงนี้ร้านปิดรับคิวทั้งวัน กรุณาเลือกวันอื่น')
    }
    if (bookingDayStripStatusActive.value) {
      void refreshStripAvailabilitySilent()
    }
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'โหลดข้อมูลไม่สำเร็จ'
  }
}

function bookingSettingsSnapshot() {
  return {
    shopOpenHour: bookingStore.shopOpenHour,
    shopLastBookingHour: bookingStore.shopLastBookingHour,
    bookingSlotHours: bookingStore.bookingSlotHours,
    extendBookingByServices: bookingStore.extendBookingByServices,
    extendBookingPastClose: bookingStore.extendBookingPastClose,
    bookingMinGapEnabled: bookingStore.bookingMinGapEnabled,
    bookingMinGapMinutes: bookingStore.bookingMinGapMinutes,
    effectiveMinGapMinutes: bookingStore.effectiveMinGapMinutes,
    advanceDays: bookingStore.advanceDays,
    bookUntilDate: bookingStore.bookUntilDate,
    bookingDisplayMode: bookingStore.bookingDisplayMode,
    unpaidAutoCancelEnabled: bookingStore.unpaidAutoCancelEnabled,
    unpaidExpireHours: bookingStore.unpaidExpireHours,
  }
}

function hasBookingSettingsChanged(before, after) {
  return (
    before.shopOpenHour !== after.shopOpenHour ||
    before.shopLastBookingHour !== after.shopLastBookingHour ||
    before.bookingSlotHours !== after.bookingSlotHours ||
    before.extendBookingByServices !== after.extendBookingByServices ||
    before.extendBookingPastClose !== after.extendBookingPastClose ||
    before.bookingMinGapEnabled !== after.bookingMinGapEnabled ||
    before.bookingMinGapMinutes !== after.bookingMinGapMinutes ||
    before.effectiveMinGapMinutes !== after.effectiveMinGapMinutes ||
    before.advanceDays !== after.advanceDays ||
    before.bookUntilDate !== after.bookUntilDate ||
    before.bookingDisplayMode !== after.bookingDisplayMode ||
    before.unpaidAutoCancelEnabled !== after.unpaidAutoCancelEnabled ||
    before.unpaidExpireHours !== after.unpaidExpireHours
  )
}

async function syncBookingSettings({ refreshLayout = true } = {}) {
  const before = bookingSettingsSnapshot()
  await Promise.all([
    bookingStore.fetchBookingSettings(),
    bookingStore.fetchAllNailOptions(),
    bookingStore.fetchNailOptions(selectedDate.value).catch(() => []),
    ui.fetch().catch(() => null),
  ])
  const after = bookingSettingsSnapshot()
  if (!refreshLayout || !hasBookingSettingsChanged(before, after)) return false

  await refreshBlocksAndEnsureSelection(true)
  await loadDate()
  return true
}

async function refreshSlotData() {
  try {
    await bookingStore.fetchByDate(selectedDate.value)
  } catch {
    // polling / pre-book refresh — เงียบไว้ รอบถัดไปลองใหม่
  }
}

async function refreshStripAvailabilitySilent() {
  if (!showBookingDateStrip.value || !bookingDayStripStatusActive.value) return
  const from = todayYmd()
  const to = maxBookYmd()
  const staffId = hasStaff.value ? selectedStaffId.value || undefined : undefined
  try {
    await bookingStore.fetchStripAvailability(from, to, staffId)
  } catch {
    /* เงียบ — รอบถัดไปลองใหม่ */
  }
}

async function pollCurrentDateLight() {
  if (document.hidden || busy.value) return
  await Promise.all([
    refreshSlotData(),
    refreshDayHours(),
    refreshStripAvailabilitySilent(),
  ])
}

async function handleBookingRealtime(event) {
  if (document.hidden || busy.value || realtimeRefreshInFlight) return
  realtimeRefreshInFlight = true
  try {
    const type = event?.type || 'updated'
    if (SETTINGS_REALTIME_TYPES.has(type)) {
      await syncBookingSettings({ refreshLayout: true })
      return
    }
    await Promise.all([
      refreshSlotData(),
      refreshDayHours(),
      refreshStripAvailabilitySilent(),
    ])
  } finally {
    realtimeRefreshInFlight = false
  }
}

useShopRealtime({
  enabled: true,
  shopSlug,
  onChange: (event) => {
    void handleBookingRealtime(event)
  },
})

async function ensureSlotStillAvailable(slot, optionIds = []) {
  await Promise.all([
    refreshSlotData(),
    refreshDayHours(),
  ])

  if (selectedStaffDayClosed.value) {
    serviceError.value = closedDayMessage.value
    return false
  }

  if (shouldUseDynamicCustomDaySlots({
    dayWindows: dayHoursForDate.value,
    extendByServices: bookingStore.extendBookingByServices,
    bookings: bookingsForSlot.value,
  })) {
    const params = dynamicSlotParams()
    if (!isDynamicSlotAvailable(slot, params)) {
      serviceError.value = ui.get('ui_slot_taken_error', 'เวลานี้เพิ่งถูกจองแล้ว กรุณาเลือกช่วงเวลาอื่น')
      return false
    }
    if (optionIds.length) {
      const extended = computeEffectiveBookingSlot(
        slot,
        nailOptions.value,
        optionIds,
        bookingStore.bookingSlotHours,
        true,
      )
      const params = dynamicSlotParams()
      const reason = extended && getExtendedSlotBlockReason(slot, extended, params)
      if (reason) {
        serviceError.value = resolveExtendBlockMessage(reason)
        return false
      }
    }
    return true
  }

  const key = slotKey(slot)
  const stillListed = visibleSlots.value.some((s) => slotKey(s) === key)
  const stillFree = canBook(slot) && !bookingForSlot(slot)
  if (!stillListed || !stillFree) {
    serviceError.value = ui.get('ui_slot_taken_error', 'เวลานี้เพิ่งถูกจองแล้ว กรุณาเลือกช่วงเวลาอื่น')
    return false
  }

  if (bookingStore.extendBookingByServices && optionIds.length) {
    const extended = computeEffectiveBookingSlot(
      slot,
      nailOptions.value,
      optionIds,
      bookingStore.bookingSlotHours,
      true,
    )
    const reason = extended && getExtendedSlotBlockReason(slot, extended, dynamicSlotParams())
    if (reason) {
      serviceError.value = resolveExtendBlockMessage(reason)
      return false
    }
  }

  return true
}

async function onVisibilityChange() {
  if (document.hidden) return
  resetInteractionBlockers()
  if (busy.value) return
  window.setTimeout(() => {
    if (document.hidden || busy.value) return
    refreshSlotData().catch(() => null)
    void syncBookingSettings({ refreshLayout: false })
  }, 300)
}

function openBookSheet(slot) {
  if (!canBook(slot) || bookingForSlot(slot) || showModal.value) return
  pendingSlot.value = slot
  sheetStep.value = 'confirm'
  selectedOptionIds.value = []
  selectedCategoryId.value = ''
  serviceError.value = ''
  afterScrollSettled(() => {
    if (!pendingSlot.value) return
    showModal.value = true
  })
}

function closeBookSheet() {
  showModal.value = false
  sheetStep.value = 'confirm'
  selectedOptionIds.value = []
  selectedCategoryId.value = ''
  serviceError.value = ''
  selectedServicesExpanded.value = false
  pendingSlot.value = null
}

function resetStripDragState() {
  const el = dayStripRef.value
  const pointerId = stripDragState.value.pointerId
  stripDragState.value = {
    active: false,
    moved: false,
    startX: 0,
    startScrollLeft: 0,
    pointerId: null,
  }
  if (el && pointerId != null) {
    try {
      if (el.hasPointerCapture?.(pointerId)) {
        el.releasePointerCapture(pointerId)
      }
    } catch {
      /* ignore */
    }
  }
}

function resetInteractionBlockers() {
  closeBookSheet()
  pendingCancelId.value = null
  releaseAllBodyScrollLocks()
  busy.value = false
  cancelInFlight.value = null
  submitInFlight = false
  resetStripDragState()
  resetCategoryStripDragState()
  dismissBlockingOverlays()
  scheduleOverlayCleanup()
}

// iOS PWA misplaces fixed-position sheets while the page is mid-scroll, so the
// scroll has to finish before the sheet mounts.
function scrollPageToTop() {
  resetPageScroll()
}

function afterScrollSettled(callback) {
  scrollPageToTop()
  let attempts = 0
  const tick = () => {
    attempts += 1
    const offset = getPageScrollTop()
    if (offset > 1 && attempts < 10) {
      scrollPageToTop()
      requestAnimationFrame(tick)
      return
    }
    callback()
  }
  requestAnimationFrame(tick)
}

function openCancelConfirm(bookingId) {
  if (cancelInFlight.value || pendingCancelId.value) return
  dismissBlockingOverlays()
  afterScrollSettled(() => {
    if (cancelInFlight.value || pendingCancelId.value) return
    pendingCancelId.value = bookingId
  })
}

function closeCancelConfirm() {
  pendingCancelId.value = null
}

async function confirmCancelBooking() {
  const bookingId = pendingCancelId.value
  if (!bookingId || cancelInFlight.value) return
  pendingCancelId.value = null
  cancelInFlight.value = bookingId
  try {
    await bookingStore.cancelBooking(bookingId, selectedDate.value)
    successMessage.value = ui.get('ui_cancel_success_title', 'ยกเลิกสำเร็จ')
    resetInteractionBlockers()
    window.setTimeout(() => { successMessage.value = '' }, 2000)
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || ui.get('ui_cancel_fail_title', 'ยกเลิกไม่สำเร็จ')
    dismissBlockingOverlays()
    scheduleOverlayCleanup()
  } finally {
    cancelInFlight.value = null
  }
}

function removeSelectedOption(optionId) {
  selectedOptionIds.value = selectedOptionIds.value.filter((id) => id !== optionId)
  serviceError.value = ''
  applyRequiredOptionDefaults()
}

async function goToServiceStep() {
  serviceError.value = ''
  const slot = pendingSlot.value
  if (!slot) return

  busy.value = true
  try {
    if (!(await ensureSlotStillAvailable(slot))) return
    if (!nailOptions.value.length) {
      serviceError.value = ui.get('ui_no_services_today', 'ไม่มีบริการให้เลือกในวันนี้')
      return
    }
    applyRequiredOptionDefaults()
    if (bookableCategories.value.length >= 1) {
      selectedCategoryId.value = bookableCategories.value[0].id
    } else {
      selectedCategoryId.value = ''
    }
    sheetStep.value = 'services'
  } finally {
    busy.value = false
  }
}

function selectBookingCategory(categoryId) {
  if (selectedCategoryId.value === categoryId) return
  selectedCategoryId.value = categoryId
  serviceError.value = ''
  categorySwitchGuardUntil.value = Date.now() + 500
}

function backFromServicesStep() {
  serviceError.value = ''
  selectedServicesExpanded.value = false
  sheetStep.value = 'confirm'
}

async function submitBooking() {
  const slot = pendingSlot.value
  if (!slot) return

  const missingRequired = missingRequiredOptionNames()
  if (missingRequired.length) {
    serviceError.value = `กรุณาเลือกบริการที่จำเป็น: ${missingRequired.join(', ')}`
    return
  }

  if (hasCategoryStep.value) {
    if (!selectedOptionalServices.value.length) {
      serviceError.value = 'กรุณาเลือกบริการอย่างน้อย 1 รายการ'
      return
    }
  } else if (!selectedOptionIds.value.length) {
    serviceError.value = 'กรุณาเลือกบริการอย่างน้อย 1 รายการ'
    return
  }

  busy.value = true
  serviceError.value = ''
  submitInFlight = true
  try {
    if (!(await ensureSlotStillAvailable(slot, selectedOptionIds.value))) return

    const submitSlot = effectiveBookingSlot.value || slot
    const booking = await bookingStore.bookSlot(
      selectedDate.value,
      submitSlot,
      selectedOptionIds.value.map(String),
      selectedStaffId.value || undefined,
    )
    closeBookSheet()
    dismissBlockingOverlays()
    busy.value = false
    router.push({
      path: shopPath(`/payment/${booking.id}`),
      query: {
        date: selectedDate.value,
        start: String(submitSlot.startHour),
        startMin: String(submitSlot.startMinute ?? 0),
        end: String(submitSlot.endHour),
        endMin: String(submitSlot.endMinute ?? 0),
        booked: '1',
      },
    })
    refreshSlotData().catch(() => null)
  } catch (error) {
    const msg = error?.response?.data?.error || 'จองคิวไม่สำเร็จ'
    await Swal.fire({ title: ui.get('ui_booking_fail_title', 'จองไม่สำเร็จ'), text: msg, icon: 'error' })
    if (error?.response?.status === 409) await loadDate()
  } finally {
    submitInFlight = false
    busy.value = false
  }
}

function selectDate(iso) {
  const picked = parseYmdLocal(iso)
  if (picked < todayDate || picked > maxBookDate.value || isClosedDay(iso)) return
  selectedDate.value = iso
  loadDate()
  scrollActiveDayIntoView()
}

function dayPillStyle(day) {
  if (!day.tintColor) return {}
  return dayTintStyle(day.tintColor, { selected: selectedDate.value === day.iso })
}

async function refreshBlocksAndEnsureSelection(ensureSelection = false) {
  const from = toLocalYmd(todayDate)
  const to = toLocalYmd(maxBookDate.value)
  await Promise.all([
    bookingStore.fetchBlocksRange(from, to),
    bookingStore.fetchExtraHoursRange(from, to),
    bookingStore.fetchDayClosuresRange(from, to).catch(() => null),
  ])
  if (!ensureSelection) return

  const first = findFirstOpenDate(todayDate)
  if (!first) {
    errorMessage.value = ''
    return
  }
  const iso = selectedDate.value
  if (!isDateBookable(iso)) {
    selectedDate.value = first
    scrollActiveDayIntoView('auto')
  }
}

async function prevWeek() {
  if (!canGoPrev.value) return
  scrollDayStrip(-1)
}

async function nextWeek() {
  if (!canGoNext.value) return
  scrollDayStrip(1)
}

function displaySlotLabel(slot) {
  if (bookingStore.extendBookingByServices || usesCustomDayHours.value) return slotLabel(slot)
  return formatSlotTimeLabel(slot.startHour, isSlots2hMode.value, bookingStore.bookingSlotHours)
}

function displayBookingLabel(booking) {
  return slotLabel(bookingRowToSlot(booking, bookingStore.bookingSlotHours))
}

function goToPayment(booking) {
  resetInteractionBlockers()
  const slot = bookingRowToSlot(booking, bookingStore.bookingSlotHours)
  router.push({
    path: shopPath(`/payment/${booking.id}`),
    query: {
      date: selectedDate.value,
      start: String(slot.startHour),
      startMin: String(slot.startMinute ?? 0),
      end: String(slot.endHour),
      endMin: String(slot.endMinute ?? 0),
    },
  })
}

const totalPoints = computed(() => auth.user?.total_points || 0)
const pointsLabel = computed(() => {
  const n = totalPoints.value
  if (n >= 1_000_000) {
    const m = n / 1_000_000
    const s = m >= 10 ? Math.round(m) : Number(m.toFixed(1))
    return `${s}M แต้ม`
  }
  if (n >= 10_000) return `${Math.round(n / 1_000)}k แต้ม`
  return `${n.toLocaleString('th-TH')} แต้ม`
})
const canRedeemCoupon = canRedeem

const pointsBannerHtml = computed(() => {
  if (couponSettings.value.manualCompletionPoints) {
    return ui.get(
      'ui_points_banner_manual',
      'เมื่อช่างทำเสร็จแล้ว ร้านจะบันทึกแต้มให้คุณ'
    )
  }
  return formatUiText(
    ui.get('ui_points_banner', 'เมื่อช่างทำเสร็จแล้ว คุณจะได้รับ <strong>+{points} แต้ม</strong>'),
    { points: (couponSettings.value.completionPoints ?? 10).toLocaleString('th-TH') }
  )
})

watch(unpaidCountdown.nowMs, () => {
  if (!bookingStore.unpaidAutoCancelEnabled || busy.value || expiryRefreshPending) return
  const hasExpired = activeBookings().some(
    (b) => b.status === 'awaiting_payment' && unpaidCountdown.isExpired(b.created_at)
  )
  if (!hasExpired) return
  expiryRefreshPending = true
  refreshSlotData().finally(() => {
    expiryRefreshPending = false
  })
})

const anySheetOpen = computed(() => showModal.value || Boolean(pendingCancelId.value))

watch(anySheetOpen, (open, wasOpen) => {
  if (open === wasOpen) return
  if (open) lockBodyScroll()
  else unlockBodyScroll()
})

watch(showBookingDateStrip, (visible) => {
  if (visible && bookingDayStripStatusActive.value) void prefetchStripAvailability()
})

watch(bookingDayStripStatusActive, (on) => {
  if (on && showBookingDateStrip.value) void prefetchStripAvailability()
})

onActivated(() => {
  resetInteractionBlockers()
  scrollPageToTop()
  void refreshBookingUiAndStrip()
})

watch(
  () => route.fullPath,
  () => {
    resetInteractionBlockers()
    scrollPageToTop()
  }
)

onMounted(() => {
  resetInteractionBlockers()
  scrollPageToTop()
  window.addEventListener('resize', scheduleStripMeasure)
  document.addEventListener('visibilitychange', onVisibilityChange)
  pollTimer = setInterval(pollCurrentDateLight, POLL_INTERVAL_MS)
  void bootstrapBookingPage()
})

function applyDateFromQuery() {
  const raw = String(route.query.date || '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) selectedDate.value = raw
}

async function refreshBookingUiAndStrip() {
  await ui.fetch().catch(() => null)
  if (bookingDayStripStatusActive.value) {
    await prefetchStripAvailability()
  } else {
    bookingStore.stripAvailabilityByDate = {}
  }
}

async function bootstrapBookingPage() {
  try {
    applyDateFromQuery()
    await ui.fetch().catch(() => null)
    await Promise.all([
      bookingStore.fetchBookingSettings().catch(() => null),
      bookingStore.fetchAllNailOptions().catch(() => null),
      bookingStore.fetchStaff().catch(() => null),
    ])
    await refreshBlocksAndEnsureSelection(true)
    await loadDate()
    await refreshBookingUiAndStrip()
    await nextTick()
    updateStripScroll()
    scrollActiveDayIntoView('auto')
  } catch {
    /* show slots on next poll */
  }

  void Promise.all([
    auth.fetchMe(String(route.params.shopSlug || '')).catch(() => null),
    bookingStore.fetchMyBookings().catch(() => null),
    loadMyCoupons().catch(() => null),
    loadCouponSettings().catch(() => null),
  ])
}

onUnmounted(() => {
  submitInFlight = false
  busy.value = false
  releaseAllBodyScrollLocks()
  resetInteractionBlockers()
  window.removeEventListener('resize', scheduleStripMeasure)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  clearTimeout(stripResizeTimer)
  if (pollTimer) clearInterval(pollTimer)
})
</script>

<template>
  <div class="app-page app-page--nav booking-page">

    <!-- ── HEADER ── -->
    <header class="hdr app-header">
      <div class="hdr-top">
        <div class="hdr-brand-wrap">
          <BrandMark show-sparkle show-logo />
        </div>
        <div class="hdr-bar">
          <button v-if="canRedeemCoupon" class="chip chip-rose" @click="redeemCoupon">
            <i class="ti ti-gift" aria-hidden="true"></i>
            <span>แลกคูปอง</span>
          </button>
          <button class="chip chip-star" @click="showMyCoupons" :aria-label="pointsLabel">
            <i class="ti ti-star" aria-hidden="true"></i>
            <span>{{ pointsLabel }}</span>
          </button>
        </div>
        <AccountMenuDrawer />
      </div>
      <template v-if="showBookingDateStrip">
        <h1 class="booking-title">จองคิว</h1>
        <p v-if="canGoNext || stripDays.length > 0" class="date-nav-hint">
          {{ dateNavHintText }}
        </p>

        <div class="date-nav">
          <button type="button" class="nav-btn" :disabled="!canGoPrev" @click="prevWeek" aria-label="เลื่อนดูวันก่อนหน้า">
            <i class="ti ti-chevron-left" aria-hidden="true"></i>
          </button>
          <span class="month-label">{{ monthLabel }}</span>
          <button type="button" class="nav-btn" :disabled="!canGoNext" @click="nextWeek" aria-label="เลื่อนดูวันถัดไป">
            <i class="ti ti-chevron-right" aria-hidden="true"></i>
          </button>
        </div>

        <!-- Day strip -->
        <div
          ref="dayStripRef"
          class="day-strip"
          :class="{ 'is-dragging': stripDragState.active && stripDragState.moved }"
          @scroll="updateStripScroll"
          @pointerdown="onStripPointerDown"
          @pointermove="onStripPointerMove"
          @pointerup="onStripPointerUp"
          @pointercancel="onStripPointerUp"
        >
          <button
            v-for="day in stripDays"
            :key="day.iso"
            type="button"
            class="day-pill"
            :data-iso="day.iso"
            :class="{
              active: selectedDate === day.iso && !day.tintColor,
              today: day.isToday && selectedDate !== day.iso && !day.tintColor,
              'has-book': hasBookingOnDay(day.iso),
              'has-tint': Boolean(day.tintColor),
            }"
            :style="dayPillStyle(day)"
            :aria-label="dayPillAriaLabel(day)"
            :aria-pressed="selectedDate === day.iso"
            @click="onDayPillClick(day.iso)"
          >
            <span
              class="day-name"
              :class="{
                'day-name--slots-open': day.slotFill === 'open',
                'day-name--slots-full': day.slotFill === 'full',
              }"
            >{{ day.label }}</span>
            <strong class="day-num">{{ day.day }}</strong>
            <span class="day-dot" aria-hidden="true"></span>
          </button>
        </div>

        <p v-if="stripDays.length === 0" class="strip-hint">
          {{ ui.get('ui_no_open_days', 'ไม่มีวันเปิดรับคิวในช่วงที่เปิดจอง') }}
        </p>
      </template>
    </header>

    <!-- ── BODY ── -->
    <main class="body">
      <div
        v-if="!canShowBookingSlots && !(hasStaff && !selectedStaffId)"
        class="state-card empty-state"
      >
        <i class="ti ti-calendar-off state-card-icon" aria-hidden="true"></i>
        <p class="state-card-title">
          {{ stripDays.length === 0
            ? ui.get('ui_no_open_days', 'ไม่มีวันเปิดรับคิวในช่วงที่เปิดจอง')
            : ui.get('ui_closed_day_error', 'ช่วงนี้ร้านปิดรับคิวทั้งวัน กรุณาเลือกวันอื่น') }}
        </p>
        <p v-if="stripDays.length > 0" class="muted">เลือกวันอื่นจากแถบด้านบนได้เลย</p>
      </div>

      <template v-else>

      <!-- ── Staff Selector (แสดงถ้าร้านมีช่าง) ── -->
      <div v-if="hasStaff" class="staff-selector-panel">
        <p class="staff-selector-label">เลือกช่าง</p>
        <div class="staff-selector-chips">
          <button
            v-for="s in staffList"
            :key="s.id"
            type="button"
            class="staff-selector-chip"
            :class="{ 'is-active': selectedStaffId === s.id }"
            @click="selectStaff(s.id)"
          >
            <span class="staff-chip-avatar">{{ s.name.charAt(0) }}</span>
            {{ s.name }}
          </button>
        </div>
      </div>

      <!-- ── ยังไม่เลือกช่าง ── -->
      <div v-if="hasStaff && !selectedStaffId" class="state-card empty-state staff-pick-hint">
        <i class="ti ti-user-search state-card-icon" aria-hidden="true"></i>
        <p class="state-card-title">เลือกช่างก่อนเพื่อดูช่วงเวลาว่าง</p>
        <p class="muted">แต่ละช่างมีตารางเวลาของตัวเอง</p>
      </div>

      <template v-else>
      <div class="date-heading">
        <span class="section-label">
          {{ selectedDateLabel }}<template v-if="requiredLocationLabel"> สถานที่ให้บริการ {{ requiredLocationLabel }}</template>
        </span>
        <a
          v-if="requiredLocationMapUrl"
          :href="requiredLocationMapUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="map-link-btn"
        >
          <i class="ti ti-map-pin" aria-hidden="true"></i>
          ดูแผนที่
        </a>
      </div>

      <p v-if="usesCustomDayHours && !selectedStaffDayClosed" class="custom-hours-note">
        <i class="ti ti-clock" aria-hidden="true"></i>
        วันนี้เปิดรับตามเวลาที่ตั้งเฉพาะวัน
      </p>

      <p v-if="errorMessage" class="msg error" role="alert">
        <i class="ti ti-alert-circle msg-icon" aria-hidden="true"></i>
        {{ errorMessage }}
      </p>
      <p v-if="successMessage" class="msg success" role="status">
        <i class="ti ti-check msg-icon" aria-hidden="true"></i>
        {{ successMessage }}
      </p>

      <!-- Slots -->
      <div v-if="selectedStaffDayClosed" class="state-card empty-state">
        <i class="ti ti-calendar-off state-card-icon" aria-hidden="true"></i>
        <p class="state-card-title">{{ closedDayMessage }}</p>
        <p class="muted">{{ hasStaff ? 'เลือกช่างคนอื่น หรือเลือกวันอื่นจากแถบด้านบน' : 'เลือกวันอื่นจากแถบด้านบนได้เลย' }}</p>
      </div>
      <div v-else-if="visibleSlots.length === 0" class="state-card empty-state">
        <i class="ti ti-calendar-off state-card-icon" aria-hidden="true"></i>
        <p class="state-card-title">วันนี้ไม่มีช่วงเวลาเปิดรับคิว</p>
        <p class="muted">เลือกวันอื่นจากแถบด้านบนได้เลย</p>
      </div>

      <template v-else>
        <div v-for="slot in visibleSlots" :key="slotKey(slot)" class="slot-row">

          <!-- ── Booked by me ── -->
          <div v-if="bookingForSlot(slot) && bookingForSlot(slot).is_mine" class="slot-card mine">
            <div class="slot-left">
              <span class="slot-range">{{ displayBookingLabel(bookingForSlot(slot)) }}</span>
              <span class="slot-status">นัดของคุณ</span>
              <span
                v-if="unpaidCountdown.countdownLabel(bookingForSlot(slot))"
                class="slot-countdown"
              >{{ unpaidCountdown.countdownLabel(bookingForSlot(slot)) }}</span>
            </div>
            <div class="slot-right">
              <span class="badge badge-mine">
                <i class="ti ti-check badge-check" aria-hidden="true"></i> จองแล้ว
              </span>
              <button
                v-if="bookingForSlot(slot).status === 'awaiting_payment'"
                type="button"
                class="btn-cancel-slot"
                :disabled="cancelInFlight === bookingForSlot(slot).id"
                @click.stop="openCancelConfirm(bookingForSlot(slot).id)"
                @pointerup.stop="openCancelConfirm(bookingForSlot(slot).id)"
              >ยกเลิก</button>
              <button
                v-if="bookingForSlot(slot).status === 'awaiting_payment'"
                type="button"
                class="book-btn"
                @click.stop="goToPayment(bookingForSlot(slot))"
              >ชำระเงิน</button>
            </div>
          </div>

          <!-- ── Booked by others ── -->
          <div v-else-if="bookingForSlot(slot)" class="slot-card busy">
            <div class="slot-left">
              <span class="slot-range strike">{{ displayBookingLabel(bookingForSlot(slot)) }}</span>
              <span class="slot-status" :class="occupiedSlotStatusClass(bookingForSlot(slot).status)">{{ occupiedSlotLabel(bookingForSlot(slot).status) }}</span>
              <span
                v-if="unpaidCountdown.countdownLabel(bookingForSlot(slot))"
                class="slot-countdown"
              >{{ unpaidCountdown.countdownLabel(bookingForSlot(slot)) }}</span>
            </div>
            <span class="badge badge-busy"><i class="ti ti-lock" aria-hidden="true"></i></span>
          </div>

          <!-- ── จองไม่ได้ (ทับคิว / ปิดช่วงเวลา / เลยเวลา) ── -->
          <div v-else-if="!canBook(slot)" class="slot-card busy">
            <div class="slot-left">
              <span class="slot-range strike">{{ displaySlotLabel(slot) }}</span>
              <span class="slot-status">ไม่ว่าง</span>
            </div>
          </div>

          <!-- ── ว่าง จองได้ ── -->
          <div
            v-else
            class="slot-card free"
            role="button"
            tabindex="0"
            :aria-label="`จองช่วง ${displaySlotLabel(slot)}`"
            @click="openBookSheet(slot)"
            @keydown.enter.prevent="openBookSheet(slot)"
            @keydown.space.prevent="openBookSheet(slot)"
          >
            <div class="slot-left">
              <span class="slot-range">{{ displaySlotLabel(slot) }}</span>
              <span class="slot-status available">ว่าง</span>
            </div>
            <button class="book-btn" :disabled="busy" @click.stop="openBookSheet(slot)">
              จอง
            </button>
          </div>
        </div>
      </template>
      </template> <!-- end v-else (staff selected or no staff) -->
      </template> <!-- end v-else (canShowBookingSlots) -->
    </main>

    <!-- ── BOTTOM SHEET MODAL ── -->
    <Teleport to="body">
    <Transition name="fade">
      <div v-if="showModal" class="overlay" @click.self="closeBookSheet">
        <div class="sheet" :class="{ 'sheet-services': sheetStep === 'services' }" role="dialog" aria-modal="true">
          <div class="sheet-handle"></div>

          <!-- Step 1: ยืนยันรายละเอียด -->
          <template v-if="sheetStep === 'confirm'">
            <h3 class="sheet-title">ยืนยันการจอง</h3>
            <p class="sheet-sub">ตรวจสอบรายละเอียดก่อนเลือกบริการ</p>

            <div class="sheet-info">
              <div class="info-row">
                <span class="info-label"><i class="ti ti-calendar info-ic" aria-hidden="true"></i>วันที่</span>
                <span class="info-val">{{ selectedDateLabel }}</span>
              </div>
              <div class="info-row">
                <span class="info-label"><i class="ti ti-clock info-ic" aria-hidden="true"></i>เวลา</span>
                <span class="info-val">{{ pendingTimeLabel }}</span>
              </div>
              <div class="info-row">
                <span class="info-label"><i class="ti ti-hourglass info-ic" aria-hidden="true"></i>ระยะเวลา</span>
                <span class="info-val">{{ slotDurationLabel }}</span>
              </div>
              <div v-if="requiredLocationLabel" class="info-row">
                <span class="info-label"><i class="ti ti-map-pin info-ic" aria-hidden="true"></i>สถานที่</span>
                <span class="info-val info-val-with-action">
                  {{ requiredLocationLabel }}
                  <a
                    v-if="requiredLocationMapUrl"
                    :href="requiredLocationMapUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="map-link-btn map-link-btn--inline"
                  >
                    <i class="ti ti-map-pin" aria-hidden="true"></i>
                    ดูแผนที่
                  </a>
                </span>
              </div>
            </div>

            <div class="points-banner">
              <i class="ti ti-star points-ic" aria-hidden="true"></i>
              <span v-html="pointsBannerHtml"></span>
            </div>

            <!-- แสดงช่างที่เลือกไว้ (ถ้าร้านมีช่าง) -->
            <div v-if="hasStaff && selectedStaffId" class="sheet-staff-selected">
              <i class="ti ti-user" aria-hidden="true"></i>
              ช่าง {{ staffList.find(s => s.id === selectedStaffId)?.name }}
            </div>

            <p v-if="serviceError" class="sheet-error">{{ serviceError }}</p>

            <div class="sheet-actions">
              <button type="button" class="btn-cancel" @click="closeBookSheet">ยกเลิก</button>
              <button
                type="button"
                class="btn-confirm"
                :disabled="busy"
                @click="goToServiceStep"
              >
                เลือกบริการ
                <i class="ti ti-arrow-right" aria-hidden="true"></i>
              </button>
            </div>
          </template>

          <!-- Step 2: เลือกบริการ -->
          <template v-else>
            <div class="sheet-services-layout">
              <div class="sheet-header">
                <h3 class="sheet-title">เลือกบริการ</h3>
                <p v-if="hasCategoryStep" class="sheet-sub">เลื่อนหมวดซ้าย–ขวา แล้วเลือกบริการได้หลายหมวด</p>
                <p v-else-if="requiredLocationLabel" class="sheet-sub sheet-sub-with-map">
                  <span>สถานที่ให้บริการ {{ requiredLocationLabel }}</span>
                  <a
                    v-if="requiredLocationMapUrl"
                    :href="requiredLocationMapUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="map-link-btn map-link-btn--inline"
                  >
                    <i class="ti ti-map-pin" aria-hidden="true"></i>
                    ดูแผนที่
                  </a>
                </p>
                <p v-else class="sheet-sub">เลือกบริการสำหรับคิวนี้</p>

                <div class="sheet-info sheet-info-compact">
                  <div class="info-row">
                    <span class="info-label"><i class="ti ti-calendar info-ic" aria-hidden="true"></i>วันที่</span>
                    <span class="info-val">{{ selectedDateLabel }}</span>
                  </div>
                  <div class="info-row">
                    <span class="info-label"><i class="ti ti-clock info-ic" aria-hidden="true"></i>เวลา</span>
                    <span class="info-val">{{ pendingTimeLabel }}</span>
                  </div>
                  <div v-if="selectedStaffId && staffList.find(s => s.id === selectedStaffId)" class="info-row">
                    <span class="info-label"><i class="ti ti-user info-ic" aria-hidden="true"></i>ช่าง</span>
                    <span class="info-val">{{ staffList.find(s => s.id === selectedStaffId)?.name }}</span>
                  </div>
                  <div v-if="serviceDurationExtendHint" class="info-row">
                    <span class="info-label"><i class="ti ti-hourglass info-ic" aria-hidden="true"></i>ระยะเวลา</span>
                    <span class="info-val">{{ serviceDurationExtendHint }}</span>
                  </div>
                </div>
              </div>

              <div class="sheet-body">
                <div v-if="hasCategoryStep" class="category-strip-wrap">
                  <div
                    ref="categoryStripRef"
                    class="category-strip"
                    :class="{ 'is-dragging': categoryStripDragState.active && categoryStripDragState.moved }"
                    @pointerdown="onCategoryStripPointerDown"
                    @pointermove="onCategoryStripPointerMove"
                    @pointerup="onCategoryStripPointerUp"
                    @pointercancel="onCategoryStripPointerUp"
                    @wheel="onCategoryStripWheel"
                  >
                    <button
                      v-for="cat in bookableCategories"
                      :key="cat.id"
                      type="button"
                      class="category-pill"
                      :data-category-id="cat.id"
                      :class="{
                        active: selectedCategoryId === cat.id,
                        picked: categorySelectionCount(cat.id) > 0,
                      }"
                    >
                      {{ cat.name }}
                      <span v-if="categorySelectionCount(cat.id)" class="category-pill-count">
                        {{ categorySelectionCount(cat.id) }}
                      </span>
                    </button>
                  </div>
                </div>

                <div
                  class="option-list"
                  @click.capture="blockGhostClickAfterCategorySwitch"
                  @pointerdown.capture="blockGhostClickAfterCategorySwitch"
                >
                  <label
                    v-for="opt in requiredOptions"
                    :key="`req-${opt.id}`"
                    class="option-card selected required"
                  >
                    <input
                      v-model="selectedOptionIds"
                      type="checkbox"
                      class="option-input"
                      :value="opt.id"
                      disabled
                    />
                    <span class="option-check" aria-hidden="true">
                      <i class="ti ti-check"></i>
                    </span>
                    <span class="option-body">
                      <span class="option-name">
                        {{ opt.option_name }}
                        <span class="option-required-tag">บังคับ</span>
                      </span>
                      <span v-if="opt.description" class="option-desc">{{ opt.description }}</span>
                    </span>
                    <span class="option-meta">
                      <span v-if="Number(opt.duration_min) > 0" class="option-duration">{{ formatOptionDuration(opt) }}</span>
                    </span>
                  </label>

                  <label
                    v-for="opt in categoryOptions"
                    :key="opt.id"
                    class="option-card"
                    :class="{ selected: selectedOptionIds.includes(opt.id) }"
                  >
                    <input
                      v-model="selectedOptionIds"
                      type="checkbox"
                      class="option-input"
                      :value="opt.id"
                      @change="serviceError = ''"
                    />
                    <span class="option-check" aria-hidden="true">
                      <i class="ti ti-check"></i>
                    </span>
                    <span class="option-body">
                      <span class="option-name">{{ opt.option_name }}</span>
                      <span v-if="opt.description" class="option-desc">{{ opt.description }}</span>
                    </span>
                    <span class="option-meta">
                      <span v-if="Number(opt.duration_min) > 0" class="option-duration">{{ formatOptionDuration(opt) }}</span>
                      <span v-if="Number(opt.price) > 0" class="option-price">
                        {{ Number(opt.price).toLocaleString('th-TH') }} บ.
                      </span>
                    </span>
                  </label>
                </div>
              </div>

              <div class="sheet-footer">
                <p v-if="serviceExtendBlockMessage" class="sheet-warn sheet-warn-footer" role="alert">
                  <i class="ti ti-alert-triangle" aria-hidden="true"></i>
                  {{ serviceExtendBlockMessage }}
                </p>

                <p v-if="serviceError" class="sheet-error sheet-error-footer">{{ serviceError }}</p>

                <div v-if="selectedServicesForDisplay.length" class="sheet-selected-summary">
                  <button
                    type="button"
                    class="selected-summary-toggle"
                    :aria-expanded="selectedServicesExpanded"
                    @click="selectedServicesExpanded = !selectedServicesExpanded"
                  >
                    <span class="info-label">
                      <i class="ti ti-list-check info-ic" aria-hidden="true"></i>
                      บริการที่เลือก
                    </span>
                    <span class="selected-summary-line">{{ selectedServicesSummaryLine }}</span>
                    <i
                      class="ti selected-summary-chevron"
                      :class="selectedServicesExpanded ? 'ti-chevron-down' : 'ti-chevron-up'"
                      aria-hidden="true"
                    ></i>
                  </button>
                  <ul v-if="selectedServicesExpanded" class="selected-services-items selected-services-items-footer">
                    <li
                      v-for="opt in selectedServicesForDisplay"
                      :key="`picked-${opt.id}`"
                      class="selected-service-item"
                    >
                      <span class="selected-service-name">{{ opt.option_name }}</span>
                      <span v-if="Number(opt.duration_min) > 0" class="selected-service-duration">{{ formatOptionDuration(opt) }}</span>
                      <span v-if="Number(opt.price) > 0" class="selected-service-price">
                        {{ Number(opt.price).toLocaleString('th-TH') }} บ.
                      </span>
                      <button
                        v-if="!opt.is_required"
                        type="button"
                        class="selected-service-remove"
                        :aria-label="`ลบ ${opt.option_name} ออกจากรายการ`"
                        @click="removeSelectedOption(opt.id)"
                      >
                        <i class="ti ti-x" aria-hidden="true"></i>
                      </button>
                    </li>
                  </ul>
                </div>

                <div class="sheet-actions">
                  <button type="button" class="btn-cancel" :disabled="busy" @click="backFromServicesStep">ย้อนกลับ</button>
                  <button
                    type="button"
                    class="btn-confirm"
                    :disabled="busy || !canSubmitBooking"
                    @click="submitBooking"
                  >
                    ยืนยันการจอง
                    <i class="ti ti-check" aria-hidden="true"></i>
                  </button>
                </div>
              </div>
            </div>
          </template>
        </div>
      </div>
    </Transition>
    </Teleport>

    <!-- ── CANCEL CONFIRM (iOS-safe, no SweetAlert) ── -->
    <Teleport to="body">
    <Transition name="fade">
      <div v-if="pendingCancelId" class="overlay cancel-overlay" @click.self="closeCancelConfirm">
        <div class="sheet cancel-sheet" role="dialog" aria-modal="true" aria-labelledby="cancel-sheet-title">
          <div class="sheet-handle"></div>
          <h3 id="cancel-sheet-title" class="sheet-title">{{ ui.get('ui_cancel_confirm_title', 'ยืนยันการยกเลิก') }}</h3>
          <p class="sheet-sub">{{ ui.get('ui_cancel_confirm_text', 'ต้องการยกเลิกคิวนี้ใช่ไหม') }}</p>
          <div class="sheet-actions">
            <button type="button" class="btn-cancel" @click="closeCancelConfirm">ปิด</button>
            <button
              type="button"
              class="btn-confirm btn-confirm-danger"
              :disabled="cancelInFlight === pendingCancelId"
              @click="confirmCancelBooking"
            >
              ยืนยันยกเลิก
            </button>
          </div>
        </div>
      </div>
    </Transition>
    </Teleport>

    <!-- ── BOTTOM NAV ── -->
    <BottomNav active="bookings" />

  </div>
</template>

<style scoped>
.booking-page {
  padding-top: 0;
  padding-right: 0;
}

/* ── HEADER ── */
.hdr {
  padding-bottom: 0;
}
.hdr-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
  min-width: 0;
}
.hdr-brand-wrap {
  flex: 1 1 0;
  min-width: 0;
}

.hdr-bar {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: var(--space-2);
}

/* Chips */
.chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
  padding: 7px 12px;
  border-radius: var(--radius-pill);
  font-size: var(--text-caption);
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  border: 1px solid transparent;
  cursor: pointer;
  font-family: inherit;
  min-height: var(--touch-min);
  transition: opacity var(--transition), transform var(--transition);
}
.chip i { font-size: 14px; flex-shrink: 0; }
.chip:hover { opacity: .85; }
.chip:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
.chip:active { transform: scale(0.98); }
.chip-star {
  margin-left: auto;
  background: var(--color-accent-light);
  color: var(--color-text-primary);
  border-color: var(--color-border);
  max-width: 100%;
}
.chip-star span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.chip-rose { background: var(--action-fill); color: var(--color-on-primary); flex-shrink: 0; }
.chip-slate { background: var(--color-surface); color: var(--color-text-secondary); border-color: var(--color-border); }

/* Date nav */
.date-nav {
  display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px;
}
.month-label { font-size: 13px; font-weight: 600; color: var(--color-text-primary); }
.nav-btn {
  width: var(--touch-min); height: var(--touch-min); border-radius: 10px;
  border: 1px solid var(--color-border); background: var(--color-surface-elevated);
  color: var(--color-text-secondary); display: flex; align-items: center; justify-content: center;
  cursor: pointer; transition: background var(--transition);
}
.nav-btn i { font-size: 16px; line-height: 1; }
.nav-btn:hover:not(:disabled) { background: var(--color-primary-light); }
.nav-btn:disabled { opacity: .35; cursor: not-allowed; }

.date-nav-hint {
  margin: -4px 0 8px;
  font-size: 11px;
  color: var(--color-text-muted);
  text-align: center;
  line-height: 1.4;
}

.date-nav-hint i {
  font-size: 12px;
  vertical-align: -1px;
}

/* Day strip */
.day-strip {
  display: flex;
  gap: 6px;
  padding-bottom: 12px;
  overflow-x: auto;
  overflow-y: hidden;
  -webkit-overflow-scrolling: touch;
  scroll-snap-type: x proximity;
  scrollbar-width: none;
  overscroll-behavior-x: contain;
  touch-action: pan-x;
  cursor: grab;
}
.day-strip.is-dragging {
  cursor: grabbing;
  user-select: none;
  scroll-snap-type: none;
}
.day-strip.is-dragging .day-pill {
  pointer-events: none;
}
.day-strip::-webkit-scrollbar {
  display: none;
}
.day-pill {
  flex: 0 0 clamp(var(--touch-min), 12vw, 52px);
  scroll-snap-align: start;
  display: flex; flex-direction: column; align-items: center; gap: 3px;
  min-height: 58px; padding: 8px 0; border-radius: 12px;
  border: 1px solid var(--color-border); background: var(--color-surface-elevated);
  cursor: pointer; transition: background var(--transition), border-color var(--transition), transform var(--transition), box-shadow var(--transition); font-family: inherit;
}
.day-pill.has-tint .day-num {
  color: var(--color-primary);
}
.day-pill.has-tint.active .day-num {
  color: #fff;
}
.day-pill.has-tint.active .day-name:not(.day-name--slots-open):not(.day-name--slots-full) {
  color: #fff;
}
.day-pill.has-tint.active .day-dot {
  background: color-mix(in srgb, #fff 55%, transparent);
}
.day-pill:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
.day-pill:hover { background: var(--color-primary-light); border-color: var(--color-primary-light); }
.day-pill.has-tint:hover {
  filter: brightness(0.97);
}
.day-pill.today:not(.active):not(.has-tint) { border-color: var(--color-primary); background: var(--color-primary-light); }
.day-pill.active:not(.has-tint) {
  background: var(--action-fill);
  border-color: var(--action-fill);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-primary) 28%, transparent);
}
.day-name { font-size: 10px; color: var(--color-text-muted); font-weight: 500; }

.day-name--slots-open {
  color: #1b8f4e;
  font-weight: 700;
}

.day-name--slots-full {
  color: #c62828;
  font-weight: 700;
}

/* ทับสีโปรโมชันของปุ่มวัน — ตัวย่อวันยังอ่านสถานะว่าง/เต็มได้ */
.day-pill.has-tint .day-name.day-name--slots-open {
  color: #0d7a3d !important;
}

.day-pill.has-tint .day-name.day-name--slots-full {
  color: #b71c1c !important;
}

.day-pill.active:not(.has-tint) .day-name--slots-open,
.day-pill.active:not(.has-tint) .day-name--slots-full {
  color: color-mix(in srgb, var(--color-on-primary) 92%, transparent);
}

.day-pill.has-tint.active .day-name.day-name--slots-open {
  color: #bbf7d0 !important;
  text-shadow: 0 0 1px rgba(0, 0, 0, 0.45);
}

.day-pill.has-tint.active .day-name.day-name--slots-full {
  color: #fecaca !important;
  text-shadow: 0 0 1px rgba(0, 0, 0, 0.45);
}
.day-num { font-size: 15px; font-weight: 600; color: var(--color-text-primary); }
.day-pill.today:not(.active):not(.has-tint) .day-num { color: var(--color-primary); }
.day-pill.active:not(.has-tint) .day-name,
.day-pill.active:not(.has-tint) .day-num { color: var(--color-on-primary); }
.day-dot {
  width: 4px; height: 4px; border-radius: 50%; background: transparent;
}
.day-pill.has-book .day-dot { background: var(--color-primary); }
.day-pill.active:not(.has-tint) .day-dot { background: color-mix(in srgb, var(--color-on-primary) 55%, transparent); }

.strip-hint { font-size: 12px; color: var(--color-text-muted); padding: 0 2px 12px; }

/* ── BODY ── */
.body { padding: 0 var(--page-padding-x); }
.date-heading {
  display: flex; align-items: center; justify-content: space-between;
  padding: 14px 0 10px;
}
.section-label { font-size: 13px; font-weight: 600; color: var(--color-text-primary); }
.map-link-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 10px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--color-primary) 35%, var(--color-border));
  background: color-mix(in srgb, var(--color-primary-light) 40%, var(--color-surface-elevated));
  color: var(--color-primary);
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
  flex-shrink: 0;
}
.map-link-btn--inline { margin-left: 8px; padding: 4px 8px; font-size: 11px; }
.info-val-with-action {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 4px;
}
.sheet-sub-with-map {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.custom-hours-note {
  margin: 0 0 var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--color-primary-light);
  color: var(--color-primary-dark);
  font-size: var(--text-caption);
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.msg {
  display: flex; align-items: center; gap: 6px;
  padding: 10px 14px; border-radius: 10px; font-size: 13px; margin-bottom: 10px;
}
.msg-icon {
  font-size: 15px;
  flex-shrink: 0;
}
.msg.error { background: color-mix(in srgb, var(--color-error) 10%, transparent); color: var(--color-error); border: 1px solid color-mix(in srgb, var(--color-error) 22%, transparent); }
.msg.success { background: color-mix(in srgb, var(--color-success) 12%, transparent); color: var(--color-success); border: 1px solid color-mix(in srgb, var(--color-success) 22%, transparent); }

.empty-state {
  margin-top: var(--space-4);
}

/* ── SLOTS ── */
.slot-row {
  display: flex; align-items: center; gap: 10px; margin-bottom: 8px;
}
.slot-card {
  flex: 1; border-radius: var(--radius-card); border: 1px solid var(--color-border);
  background: var(--color-surface-elevated); padding: 12px 14px;
  display: flex; align-items: center; justify-content: space-between;
  min-height: 56px;
  transition: border-color var(--transition), background var(--transition), transform var(--transition), box-shadow var(--transition);
  box-shadow: var(--shadow-sm);
}
.slot-card.free {
  cursor: pointer;
  background: var(--slot-free-bg);
  border-color: var(--slot-free-border);
}
.slot-card.free:hover,
.slot-card.free:focus-visible {
  border-color: var(--color-primary);
  background: var(--color-primary-light);
  outline: none;
}
.slot-card.free:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 22%, transparent);
}
.slot-card.free.disabled { cursor: not-allowed; opacity: .5; }
.slot-card.mine { background: var(--slot-mine-bg); border-color: var(--slot-mine-border); }
.slot-card.busy { background: var(--slot-busy-bg); border-color: var(--color-border); }
.slot-card.continuation { background: var(--slot-busy-bg); border-color: var(--color-border); justify-content: center; min-height: 40px; }

.slot-left { display: flex; flex-direction: column; gap: 2px; }
.slot-right { display: flex; align-items: center; gap: 6px; flex-shrink: 0; position: relative; z-index: 2; }
.slot-range { font-size: 13px; font-weight: 500; color: var(--color-text-primary); }
.slot-status { font-size: 11px; color: var(--color-text-muted); }
.slot-status.status-awaiting { color: var(--color-primary); font-weight: 500; }
.slot-status.status-paid { color: var(--color-text-secondary); }
.slot-countdown {
  font-size: var(--text-label);
  font-weight: 600;
  color: var(--color-warning);
  font-variant-numeric: tabular-nums;
}
.slot-card.mine .slot-countdown {
  color: var(--color-primary-dark);
}
.slot-card.mine .slot-range { color: var(--color-primary-dark); }
.slot-card.mine .slot-status { color: var(--color-primary); }
.slot-card.busy .slot-range,
.strike { text-decoration: line-through; color: var(--color-text-muted); }

.badge {
  display: inline-flex; align-items: center; gap: 3px;
  font-size: 11px; font-weight: 600; padding: 4px 10px; border-radius: 99px;
}
.badge-mine { background: var(--color-primary-light); color: var(--color-primary-dark); border: 1px solid var(--color-primary); }
.badge-check { font-size: 11px; }
.badge-busy { font-size: 14px; color: var(--color-text-muted); }

.book-btn {
  padding: 8px 16px; border-radius: var(--radius-md); border: none;
  background: var(--action-fill); color: var(--color-on-primary); font-size: 15px; font-weight: 600;
  cursor: pointer; flex-shrink: 0; font-family: inherit; transition: background var(--transition), transform var(--transition);
  min-height: var(--touch-min);
}
.book-btn:hover:not(:disabled) { background: var(--color-primary-hover); }
.book-btn:focus-visible {
  outline: 2px solid var(--color-primary-dark);
  outline-offset: 2px;
}
.book-btn:active:not(:disabled) { transform: scale(0.97); }
.book-btn:disabled { opacity: .4; cursor: not-allowed; }

.btn-cancel-slot {
  padding: 8px 12px; border-radius: var(--radius-md);
  border: 1px solid var(--color-border); background: var(--color-surface-elevated);
  font-size: var(--text-caption); font-weight: 600; color: var(--color-text-secondary);
  cursor: pointer; flex-shrink: 0; font-family: inherit; transition: border-color var(--transition), color var(--transition), background var(--transition);
  position: relative; z-index: 2; touch-action: manipulation;
  min-height: var(--touch-min);
}
.btn-cancel-slot:hover:not(:disabled) {
  border-color: var(--color-primary);
  color: var(--color-primary);
  background: var(--color-primary-light);
}
.btn-cancel-slot:disabled { opacity: .4; cursor: not-allowed; }

/* ── BOTTOM SHEET ── */
.overlay {
  position: fixed; inset: 0; background: var(--color-overlay);
  display: flex; align-items: flex-end; z-index: var(--z-overlay);
  height: 100dvh;
  overscroll-behavior: contain;
}
.cancel-overlay { z-index: 60; }
.cancel-sheet { padding-bottom: calc(var(--space-6) + env(safe-area-inset-bottom, 0px)); }
.btn-confirm-danger {
  background: var(--color-warning);
  color: var(--color-on-primary);
}
.btn-confirm-danger:hover:not(:disabled) { opacity: .9; }
.sheet {
  background: var(--color-surface-elevated); width: 100%; max-width: 540px; margin: 0 auto;
  border-radius: var(--radius-sheet) var(--radius-sheet) 0 0;
  padding: var(--space-5) var(--space-5) calc(var(--space-5) + env(safe-area-inset-bottom, 0px));
  box-shadow: var(--shadow-sheet);
  max-height: 88dvh;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
}
.sheet.sheet-services {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding-bottom: 0;
}
.sheet-services-layout {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.sheet-header {
  flex-shrink: 0;
}
.sheet-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  padding-bottom: 4px;
}
.sheet-footer {
  flex-shrink: 0;
  margin: 0 calc(-1 * var(--space-5));
  padding: var(--space-3) var(--space-5) calc(var(--space-5) + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.sheet-warn-footer,
.sheet-error-footer {
  margin: 0;
}
.sheet-selected-summary {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.selected-summary-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--color-primary) 12%, var(--color-border));
  background: color-mix(in srgb, var(--color-primary-light) 45%, var(--color-surface-elevated));
  font-family: inherit;
  cursor: pointer;
  text-align: left;
}
.selected-summary-toggle .info-label {
  flex-shrink: 0;
}
.selected-summary-line {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-primary-dark);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.selected-summary-chevron {
  flex-shrink: 0;
  font-size: 16px;
  color: var(--color-text-muted);
}
.selected-services-items-footer {
  max-height: min(28vh, 160px);
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}
.sheet-services .option-list {
  max-height: none;
  overflow-y: visible;
  margin-bottom: 0;
}
.sheet-handle {
  width: 36px; height: 4px; background: var(--color-border);
  border-radius: 99px; margin: 0 auto 18px;
}
.sheet-title { font-size: var(--text-h3); font-weight: 600; color: var(--color-text-primary); margin-bottom: 4px; }
.sheet-sub { font-size: 13px; color: var(--color-text-muted); margin-bottom: 18px; }
.sheet-info {
  background: var(--color-surface); border-radius: 12px; padding: 14px; margin-bottom: 14px;
  display: flex; flex-direction: column; gap: 8px;
  border: 1px solid var(--color-border);
}
.sheet-info-compact { margin-bottom: 12px; }
.info-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.info-label {
  display: inline-flex; align-items: center; gap: 4px;
  font-size: 12px; color: var(--color-text-muted); flex-shrink: 0;
}
.info-ic { font-size: 14px; }
.info-val { font-size: 13px; font-weight: 500; color: var(--color-text-primary); text-align: right; }
.info-row-stack {
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  padding-top: 4px;
  border-top: 1px dashed var(--color-border);
}
.selected-services-items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
}
.selected-service-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--color-primary-light) 50%, var(--color-surface-elevated));
  border: 1px solid color-mix(in srgb, var(--color-primary) 15%, var(--color-border));
}
.selected-service-name {
  flex: 1;
  font-size: 13px;
  font-weight: 500;
  color: var(--color-text-primary);
}
.selected-service-duration {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-primary-dark);
  white-space: nowrap;
}
.selected-service-price {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-secondary);
  white-space: nowrap;
}
.selected-service-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--touch-min);
  height: var(--touch-min);
  margin: -10px -10px -10px -4px;
  padding: 10px;
  border: none;
  border-radius: 999px;
  background: color-mix(in srgb, var(--color-text-primary) 6%, transparent) content-box;
  color: var(--color-text-muted);
  cursor: pointer;
  flex-shrink: 0;
}
.selected-service-remove:hover {
  background: color-mix(in srgb, var(--color-error) 12%, transparent) content-box;
  color: var(--color-error);
}
.selected-services-total {
  align-self: flex-end;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-primary-dark);
}
.services-duration-summary {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 12px;
  padding: 10px 12px;
  border-radius: 10px;
  font-size: 13px;
  color: var(--color-text-secondary);
  background: color-mix(in srgb, var(--color-primary-light) 45%, var(--color-surface-elevated));
  border: 1px solid color-mix(in srgb, var(--color-primary) 12%, var(--color-border));
}
.services-duration-summary strong {
  color: var(--color-primary-dark);
}
.option-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  flex-shrink: 0;
}
.option-duration {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-secondary);
  white-space: nowrap;
}
.category-strip-wrap {
  margin-bottom: 12px;
  min-width: 0;
}
.category-strip {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 2px 2px 6px;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
  overscroll-behavior-x: contain;
  touch-action: pan-x;
  cursor: grab;
}
.category-strip.is-dragging {
  cursor: grabbing;
  user-select: none;
}
.category-strip.is-dragging .category-pill {
  pointer-events: none;
}
.category-strip::-webkit-scrollbar { display: none; }
.category-pill {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 9px 14px;
  border-radius: 999px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
  color: var(--color-text-primary);
  font-size: 13px;
  font-weight: 600;
  font-family: inherit;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color var(--transition), background var(--transition), color var(--transition);
}
.category-pill:hover {
  border-color: var(--color-primary-light);
  background: var(--color-primary-light);
}
.category-pill.active {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: var(--color-on-primary);
}
.category-pill.picked:not(.active) {
  border-color: color-mix(in srgb, var(--color-primary) 40%, var(--color-border));
  background: color-mix(in srgb, var(--color-primary-light) 65%, var(--color-surface-elevated));
}
.category-pill-count {
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--color-on-primary) 25%, transparent);
  font-size: 11px;
  font-weight: 700;
  line-height: 18px;
  text-align: center;
}
.category-pill:not(.active) .category-pill-count {
  background: var(--color-primary-light);
  color: var(--color-primary-dark);
}
.points-banner {
  display: flex; align-items: center; gap: 10px;
  background: var(--color-primary-light); border: 1px solid var(--color-primary);
  border-radius: 12px; padding: 12px 14px; margin-bottom: 20px;
  font-size: 13px; color: var(--color-text-primary);
}
.points-ic { font-size: 18px; color: var(--color-primary); flex-shrink: 0; }
.sheet-error {
  margin: -6px 0 14px;
  padding: 10px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--color-error) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--color-error) 20%, transparent);
  color: var(--color-error);
  font-size: 12px;
  font-weight: 500;
}
.sheet-warn {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0 0 14px;
  padding: 10px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--color-warning) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--color-warning) 22%, transparent);
  color: var(--color-warning);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.45;
}
.sheet-warn i {
  font-size: 16px;
  flex-shrink: 0;
  margin-top: 1px;
}
.option-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: min(42vh, 280px);
  overflow-y: auto;
  margin-bottom: 16px;
  padding-right: 2px;
}
.option-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
  cursor: pointer;
  transition: border-color var(--transition), background var(--transition), box-shadow var(--transition);
}
.option-card:hover { border-color: var(--color-primary-light); background: var(--color-primary-light); }
.option-card.selected {
  border-color: var(--color-primary);
  background: var(--color-primary-light);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--color-primary) 14%, transparent);
}
.option-card.required {
  cursor: default;
}
.option-card.required:hover {
  border-color: var(--color-primary);
  background: var(--color-primary-light);
}
.option-input {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
  pointer-events: none;
}
.option-check {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1.5px solid var(--color-border-strong);
  background: var(--color-surface-elevated);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: transparent;
  transition: border-color var(--transition), background var(--transition), color var(--transition);
}
.option-card.selected .option-check {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: var(--color-on-primary);
}
.option-check i { font-size: 13px; }
.option-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.option-name { font-size: 14px; font-weight: 600; color: var(--color-text-primary); }
.option-required-tag {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  color: var(--color-primary-dark);
  background: var(--color-primary-light);
  vertical-align: middle;
}
.option-desc {
  font-size: 12px;
  color: var(--color-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.option-price {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-primary);
  flex-shrink: 0;
}
.sheet-actions { display: flex; gap: 10px; }

/* ─── Staff Selector (main page) ─── */
.staff-selector-panel {
  width: 100%;
  padding: 14px 0 10px;
  border-bottom: 1px solid var(--color-border);
  background: transparent;
}
.staff-selector-label {
  font-size: 12px; color: var(--color-text-secondary, #888);
  font-weight: 500; text-transform: uppercase; letter-spacing: 0.5px;
  margin-bottom: 10px;
}
.staff-selector-chips {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  width: 100%;
}
.staff-selector-chip {
  flex: 1 1 160px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 0;
  padding: 8px 16px;
  border-radius: 999px;
  border: 2px solid var(--color-border, #e0e0e0);
  background: var(--color-surface-elevated, #fafafa);
  color: var(--color-text, #222);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.18s;
}
.staff-selector-chip.is-active {
  border-color: var(--color-primary, #e91e8c);
  background: var(--color-primary, #e91e8c);
  color: #fff;
}
.staff-chip-avatar {
  width: 24px; height: 24px; border-radius: 50%;
  background: rgba(255,255,255,0.3);
  display: flex; align-items: center; justify-content: center;
  font-size: 13px; font-weight: 700; line-height: 1;
}
.staff-selector-chip:not(.is-active) .staff-chip-avatar {
  background: var(--color-primary, #e91e8c);
  color: #fff;
}
.staff-pick-hint { margin-top: 24px; }

/* ─── Staff badge in sheet ─── */
.sheet-staff-selected {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 6px 14px; border-radius: 999px;
  background: var(--color-primary-light); color: var(--color-primary-dark);
  font-size: 13px; font-weight: 600; margin: 4px 0 8px;
}
.btn-cancel {
  flex: 1; padding: 14px; border-radius: 12px;
  border: 1px solid var(--color-border); background: var(--color-surface);
  font-size: 14px; font-weight: 500; color: var(--color-text-secondary);
  cursor: pointer; font-family: inherit;
  min-height: var(--btn-secondary-height);
}
.btn-confirm {
  flex: 1; padding: 14px; border-radius: 12px;
  border: none; background: var(--action-fill); color: var(--color-on-primary);
  font-size: 14px; font-weight: 600; cursor: pointer; font-family: inherit;
  display: flex; align-items: center; justify-content: center; gap: 6px;
  transition: opacity var(--transition);
  min-height: var(--btn-primary-height);
}
.btn-confirm i { font-size: 14px; }
.btn-confirm:hover:not(:disabled) { opacity: .88; }
.btn-confirm:disabled { opacity: .4; cursor: not-allowed; }

/* ── Transitions ── */
.fade-enter-active, .fade-leave-active { transition: opacity var(--transition); }
.fade-enter-from, .fade-leave-to { opacity: 0; }
.fade-leave-active.overlay { pointer-events: none; }
.fade-enter-active .sheet, .fade-leave-active .sheet { transition: transform var(--transition-sheet); }
.fade-enter-from .sheet { transform: translateY(100%); }
.fade-leave-to .sheet { transform: translateY(100%); }

.booking-title { font-size: clamp(21px, 2vw, 27px); margin: 0; }
.hdr-top { flex-wrap: wrap; gap: 8px; }
.hdr-brand-wrap { min-width: min(120px, 42%); }
.date-nav-hint { text-align: left; margin: 2px 0 12px; font-size: 13px; }
.date-nav { gap: 12px; }
.month-label { font-size: 16px; }
.day-strip { padding: 4px 3px 16px; gap: 8px; }
.day-pill { flex-basis: clamp(46px, 6vw, 68px); }
.day-name { font-size: 12px; }
.day-num { font-size: 18px; }
.date-heading { gap: 10px; flex-wrap: wrap; padding: 20px 0 12px; }
.section-label { font-size: 16px; overflow-wrap: anywhere; }
.slot-card {
  gap: 10px;
  min-width: 0;
  flex-wrap: wrap;
  padding: 14px 16px;
  border-radius: 16px;
}
.slot-right { flex-wrap: wrap; max-width: 100%; }
.slot-left { min-width: 0; overflow-wrap: anywhere; }
@media (max-height: 680px) {
  .booking-page .app-header { position: static; }
}
.slot-range { font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
.slot-status { font-size: 13px; }
.available { display: flex; align-items: center; gap: 6px; color: #2c704d; }
.available::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: #459560; }
.book-btn { min-width: 80px; }
@media (max-width: 480px) {
  .hdr-bar:has(.chip-rose) { order: 1; flex-basis: 100%; }
  .day-strip { padding-bottom: 10px; }
  .day-pill { padding-block: 5px; }
  .hdr-top { margin-bottom: 8px; }
  .date-nav-hint { font-size: 12px; }
}
@media (min-width: 600px) {
  .hdr { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; }
  .hdr-top, .day-strip, .strip-hint { grid-column: 1 / -1; }
  .hdr-top { padding-bottom: 12px; border-bottom: 1px solid var(--color-border); }
  .date-nav { grid-area: 2 / 2 / 4 / 3; margin-left: 12px; }
  .date-nav-hint { grid-column: 1; }
}

@media (min-width: 700px) {
  .body {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2) var(--space-4);
    align-items: start;
    padding-bottom: var(--space-5);
  }

  .date-heading,
  .custom-hours-note,
  .msg,
  .empty-state,
  .staff-selector-panel {
    grid-column: 1 / -1;
  }

  .overlay {
    align-items: center;
    justify-content: center;
    padding: var(--space-6);
  }

  .sheet {
    max-width: min(480px, 100%);
    border-radius: var(--radius-sheet);
    margin: 0;
  }

  .fade-enter-from .sheet,
  .fade-leave-to .sheet {
    transform: translateY(12px);
  }
}
</style>
