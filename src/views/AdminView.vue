<script setup>
import { computed, onMounted, onUnmounted, ref, watch, nextTick } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { useShopRoute } from '../composables/useShopRoute'
import { isShopLineChatConfigured, normalizeLineChatUrl } from '../utils/shopLineChat'
import api from '../api/axios'
import { useAuthStore } from '../stores/auth'
import { useShopStore } from '../stores/shop'
import Swal from 'sweetalert2'
import { colorForDate, dayTintStyle, isValidHexColor, optionVisibleOnDate, optionBookableOnDate } from '../utils/nailOptionHelpers'
import AccountMenuDrawer from '../components/AccountMenuDrawer.vue'
import BrandMark from '../components/BrandMark.vue'
import AdminManualPanel from '../components/AdminManualPanel.vue'
import AdminRenewalPanel from '../components/AdminRenewalPanel.vue'
import AdminShopFeaturesPanel from '../components/AdminShopFeaturesPanel.vue'
import AdminBookingPaymentSlips from '../components/AdminBookingPaymentSlips.vue'
import AdminSwitch from '../components/AdminSwitch.vue'
import AdminSaveStatus from '../components/AdminSaveStatus.vue'
import AdminCalendarStatChips from '../components/AdminCalendarStatChips.vue'
import AdminCalendarLocationLegend from '../components/AdminCalendarLocationLegend.vue'
import AdminBookingDaySchedulePanel from '../components/AdminBookingDaySchedulePanel.vue'
import AdminMembershipPanel from '../components/AdminMembershipPanel.vue'
import AdminCouponOffersPanel from '../components/AdminCouponOffersPanel.vue'
import AdminPrizeDrawPanel from '../components/AdminPrizeDrawPanel.vue'
import AdminNailBookingCalendar from '../components/AdminNailBookingCalendar.vue'
import { useAutoSaveField } from '../composables/useAutoSaveField'
import { createSerialQueue } from '../utils/serialQueue'
import { usePushNotifications } from '../composables/usePushNotifications'
import { PUSH_DEVICE_STATUS_EVENT } from '../utils/pushNotifications'
import { isFirebaseConfigured } from '../utils/firebaseConfig'
import { slugifyShopName } from '../utils/shopSlug'

/** Above teleported admin modals (.booking-edit-backdrop z-index 2000) */
const adminSwal = Swal.mixin({
  customClass: {
    container: 'swal-over-app-modal',
  },
})
import { buildBookingSlotSelectOptions, buildMoveBookingSlotSelectOptions, slotTimeLabel, normalizeShopOpenHour, normalizeShopLastBookingHour, normalizeBookingSlotHours, normalizeBookingMinGapMinutes, resolveEffectiveMinGapMinutes, bookingEndHour, formatHmLabel, formatLastBookingOptionLabel, availableStartHoursForDay, availableStartMinutesForHour, maxEndMinutesForDayHourStart, maxEndMinutesForDayHourEdit, toMinutesFromHm, bookingRowToSlot, slotLabel, slotKey, parseSlotKey, formatDurationMinutes, sumOptionDurationMinutes, applyServiceDurationToSlot, bookingShortenFloorMinutes, shortenEndHourOptions, evaluateShortenEnd } from '../utils/bookingSlots'
import { clipThumbnailSrc } from '../utils/clipThumbnail'
import { UI_FIELD_GROUPS } from '../constants/uiSettingsFields'
import { BOOKING_STATUS, BOOKING_STATUS_FILTERS, CALENDAR_PAID_LABEL, bookingStatusLabel } from '../constants/bookingStatus'
import { imageUrlHint } from '../utils/imageUrl'
import { resolveUiImageUrl } from '../utils/resolveUiImageUrl'
import { compressImage } from '../utils/compressChatImage'
import { useUiSettingsStore } from '../stores/uiSettings'
import { useShopFeaturesStore } from '../stores/shopFeatures'
import {
  normalizeBookingOptionsResponse,
  buildBookableCategories,
  optionsForCategory,
  UNCategorized_CATEGORY_ID,
} from '../utils/bookingOptionsResponse'
import { useShopRealtime } from '../composables/useShopRealtime'

const autoSave = useAutoSaveField()
function autoSaveState(key) {
  return autoSave.fields[key] || { status: 'idle', error: '' }
}

const router = useRouter()
const { shopPath, shopSlug } = useShopRoute()
const auth = useAuthStore()
const shopStore = useShopStore()
const uiSettingsStore = useUiSettingsStore()
const shopFeaturesStore = useShopFeaturesStore()
const accountMenuRef = ref(null)
const {
  enabled: pushEnabled,
  configured: pushConfigured,
  needsIosInstall,
  refreshStatus: refreshPushStatus,
} = usePushNotifications()

const showPushOffBanner = computed(() => {
  if (!shopFeaturesStore.outsidePush) return false
  if (pushEnabled.value) return false
  if (pushConfigured.value) return true
  // iOS Safari (ยังไม่ Add to Home) รายงาน supported=false แต่ยังควรเตือนให้ตั้งค่า
  return needsIosInstall.value && isFirebaseConfigured()
})

function openAccountMenuForPushHelp() {
  accountMenuRef.value?.open?.()
}

function onPushDeviceStatusChanged() {
  void refreshPushStatus()
}

async function confirmAdminSave(title, message) {
  const opts = {
    title,
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'ตกลง',
    cancelButtonText: 'ยกเลิก',
  }
  if (typeof message === 'string' && message.includes('<')) {
    opts.html = message
  } else {
    opts.text = message || 'บันทึกการเปลี่ยนแปลงนี้ใช่ไหม'
  }
  const result = await adminSwal.fire(opts)
  return result.isConfirmed
}

function scrollToAdminSection(sectionId, focusSelector) {
  adminLandingPending.value = false
  const settingsKey = settingsSectionById[sectionId]
  if (settingsKey) {
    activeTab.value = 'settings'
    activeSettingsSection.value = settingsKey
    if (!isMobile.value) settingsNavOpen.value = true
    focusAdminSectionEl(sectionId, focusSelector)
    return
  }
  const blocksKey = blocksSectionById[sectionId]
  if (blocksKey) {
    activeTab.value = 'blocks'
    activeBlocksSection.value = blocksKey
    if (blocksKey !== 'day-hours') closeDayHoursDate()
    closeBlockDay()
    if (!isMobile.value) blocksNavOpen.value = true
    focusAdminSectionEl(sectionId, focusSelector)
    return
  }
  nextTick(() => {
    const section = document.getElementById(sectionId)
    if (!section) return
    section.scrollIntoView({ behavior: 'smooth', block: 'start' })
    if (focusSelector) {
      const input = section.querySelector(focusSelector)
      input?.focus({ preventScroll: true })
    }
  })
}

function focusAdminSectionEl(sectionId, focusSelector) {
  nextTick(() => {
    const section = document.getElementById(sectionId)
    if (!section) return
    if (focusSelector) {
      section.querySelector(focusSelector)?.focus({ preventScroll: true })
    }
  })
}

function focusAdminModal(modalId, focusSelector) {
  nextTick(() => {
    requestAnimationFrame(() => {
      const modal = document.getElementById(modalId)
      modal?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if (focusSelector) {
        const el = modal?.querySelector(focusSelector)
        el?.focus({ preventScroll: true })
      }
    })
  })
}

function todayYmd() {
  const n = new Date()
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
}
function todayYm() {
  return todayYmd().slice(0, 7)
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

const date = ref(todayYmd())
const status = ref('')
const bookings = ref([])
const bookingMonth = ref(todayYm())
const bookingQueueStaffId = ref('')
const revenueStaffId = ref('')
const selectedBookingDate = ref('')
const bookingDaySummary = ref({})
const bookingMonthPaidTotal = ref(0)
const bookingMonthUnpaidTotal = ref(0)
const bookingMonthCancelledTotal = ref(0)
const revenueMonth = ref(todayYm())
const revenueDaySummary = ref({})
const revenueMonthTotal = ref(0)
const revenueMonthDepositTotal = ref(0)
const revenueMonthDepositCount = ref(0)
const revenueMonthDoneCount = ref(0)
const revenueMonthMembershipTotal = ref(0)
const revenueMonthMembershipCount = ref(0)
const revenuePrevMonthDepositTotal = ref(0)
const revenuePrevMonthTotal = ref(0)
const revenuePrevMonthMembershipTotal = ref(0)
const revenueDepositChangePct = ref(null)
const revenueTotalChangePct = ref(null)
const revenueMembershipChangePct = ref(null)
const revenuePrevMonthLabel = ref('')
const revenueDepositRate = ref(300)
const revenueLoading = ref(false)
const blockMonth = ref(todayYm())
const selectedBlockDate = ref('')
const blocks = ref([])
const extraHours = ref([])
const extraStart = ref(19)
const extraEnd = ref(21)
const extraNote = ref('')
const blockDate = ref(todayYmd())
const blockType = ref('partial')
const blockStart = ref(10)
const blockEnd = ref(15)
const blockNote = ref('')
const bulkBlockType = ref('partial')
const bulkBlockStart = ref(10)
const bulkBlockEnd = ref(15)
const bulkBlockNote = ref('')
const bulkStartDate = ref(todayYmd())
const bulkDays = ref(7)
const depositAmount = ref(300)
const depositAmountSaved = ref(300)
const depositFullPaymentEnabled = ref(false)
const registerShopPin = ref('')
const registerShopPinSaved = ref('')
const registerShopPinConfigured = ref(false)
const couponDiscountPercent = ref(20)
const couponRequiredPoints = ref(100)
const couponCompletionPoints = ref(10)
const couponDiscountPercentSaved = ref(20)
const couponRequiredPointsSaved = ref(100)
const couponCompletionPointsSaved = ref(10)
const couponManualCompletionPoints = ref(false)
const couponManualCompletionPointsSaved = ref(false)
// The coupon endpoint needs every numeric field on each save; fields share one queue so
// payloads are built in order from what the user committed, never from in-progress drafts.
const couponSaveQueue = createSerialQueue()
const couponCommitted = { discount: null, points: null, completion: null }
const linePushEnabled = ref(false)
const lineCanEditEnabled = ref(false)
const linePushToId = ref('')
const linePushToIdSaved = ref('')
const lineChannelToken = ref('')
const lineChannelSecret = ref('')

const lineBranchShops = computed(() => {
  const shops = [...allShops.value]
  shops.sort((a, b) => {
    if (a.slug === 'default') return -1
    if (b.slug === 'default') return 1
    return String(a.name || '').localeCompare(String(b.name || ''), 'th')
  })
  return shops
})
const lineTokenConfigured = ref(false)
const lineTokenMasked = ref('')
const lineSecretConfigured = ref(false)
const lineSecretMasked = ref('')
const adminSupportLineUrl = ref('')
const showAdminSupportLineBtn = computed(() =>
  isShopLineChatConfigured(adminSupportLineUrl.value)
)

const lineCentralBotEnabled = ref(false)
const lineUsesOwnBot = ref(false)
const lineUseOwnBot = ref(false)
const lineCanEditUseOwnBot = ref(false)
const lineWebhookPath = ref('/api/line/webhook')
const lineBranchToggling = ref('')
const chatNotifyNewBookingEnabled = ref(true)
const chatNotifyUpcomingAdminEnabled = ref(true)
const chatNotifyUpcomingCustomerEnabled = ref(true)
const chatNotifyUpcomingMinutes = ref(30)
const chatNotifyUpcomingMinutesSaved = ref(30)
const chatNotifyCancelAdminEnabled = ref(true)
const chatNotifyCancelCustomerEnabled = ref(true)
const chatNotifyPaidAdminEnabled = ref(false)
const chatNotifyPaidCustomerEnabled = ref(true)
const chatNotifySlipAdminEnabled = ref(true)
const lineCustomerBotEnabled = ref(true)
const lineCustomerBotTemplates = ref({})
const lineCustomerBotDefaultTemplates = ref({})
const lineCustomerBotTemplateMeta = ref([])
const lineCustomerBotCommandGroups = ref([])
const lineCustomerBotTriggers = ref({ book: 'จอง', slots: 'คิวว่าง', services: 'บริการ' })
const lineCustomerBotDefaultTriggers = ref({ book: 'จอง', slots: 'คิวว่าง', services: 'บริการ' })
const lineCustomerBotSavedTriggers = ref({ book: 'จอง', slots: 'คิวว่าง', services: 'บริการ' })
const lineCustomerBotActiveCommand = ref('book')
const lineCustomerBotPreviewKey = ref('booking_start')

const lineCustomerBotCommandGroupsResolved = computed(() => {
  const metaByKey = new Map(lineCustomerBotTemplateMeta.value.map((m) => [m.key, m]))
  const groups = lineCustomerBotCommandGroups.value.length
    ? lineCustomerBotCommandGroups.value
    : []
  return groups.map((g) => {
    const items = (g.keys || []).map((key) => metaByKey.get(key)).filter(Boolean)
    return { ...g, items, keys: items.map((m) => m.key) }
  })
})

const lineCustomerBotActiveCommandGroup = computed(() =>
  lineCustomerBotCommandGroupsResolved.value.find((g) => g.id === lineCustomerBotActiveCommand.value)
  || lineCustomerBotCommandGroupsResolved.value[0]
  || null
)

const lineCustomerBotActiveFields = computed(() => lineCustomerBotActiveCommandGroup.value?.items || [])
const lineCustomerBotActiveTriggerKey = computed(() => lineCustomerBotActiveCommandGroup.value?.triggerKey || null)
const lineCustomerBotActiveFieldsCustomized = computed(() =>
  lineCustomerBotActiveFields.value.some((meta) => lineCustomerBotFieldCustomized(meta.key))
)
const lineCustomerBotPreviewOpen = ref(false)

const LINE_CUSTOMER_BOT_TAB_ICONS = {
  book: 'ti-calendar-plus',
  slots: 'ti-clock',
  services: 'ti-list-details',
  phone: 'ti-phone',
  staff: 'ti-users',
}

const LINE_CUSTOMER_BOT_AUTO_LIST_NOTES = {
  phone_list_header: 'ระบบใส่รายการคิวที่รออยู่ (วันเวลา ร้าน สถานะ) ต่อท้ายให้เอง',
  slots_available_title: 'ระบบใส่รายการคิวว่างต่อท้ายให้เอง',
  services_menu_title: 'ระบบใส่รายการบริการ (ราคา เวลา) ต่อท้ายให้เอง',
}

const lineCustomerBotPreviewAutoText = computed(() => {
  const key = lineCustomerBotPreviewKey.value
  const shop = shopStore.shopName || shopSlug.value || 'ชื่อร้าน'
  if (key === 'phone_list_header') {
    return `📅 วันที่ 10:00–12:00\n📍 ${shop}\n📋 รอชำระเงิน\n\n📅 วันที่ 14:00–16:00\n📍 ${shop}\n📋 รอให้บริการ`
  }
  if (key === 'slots_available_title') {
    return '1) วันที่ 10:00 – 12:00\n2) วันที่ 13:00 – 15:00'
  }
  if (key === 'services_menu_title') {
    return '• ชื่อบริการ\n  ฿ราคา · 1 ชม.\n\n• ชื่อบริการ\n  ฿ราคา · 30 นาที'
  }
  return ''
})

const lineCustomerBotPreviewCustomerText = computed(() => {
  const key = lineCustomerBotPreviewKey.value
  const t = lineCustomerBotTriggers.value
  if (key === 'booking_ask_phone') return 'ชื่อผู้จอง'
  if (key === 'booking_cancelled') return 'ยกเลิก'
  if (key.startsWith('payment_')) return '1'
  if (key.startsWith('phone_')) return '08x-xxx-xxxx'
  if (key === 'notify_link_success') return shopSlug.value || 'slug'
  if (key.startsWith('services_')) return t.services || 'บริการ'
  if (key === 'slots_available_title') return t.slots || 'คิวว่าง'
  return t.book || 'จอง'
})

const lineCustomerBotPreviewSample = computed(() => {
  const key = lineCustomerBotPreviewKey.value
  const raw = lineCustomerBotTemplates.value[key] ?? ''
  const shop = shopStore.shopName || shopSlug.value || 'ชื่อร้าน'
  return String(raw)
    .replace(/\{shop\}/g, shop)
    .replace(/\{slug\}/g, shopSlug.value || 'slug')
    .replace(/\{pushToId\}/g, 'Uxxxxxxxx')
    .replace(/\{linkNote\}/g, 'เมื่อลูกค้าจองคิว จะแจ้งเตือนที่นี่อัตโนมัติ')
})
const lineEffectiveUsesOwnBot = computed(() =>
  lineUsesOwnBot.value || (lineCanEditUseOwnBot.value && lineUseOwnBot.value)
)
const lineApiBase = computed(() =>
  (import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000').replace(/\/$/, '')
)
const lineCentralWebhookUrl = computed(() => `${lineApiBase.value}/api/line/webhook`)
const lineWebhookUrlHint = computed(() => {
  const base = lineApiBase.value
  if (lineEffectiveUsesOwnBot.value && shopSlug.value) {
    return `${base}/api/line/webhook/${shopSlug.value}`
  }
  return `${base}${lineWebhookPath.value}`
})
const activeLineWebhookCopyUrl = computed(() =>
  lineEffectiveUsesOwnBot.value ? lineWebhookUrlHint.value : lineCentralWebhookUrl.value
)
const isSuperAdmin = computed(() => auth.isSuperAdmin)
/** สาขาหลัก — ปฏิทินคิวรวมเปิด/ปิดวัน + เวลาจองในหน้าเดียว */
const isMainShop = computed(() => shopSlug.value === 'default')
const canManageShopAdmins = computed(() => isSuperAdmin.value || shopSlug.value !== 'default')
const staffAddBtnLabel = computed(() => {
  const label = uiSettingsStore.get('ui_admin_add_staff_btn', 'เพิ่มแอดมิน')
  return label === 'เพิ่มช่าง' ? 'เพิ่มแอดมิน' : label
})
const unpaidAutoCancelEnabled = ref(true)
const unpaidExpireHours = ref(24)
// Last values the server confirmed. The endpoint needs both fields on every save.
const unpaidAutoCancelEnabledSaved = ref(true)
const unpaidExpireHoursSaved = ref(24)
// Switch and hours share one endpoint; saves must not overlap or an older payload can land last.
const unpaidSaveQueue = createSerialQueue()
// Hours value from the latest blur/Enter that passed validation; text still being typed is never sent.
let unpaidHoursCommitted = null
const settingToggleSaving = ref('')
const useCouponCode = ref('')
const nailOptions = ref([])
const nailOptionsLoaded = ref(false)

// ─── Staff (ช่าง) admin state ─────────────────────────────────
const adminStaffList = ref([])
const staffLoading = ref(false)
const staffFormVisible = ref(false)
const staffEditTarget = ref(null) // null = add, object = edit
const staffFormName = ref('')
const staffFormOptionIds = ref([])
const staffFormActive = ref(true)
const staffFormDefault = ref(false)
const staffFormError = ref('')
const staffSaving = ref(false)
const staffDeleteConfirm = ref(null)

async function loadAdminStaff() {
  staffLoading.value = true
  try {
    const { data } = await api.get('/api/admin/staff')
    adminStaffList.value = Array.isArray(data) ? data : []
  } catch { /* ignore */ } finally {
    staffLoading.value = false
  }
}
function openStaffForm(target = null) {
  staffEditTarget.value = target
  staffFormName.value = target ? target.name : ''
  staffFormOptionIds.value = target ? [...(target.nailoptions?.map(o => o.id) || [])] : []
  staffFormActive.value = target ? target.is_active : true
  staffFormDefault.value = target ? Boolean(target.is_default) : false
  staffFormError.value = ''
  staffFormVisible.value = true
}
function closeStaffForm() { staffFormVisible.value = false; staffEditTarget.value = null }
async function saveStaffForm() {
  staffFormError.value = ''
  if (!staffFormName.value.trim()) {
    staffFormError.value = 'กรุณาระบุชื่อช่าง'
    return
  }
  if (!staffFormOptionIds.value.length) {
    staffFormError.value = 'กรุณาเลือกบริการอย่างน้อย 1 รายการ'
    return
  }
  staffSaving.value = true
  try {
    const payload = {
      name: staffFormName.value.trim(),
      nailoption_ids: staffFormOptionIds.value,
      is_active: staffFormActive.value,
      is_default: staffFormDefault.value,
    }
    if (staffEditTarget.value) {
      await api.patch(`/api/admin/staff/${staffEditTarget.value.id}`, payload)
    } else {
      await api.post('/api/admin/staff', payload)
    }
    await loadAdminStaff()
    closeStaffForm()
  } catch (err) {
    const msg = err?.response?.data?.error || 'บันทึกไม่สำเร็จ'
    await Swal.fire({ title: 'บันทึกไม่สำเร็จ', text: msg, icon: 'error' })
  } finally {
    staffSaving.value = false
  }
}
async function deleteStaff(staffItem) {
  const confirm = await Swal.fire({
    title: 'ลบช่างนี้?',
    text: `"${staffItem.name}" จะถูกลบออก`,
    icon: 'warning', showCancelButton: true,
    confirmButtonText: 'ลบ', cancelButtonText: 'ยกเลิก',
    confirmButtonColor: '#e53935',
  })
  if (!confirm.isConfirmed) return
  try {
    await api.delete(`/api/admin/staff/${staffItem.id}`)
    await loadAdminStaff()
  } catch (err) {
    const msg = err?.response?.data?.error || 'ลบไม่สำเร็จ'
    await Swal.fire({ title: 'ลบไม่สำเร็จ', text: msg, icon: 'error' })
  }
}
function toggleStaffOptionId(id) {
  staffFormError.value = ''
  const idx = staffFormOptionIds.value.indexOf(id)
  if (idx >= 0) staffFormOptionIds.value.splice(idx, 1)
  else staffFormOptionIds.value.push(id)
}

function isStaffOptionExpired(opt) {
  const to = formatDateKey(opt?.show_to_date)
  return Boolean(to && to < todayYmd())
}

/** บริการให้เลือกผูกช่าง — ตัดที่หมดอายุแล้ว ยกเว้นที่เลือกค้างไว้แล้ว */
const staffFormOptions = computed(() => {
  const selected = new Set(staffFormOptionIds.value)
  return nailOptions.value.filter((opt) => {
    if (opt.is_required) return false
    if (selected.has(opt.id)) return true
    if (opt.is_active === false) return false
    if (isStaffOptionExpired(opt)) return false
    return true
  })
})
// ──────────────────────────────────────────────────────────────
const serviceMonth = ref(todayYm())
const selectedServiceDate = ref('')
const showEveryDayForm = ref(false)
const showMonthForm = ref(false)
const serviceWeekdays = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']
const serviceThMonths = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม']
const optionColorPresets = [
  { label: 'Rose Gold', value: '#C4847A' },
  { label: 'เขียว', value: '#5B8C6A' },
  { label: 'ฟ้าตุ่น', value: '#6B8FA3' },
  { label: 'ทองอ่อน', value: '#D4AF7A' },
]
const serviceLocations = ref([])
const serviceCategories = ref([])
const showCategoryPanel = ref(false)
const categoryForm = ref({
  id: null,
  name: '',
  description: '',
  is_active: true,
  sort_order: 0,
})
const showcaseClips = ref([])
const showcaseThumbFailed = ref(new Set())
const clipForm = ref({
  id: null,
  tiktok_url: '',
  title: '',
  is_active: true,
})
const locationForm = ref({
  id: null,
  name: '',
  color: '#C4847A',
  description: '',
  map_url: '',
  is_active: true,
  sort_order: 0,
})
const optionForm = ref({
  id: null,
  option_name: '',
  description: '',
  price: 0,
  duration_min: 60,
  is_active: true,
  is_required: false,
  color: '#C4847A',
  show_from_date: '',
  show_to_date: '',
  category_id: '',
})
const optionFormUseColor = ref(false)
const loading = ref(false)
const message = ref('')
const errorMessage = ref('')
const adminToastSuccess = ref('')
const adminToastError = ref('')
let adminToastTimer = 0

function dismissAdminError() {
  adminToastError.value = ''
  errorMessage.value = ''
}

function showAdminToast(type, text) {
  if (!text) return
  if (type === 'error') {
    adminToastError.value = text
    return
  }
  if (adminToastTimer) clearTimeout(adminToastTimer)
  adminToastSuccess.value = text
  adminToastTimer = window.setTimeout(() => {
    adminToastSuccess.value = ''
    message.value = ''
    adminToastTimer = 0
  }, 3000)
}

watch(message, (val) => {
  if (val) showAdminToast('success', val)
})
watch(errorMessage, (val) => {
  if (val) showAdminToast('error', val)
})
const activeTab = ref('bookings')
const adminLandingPending = ref(true)
const adminNavRef = ref(null)
const adminNavOverflow = ref({ left: false, right: false })

function updateAdminNavOverflow() {
  const el = adminNavRef.value
  if (!el) {
    adminNavOverflow.value = { left: false, right: false }
    return
  }
  adminNavOverflow.value = {
    left: el.scrollLeft > 4,
    right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
  }
}

function scrollActiveAdminTabIntoView({ smooth = true } = {}) {
  nextTick(() => {
    const nav = adminNavRef.value
    const btn = nav?.querySelector('.admin-nav-item.active')
    if (!nav || !btn) {
      updateAdminNavOverflow()
      return
    }
    const navRect = nav.getBoundingClientRect()
    const btnRect = btn.getBoundingClientRect()
    const left = nav.scrollLeft + (btnRect.left - navRect.left) - (nav.clientWidth - btnRect.width) / 2
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    nav.scrollTo({ left: Math.max(0, left), behavior: smooth && !reduceMotion ? 'smooth' : 'auto' })
    updateAdminNavOverflow()
  })
}

const bookingEditOpen = ref(false)
const bookingEditItem = ref(null)
const bookingEditTotal = ref('')
const bookingEditOptions = ref([])
const bookingEditSelectedIds = ref([])
const bookingEditLoading = ref(false)
const bookingEditSaving = ref(false)
const bookingEditError = ref('')
const bookingEditUserId = ref('')
const bookingEditUserQuery = ref('')
const bookingEditOriginalSlotKey = ref('')
const bookingEditOriginalDate = ref('')
const bookingEditMoveToSlotKey = ref('')
const bookingEditShortenOn = ref(false)
const bookingEditShortenEndH = ref(0)
const bookingEditShortenEndM = ref(0)
const bookingEditDate = ref('')
const bookingRestoreStatus = ref('')
const bookingRestoreConflictHint = ref('')
const bookingEditExtraHours = ref([])
const bookingEditDayHours = ref([])
const bookingEditDayClosed = ref(false)
const bookingEditSlotBookings = ref([])
const bookingEditSlotBlocks = ref([])

const bookingAddOpen = ref(false)
const bookingAddUserId = ref('')
const bookingAddUserQuery = ref('')
const bookingAddStaffId = ref('')
const bookingAddSlotKey = ref('')
const bookingAddStatus = ref('pending')
const bookingAddTotal = ref('')
const bookingAddCompletionPoints = ref(0)
const bookingAddOptions = ref([])
const bookingAddSelectedIds = ref([])
const bookingAddLoading = ref(false)
const bookingAddSaving = ref(false)
const bookingAddError = ref('')
const bookingAddExtraHours = ref([])
const bookingAddDayHours = ref([])
const bookingAddDayClosed = ref(false)
const bookingAddSlotBookings = ref([])
const bookingAddSlotBlocks = ref([])
const bookingAddCategories = ref([])
const bookingAddSelectedCategoryId = ref('')
const bookingEditCategories = ref([])
const bookingEditSelectedCategoryId = ref('')

function bookableOptionsOnDate(options, dateIso) {
  return options.filter((opt) => optionBookableOnDate(opt, dateIso))
}

function syncCategorySelection(categories, options, dateIso, selectedRef, selectedIds = []) {
  const bookable = bookableOptionsOnDate(options, dateIso)
  const cats = buildBookableCategories(categories, bookable)
  if (!cats.length) {
    selectedRef.value = ''
    return
  }
  const optionalSelected = bookable.filter(
    (opt) => !opt.is_required && selectedIds.includes(String(opt.id))
  )
  if (optionalSelected.length) {
    const catId = optionalSelected[0].category_id || UNCategorized_CATEGORY_ID
    if (cats.some((cat) => cat.id === catId)) {
      selectedRef.value = catId
      return
    }
  }
  if (!cats.some((cat) => cat.id === selectedRef.value)) {
    selectedRef.value = cats[0].id
  }
}

const bookingEditOrphaned = computed(() => {
  if (!bookingEditItem.value) return []
  const availableIds = new Set(bookingEditOptions.value.map((o) => String(o.id)))
  return (bookingEditItem.value.nail_options || []).filter((o) => !availableIds.has(String(o.id)))
})

const bookingAddDate = computed(() => selectedBookingDate.value || '')

const bookingAddStaffList = computed(() =>
  (adminStaffList.value || []).filter((staff) => staff.is_active !== false)
)
const bookingAddHasStaff = computed(() => shopFeaturesStore.staffEnabled && bookingAddStaffList.value.length > 0)
const bookingAddStaffOptionIds = computed(() => {
  if (!bookingAddHasStaff.value || !bookingAddStaffId.value) return null
  const staff = bookingAddStaffList.value.find((item) => item.id === bookingAddStaffId.value)
  if (!staff) return null
  return new Set((staff.nailoptions || []).map((opt) => String(opt.id)))
})
const bookingAddBookingsForSlot = computed(() => {
  const rows = bookingAddSlotBookings.value || []
  if (!bookingAddStaffId.value) return rows
  return rows.filter((row) => row.staff_id === bookingAddStaffId.value)
})

const bookingAddHourOptions = computed(() => {
  if (bookingAddDayClosed.value) return []
  if (bookingAddHasStaff.value && !bookingAddStaffId.value) return []
  return buildBookingSlotSelectOptions({
    openHour: shopOpenHour.value,
    lastBookingHour: shopLastBookingHour.value,
    extras: bookingAddExtraHours.value,
    dayWindows: bookingAddDayHours.value,
    blocks: bookingAddSlotBlocks.value,
    bookings: bookingAddBookingsForSlot.value,
    displayMode: bookingDisplayMode.value,
    slotHours: bookingSlotHours.value,
    extendByServices: extendBookingByServices.value,
    minGapMinutes: effectiveMinGapMinutes.value,
  })
})

function bookingAddVisibleOptions() {
  const bookable = bookableOptionsOnDate(bookingAddOptions.value, bookingAddDate.value)
  const allowed = bookingAddStaffOptionIds.value
  if (!allowed) return bookable
  return bookable.filter((opt) => opt.is_required || allowed.has(String(opt.id)))
}

const bookingAddBookableCategories = computed(() =>
  buildBookableCategories(
    bookingAddCategories.value,
    bookingAddVisibleOptions()
  )
)

const bookingAddRequiredOptions = computed(() =>
  bookingAddVisibleOptions().filter((opt) => opt.is_required)
)

const bookingAddCategoryOptions = computed(() => {
  if (bookingAddHasStaff.value && !bookingAddStaffId.value) return []
  const bookable = bookingAddVisibleOptions()
  if (!bookingAddBookableCategories.value.length) {
    return bookable.filter((opt) => !opt.is_required)
  }
  if (!bookingAddSelectedCategoryId.value) return []
  return optionsForCategory(bookable, bookingAddSelectedCategoryId.value)
})

const bookingEditBookableCategories = computed(() =>
  buildBookableCategories(
    bookingEditCategories.value,
    bookableOptionsOnDate(bookingEditOptions.value, bookingEditDate.value)
  )
)

const bookingEditRequiredOptions = computed(() =>
  bookableOptionsOnDate(bookingEditOptions.value, bookingEditDate.value).filter((opt) => opt.is_required)
)

const bookingEditCategoryOptions = computed(() => {
  const bookable = bookableOptionsOnDate(bookingEditOptions.value, bookingEditDate.value)
  if (!bookingEditBookableCategories.value.length) {
    return bookable.filter((opt) => !opt.is_required)
  }
  if (!bookingEditSelectedCategoryId.value) return []
  return optionsForCategory(bookable, bookingEditSelectedCategoryId.value)
})

const bookingEditBookingsForSlot = computed(() => {
  const rows = bookingEditSlotBookings.value || []
  const staffId = bookingEditItem.value?.staff_id
  if (!staffId) return rows
  return rows.filter((row) => row.staff_id === staffId)
})

const bookingEditHourOptions = computed(() => {
  if (bookingEditDayClosed.value) return []
  const sameDay = bookingEditDate.value === bookingEditOriginalDate.value
  return buildMoveBookingSlotSelectOptions({
    openHour: shopOpenHour.value,
    lastBookingHour: shopLastBookingHour.value,
    extras: bookingEditExtraHours.value,
    dayWindows: bookingEditDayHours.value,
    blocks: bookingEditSlotBlocks.value,
    bookings: bookingEditBookingsForSlot.value,
    displayMode: bookingDisplayMode.value,
    slotHours: bookingSlotHours.value,
    extendByServices: extendBookingByServices.value,
    minGapMinutes: effectiveMinGapMinutes.value,
  }, {
    movingBookingId: bookingEditItem.value?.id ?? null,
    excludeSlotKey: sameDay ? bookingEditOriginalSlotKey.value : null,
  })
})

const isBookingRestoreMode = computed(() => Boolean(bookingRestoreStatus.value))

const bookingEditCurrentHourLabel = computed(() => {
  if (!bookingEditItem.value) return '-'
  return slotLabel(bookingRowToSlot(bookingEditItem.value, bookingSlotHours.value))
})

const bookingEditSelectedSlot = computed(() => {
  const key = bookingEditMoveToSlotKey.value || bookingEditOriginalSlotKey.value
  return key ? parseSlotKey(key) : null
})

const bookingEditSelectedTotalMinutes = computed(() =>
  sumOptionDurationMinutes(bookingEditOptions.value, bookingEditSelectedIds.value)
)

const bookingEditPredictedSlot = computed(() => {
  const choice = bookingEditShortenChoice.value
  if (choice?.ok) return choice.slot
  const base = bookingEditSelectedSlot.value
  if (!base) return null
  if (!extendBookingByServices.value) return base
  return applyServiceDurationToSlot(
    base,
    bookingEditSelectedTotalMinutes.value,
    bookingSlotHours.value
  ) || base
})

const bookingEditPredictedEndLabel = computed(() => {
  const slot = bookingEditPredictedSlot.value
  return slot ? slotLabel(slot) : ''
})

const bookingEditServiceDurationLabel = computed(() =>
  formatDurationMinutes(bookingEditSelectedTotalMinutes.value)
)

const bookingEditShortenContext = computed(() => {
  if (isBookingRestoreMode.value) return null
  if (bookingEditMoveToSlotKey.value) return { blocked: 'ย้ายเวลากับย่อเวลาทำพร้อมกันไม่ได้ ให้คงเวลาเดิมไว้ก่อน' }
  if (bookingEditDate.value !== bookingEditOriginalDate.value) {
    return { blocked: 'ย่อเวลาใช้ได้เมื่อไม่เปลี่ยนวัน' }
  }
  const slot = parseSlotKey(bookingEditOriginalSlotKey.value)
  if (!slot) return null
  const startM = toMinutesFromHm(slot.startHour, slot.startMinute ?? 0)
  const currentEndM = toMinutesFromHm(slot.endHour, slot.endMinute ?? 0)
  const floor = bookingShortenFloorMinutes(
    extendBookingByServices.value,
    bookingEditSelectedTotalMinutes.value
  )
  const hours = shortenEndHourOptions(startM, currentEndM, floor)
  const serviceMinutes = bookingEditSelectedTotalMinutes.value
  const minEndM = startM + floor
  const minLabel = formatHmLabel(Math.floor(minEndM / 60), minEndM % 60)
  let hint = ''
  if (!hours.length) {
    if (extendBookingByServices.value && serviceMinutes > 0 && floor >= currentEndM - startM) {
      hint = `ย่อไม่ได้ คิวต้องยาวอย่างน้อย ${formatDurationMinutes(floor)} ตามเวลารวมบริการ`
    }
  } else if (extendBookingByServices.value && serviceMinutes > 0) {
    hint = `ย่อได้สั้นสุด ${minLabel} (${formatDurationMinutes(floor)} ตามเวลารวมบริการ) พิมพ์นาทีได้เอง`
  } else {
    hint = `ย่อได้สั้นสุด ${minLabel} พิมพ์นาทีได้เอง`
  }
  return { hours, hint, floor, startM, currentEndM, minEndM }
})

const bookingEditShortenChoice = computed(() => {
  const ctx = bookingEditShortenContext.value
  if (!bookingEditShortenOn.value || !ctx || ctx.blocked || !ctx.hours?.length) return null
  return evaluateShortenEnd({
    startM: ctx.startM,
    currentEndM: ctx.currentEndM,
    endHour: bookingEditShortenEndH.value,
    endMinute: bookingEditShortenEndM.value,
    minDurationMinutes: ctx.floor,
  })
})

const bookingEditShortenHint = computed(() => {
  const ctx = bookingEditShortenContext.value
  if (!ctx) return ''
  if (ctx.blocked) return ctx.blocked
  if (bookingEditShortenChoice.value?.error) return bookingEditShortenChoice.value.error
  if (bookingEditShortenChoice.value?.ok) return `จะย่อเป็น ${bookingEditShortenChoice.value.label}`
  return ctx.hint || ''
})
const canChooseBookingShorten = computed(() => (bookingEditShortenContext.value?.hours || []).length > 0)

function primeBookingShortenFields() {
  const ctx = bookingEditShortenContext.value
  if (!ctx?.hours?.length) return
  const endM = Math.max(ctx.minEndM, ctx.currentEndM - 1)
  bookingEditShortenEndH.value = Math.floor(endM / 60)
  bookingEditShortenEndM.value = endM % 60
}

function onBookingShortenToggle() {
  bookingEditError.value = ''
  if (bookingEditShortenOn.value) primeBookingShortenFields()
}

const bookingAddSelectedSlot = computed(() => {
  const key = bookingAddSlotKey.value
  return key ? parseSlotKey(key) : null
})

const bookingAddSelectedTotalMinutes = computed(() =>
  sumOptionDurationMinutes(bookingAddOptions.value, bookingAddSelectedIds.value)
)

const bookingAddPredictedSlot = computed(() => {
  const base = bookingAddSelectedSlot.value
  if (!base) return null
  if (!extendBookingByServices.value) return base
  return applyServiceDurationToSlot(
    base,
    bookingAddSelectedTotalMinutes.value,
    bookingSlotHours.value
  ) || base
})

const bookingAddPredictedEndLabel = computed(() => {
  const slot = bookingAddPredictedSlot.value
  return slot ? slotLabel(slot) : ''
})

const bookingAddServiceDurationLabel = computed(() =>
  formatDurationMinutes(bookingAddSelectedTotalMinutes.value)
)

function formatBookingOptionDuration(opt) {
  const mins = Number(opt?.duration_min)
  if (!Number.isFinite(mins) || mins <= 0) return ''
  return formatDurationMinutes(mins)
}

const BOOKING_USER_SEARCH_LIMIT = 50
const bookingAddUserResults = ref([])
const bookingEditUserResults = ref([])
const bookingAddUserSearching = ref(false)
const bookingEditUserSearching = ref(false)
const bookingUserCache = new Map()
const bookingUserSearchSeq = { add: 0, edit: 0 }
const bookingUserSearchTimers = { add: null, edit: null }

function withSelectedUser(list, selectedId) {
  if (!selectedId || list.some((u) => String(u.id) === String(selectedId))) return list
  const selected = bookingUserCache.get(String(selectedId))
  return selected ? [selected, ...list] : list
}

const bookingAddUsers = computed(() => withSelectedUser(bookingAddUserResults.value, bookingAddUserId.value))
const bookingEditUsers = computed(() => withSelectedUser(bookingEditUserResults.value, bookingEditUserId.value))

async function searchBookingUsers(target) {
  const queryRef = target === 'add' ? bookingAddUserQuery : bookingEditUserQuery
  const resultsRef = target === 'add' ? bookingAddUserResults : bookingEditUserResults
  const loadingRef = target === 'add' ? bookingAddUserSearching : bookingEditUserSearching
  const seq = ++bookingUserSearchSeq[target]
  const q = queryRef.value.trim()
  const params = { limit: BOOKING_USER_SEARCH_LIMIT, offset: 0, lookup: 'booking' }
  if (q) params.q = q
  loadingRef.value = true
  try {
    const { data } = await api.get('/api/admin/users', { params })
    if (seq !== bookingUserSearchSeq[target]) return
    const rows = Array.isArray(data?.users) ? data.users : (Array.isArray(data) ? data : [])
    for (const u of rows) bookingUserCache.set(String(u.id), u)
    resultsRef.value = rows
  } catch (err) {
    if (seq !== bookingUserSearchSeq[target]) return
    const message = err?.response?.data?.error || 'ค้นหาลูกค้าไม่สำเร็จ'
    if (target === 'add') bookingAddError.value = message
    else bookingEditError.value = message
  } finally {
    if (seq === bookingUserSearchSeq[target]) loadingRef.value = false
  }
}

function bookingUserOptionLabel(u) {
  const contact = u?.provider === 'phone' && u?.provider_id
    ? u.provider_id
    : String(u?.email || '').replace(/@phone\.local$/i, '')
  return contact ? `${u?.name || '-'} (${contact})` : (u?.name || '-')
}

function queueBookingUserSearch(target) {
  clearTimeout(bookingUserSearchTimers[target])
  bookingUserSearchTimers[target] = setTimeout(() => searchBookingUsers(target), 300)
}

const adminTabs = [
  { key: 'bookings', label: 'จัดการคิว', icon: 'ti-calendar' },
  { key: 'calendar', label: 'ปฏิทินจอง', icon: 'ti-layout-board' },
  { key: 'revenue', label: 'สรุปยอด', icon: 'ti-report-money' },
  { key: 'services', label: 'บริการ', icon: 'ti-list-check' },
  { key: 'staff', label: 'ช่าง', icon: 'ti-users' },
  { key: 'membership', label: 'เมมเบอร์', icon: 'ti-id' },
  { key: 'prizes', label: 'สุ่มรางวัล', icon: 'ti-gift' },
  { key: 'settings', label: 'ตั้งค่า', icon: 'ti-settings' },
  { key: 'ui', label: 'UI', icon: 'ti-palette' },
  { key: 'blocks', label: 'เวลา', icon: 'ti-calendar-off' },
  { key: 'reviews', label: 'รีวิว', icon: 'ti-star' },
  { key: 'renewal', label: 'ต่ออายุ', icon: 'ti-refresh' },
  { key: 'manual', label: 'คู่มือ', icon: 'ti-book-2' },
  { key: 'users', label: 'ผู้ใช้', icon: 'ti-users' },
  { key: 'features', label: 'ฟังก์ชัน', icon: 'ti-toggle-left', superAdminOnly: true },
]

const showRenewalTab = computed(
  () => shopSlug.value !== 'default' || (isSuperAdmin.value && shopSlug.value === 'default')
)

const visibleAdminTabs = computed(() => {
  const visible = adminTabs.filter((tab) => {
    if (tab.superAdminOnly && !(isSuperAdmin.value && shopSlug.value === 'default')) {
      return false
    }
    if (tab.mainShopOnly && !isMainShop.value) return false
    if (tab.key === 'renewal' && !showRenewalTab.value) return false
    if (tab.key === 'features') return isSuperAdmin.value && shopSlug.value === 'default'
    if (tab.key === 'staff' && !shopFeaturesStore.staffEnabled) return false
    if (tab.key === 'membership' && !shopFeaturesStore.membershipEnabled) return false
    if (tab.key === 'prizes' && !shopFeaturesStore.prizeDrawEnabled) return false
    return shopFeaturesStore.tabEnabled(tab.key)
  })
  const rank = new Map((shopFeaturesStore.adminTabOrder || []).map((key, index) => [key, index]))
  return visible
    .map((tab, index) => ({ tab, index }))
    .sort((a, b) => {
      const ai = rank.has(a.tab.key) ? rank.get(a.tab.key) : 1000 + a.index
      const bi = rank.has(b.tab.key) ? rank.get(b.tab.key) : 1000 + b.index
      return ai - bi
    })
    .map((entry) => entry.tab)
})

const nailCalendarRef = ref(null)

async function onNailCalendarAddBooking({ date, staffId, startHour } = {}) {
  if (!date) return
  selectedBookingDate.value = date
  nailCalendarRef.value?.closeDrawer?.()
  await openBookingAdd()
  if (staffId) {
    bookingAddStaffId.value = staffId
    await onBookingAddStaffChange()
  }
  if (startHour != null && Number.isFinite(Number(startHour))) {
    const hour = Number(startHour)
    const match = bookingAddHourOptions.value.find((opt) => {
      const slot = parseSlotKey(opt.key)
      return slot && Number(slot.startHour) === hour
    }) || bookingAddHourOptions.value.find((opt) => {
      const slot = parseSlotKey(opt.key)
      return slot && Number(slot.startHour) === hour - 1
    })
    if (match) bookingAddSlotKey.value = match.key
  }
}

function onNailCalendarEditBooking(item) {
  nailCalendarRef.value?.closeDrawer?.()
  editBooking(item)
}

async function onNailCalendarCompleteBooking(item) {
  nailCalendarRef.value?.closeDrawer?.()
  await markDone(item)
  await nailCalendarRef.value?.reload?.()
}

async function onNailCalendarConfirmPayment(id) {
  nailCalendarRef.value?.closeDrawer?.()
  await confirmPayment(id)
  await nailCalendarRef.value?.reload?.()
}

async function onNailCalendarCancelUnpaid(id) {
  nailCalendarRef.value?.closeDrawer?.()
  await cancelUnpaid(id)
  await nailCalendarRef.value?.reload?.()
}

async function onNailCalendarCancelPaid(id) {
  nailCalendarRef.value?.closeDrawer?.()
  await cancelPaid(id)
  await nailCalendarRef.value?.reload?.()
}

async function onNailCalendarRestoreBooking(item) {
  nailCalendarRef.value?.closeDrawer?.()
  await restoreBooking(item)
  await nailCalendarRef.value?.reload?.()
}

async function onNailCalendarDeleteBooking(id) {
  nailCalendarRef.value?.closeDrawer?.()
  await deleteBooking(id)
  await nailCalendarRef.value?.reload?.()
}

async function onNailCalendarChanged() {
  // calendar component already reloaded itself on move/block; refresh queue-month chips only
  await loadBookingCalendarSummary()
}

const settingsSections = [
  { key: 'deposit', id: 'settings-deposit', label: 'มัดจำ', icon: 'ti-cash' },
  { key: 'coupon', id: 'settings-coupon', label: 'คูปองแลกแต้ม', icon: 'ti-ticket' },
  { key: 'line', id: 'settings-line', label: 'LINE แจ้งเตือน', icon: 'ti-brand-line' },
  { key: 'chat-notify', id: 'settings-chat-notify', label: 'แจ้งเตือนในแอป', icon: 'ti-bell' },
  { key: 'unpaid', id: 'settings-unpaid', label: 'ยกเลิกอัตโนมัติ', icon: 'ti-clock-pause' },
  { key: 'shops', id: 'settings-shops', label: 'ร้าน / สาขา', icon: 'ti-building-store' },
  { key: 'register-pin', id: 'settings-register-pin', label: 'รหัสสร้างร้านค้า', icon: 'ti-lock', superAdminOnly: true },
  { key: 'locations', id: 'settings-locations', label: 'สถานที่', icon: 'ti-map-pin' },
  { key: 'use-coupon', id: 'settings-use-coupon', label: 'ใช้คูปอง', icon: 'ti-scan' },
]

const settingsSectionById = Object.fromEntries(
  settingsSections.map((s) => [s.id, s.key])
)

const visibleSettingsSections = computed(() =>
  settingsSections.filter((section) => {
    if (section.superAdminOnly && !(isSuperAdmin.value && shopSlug.value === 'default')) {
      return false
    }
    // Super admin on default must always see LINE — branch toggles live here.
    if (section.key === 'line' && isSuperAdmin.value && shopSlug.value === 'default') {
      return true
    }
    if (!shopFeaturesStore.settingsSectionEnabled(section.key)) return false
    if (section.key === 'line') {
      return linePushEnabled.value
    }
    return true
  })
)

const activeSettingsSection = ref('deposit')
const activeUiSection = ref(0)
const settingsNavOpen = ref(false)
const uiNavOpen = ref(false)
const blocksSections = [
  { key: 'shop-hours', label: 'เวลาเปิด-ปิดปกติ', icon: 'ti-clock' },
  { key: 'day-hours', label: 'เวลาเปิด-ปิดเฉพาะวัน', icon: 'ti-calendar-time' },
  { key: 'slot-display', label: 'ความยาวคิว', icon: 'ti-layout-list' },
  { key: 'advance', label: 'จองล่วงหน้า', icon: 'ti-calendar-event' },
  { key: 'bulk', label: 'ปิดหลายวัน', icon: 'ti-calendar-stats' },
  { key: 'calendar', label: 'ปิดทีละวัน', icon: 'ti-calendar' },
]
const visibleBlocksSections = computed(() =>
  blocksSections.filter((section) => shopFeaturesStore.blocksSectionEnabled(section.key))
)
const blocksSectionById = {
  'blocks-day-hours': 'day-hours',
  'blocks-slot-display': 'slot-display',
  'blocks-shop-hours': 'shop-hours',
  'blocks-advance-days': 'advance',
}
const activeBlocksSection = ref('shop-hours')
const blocksNavOpen = ref(false)
const setupWizardDismissed = ref(false)
const isMobile = ref(false)
let adminMobileMq = null

const uiFieldGroups = UI_FIELD_GROUPS
const visibleUiFieldGroups = computed(() =>
  uiFieldGroups.filter((group) => !group.requiresLinePush || linePushEnabled.value)
)

const activeSettingsSectionMeta = computed(
  () => visibleSettingsSections.value.find((s) => s.key === activeSettingsSection.value)
    || visibleSettingsSections.value[0]
    || settingsSections[0]
)

const activeUiSectionMeta = computed(
  () => visibleUiFieldGroups.value[activeUiSection.value] || visibleUiFieldGroups.value[0] || uiFieldGroups[0]
)

const activeBlocksSectionMeta = computed(
  () => visibleBlocksSections.value.find((s) => s.key === activeBlocksSection.value)
    || visibleBlocksSections.value[0]
    || blocksSections[0]
)

const blocksToolbarSubtitle = computed(() => {
  if (selectedBlockDate.value && activeBlocksSection.value === 'calendar') {
    return formatServiceDateLabel(selectedBlockDate.value)
  }
  if (selectedDayHoursDate.value && activeBlocksSection.value === 'day-hours') {
    return formatServiceDateLabel(selectedDayHoursDate.value)
  }
  const meta = {
    'shop-hours': 'เวลาเปิด-ปิดร้านปกติทุกวัน',
    'day-hours': 'ตั้งเวลาเปิด-ปิดเฉพาะวันที่',
    'slot-display': 'ความยาวคิวและรูปแบบแสดงหน้าจอง',
    advance: 'กำหนดวันสุดท้ายที่ลูกค้าจองได้',
    bulk: 'ปิดล่วงหน้าหลายวัน',
    calendar: 'ปิดวัน / ปิดช่วงเวลา',
  }
  return meta[activeBlocksSection.value] || ''
})

function updateAdminMobileLayout() {
  isMobile.value = adminMobileMq?.matches ?? window.innerWidth <= 640
  if (!isMobile.value) {
    settingsNavOpen.value = true
    uiNavOpen.value = true
    blocksNavOpen.value = true
  }
}

function toggleSettingsNav() {
  settingsNavOpen.value = !settingsNavOpen.value
}

function toggleUiNav() {
  uiNavOpen.value = !uiNavOpen.value
}

function toggleBlocksNav() {
  blocksNavOpen.value = !blocksNavOpen.value
}

function loadSetupWizardDismissed() {
  try {
    setupWizardDismissed.value = localStorage.getItem(`admin-setup-dismissed-${shopSlug.value}`) === '1'
  } catch {
    setupWizardDismissed.value = false
  }
}

function dismissSetupWizard() {
  setupWizardDismissed.value = true
  try {
    localStorage.setItem(`admin-setup-dismissed-${shopSlug.value}`, '1')
  } catch {
    /* ignore */
  }
}

const setupWizardSteps = computed(() => [
  {
    key: 'hours',
    label: 'ตั้งเวลาเปิด-ปิดปกติ',
    done: false,
    go: () => goToBlocksSection('shop-hours'),
  },
  {
    key: 'services',
    label: 'เพิ่มบริการ',
    done: nailOptions.value.length > 0,
    go: () => switchTab('services'),
  },
  {
    key: 'locations',
    label: 'เพิ่มสถานที่รายวัน (ถ้ามีหลายจุด)',
    done: serviceLocations.value.length > 0,
    optional: true,
    go: () => goToSettingsSection('locations'),
  },
  {
    key: 'deposit',
    label: 'ตรวจยอดมัดจำ',
    done: Number(depositAmount.value) > 0,
    go: () => goToSettingsSection('deposit'),
  },
])

const setupWizardProgress = computed(() => {
  const required = setupWizardSteps.value.filter((step) => !step.optional)
  const done = required.filter((step) => step.done).length
  return { done, total: required.length }
})

const showSetupWizard = computed(
  () => nailOptionsLoaded.value && !setupWizardDismissed.value && nailOptions.value.length === 0
)

function selectSettingsSection(key) {
  activeSettingsSection.value = key
  if (isMobile.value) settingsNavOpen.value = false
}

function selectUiSection(index) {
  activeUiSection.value = index
  if (isMobile.value) uiNavOpen.value = false
}

watch(visibleUiFieldGroups, (groups) => {
  if (activeUiSection.value >= groups.length) {
    activeUiSection.value = 0
  }
})

watch(visibleSettingsSections, (sections) => {
  if (!sections.some((s) => s.key === activeSettingsSection.value)) {
    activeSettingsSection.value = sections[0]?.key || 'deposit'
  }
})

function selectBlocksSection(key) {
  activeBlocksSection.value = key
  if (key !== 'day-hours') closeDayHoursDate()
  if (key === 'bulk' || key === 'shop-hours' || key === 'slot-display' || key === 'advance') closeBlockDay()
  if (isMobile.value) blocksNavOpen.value = false
}

function goToBlocksSection(key) {
  if (activeTab.value !== 'blocks') {
    if (activeTab.value === 'services') closeServiceDay()
    if (activeTab.value === 'bookings') closeBookingDay()
    activeTab.value = 'blocks'
    message.value = ''
    errorMessage.value = ''
  }
  selectBlocksSection(key)
  if (!isMobile.value) blocksNavOpen.value = true
}

function goToSettingsSection(key) {
  if (activeTab.value !== 'settings') {
    if (activeTab.value === 'services') closeServiceDay()
    if (activeTab.value === 'bookings') closeBookingDay()
    if (activeTab.value === 'blocks') {
      closeBlockDay()
      closeDayHoursDate()
    }
    activeTab.value = 'settings'
    message.value = ''
    errorMessage.value = ''
  }
  activeSettingsSection.value = key
  if (!isMobile.value) settingsNavOpen.value = true
  if (isMobile.value) settingsNavOpen.value = false
}

// ── Shop hours ─────────────────────────────
const allShops = ref([])
const newShopName = ref('')
const newShopSlug = ref('')
const newShopSlugEdited = ref(false)
const newShopUsageLimitDays = ref('')
const newShopPreset = ref('')
const shopPresets = ref([])
const USAGE_PRESET_DAYS = [10, 15, 30]

function parseUsageInputDays(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return null
  const days = Math.floor(Number(raw))
  if (!Number.isFinite(days) || days <= 0) return null
  return Math.min(days, 3650)
}

function hasUsageLimitInput(value) {
  return parseUsageInputDays(value) != null
}
const shopEditOpen = ref(false)
const shopEditItem = ref(null)
const shopEditName = ref('')
const shopEditActive = ref(true)
const shopEditUsageLimitDays = ref('')
const shopEditResetUsage = ref(false)
const shopEditSaving = ref(false)
const shopEditError = ref('')

const currentBranchUsage = computed(() => {
  if (shopSlug.value === 'default') return null
  return allShops.value.find((shop) => shop.slug === shopSlug.value) || shopStore.shop
})

const renewalBannerDaysBefore = ref(7)

const branchShopsForRenewal = computed(() =>
  allShops.value.filter((shop) => shop.slug !== 'default')
)

async function loadRenewalBannerSetting() {
  if (shopSlug.value === 'default') return
  try {
    const { data } = await api.get('/api/admin/usage-renewal/settings')
    renewalBannerDaysBefore.value = Math.floor(Number(data?.banner_days_before))
    if (!Number.isFinite(renewalBannerDaysBefore.value) || renewalBannerDaysBefore.value < 0) {
      renewalBannerDaysBefore.value = 7
    }
  } catch {
    renewalBannerDaysBefore.value = 7
  }
}

const showBranchUsageExpiredBanner = computed(
  () => shopSlug.value !== 'default' && !!currentBranchUsage.value?.usage_expired
)

const showBranchUsageWarningBanner = computed(() => {
  const usage = currentBranchUsage.value
  if (shopSlug.value === 'default' || !usage || usage.usage_expired) return false
  if (!usage.usage_limit_days || usage.usage_days_remaining == null) return false
  return usage.usage_days_remaining <= renewalBannerDaysBefore.value
})

function openRenewalTab() {
  if (!showRenewalTab.value) return
  switchTab('renewal')
}

function formatShopUsageBadge(shop) {
  if (!shop?.usage_limit_days) return null
  if (shop.usage_expired) return { text: 'หมดอายุ', tone: 'expired' }
  if (shop.usage_days_remaining != null && shop.usage_days_remaining <= 3) {
    return { text: `เหลือ ${shop.usage_days_remaining} วัน`, tone: 'warn' }
  }
  if (shop.usage_days_remaining != null) {
    return { text: `เหลือ ${shop.usage_days_remaining} วัน`, tone: 'ok' }
  }
  return { text: `${shop.usage_limit_days} วัน`, tone: 'ok' }
}

function formatUsageExpiryDate(iso) {
  if (!iso) return '-'
  return new Date(iso).toLocaleDateString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

const branchShopOptions = computed(() =>
  allShops.value.filter((shop) => shop.slug !== 'default' && shop.is_active)
)
const uiForm = ref({})
const uiFormSnapshot = ref('{}')
const uiFormSaving = ref(false)

function snapshotUiForm() {
  uiFormSnapshot.value = JSON.stringify(uiForm.value || {})
}

const uiFormDirty = computed(() => JSON.stringify(uiForm.value || {}) !== uiFormSnapshot.value)
const UPLOADED_UI_FIELD = {
  logo: 'ui_logo_url',
  hero: 'ui_hero_image_url',
  kshop_qr: 'ui_kshop_qr_url',
}
const uiImageUploading = ref('')
const pendingUiUploadKind = ref('')
const uiImageFileInput = ref(null)
const shopOpenHour = ref(9)
const shopLastBookingHour = ref(18)
const hourOptions = Array.from({ length: 24 }, (_, i) => i)
const minuteOptions = Array.from({ length: 60 }, (_, i) => i)

const dayHoursMonth = ref(todayYm())
const dayHoursStaffId = ref('')
const selectedDayHoursDate = ref('')
const dayHoursMonthList = ref([])
const dayClosuresMonthList = ref([])
const dayClosureSaving = ref(false)
const dayHoursForSelectedDate = ref([])
const dayHourFormOpen = ref(false)
const dayHourEditingId = ref(null)
const dayHourEditOriginalEndM = ref(null)
const dayHourGenerating = ref(false)
const dayHourStartH = ref(9)
const dayHourStartM = ref(0)
const dayHourEndH = ref(18)
const dayHourEndM = ref(0)
const dayHourSaving = ref(false)

// ── Advance days ────────────────────────────
const advanceDays = ref(30)
const bookUntilDate = ref('')
const advanceExtendEnabled = ref(true)

function formatBookUntilLabel(iso) {
  if (!iso) return '-'
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} ${serviceThMonths[m - 1]} ${y + 543}`
}

async function loadAdvanceDays() {
  try {
    const { data } = await api.get('/api/admin/settings/advance-days')
    advanceDays.value = data.advance_days ?? 30
    bookUntilDate.value = data.book_until_date || ''
    advanceExtendEnabled.value = data.extend_enabled !== false
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดจำนวนวันล่วงหน้าไม่สำเร็จ'
  }
}

async function saveAdvanceExtendToggle(nextValue) {
  await autoSaveSettingToggle({
    key: 'advance-days:extend',
    url: '/api/admin/settings/advance-days',
    payload: { extend_enabled: nextValue },
    label: 'ขยายวันจองล่วงหน้า',
    nextValue,
    model: advanceExtendEnabled,
    apply: (data) => {
      advanceDays.value = data.advance_days ?? advanceDays.value
      bookUntilDate.value = data.book_until_date || bookUntilDate.value
      advanceExtendEnabled.value = data.extend_enabled !== false
    },
  })
}

async function saveAdvanceDays() {
  if (!Number.isInteger(advanceDays.value) || advanceDays.value < 1 || advanceDays.value > 365) {
    errorMessage.value = 'จำนวนวันต้องอยู่ระหว่าง 1-365'
    return
  }
  const ok = await confirmAdminSave(
    'ยืนยันบันทึก',
    advanceExtendEnabled.value
      ? `ตั้งจองล่วงหน้า ${advanceDays.value} วัน (ขยายตามวันนี้) ใช่ไหม`
      : `ตั้งจองล่วงหน้า ${advanceDays.value} วัน และล็อกวันสิ้นสุดใหม่ใช่ไหม`
  )
  if (!ok) return
  message.value = ''
  errorMessage.value = ''
  try {
    const { data } = await api.patch('/api/admin/settings/advance-days', {
      advance_days: advanceDays.value,
      extend_enabled: advanceExtendEnabled.value,
    })
    advanceDays.value = data.advance_days ?? advanceDays.value
    bookUntilDate.value = data.book_until_date || ''
    advanceExtendEnabled.value = data.extend_enabled !== false
    message.value = advanceExtendEnabled.value
      ? `บันทึกแล้ว: เปิดจองถึง ${formatBookUntilLabel(bookUntilDate.value)} (ขยายตามวันนี้)`
      : `บันทึกแล้ว: เปิดจองถึง ${formatBookUntilLabel(bookUntilDate.value)} (ล็อกวันสิ้นสุดแล้ว)`
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'บันทึกไม่สำเร็จ'
  }
}

async function loadShopPresets() {
  try {
    const { data } = await api.get('/api/shops/presets')
    shopPresets.value = Array.isArray(data?.presets) ? data.presets : []
  } catch {
    shopPresets.value = []
  }
}

async function loadAllShops() {
  try {
    const { data } = await api.get('/api/admin/shops')
    allShops.value = data || []
    if (!shopPresets.value.length) {
      await loadShopPresets()
    }
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดรายการร้านไม่สำเร็จ'
  }
}

const BRANCH_USAGE_POLL_MS = 120000
let branchUsagePollTimer = null
let branchUsageRefreshing = false

async function refreshBranchUsage({ silent = false } = {}) {
  if (shopSlug.value === 'default') return
  if (branchUsageRefreshing) return
  branchUsageRefreshing = true
  try {
    const { data } = await api.get('/api/admin/shops')
    allShops.value = data || []
    await shopStore.loadShop(shopSlug.value)
    await loadRenewalBannerSetting()
  } catch (err) {
    if (!silent) {
      errorMessage.value = err?.response?.data?.error || 'โหลดข้อมูลการใช้งานไม่สำเร็จ'
    }
  } finally {
    branchUsageRefreshing = false
  }
}

function startBranchUsagePolling() {
  stopBranchUsagePolling()
  if (shopSlug.value === 'default') return
  branchUsagePollTimer = setInterval(() => {
    void refreshBranchUsage({ silent: true })
  }, BRANCH_USAGE_POLL_MS)
}

function stopBranchUsagePolling() {
  if (branchUsagePollTimer) {
    clearInterval(branchUsagePollTimer)
    branchUsagePollTimer = null
  }
}

function onAdminWindowFocus() {
  if (shopSlug.value !== 'default') void refreshBranchUsage({ silent: true })
}

async function createShop() {
  message.value = ''
  errorMessage.value = ''
  const name = newShopName.value.trim()
  const slug = slugifyShopName(newShopSlug.value || name)
  if (!name || !slug) {
    errorMessage.value = 'กรุณากรอกชื่อและ slug ร้าน'
    return
  }
  const presetMeta = shopPresets.value.find((item) => item.key === newShopPreset.value)
  const confirmDetail = presetMeta
    ? `เพิ่มสาขา "${name}" (/${slug}) เทมเพลต ${presetMeta.label} ใช่ไหม`
    : `เพิ่มสาขา "${name}" (/${slug}) ใช่ไหม`
  const ok = await confirmAdminSave('ยืนยันเพิ่มสาขา', confirmDetail)
  if (!ok) return
  const limitDays = parseUsageInputDays(newShopUsageLimitDays.value)
  if (String(newShopUsageLimitDays.value).trim() && limitDays == null) {
    errorMessage.value = 'จำนวนวันใช้งานไม่ถูกต้อง (ต้องเป็นตัวเลขมากกว่า 0)'
    return
  }
  try {
    const payload = { name, slug }
    if (limitDays != null) {
      payload.usage_limit_days = limitDays
    }
    if (newShopPreset.value) {
      payload.preset = newShopPreset.value
    }
    await api.post('/api/shops', payload)
    newShopName.value = ''
    newShopSlug.value = ''
    newShopSlugEdited.value = false
    newShopUsageLimitDays.value = ''
    newShopPreset.value = ''
    message.value = `สร้างร้าน ${name} แล้ว — URL: /${slug}/bookings`
    await loadAllShops()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'สร้างร้านไม่สำเร็จ'
  }
}

function onNewShopSlugInput(event) {
  const next = slugifyShopName(event.target.value)
  newShopSlug.value = next
  newShopSlugEdited.value = Boolean(next)
}

watch(newShopName, (name) => {
  if (newShopSlugEdited.value) return
  newShopSlug.value = slugifyShopName(name)
})

function switchShopAdmin(slug) {
  if (slug === shopSlug.value) return
  router.push(`/${slug}/admin`)
}

function resetAdminShopLocalState() {
  closeBookingDay()
  closeServiceDay()
  closeBlockDay()
  closeDayHoursDate()
  bookingEditOpen.value = false
  bookingEditItem.value = null
  bookingAddOpen.value = false

  nailOptionsLoaded.value = false
  nailOptions.value = []
  serviceCategories.value = []
  serviceLocations.value = []
  showcaseClips.value = []
  blocks.value = []
  extraHours.value = []
  bookingQueueStaffId.value = ''
  revenueStaffId.value = ''
  adminStaffList.value = []
  bookingDaySummary.value = {}
  bookingMonthPaidTotal.value = 0
  bookingMonthUnpaidTotal.value = 0
  bookingMonthCancelledTotal.value = 0
  revenueDaySummary.value = {}
  revenueMonthTotal.value = 0
  revenueMonthDepositTotal.value = 0
  revenueMonthDepositCount.value = 0
  revenueMonthDoneCount.value = 0
  revenueMonthMembershipTotal.value = 0
  revenueMonthMembershipCount.value = 0
  revenuePrevMonthMembershipTotal.value = 0
  revenueMembershipChangePct.value = null
  users.value = []
  usersTotal.value = 0
  usersHasMore.value = false
  usersLoaded.value = false
  userBookedScope.value = 'all'
}

async function reloadAdminShopContext() {
  resetAdminShopLocalState()
  message.value = ''
  errorMessage.value = ''

  const slug = shopSlug.value
  await shopStore.loadShop(slug).catch(() => null)
  await uiSettingsStore.fetch(shopStore.shopName).catch(() => null)

  const tasks = [
    loadUiSettingsAdmin(),
    shopFeaturesStore.fetchForAdmin(),
    loadDepositSetting(),
    loadCouponSetting(),
    loadLinePushSetting(),
    loadChatNotifySetting(),
    loadUnpaidAutoCancelSetting(),
    loadAdvanceDays(),
    loadBookingDisplay(),
    loadShopHours(),
    loadDayHoursMonth(),
    loadBlocks(),
    loadNailOptions(),
    loadServiceCategories(),
    loadServiceLocations(),
    loadShowcaseClips(),
    loadBookingCalendarSummary(),
    loadRegisterShopPinSetting(),
  ]

  if (slug !== 'default') {
    tasks.push(loadRenewalBannerSetting(), refreshBranchUsage({ silent: true }))
    startBranchUsagePolling()
  } else {
    stopBranchUsagePolling()
  }

  if (activeTab.value === 'revenue') tasks.push(loadRevenueSummary())
  if (activeTab.value === 'users') tasks.push(loadUsers({ reset: true }))

  await Promise.all(tasks)
  loadSetupWizardDismissed()
}

function openShopEdit(shop) {
  shopEditItem.value = shop
  shopEditName.value = shop.name || ''
  shopEditActive.value = shop.is_active !== false
  shopEditUsageLimitDays.value = shop.usage_limit_days ?? ''
  shopEditResetUsage.value = false
  shopEditError.value = ''
  shopEditOpen.value = true
  scrollToAdminSection('settings-shops')
  nextTick(() => {
    document.getElementById('shop-edit-name-input')?.focus()
  })
}

function closeShopEdit() {
  shopEditOpen.value = false
  shopEditItem.value = null
}

async function saveShopEdit() {
  if (!shopEditItem.value) return
  const name = shopEditName.value.trim()
  if (!name) {
    shopEditError.value = 'กรุณาระบุชื่อร้าน'
    return
  }
  const ok = await confirmAdminSave(
    'ยืนยันบันทึกสาขา',
    `บันทึกสาขา "${name}" (${shopEditActive.value ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}) ใช่ไหม`
  )
  if (!ok) return
  const limitDays = parseUsageInputDays(shopEditUsageLimitDays.value)
  if (String(shopEditUsageLimitDays.value).trim() && limitDays == null) {
    shopEditError.value = 'จำนวนวันใช้งานไม่ถูกต้อง (ต้องเป็นตัวเลขมากกว่า 0)'
    return
  }
  shopEditSaving.value = true
  shopEditError.value = ''
  message.value = ''
  errorMessage.value = ''
  try {
    const originalLimit = shopEditItem.value.usage_limit_days ?? ''
    const limitChanged = String(limitDays ?? '') !== String(originalLimit || '')
    const payload = {
      name,
      is_active: shopEditActive.value,
    }
    if (limitChanged) {
      payload.usage_limit_days = limitDays
    } else if (shopEditResetUsage.value) {
      payload.reset_usage_period = true
    }
    const { data } = await api.patch(`/api/shops/${shopEditItem.value.slug}`, payload)
    message.value = `บันทึกสาขา "${name}" แล้ว`
    await loadAllShops()
    if (data?.shop?.slug === shopSlug.value && data.shop.is_active === false) {
      router.push('/default/admin')
    }
    closeShopEdit()
  } catch (err) {
    shopEditError.value = err?.response?.data?.error || 'บันทึกสาขาไม่สำเร็จ'
  } finally {
    shopEditSaving.value = false
  }
}

async function deleteShopBranch(shop) {
  if (shop.slug === 'default') return
  const intro = await adminSwal.fire({
    title: 'ลบสาขาถาวร',
    html: `ลบสาขา <strong>${shop.name}</strong> (/${shop.slug}) ออกจากระบบ<br><span style="color:#9A8E89">คิวจอง แชท บริการ ตั้งค่า และสลิปของสาขานี้จะหายไปทั้งหมด — กู้คืนไม่ได้</span>`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ดำเนินการต่อ',
    cancelButtonText: 'ยกเลิก',
    confirmButtonColor: '#C45C5C',
  })
  if (!intro.isConfirmed) return

  const confirm = await adminSwal.fire({
    title: 'ยืนยันการลบถาวร',
    html: `พิมพ์ <strong>${shop.slug}</strong> เพื่อยืนยัน`,
    input: 'text',
    inputPlaceholder: shop.slug,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ลบถาวร',
    cancelButtonText: 'ยกเลิก',
    confirmButtonColor: '#C45C5C',
    inputValidator: (value) => {
      if (String(value || '').trim().toLowerCase() !== shop.slug) {
        return 'slug ไม่ตรงกับสาขาที่จะลบ'
      }
      return undefined
    },
  })
  if (!confirm.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    const { data } = await api.delete(`/api/shops/${shop.slug}`, { params: { force: true } })
    message.value = data?.message || `ลบสาขา ${shop.name} ถาวรแล้ว`
    if (shop.slug === shopSlug.value) {
      router.push('/default/admin')
    }
    await loadAllShops()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ลบสาขาไม่สำเร็จ'
  }
}

function adminShopLabel(user) {
  if (!user?.is_admin) return ''
  if (user.is_super_admin || user.admin_shop_slug === 'default') return 'ทุกสาขา'
  return user.admin_shop_slug || '-'
}

function canEditUserAdminRights(user) {
  if (!canManageShopAdmins.value) return false
  if (isSuperAdmin.value) return true
  if (user?.is_super_admin) return false
  if (user?.is_admin && user.admin_shop_slug && user.admin_shop_slug !== shopSlug.value) return false
  return true
}

function canToggleUserAdmin(user) {
  if (!canEditUserAdminRights(user)) return false
  if (user.id === auth.user?.id && user.is_admin) return false
  return true
}

async function loadUiSettingsAdmin() {
  try {
    const { data } = await api.get('/api/admin/settings/ui')
    uiForm.value = { ...(data || {}) }
    snapshotUiForm()
    uiSettingsStore.applyLocal(data || {})
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดตั้งค่า UI ไม่สำเร็จ'
  }
}

function discardUiForm() {
  uiForm.value = JSON.parse(uiFormSnapshot.value || '{}')
}

function pendingUiEdits() {
  const saved = JSON.parse(uiFormSnapshot.value || '{}')
  const edits = {}
  for (const [key, value] of Object.entries(uiForm.value || {})) {
    if (value !== saved[key]) edits[key] = value
  }
  return edits
}

function onAdminBeforeUnload(event) {
  if (!uiFormDirty.value) return
  event.preventDefault()
  event.returnValue = ''
}

async function saveUiSettingsAdmin() {
  if (uiFormSaving.value) return
  uiFormSaving.value = true
  message.value = ''
  errorMessage.value = ''
  try {
    const payload = { ...uiForm.value }
    if (uiFieldHasValue('ui_promptpay_id')) {
      payload.ui_kshop_qr_url = ''
    } else if (uiFieldHasValue('ui_kshop_qr_url')) {
      payload.ui_promptpay_id = ''
    }
    const { data } = await api.patch('/api/admin/settings/ui', payload)
    uiForm.value = { ...(data.settings || {}) }
    snapshotUiForm()
    uiSettingsStore.applyLocal(data.settings || uiForm.value)
    message.value = 'บันทึกการตั้งค่า UI แล้ว'
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'บันทึก UI ไม่สำเร็จ'
  } finally {
    uiFormSaving.value = false
  }
}

async function confirmLeaveUiDirty() {
  if (!uiFormDirty.value) return true
  const result = await adminSwal.fire({
    title: 'มีการแก้ไขที่ยังไม่บันทึก',
    text: 'ออกจากแท็บ UI โดยยังไม่บันทึกหรือไม่',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ออกโดยไม่บันทึก',
    cancelButtonText: 'อยู่ต่อ',
  })
  if (result.isConfirmed) discardUiForm()
  return result.isConfirmed
}

function uiPreviewUrl(key) {
  const url = String(uiForm.value[key] || '').trim()
  return url ? resolveUiImageUrl(url, shopSlug.value) : ''
}

function uiImageFieldHint(key) {
  return imageUrlHint(uiForm.value[key])
}

function uiFieldHasValue(key) {
  return String(uiForm.value[key] || '').trim() !== ''
}

function shouldShowUiField(field) {
  if (field?.hideInAdmin) return false
  if (field?.requiresFeature && !shopFeaturesStore.isEnabled(field.requiresFeature)) return false
  if (!field?.hideWhen) return true
  return !uiFieldHasValue(field.hideWhen)
}

function isUiFormToggleOn(key) {
  const value = String(uiForm.value[key] ?? '0').trim().toLowerCase()
  return value !== '0' && value !== 'false' && value !== 'off'
}

async function onUiToggleChange(field, checked) {
  uiForm.value[field.key] = checked ? '1' : '0'
}

function triggerUiImageUpload(kind) {
  if (uiImageUploading.value) return
  pendingUiUploadKind.value = kind
  uiImageFileInput.value?.click()
}

async function onUiImageSelected(event) {
  const kind = pendingUiUploadKind.value
  const input = event.target
  const file = input.files?.[0]
  input.value = ''
  pendingUiUploadKind.value = ''
  if (!file || !kind || uiImageUploading.value) return

  uiImageUploading.value = kind
  message.value = ''
  errorMessage.value = ''
  try {
    const maxWidth = kind === 'logo' ? 800 : kind === 'kshop_qr' ? 1200 : 1920
    const { base64, mime } = await compressImage(file, { maxWidth, quality: 0.85 })
    const { data } = await api.post('/api/admin/settings/ui/upload', {
      kind,
      image_data: base64,
      image_mime: mime,
    })
    const savedSettings = { ...(data.settings || uiForm.value) }
    const edits = pendingUiEdits()
    uiForm.value = savedSettings
    snapshotUiForm()
    for (const [key, value] of Object.entries(edits)) {
      if (key !== UPLOADED_UI_FIELD[kind]) uiForm.value[key] = value
    }
    uiSettingsStore.applyLocal(savedSettings)
    message.value = kind === 'logo'
      ? 'อัปโหลดโลโก้แล้ว'
      : kind === 'kshop_qr'
        ? 'อัปโหลด QR KShop แล้ว'
        : 'อัปโหลดภาพปกแล้ว'
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || err?.message || 'อัปโหลดรูปไม่สำเร็จ'
  } finally {
    uiImageUploading.value = ''
  }
}

async function loadShopHours() {
  try {
    const { data } = await api.get('/api/admin/settings/shop-hours')
    shopOpenHour.value = normalizeShopOpenHour(data.open_hour)
    if (data.slot_hours != null) {
      bookingSlotHours.value = normalizeBookingSlotHours(data.slot_hours)
    }
    shopLastBookingHour.value = normalizeShopLastBookingHour(data.last_booking_hour, shopOpenHour.value, bookingSlotHours.value)
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดเวลาร้านไม่สำเร็จ'
  }
}

async function saveShopHours() {
  const slot = normalizeBookingSlotHours(bookingSlotHours.value)
  if (shopOpenHour.value >= shopLastBookingHour.value - (slot - 1)) {
    errorMessage.value = `เวลาเปิดต้องน้อยกว่าเวลาจองสุดท้ายอย่างน้อย ${slot} ชั่วโมง`
    return
  }
  const ok = await confirmAdminSave(
    'ยืนยันบันทึกเวลาร้าน',
    `เปิด ${formatHmLabel(shopOpenHour.value, 0)} – จองสุดท้าย ${formatHmLabel(shopLastBookingHour.value, 0)} ใช่ไหม`
  )
  if (!ok) return
  message.value = ''
  errorMessage.value = ''
  try {
    await api.patch('/api/admin/settings/shop-hours', {
      open_hour: shopOpenHour.value,
      last_booking_hour: shopLastBookingHour.value,
    })
    message.value = `บันทึกเวลาร้านแล้ว: เปิด ${formatHmLabel(shopOpenHour.value, 0)} – จองสุดท้าย ${formatHmLabel(shopLastBookingHour.value, 0)} (ปิด ${formatHmLabel(shopLastBookingHour.value + bookingSlotHours.value, 0)})`
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'บันทึกเวลาร้านไม่สำเร็จ'
  }
}

function shiftDayHoursMonth(delta) {
  const [y, m] = dayHoursMonth.value.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  dayHoursMonth.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  loadDayHoursMonth()
}

const dayHoursMonthLabel = computed(() => {
  const [y, m] = dayHoursMonth.value.split('-').map(Number)
  return `${serviceThMonths[m - 1]} ${y + 543}`
})

const dayHoursCalendarWeeks = computed(() => buildCalendarWeeks(dayHoursMonth.value))

const dayHoursExceptEditing = computed(() => {
  if (!dayHourEditingId.value) return dayHoursForSelectedDate.value
  return dayHoursForSelectedDate.value.filter((item) => item.id !== dayHourEditingId.value)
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
      allWindows: dayHoursForSelectedDate.value,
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
  let endM = toMinutesFromHm(dayHourEndH.value, dayHourEndM.value)
  if (endM <= startM || endM > maxEndM) {
    applyDayHourEndMinutes(defaultDayHourEndFromStart(startM, maxEndM))
    return
  }
  clampDayHourEndAfterStart()
}

function clampDayHourEndAfterStart() {
  const startM = toMinutesFromHm(dayHourStartH.value, dayHourStartM.value)
  const maxEndM = dayHourMaxEndM.value
  let endM = toMinutesFromHm(dayHourEndH.value, dayHourEndM.value)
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

const dayHoursStaffList = computed(() =>
  (adminStaffList.value || []).filter((staff) => staff.is_active !== false)
)

function closureOnDate(iso, { staffOnly = false, shopOnly = false } = {}) {
  return dayClosuresMonthList.value.some((item) => {
    if (formatDateKey(item.schedule_date) !== iso) return false
    if (shopOnly) return !item.staff_id
    if (staffOnly) return item.staff_id === dayHoursStaffId.value
    return !item.staff_id || item.staff_id === dayHoursStaffId.value
  })
}

const selectedDayShopClosed = computed(() => closureOnDate(selectedDayHoursDate.value, { shopOnly: true }))
const selectedDayStaffClosed = computed(() => (
  Boolean(dayHoursStaffId.value) && closureOnDate(selectedDayHoursDate.value, { staffOnly: true })
))
const selectedDayClosed = computed(() => selectedDayShopClosed.value || selectedDayStaffClosed.value)
const canToggleSelectedDayClosure = computed(
  () => !dayHoursStaffId.value || !selectedDayShopClosed.value
)

const dayHoursEmptyHint = computed(() => {
  if (selectedDayShopClosed.value) return 'วันนี้ทั้งร้านไม่รับคิว'
  if (selectedDayStaffClosed.value) return 'ช่างคนนี้ไม่รับคิววันนี้'
  if (!dayHoursStaffId.value) return 'วันนี้ใช้เวลาเปิด-ปิดปกติ'
  const name = dayHoursStaffList.value.find((staff) => staff.id === dayHoursStaffId.value)?.name
  return name
    ? `วันนี้ยังใช้เวลาของทั้งร้าน จนกว่าจะตั้งเวลาของ${name}`
    : 'วันนี้ยังใช้เวลาของทั้งร้าน'
})

function dayHoursRequestParams(extra = {}) {
  const params = { ...extra }
  if (dayHoursStaffId.value) params.staff_id = dayHoursStaffId.value
  return params
}

function dayHoursDayHasEntries(iso) {
  return dayHoursMonthList.value.some((item) => formatDateKey(item.schedule_date) === iso)
}

function dayHoursDayClosed(iso) {
  return closureOnDate(iso)
}

function dayHoursDayCount(iso) {
  return dayHoursMonthList.value.filter((item) => formatDateKey(item.schedule_date) === iso).length
}

async function loadDayHoursMonth() {
  try {
    if (!adminStaffList.value.length) await loadAdminStaff()
    const params = dayHoursRequestParams({ month: dayHoursMonth.value })
    const [hoursRes, closedRes] = await Promise.all([
      api.get('/api/admin/day-hours', { params }),
      api.get('/api/admin/day-closures', { params }),
    ])
    dayHoursMonthList.value = hoursRes.data || []
    dayClosuresMonthList.value = closedRes.data || []
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดปฏิทินเวลาจองไม่สำเร็จ'
  }
}

async function toggleSelectedDayClosure() {
  if (!selectedDayHoursDate.value || dayClosureSaving.value) return
  if (dayHoursStaffId.value && selectedDayShopClosed.value && !selectedDayStaffClosed.value) return
  const closing = !selectedDayClosed.value
  const who = dayHoursStaffId.value ? 'ช่างคนนี้' : 'ทั้งร้าน'
  const ok = await adminSwal.fire({
    title: closing ? `ปิดไม่รับคิว${who}?` : `เปิดรับคิว${who}อีกครั้ง?`,
    text: closing
      ? 'วันนี้จะไม่ให้จอง ช่วงเวลาที่ตั้งไว้ยังอยู่ พอเปิดรับอีกครั้งจะกลับมาใช้ได้'
      : 'วันนี้จะเปิดรับคิวตามช่วงเวลาที่ตั้งไว้',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: closing ? 'ปิดไม่รับคิว' : 'เปิดรับคิว',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return
  dayClosureSaving.value = true
  message.value = ''
  errorMessage.value = ''
  try {
    await api.post('/api/admin/day-closures', {
      schedule_date: selectedDayHoursDate.value,
      closed: closing,
      ...dayHoursRequestParams(),
    })
    message.value = closing ? `ปิดไม่รับคิว${who}แล้ว` : `เปิดรับคิว${who}แล้ว`
    await loadDayHoursMonth()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'บันทึกสถานะรับคิวไม่สำเร็จ'
  } finally {
    dayClosureSaving.value = false
  }
}

async function onDayHoursStaffChange() {
  closeDayHourForm()
  await loadDayHoursMonth()
  if (selectedDayHoursDate.value) await loadDayHoursForDate(selectedDayHoursDate.value)
}

async function loadDayHoursForDate(date) {
  if (!date) return
  try {
    const { data } = await api.get(`/api/admin/day-hours/${date}`, {
      params: dayHoursRequestParams(),
    })
    dayHoursForSelectedDate.value = (data || []).map((row) => ({
      ...row,
      start_hour: Number(row.start_hour),
      start_minute: Number(row.start_minute ?? 0),
      end_hour: Number(row.end_hour),
      end_minute: Number(row.end_minute ?? 0),
    }))
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดเวลาจองของวันนี้ไม่สำเร็จ'
  }
}

async function openDayHoursDate(iso) {
  selectedDayHoursDate.value = iso
  closeDayHourForm()
  await loadDayHoursForDate(iso)
}

function closeDayHoursDate() {
  selectedDayHoursDate.value = ''
  dayHoursForSelectedDate.value = []
  closeDayHourForm()
}

function formatDayHourRange(item) {
  return `${formatHmLabel(item.start_hour, item.start_minute ?? 0)} – ${formatHmLabel(item.end_hour, item.end_minute ?? 0)}`
}

function closeDayHourForm() {
  dayHourFormOpen.value = false
  dayHourEditingId.value = null
  dayHourEditOriginalEndM.value = null
}

function openDayHourForm() {
  dayHourEditingId.value = null
  const available = dayHourAvailableStartHours.value
  if (!available.length) {
    errorMessage.value = 'ไม่มีช่วงเวลาว่างเหลือในวันนี้'
    return
  }
  dayHourStartH.value = available[0]
  dayHourStartM.value = availableStartMinutesForHour(available[0], dayHoursExceptEditing.value)[0] ?? 0
  const startM = toMinutesFromHm(dayHourStartH.value, dayHourStartM.value)
  const maxEndM = maxEndMinutesForDayHourStart(startM, dayHoursExceptEditing.value)
  applyDayHourEndMinutes(defaultDayHourEndFromStart(startM, maxEndM))
  dayHourFormOpen.value = true
  errorMessage.value = ''
}

function openDayHourEdit(item) {
  dayHourEditingId.value = item.id
  dayHourEditOriginalEndM.value = toMinutesFromHm(item.end_hour, item.end_minute ?? 0)
  dayHourStartH.value = item.start_hour
  dayHourStartM.value = item.start_minute ?? 0
  dayHourEndH.value = item.end_hour
  dayHourEndM.value = item.end_minute ?? 0
  dayHourFormOpen.value = true
  errorMessage.value = ''
  focusAdminModal('admin-day-hour-edit-modal', 'select')
}

async function generateFullDayHours() {
  if (!selectedDayHoursDate.value) return

  let replace = false
  if (dayHoursForSelectedDate.value.length) {
    const ok = await adminSwal.fire({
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
  message.value = ''
  errorMessage.value = ''
  try {
    const { data } = await api.post('/api/admin/day-hours/generate-full-day', {
      schedule_date: selectedDayHoursDate.value,
      replace,
      ...dayHoursRequestParams(),
    })
    message.value = `สร้างช่วงเวลาทั้งวัน ${data.count} รายการแล้ว`
    closeDayHourForm()
    await Promise.all([loadDayHoursForDate(selectedDayHoursDate.value), loadDayHoursMonth()])
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'สร้างช่วงเวลาทั้งวันไม่สำเร็จ'
  } finally {
    dayHourGenerating.value = false
  }
}

async function saveDayHourEntry() {
  if (!selectedDayHoursDate.value) return
  const startM = toMinutesFromHm(dayHourStartH.value, dayHourStartM.value)
  const endM = toMinutesFromHm(dayHourEndH.value, dayHourEndM.value)
  if (endM <= startM) {
    errorMessage.value = 'เวลาสิ้นสุดต้องหลังเวลาเริ่ม'
    return
  }
  if (endM > toMinutesFromHm(23, 59)) {
    errorMessage.value = 'เวลาสิ้นสุดต้องไม่เกิน 23:59'
    return
  }

  dayHourSaving.value = true
  message.value = ''
  errorMessage.value = ''
  try {
    if (dayHourEditingId.value) {
      const { data } = await api.patch(`/api/admin/day-hours/${dayHourEditingId.value}`, {
        start_hour: dayHourStartH.value,
        start_minute: dayHourStartM.value,
        end_hour: dayHourEndH.value,
        end_minute: dayHourEndM.value,
      })
      message.value = data.cascaded
        ? 'บันทึกแล้ว · เลื่อนช่วงถัดไปให้อัตโนมัติ'
        : 'บันทึกช่วงเวลาแล้ว'
    } else {
      await api.post('/api/admin/day-hours', {
        schedule_date: selectedDayHoursDate.value,
        start_hour: dayHourStartH.value,
        start_minute: dayHourStartM.value,
        end_hour: dayHourEndH.value,
        end_minute: dayHourEndM.value,
        ...dayHoursRequestParams(),
      })
      message.value = 'บันทึกช่วงเวลาจองแล้ว'
    }
    closeDayHourForm()
    await Promise.all([loadDayHoursForDate(selectedDayHoursDate.value), loadDayHoursMonth()])
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'บันทึกช่วงเวลาไม่สำเร็จ'
  } finally {
    dayHourSaving.value = false
  }
}

async function removeDayHourEntry(id) {
  const ok = await adminSwal.fire({
    title: 'ยืนยันลบช่วงเวลา',
    text: 'ลบช่วงเวลาจองนี้ใช่ไหม',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ลบ',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    await api.delete(`/api/admin/day-hours/${id}`)
    message.value = 'ลบช่วงเวลาแล้ว'
    closeDayHourForm()
    await Promise.all([loadDayHoursForDate(selectedDayHoursDate.value), loadDayHoursMonth()])
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ลบช่วงเวลาไม่สำเร็จ'
  }
}

watch(dayHourStartH, () => {
  const allowed = dayHourAvailableStartMinutes.value
  if (!allowed.includes(dayHourStartM.value)) {
    dayHourStartM.value = allowed[0] ?? 0
  }
  syncDayHourEndAfterStartChange()
})

watch(dayHourStartM, () => {
  const allowed = dayHourAvailableStartMinutes.value
  if (!allowed.includes(dayHourStartM.value)) {
    dayHourStartM.value = allowed[0] ?? 0
  }
  syncDayHourEndAfterStartChange()
})

watch(dayHourEndH, () => {
  clampDayHourEndAfterStart()
})

// ── Users ────────────────────────────────────
const USER_PAGE_SIZE = 100
const users = ref([])
const usersTotal = ref(0)
const usersHasMore = ref(false)
const usersLoading = ref(false)
const usersLoadingMore = ref(false)
const usersLoaded = ref(false)
const usersListRef = ref(null)
const usersSentinelRef = ref(null)
const userSearch = ref('')
const userBookedScope = ref('all')
const showSuperAdminUserScopeFilter = computed(
  () => isSuperAdmin.value && shopSlug.value === 'default'
)
const userEditOpen = ref(false)
const userEditItem = ref(null)
const userEditName = ref('')
const userEditEmail = ref('')
const userEditLoginId = ref('')
const userEditPoints = ref(0)
const userEditNote = ref('')
const userEditIsAdmin = ref(false)
const userEditAdminShopSlug = ref('default')
const userEditSaving = ref(false)
const userEditError = ref('')
const userHistoryOpen = ref(false)
const userHistoryUser = ref(null)
const userHistoryBookings = ref([])
const userHistoryLoading = ref(false)
const userHistoryError = ref('')

const staffAddOpen = ref(false)
const staffAddName = ref('')
const staffAddPhone = ref('')
const staffAddShopSlug = ref('default')
const staffAddSaving = ref(false)
const staffAddError = ref('')

const grantPointsOpen = ref(false)
const grantPointsUser = ref(null)
const grantPointsAmount = ref('')
const grantPointsSaving = ref(false)
const grantPointsError = ref('')

const grantCouponOpen = ref(false)
const grantCouponUserQuery = ref('')
const grantCouponUserResults = ref([])
const grantCouponUser = ref(null)
const grantCouponUserLoading = ref(false)
const grantCouponOffers = ref([])
const grantCouponOfferId = ref('')
const grantCouponCustom = ref(false)
const grantCouponDiscount = ref(20)
const grantCouponName = ref('คูปองจากสาขา')
const grantCouponValidDays = ref('')
const grantCouponSaving = ref(false)
const grantCouponError = ref('')
let grantCouponSearchTimer = 0

const chatSendOpen = ref(false)
const chatSendUser = ref(null)
const chatSendBody = ref('')
const chatSendSaving = ref(false)
const chatSendError = ref('')

function openSendMessageModal(user) {
  chatSendUser.value = user
  chatSendBody.value = ''
  chatSendError.value = ''
  chatSendOpen.value = true
  focusAdminModal('admin-chat-send-modal', '#admin-chat-send-input')
}

function closeSendMessageModal() {
  chatSendOpen.value = false
  chatSendUser.value = null
  chatSendBody.value = ''
  chatSendError.value = ''
}

async function submitSendMessageModal() {
  const user = chatSendUser.value
  const body = chatSendBody.value.trim()
  if (!user?.id || !body || chatSendSaving.value) return

  chatSendSaving.value = true
  chatSendError.value = ''
  try {
    await api.post(`/api/admin/chat/conversations/${user.id}/messages`, { body })
    message.value = `ส่งข้อความถึง ${user.name} แล้ว`
    closeSendMessageModal()
  } catch (err) {
    chatSendError.value = err?.response?.data?.error || 'ส่งข้อความไม่สำเร็จ'
  } finally {
    chatSendSaving.value = false
  }
}

function openAdminChat(userId) {
  if (!userId) return
  router.push(shopPath(`/chat?userId=${userId}`))
}

const filteredUsers = computed(() => users.value)

let usersObserver = null
let userSearchDebounce = null

async function loadUsers({ reset = false } = {}) {
  if (usersLoading.value || usersLoadingMore.value) return
  if (!reset && !usersHasMore.value) return

  if (reset) {
    usersLoading.value = true
  } else {
    usersLoadingMore.value = true
  }

  try {
    const offset = reset ? 0 : users.value.length
    const q = userSearch.value.trim()
    const params = { limit: USER_PAGE_SIZE, offset }
    if (q) params.q = q
    if (showSuperAdminUserScopeFilter.value && userBookedScope.value === 'default_shop') {
      params.booked_scope = 'default_shop'
    }

    const { data } = await api.get('/api/admin/users', { params })
    const rows = Array.isArray(data?.users) ? data.users : (Array.isArray(data) ? data : [])

    if (reset) {
      users.value = rows
    } else {
      const existing = new Set(users.value.map((u) => u.id))
      for (const user of rows) {
        if (!existing.has(user.id)) users.value.push(user)
      }
    }

    usersTotal.value = Number(data?.total ?? rows.length)
    usersHasMore.value = Boolean(
      data?.has_more ?? (offset + rows.length < usersTotal.value),
    )
    usersLoaded.value = true
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดผู้ใช้ไม่สำเร็จ'
  } finally {
    usersLoading.value = false
    usersLoadingMore.value = false
    nextTick(setupUsersInfiniteScroll)
  }
}

function setupUsersInfiniteScroll() {
  usersObserver?.disconnect()
  usersObserver = null
  if (activeTab.value !== 'users' || !usersSentinelRef.value || !usersHasMore.value) return

  usersObserver = new IntersectionObserver(
    (entries) => {
      if (!entries[0]?.isIntersecting) return
      if (!usersHasMore.value || usersLoading.value || usersLoadingMore.value) return
      void loadUsers()
    },
    { root: null, rootMargin: '160px' },
  )
  usersObserver.observe(usersSentinelRef.value)
}

function openStaffAdd() {
  staffAddName.value = ''
  staffAddPhone.value = ''
  staffAddShopSlug.value = isSuperAdmin.value
    ? (shopSlug.value === 'default' ? 'default' : shopSlug.value)
    : shopSlug.value
  staffAddError.value = ''
  staffAddOpen.value = true
  focusAdminModal('admin-staff-add-modal', 'input[type="text"]')
}

function closeStaffAdd() {
  staffAddOpen.value = false
  staffAddError.value = ''
}

async function saveStaffAdd() {
  const name = staffAddName.value.trim()
  const phone = staffAddPhone.value.trim()
  if (!name) {
    staffAddError.value = 'กรุณาระบุชื่อ'
    return
  }
  if (!phone) {
    staffAddError.value = 'กรุณาระบุเบอร์โทร'
    return
  }

  staffAddSaving.value = true
  staffAddError.value = ''
  message.value = ''
  errorMessage.value = ''
  try {
    const payload = { name, phone }
    if (isSuperAdmin.value) {
      payload.admin_shop_slug = staffAddShopSlug.value
    }
    const { data } = await api.post('/api/admin/users/staff', payload)
    const user = data?.user
    if (user) {
      const idx = users.value.findIndex((u) => u.id === user.id)
      if (idx >= 0) users.value[idx] = user
      else users.value.unshift(user)
    }
    closeStaffAdd()
    await adminSwal.fire({
      title: `${staffAddBtnLabel.value}แล้ว`,
      html: `ชื่อ <strong>${name}</strong><br>ล็อกอินด้วยชื่อ + เบอร์ <strong>${phone}</strong>`,
      icon: 'success',
    })
    message.value = `${staffAddBtnLabel.value} "${name}" (${phone}) แล้ว`
  } catch (err) {
    staffAddError.value = err?.response?.data?.error || 'เพิ่มแอดมินไม่สำเร็จ'
  } finally {
    staffAddSaving.value = false
  }
}

async function toggleAdmin(user) {
  const next = !user.is_admin
  if (next && !canManageShopAdmins.value) return
  if (!canToggleUserAdmin(user)) return
  const adminSlug = isSuperAdmin.value ? 'default' : shopSlug.value
  const ok = await adminSwal.fire({
    title: next ? 'ให้สิทธิ์แอดมิน' : 'ถอดสิทธิ์แอดมิน',
    text: next
      ? `ให้ "${user.name}" เป็นแอดมินสาขา /${adminSlug} ใช่ไหม`
      : `ถอดสิทธิ์แอดมินของ "${user.name}" ใช่ไหม`,
    icon: 'question', showCancelButton: true,
    confirmButtonText: 'ยืนยัน', cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return
  try {
    await api.patch(`/api/admin/users/${user.id}/set-admin`, {
      is_admin: next,
      admin_shop_slug: next ? adminSlug : null,
    })
    user.is_admin = next
    user.is_super_admin = next && isSuperAdmin.value && adminSlug === 'default'
    user.admin_shop_slug = next ? adminSlug : null
    message.value = `${next ? 'ให้' : 'ถอด'}สิทธิ์แอดมิน "${user.name}" แล้ว`
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'อัปเดตสิทธิ์ไม่สำเร็จ'
  }
}

async function deleteUser(user) {
  const ok = await adminSwal.fire({
    title: 'ลบผู้ใช้',
    html: `ลบ <strong>${user.name}</strong> และข้อมูลการจองทั้งหมดของผู้ใช้นี้<br><span style="color:#C45C5C">การลบไม่สามารถยกเลิกได้</span>`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ลบ',
    cancelButtonText: 'ยกเลิก',
    confirmButtonColor: '#C45C5C',
  })
  if (!ok.isConfirmed) return
  message.value = ''
  errorMessage.value = ''
  try {
    await api.delete(`/api/admin/users/${user.id}`)
    users.value = users.value.filter((u) => u.id !== user.id)
    message.value = `ลบผู้ใช้ "${user.name}" แล้ว`
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ลบผู้ใช้ไม่สำเร็จ'
  }
}

function editUser(user) {
  userEditItem.value = user
  userEditName.value = user.name || ''
  userEditEmail.value = user.email || ''
  userEditLoginId.value = user.provider_id || ''
  userEditPoints.value = Number(user.total_points) || 0
  userEditNote.value = user.admin_note || ''
  userEditIsAdmin.value = Boolean(user.is_admin)
  userEditAdminShopSlug.value = user.is_super_admin || user.admin_shop_slug === 'default'
    ? 'default'
    : (user.admin_shop_slug || shopSlug.value || branchShopOptions.value[0]?.slug || 'default')
  userEditError.value = ''
  userEditOpen.value = true
  focusAdminModal('admin-user-edit-modal', 'input[type="text"]:not([disabled])')
}

function closeUserEdit() {
  userEditOpen.value = false
  userEditItem.value = null
}

function openGrantPoints(user) {
  grantPointsUser.value = user
  grantPointsAmount.value = ''
  grantPointsError.value = ''
  grantPointsOpen.value = true
}

function closeGrantPoints() {
  if (grantPointsSaving.value) return
  grantPointsOpen.value = false
  grantPointsUser.value = null
}

async function submitGrantPoints() {
  if (!grantPointsUser.value || grantPointsSaving.value) return
  const delta = Math.round(Number(grantPointsAmount.value))
  if (!Number.isInteger(delta) || delta < 1) {
    grantPointsError.value = 'ใส่จำนวนแต้มอย่างน้อย 1'
    return
  }
  grantPointsSaving.value = true
  grantPointsError.value = ''
  message.value = ''
  errorMessage.value = ''
  try {
    const { data } = await api.post(`/api/admin/users/${grantPointsUser.value.id}/grant-points`, { points: delta })
    const updated = data?.user
    const idx = users.value.findIndex((u) => u.id === grantPointsUser.value.id)
    if (idx >= 0 && updated) {
      users.value[idx] = { ...users.value[idx], total_points: updated.total_points }
    }
    message.value = data?.message || 'มอบแต้มแล้ว'
    closeGrantPoints()
  } catch (err) {
    grantPointsError.value = err?.response?.data?.error || 'มอบแต้มไม่สำเร็จ'
  } finally {
    grantPointsSaving.value = false
  }
}

async function loadGrantCouponOffers() {
  try {
    const { data } = await api.get('/api/admin/coupon-offers')
    grantCouponOffers.value = (data?.offers || []).filter((item) => item.is_active !== false)
  } catch {
    grantCouponOffers.value = []
  }
}

function scheduleGrantCouponUserSearch() {
  clearTimeout(grantCouponSearchTimer)
  grantCouponSearchTimer = window.setTimeout(() => {
    void searchGrantCouponUsers()
  }, 320)
}

async function searchGrantCouponUsers() {
  const q = grantCouponUserQuery.value.trim()
  if (!q || q.length < 2) {
    grantCouponUserResults.value = []
    return
  }
  grantCouponUserLoading.value = true
  try {
    const { data } = await api.get('/api/admin/users', { params: { q, limit: 20, offset: 0 } })
    grantCouponUserResults.value = Array.isArray(data?.users) ? data.users : []
  } catch {
    grantCouponUserResults.value = []
  } finally {
    grantCouponUserLoading.value = false
  }
}

function selectGrantCouponUser(user) {
  grantCouponUser.value = user
  grantCouponUserQuery.value = `${user.name}${user.email ? ` · ${user.email}` : ''}`
  grantCouponUserResults.value = []
}

async function openGrantCoupon(prefillUser = null) {
  grantCouponError.value = ''
  grantCouponUser.value = prefillUser
  grantCouponUserQuery.value = prefillUser
    ? `${prefillUser.name}${prefillUser.email ? ` · ${prefillUser.email}` : ''}`
    : ''
  grantCouponUserResults.value = []
  grantCouponOfferId.value = ''
  grantCouponCustom.value = false
  grantCouponDiscount.value = 20
  grantCouponName.value = 'คูปองจากสาขา'
  grantCouponValidDays.value = ''
  await loadGrantCouponOffers()
  if (!grantCouponOfferId.value && grantCouponOffers.value[0]) {
    grantCouponOfferId.value = grantCouponOffers.value[0].id
  }
  grantCouponOpen.value = true
}

function closeGrantCoupon() {
  if (grantCouponSaving.value) return
  grantCouponOpen.value = false
  grantCouponUser.value = null
}

async function submitGrantCoupon() {
  if (!grantCouponUser.value || grantCouponSaving.value) return
  grantCouponSaving.value = true
  grantCouponError.value = ''
  message.value = ''
  errorMessage.value = ''
  try {
    const payload = { user_id: grantCouponUser.value.id }
    if (grantCouponCustom.value) {
      payload.discount_percent = Number(grantCouponDiscount.value)
      payload.offer_name = String(grantCouponName.value || '').trim() || 'คูปองจากสาขา'
      const days = Math.round(Number(grantCouponValidDays.value))
      if (Number.isInteger(days) && days > 0) payload.valid_days = days
    } else {
      if (!grantCouponOfferId.value) {
        grantCouponError.value = 'เลือกแบบคูปอง'
        grantCouponSaving.value = false
        return
      }
      payload.offer_id = grantCouponOfferId.value
    }
    const { data } = await api.post('/api/admin/coupons/grant', payload)
    message.value = data?.message || 'มอบคูปองแล้ว'
    closeGrantCoupon()
  } catch (err) {
    grantCouponError.value = err?.response?.data?.error || 'มอบคูปองไม่สำเร็จ'
  } finally {
    grantCouponSaving.value = false
  }
}

async function openUserHistory(user) {
  userHistoryUser.value = user
  userHistoryOpen.value = true
  userHistoryBookings.value = []
  userHistoryError.value = ''
  userHistoryLoading.value = true
  try {
    const { data } = await api.get(`/api/admin/users/${user.id}/bookings`)
    userHistoryUser.value = data.user || user
    userHistoryBookings.value = data.bookings || []
  } catch (err) {
    userHistoryError.value = err?.response?.data?.error || 'โหลดประวัติจองไม่สำเร็จ'
  } finally {
    userHistoryLoading.value = false
  }
}

function closeUserHistory() {
  userHistoryOpen.value = false
  userHistoryUser.value = null
  userHistoryBookings.value = []
  userHistoryError.value = ''
}

function bookingTimeRange(booking) {
  return slotLabel(bookingRowToSlot(booking, bookingSlotHours.value))
}

function statusBadgeClass(status) {
  return {
    'user-history-status--awaiting': status === 'awaiting_payment',
    'user-history-status--pending': status === 'pending',
    'user-history-status--done': status === 'done',
    'user-history-status--cancelled': status === 'cancelled',
  }
}

async function saveUserEdit() {
  if (!userEditItem.value) return
  const name = userEditName.value.trim()
  const email = userEditEmail.value.trim()
  const totalPoints = Number(userEditPoints.value)
  if (!name) {
    userEditError.value = 'กรุณาระบุชื่อ'
    return
  }
  if (!email) {
    userEditError.value = 'กรุณาระบุอีเมล'
    return
  }
  if (userEditItem.value.provider === 'phone') {
    const loginId = userEditLoginId.value.trim()
    if (!loginId) {
      userEditError.value = 'กรุณาระบุรหัสล็อกอิน (เบอร์โทร)'
      return
    }
  }
  if (!Number.isInteger(totalPoints) || totalPoints < 0) {
    userEditError.value = 'แต้มต้องเป็นจำนวนเต็มที่ไม่ติดลบ'
    return
  }
  if (userEditItem.value.id === auth.user?.id && userEditIsAdmin.value === false && userEditItem.value.is_admin) {
    userEditError.value = 'ไม่สามารถถอดสิทธิ์แอดมินของตัวเองได้'
    return
  }

  userEditSaving.value = true
  userEditError.value = ''
  message.value = ''
  errorMessage.value = ''
  try {
    const payload = {
      name,
      email,
      total_points: totalPoints,
      admin_note: userEditNote.value.trim(),
    }
    if (canEditUserAdminRights(userEditItem.value)) {
      payload.is_admin = userEditIsAdmin.value
      if (userEditIsAdmin.value) {
        payload.admin_shop_slug = isSuperAdmin.value
          ? userEditAdminShopSlug.value
          : shopSlug.value
      }
    }
    if (userEditItem.value.provider === 'phone') {
      payload.login_id = userEditLoginId.value.trim()
    }
    const { data } = await api.patch(`/api/admin/users/${userEditItem.value.id}`, payload)
    const idx = users.value.findIndex((u) => u.id === userEditItem.value.id)
    if (idx >= 0 && data?.user) users.value[idx] = data.user
    if (userEditItem.value.id === auth.user?.id) {
      await auth.fetchMe().catch(() => null)
    }
    message.value = 'บันทึกข้อมูลผู้ใช้แล้ว'
    closeUserEdit()
  } catch (err) {
    userEditError.value = err?.response?.data?.error || 'บันทึกไม่สำเร็จ'
  } finally {
    userEditSaving.value = false
  }
}

function providerLabel(p) {
  return { google: 'Google', facebook: 'Facebook', line: 'LINE', phone: 'เบอร์โทร' }[p] || p
}

async function onRenewalShopsChanged() {
  if (shopSlug.value !== 'default') {
    await refreshBranchUsage({ silent: true })
  } else {
    await loadAllShops()
  }
}

function primeOpenedAdminTab(tab) {
  if (tab === 'bookings' || tab === 'revenue' || tab === 'calendar') {
    if (!adminStaffList.value.length) loadAdminStaff()
  }
  if (tab === 'revenue') loadRevenueSummary()
  if (tab === 'reviews') loadShowcaseClips()
  if (tab === 'users' && !usersLoaded.value) loadUsers({ reset: true })
}

async function switchTab(tab) {
  adminLandingPending.value = false
  if (activeTab.value === tab) return
  if (activeTab.value === 'ui' && !(await confirmLeaveUiDirty())) return
  if (activeTab.value === 'services') closeServiceDay()
  if (activeTab.value === 'bookings') closeBookingDay()
  if (activeTab.value === 'blocks') {
    closeBlockDay()
    closeDayHoursDate()
  }
  activeTab.value = tab
  message.value = ''
  errorMessage.value = ''
  if (tab === 'bookings' || tab === 'revenue' || tab === 'calendar') {
    if (!adminStaffList.value.length) loadAdminStaff()
  }
  if (tab === 'revenue') loadRevenueSummary()
  if (tab === 'reviews') loadShowcaseClips()
  if (tab === 'users' && !usersLoaded.value) loadUsers({ reset: true })
  if (tab === 'ui') activeUiSection.value = 0
  if (tab === 'blocks') activeBlocksSection.value = 'shop-hours'
  if (isMobile.value) {
    settingsNavOpen.value = false
    uiNavOpen.value = false
    blocksNavOpen.value = false
  } else {
    settingsNavOpen.value = true
    uiNavOpen.value = true
    blocksNavOpen.value = true
  }
}

const filtered = computed(() => bookings.value)

const bookingMonthLabel = computed(() => {
  const [y, m] = bookingMonth.value.split('-').map(Number)
  return `${serviceThMonths[m - 1]} ${y + 543}`
})

const bookingCalendarWeeks = computed(() => buildCalendarWeeks(bookingMonth.value))

function bookingDayStats(iso) {
  return bookingDaySummary.value[iso] || { unpaid_count: 0, paid_count: 0, cancelled_count: 0 }
}

function bookingDayHasBookings(iso) {
  const stats = bookingDayStats(iso)
  return stats.unpaid_count > 0 || stats.paid_count > 0 || stats.cancelled_count > 0
}

function bookingDayHasUnpaid(iso) {
  return bookingDayStats(iso).unpaid_count > 0
}

function bookingChipItems(stats) {
  return [
    { key: 'paid', icon: 'ti-check', value: stats.paid_count, title: CALENDAR_PAID_LABEL, tone: 'success' },
    { key: 'unpaid', icon: BOOKING_STATUS.awaiting_payment.icon, value: stats.unpaid_count, title: BOOKING_STATUS.awaiting_payment.label, tone: 'warning' },
    { key: 'cancelled', icon: BOOKING_STATUS.cancelled.icon, value: stats.cancelled_count, title: BOOKING_STATUS.cancelled.label, tone: 'muted' },
  ]
}

function bookingDayChipItems(iso) {
  return bookingChipItems(bookingDayStats(iso))
}

const bookingMonthLegendItems = computed(() => bookingChipItems({
  paid_count: bookingMonthPaidTotal.value,
  unpaid_count: bookingMonthUnpaidTotal.value,
  cancelled_count: bookingMonthCancelledTotal.value,
}))

function bookingDayColor(iso) {
  return colorForDate(nailOptions.value, iso)
}

function bookingDayStyle(iso) {
  return dayTintStyle(bookingDayColor(iso))
}

function shiftBookingMonth(delta) {
  const [y, m] = bookingMonth.value.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  bookingMonth.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  if (isMainShop.value) dayHoursMonth.value = bookingMonth.value
  loadBookingCalendarSummary()
}

function onBookingQueueStaffChange() {
  loadBookingCalendarSummary()
  if (selectedBookingDate.value) loadBookings()
}

async function loadBookingCalendarSummary() {
  try {
    const params = { month: bookingMonth.value }
    if (bookingQueueStaffId.value) params.staff_id = bookingQueueStaffId.value
    const tasks = [api.get('/api/admin/bookings/calendar-summary', { params })]
    if (isMainShop.value) {
      dayHoursMonth.value = bookingMonth.value
      tasks.push(loadDayHoursMonth())
    }
    const [summaryRes] = await Promise.all(tasks)
    const data = summaryRes.data
    const map = {}
    for (const row of data?.days || data || []) map[row.date] = row
    bookingDaySummary.value = map
    bookingMonthPaidTotal.value = Number(data?.month_paid_count) || 0
    bookingMonthUnpaidTotal.value = Number(data?.month_unpaid_count) || 0
    bookingMonthCancelledTotal.value = Number(data?.month_cancelled_count) || 0
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'โหลดปฏิทินคิวไม่สำเร็จ'
  }
}

async function openBookingDay(iso) {
  selectedBookingDate.value = iso
  date.value = iso
  status.value = ''
  loadBookings()
}

function closeBookingDay() {
  selectedBookingDate.value = ''
  bookings.value = []
}

async function reloadBookingViews({ silent = false } = {}) {
  const tasks = [loadBookings({ silent }), loadBookingCalendarSummary()]
  if (activeTab.value === 'calendar') tasks.push(nailCalendarRef.value?.reload?.())
  await Promise.all(tasks)
  if (activeTab.value === 'revenue') await loadRevenueSummary()
}

async function refreshAdminBookingModalSlots() {
  if (bookingEditOpen.value && bookingEditDate.value) {
    await loadBookingEditDayData(bookingEditDate.value, { preserveForm: true }).catch(() => null)
  }
  if (bookingAddOpen.value && selectedBookingDate.value) {
    await loadBookingAddDayData({ preserveForm: true }).catch(() => null)
  }
}

async function onAdminShopRealtimeUpdate(event) {
  const type = event?.type || 'updated'
  const isBookingEvent = [
    'updated',
    'created',
    'cancelled',
    'payment_confirmed',
    'payment_reverted',
    'payment_slip_uploaded',
    'payment_slip_deleted',
    'completed',
    'restored',
    'unpaid_expired',
    'schedule',
  ].includes(type)

  const tasks = []
  if (isBookingEvent || type === 'options') {
    tasks.push(reloadBookingViews({ silent: true }), refreshAdminBookingModalSlots())
  }
  if (type === 'schedule') {
    tasks.push(
      loadShopHours(),
      loadDayHoursMonth(),
      loadBlocks(),
      loadAdvanceDays(),
      loadBookingDisplay(),
    )
    if (selectedDayHoursDate.value) {
      tasks.push(loadDayHoursForDate(selectedDayHoursDate.value))
    }
  }
  if (type === 'options') {
    tasks.push(loadNailOptions(), loadServiceCategories(), loadServiceLocations())
  }
  if (type === 'settings') {
    if (!uiFormDirty.value) tasks.push(loadUiSettingsAdmin())
    tasks.push(
      loadDepositSetting(),
      loadCouponSetting(),
      loadUnpaidAutoCancelSetting(),
      loadAdvanceDays(),
      loadBookingDisplay(),
      loadShopHours(),
      shopFeaturesStore.fetchForAdmin(),
      refreshAdminBookingModalSlots(),
    )
  }
  if (type === 'reviews') {
    tasks.push(loadShowcaseClips())
  }
  await Promise.all(tasks)
}

useShopRealtime({
  enabled: true,
  shopSlug,
  auth: true,
  onChange: onAdminShopRealtimeUpdate,
})

const revenueMonthLabel = computed(() => {
  const [y, m] = revenueMonth.value.split('-').map(Number)
  return `${serviceThMonths[m - 1]} ${y + 543}`
})

const revenueCalendarWeeks = computed(() => buildCalendarWeeks(revenueMonth.value))

function revenueDayStats(iso) {
  return revenueDaySummary.value[iso] || {
    total_amount: 0,
    deposit_amount: 0,
    deposit_count: 0,
    done_count: 0,
    membership_amount: 0,
    membership_count: 0,
  }
}

function revenueDayHasData(iso) {
  const stats = revenueDayStats(iso)
  return stats.done_count > 0 || stats.membership_amount > 0 || stats.membership_count > 0
}

function revenueDayColor(iso) {
  return colorForDate(nailOptions.value, iso)
}

function revenueDayStyle(iso) {
  return dayTintStyle(revenueDayColor(iso))
}

function formatDayRevenue(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return ''
  return n.toLocaleString('th-TH')
}

function formatDayRevenueCell(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return ''
  if (n >= 10000) return `${Math.round(n / 1000)}k`
  if (n >= 1000) {
    const k = n / 1000
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1).replace(/\.0$/, '')}k`
  }
  return n.toLocaleString('th-TH')
}

function revenueDayChipItems(iso) {
  const stats = revenueDayStats(iso)
  return [
    {
      key: 'deposit',
      icon: 'ti-coin',
      value: stats.deposit_amount,
      text: formatDayRevenueCell(stats.deposit_amount),
      title: `มัดจำ ${formatDayRevenue(stats.deposit_amount)}`,
      tone: 'warning',
    },
    {
      key: 'membership',
      icon: 'ti-id',
      value: stats.membership_amount,
      text: formatDayRevenueCell(stats.membership_amount),
      title: `เมมเบอร์ ${formatDayRevenue(stats.membership_amount)}`,
      tone: 'primary',
    },
    {
      key: 'total',
      icon: 'ti-receipt',
      value: stats.total_amount,
      text: formatDayRevenueCell(stats.total_amount),
      title: `ยอดบริการ ${formatDayRevenue(stats.total_amount)}`,
      tone: 'success',
    },
    {
      key: 'done',
      icon: 'ti-check',
      value: stats.done_count,
      title: 'คิวทำเสร็จ',
      tone: 'info',
    },
  ]
}

const revenueLegendItems = [
  { key: 'deposit', icon: 'ti-coin', title: 'มัดจำ', tone: 'warning' },
  { key: 'membership', icon: 'ti-id', title: 'เมมเบอร์', tone: 'primary' },
  { key: 'total', icon: 'ti-receipt', title: 'ยอดบริการ', tone: 'success' },
  { key: 'done', icon: 'ti-check', title: 'คิวทำเสร็จ', tone: 'info' },
]

function shiftRevenueMonth(delta) {
  const [y, m] = revenueMonth.value.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  revenueMonth.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  loadRevenueSummary()
}

function formatRevenueChangePct(pct, currentTotal) {
  if (pct == null) {
    return {
      text: currentTotal > 0 ? 'ใหม่' : '—',
      className: currentTotal > 0 ? 'revenue-change--up' : '',
      icon: currentTotal > 0 ? 'ti-trending-up' : 'ti-minus',
    }
  }
  const rounded = Math.round(pct * 10) / 10
  if (rounded === 0) {
    return { text: '0%', className: 'revenue-change--flat', icon: '' }
  }
  const sign = rounded > 0 ? '+' : ''
  return {
    text: `${sign}${rounded.toLocaleString('th-TH', { maximumFractionDigits: 1 })}%`,
    className: rounded > 0 ? 'revenue-change--up' : 'revenue-change--down',
    icon: rounded > 0 ? 'ti-trending-up' : 'ti-trending-down',
  }
}

const revenueDepositChange = computed(() =>
  formatRevenueChangePct(revenueDepositChangePct.value, revenueMonthDepositTotal.value)
)
const revenueTotalChange = computed(() =>
  formatRevenueChangePct(revenueTotalChangePct.value, revenueMonthTotal.value)
)
const revenueMembershipChange = computed(() =>
  formatRevenueChangePct(revenueMembershipChangePct.value, revenueMonthMembershipTotal.value)
)

async function loadRevenueSummary() {
  revenueLoading.value = true
  try {
    const params = { month: revenueMonth.value }
    if (revenueStaffId.value) params.staff_id = revenueStaffId.value
    const { data } = await api.get('/api/admin/revenue/summary', { params })
    const map = {}
    for (const row of data?.days || []) map[row.date] = row
    revenueDaySummary.value = map
    revenueDepositRate.value = Number(data?.deposit_rate) || 300
    revenueMonthDepositTotal.value = Number(data?.month_deposit_total) || 0
    revenueMonthDepositCount.value = Number(data?.month_deposit_count) || 0
    revenueMonthTotal.value = Number(data?.month_total) || 0
    revenueMonthDoneCount.value = Number(data?.month_done_count) || 0
    revenueMonthMembershipTotal.value = Number(data?.month_membership_total) || 0
    revenueMonthMembershipCount.value = Number(data?.month_membership_count) || 0
    revenuePrevMonthDepositTotal.value = Number(data?.prev_month_deposit_total) || 0
    revenuePrevMonthTotal.value = Number(data?.prev_month_total) || 0
    revenuePrevMonthMembershipTotal.value = Number(data?.prev_month_membership_total) || 0
    revenueDepositChangePct.value = data?.deposit_change_pct ?? null
    revenueTotalChangePct.value = data?.total_change_pct ?? null
    revenueMembershipChangePct.value = data?.membership_change_pct ?? null
    if (data?.prev_month) {
      const [py, pm] = String(data.prev_month).split('-').map(Number)
      revenuePrevMonthLabel.value = `${serviceThMonths[pm - 1]} ${py + 543}`
    } else {
      revenuePrevMonthLabel.value = ''
    }
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'โหลดสรุปยอดไม่สำเร็จ'
  } finally {
    revenueLoading.value = false
  }
}

// ── รูปแบบแสดงเวลาหน้าจองลูกค้า ─────────────
const bookingDisplayMode = ref('slots_2h')
const bookingSlotHours = ref(2)
const extendBookingByServices = ref(false)
const extendBookingPastClose = ref(false)
const bookingMinGapEnabled = ref(false)
const bookingMinGapMinutes = ref(60)

const effectiveMinGapMinutes = computed(() =>
  resolveEffectiveMinGapMinutes(bookingMinGapEnabled.value, bookingMinGapMinutes.value)
)

const displaySlotPreview = computed(() => {
  const slot = normalizeBookingSlotHours(bookingSlotHours.value)
  const result = []
  const step = bookingDisplayMode.value === 'slots_2h' ? slot : 1
  for (let h = shopOpenHour.value; h <= shopLastBookingHour.value; h += step) {
    result.push(slotTimeLabel(h, true, slot))
  }
  return result.join(' · ')
})

async function loadBookingDisplay() {
  try {
    const [{ data: displayData }, { data: slotData }, { data: extendData }, { data: minGapData }] = await Promise.all([
      api.get('/api/admin/settings/booking-display'),
      api.get('/api/admin/settings/booking-slot-hours'),
      api.get('/api/admin/settings/extend-booking-by-services'),
      api.get('/api/admin/settings/booking-min-gap'),
    ])
    bookingDisplayMode.value = displayData.display_mode === 'slots_2h' ? 'slots_2h' : 'normal'
    bookingSlotHours.value = normalizeBookingSlotHours(slotData.slot_hours)
    extendBookingByServices.value = extendData.enabled === true
    extendBookingPastClose.value = extendData.past_close_enabled === true
    bookingMinGapEnabled.value = minGapData.enabled === true
    bookingMinGapMinutes.value = normalizeBookingMinGapMinutes(minGapData.minutes)
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดรูปแบบแสดงเวลาไม่สำเร็จ'
  }
}

async function saveBookingSlotHours() {
  message.value = ''
  errorMessage.value = ''
  const slot = normalizeBookingSlotHours(bookingSlotHours.value)
  const ok = await confirmAdminSave('ยืนยันบันทึก', `ตั้งความยาวคิว ${slot} ชั่วโมง ใช่ไหม`)
  if (!ok) return
  try {
    await api.patch('/api/admin/settings/booking-slot-hours', { slot_hours: slot })
    bookingSlotHours.value = slot
    message.value = `บันทึกความยาวคิว ${slot} ชม. แล้ว`
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'บันทึกความยาวคิวไม่สำเร็จ'
  }
}

async function selectBookingDisplayMode(mode) {
  const next = mode === 'slots_2h' ? 'slots_2h' : 'normal'
  if (bookingDisplayMode.value === next) return
  if (settingToggleSaving.value) return

  const previous = bookingDisplayMode.value
  bookingDisplayMode.value = next
  settingToggleSaving.value = 'booking-display'
  message.value = ''
  errorMessage.value = ''
  const label = next === 'slots_2h'
    ? `ช่วงบล็อก (กระโดด ${bookingSlotHours.value} ชม.)`
    : 'ปกติ (ทีละชม.)'
  try {
    const { data } = await api.patch('/api/admin/settings/booking-display', {
      display_mode: next,
    })
    bookingDisplayMode.value = data.display_mode === 'slots_2h' ? 'slots_2h' : 'normal'
    message.value = `บันทึกแล้ว — ${label}`
  } catch (err) {
    bookingDisplayMode.value = previous
    errorMessage.value = err?.response?.data?.error || 'บันทึกรูปแบบแสดงเวลาไม่สำเร็จ'
  } finally {
    settingToggleSaving.value = ''
  }
}

async function loadBookings({ silent = false } = {}) {
  if (!silent) loading.value = true
  errorMessage.value = ''
  try {
    const params = {}
    if (date.value) params.date = date.value
    if (status.value) params.status = status.value
    if (bookingQueueStaffId.value) params.staff_id = bookingQueueStaffId.value
    const { data } = await api.get('/api/admin/bookings', { params })
    bookings.value = data
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'โหลดข้อมูลไม่สำเร็จ'
  } finally {
    if (!silent) loading.value = false
  }
}

async function loadBlocks() {
  try {
    const [blocksRes, extraRes] = await Promise.all([
      api.get('/api/admin/blocks', { params: { month: blockMonth.value } }),
      api.get('/api/admin/extra-hours', { params: { month: blockMonth.value } }),
    ])
    blocks.value = blocksRes.data
    extraHours.value = extraRes.data
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'โหลดรายการปิดวันเวลาไม่สำเร็จ'
  }
}

const blocksByDate = computed(() => {
  const map = {}
  for (const item of blocks.value) {
    const key = formatDateKey(item.block_date)
    if (!map[key]) map[key] = []
    map[key].push(item)
  }
  return map
})

const blockMonthLabel = computed(() => {
  const [y, m] = blockMonth.value.split('-').map(Number)
  return `${serviceThMonths[m - 1]} ${y + 543}`
})

const blockCalendarWeeks = computed(() => buildCalendarWeeks(blockMonth.value))

const selectedDayBlocks = computed(() => {
  if (!selectedBlockDate.value) return []
  return blocks.value.filter((item) => formatDateKey(item.block_date) === selectedBlockDate.value)
})

const selectedDayExtraHours = computed(() => {
  if (!selectedBlockDate.value) return []
  return extraHours.value.filter((item) => formatDateKey(item.extra_date) === selectedBlockDate.value)
})

function blockDayMarker(iso) {
  const items = blocksByDate.value[iso] || []
  if (!items.length) return null
  if (items.some((b) => b.is_full_day)) return 'full'
  return 'partial'
}

function blockDayColor(iso) {
  return colorForDate(nailOptions.value, iso)
}

function blockDayStyle(iso) {
  return dayTintStyle(blockDayColor(iso))
}

function shiftBlockMonth(delta) {
  const [y, m] = blockMonth.value.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  blockMonth.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  loadBlocks()
}

function openBlockDay(iso) {
  activeBlocksSection.value = 'calendar'
  selectedBlockDate.value = iso
  blockDate.value = iso
  message.value = ''
  errorMessage.value = ''
}

function closeBlockDay() {
  selectedBlockDate.value = ''
}

async function loadDepositSetting() {
  try {
    const { data } = await api.get('/api/admin/settings/deposit')
    depositAmount.value = Number(data?.deposit_amount || 300)
    depositAmountSaved.value = depositAmount.value
    depositFullPaymentEnabled.value = Boolean(data?.full_payment_enabled)
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'โหลดค่ายอดมัดจำไม่สำเร็จ'
  }
}

async function loadRegisterShopPinSetting() {
  if (!isSuperAdmin.value || shopSlug.value !== 'default') return
  try {
    const { data } = await api.get('/api/admin/settings/register-pin')
    registerShopPin.value = String(data?.pin || '')
    registerShopPinSaved.value = registerShopPin.value
    registerShopPinConfigured.value = Boolean(data?.configured)
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'โหลดรหัสสร้างร้านไม่สำเร็จ'
  }
}

// Set while the "close registration?" dialog is open or its confirmed save is running,
// so the blur that follows the dialog does not ask again.
let registerPinClosePending = false

async function confirmCloseShopRegistration() {
  const result = await adminSwal.fire({
    title: 'ปิดรับสมัครร้านใหม่?',
    text: 'รหัสว่างจะซ่อนปุ่มสมัครร้านในหน้าล็อกอิน ร้านใหม่สมัครไม่ได้จนกว่าจะตั้งรหัสอีกครั้ง',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ปิดรับสมัคร',
    cancelButtonText: 'ยกเลิก',
    focusCancel: true,
    returnFocus: false,
  })
  return result.isConfirmed
}

async function saveRegisterShopPinSetting() {
  if (registerPinClosePending) return
  const pin = String(registerShopPin.value || '').replace(/\D/g, '').slice(0, 4)
  registerShopPin.value = pin
  if (pin === registerShopPinSaved.value) return autoSave.clearInvalid('register-pin')
  if (!pin) {
    registerPinClosePending = true
    try {
      if (!(await confirmCloseShopRegistration())) {
        registerShopPin.value = registerShopPinSaved.value
        autoSave.clearInvalid('register-pin')
        return
      }
      await runRegisterShopPinSave(pin)
    } finally {
      registerPinClosePending = false
    }
    return
  }
  await runRegisterShopPinSave(pin)
}

async function runRegisterShopPinSave(pin) {
  await autoSave.run('register-pin', {
    value: pin,
    restoreAttempt: () => { registerShopPin.value = pin },
    validate: (value) => {
      if (value && !/^\d{4}$/.test(value)) return 'รหัสต้องเป็นตัวเลข 4 หลัก หรือเว้นว่างเพื่อปิดสมัครร้าน'
      return ''
    },
    save: async (value) => {
      const { data } = await api.patch('/api/admin/settings/register-pin', { pin: value })
      return data
    },
    apply: (data) => {
      registerShopPin.value = String(data?.pin || '')
      registerShopPinSaved.value = registerShopPin.value
      registerShopPinConfigured.value = Boolean(data?.configured)
    },
    revert: () => { registerShopPin.value = registerShopPinSaved.value },
  })
}

function onRegisterPinInput(event) {
  registerShopPin.value = String(event.target.value || '').replace(/\D/g, '').slice(0, 4)
}

const COUPON_FIELDS = {
  discount: {
    model: couponDiscountPercent,
    saved: couponDiscountPercentSaved,
    error: (v) => (!Number.isInteger(v) || v < 1 || v > 100 ? 'ส่วนลดต้องอยู่ระหว่าง 1–100%' : ''),
  },
  points: {
    model: couponRequiredPoints,
    saved: couponRequiredPointsSaved,
    error: (v) => (!Number.isInteger(v) || v < 1 ? 'แต้มที่ใช้แลกต้องมากกว่า 0' : ''),
  },
  completion: {
    model: couponCompletionPoints,
    saved: couponCompletionPointsSaved,
    error: (v) => (!Number.isInteger(v) || v < 0 ? 'แต้มเมื่อทำเสร็จต้องเป็นจำนวนเต็มที่ไม่ติดลบ' : ''),
  },
}

function applyCouponResponse(data) {
  couponDiscountPercent.value = Number(data.discount_percent) || couponDiscountPercent.value
  couponRequiredPoints.value = Number(data.required_points) || couponRequiredPoints.value
  couponCompletionPoints.value = Number(data.completion_points ?? couponCompletionPoints.value)
  couponManualCompletionPoints.value = Boolean(data.manual_completion_points)
  storeCouponSaved(data)
}

function storeCouponSaved(data) {
  couponDiscountPercentSaved.value = Number(data.discount_percent) || couponDiscountPercentSaved.value
  couponRequiredPointsSaved.value = Number(data.required_points) || couponRequiredPointsSaved.value
  couponCompletionPointsSaved.value = Number(data.completion_points ?? couponCompletionPointsSaved.value)
  couponManualCompletionPointsSaved.value = Boolean(data.manual_completion_points)
  for (const [name, field] of Object.entries(COUPON_FIELDS)) {
    if (couponCommitted[name] === field.saved.value) couponCommitted[name] = null
  }
}

async function loadCouponSetting() {
  try {
    const { data } = await api.get('/api/admin/settings/coupon')
    for (const name of Object.keys(couponCommitted)) couponCommitted[name] = null
    applyCouponResponse(data)
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'โหลดตั้งค่าคูปองไม่สำเร็จ'
  }
}

function sendCouponSettings() {
  return couponSaveQueue(async () => {
    const committedOrSaved = (name) => couponCommitted[name] ?? COUPON_FIELDS[name].saved.value
    const { data } = await api.patch('/api/admin/settings/coupon', {
      discount_percent: committedOrSaved('discount'),
      required_points: committedOrSaved('points'),
      completion_points: committedOrSaved('completion'),
      manual_completion_points: couponManualCompletionPoints.value,
    })
    storeCouponSaved(data)
    return data
  })
}

async function saveCouponNumberField(name) {
  const field = COUPON_FIELDS[name]
  const key = `coupon:${name}`
  const value = Number(field.model.value)
  if (value === field.saved.value) {
    couponCommitted[name] = null
    return autoSave.clearInvalid(key)
  }
  if (!field.error(value)) couponCommitted[name] = value
  await autoSave.run(key, {
    value,
    validate: field.error,
    restoreAttempt: () => {
      field.model.value = value
      couponCommitted[name] = value
    },
    save: sendCouponSettings,
    revert: () => {
      if (couponCommitted[name] === value) couponCommitted[name] = null
      field.model.value = field.saved.value
    },
  })
}

async function saveCouponManualToggle(nextValue) {
  couponManualCompletionPoints.value = nextValue
  await autoSave.run('coupon:manual', {
    value: nextValue,
    restoreAttempt: () => { couponManualCompletionPoints.value = nextValue },
    save: sendCouponSettings,
    revert: () => { couponManualCompletionPoints.value = couponManualCompletionPointsSaved.value },
  })
}

function saveCouponDiscountPercent() {
  return saveCouponNumberField('discount')
}

function saveCouponRequiredPoints() {
  return saveCouponNumberField('points')
}

function saveCouponCompletionPoints() {
  return saveCouponNumberField('completion')
}

function applyLinePushResponse(data) {
  linePushEnabled.value = data.enabled !== false
  if (data.can_edit_enabled != null) lineCanEditEnabled.value = data.can_edit_enabled === true
  linePushToId.value = data.push_to_id || ''
  linePushToIdSaved.value = linePushToId.value
  lineTokenConfigured.value = Boolean(data.token_configured)
  lineTokenMasked.value = data.token_masked || ''
  lineSecretConfigured.value = Boolean(data.secret_configured)
  lineSecretMasked.value = data.secret_masked || ''
  lineCentralBotEnabled.value = Boolean(data.central_bot_enabled)
  lineUsesOwnBot.value = Boolean(data.uses_own_bot)
  lineUseOwnBot.value = Boolean(data.use_own_bot)
  if (data.can_edit_use_own_bot != null) lineCanEditUseOwnBot.value = Boolean(data.can_edit_use_own_bot)
  if (data.customer_bot_enabled != null) {
    lineCustomerBotEnabled.value = data.customer_bot_enabled !== false
  }
  if (data.customer_bot_templates) {
    lineCustomerBotTemplates.value = { ...data.customer_bot_templates }
  }
  if (data.customer_bot_default_templates) {
    lineCustomerBotDefaultTemplates.value = { ...data.customer_bot_default_templates }
  }
  if (Array.isArray(data.customer_bot_template_meta)) {
    lineCustomerBotTemplateMeta.value = data.customer_bot_template_meta
  }
  if (Array.isArray(data.customer_bot_command_groups)) {
    lineCustomerBotCommandGroups.value = data.customer_bot_command_groups
    const ids = new Set(data.customer_bot_command_groups.map((g) => g.id))
    if (!ids.has(lineCustomerBotActiveCommand.value)) {
      const first = data.customer_bot_command_groups[0]?.id
      if (first) lineCustomerBotActiveCommand.value = first
    }
  }
  if (data.customer_bot_triggers && typeof data.customer_bot_triggers === 'object') {
    lineCustomerBotTriggers.value = { ...data.customer_bot_triggers }
    lineCustomerBotSavedTriggers.value = { ...data.customer_bot_triggers }
  }
  if (data.customer_bot_default_triggers && typeof data.customer_bot_default_triggers === 'object') {
    lineCustomerBotDefaultTriggers.value = { ...data.customer_bot_default_triggers }
  }
  lineWebhookPath.value = data.webhook_url || lineWebhookPath.value
  const configured = lineUsesOwnBot.value
    ? Boolean(data.token_configured && data.secret_configured && data.push_to_id)
    : Boolean(data.token_configured && data.push_to_id)
  syncShopLinePushInList(shopSlug.value, {
    line_push_enabled: data.enabled !== false,
    line_push_configured: configured,
    line_push_ready: data.enabled !== false && configured,
    line_use_own_bot: Boolean(data.use_own_bot),
  })
}

async function loadLinePushSetting() {
  try {
    const { data } = await api.get('/api/admin/settings/line-push')
    applyLinePushResponse(data)
    lineCanEditEnabled.value = data.can_edit_enabled === true
    lineCanEditUseOwnBot.value = Boolean(data.can_edit_use_own_bot)
    lineWebhookPath.value = data.webhook_url || '/api/line/webhook'
    lineChannelToken.value = ''
    lineChannelSecret.value = ''
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'โหลดตั้งค่า LINE แจ้งเตือนไม่สำเร็จ'
  }
}

function syncShopLinePushInList(slug, patch) {
  const shop = allShops.value.find((item) => item.slug === slug)
  if (!shop) return
  Object.assign(shop, patch)
}

async function patchLinePush(key, payload, { restoreAttempt, revert, validate } = {}) {
  await autoSave.run(key, {
    value: payload,
    validate,
    restoreAttempt,
    revert,
    save: async (body) => {
      const { data } = await api.patch('/api/admin/settings/line-push', body)
      return data
    },
    apply: (data) => {
      applyLinePushResponse(data)
      if (payload.channel_access_token) lineChannelToken.value = ''
      if (payload.channel_secret) lineChannelSecret.value = ''
    },
  })
}

async function saveLinePushToId() {
  const next = linePushToId.value.trim()
  if (next === linePushToIdSaved.value) return
  const previous = linePushToIdSaved.value
  await patchLinePush('line-push:id', { push_to_id: next }, {
    restoreAttempt: () => { linePushToId.value = next },
    revert: () => { linePushToId.value = previous },
  })
}

async function saveLineChannelToken() {
  const token = lineChannelToken.value.trim()
  if (!token) return
  await patchLinePush('line-push:token', { channel_access_token: token }, {
    restoreAttempt: () => { lineChannelToken.value = token },
    revert: () => { lineChannelToken.value = token },
  })
}

async function saveLineChannelSecret() {
  const secret = lineChannelSecret.value.trim()
  if (!secret) return
  await patchLinePush('line-push:secret', { channel_secret: secret }, {
    restoreAttempt: () => { lineChannelSecret.value = secret },
    revert: () => { lineChannelSecret.value = secret },
  })
}

async function toggleLineCustomerBotEnabled(enabled) {
  const prev = lineCustomerBotEnabled.value
  lineCustomerBotEnabled.value = enabled
  await patchLinePush('line-customer-bot:enabled', { customer_bot_enabled: enabled }, {
    restoreAttempt: () => { lineCustomerBotEnabled.value = enabled },
    revert: () => { lineCustomerBotEnabled.value = prev },
  })
}

async function saveLineCustomerBotTemplate(key) {
  const value = String(lineCustomerBotTemplates.value[key] ?? '')
  const defaults = lineCustomerBotDefaultTemplates.value
  await patchLinePush(`line-customer-bot:${key}`, {
    customer_bot_templates: { [key]: value },
  }, {
    restoreAttempt: () => {
      lineCustomerBotTemplates.value = { ...lineCustomerBotTemplates.value, [key]: value }
    },
    revert: () => {
      const next = { ...lineCustomerBotTemplates.value }
      if (defaults[key] != null) next[key] = defaults[key]
      else delete next[key]
      lineCustomerBotTemplates.value = next
    },
  })
}

function resetLineCustomerBotTemplate(key) {
  const defaults = lineCustomerBotDefaultTemplates.value
  if (defaults[key] == null) return
  lineCustomerBotTemplates.value = { ...lineCustomerBotTemplates.value, [key]: defaults[key] }
  return saveLineCustomerBotTemplate(key)
}

const LINE_CUSTOMER_BOT_RESERVED_WORDS = ['ยกเลิก', 'cancel', 'ยืนยัน', 'confirm', 'ok', 'ใช่', 'แก้ไข', 'edit']

function normalizeLineCustomerBotTrigger(text) {
  return String(text || '').trim().replace(/\s+/g, '').toLowerCase()
}

function validateLineCustomerBotTrigger(triggerKey, value) {
  const phrase = String(value || '').trim()
  const norm = normalizeLineCustomerBotTrigger(phrase)
  if (phrase.length < 2) return 'ต้องมีอย่างน้อย 2 ตัวอักษร'
  if (phrase.length > 40) return 'ยาวเกินไป (สูงสุด 40 ตัวอักษร)'
  if (/^\d+$/.test(norm)) return 'ต้องไม่ใช่ตัวเลขล้วน ตัวเลขใช้สำหรับเบอร์โทรและเลือกคิว'
  if (LINE_CUSTOMER_BOT_RESERVED_WORDS.includes(norm)) {
    return `「${phrase}」เป็นคำที่บอทใช้ระหว่างจองอยู่แล้ว เลือกคำอื่น`
  }
  if (shopSlug.value && norm === normalizeLineCustomerBotTrigger(shopSlug.value)) {
    return `「${phrase}」ตรงกับ slug ร้านที่ทีมร้านใช้ผูกแจ้งเตือน เลือกคำอื่น`
  }
  const clash = lineCustomerBotCommandGroupsResolved.value.find((g) =>
    g.triggerKey && g.triggerKey !== triggerKey
    && normalizeLineCustomerBotTrigger(lineCustomerBotSavedTriggers.value[g.triggerKey]) === norm
  )
  if (clash) return `คำนี้ใช้เป็นคำสั่งในแท็บ「${clash.label}」อยู่แล้ว`
  return ''
}

async function saveLineCustomerBotTrigger(triggerKey) {
  const value = String(lineCustomerBotTriggers.value[triggerKey] ?? '').trim()
  const saved = lineCustomerBotSavedTriggers.value[triggerKey]
  if (!value) {
    lineCustomerBotTriggers.value = { ...lineCustomerBotTriggers.value, [triggerKey]: saved }
    return
  }
  if (value === saved) {
    lineCustomerBotTriggers.value = { ...lineCustomerBotTriggers.value, [triggerKey]: value }
    return
  }
  lineCustomerBotTriggers.value = { ...lineCustomerBotTriggers.value, [triggerKey]: value }
  await patchLinePush(`line-customer-bot:trigger:${triggerKey}`, {
    customer_bot_triggers: { [triggerKey]: value },
  }, {
    validate: () => validateLineCustomerBotTrigger(triggerKey, value),
    restoreAttempt: () => {
      lineCustomerBotTriggers.value = { ...lineCustomerBotTriggers.value, [triggerKey]: value }
    },
    revert: () => {
      lineCustomerBotTriggers.value = { ...lineCustomerBotTriggers.value, [triggerKey]: saved }
    },
  })
}

function resetLineCustomerBotTrigger(triggerKey) {
  const defaults = lineCustomerBotDefaultTriggers.value
  if (defaults[triggerKey] == null) return
  lineCustomerBotTriggers.value = { ...lineCustomerBotTriggers.value, [triggerKey]: defaults[triggerKey] }
  return saveLineCustomerBotTrigger(triggerKey)
}

function lineCustomerBotMetaLabel(key) {
  return lineCustomerBotTemplateMeta.value.find((m) => m.key === key)?.label || key
}

function lineCustomerBotTextareaRows(key) {
  const lines = String(lineCustomerBotTemplates.value[key] ?? '').split('\n').length
  return Math.min(10, Math.max(2, lines + 1))
}

function lineCustomerBotTabIcon(id) {
  return LINE_CUSTOMER_BOT_TAB_ICONS[id] || 'ti-message'
}

function onLineCustomerBotTabKeydown(event, id) {
  const ids = lineCustomerBotCommandGroupsResolved.value.map((g) => g.id)
  const index = ids.indexOf(id)
  let next = null
  if (event.key === 'ArrowRight') next = ids[(index + 1) % ids.length]
  else if (event.key === 'ArrowLeft') next = ids[(index - 1 + ids.length) % ids.length]
  else if (event.key === 'Home') next = ids[0]
  else if (event.key === 'End') next = ids[ids.length - 1]
  if (!next) return
  event.preventDefault()
  selectLineCustomerBotCommand(next)
  nextTick(() => document.getElementById(`line-bot-tab-${next}`)?.focus())
}

function lineCustomerBotTabLabel(group) {
  const triggerKey = group?.triggerKey
  if (triggerKey && lineCustomerBotSavedTriggers.value[triggerKey]) {
    return lineCustomerBotSavedTriggers.value[triggerKey]
  }
  return group?.label || ''
}

function lineCustomerBotTriggerCustomized(triggerKey) {
  if (!triggerKey) return false
  const defaults = lineCustomerBotDefaultTriggers.value
  return String(lineCustomerBotSavedTriggers.value[triggerKey] ?? '')
    !== String(defaults[triggerKey] ?? '')
}

function lineCustomerBotCommandCustomized(commandId) {
  const group = lineCustomerBotCommandGroupsResolved.value.find((g) => g.id === commandId)
  if (!group) return false
  if (lineCustomerBotTriggerCustomized(group.triggerKey)) return true
  const defaults = lineCustomerBotDefaultTemplates.value
  const templates = lineCustomerBotTemplates.value
  return group.keys.some((key) => String(templates[key] ?? '') !== String(defaults[key] ?? ''))
}

function lineCustomerBotFieldCustomized(key) {
  const defaults = lineCustomerBotDefaultTemplates.value
  return String(lineCustomerBotTemplates.value[key] ?? '') !== String(defaults[key] ?? '')
}

async function resetLineCustomerBotCommand() {
  const keys = lineCustomerBotActiveCommandGroup.value?.keys || []
  const defaults = lineCustomerBotDefaultTemplates.value
  const patch = {}
  for (const key of keys) {
    if (defaults[key] != null) patch[key] = defaults[key]
  }
  lineCustomerBotTemplates.value = { ...lineCustomerBotTemplates.value, ...patch }
  await patchLinePush('line-customer-bot:reset-group', {
    customer_bot_templates: patch,
  }, {
    restoreAttempt: () => {
      lineCustomerBotTemplates.value = { ...lineCustomerBotTemplates.value, ...patch }
    },
    revert: () => loadLinePushSetting(),
  })
}

function selectLineCustomerBotCommand(id) {
  lineCustomerBotActiveCommand.value = id
  const first = lineCustomerBotCommandGroupsResolved.value.find((g) => g.id === id)?.keys?.[0]
  if (first) lineCustomerBotPreviewKey.value = first
}

async function toggleShopLinePush(shop, enabled) {
  if (!shop?.slug) return
  lineBranchToggling.value = shop.slug
  message.value = ''
  errorMessage.value = ''
  try {
    const { data } = await api.patch(`/api/admin/shops/${shop.slug}/line-push-enabled`, { enabled })
    syncShopLinePushInList(shop.slug, {
      line_push_enabled: data.line_push_enabled,
      line_push_configured: data.line_push_configured,
      line_push_ready: data.line_push_ready,
    })
    if (shop.slug === shopSlug.value) {
      linePushEnabled.value = data.line_push_enabled !== false
    }
    message.value = `${enabled ? 'เปิด' : 'ปิด'} LINE แจ้งเตือน — ${shop.name}`
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'เปลี่ยนสถานะ LINE ไม่สำเร็จ'
  } finally {
    lineBranchToggling.value = ''
  }
}

async function testLinePushSetting() {
  errorMessage.value = ''
  try {
    const { data } = await api.post('/api/admin/settings/line-push/test')
    message.value = data.message || 'ส่งข้อความทดสอบแล้ว'
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'ส่งทดสอบ LINE ไม่สำเร็จ'
  }
}

async function autoSaveSettingToggle({ key, url, payload, label, nextValue, model, apply }) {
  if (model) model.value = nextValue
  await autoSave.run(key, {
    value: nextValue,
    restoreAttempt: model ? () => { model.value = nextValue } : undefined,
    onStart: () => { settingToggleSaving.value = key },
    onFinally: () => {
      if (settingToggleSaving.value === key) settingToggleSaving.value = ''
    },
    save: async () => {
      try {
        const { data } = await api.patch(url, payload)
        return data
      } catch (error) {
        throw new Error(error?.response?.data?.error || `บันทึก "${label}" ไม่สำเร็จ`)
      }
    },
    apply: (data) => {
      apply?.(data)
    },
    revert: model ? () => { model.value = !nextValue } : undefined,
  })
}

const chatNotifyToggles = {
  new_booking_enabled: { model: chatNotifyNewBookingEnabled, label: 'แจ้งแอดมินเมื่อมีคิวจองใหม่' },
  upcoming_admin_enabled: { model: chatNotifyUpcomingAdminEnabled, label: 'แจ้งแอดมินก่อนถึงคิว' },
  upcoming_customer_enabled: { model: chatNotifyUpcomingCustomerEnabled, label: 'แจ้งลูกค้าก่อนถึงคิว' },
  cancel_admin_enabled: { model: chatNotifyCancelAdminEnabled, label: 'แจ้งแอดมินเมื่อคิวถูกยกเลิก' },
  cancel_customer_enabled: { model: chatNotifyCancelCustomerEnabled, label: 'แจ้งลูกค้าเมื่อคิวถูกยกเลิก' },
  paid_admin_enabled: { model: chatNotifyPaidAdminEnabled, label: 'แจ้งแอดมินเมื่อชำระเงินแล้ว' },
  paid_customer_enabled: { model: chatNotifyPaidCustomerEnabled, label: 'แจ้งลูกค้าเมื่อชำระเงินแล้ว' },
  slip_admin_enabled: { model: chatNotifySlipAdminEnabled, label: 'แจ้งแอดมินเมื่อลูกค้าอัปโหลดสลิป' },
}

async function saveChatNotifyToggle(field, nextValue) {
  const entry = chatNotifyToggles[field]
  if (!entry) return
  await autoSaveSettingToggle({
    key: `chat-notify:${field}`,
    url: '/api/admin/settings/chat-notify',
    payload: { [field]: nextValue },
    label: entry.label,
    nextValue,
    model: entry.model,
    apply: (data) => {
      if (typeof data?.[field] === 'boolean') entry.model.value = data[field]
    },
  })
}

async function saveLinePushToggle(field, nextValue) {
  const model = field === 'enabled' ? linePushEnabled : lineUseOwnBot
  const label = field === 'enabled'
    ? 'แจ้งเตือน LINE เมื่อลูกค้าจองคิว'
    : 'ใช้ LINE Bot ของร้านเอง (Premium)'
  await autoSaveSettingToggle({
    key: `line-push:${field}`,
    url: '/api/admin/settings/line-push',
    payload: { [field]: nextValue },
    label,
    nextValue,
    model,
    apply: (data) => {
      linePushEnabled.value = data.enabled !== false
      lineUsesOwnBot.value = Boolean(data.uses_own_bot)
      lineUseOwnBot.value = Boolean(data.use_own_bot)
      lineCanEditUseOwnBot.value = Boolean(data.can_edit_use_own_bot)
      lineWebhookPath.value = data.webhook_url || lineWebhookPath.value
      syncShopLinePushInList(shopSlug.value, {
        line_push_enabled: data.enabled !== false,
        line_use_own_bot: Boolean(data.use_own_bot),
      })
    },
  })
}

function unpaidHoursError(value) {
  if (!Number.isInteger(value) || value < 1 || value > 168) return 'เวลายกเลิกต้องเป็นจำนวนเต็ม 1–168 ชั่วโมง'
  return ''
}

function sendUnpaidAutoCancelSettings() {
  return unpaidSaveQueue(async () => {
    const payload = {
      enabled: unpaidAutoCancelEnabled.value,
      expire_hours: unpaidHoursCommitted ?? unpaidExpireHoursSaved.value,
    }
    const { data } = await api.patch('/api/admin/settings/unpaid-auto-cancel', payload)
    unpaidAutoCancelEnabledSaved.value = data.enabled !== false
    unpaidExpireHoursSaved.value = Number(data.expire_hours) || payload.expire_hours
    if (unpaidHoursCommitted === unpaidExpireHoursSaved.value) unpaidHoursCommitted = null
    return data
  })
}

async function saveUnpaidAutoCancelToggle(nextValue) {
  unpaidAutoCancelEnabled.value = nextValue
  await autoSave.run('unpaid:enabled', {
    value: nextValue,
    restoreAttempt: () => { unpaidAutoCancelEnabled.value = nextValue },
    save: sendUnpaidAutoCancelSettings,
    revert: () => { unpaidAutoCancelEnabled.value = unpaidAutoCancelEnabledSaved.value },
  })
}

async function saveExtendBookingToggle(field, nextValue) {
  const model = field === 'enabled' ? extendBookingByServices : extendBookingPastClose
  const label = field === 'enabled'
    ? 'ขยายเวลาจองตามบริการ'
    : 'ขยายเวลาเกินเวลาปิดร้าน'
  await autoSaveSettingToggle({
    key: `extend-booking:${field}`,
    url: '/api/admin/settings/extend-booking-by-services',
    payload: { [field === 'enabled' ? 'enabled' : 'past_close_enabled']: nextValue },
    label,
    nextValue,
    model,
    apply: (data) => {
      extendBookingByServices.value = data.enabled === true
      extendBookingPastClose.value = data.past_close_enabled === true
    },
  })
}

async function saveBookingMinGapToggle(nextValue) {
  await autoSaveSettingToggle({
    key: 'booking-min-gap:enabled',
    url: '/api/admin/settings/booking-min-gap',
    payload: { enabled: nextValue },
    label: 'เปิดจองช่องว่างระหว่างคิว',
    nextValue,
    model: bookingMinGapEnabled,
    apply: (data) => {
      bookingMinGapEnabled.value = data.enabled === true
      bookingMinGapMinutes.value = normalizeBookingMinGapMinutes(data.minutes)
    },
  })
}

async function saveBookingMinGapMinutes() {
  const minutes = normalizeBookingMinGapMinutes(bookingMinGapMinutes.value)
  bookingMinGapMinutes.value = minutes
  settingToggleSaving.value = 'booking-min-gap:minutes'
  message.value = ''
  errorMessage.value = ''
  try {
    const { data } = await api.patch('/api/admin/settings/booking-min-gap', { minutes })
    bookingMinGapMinutes.value = normalizeBookingMinGapMinutes(data.minutes)
    message.value = `บันทึกช่องว่างขั้นต่ำ ${bookingMinGapMinutes.value} นาทีแล้ว`
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'บันทึกช่องว่างขั้นต่ำไม่สำเร็จ'
  } finally {
    settingToggleSaving.value = ''
  }
}

async function loadChatNotifySetting() {
  try {
    const { data } = await api.get('/api/admin/settings/chat-notify')
    chatNotifyNewBookingEnabled.value = data.new_booking_enabled !== false
    chatNotifyUpcomingAdminEnabled.value = data.upcoming_admin_enabled !== false
    chatNotifyUpcomingCustomerEnabled.value = data.upcoming_customer_enabled !== false
    chatNotifyUpcomingMinutes.value = Number(data.upcoming_minutes) || 30
    chatNotifyUpcomingMinutesSaved.value = chatNotifyUpcomingMinutes.value
    chatNotifyCancelAdminEnabled.value = data.cancel_admin_enabled !== false
    chatNotifyCancelCustomerEnabled.value = data.cancel_customer_enabled !== false
    chatNotifyPaidAdminEnabled.value = data.paid_admin_enabled === true
    chatNotifyPaidCustomerEnabled.value = data.paid_customer_enabled !== false
    chatNotifySlipAdminEnabled.value = data.slip_admin_enabled !== false
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'โหลดตั้งค่าแจ้งเตือนในแอปไม่สำเร็จ'
  }
}

async function saveChatNotifySetting() {
  const minutes = Number(chatNotifyUpcomingMinutes.value)
  if (minutes === chatNotifyUpcomingMinutesSaved.value) return autoSave.clearInvalid('chat-notify:minutes')
  const previous = chatNotifyUpcomingMinutesSaved.value
  await autoSave.run('chat-notify:minutes', {
    value: minutes,
    restoreAttempt: () => { chatNotifyUpcomingMinutes.value = minutes },
    validate: (value) => {
      if (!Number.isInteger(value) || value < 1 || value > 1440) return 'เวลาแจ้งเตือนก่อนคิวต้องเป็น 1–1440 นาที'
      return ''
    },
    save: async (value) => {
      const { data } = await api.patch('/api/admin/settings/chat-notify', { upcoming_minutes: value })
      return data
    },
    apply: (data) => {
      chatNotifyUpcomingMinutes.value = Number(data.upcoming_minutes) || minutes
      chatNotifyUpcomingMinutesSaved.value = chatNotifyUpcomingMinutes.value
    },
    revert: () => { chatNotifyUpcomingMinutes.value = previous },
  })
}

async function loadUnpaidAutoCancelSetting() {
  try {
    const { data } = await api.get('/api/admin/settings/unpaid-auto-cancel')
    unpaidAutoCancelEnabled.value = data.enabled !== false
    unpaidAutoCancelEnabledSaved.value = unpaidAutoCancelEnabled.value
    unpaidExpireHours.value = Number(data.expire_hours) || 24
    unpaidExpireHoursSaved.value = unpaidExpireHours.value
    unpaidHoursCommitted = null
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'โหลดตั้งค่ายกเลิกอัตโนมัติไม่สำเร็จ'
  }
}

async function saveUnpaidAutoCancelSetting() {
  const hours = Number(unpaidExpireHours.value)
  if (hours === unpaidExpireHoursSaved.value) {
    unpaidHoursCommitted = null
    return autoSave.clearInvalid('unpaid:hours')
  }
  if (!unpaidHoursError(hours)) unpaidHoursCommitted = hours
  await autoSave.run('unpaid:hours', {
    value: hours,
    restoreAttempt: () => {
      unpaidExpireHours.value = hours
      unpaidHoursCommitted = hours
    },
    validate: unpaidHoursError,
    save: sendUnpaidAutoCancelSettings,
    revert: () => {
      if (unpaidHoursCommitted === hours) unpaidHoursCommitted = null
      unpaidExpireHours.value = unpaidExpireHoursSaved.value
    },
  })
}

async function saveDepositFullPaymentToggle(nextValue) {
  const previous = !nextValue
  depositFullPaymentEnabled.value = nextValue
  await autoSave.run('deposit:full', {
    value: nextValue,
    restoreAttempt: () => { depositFullPaymentEnabled.value = nextValue },
    save: async (value) => {
      const { data } = await api.patch('/api/admin/settings/deposit', { full_payment_enabled: value })
      return data
    },
    apply: (data) => {
      depositFullPaymentEnabled.value = Boolean(data?.full_payment_enabled)
      if (data?.deposit_amount != null) {
        depositAmount.value = Number(data.deposit_amount)
        depositAmountSaved.value = depositAmount.value
      }
    },
    revert: () => { depositFullPaymentEnabled.value = previous },
  })
}

async function saveDepositAmount() {
  const amount = Number(depositAmount.value)
  if (amount === depositAmountSaved.value) return autoSave.clearInvalid('deposit:amount')
  const previous = depositAmountSaved.value
  await autoSave.run('deposit:amount', {
    value: amount,
    restoreAttempt: () => { depositAmount.value = amount },
    validate: (value) => {
      if (!Number.isFinite(value) || value < 1) return 'ยอดมัดจำต้องมากกว่า 0'
      return ''
    },
    save: async (value) => {
      const { data } = await api.patch('/api/admin/settings/deposit', { deposit_amount: value })
      return data
    },
    apply: (data) => {
      depositAmount.value = Number(data?.deposit_amount || amount)
      depositAmountSaved.value = depositAmount.value
      depositFullPaymentEnabled.value = Boolean(data?.full_payment_enabled)
    },
    revert: () => { depositAmount.value = previous },
  })
}

function formatYmdLocal(dt) {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

function formatDateKey(value) {
  if (!value) return ''
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
    return formatYmdLocal(new Date(value))
  }
  return formatYmdLocal(new Date(value))
}

function addDaysIso(iso, days) {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  dt.setDate(dt.getDate() + days)
  return formatYmdLocal(dt)
}

const bulkEndDate = computed(() => addDaysIso(bulkStartDate.value, bulkDays.value - 1))

const bulkPreviewText = computed(() => {
  if (bulkBlockType.value === 'full_day') {
    return `ปิดทั้งวัน ${bulkDays.value} วัน (${bulkStartDate.value} → ${bulkEndDate.value})`
  }
  return `ปิดเวลา ${bulkBlockStart.value}:00–${bulkBlockEnd.value}:00 ต่อเนื่อง ${bulkDays.value} วัน (${bulkStartDate.value} → ${bulkEndDate.value})`
})

async function createBulkBlocks() {
  const isFullDay = bulkBlockType.value === 'full_day'
  if (!isFullDay) {
    const start = Number(bulkBlockStart.value)
    const end = Number(bulkBlockEnd.value)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      errorMessage.value = 'ช่วงเวลาปิดไม่ถูกต้อง (ชั่วโมงสิ้นสุดต้องมากกว่าเวลาเริ่ม)'
      return
    }
  }
  const rangeText = isFullDay
    ? `ปิดทั้งวัน ${bulkDays.value} วัน (${bulkStartDate.value} ถึง ${bulkEndDate.value})`
    : `ปิดเวลา ${bulkBlockStart.value}:00-${bulkBlockEnd.value}:00 จำนวน ${bulkDays.value} วัน (${bulkStartDate.value} ถึง ${bulkEndDate.value})`

  const ok = await adminSwal.fire({
    title: 'ยืนยันปิดล่วงหน้า',
    text: rangeText,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ยืนยัน',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    const payload = {
      start_date: bulkStartDate.value,
      days: Number(bulkDays.value),
      is_full_day: isFullDay,
      note: bulkBlockNote.value || null,
    }
    if (!isFullDay) {
      payload.start_hour = Number(bulkBlockStart.value)
      payload.end_hour = Number(bulkBlockEnd.value)
    }
    const { data } = await api.post('/api/admin/blocks/bulk', payload)
    message.value = data?.message || `ปิดรับคิวแล้ว ${data?.created || 0} วัน`
    blockMonth.value = bulkStartDate.value.slice(0, 7)
    await loadBlocks()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'ปิดล่วงหน้าไม่สำเร็จ'
  }
}

async function createBlock() {
  if (blockType.value !== 'full_day') {
    const start = Number(blockStart.value)
    const end = Number(blockEnd.value)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      errorMessage.value = 'ช่วงเวลาปิดไม่ถูกต้อง (ชั่วโมงสิ้นสุดต้องมากกว่าเวลาเริ่ม)'
      return
    }
  }

  const ok = await adminSwal.fire({
    title: 'ยืนยันเพิ่มรายการปิด',
    text: 'ต้องการเพิ่มรายการปิดวัน/เวลาใช่ไหม',
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'ยืนยัน',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    const payload = {
      block_date: blockDate.value,
      is_full_day: blockType.value === 'full_day',
      note: blockNote.value || null,
    }
    if (blockType.value !== 'full_day') {
      payload.start_hour = Number(blockStart.value)
      payload.end_hour = Number(blockEnd.value)
    }
    await api.post('/api/admin/blocks', payload)
    message.value = 'เพิ่มช่วงเวลาปิดรับคิวแล้ว'
    await loadBlocks()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'เพิ่มช่วงเวลาปิดรับคิวไม่สำเร็จ'
  }
}

async function removeBlock(id) {
  const ok = await adminSwal.fire({
    title: 'ยืนยันลบรายการ',
    text: 'ลบรายการปิดวัน/เวลานี้ใช่ไหม',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ลบ',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    await api.delete(`/api/admin/blocks/${id}`)
    message.value = 'ลบรายการปิดวันเวลาแล้ว'
    await loadBlocks()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'ลบรายการไม่สำเร็จ'
  }
}

async function createExtraHour() {
  const start = Number(extraStart.value)
  const end = Number(extraEnd.value)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    errorMessage.value = 'ช่วงเวลาเปิดเพิ่มไม่ถูกต้อง (ชั่วโมงสิ้นสุดต้องมากกว่าเวลาเริ่ม)'
    return
  }
  if (end - start < bookingSlotHours.value) {
    errorMessage.value = `ช่วงเปิดเพิ่มต้องยาวอย่างน้อย ${bookingSlotHours.value} ชั่วโมง (ตามความยาวคิว)`
    return
  }

  message.value = ''
  errorMessage.value = ''
  try {
    await api.post('/api/admin/extra-hours', {
      extra_date: selectedBlockDate.value,
      start_hour: start,
      end_hour: end,
      note: extraNote.value || null,
    })
    message.value = 'เพิ่มช่วงเปิดรับพิเศษแล้ว'
    extraNote.value = ''
    await loadBlocks()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'เพิ่มช่วงเปิดรับพิเศษไม่สำเร็จ'
  }
}

async function removeExtraHour(id) {
  const ok = await adminSwal.fire({
    title: 'ยืนยันลบรายการ',
    text: 'ลบช่วงเปิดรับพิเศษนี้ใช่ไหม',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ลบ',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    await api.delete(`/api/admin/extra-hours/${id}`)
    message.value = 'ลบช่วงเปิดรับพิเศษแล้ว'
    await loadBlocks()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'ลบรายการไม่สำเร็จ'
  }
}

function formatBookingTotal(value) {
  if (value == null || value === '') return '-'
  const n = Number(value)
  if (!Number.isFinite(n)) return '-'
  return `${n.toLocaleString('th-TH')} บาท`
}

function sumBookingOptionPrices(booking) {
  const opts = booking?.nail_options || []
  if (!opts.length) return null
  let sum = 0
  let hasPrice = false
  for (const opt of opts) {
    const price = Number(opt.price)
    if (Number.isFinite(price)) {
      sum += price
      hasPrice = true
    }
  }
  return hasPrice ? sum : null
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function bookingNetAfterDeposit(booking) {
  const totalPrice = sumBookingOptionPrices(booking)
  const deposit = Number(depositAmount.value) || 0
  if (totalPrice == null) return null
  return Math.max(0, totalPrice - deposit)
}

function isVisitMembershipBooking(booking) {
  return booking?.paid_via === 'membership_visits'
}

function suggestedMarkDoneTotal(booking) {
  if (isVisitMembershipBooking(booking)) return 0
  const totalPrice = sumBookingOptionPrices(booking)
  if (totalPrice == null) return null
  if (depositFullPaymentEnabled.value) return totalPrice
  return bookingNetAfterDeposit(booking)
}

function membershipPaySummary(booking) {
  if (booking?.paid_via === 'membership_visits') {
    const name = String(booking.membership_package_name || '').trim()
    return name ? `เมมเบอร์ครั้ง · ${name}` : 'เมมเบอร์ครั้ง'
  }
  if (booking?.paid_via === 'membership_credits') {
    const name = String(booking.membership_package_name || '').trim()
    const used = Number(booking.membership_deposit_credits)
    const usedLabel = Number.isFinite(used) && used > 0
      ? ` · ใช้ ${used.toLocaleString('th-TH')} เครดิต`
      : ''
    return `${name ? `เมมเบอร์เครดิต · ${name}` : 'เมมเบอร์เครดิต'}${usedLabel}`
  }
  return ''
}

function buildMarkDoneSummaryHtml(booking) {
  const opts = booking?.nail_options || []
  const services = opts.length
    ? opts.map((opt) => {
        const price = Number(opt.price)
        const priceLabel = Number.isFinite(price) ? ` (${price.toLocaleString('th-TH')} บาท)` : ''
        return `${escapeHtml(opt.option_name)}${priceLabel}`
      }).join('<br>')
    : '-'
  const membership = membershipPaySummary(booking)
  const membershipBlock = membership
    ? `<p style="margin:0 0 10px"><strong>เมมเบอร์</strong><br>${escapeHtml(membership)}</p>`
    : ''
  const totalPrice = sumBookingOptionPrices(booking)
  const visitMembership = isVisitMembershipBooking(booking)
  const deposit = visitMembership ? 0 : (Number(depositAmount.value) || 0)
  const netTotal = visitMembership ? 0 : bookingNetAfterDeposit(booking)
  const fullPayment = depositFullPaymentEnabled.value
  const priceBlock = visitMembership
    ? `
      <p style="margin:0 0 6px"><strong>มัดจำ</strong> 0 บาท</p>
      <p style="margin:0;font-size:13px;color:#9A8E89">คิวเมมเบอร์ครั้ง ไม่เก็บยอดเพิ่ม</p>
    `
    : fullPayment
    ? `
      <p style="margin:0 0 6px"><strong>ราคา</strong> ${totalPrice != null ? `${totalPrice.toLocaleString('th-TH')} บาท` : '-'}</p>
      <p style="margin:0;font-size:13px;color:#9A8E89">ลูกค้าชำระเต็มจำนวนตอนจองแล้ว</p>
    `
    : `
      <p style="margin:0 0 6px"><strong>ราคา</strong> ${totalPrice != null ? `${totalPrice.toLocaleString('th-TH')} บาท` : '-'}</p>
      <p style="margin:0 0 6px"><strong>มัดจำ</strong> ${deposit.toLocaleString('th-TH')} บาท</p>
      <p style="margin:0"><strong>ราคารวมหักมัดจำแล้ว</strong> ${netTotal != null ? `${netTotal.toLocaleString('th-TH')} บาท` : '-'}</p>
    `
  return `
    <div style="text-align:left;font-size:14px;line-height:1.55;margin-bottom:12px">
      <p style="margin:0 0 10px"><strong>บริการที่ทำ</strong><br>${services}</p>
      ${membershipBlock}
      ${priceBlock}
    </div>
  `
}

async function markDone(booking) {
  const item = booking && typeof booking === 'object' ? booking : bookings.value.find((row) => row.id === booking)
  if (!item?.id) return
  const manualPoints = couponManualCompletionPoints.value
  const pts = Number(couponCompletionPoints.value) || 0
  const pointsHint = manualPoints
    ? 'กรอกแต้มที่จะให้ลูกค้า (ค่าเริ่มต้น 0)'
    : (pts > 0 ? `ลูกค้าจะได้รับ +${pts.toLocaleString('th-TH')} แต้ม` : 'ไม่มีการให้แต้ม')
  const suggestedTotal = suggestedMarkDoneTotal(item)
  const visitMembership = isVisitMembershipBooking(item)
  let completePayload = null

  if (visitMembership && !manualPoints) {
    const result = await adminSwal.fire({
      title: 'ทำคิวเสร็จ',
      html: `${buildMarkDoneSummaryHtml(item)}<p style="margin:12px 0 0;font-size:13px;color:#9A8E89">${pointsHint}</p>`,
      showCancelButton: true,
      confirmButtonText: 'เสร็จสิ้น',
      cancelButtonText: 'ยกเลิก',
    })
    if (!result.isConfirmed) return
    completePayload = { total: 0 }
  } else if (visitMembership && manualPoints) {
    const result = await adminSwal.fire({
      title: 'ทำคิวเสร็จ',
      html: `
        ${buildMarkDoneSummaryHtml(item)}
        <p style="margin:12px 0 0;font-size:13px;color:#9A8E89">${pointsHint}</p>
        <label style="display:block;margin-top:16px;text-align:left;font-size:14px;color:#3D3530">
          แต้มที่ให้ลูกค้า
          <input id="swal-mark-done-points" type="number" min="0" step="1" class="swal2-input" style="margin:8px 0 0;width:100%;box-sizing:border-box" value="0">
        </label>
      `,
      focusConfirm: false,
      showCancelButton: true,
      confirmButtonText: 'เสร็จสิ้น',
      cancelButtonText: 'ยกเลิก',
      preConfirm: () => {
        const pointsVal = document.getElementById('swal-mark-done-points')?.value
        const completionPoints = Number(pointsVal)
        if (pointsVal === '' || !Number.isInteger(completionPoints) || completionPoints < 0) {
          adminSwal.showValidationMessage('แต้มต้องเป็นจำนวนเต็มที่ไม่ติดลบ')
          return false
        }
        return { total: 0, completion_points: completionPoints }
      },
    })
    if (!result.isConfirmed) return
    completePayload = result.value
  } else if (manualPoints) {
    const result = await adminSwal.fire({
      title: 'ทำคิวเสร็จ',
      html: `
        ${buildMarkDoneSummaryHtml(item)}
        <p style="margin:12px 0 0;font-size:13px;color:#9A8E89">กรอกยอดเงินและแต้มแล้วยืนยัน — ${pointsHint}</p>
        <label style="display:block;margin-top:16px;text-align:left;font-size:14px;color:#3D3530">
          ยอดเงิน (บาท)
          <input id="swal-mark-done-total" type="number" min="0" step="1" class="swal2-input" style="margin:8px 0 0;width:100%;box-sizing:border-box" value="${suggestedTotal != null ? suggestedTotal : ''}">
        </label>
        <label style="display:block;margin-top:12px;text-align:left;font-size:14px;color:#3D3530">
          แต้มที่ให้ลูกค้า
          <input id="swal-mark-done-points" type="number" min="0" step="1" class="swal2-input" style="margin:8px 0 0;width:100%;box-sizing:border-box" value="0">
        </label>
      `,
      focusConfirm: false,
      showCancelButton: true,
      confirmButtonText: 'บันทึก',
      cancelButtonText: 'ยกเลิก',
      preConfirm: () => {
        const totalVal = document.getElementById('swal-mark-done-total')?.value
        const pointsVal = document.getElementById('swal-mark-done-points')?.value
        const total = Number(totalVal)
        const completionPoints = Number(pointsVal)
        if (totalVal === '' || !Number.isFinite(total) || total < 0) {
          adminSwal.showValidationMessage('กรุณากรอกยอดเงินที่ถูกต้อง')
          return false
        }
        if (pointsVal === '' || !Number.isInteger(completionPoints) || completionPoints < 0) {
          adminSwal.showValidationMessage('แต้มต้องเป็นจำนวนเต็มที่ไม่ติดลบ')
          return false
        }
        return { total, completion_points: completionPoints }
      },
    })
    if (!result.isConfirmed) return
    completePayload = result.value
  } else {
    const result = await adminSwal.fire({
      title: 'ทำคิวเสร็จ',
      html: `${buildMarkDoneSummaryHtml(item)}<p style="margin:12px 0 0;font-size:13px;color:#9A8E89">กรอกยอดเงินแล้วยืนยัน — ${pointsHint}</p>`,
      input: 'number',
      inputLabel: 'ยอดเงิน (บาท)',
      inputValue: suggestedTotal != null ? String(suggestedTotal) : '',
      inputAttributes: { min: 0, step: 1 },
      showCancelButton: true,
      confirmButtonText: 'บันทึก',
      cancelButtonText: 'ยกเลิก',
      inputValidator: (value) => {
        const n = Number(value)
        if (value === '' || !Number.isFinite(n) || n < 0) return 'กรุณากรอกยอดเงินที่ถูกต้อง'
        return undefined
      },
    })
    if (!result.isConfirmed) return
    completePayload = { total: Number(result.value) }
  }

  message.value = ''
  errorMessage.value = ''
  try {
    const { data } = await api.patch(`/api/admin/bookings/${item.id}/complete`, completePayload)
    message.value = data?.message || 'อัปเดตสำเร็จ'
    await Promise.all([reloadBookingViews(), auth.fetchMe().catch(() => null)])
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'อัปเดตไม่สำเร็จ'
  }
}

async function loadBookingEditDayData(date, { preserveForm = false } = {}) {
  if (!date) return
  if (!preserveForm) {
    bookingEditLoading.value = true
    bookingEditError.value = ''
  }
  try {
    const editDayParams = bookingEditItem.value?.staff_id
      ? { date, staff_id: bookingEditItem.value.staff_id }
      : { date }
    const [optionsRes, extraRes, dayHoursRes, dayRes, closedRes] = await Promise.all([
      api.get('/api/bookings/options', { params: { date } }),
      api.get('/api/bookings/extra-hours', { params: { from: date, to: date } }),
      api.get('/api/bookings/day-hours', { params: editDayParams }),
      api.get('/api/bookings', { params: { date } }),
      api.get('/api/bookings/day-closure', { params: editDayParams }),
    ])
    bookingEditExtraHours.value = extraRes.data || []
    bookingEditDayHours.value = dayHoursRes.data || []
    bookingEditDayClosed.value = Boolean(closedRes.data?.closed)
    bookingEditSlotBookings.value = dayRes.data?.bookings || []
    bookingEditSlotBlocks.value = dayRes.data?.blocks || []
    const normalized = normalizeBookingOptionsResponse(optionsRes.data)
    bookingEditOptions.value = normalized.options
    bookingEditCategories.value = normalized.categories

    const availableIds = new Set(bookingEditOptions.value.map((o) => String(o.id)))
    let selected = bookingEditSelectedIds.value.filter((id) => availableIds.has(String(id)))
    for (const opt of bookingEditOptions.value) {
      if (
        opt.is_required
        && optionBookableOnDate(opt, date)
        && !selected.includes(String(opt.id))
      ) {
        selected.push(String(opt.id))
      }
    }
    bookingEditSelectedIds.value = selected
    if (!preserveForm) bookingEditMoveToSlotKey.value = ''
    syncCategorySelection(
      bookingEditCategories.value,
      bookingEditOptions.value,
      bookingEditDate.value,
      bookingEditSelectedCategoryId,
      bookingEditSelectedIds.value
    )
  } catch (error) {
    bookingEditError.value = error?.response?.data?.error || 'โหลดข้อมูลวันจองไม่สำเร็จ'
  } finally {
    if (!preserveForm) bookingEditLoading.value = false
  }
}

async function onBookingEditDateChange() {
  bookingEditError.value = ''
  await loadBookingEditDayData(bookingEditDate.value)
}

async function editBooking(item) {
  bookingEditItem.value = item
  bookingEditTotal.value = item.total != null ? String(Number(item.total)) : '0'
  bookingEditUserId.value = item.user_id ? String(item.user_id) : ''
  bookingEditUserQuery.value = ''
  bookingEditDate.value = item.booking_date || selectedBookingDate.value || ''
  bookingEditOriginalDate.value = bookingEditDate.value
  bookingEditOriginalSlotKey.value = slotKey(bookingRowToSlot(item, bookingSlotHours.value))
  bookingEditMoveToSlotKey.value = ''
  bookingEditShortenOn.value = false
  bookingEditExtraHours.value = []
  bookingEditDayHours.value = []
  bookingEditDayClosed.value = false
  bookingEditSlotBookings.value = []
  bookingEditSlotBlocks.value = []
  bookingEditSelectedIds.value = (item.nail_options || []).map((o) => String(o.id))
  bookingEditOptions.value = []
  bookingEditCategories.value = []
  bookingEditSelectedCategoryId.value = ''
  bookingEditError.value = ''
  bookingEditLoading.value = true
  bookingEditOpen.value = true

  if (item.user_id) {
    bookingUserCache.set(String(item.user_id), {
      id: item.user_id,
      name: item.user_name,
      email: item.user_email,
    })
  }
  bookingEditUserResults.value = []

  try {
    await searchBookingUsers('edit')
    const { data: hoursData } = await api.get('/api/bookings/shop-hours')
    shopOpenHour.value = normalizeShopOpenHour(hoursData?.open_hour)
    shopLastBookingHour.value = normalizeShopLastBookingHour(hoursData?.last_booking_hour, shopOpenHour.value)
    await loadBookingEditDayData(bookingEditDate.value)
  } catch (error) {
    bookingEditError.value = error?.response?.data?.error || 'โหลดรายการบริการไม่สำเร็จ'
  } finally {
    bookingEditLoading.value = false
    focusAdminModal(
      'admin-booking-edit-modal',
      isBookingRestoreMode.value ? 'select.booking-restore-slot' : 'input[type="date"]'
    )
  }
}

function closeBookingEdit() {
  bookingEditOpen.value = false
  bookingEditItem.value = null
  bookingRestoreStatus.value = ''
  bookingRestoreConflictHint.value = ''
}

function isRestoreSlotConflict(error) {
  const data = error?.response?.data
  if (data?.code === 'SLOT_TAKEN' || data?.code === 'SLOT_BLOCKED') return true
  const msg = String(data?.error || '')
  return error?.response?.status === 409 && /ทับกับคิว|ถูกจอง|ปิดรับคิว/.test(msg)
}

async function openRestoreTimePicker(item, restoreStatus, conflictHint) {
  bookingRestoreStatus.value = restoreStatus
  bookingRestoreConflictHint.value = conflictHint || 'เวลาเดิมมีคนจองแล้ว กรุณาเลือกวันหรือเวลาใหม่'
  await editBooking(item)
}

async function submitRestoreBooking(item, restoreStatus, slotOverride = null) {
  const payload = { status: restoreStatus }
  if (slotOverride) {
    payload.booking_date = slotOverride.bookingDate
    payload.start_hour = slotOverride.startHour
    payload.start_minute = slotOverride.startMinute ?? 0
  }
  const { data } = await api.patch(`/api/admin/bookings/${item.id}/restore`, payload)
  message.value = data?.message || 'คืนสถานะจองแล้ว'
  if (slotOverride?.bookingDate) {
    selectedBookingDate.value = slotOverride.bookingDate
    date.value = slotOverride.bookingDate
  }
  await reloadBookingViews()
}

async function saveBookingEdit() {
  if (!bookingEditItem.value) return
  if (isBookingRestoreMode.value) {
    if (!bookingEditDate.value) {
      bookingEditError.value = 'กรุณาเลือกวันจอง'
      return
    }
    const slot = parseSlotKey(bookingEditMoveToSlotKey.value)
    if (!slot) {
      bookingEditError.value = 'กรุณาเลือกเวลาว่างเพื่อคืนสถานะจอง'
      return
    }
    bookingEditSaving.value = true
    bookingEditError.value = ''
    message.value = ''
    errorMessage.value = ''
    try {
      await submitRestoreBooking(bookingEditItem.value, bookingRestoreStatus.value, {
        bookingDate: bookingEditDate.value,
        startHour: slot.startHour,
        startMinute: slot.startMinute,
      })
      closeBookingEdit()
    } catch (error) {
      bookingEditError.value = error?.response?.data?.error || 'คืนสถานะจองไม่สำเร็จ'
    } finally {
      bookingEditSaving.value = false
    }
    return
  }
  if (!bookingEditUserId.value) {
    bookingEditError.value = 'กรุณาเลือกลูกค้า'
    return
  }
  const total = bookingEditTotal.value === '' ? 0 : Number(bookingEditTotal.value)
  if (!Number.isFinite(total) || total < 0) {
    bookingEditError.value = 'กรุณากรอกยอดเงินที่ถูกต้อง'
    return
  }
  if (!bookingEditSelectedIds.value.length) {
    bookingEditError.value = 'กรุณาเลือกบริการอย่างน้อย 1 รายการ'
    return
  }
  if (!bookingEditDate.value) {
    bookingEditError.value = 'กรุณาเลือกวันจอง'
    return
  }
  const selectedSlotKey = bookingEditMoveToSlotKey.value || bookingEditOriginalSlotKey.value
  const slot = parseSlotKey(selectedSlotKey)
  if (!slot) {
    bookingEditError.value = 'กรุณาเลือกเวลา'
    return
  }
  const choice = bookingEditShortenOn.value ? bookingEditShortenChoice.value : null
  if (bookingEditShortenOn.value) {
    if (!choice?.ok) {
      bookingEditError.value = choice?.error || 'เวลาที่ย่อไม่ถูกต้อง'
      return
    }
    const confirmed = await adminSwal.fire({
      title: 'ย่อเวลาคิว?',
      text: `${bookingEditCurrentHourLabel.value} → ${choice.label}`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'ย่อเวลา',
      cancelButtonText: 'ยกเลิก',
    })
    if (!confirmed.isConfirmed) return
  }

  bookingEditSaving.value = true
  bookingEditError.value = ''
  message.value = ''
  errorMessage.value = ''
  try {
    const payload = {
      total,
      user_id: bookingEditUserId.value,
      booking_date: bookingEditDate.value,
      start_hour: slot.startHour,
      start_minute: slot.startMinute,
      nailoption_ids: bookingEditSelectedIds.value,
    }
    if (bookingEditMoveToSlotKey.value) {
      payload.end_hour = slot.endHour
      payload.end_minute = slot.endMinute
    } else if (choice?.ok) {
      payload.shorten_end = true
      payload.end_hour = choice.endHour
      payload.end_minute = choice.endMinute
    } else {
      // ไม่ย้าย/ย่อเวลา — ส่ง end เดิมไปด้วย กันเซิร์ฟเวอร์คำนวณเวลาใหม่ตอนแค่แก้ยอด
      const original = bookingEditItem.value
        ? bookingRowToSlot(bookingEditItem.value, bookingSlotHours.value)
        : null
      if (original) {
        payload.end_hour = original.endHour
        payload.end_minute = original.endMinute ?? 0
      }
    }
    const { data } = await api.patch(`/api/admin/bookings/${bookingEditItem.value.id}`, payload)
    message.value = data?.message || 'บันทึกแล้ว'
    const movedDate = bookingEditDate.value
    closeBookingEdit()
    if (movedDate) {
      selectedBookingDate.value = movedDate
      date.value = movedDate
    }
    await reloadBookingViews()
  } catch (error) {
    bookingEditError.value = error?.response?.data?.error || 'บันทึกไม่สำเร็จ'
  } finally {
    bookingEditSaving.value = false
  }
}

async function confirmPayment(id) {
  const ok = await adminSwal.fire({
    title: 'ยืนยันชำระเงิน',
    text: 'ลูกค้าโอนเงินแล้วใช่ไหม',
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'ยืนยัน',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    const { data } = await api.patch(`/api/admin/bookings/${id}/confirm-payment`)
    message.value = data?.message || 'ยืนยันชำระเงินสำเร็จ'
    await reloadBookingViews()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'ยืนยันชำระเงินไม่สำเร็จ'
  }
}

async function revertPayment(id) {
  const ok = await adminSwal.fire({
    title: 'เปลี่ยนเป็นรอชำระเงิน',
    text: 'คิวจะกลับไปสถานะยังไม่ชำระ และเริ่มนับเวลาชำระใหม่',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ยืนยัน',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    const { data } = await api.patch(`/api/admin/bookings/${id}/revert-payment`)
    message.value = data?.message || 'เปลี่ยนเป็นรอชำระเงินแล้ว'
    await reloadBookingViews()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'เปลี่ยนสถานะไม่สำเร็จ'
  }
}

async function useCoupon() {
  message.value = ''
  errorMessage.value = ''
  const code = String(useCouponCode.value || '').trim().toUpperCase()
  if (!code) {
    errorMessage.value = 'กรุณากรอกรหัสคูปอง'
    return
  }

  const ok = await adminSwal.fire({
    title: 'ยืนยันใช้คูปอง',
    text: `ใช้คูปองรหัส ${code} ใช่ไหม`,
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'ยืนยันใช้',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return

  try {
    const { data } = await api.patch('/api/admin/coupons/use', { coupon_code: code })
    message.value = data?.message || 'ใช้คูปองเรียบร้อยแล้ว'
    useCouponCode.value = ''
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'ใช้คูปองไม่สำเร็จ'
  }
}

async function cancelUnpaid(id) {
  const ok = await adminSwal.fire({
    title: 'ยืนยันยกเลิกคิว',
    text: 'ลูกค้าไม่ชำระเงิน ต้องการยกเลิกคิวนี้ใช่ไหม',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ยืนยันยกเลิก',
    cancelButtonText: 'ปิด',
  })
  if (!ok.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    const { data } = await api.patch(`/api/admin/bookings/${id}/cancel-unpaid`)
    message.value = data?.message || 'ยกเลิกคิวที่ยังไม่ชำระเงินแล้ว'
    await reloadBookingViews()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'ยกเลิกคิวไม่สำเร็จ'
  }
}

async function cancelPaid(id) {
  const ok = await adminSwal.fire({
    title: 'ยืนยันยกเลิกคิวชำระแล้ว',
    html: 'ใช้กรณีลูกค้าขอเลื่อนวัน/ยกเลิกคิว<br>ช่วงเวลานี้จะว่างให้จองใหม่ได้',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ยืนยันยกเลิก',
    cancelButtonText: 'ปิด',
  })
  if (!ok.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    const { data } = await api.patch(`/api/admin/bookings/${id}/cancel-paid`)
    message.value = data?.message || 'ยกเลิกคิวชำระแล้วแล้ว'
    await reloadBookingViews()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'ยกเลิกคิวไม่สำเร็จ'
  }
}

async function deleteBooking(id) {
  const ok = await adminSwal.fire({
    title: 'ลบรายการจอง',
    text: 'ลบคิวที่ยกเลิกแล้วออกจากระบบ ใช่ไหม? ไม่สามารถกู้คืนได้',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ลบ',
    cancelButtonText: 'ยกเลิก',
    confirmButtonColor: '#C45C5C',
  })
  if (!ok.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    const { data } = await api.delete(`/api/admin/bookings/${id}`)
    message.value = data?.message || 'ลบรายการจองแล้ว'
    await reloadBookingViews()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'ลบรายการจองไม่สำเร็จ'
  }
}

async function restoreBooking(item) {
  const result = await adminSwal.fire({
    title: 'คืนสถานะจอง',
    html: `คืนคิวที่ยกเลิกแล้วกลับมาใช้งานได้อีกครั้ง<br>เลือกสถานะหลังคืน<br><small class="muted">ถ้าเลือก${BOOKING_STATUS.awaiting_payment.label} ระบบจะเริ่มนับเวลาชำระใหม่</small>`,
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: BOOKING_STATUS.awaiting_payment.label,
    cancelButtonText: 'ปิด',
    showDenyButton: true,
    denyButtonText: `${BOOKING_STATUS.pending.label} (${CALENDAR_PAID_LABEL})`,
  })
  if (!result.isConfirmed && !result.isDenied) return

  const restoreStatus = result.isDenied ? 'pending' : 'awaiting_payment'
  message.value = ''
  errorMessage.value = ''
  try {
    await submitRestoreBooking(item, restoreStatus)
  } catch (error) {
    if (isRestoreSlotConflict(error)) {
      await openRestoreTimePicker(
        item,
        restoreStatus,
        error?.response?.data?.error || 'เวลาเดิมมีคนจองแล้ว กรุณาเลือกวันหรือเวลาใหม่'
      )
      return
    }
    errorMessage.value = error?.response?.data?.error || 'คืนสถานะจองไม่สำเร็จ'
  }
}

async function loadBookingAddDayData({ preserveForm = false } = {}) {
  if (!selectedBookingDate.value) return
  if (!preserveForm) bookingAddLoading.value = true
  try {
    const date = selectedBookingDate.value
    const addDayParams = bookingAddStaffId.value ? { date, staff_id: bookingAddStaffId.value } : { date }
    const [hoursRes, optionsRes, extraRes, dayHoursRes, dayRes, closedRes] = await Promise.all([
      api.get('/api/bookings/shop-hours'),
      api.get('/api/bookings/options', { params: { date } }),
      api.get('/api/bookings/extra-hours', { params: { from: date, to: date } }),
      api.get('/api/bookings/day-hours', { params: addDayParams }),
      api.get('/api/bookings', { params: { date } }),
      api.get('/api/bookings/day-closure', { params: addDayParams }),
    ])
    shopOpenHour.value = normalizeShopOpenHour(hoursRes.data?.open_hour)
    shopLastBookingHour.value = normalizeShopLastBookingHour(
      hoursRes.data?.last_booking_hour,
      shopOpenHour.value,
      bookingSlotHours.value
    )
    bookingAddExtraHours.value = extraRes.data || []
    bookingAddDayHours.value = dayHoursRes.data || []
    bookingAddDayClosed.value = Boolean(closedRes.data?.closed)
    bookingAddSlotBookings.value = dayRes.data?.bookings || []
    bookingAddSlotBlocks.value = dayRes.data?.blocks || []
    const hourOpts = bookingAddHourOptions.value
    if (!preserveForm || !hourOpts.some((opt) => opt.key === bookingAddSlotKey.value)) {
      bookingAddSlotKey.value = hourOpts[0]?.key || ''
    }
    const normalized = normalizeBookingOptionsResponse(optionsRes.data)
    bookingAddOptions.value = normalized.options
    bookingAddCategories.value = normalized.categories
    const availableIds = new Set(bookingAddOptions.value.map((o) => String(o.id)))
    let selected = preserveForm
      ? bookingAddSelectedIds.value.filter((id) => availableIds.has(String(id)))
      : []
    for (const opt of bookingAddOptions.value) {
      if (opt.is_required && optionBookableOnDate(opt, date) && !selected.includes(String(opt.id))) {
        selected.push(String(opt.id))
      }
    }
    bookingAddSelectedIds.value = selected
    syncCategorySelection(
      bookingAddCategories.value,
      bookingAddOptions.value,
      date,
      bookingAddSelectedCategoryId
    )
  } catch (error) {
    bookingAddError.value = error?.response?.data?.error || 'โหลดข้อมูลไม่สำเร็จ'
  } finally {
    if (!preserveForm) bookingAddLoading.value = false
  }
}

async function openBookingAdd() {
  if (!selectedBookingDate.value) return
  bookingAddUserId.value = ''
  bookingAddUserQuery.value = ''
  bookingAddStaffId.value = ''
  bookingAddSlotKey.value = ''
  bookingAddStatus.value = selectedBookingDate.value < todayYmd() ? 'done' : 'pending'
  bookingAddTotal.value = ''
  bookingAddCompletionPoints.value = 0
  bookingAddSelectedIds.value = []
  bookingAddOptions.value = []
  bookingAddCategories.value = []
  bookingAddSelectedCategoryId.value = ''
  bookingAddExtraHours.value = []
  bookingAddDayHours.value = []
  bookingAddDayClosed.value = false
  bookingAddSlotBookings.value = []
  bookingAddSlotBlocks.value = []
  bookingAddError.value = ''
  bookingAddUserResults.value = []
  bookingAddOpen.value = true
  await Promise.all([
    searchBookingUsers('add'),
    loadAdminStaff(),
  ])
  await loadBookingAddDayData()
}

function onBookingAddStaffChange() {
  bookingAddError.value = ''
  const allowed = bookingAddStaffOptionIds.value
  if (allowed) {
    bookingAddSelectedIds.value = bookingAddSelectedIds.value.filter((id) => {
      const opt = bookingAddOptions.value.find((item) => String(item.id) === String(id))
      return Boolean(opt?.is_required) || allowed.has(String(id))
    })
  }
  const hourOpts = bookingAddHourOptions.value
  if (!hourOpts.some((opt) => opt.key === bookingAddSlotKey.value)) {
    bookingAddSlotKey.value = hourOpts[0]?.key || ''
  }
  loadBookingAddDayData({ preserveForm: true })
}

function closeBookingAdd() {
  bookingAddOpen.value = false
}

async function saveBookingAdd() {
  if (!selectedBookingDate.value) return
  if (!bookingAddUserId.value) {
    bookingAddError.value = 'กรุณาเลือกลูกค้า'
    return
  }
  if (bookingAddHasStaff.value && !bookingAddStaffId.value) {
    bookingAddError.value = 'กรุณาเลือกช่าง'
    return
  }
  if (!bookingAddSelectedIds.value.length) {
    bookingAddError.value = 'กรุณาเลือกบริการอย่างน้อย 1 รายการ'
    return
  }
  if (bookingAddStatus.value === 'done') {
    const total = Number(bookingAddTotal.value)
    if (bookingAddTotal.value === '' || !Number.isFinite(total) || total < 0) {
      bookingAddError.value = `สถานะ${BOOKING_STATUS.done.label}ต้องระบุยอดเงิน`
      return
    }
    if (couponManualCompletionPoints.value) {
      const completionPoints = Number(bookingAddCompletionPoints.value)
      if (!Number.isInteger(completionPoints) || completionPoints < 0) {
        bookingAddError.value = 'แต้มต้องเป็นจำนวนเต็มที่ไม่ติดลบ'
        return
      }
    }
  }

  bookingAddSaving.value = true
  bookingAddError.value = ''
  try {
    const slot = parseSlotKey(bookingAddSlotKey.value)
    if (!slot) {
      bookingAddError.value = 'กรุณาเลือกเวลา'
      bookingAddSaving.value = false
      return
    }
    const payload = {
      user_id: bookingAddUserId.value,
      booking_date: selectedBookingDate.value,
      start_hour: slot.startHour,
      start_minute: slot.startMinute,
      end_hour: slot.endHour,
      end_minute: slot.endMinute,
      nailoption_ids: bookingAddSelectedIds.value,
      status: bookingAddStatus.value,
    }
    if (bookingAddStaffId.value) payload.staff_id = bookingAddStaffId.value
    if (bookingAddTotal.value !== '') {
      payload.total = Number(bookingAddTotal.value)
    }
    if (bookingAddStatus.value === 'done' && couponManualCompletionPoints.value) {
      payload.completion_points = Number(bookingAddCompletionPoints.value) || 0
    }
    const { data } = await api.post('/api/admin/bookings', payload)
    message.value = data?.message || 'เพิ่มคิวแล้ว'
    closeBookingAdd()
    await reloadBookingViews()
    if (bookingAddStatus.value === 'done') {
      await auth.fetchMe().catch(() => null)
    }
  } catch (error) {
    bookingAddError.value = error?.response?.data?.error || 'เพิ่มคิวไม่สำเร็จ'
  } finally {
    bookingAddSaving.value = false
  }
}

function optionCountForDate(iso) {
  return nailOptions.value.filter((item) => optionBookableOnDate(item, iso)).length
}

function serviceDayColor(iso) {
  return colorForDate(nailOptions.value, iso)
}

function serviceDayStyle(iso) {
  return dayTintStyle(serviceDayColor(iso))
}

function setOptionColor(color) {
  optionForm.value.color = color
  optionFormUseColor.value = true
}

const serviceMonthLabel = computed(() => {
  const [y, m] = serviceMonth.value.split('-').map(Number)
  return `${serviceThMonths[m - 1]} ${y + 543}`
})

const serviceCalendarWeeks = computed(() => buildCalendarWeeks(serviceMonth.value))

function sortByDisplayOrder(items) {
  return [...items].sort((a, b) => {
    const orderDiff = (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0)
    if (orderDiff !== 0) return orderDiff
    return String(a.option_name || '').localeCompare(String(b.option_name || ''), 'th')
  })
}

const selectedDayOptions = computed(() => {
  if (!selectedServiceDate.value) return []
  return sortByDisplayOrder(
    nailOptions.value.filter((item) => optionVisibleOnDate(item, selectedServiceDate.value))
  )
})

const everyDayOptions = computed(() =>
  sortByDisplayOrder(
    nailOptions.value.filter((item) => !formatDateKey(item.show_from_date) && !formatDateKey(item.show_to_date))
  )
)

const activeLocationPresets = computed(() =>
  serviceLocations.value.filter((loc) => loc.is_active)
)
const activeServiceCategories = computed(() =>
  serviceCategories.value.filter((cat) => cat.is_active)
)

const optionEditScopeLabel = computed(() => {
  if (!optionForm.value.id) return ''
  const from = String(optionForm.value.show_from_date || '').trim()
  const to = String(optionForm.value.show_to_date || '').trim()
  if (!from && !to) return 'แสดงทุกวัน'
  if (from && to && from === to) return `วันที่ ${formatServiceDateLabel(from)}`
  if (from && to) return `${formatServiceDateLabel(from)} – ${formatServiceDateLabel(to)}`
  if (from) return `ตั้งแต่ ${formatServiceDateLabel(from)}`
  return ''
})

function formatServiceDateLabel(iso) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} ${serviceThMonths[m - 1]} ${y + 543}`
}

function formatCreatedAt(value) {
  if (!value) return '-'
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return '-'
  return dt.toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function shiftServiceMonth(delta) {
  const [y, m] = serviceMonth.value.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  serviceMonth.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function openServiceDay(iso) {
  selectedServiceDate.value = iso
  resetOptionFormForDay()
  message.value = ''
  errorMessage.value = ''
}

function closeServiceDay() {
  selectedServiceDate.value = ''
  showEveryDayForm.value = false
  showMonthForm.value = false
  resetOptionForm()
}

function monthDateBounds(ym = todayYm()) {
  const [y, m] = String(ym).split('-').map(Number)
  if (!y || !m) return { from: '', to: '' }
  const lastDay = new Date(y, m, 0).getDate()
  const mm = String(m).padStart(2, '0')
  return {
    from: `${y}-${mm}-01`,
    to: `${y}-${mm}-${String(lastDay).padStart(2, '0')}`,
  }
}

function resetOptionForm() {
  optionFormUseColor.value = false
  optionForm.value = {
    id: null,
    option_name: '',
    description: '',
    price: 0,
    duration_min: 60,
    is_active: true,
    is_required: false,
    color: '#C4847A',
    show_from_date: '',
    show_to_date: '',
    category_id: '',
  }
}

function resetOptionFormForDay() {
  optionFormUseColor.value = false
  optionForm.value = {
    id: null,
    option_name: '',
    description: '',
    price: 0,
    duration_min: 60,
    is_active: true,
    is_required: false,
    color: '#C4847A',
    show_from_date: selectedServiceDate.value,
    show_to_date: selectedServiceDate.value,
    category_id: '',
  }
}

function openEveryDayOptionForm() {
  selectedServiceDate.value = ''
  showMonthForm.value = false
  showEveryDayForm.value = true
  resetOptionForm()
  message.value = ''
  errorMessage.value = ''
  focusAdminModal('admin-option-add-everyday-modal', 'input[type="text"]')
}

function closeEveryDayForm() {
  showEveryDayForm.value = false
  resetOptionForm()
}

function openMonthOptionForm() {
  selectedServiceDate.value = ''
  showEveryDayForm.value = false
  showMonthForm.value = true
  resetOptionForm()
  const { from, to } = monthDateBounds(todayYm())
  optionForm.value.show_from_date = from
  optionForm.value.show_to_date = to
  message.value = ''
  errorMessage.value = ''
  focusAdminModal('admin-option-add-month-modal', 'input[type="text"]')
}

function closeMonthForm() {
  showMonthForm.value = false
  resetOptionForm()
}

function optionShowRangeText(item) {
  const from = formatDateKey(item.show_from_date)
  const to = formatDateKey(item.show_to_date)
  if (!from && !to) return 'แสดงทุกวัน'
  if (from && to && from === to) {
    const [, mm, dd] = from.split('-').map(Number)
    return `วันที่ ${dd} ${serviceThMonths[mm - 1]}`
  }
  if (from && to) return `แสดง ${from} ถึง ${to}`
  if (from) return `แสดงตั้งแต่ ${from}`
  return `แสดงถึง ${to}`
}

function optionDeleteLabel(item) {
  const from = formatDateKey(item.show_from_date)
  const to = formatDateKey(item.show_to_date)
  if (from && (!to || from === to)) {
    const [, mm, dd] = from.split('-').map(Number)
    return `${item.option_name} (วันที่ ${dd} ${serviceThMonths[mm - 1]})`
  }
  if (from && to) return `${item.option_name} (${from} ถึง ${to})`
  return item.option_name
}

function isLocationPresetName(name) {
  return serviceLocations.value.some((loc) => loc.name === name)
}

function locationExistsOnDay(name) {
  if (!selectedServiceDate.value) return false
  return selectedDayOptions.value.some((item) => item.option_name === name)
}

async function addLocationPreset(preset) {
  if (!selectedServiceDate.value) return
  if (locationExistsOnDay(preset.name)) {
    await adminSwal.fire({
      title: 'มีสถานที่นี้แล้ว',
      text: `วันนี้มี "${preset.name}" อยู่แล้ว`,
      icon: 'info',
      confirmButtonText: 'ตกลง',
    })
    return
  }

  const ok = await adminSwal.fire({
    title: 'เพิ่มสถานที่',
    text: `เพิ่ม "${preset.name}" สำหรับ ${formatServiceDateLabel(selectedServiceDate.value)} ใช่ไหม`,
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'เพิ่ม',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    const iso = selectedServiceDate.value
    await api.post('/api/admin/nailoptions', {
      option_name: preset.name,
      description: preset.description || `สถานที่ให้บริการ ${preset.name}`,
      price: 0,
      duration_min: 0,
      is_active: true,
      is_required: true,
      color: preset.color,
      show_from_date: iso,
      show_to_date: iso,
    })
    message.value = `เพิ่มสถานที่ "${preset.name}" แล้ว`
    resetOptionFormForDay()
    await loadNailOptions()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'เพิ่มสถานที่ไม่สำเร็จ'
  }
}

function resetLocationForm() {
  locationForm.value = {
    id: null,
    name: '',
    color: '#C4847A',
    description: '',
    map_url: '',
    is_active: true,
    sort_order: serviceLocations.value.length,
  }
}

function setLocationColor(color) {
  locationForm.value.color = color
}

async function loadServiceCategories() {
  try {
    const { data } = await api.get('/api/admin/service-categories')
    serviceCategories.value = data || []
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดหมวดหมู่ไม่สำเร็จ'
  }
}

function resetCategoryForm() {
  categoryForm.value = {
    id: null,
    name: '',
    description: '',
    is_active: true,
    sort_order: serviceCategories.value.length,
  }
}

function startEditCategory(item) {
  categoryForm.value = {
    id: item.id,
    name: item.name,
    description: item.description || '',
    is_active: Boolean(item.is_active),
    sort_order: Number(item.sort_order) || 0,
  }
  focusAdminModal('admin-category-edit-modal', 'input[type="text"]')
}

async function saveServiceCategory() {
  const name = String(categoryForm.value.name || '').trim()
  if (!name) {
    errorMessage.value = 'กรุณาระบุชื่อหมวดหมู่'
    return
  }

  const isEdit = Boolean(categoryForm.value.id)
  const ok = await confirmAdminSave(
    isEdit ? 'ยืนยันแก้ไขหมวดหมู่' : 'ยืนยันเพิ่มหมวดหมู่',
    `${isEdit ? 'แก้ไข' : 'เพิ่ม'} "${name}" ใช่ไหม`
  )
  if (!ok) return

  message.value = ''
  errorMessage.value = ''
  const payload = {
    name,
    description: String(categoryForm.value.description || '').trim() || null,
    is_active: Boolean(categoryForm.value.is_active),
    sort_order: Number(categoryForm.value.sort_order) || 0,
  }

  try {
    if (isEdit) {
      await api.patch(`/api/admin/service-categories/${categoryForm.value.id}`, payload)
      message.value = 'แก้ไขหมวดหมู่แล้ว'
    } else {
      await api.post('/api/admin/service-categories', payload)
      message.value = 'เพิ่มหมวดหมู่แล้ว'
    }
    resetCategoryForm()
    await loadServiceCategories()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'บันทึกหมวดหมู่ไม่สำเร็จ'
  }
}

async function removeServiceCategory(item) {
  const ok = await adminSwal.fire({
    title: 'ยืนยันลบหมวดหมู่',
    text: `ลบ "${item.name}" ใช่ไหม (บริการในหมวดนี้จะไม่มีหมวด)`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ลบ',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    await api.delete(`/api/admin/service-categories/${item.id}`)
    message.value = 'ลบหมวดหมู่แล้ว'
    if (categoryForm.value.id === item.id) resetCategoryForm()
    await Promise.all([loadServiceCategories(), loadNailOptions()])
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'ลบหมวดหมู่ไม่สำเร็จ'
  }
}

async function loadServiceLocations() {
  try {
    const { data } = await api.get('/api/admin/service-locations')
    serviceLocations.value = data
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดรายการสถานที่ไม่สำเร็จ'
  }
}

function startEditLocation(item) {
  locationForm.value = {
    id: item.id,
    name: item.name,
    color: item.color && isValidHexColor(item.color) ? item.color : '#C4847A',
    description: item.description || '',
    map_url: item.map_url || '',
    is_active: Boolean(item.is_active),
    sort_order: Number(item.sort_order) || 0,
  }
  focusAdminModal('admin-location-edit-modal', 'input[type="text"]')
}

async function saveServiceLocation() {
  const name = String(locationForm.value.name || '').trim()
  if (!name) {
    errorMessage.value = 'กรุณาระบุชื่อสถานที่'
    return
  }
  const colorValue = String(locationForm.value.color || '').trim()
  if (!isValidHexColor(colorValue)) {
    errorMessage.value = 'รูปแบบสีไม่ถูกต้อง ใช้ #RRGGBB'
    return
  }

  const isEdit = Boolean(locationForm.value.id)
  const ok = await confirmAdminSave(
    isEdit ? 'ยืนยันแก้ไขสถานที่' : 'ยืนยันเพิ่มสถานที่',
    `${isEdit ? 'แก้ไข' : 'เพิ่ม'} "${name}" ใช่ไหม`
  )
  if (!ok) return

  message.value = ''
  errorMessage.value = ''
  const payload = {
    name,
    color: colorValue,
    description: String(locationForm.value.description || '').trim() || null,
    map_url: String(locationForm.value.map_url || '').trim() || null,
    is_active: Boolean(locationForm.value.is_active),
    sort_order: Number(locationForm.value.sort_order) || 0,
  }

  try {
    if (isEdit) {
      await api.patch(`/api/admin/service-locations/${locationForm.value.id}`, payload)
      message.value = 'แก้ไขสถานที่แล้ว'
    } else {
      await api.post('/api/admin/service-locations', payload)
      message.value = 'เพิ่มสถานที่แล้ว'
    }
    resetLocationForm()
    await loadServiceLocations()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'บันทึกสถานที่ไม่สำเร็จ'
  }
}

async function removeServiceLocation(item) {
  const ok = await adminSwal.fire({
    title: 'ลบสถานที่',
    text: `ลบ "${item.name}" จากรายการปุ่มลัด ใช่ไหม (บริการที่สร้างไปแล้วไม่หาย)`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ลบ',
    cancelButtonText: 'ยกเลิก',
    confirmButtonColor: '#C45C5C',
  })
  if (!ok.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    await api.delete(`/api/admin/service-locations/${item.id}`)
    message.value = `ลบสถานที่ "${item.name}" แล้ว`
    if (locationForm.value.id === item.id) resetLocationForm()
    await loadServiceLocations()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'ลบสถานที่ไม่สำเร็จ'
  }
}

function resetClipForm() {
  clipForm.value = {
    id: null,
    tiktok_url: '',
    title: '',
    is_active: true,
  }
}

function onShowcaseThumbError(id) {
  showcaseThumbFailed.value = new Set([...showcaseThumbFailed.value, id])
}

async function loadShowcaseClips() {
  try {
    const { data } = await api.get('/api/admin/showcase-clips')
    showcaseClips.value = data || []
    showcaseThumbFailed.value = new Set()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดรายการคลิปไม่สำเร็จ'
  }
}

function startEditClip(item) {
  clipForm.value = {
    id: item.id,
    tiktok_url: item.tiktok_url,
    title: item.title || '',
    is_active: Boolean(item.is_active),
  }
  focusAdminModal('admin-clip-edit-modal', 'input[type="url"]')
}

async function saveShowcaseClip() {
  const tiktok_url = String(clipForm.value.tiktok_url || '').trim()
  if (!tiktok_url) {
    errorMessage.value = 'กรุณาวางลิงก์ TikTok หรือ Instagram'
    return
  }

  const isEdit = Boolean(clipForm.value.id)
  const label = String(clipForm.value.title || '').trim() || tiktok_url
  const ok = await confirmAdminSave(
    isEdit ? 'ยืนยันแก้ไขคลิป' : 'ยืนยันเพิ่มคลิป',
    `${isEdit ? 'แก้ไข' : 'เพิ่ม'} "${label}" ใช่ไหม`
  )
  if (!ok) return

  message.value = ''
  errorMessage.value = ''

  const payload = {
    tiktok_url,
    title: String(clipForm.value.title || '').trim(),
    is_active: Boolean(clipForm.value.is_active),
  }

  try {
    if (isEdit) {
      await api.patch(`/api/admin/showcase-clips/${clipForm.value.id}`, payload)
      message.value = 'แก้ไขคลิปแล้ว'
    } else {
      await api.post('/api/admin/showcase-clips', payload)
      message.value = 'เพิ่มคลิปแล้ว'
    }
    resetClipForm()
    await loadShowcaseClips()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'บันทึกคลิปไม่สำเร็จ'
  }
}

async function removeShowcaseClip(item) {
  const ok = await adminSwal.fire({
    title: 'ลบคลิป',
    text: 'ลบคลิปนี้ออกจากหน้ารีวิว ใช่ไหม',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ลบ',
    cancelButtonText: 'ยกเลิก',
    confirmButtonColor: '#C45C5C',
  })
  if (!ok.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    await api.delete(`/api/admin/showcase-clips/${item.id}`)
    message.value = 'ลบคลิปแล้ว'
    if (clipForm.value.id === item.id) resetClipForm()
    await loadShowcaseClips()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'ลบคลิปไม่สำเร็จ'
  }
}

async function moveShowcaseClip(item, direction) {
  message.value = ''
  errorMessage.value = ''
  try {
    await api.patch(`/api/admin/showcase-clips/${item.id}/move`, { direction })
    await loadShowcaseClips()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'จัดลำดับไม่สำเร็จ'
  }
}

async function toggleShowcaseClip(item) {
  message.value = ''
  errorMessage.value = ''
  try {
    await api.patch(`/api/admin/showcase-clips/${item.id}`, {
      is_active: !item.is_active,
    })
    await loadShowcaseClips()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'อัปเดตสถานะไม่สำเร็จ'
  }
}

async function refreshShowcaseThumbnail(item) {
  message.value = ''
  errorMessage.value = ''
  try {
    const { data } = await api.post(`/api/admin/showcase-clips/${item.id}/refresh-thumbnail`)
    message.value = data?.message || 'ดึงรูปปกแล้ว'
    await loadShowcaseClips()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'ดึงรูปปกไม่สำเร็จ'
  }
}

async function loadNailOptions() {
  try {
    const { data } = await api.get('/api/admin/nailoptions')
    nailOptions.value = data
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'โหลดรายการบริการไม่สำเร็จ'
  } finally {
    nailOptionsLoaded.value = true
  }
}

async function moveNailOption(item, direction, { date = '', everyday = false } = {}) {
  message.value = ''
  errorMessage.value = ''
  try {
    const payload = { direction }
    if (everyday) payload.scope = 'everyday'
    else if (date) payload.date = date
    await api.patch(`/api/admin/nailoptions/${item.id}/move`, payload)
    await loadNailOptions()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'จัดลำดับไม่สำเร็จ'
  }
}

function startEditOption(item) {
  const from = formatDateKey(item.show_from_date)
  const to = formatDateKey(item.show_to_date)
  showEveryDayForm.value = false
  showMonthForm.value = false
  optionFormUseColor.value = isValidHexColor(item.color)
  optionForm.value = {
    id: item.id,
    option_name: item.option_name,
    description: item.description || '',
    price: Number(item.price),
    duration_min: Number(item.duration_min),
    is_active: Boolean(item.is_active),
    is_required: Boolean(item.is_required),
    color: item.color && isValidHexColor(item.color) ? item.color : '#C4847A',
    show_from_date: from || '',
    show_to_date: to || '',
    category_id: item.category_id || '',
  }
  focusAdminModal('admin-option-edit-modal', 'input[type="text"]')
}

async function saveNailOption() {
  const name = String(optionForm.value.option_name || '').trim()
  if (!name) {
    errorMessage.value = 'กรุณากรอกชื่อบริการ'
    return
  }

  const isEdit = Boolean(optionForm.value.id)
  let showFrom = String(optionForm.value.show_from_date || '').trim()
  let showTo = String(optionForm.value.show_to_date || '').trim()
  if (!isEdit && selectedServiceDate.value) {
    showFrom = selectedServiceDate.value
    showTo = selectedServiceDate.value
  }
  if (!isEdit && showMonthForm.value) {
    if (!showFrom || !showTo) {
      errorMessage.value = 'กรุณาระบุวันที่เริ่มและวันที่สิ้นสุด'
      return
    }
  }
  if (showFrom && showTo && showFrom > showTo) {
    errorMessage.value = 'วันเริ่มแสดงต้องไม่เกินวันสิ้นสุดแสดง'
    return
  }
  const colorValue = optionFormUseColor.value
    ? String(optionForm.value.color || '').trim()
    : ''
  if (optionFormUseColor.value && !isValidHexColor(colorValue)) {
    errorMessage.value = 'รูปแบบสีไม่ถูกต้อง ใช้ #RRGGBB'
    return
  }

  const ok = await confirmAdminSave(
    isEdit ? 'ยืนยันแก้ไขบริการ' : 'ยืนยันเพิ่มบริการ',
    `${isEdit ? 'แก้ไข' : 'เพิ่ม'} "${name}" ใช่ไหม`
  )
  if (!ok) return

  message.value = ''
  errorMessage.value = ''

  const payload = {
    option_name: name,
    description: String(optionForm.value.description || '').trim() || null,
    price: Number(optionForm.value.price),
    duration_min: Number(optionForm.value.duration_min),
    is_active: Boolean(optionForm.value.is_active),
    is_required: Boolean(optionForm.value.is_required),
    color: optionFormUseColor.value ? colorValue : null,
    show_from_date: showFrom || null,
    show_to_date: showTo || null,
    category_id: optionForm.value.category_id || null,
  }

  try {
    if (isEdit) {
      await api.patch(`/api/admin/nailoptions/${optionForm.value.id}`, payload)
      message.value = 'แก้ไขบริการแล้ว'
    } else {
      await api.post('/api/admin/nailoptions', payload)
      message.value = 'เพิ่มบริการแล้ว'
    }
    if (isEdit) {
    resetOptionForm()
    } else if (selectedServiceDate.value) {
      resetOptionFormForDay()
    } else {
      showEveryDayForm.value = false
      showMonthForm.value = false
      resetOptionForm()
    }
    await loadNailOptions()
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'บันทึกบริการไม่สำเร็จ'
  }
}

async function removeNailOption(item) {
  const label = optionDeleteLabel(item)
  const ok = await adminSwal.fire({
    title: 'ยืนยันลบบริการ',
    text: `ลบ "${label}" ใช่ไหม`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ลบ',
    cancelButtonText: 'ยกเลิก',
  })
  if (!ok.isConfirmed) return

  message.value = ''
  errorMessage.value = ''
  try {
    await api.delete(`/api/admin/nailoptions/${item.id}`)
    message.value = 'ลบบริการแล้ว'
    if (optionForm.value.id === item.id) resetOptionForm()
    await loadNailOptions()
  } catch (error) {
    const msg = error?.response?.data?.error || 'ลบบริการไม่สำเร็จ'
    errorMessage.value = msg
    await adminSwal.fire({ title: 'ลบไม่สำเร็จ', text: msg, icon: 'error' })
  }
}

function statusLabel(s) {
  return bookingStatusLabel(s)
}

function backToBooking() {
  router.push(shopPath('/bookings'))
}

function editWebsite() {
  router.push(shopPath('/booking-site/admin'))
}

const shopShareUrl = computed(() => {
  const path = `/${shopSlug.value}/bookings`
  if (typeof window === 'undefined') return path
  return `${window.location.origin}${path}`
})

const websiteShareUrl = computed(() => {
  const path = `/${shopSlug.value}/booking-site`
  if (typeof window === 'undefined') return path
  return `${window.location.origin}${path}`
})

async function shareShopLink() {
  message.value = ''
  errorMessage.value = ''
  const url = shopShareUrl.value
  const title = shopStore.shopName || shopSlug.value
  const text = `จองคิว ${title}`

  try {
    if (navigator.share) {
      await navigator.share({ title, text, url })
      message.value = 'แชร์ลิงก์แล้ว'
      return
    }
    await navigator.clipboard.writeText(url)
    message.value = 'คัดลอกลิงก์ร้านแล้ว'
  } catch (err) {
    if (err?.name === 'AbortError') return
    try {
      await navigator.clipboard.writeText(url)
      message.value = 'คัดลอกลิงก์ร้านแล้ว'
    } catch {
      errorMessage.value = 'แชร์/คัดลอกลิงก์ไม่สำเร็จ'
    }
  }
}

async function shareWebsiteLink() {
  message.value = ''
  errorMessage.value = ''
  const url = websiteShareUrl.value
  try {
    await navigator.clipboard.writeText(url)
    message.value = 'คัดลอกลิงก์เว็บไซต์แล้ว'
  } catch {
    errorMessage.value = 'คัดลอกลิงก์เว็บไซต์ไม่สำเร็จ'
  }
}

async function loadAdminSupportLine() {
  try {
    const { data } = await api.get('/api/admin/support-line')
    adminSupportLineUrl.value = String(data?.url || '').trim()
  } catch {
    adminSupportLineUrl.value = ''
  }
}

function openAdminSupportLine() {
  const url = normalizeLineChatUrl(adminSupportLineUrl.value)
  if (!isShopLineChatConfigured(url)) return
  window.open(url, '_blank', 'noopener,noreferrer')
}

function onShopFeaturesPanelSaved() {
  void shopFeaturesStore.fetchForAdmin()
  void loadAdminSupportLine()
}

async function copyLineWebhookUrl() {
  message.value = ''
  errorMessage.value = ''
  const url = activeLineWebhookCopyUrl.value
  try {
    await navigator.clipboard.writeText(url)
    message.value = 'คัดลอก Webhook URL แล้ว — ไปวางใน LINE Developers ได้เลย'
  } catch {
    errorMessage.value = 'คัดลอก Webhook URL ไม่สำเร็จ'
  }
}

watch(() => shopFeaturesStore.staffEnabled, (enabled) => {
  if (enabled) return
  const hadQueueFilter = Boolean(bookingQueueStaffId.value)
  const hadRevenueFilter = Boolean(revenueStaffId.value)
  bookingQueueStaffId.value = ''
  revenueStaffId.value = ''
  dayHoursStaffId.value = ''
  bookingAddStaffId.value = ''
  if (hadQueueFilter) onBookingQueueStaffChange()
  if (hadRevenueFilter && activeTab.value === 'revenue') loadRevenueSummary()
  if (activeBlocksSection.value === 'day-hours') {
    loadDayHoursMonth()
    if (selectedDayHoursDate.value) loadDayHoursForDate(selectedDayHoursDate.value)
  }
})

watch(activeTab, () => {
  scrollActiveAdminTabIntoView()
})

watch(shopSlug, () => {
  adminLandingPending.value = true
})

watch(
  [visibleAdminTabs, () => shopFeaturesStore.loadedForSlug, shopSlug],
  ([tabs, loadedSlug, slug]) => {
    if (!tabs.length || loadedSlug !== slug) return
    if (adminLandingPending.value) {
      const next = tabs[0].key
      adminLandingPending.value = false
      if (activeTab.value !== next) {
        activeTab.value = next
        primeOpenedAdminTab(next)
      }
      scrollActiveAdminTabIntoView({ smooth: false })
      return
    }
    if (!tabs.some((t) => t.key === activeTab.value)) {
      const next = tabs[0].key
      activeTab.value = next
      primeOpenedAdminTab(next)
    }
    scrollActiveAdminTabIntoView({ smooth: false })
  },
  { immediate: true }
)

watch(visibleSettingsSections, (sections) => {
  if (!sections.some((s) => s.key === activeSettingsSection.value)) {
    activeSettingsSection.value = sections[0]?.key || 'deposit'
  }
})

watch(visibleBlocksSections, (sections) => {
  if (!sections.some((s) => s.key === activeBlocksSection.value)) {
    activeBlocksSection.value = sections[0]?.key || 'shop-hours'
  }
})

onMounted(() => void shopFeaturesStore.fetchForAdmin())
onMounted(() => void loadAdminSupportLine())
onMounted(loadUiSettingsAdmin)
onMounted(loadAllShops)
onMounted(loadShopPresets)
onMounted(loadRenewalBannerSetting)
onMounted(loadBookingCalendarSummary)
onMounted(loadBlocks)
onMounted(loadDepositSetting)
onMounted(loadRegisterShopPinSetting)
onMounted(loadCouponSetting)
onMounted(loadLinePushSetting)
onMounted(loadChatNotifySetting)
onMounted(loadUnpaidAutoCancelSetting)
onMounted(loadNailOptions)
onMounted(loadServiceLocations)
onMounted(loadServiceCategories)
onMounted(loadShopHours)
onMounted(loadDayHoursMonth)
onMounted(loadAdvanceDays)
onMounted(loadBookingDisplay)
onMounted(loadShowcaseClips)
onMounted(() => {
  adminMobileMq = window.matchMedia('(max-width: 640px)')
  updateAdminMobileLayout()
  adminMobileMq.addEventListener('change', updateAdminMobileLayout)
  loadSetupWizardDismissed()
  window.addEventListener(PUSH_DEVICE_STATUS_EVENT, onPushDeviceStatusChanged)
  startBranchUsagePolling()
  window.addEventListener('focus', onAdminWindowFocus)
  window.addEventListener('beforeunload', onAdminBeforeUnload)
  window.addEventListener('resize', updateAdminNavOverflow)
  scrollActiveAdminTabIntoView({ smooth: false })
})
onUnmounted(() => {
  adminMobileMq?.removeEventListener('change', updateAdminMobileLayout)
  window.removeEventListener(PUSH_DEVICE_STATUS_EVENT, onPushDeviceStatusChanged)
  stopBranchUsagePolling()
  window.removeEventListener('focus', onAdminWindowFocus)
  window.removeEventListener('beforeunload', onAdminBeforeUnload)
  window.removeEventListener('resize', updateAdminNavOverflow)
  usersObserver?.disconnect()
  if (userSearchDebounce) clearTimeout(userSearchDebounce)
  clearTimeout(bookingUserSearchTimers.add)
  clearTimeout(bookingUserSearchTimers.edit)
  if (adminToastTimer) clearTimeout(adminToastTimer)
})

onBeforeRouteLeave(async () => {
  if (!uiFormDirty.value) return true
  return confirmLeaveUiDirty()
})

watch(shopSlug, (next, prev) => {
  if (!prev || next === prev) return
  void reloadAdminShopContext()
})

watch(userSearch, () => {
  if (activeTab.value !== 'users') return
  if (userSearchDebounce) clearTimeout(userSearchDebounce)
  userSearchDebounce = setTimeout(() => {
    loadUsers({ reset: true })
  }, 300)
})

watch([activeTab, usersHasMore, usersSentinelRef], () => {
  if (activeTab.value === 'users') {
    nextTick(setupUsersInfiniteScroll)
  }
  if (activeTab.value === 'staff') {
    if (!nailOptionsLoaded.value) loadNailOptions()
    loadAdminStaff()
  }
})
</script>

<template>
  <main class="admin-page">
    <header class="admin-top-bar">
      <div class="admin-brand-wrap">
        <BrandMark show-logo />
        <p class="muted admin-sub">แอดมิน · {{ auth.user?.name || '-' }}</p>
      </div>
      <div class="admin-top-actions">
        <AccountMenuDrawer ref="accountMenuRef" />
        <button
          v-if="shopFeaturesStore.bookingSiteEnabled"
          type="button"
          class="btn admin-site-btn"
          @click="editWebsite"
        >
          <i class="ti ti-pencil" aria-hidden="true"></i>
          แก้ไขเว็บไซต์
        </button>
        <button
          v-if="shopFeaturesStore.bookingSiteEnabled"
          type="button"
          class="btn admin-site-btn"
          @click="shareWebsiteLink"
        >
          <i class="ti ti-link" aria-hidden="true"></i>
          แชร์ลิงก์เว็บไซต์
        </button>
        <button type="button" class="btn admin-share-btn" @click="shareShopLink">
          <i class="ti ti-share-2" aria-hidden="true"></i>
          แชร์ลิงก์ร้าน
        </button>
        <button
          v-if="showAdminSupportLineBtn"
          type="button"
          class="btn admin-support-btn"
          @click="openAdminSupportLine"
        >
          <i class="ti ti-lifebuoy" aria-hidden="true"></i>
          ติดต่อขอความช่วยเหลือ
        </button>
        <button type="button" class="btn admin-back-btn" @click="backToBooking">
          <i class="ti ti-arrow-left" aria-hidden="true"></i>
          กลับจอง
        </button>
      </div>
    </header>

    <button
      v-if="showPushOffBanner"
      type="button"
      class="admin-push-reminder alert-banner warning"
      @click="openAccountMenuForPushHelp"
    >
      <i class="ti ti-bell-off" aria-hidden="true"></i>
      แจ้งเตือนนอกแอปยังปิดอยู่ — กด
      <span class="admin-push-reminder-link">บรรทัดนี้</span>
      เพื่อดูวิธีเปิด
    </button>

    <div
      class="admin-tab-wrap"
      :class="{
        'admin-tab-wrap--fade-left': adminNavOverflow.left,
        'admin-tab-wrap--fade-right': adminNavOverflow.right,
      }"
    >
    <nav
      ref="adminNavRef"
      class="admin-nav"
      aria-label="เมนูแอดมิน"
      @scroll.passive="updateAdminNavOverflow"
    >
      <button
        v-for="tab in visibleAdminTabs"
        :key="tab.key"
        type="button"
        class="tab-btn admin-nav-item"
        :class="{ active: activeTab === tab.key }"
        :aria-current="activeTab === tab.key ? 'page' : undefined"
        @click="switchTab(tab.key)"
      >
        <i class="ti" :class="tab.icon" aria-hidden="true"></i>
        <span>{{ tab.label }}</span>
      </button>
    </nav>
    </div>

    <Teleport to="body">
      <div v-if="adminToastError || adminToastSuccess" class="admin-toast-stack">
        <p v-if="adminToastError" class="admin-toast admin-toast--error" role="alert">
          <i class="ti ti-alert-triangle" aria-hidden="true"></i>
          <span>{{ adminToastError }}</span>
          <button
            type="button"
            class="admin-toast-close"
            aria-label="ปิดข้อความผิดพลาด"
            @click="dismissAdminError"
          >
            <i class="ti ti-x" aria-hidden="true"></i>
          </button>
        </p>
        <p v-if="adminToastSuccess" class="admin-toast admin-toast--success" role="status">
          <i class="ti ti-check" aria-hidden="true"></i>
          <span>{{ adminToastSuccess }}</span>
        </p>
      </div>
    </Teleport>
    <button
      v-if="showBranchUsageExpiredBanner && activeTab !== 'renewal'"
      type="button"
      class="admin-renewal-reminder alert-banner error"
      @click="openRenewalTab"
    >
      <i class="ti ti-alert-circle" aria-hidden="true"></i>
      สาขานี้หมดระยะเวลาใช้งานแล้ว ({{ formatUsageExpiryDate(currentBranchUsage.usage_expires_at) }}) — ลูกค้าไม่สามารถจองได้ ·
      <span class="admin-renewal-reminder-link">กดที่นี่เพื่อต่ออายุ</span>
    </button>
    <button
      v-else-if="showBranchUsageWarningBanner && activeTab !== 'renewal'"
      type="button"
      class="admin-renewal-reminder alert-banner"
      :class="currentBranchUsage.usage_days_remaining <= 3 ? 'error' : 'warning'"
      @click="openRenewalTab"
    >
      <i class="ti ti-alert-triangle" aria-hidden="true"></i>
      ระยะเวลาใช้งานเหลือ {{ currentBranchUsage.usage_days_remaining }} วัน (หมดอายุ {{ formatUsageExpiryDate(currentBranchUsage.usage_expires_at) }}) ·
      <span class="admin-renewal-reminder-link">กดที่นี่เพื่อต่ออายุ</span>
    </button>

    <div v-if="showSetupWizard" class="admin-setup-wizard card-inner">
      <div class="admin-setup-wizard-head admin-section-head">
        <div>
          <h3>เริ่มตั้งร้าน</h3>
          <p class="muted">ทำตามขั้นตอนด้านล่างเพื่อเปิดรับจองลูกค้า</p>
        </div>
        <button type="button" class="btn admin-setup-dismiss" @click="dismissSetupWizard">ซ่อน</button>
      </div>
      <ol class="admin-setup-steps">
        <li
          v-for="step in setupWizardSteps"
          :key="step.key"
          class="admin-setup-step"
          :class="{ done: step.done, optional: step.optional }"
        >
          <span class="admin-setup-step-label">
            <i class="ti" :class="step.done ? 'ti-circle-check' : 'ti-circle'" aria-hidden="true"></i>
            {{ step.label }}
            <span v-if="step.optional" class="muted">(ไม่บังคับ)</span>
          </span>
          <button v-if="!step.done" type="button" class="btn primary admin-setup-go" @click="step.go()">
            ไปตั้งค่า
          </button>
        </li>
      </ol>
    </div>

    <section v-show="activeTab === 'calendar'" class="admin-section admin-calendar-tab">
      <AdminNailBookingCalendar
        ref="nailCalendarRef"
        :active="activeTab === 'calendar'"
        :staff-enabled="shopFeaturesStore.staffEnabled"
        @add-booking="onNailCalendarAddBooking"
        @edit-booking="onNailCalendarEditBooking"
        @complete-booking="onNailCalendarCompleteBooking"
        @confirm-payment="onNailCalendarConfirmPayment"
        @cancel-unpaid="onNailCalendarCancelUnpaid"
        @cancel-paid="onNailCalendarCancelPaid"
        @restore-booking="onNailCalendarRestoreBooking"
        @delete-booking="onNailCalendarDeleteBooking"
        @changed="onNailCalendarChanged"
      />
    </section>

    <section v-show="activeTab === 'bookings'" class="admin-section">
      <label v-if="shopFeaturesStore.staffEnabled && adminStaffList.some((item) => !item.is_default)" class="admin-label-grow queue-staff-filter">
        ดูคิวของ
        <select v-model="bookingQueueStaffId" class="admin-input" @change="onBookingQueueStaffChange">
          <option value="">ทั้งร้าน</option>
          <option v-for="staff in adminStaffList.filter((item) => !item.is_default)" :key="staff.id" :value="staff.id">
            {{ staff.name }}{{ staff.is_active === false ? ' (ปิดรับคิว)' : '' }}
          </option>
        </select>
      </label>
      <template v-if="!selectedBookingDate">
        <div class="admin-section-head">
          <h3>จัดการคิวตามวัน</h3>
          <p v-if="isMainShop" class="muted">กดวันที่เพื่อดูคิว · เพิ่ม/แก้/จบคิว · เปิดปิดวันจอง และตั้งเวลาจองในหน้าเดียว</p>
          <p v-else class="muted">กดวันที่เพื่อดูคิว</p>
        </div>

        <div class="service-cal-nav">
          <button type="button" class="btn service-cal-nav-btn" @click="shiftBookingMonth(-1)" aria-label="ดูเดือนก่อนหน้าในปฏิทินคิว">
            <i class="ti ti-chevron-left" aria-hidden="true"></i>
          </button>
          <span class="service-cal-month">{{ bookingMonthLabel }}</span>
          <button type="button" class="btn service-cal-nav-btn" @click="shiftBookingMonth(1)" aria-label="ดูเดือนถัดไปในปฏิทินคิว">
            <i class="ti ti-chevron-right" aria-hidden="true"></i>
          </button>
        </div>

        <div class="service-cal-weekdays">
          <span v-for="wd in serviceWeekdays" :key="`bk-${wd}`" class="service-cal-wd">{{ wd }}</span>
        </div>

        <div class="service-cal-grid">
          <div v-for="(week, wi) in bookingCalendarWeeks" :key="`bk-week-${wi}`" class="service-cal-week">
            <button
              v-for="(cell, ci) in week"
              :key="`bk-${wi}-${ci}`"
              type="button"
              class="service-cal-day booking-cal-day"
              :class="{
                empty: !cell,
                today: cell?.isToday && !bookingDayColor(cell.iso),
                'has-bookings': cell && bookingDayHasBookings(cell.iso) && !bookingDayColor(cell.iso),
                'is-closed': isMainShop && cell && dayHoursDayClosed(cell.iso),
              }"
              :style="cell ? bookingDayStyle(cell.iso) : undefined"
              :disabled="!cell"
              @click="cell && openBookingDay(cell.iso)"
            >
              <span v-if="cell" class="service-cal-num">{{ cell.day }}</span>
              <span
                v-if="isMainShop && cell && dayHoursDayClosed(cell.iso)"
                class="day-hours-cal-badge closed"
              >ปิด</span>
              <AdminCalendarStatChips
                v-if="cell && bookingDayHasBookings(cell.iso) && !(isMainShop && dayHoursDayClosed(cell.iso))"
                :items="bookingDayChipItems(cell.iso)"
              />
            </button>
          </div>
        </div>

        <div class="booking-cal-legend" role="group" aria-label="คำอธิบายปฏิทินคิว · ทั้งเดือน">
          <AdminCalendarStatChips legend :items="bookingMonthLegendItems" />
          <span class="booking-cal-legend-total">
            รวม {{ bookingMonthPaidTotal + bookingMonthUnpaidTotal + bookingMonthCancelledTotal }} คิว
          </span>
          <span v-if="isMainShop" class="booking-cal-legend-closed">
            <span class="day-hours-cal-badge closed inline">ปิด</span>
            วันไม่รับคิว
          </span>
        </div>
        <AdminCalendarLocationLegend />

        <AdminBookingPaymentSlips
          :active="activeTab === 'bookings' && !selectedBookingDate"
          :is-super-admin="isSuperAdmin"
          :shop-slug="shopSlug"
          @changed="loadBookingCalendarSummary"
        />
      </template>

      <template v-else>
        <div class="service-day-header">
          <button type="button" class="btn service-back-btn" @click="closeBookingDay">
            <i class="ti ti-arrow-left" aria-hidden="true"></i>
            กลับปฏิทิน
          </button>
          <div>
            <h3>คิววันที่ {{ formatServiceDateLabel(selectedBookingDate) }}</h3>
            <p class="muted">
              <template v-if="isMainShop && selectedDayClosed">ไม่รับคิว · </template>
              {{ CALENDAR_PAID_LABEL }} {{ bookingDayStats(selectedBookingDate).paid_count }} ·
              {{ BOOKING_STATUS.awaiting_payment.label }} {{ bookingDayStats(selectedBookingDate).unpaid_count }} ·
              {{ BOOKING_STATUS.cancelled.label }} {{ bookingDayStats(selectedBookingDate).cancelled_count }}
            </p>
          </div>
          <button type="button" class="btn primary booking-add-btn" @click="openBookingAdd">
            เพิ่มคิว
          </button>
        </div>

      <div class="admin-filter-row">
        <label class="admin-filter-item">
          สถานะ
          <select v-model="status" @change="loadBookings" class="admin-input">
            <option v-for="opt in BOOKING_STATUS_FILTERS" :key="opt.value || 'all'" :value="opt.value">
              {{ opt.label }}
            </option>
          </select>
        </label>
      </div>

      <div v-if="loading" class="state-card">
        <i class="ti ti-loader-2 state-card-icon" aria-hidden="true"></i>
        <span class="state-card-title">กำลังโหลดคิว</span>
      </div>

        <div v-else-if="filtered.length === 0" class="state-card">
          <i class="ti ti-calendar-off state-card-icon" aria-hidden="true"></i>
          <p class="state-card-title">ไม่มีคิวในวันที่เลือก</p>
        </div>
      <div v-for="item in filtered" :key="item.id" class="admin-item">
          <div class="admin-item-body">
            <div class="admin-item-title-row">
              <strong>{{ bookingTimeRange(item) }}</strong>
              <span class="status-pill" :class="`status-pill--${item.status}`">{{ statusLabel(item.status) }}</span>
            </div>
          <p
            class="muted"
            :class="{
              'member-visit-name': item.paid_via === 'membership_visits',
              'member-credit-name': item.paid_via === 'membership_credits',
            }"
          >
            {{ item.user_name }}
            <span v-if="item.paid_via === 'membership_visits'" class="member-pay-tag">เมมเบอร์ครั้ง</span>
            <span v-else-if="item.paid_via === 'membership_credits'" class="member-pay-tag">เมมเบอร์เครดิต</span>
          </p>
          <p v-if="item.user_phone" class="muted">{{ item.user_phone }}</p>
          <p v-if="item.user_gmail" class="muted">{{ item.user_gmail }}</p>
          <p v-if="item.staff_name" class="muted booking-staff-tag"><i class="ti ti-user" aria-hidden="true"></i> {{ item.staff_name }}</p>
          <p class="muted">
            {{
              item.nail_options?.length
                ? item.nail_options.map((opt) => opt.option_name).join(', ')
                : 'ไม่มีบริการ'
            }}
          </p>
            <p class="muted">จองเมื่อ {{ formatCreatedAt(item.created_at) }}</p>
            <p v-if="item.status === 'done'" class="muted tabular-nums">
              ยอด {{ formatBookingTotal(item.total) }}
            </p>
        </div>
          <div class="row admin-booking-actions">
            <button
              type="button"
              class="btn"
              @click="openSendMessageModal({ id: item.user_id, name: item.user_name, email: item.user_email })"
            >
              ส่งข้อความ
            </button>
            <button type="button" class="btn primary" @click="openAdminChat(item.user_id)">
              ไปแชท
            </button>
            <button
              v-if="item.status !== 'cancelled'"
              type="button"
              class="btn"
              @click="editBooking(item)"
            >
              แก้ไขข้อมูล
            </button>
          <button
            v-if="item.status === 'awaiting_payment'"
            class="btn"
            @click="confirmPayment(item.id)"
          >
            ยืนยันชำระเงิน
          </button>
          <button
            v-if="item.status === 'awaiting_payment'"
            class="btn danger"
            @click="cancelUnpaid(item.id)"
          >
            ยกเลิกคิวไม่ชำระ
          </button>
            <button
              v-if="item.status === 'pending'"
              class="btn"
              @click="revertPayment(item.id)"
            >
              เปลี่ยนเป็นรอชำระ
            </button>
          <button
            v-if="item.status === 'pending'"
            class="btn primary"
              @click="markDone(item)"
          >
              ทำเสร็จ{{ !couponManualCompletionPoints && couponCompletionPoints > 0 ? ` +${couponCompletionPoints} แต้ม` : '' }}
          </button>
          <button
            v-if="item.status === 'pending'"
            class="btn danger"
            @click="cancelPaid(item.id)"
          >
            ยกเลิกคิว (เลื่อนวัน)
          </button>
            <button
              v-if="item.status === 'cancelled'"
              type="button"
              class="btn primary"
              @click="restoreBooking(item)"
            >
              คืนสถานะจอง
            </button>
            <button
              v-if="item.status === 'cancelled'"
              class="btn danger"
              @click="deleteBooking(item.id)"
            >
              ลบ
            </button>
        </div>
      </div>

        <AdminBookingPaymentSlips
          :active="activeTab === 'bookings' && !!selectedBookingDate"
          :booking-date="selectedBookingDate || ''"
          :is-super-admin="isSuperAdmin"
          :shop-slug="shopSlug"
          @changed="loadBookings"
        />
      </template>
    </section>

    <section v-show="activeTab === 'revenue'" class="admin-section revenue-section">
      <div class="admin-section-head">
        <h3>สรุปยอดรายเดือน</h3>
        <p class="muted">ยอดมัดจำ ยอดขายเมมเบอร์ และยอดบริการตามวันในเดือนที่เลือก</p>
      </div>

      <label v-if="shopFeaturesStore.staffEnabled && adminStaffList.some((item) => !item.is_default)" class="admin-label-grow queue-staff-filter">
        ดูยอดของ
        <select v-model="revenueStaffId" class="admin-input" @change="loadRevenueSummary">
          <option value="">ทั้งร้าน</option>
          <option v-for="staff in adminStaffList.filter((item) => !item.is_default)" :key="`rev-${staff.id}`" :value="staff.id">
            {{ staff.name }}{{ staff.is_active === false ? ' (ปิดรับคิว)' : '' }}
          </option>
        </select>
      </label>

      <div class="service-cal-nav">
        <button type="button" class="btn service-cal-nav-btn" @click="shiftRevenueMonth(-1)" aria-label="ดูเดือนก่อนหน้าในสรุปยอด">
          <i class="ti ti-chevron-left" aria-hidden="true"></i>
        </button>
        <span class="service-cal-month">{{ revenueMonthLabel }}</span>
        <button type="button" class="btn service-cal-nav-btn" @click="shiftRevenueMonth(1)" aria-label="ดูเดือนถัดไปในสรุปยอด">
          <i class="ti ti-chevron-right" aria-hidden="true"></i>
        </button>
      </div>

      <div v-if="revenueLoading" class="state-card">
        <i class="ti ti-loader-2 state-card-icon" aria-hidden="true"></i>
        <span class="state-card-title">กำลังโหลดยอด</span>
      </div>

      <template v-else>
        <div class="service-cal-weekdays">
          <span v-for="wd in serviceWeekdays" :key="`rev-${wd}`" class="service-cal-wd">{{ wd }}</span>
        </div>

        <div class="service-cal-grid">
          <div v-for="(week, wi) in revenueCalendarWeeks" :key="`rev-week-${wi}`" class="service-cal-week">
            <div
              v-for="(cell, ci) in week"
              :key="`rev-${wi}-${ci}`"
              class="service-cal-day revenue-cal-day"
              :class="{
                empty: !cell,
                today: cell?.isToday && !revenueDayColor(cell.iso),
                'has-revenue': cell && revenueDayHasData(cell.iso) && !revenueDayColor(cell.iso),
              }"
              :style="cell ? revenueDayStyle(cell.iso) : undefined"
            >
              <span v-if="cell" class="service-cal-num">{{ cell.day }}</span>
              <AdminCalendarStatChips
                v-if="cell && revenueDayHasData(cell.iso)"
                :items="revenueDayChipItems(cell.iso)"
              />
            </div>
          </div>
        </div>
        <div class="booking-cal-legend" role="group" aria-label="คำอธิบายปฏิทินสรุปยอด">
          <AdminCalendarStatChips legend :items="revenueLegendItems" />
        </div>
        <AdminCalendarLocationLegend />

        <div class="revenue-month-summary">
          <div class="revenue-summary-grid">
            <div class="revenue-summary-slot revenue-summary-slot--deposit">
              <div class="revenue-summary-slot-head">
                <i class="ti ti-coin" aria-hidden="true"></i>
                <span class="revenue-summary-label">มัดจำรวม</span>
              </div>
              <strong class="revenue-summary-deposit">{{ formatBookingTotal(revenueMonthDepositTotal) }}</strong>
              <span class="muted revenue-summary-sub">
                {{ revenueMonthDepositCount.toLocaleString('th-TH') }} คิวมัดจำ × คนละ
                {{ revenueDepositRate.toLocaleString('th-TH') }} บาท
              </span>
            </div>
            <div class="revenue-summary-slot revenue-summary-slot--membership">
              <div class="revenue-summary-slot-head">
                <i class="ti ti-id" aria-hidden="true"></i>
                <span class="revenue-summary-label">เมมเบอร์รวม</span>
              </div>
              <strong class="revenue-summary-membership">{{ formatBookingTotal(revenueMonthMembershipTotal) }}</strong>
              <span class="muted revenue-summary-sub">
                {{ revenueMonthMembershipCount.toLocaleString('th-TH') }} แพ็กที่ขาย
                <template v-if="revenueStaffId"> · ทั้งร้าน</template>
              </span>
            </div>
            <div class="revenue-summary-slot revenue-summary-slot--total">
              <div class="revenue-summary-slot-head">
                <i class="ti ti-receipt" aria-hidden="true"></i>
                <span class="revenue-summary-label">ยอดบริการรวม</span>
              </div>
              <strong class="revenue-summary-total">{{ formatBookingTotal(revenueMonthTotal) }}</strong>
              <span class="muted revenue-summary-sub">
                {{ revenueMonthDoneCount.toLocaleString('th-TH') }} คิวทำเสร็จ
              </span>
            </div>
            <aside v-if="revenuePrevMonthLabel" class="revenue-summary-slot revenue-summary-slot--compare">
              <div class="revenue-summary-slot-head">
                <i class="ti ti-chart-line" aria-hidden="true"></i>
                <span class="revenue-summary-label">เทียบเดือนก่อน</span>
              </div>
              <span class="revenue-compare-ref">{{ revenuePrevMonthLabel }}</span>
              <div class="revenue-compare-rows">
                <div class="revenue-compare-row">
                  <span class="revenue-compare-metric">มัดจำ</span>
                  <span class="revenue-change" :class="revenueDepositChange.className">
                    <i v-if="revenueDepositChange.icon" class="ti" :class="revenueDepositChange.icon" aria-hidden="true"></i>
                    {{ revenueDepositChange.text }}
                  </span>
                </div>
                <div class="revenue-compare-row">
                  <span class="revenue-compare-metric">เมมเบอร์</span>
                  <span class="revenue-change" :class="revenueMembershipChange.className">
                    <i v-if="revenueMembershipChange.icon" class="ti" :class="revenueMembershipChange.icon" aria-hidden="true"></i>
                    {{ revenueMembershipChange.text }}
                  </span>
                </div>
                <div class="revenue-compare-row">
                  <span class="revenue-compare-metric">บริการ</span>
                  <span class="revenue-change" :class="revenueTotalChange.className">
                    <i v-if="revenueTotalChange.icon" class="ti" :class="revenueTotalChange.icon" aria-hidden="true"></i>
                    {{ revenueTotalChange.text }}
                  </span>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </template>
    </section>

    <section v-show="activeTab === 'services'" class="admin-section">
      <div class="service-categories-section">
        <div class="service-everyday-head admin-section-head">
          <div>
            <h3>หมวดหมู่บริการ</h3>
            <p class="muted">ลูกค้าจะเลือกหมวดหมู่ก่อน แล้วค่อยเลือกบริการในหมวดนั้น</p>
          </div>
          <button type="button" class="btn" @click="showCategoryPanel = !showCategoryPanel">
            {{ showCategoryPanel ? 'ซ่อน' : 'จัดการหมวดหมู่' }}
          </button>
        </div>

        <div v-if="serviceCategories.length" class="service-category-chips">
          <span v-for="cat in serviceCategories" :key="cat.id" class="service-category-chip" :class="{ inactive: !cat.is_active }">
            {{ cat.name }}
          </span>
        </div>
        <div v-else class="state-card">
          <i class="ti ti-category state-card-icon" aria-hidden="true"></i>
          <p class="state-card-title">ยังไม่มีหมวดหมู่</p>
          <p class="muted">ถ้าไม่สร้าง ลูกค้าจะเลือกบริการแบบเดิม</p>
        </div>

        <div v-if="showCategoryPanel" class="service-option-form card-inner" style="margin-top:12px">
          <template v-if="!categoryForm.id">
            <h4>เพิ่มหมวดหมู่</h4>
            <div class="admin-form-grid admin-option-grid">
              <label>
                ชื่อหมวดหมู่ *
                <input v-model="categoryForm.name" type="text" class="admin-input" placeholder="เช่น มือ, เท้า, ต่อเล็บ" />
              </label>
              <label>
                รายละเอียด
                <input v-model="categoryForm.description" type="text" class="admin-input" placeholder="คำอธิบายสั้นๆ" />
              </label>
              <label>
                ลำดับแสดง
                <input v-model.number="categoryForm.sort_order" type="number" min="0" step="1" class="admin-input" />
              </label>
            </div>
            <div class="admin-form-row">
              <AdminSwitch v-model="categoryForm.is_active" label="เปิดใช้งาน" />
              <button type="button" class="btn primary admin-action-btn" @click="saveServiceCategory">
                เพิ่มหมวดหมู่
              </button>
            </div>
          </template>

          <div v-if="serviceCategories.length" :style="categoryForm.id ? '' : 'margin-top:16px'">
            <div v-for="item in serviceCategories" :key="item.id" class="admin-item">
              <div>
                <strong>{{ item.name }}</strong>
                <span :class="item.is_active ? 'badge-active' : 'badge-inactive'">
                  {{ item.is_active ? 'เปิด' : 'ปิด' }}
                </span>
                <p class="muted">{{ item.description || '-' }}</p>
                <p class="muted">ลำดับ {{ item.sort_order }}</p>
              </div>
              <div class="row">
                <button type="button" class="btn" @click="startEditCategory(item)">แก้ไข</button>
                <button type="button" class="btn danger" @click="removeServiceCategory(item)">ลบ</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <hr class="admin-divider" />

      <!-- ปฏิทินเลือกวัน -->
      <template v-if="!selectedServiceDate">
        <div class="service-cal-header admin-section-head">
          <h3>จัดการบริการตามวัน</h3>
          <p class="muted">กดวันที่ในปฏิทินเพื่อเพิ่ม/แก้ไขบริการของวันนั้น</p>
        </div>

        <div class="service-cal-nav">
          <button type="button" class="btn service-cal-nav-btn" @click="shiftServiceMonth(-1)" aria-label="ดูเดือนก่อนหน้าในปฏิทินบริการ">
            <i class="ti ti-chevron-left" aria-hidden="true"></i>
          </button>
          <span class="service-cal-month">{{ serviceMonthLabel }}</span>
          <button type="button" class="btn service-cal-nav-btn" @click="shiftServiceMonth(1)" aria-label="ดูเดือนถัดไปในปฏิทินบริการ">
            <i class="ti ti-chevron-right" aria-hidden="true"></i>
          </button>
        </div>

        <div class="service-cal-weekdays">
          <span v-for="wd in serviceWeekdays" :key="wd" class="service-cal-wd">{{ wd }}</span>
        </div>

        <div class="service-cal-grid">
          <div v-for="(week, wi) in serviceCalendarWeeks" :key="wi" class="service-cal-week">
            <button
              v-for="(cell, ci) in week"
              :key="`${wi}-${ci}`"
              type="button"
              class="service-cal-day"
              :class="{
                empty: !cell,
                today: cell?.isToday && !serviceDayColor(cell.iso),
                'has-options': cell && optionCountForDate(cell.iso) > 0 && !serviceDayColor(cell.iso),
              }"
              :style="cell ? serviceDayStyle(cell.iso) : undefined"
              :disabled="!cell"
              @click="cell && openServiceDay(cell.iso)"
            >
              <span v-if="cell" class="service-cal-num">{{ cell.day }}</span>
              <span v-if="cell && optionCountForDate(cell.iso)" class="service-cal-count">
                {{ optionCountForDate(cell.iso) }}
              </span>
            </button>
          </div>
        </div>

        <div class="service-everyday-section">
          <div class="service-everyday-head">
            <h4>บริการแสดงทุกวัน</h4>
            <div class="service-add-actions">
              <button type="button" class="btn primary" @click="openEveryDayOptionForm">+ เพิ่มบริการทุกวัน</button>
              <button type="button" class="btn" @click="openMonthOptionForm">+ เพิ่มบริการเฉพาะเดือน</button>
            </div>
          </div>
          <p class="muted">บริการที่ไม่ผูกวันที่ จะแสดงให้ลูกค้าเลือกได้ทุกวันในปฏิทินจอง · บริการเฉพาะเดือนจะแสดงเฉพาะช่วงวันที่ที่ตั้งไว้</p>

          <div v-if="!nailOptionsLoaded" class="state-card">
            <i class="ti ti-loader-2 state-card-icon" aria-hidden="true"></i>
            <span class="state-card-title">กำลังโหลดบริการ</span>
          </div>
          <div v-else-if="everyDayOptions.length === 0" class="state-card">
            <i class="ti ti-list state-card-icon" aria-hidden="true"></i>
            <p class="state-card-title">ยังไม่มีบริการทุกวัน</p>
          </div>
          <div v-for="(item, index) in everyDayOptions" :key="item.id" class="admin-item">
            <div>
              <strong>{{ item.option_name }}</strong>
              <span v-if="item.category_name" class="badge-category">{{ item.category_name }}</span>
              <span v-if="item.color" class="option-color-dot" :style="{ background: item.color }" :title="item.color"></span>
              <span v-else class="badge-no-color">ไม่ใช้สี</span>
              <span :class="item.is_active ? 'badge-active' : 'badge-inactive'">
                {{ item.is_active ? 'เปิดใช้งาน' : 'ปิด' }}
              </span>
              <span v-if="item.is_required" class="badge-required">บังคับเลือก</span>
              <span class="badge-everyday">ทุกวัน</span>
              <p class="muted">{{ item.description || '-' }}</p>
              <p class="muted">
                ราคา {{ Number(item.price) }} บาท
                <template v-if="Number(item.duration_min) > 0"> · {{ item.duration_min }} นาที</template>
                <template v-else> · ไม่กินเวลาคิว</template>
              </p>
              <p class="muted">ลำดับแสดง {{ index + 1 }}</p>
            </div>
            <div class="row">
              <button
                type="button"
                class="btn service-order-btn"
                :disabled="index === 0"
                :aria-label="`เลื่อน ${item.option_name} ขึ้น`"
                @click="moveNailOption(item, 'up', { everyday: true })"
              >
                <i class="ti ti-chevron-up" aria-hidden="true"></i>
              </button>
              <button
                type="button"
                class="btn service-order-btn"
                :disabled="index === everyDayOptions.length - 1"
                :aria-label="`เลื่อน ${item.option_name} ลง`"
                @click="moveNailOption(item, 'down', { everyday: true })"
              >
                <i class="ti ti-chevron-down" aria-hidden="true"></i>
              </button>
              <button class="btn" @click="startEditOption(item)">แก้ไข</button>
              <button class="btn danger" @click="removeNailOption(item)">ลบ</button>
            </div>
          </div>
        </div>
      </template>

      <!-- หน้าจัดการบริการของวันที่เลือก -->
      <template v-else>
        <div class="service-day-header">
          <button type="button" class="btn service-back-btn" @click="closeServiceDay">
            <i class="ti ti-arrow-left" aria-hidden="true"></i>
            กลับปฏิทิน
          </button>
          <div>
            <h3>บริการวันที่ {{ formatServiceDateLabel(selectedServiceDate) }}</h3>
            <p class="muted">แสดงเฉพาะวัน {{ selectedServiceDate }}</p>
          </div>
        </div>

        <div class="service-location-add card-inner">
          <h4>เพิ่มสถานที่ให้บริการ</h4>
          <p class="muted">เลือกสถานที่สำหรับวันนี้ · ลูกค้าต้องเลือกตอนจอง · สีในปฏิทินตามปุ่ม</p>
          <div v-if="activeLocationPresets.length === 0" class="state-card">
            <i class="ti ti-map-pin state-card-icon" aria-hidden="true"></i>
            <p class="state-card-title">ยังไม่มีสถานที่</p>
            <button type="button" class="btn primary" @click="goToSettingsSection('locations')">ไปเพิ่มสถานที่</button>
          </div>
          <div v-else class="location-preset-row">
            <button
              v-for="preset in activeLocationPresets"
              :key="preset.id"
              type="button"
              class="btn location-preset-btn"
              :disabled="locationExistsOnDay(preset.name)"
              @click="addLocationPreset(preset)"
            >
              <span class="location-preset-dot" :style="{ background: preset.color }" aria-hidden="true"></span>
              {{ preset.name }}
              <span v-if="locationExistsOnDay(preset.name)" class="location-preset-added">มีแล้ว</span>
            </button>
          </div>
        </div>

        <div v-if="!optionForm.id" id="services-option-form-day" class="service-option-form card-inner admin-settings-section">
          <h4>เพิ่มบริการอื่น</h4>
          <div class="admin-form-grid admin-option-grid">
        <label>
              ชื่อบริการ *
              <input v-model="optionForm.option_name" type="text" class="admin-input" placeholder="เช่น ทาสีเจลมือ" />
        </label>
        <label>
              รายละเอียด
              <input v-model="optionForm.description" type="text" class="admin-input" placeholder="คำอธิบายสั้นๆ" />
        </label>
            <label>
              หมวดหมู่
              <select v-model="optionForm.category_id" class="admin-input">
                <option value="">— ไม่ระบุ —</option>
                <option v-for="cat in activeServiceCategories" :key="cat.id" :value="cat.id">
                  {{ cat.name }}
                </option>
              </select>
            </label>
            <label>
              ราคา (บาท)
              <input v-model.number="optionForm.price" type="number" min="0" step="1" class="admin-input" />
            </label>
            <label>
              ระยะเวลา (นาที)
              <input v-model.number="optionForm.duration_min" type="number" min="0" step="1" class="admin-input" />
            </label>
            <label class="admin-color-field admin-color-field-full">
              <span class="admin-color-label-row">
                สีแสดงในปฏิทิน
                <AdminSwitch compact v-model="optionFormUseColor" label="ใช้สี" />
              </span>
              <template v-if="optionFormUseColor">
                <div class="color-picker-row">
                  <input v-model="optionForm.color" type="color" class="admin-color-input" />
                  <input v-model="optionForm.color" type="text" class="admin-input" maxlength="7" placeholder="#C4847A" />
      </div>
                <div class="color-preset-row">
                  <button
                    v-for="preset in optionColorPresets"
                    :key="`day-${preset.value}`"
                    type="button"
                    class="color-preset-btn"
                    :class="{ active: optionForm.color === preset.value }"
                    :style="{ background: preset.value }"
                    :title="preset.label"
                    :aria-label="preset.label"
                    @click="setOptionColor(preset.value)"
                  ></button>
                </div>
              </template>
              <p v-else class="muted admin-color-hint">ไม่ใช้สี — วันในปฏิทินจะไม่เปลี่ยนจากบริการนี้</p>
            </label>
          </div>
      <div class="admin-switch-stack option-flag-stack">
        <AdminSwitch v-model="optionForm.is_active" label="แสดงให้ลูกค้าเลือกจอง" />
        <AdminSwitch v-model="optionForm.is_required" label="บังคับเลือกเมื่อจอง" />
      </div>
      <div class="admin-form-row">
        <button class="btn primary admin-action-btn" @click="saveNailOption">
              เพิ่มบริการ
        </button>
          </div>
      </div>

        <h4 class="admin-subtitle">รายการในวันนี้ ({{ selectedDayOptions.length }})</h4>
        <div v-if="selectedDayOptions.length === 0" class="state-card">
          <i class="ti ti-list state-card-icon" aria-hidden="true"></i>
          <p class="state-card-title">ยังไม่มีบริการในวันนี้</p>
        </div>
        <div v-for="(item, index) in selectedDayOptions" :key="item.id" class="admin-item">
        <div>
          <strong>{{ item.option_name }}</strong>
            <span v-if="item.category_name" class="badge-category">{{ item.category_name }}</span>
            <span v-if="item.color" class="option-color-dot" :style="{ background: item.color }" :title="item.color"></span>
            <span v-else class="badge-no-color">ไม่ใช้สี</span>
          <span :class="item.is_active ? 'badge-active' : 'badge-inactive'">
            {{ item.is_active ? 'เปิดใช้งาน' : 'ปิด' }}
          </span>
            <span v-if="item.is_required" class="badge-required">บังคับเลือก</span>
            <span v-if="isLocationPresetName(item.option_name)" class="badge-location">สถานที่</span>
            <span v-if="!formatDateKey(item.show_from_date) && !formatDateKey(item.show_to_date)" class="badge-everyday">ทุกวัน</span>
          <p class="muted">{{ item.description || '-' }}</p>
            <p class="muted">
              ราคา {{ Number(item.price) }} บาท
              <template v-if="Number(item.duration_min) > 0"> · {{ item.duration_min }} นาที</template>
              <template v-else> · ไม่กินเวลาคิว</template>
            </p>
            <p v-if="formatDateKey(item.show_from_date) || formatDateKey(item.show_to_date)" class="muted">
              {{ optionShowRangeText(item) }}
            </p>
            <p class="muted">ลำดับแสดงในวันนี้ {{ index + 1 }}</p>
        </div>
        <div class="row">
            <button
              type="button"
              class="btn service-order-btn"
              :disabled="index === 0"
              :aria-label="`เลื่อน ${item.option_name} ขึ้น`"
              @click="moveNailOption(item, 'up', { date: selectedServiceDate })"
            >
              <i class="ti ti-chevron-up" aria-hidden="true"></i>
            </button>
            <button
              type="button"
              class="btn service-order-btn"
              :disabled="index === selectedDayOptions.length - 1"
              :aria-label="`เลื่อน ${item.option_name} ลง`"
              @click="moveNailOption(item, 'down', { date: selectedServiceDate })"
            >
              <i class="ti ti-chevron-down" aria-hidden="true"></i>
            </button>
          <button class="btn" @click="startEditOption(item)">แก้ไข</button>
          <button class="btn danger" @click="removeNailOption(item)">ลบ</button>
        </div>
      </div>
      </template>
    </section>

    <!-- ── STAFF TAB ── -->
    <section v-show="activeTab === 'staff'" class="admin-section">
      <div class="service-everyday-head admin-section-head">
        <div>
          <h3>จัดการช่าง</h3>
          <p class="muted">แต่ละช่างมีตารางคิวและบริการของตัวเอง</p>
        </div>
        <button type="button" class="btn primary" @click="openStaffForm(null)">
          <i class="ti ti-plus" aria-hidden="true"></i>
          เพิ่มช่าง
        </button>
      </div>

      <div v-if="staffLoading" class="state-card">
        <i class="ti ti-loader-2 state-card-icon" aria-hidden="true"></i>
        <span class="state-card-title">กำลังโหลดช่าง</span>
      </div>

      <div v-else-if="adminStaffList.length === 0" class="state-card">
        <i class="ti ti-users state-card-icon" aria-hidden="true"></i>
        <p class="state-card-title">ยังไม่มีช่าง</p>
        <p class="muted">กดเพิ่มช่างเพื่อให้ลูกค้าเลือกคนให้บริการได้</p>
      </div>

      <div v-for="s in adminStaffList" :key="s.id" class="admin-item">
        <div>
          <div class="admin-item-title-row">
            <strong>{{ s.name }}</strong>
            <span :class="s.is_active ? 'badge-active' : 'badge-inactive'">
              {{ s.is_active ? 'เปิดรับคิว' : 'ปิดรับคิว' }}
            </span>
            <span v-if="s.is_default" class="muted"> · ช่างค่าเริ่มต้น (ปฏิทิน = ทั้งร้าน)</span>
          </div>
          <p class="muted">
            {{ s.nailoptions?.length ? s.nailoptions.map(o => o.option_name).join(', ') : 'ยังไม่ได้กำหนดบริการ' }}
          </p>
        </div>
        <div class="row">
          <button type="button" class="btn" @click="openStaffForm(s)">แก้ไข</button>
          <button type="button" class="btn danger" @click="deleteStaff(s)">ลบ</button>
        </div>
      </div>
    </section>

    <Teleport to="body">
      <div
        v-if="staffFormVisible"
        class="booking-edit-backdrop"
        @click.self="closeStaffForm"
      >
        <div class="booking-edit-modal card" role="dialog" aria-modal="true" aria-labelledby="staff-form-title">
          <div class="booking-edit-header">
            <h3 id="staff-form-title">{{ staffEditTarget ? 'แก้ไขช่าง' : 'เพิ่มช่าง' }}</h3>
            <button type="button" class="btn booking-edit-close" aria-label="ปิดฟอร์มช่าง" @click="closeStaffForm">
              <i class="ti ti-x" aria-hidden="true"></i>
            </button>
          </div>

          <label class="booking-edit-field">
            ชื่อช่าง
            <input v-model="staffFormName" class="admin-input" placeholder="เช่น นุ่น, ปลา" maxlength="60" />
          </label>

          <div class="booking-edit-services">
            <p class="booking-edit-label">บริการที่ทำได้</p>
            <p class="muted booking-edit-hint">เลือกอย่างน้อย 1 รายการ ลูกค้าจะเห็นเฉพาะบริการของช่างคนนี้</p>
            <div class="staff-form-options">
              <button
                v-for="opt in staffFormOptions"
                :key="opt.id"
                type="button"
                class="staff-opt-chip"
                :class="{
                  selected: staffFormOptionIds.includes(opt.id),
                  expired: isStaffOptionExpired(opt),
                }"
                @click="toggleStaffOptionId(opt.id)"
              >
                {{ opt.option_name }}
                <small v-if="isStaffOptionExpired(opt)">หมดอายุ</small>
              </button>
              <p v-if="!staffFormOptions.length" class="muted">
                ยังไม่มีบริการที่ยังใช้ได้ — ไปเพิ่มในแท็บบริการก่อน
              </p>
            </div>
          </div>

          <AdminSwitch v-model="staffFormActive" label="เปิดรับคิว" hint="ปิดแล้วลูกค้าจะไม่เห็นช่างคนนี้" />
          <AdminSwitch
            v-model="staffFormDefault"
            label="ช่างค่าเริ่มต้น"
            hint="ปฏิทินจองแสดงเป็นทั้งร้าน ลูกค้าไม่ต้องเลือกช่างคนนี้"
          />

          <p v-if="staffFormError" class="alert error">{{ staffFormError }}</p>

          <div class="booking-edit-actions">
            <button type="button" class="btn" :disabled="staffSaving" @click="closeStaffForm">ยกเลิก</button>
            <button
              type="button"
              class="btn primary"
              :disabled="staffSaving || !staffFormName.trim() || !staffFormOptionIds.length"
              @click="saveStaffForm"
            >
              {{ staffSaving ? 'กำลังบันทึก...' : 'บันทึก' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <section v-show="activeTab === 'settings'" class="admin-section admin-drawer-section">
      <div class="admin-drawer-shell">
        <Transition name="admin-drawer-backdrop">
          <button
            v-if="settingsNavOpen && isMobile"
            type="button"
            class="admin-drawer-backdrop"
            aria-label="ปิดหัวข้อตั้งค่า"
            @click="settingsNavOpen = false"
          />
        </Transition>

        <aside class="admin-drawer-nav" :class="{ 'admin-drawer-nav--open': settingsNavOpen || !isMobile }">
          <div class="admin-drawer-nav-head">
            <h3 class="admin-drawer-nav-title">หัวข้อตั้งค่า</h3>
            <button
              type="button"
              class="admin-drawer-icon-btn admin-drawer-close"
              aria-label="ปิดหัวข้อตั้งค่า"
              @click="settingsNavOpen = false"
            >
              <i class="ti ti-x" aria-hidden="true"></i>
            </button>
          </div>
          <nav class="admin-drawer-nav-list" aria-label="หัวข้อตั้งค่า">
            <button
              v-for="section in visibleSettingsSections"
              :key="section.key"
              type="button"
              class="tab-btn admin-drawer-nav-item"
              :class="{ active: activeSettingsSection === section.key }"
              :aria-current="activeSettingsSection === section.key ? 'true' : undefined"
              @click="selectSettingsSection(section.key)"
            >
              <i class="ti" :class="section.icon" aria-hidden="true"></i>
              <span>{{ section.label }}</span>
            </button>
          </nav>
        </aside>

        <div class="admin-drawer-main">
          <header class="admin-drawer-toolbar">
            <button
              type="button"
              class="admin-drawer-icon-btn admin-drawer-menu-btn"
              :aria-expanded="settingsNavOpen"
              aria-label="เปิดหัวข้อตั้งค่า"
              @click="toggleSettingsNav"
            >
              <i class="ti ti-menu-2" aria-hidden="true"></i>
            </button>
            <div class="admin-drawer-toolbar-text">
              <strong>{{ activeSettingsSectionMeta.label }}</strong>
              <span class="muted">ตั้งค่าร้าน</span>
            </div>
          </header>

          <div class="admin-drawer-panel">
      <div v-show="activeSettingsSection === 'deposit'" id="settings-deposit" class="admin-settings-section">
      <div class="admin-section-head">
        <h3>มัดจำ</h3>
        <p class="muted">ค่านี้จะถูกนำไปแสดงในหน้าชำระของลูกค้าทันที</p>
      </div>
      <AdminSwitch
        v-model="depositFullPaymentEnabled"
        label="ชำระเต็มจำนวนตามราคาบริการ"
        :save-status="autoSaveState('deposit:full').status"
        :save-error="autoSaveState('deposit:full').error"
        @update:model-value="saveDepositFullPaymentToggle"
        @retry="autoSave.retry('deposit:full')"
      />
      <p v-if="depositFullPaymentEnabled" class="muted admin-settings-hint">
        เปิดแล้วลูกค้าต้องโอนตามราคารวมของบริการที่เลือก (ไม่ใช่มัดจำคงที่)
      </p>
      <div class="admin-form-row">
        <label class="admin-label-grow" :class="{ muted: depositFullPaymentEnabled }">
          ยอดมัดจำ (บาท)
          <input
            v-model.number="depositAmount"
            type="number"
            min="1"
            step="1"
            class="admin-input"
            :disabled="depositFullPaymentEnabled"
            @blur="saveDepositAmount"
            @keydown.enter.prevent="saveDepositAmount"
          />
          <AdminSaveStatus
            :status="autoSaveState('deposit:amount').status"
            :error="autoSaveState('deposit:amount').error"
            @retry="autoSave.retry('deposit:amount')"
          />
        </label>
      </div>
      <div class="shop-hours-preview">
        <i class="ti ti-cash" style="font-size:16px;color:var(--color-primary)"></i>
        <template v-if="depositFullPaymentEnabled">
          ลูกค้าชำระ <strong>เต็มจำนวน</strong> ตามราคาบริการในคิว
        </template>
        <template v-else>
          ลูกค้าชำระมัดจำ <strong>{{ depositAmountSaved.toLocaleString('th-TH') }}</strong> บาท
        </template>
      </div>
      </div>

      <div v-show="activeSettingsSection === 'coupon'" id="settings-coupon" class="admin-settings-section">
      <div class="admin-section-head" style="display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:12px">
        <div>
          <h3>คูปองแลกแต้ม</h3>
          <p class="muted">สร้างได้หลายแบบ แต่ละแบบกำหนดส่วนลด แต้มที่ใช้ และวันหมดอายุนับจากวันที่ลูกค้าแลก</p>
        </div>
        <button type="button" class="btn primary admin-action-btn" @click="openGrantCoupon()">
          <i class="ti ti-gift" aria-hidden="true"></i>
          มอบคูปอง
        </button>
      </div>
      <AdminSwitch
        v-model="couponManualCompletionPoints"
        label="กรอกแต้มเองเมื่อทำคิวเสร็จ"
        :save-status="autoSaveState('coupon:manual').status"
        :save-error="autoSaveState('coupon:manual').error"
        @update:model-value="saveCouponManualToggle"
        @retry="autoSave.retry('coupon:manual')"
      />
      <p v-if="couponManualCompletionPoints" class="muted admin-settings-hint">
        เปิดแล้วจะถามแต้มตอนกดทำเสร็จ (ค่าเริ่มต้น 0) แทนการให้แต้มอัตโนมัติ
      </p>
      <div class="admin-form-row" style="flex-wrap:wrap">
        <label class="admin-label-grow" :class="{ muted: couponManualCompletionPoints }">
          แต้มเมื่อทำเสร็จ (อัตโนมัติ)
          <input
            v-model.number="couponCompletionPoints"
            type="number"
            min="0"
            step="1"
            class="admin-input"
            :disabled="couponManualCompletionPoints"
            @blur="saveCouponCompletionPoints"
            @keydown.enter.prevent="saveCouponCompletionPoints"
          />
          <AdminSaveStatus
            :status="autoSaveState('coupon:completion').status"
            :error="autoSaveState('coupon:completion').error"
            @retry="autoSave.retry('coupon:completion')"
          />
        </label>
      </div>
      <div class="shop-hours-preview">
        <i class="ti ti-ticket" style="font-size:16px;color:var(--color-primary)"></i>
        <template v-if="couponManualCompletionPoints">
          แต้มหลังทำเสร็จให้โดยแอดมินกรอกเอง
        </template>
        <template v-else>
          ทำเสร็จได้ <strong>+{{ couponCompletionPoints.toLocaleString('th-TH') }}</strong> แต้ม
        </template>
      </div>
      <AdminCouponOffersPanel />
      </div>

      <div v-show="activeSettingsSection === 'line'" id="settings-line" class="admin-settings-section">
      <div class="admin-section-head">
        <h3>แจ้งเตือน LINE</h3>
        <p class="muted">
          ระบบรองรับ 2 โหมด — เลือกอย่างใดอย่างหนึ่งต่อสาขา
        </p>
      </div>

      <div class="line-mode-cards">
        <article class="line-mode-card" :class="{ 'line-mode-card--active': lineCentralBotEnabled && !lineEffectiveUsesOwnBot }">
          <h4 class="line-mode-card-title"><i class="ti ti-robot" aria-hidden="true"></i> บอทกลาง</h4>
          <p class="muted">Webhook ที่ <code>{{ lineApiBase }}/api/line/webhook</code></p>
          <p>ทีมร้านทักบอทกลางแล้วส่ง <strong>slug สาขา</strong> (เช่น <code>{{ shopSlug }}</code>) เพื่อผูกรับแจ้งเมื่อมีคิวจองใหม่</p>
        </article>
        <article class="line-mode-card" :class="{ 'line-mode-card--active': lineEffectiveUsesOwnBot }">
          <h4 class="line-mode-card-title"><i class="ti ti-building-store" aria-hidden="true"></i> บอทของร้านเอง</h4>
          <p class="muted">Webhook ที่ <code>{{ lineWebhookUrlHint }}</code></p>
          <ul class="line-mode-list">
            <li><strong>ทีมร้าน</strong> — ทักบอท OA ร้าน แล้วส่ง <strong>slug สาขา</strong> (เช่น <code>{{ shopSlug }}</code>) เพื่อผูกรับแจ้งคิวจองใหม่</li>
            <li>
              <strong>ลูกค้า</strong> — <code>จอง</code> · <code>คิวว่าง</code> · <code>บริการ</code> · <strong>เบอร์ 10 หลัก</strong> (เช็คคิว)
              · แก้ข้อความตอบกลับได้ที่「บอทตอบลูกค้า」แยกตามคำสั่งเหล่านี้
              · แจ้งใน LINE เมื่อ<strong>ยืนยันชำระ</strong> / <strong>ยกเลิก</strong> (เปิดแจ้งเตือนแชทลูกค้าในแอดมิน)
            </li>
          </ul>
        </article>
      </div>

      <div v-if="lineEffectiveUsesOwnBot" class="line-webhook-copy">
        <span class="line-webhook-copy-label">Webhook URL สำหรับวางใน LINE</span>
        <div class="line-webhook-copy-row">
          <code class="line-webhook-copy-url">{{ activeLineWebhookCopyUrl }}</code>
          <button type="button" class="btn line-webhook-copy-btn" @click="copyLineWebhookUrl">
            <i class="ti ti-copy" aria-hidden="true"></i>
            คัดลอกลิงก์
          </button>
        </div>
        <p class="muted line-webhook-copy-hint">
          คัดลอกลิงก์นี้ในขั้นตอนที่ 1 ข้อ 5 → วางใน Manager (ข้อ 6) → จากนั้นไป Developers ตามขั้นตอนที่ 2
          <template v-if="lineEffectiveUsesOwnBot"> · บน server จริงต้องเป็น HTTPS ถึงจะ Verify ผ่าน</template>
        </p>
      </div>

      <details class="line-setup-guide">
        <summary>วิธีตั้งค่า OA + Messaging API + Webhook (บอทของร้านเอง)</summary>
        <p class="muted line-setup-intro">
          ลำดับจริง: <strong>Manager</strong> → Messaging API → <strong>สร้าง Provider</strong> → วาง Webhook →
          <strong>Developers</strong> เลือก Provider → Channel Messaging API → เช็ค Webhook → เปิด Use webhook → เอา Token/Secret
          · ผูกรับแจ้งจองทำในแอป LINE (ส่ง slug) ไม่ใช่ใน Manager
        </p>
        <p class="line-setup-phase-title">ขั้นตอนที่ 1 — Manager (สร้าง Provider + วาง Webhook)</p>
        <ol class="line-setup-steps">
          <li>
            เข้า
            <a href="https://manager.line.biz/" target="_blank" rel="noopener noreferrer">manager.line.biz</a>
            แล้วล็อกอินบัญชีที่เป็นแอดมิน OA
          </li>
          <li>เลือก <strong>LINE Official Account</strong> ของสาขา (ที่ลูกค้า add เพื่อน)</li>
          <li>ไปที่ <strong>ตั้งค่า → Messaging API</strong></li>
          <li>
            <strong>สร้าง Provider</strong> (ครั้งแรก) ให้เสร็จ — หรือเลือก Provider ที่มีอยู่
            พอเสร็จจะกลับมาหน้า Messaging API ให้ใส่<strong>Webhook URL</strong>
          </li>
          <li>สลับมาหน้าแอดมิน Nail นี้ → กด <strong>คัดลอกลิงก์</strong> Webhook ด้านบน</li>
          <li>กลับ Manager → วาง <strong>Webhook URL</strong> → บันทึก แล้วไป <strong>LINE Developers</strong> ต่อขั้นตอนที่ 2</li>
        </ol>
        <p class="muted line-setup-preface">
          <strong>ลิงก์ Add friend</strong> (ถ้าต้องการ) — คัดลอกจาก Manager หรือหน้า OA ไปใส่แอดมิน →
          <em>ลิงก์ LINE (เปิดแชท)</em> / หน้าที่อยู่ร้าน
        </p>
        <p class="line-setup-phase-title">ขั้นตอนที่ 2 — LINE Developers (หลังวาง Webhook ใน Manager)</p>
        <ol class="line-setup-steps" start="7">
          <li>
            เข้า
            <a href="https://developers.line.biz/console/" target="_blank" rel="noopener noreferrer">LINE Developers</a>
          </li>
          <li>เลือก <strong>Provider</strong> ที่สร้างในขั้นตอนที่ 1</li>
          <li>เลือก <strong>Channel</strong> ประเภท <strong>Messaging API</strong> (ของ OA สาขานี้)</li>
          <li>
            แท็บ <strong>Messaging API</strong> — จะเห็น <strong>Webhook URL</strong> ที่ผูกจาก Manager
            ตรวจว่าตรงกับลิงก์ที่คัดลอกจากแอดมิน Nail
          </li>
          <li>เปิด <strong>Use webhook</strong> เป็น <strong>ON</strong> → บันทึก</li>
          <li>
            กด <strong>Verify</strong> (ใส่ Channel Secret ในแอดมินด้านล่างก่อน หรือ Verify อีกครั้งหลังใส่ Secret)
          </li>
          <li>ถ้ารับแจ้งในกลุ่มทีม → เปิด <strong>Allow bot to join group chats</strong></li>
          <li>
            หา <strong>Channel access token</strong> (แท็บ Messaging API → Issue) และ
            <strong>Channel secret</strong> (แท็บ Basic settings) ตามตารางด้านล่าง → ไปขั้นตอนที่ 3
          </li>
        </ol>
        <div class="line-setup-credentials-scroll">
        <table class="line-setup-credentials">
          <thead>
            <tr>
              <th scope="col">ค่าที่ต้องใส่ในแอดมินด้านล่าง</th>
              <th scope="col">หาได้ที่</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Channel Access Token</td>
              <td>LINE Developers → Messaging API → <strong>Issue</strong> (long-lived)</td>
            </tr>
            <tr>
              <td>Channel Secret</td>
              <td>LINE Developers → <strong>Basic settings</strong> → Channel secret</td>
            </tr>
          </tbody>
        </table>
        </div>
        <p class="line-setup-phase-title">ขั้นตอนที่ 3 — บันทึกในระบบจอง + ทดสอบ</p>
        <ol class="line-setup-steps" start="16">
          <li>วาง Token + Secret ในช่องด้านล่างหน้านี้แล้วบันทึก</li>
          <li>เปิดสวิตช์แจ้งเตือนคิว LINE (ถ้ายังปิดอยู่)</li>
          <li>
            ทีมร้าน: เปิดแอป LINE → add เพื่อน OA → ส่ง slug สาขา
            <code>{{ shopSlug }}</code> เพื่อผูกรับแจ้งจอง
          </li>
          <li>ลูกค้า: add OA แล้วส่ง <strong>เบอร์ที่ล็อกอิน</strong> เพื่อดูคิว (ทดสอบหลังผูกทีม)</li>
        </ol>
        <p class="muted line-setup-note">
          โหมดบอทกลาง: ไม่ต้องทำขั้นตอน 1–2 ที่สาขา — ทักบอทกลาง + slug เท่านั้น
          · ลูกค้าพิมพ์เบอร์ดูคิวใน LINE ใช้ได้เฉพาะ<strong>บอทของร้านเอง</strong>
        </p>
      </details>
      <div v-if="lineCentralBotEnabled && !lineEffectiveUsesOwnBot" class="shop-hours-preview" style="margin-bottom:12px">
        <i class="ti ti-robot" style="font-size:16px;color:var(--color-primary)"></i>
        บอทกลาง — Token + Secret ตั้งบน server แล้ว (<code>{{ lineTokenMasked }}</code>) · สาขานี้ตั้งแค่ User/Group ID
      </div>
      <div v-else-if="lineCentralBotEnabled && lineEffectiveUsesOwnBot" class="shop-hours-preview" style="margin-bottom:12px">
        <i class="ti ti-crown" style="font-size:16px;color:var(--color-primary)"></i>
        Premium — สาขานี้ใช้ LINE Bot ของตัวเอง · กรอก Token + Secret ด้านล่าง · Webhook แยกตาม slug
      </div>
      <div v-else class="shop-hours-preview" style="margin-bottom:12px">
        <i class="ti ti-building-store" style="font-size:16px;color:var(--color-primary)"></i>
        โหมดบอทแยกร้าน — กรอก Channel Access Token + Channel Secret ของสาขานี้เอง
      </div>
      <div v-if="lineCentralBotEnabled && !lineEffectiveUsesOwnBot" class="shop-hours-preview" style="margin-bottom:12px">
        <i class="ti ti-link" style="font-size:16px;color:var(--color-primary)"></i>
        slug ร้านนี้: <strong>/{{ shopSlug }}</strong> — ทักบอทกลาง @570nnufq ด้วย <code>{{ shopSlug }}</code> หรือ <code>/{{ shopSlug }}/bookings</code>
      </div>
      <div v-else-if="lineEffectiveUsesOwnBot" class="shop-hours-preview" style="margin-bottom:12px">
        <i class="ti ti-link" style="font-size:16px;color:var(--color-primary)"></i>
        slug สาขานี้: <code>{{ shopSlug }}</code> — ทีมร้านทัก <strong>OA สาขา</strong> ด้วย slug นี้เพื่อผูกรับแจ้งจอง (ลูกค้าถามราคา/แชททั่วไปจะไม่ถูกผูกแจ้งร้าน)
      </div>
      <div v-if="lineCanEditUseOwnBot" class="admin-switch-group">
        <div class="admin-switch-stack">
          <AdminSwitch
            v-model="lineUseOwnBot"
            label="ใช้ LINE Bot ของร้านเอง"
            hint="Premium — override บอทกลางสำหรับสาขานี้"
            :save-status="autoSaveState('line-push:use_own_bot').status"
            :save-error="autoSaveState('line-push:use_own_bot').error"
            @update:model-value="(v) => saveLinePushToggle('use_own_bot', v)"
            @retry="autoSave.retry('line-push:use_own_bot')"
          />
        </div>
      </div>
      <div v-else-if="lineCentralBotEnabled && lineUsesOwnBot" class="shop-hours-preview" style="margin-bottom:12px">
        <i class="ti ti-crown" style="font-size:16px;color:var(--color-primary)"></i>
        สาขานี้ใช้บอทของร้านเอง (Premium) แทนบอทกลาง — ตั้งค่า Token/Secret ด้านล่าง
      </div>
      <div v-if="lineCanEditEnabled && shopSlug !== 'default'" class="admin-switch-group">
        <div class="admin-switch-stack">
          <AdminSwitch
            v-model="linePushEnabled"
            label="เปิดแจ้งเตือน LINE เมื่อลูกค้าจองคิว"
            :hint="`สาขา ${shopStore.shopName || shopSlug}`"
            :save-status="autoSaveState('line-push:enabled').status"
            :save-error="autoSaveState('line-push:enabled').error"
            @update:model-value="(v) => saveLinePushToggle('enabled', v)"
            @retry="autoSave.retry('line-push:enabled')"
          />
        </div>
      </div>
      <div v-else-if="!isSuperAdmin && shopSlug !== 'default'" class="shop-hours-preview line-push-status-banner" style="margin-bottom:12px">
        <i class="ti ti-brand-line" style="font-size:16px;color:var(--color-primary)"></i>
        <template v-if="linePushEnabled">
          แจ้งเตือน LINE: <strong>เปิด</strong> (กำหนดโดยแอดมินหลัก)
        </template>
        <template v-else>
          แจ้งเตือน LINE: <strong class="line-push-status-off">ปิด</strong> — ติดต่อแอดมินหลักเพื่อเปิด · คุณตั้ง ID และข้อความได้ด้านล่าง
        </template>
      </div>

      <div v-if="isSuperAdmin && shopSlug === 'default'" class="line-branch-panel">
        <h4 class="line-branch-title">เปิด/ปิดแจ้งเตือนตามสาขา</h4>
        <p class="muted line-branch-hint">
          รวมร้านหลัก (/default) และสาขาทั้งหมด — เปิด/ปิดได้เฉพาะแอดมินหลัก · กด “ตั้งค่า” เพื่อใส่ User/Group ID และข้อความ
        </p>
        <ul v-if="lineBranchShops.length" class="line-branch-list">
          <li v-for="shop in lineBranchShops" :key="`line-branch-${shop.id}`" class="line-branch-row">
            <div class="line-branch-info">
              <strong>{{ shop.name }}</strong>
              <span class="muted">/{{ shop.slug }}</span>
              <span v-if="shop.slug === 'default'" class="shop-line-badge shop-line-badge--on">ร้านหลัก</span>
              <span v-if="!shop.is_active" class="shop-inactive-badge">ปิด</span>
            </div>
            <AdminSwitch
              compact
              label="แจ้งเตือน"
              :model-value="shop.line_push_enabled !== false"
              :disabled="lineBranchToggling === shop.slug || !shop.is_active"
              @update:model-value="(v) => toggleShopLinePush(shop, v)"
            />
            <span v-if="shop.line_use_own_bot" class="shop-line-badge shop-line-badge--premium">Premium</span>
            <span v-if="shop.line_push_ready" class="shop-line-badge shop-line-badge--on">พร้อมส่ง</span>
            <span v-else-if="shop.line_push_enabled && shop.line_push_configured" class="shop-line-badge shop-line-badge--warn">เปิด · ยังไม่ครบ</span>
            <span v-else-if="shop.line_push_enabled" class="shop-line-badge shop-line-badge--warn">เปิด · ยังไม่ตั้ง ID</span>
            <span v-else class="shop-line-badge">ปิด</span>
            <button
              v-if="shop.is_active"
              type="button"
              class="btn line-branch-setup-btn"
              @click="shop.slug === 'default' ? (activeSettingsSection = 'line') : (switchShopAdmin(shop.slug), activeSettingsSection = 'line')"
            >
              ตั้งค่า
            </button>
          </li>
        </ul>
        <div v-else class="state-card">
          <i class="ti ti-building-store state-card-icon" aria-hidden="true"></i>
          <span class="state-card-title">ยังไม่มีสาขา</span>
        </div>
      </div>
      <div class="admin-form-grid admin-option-grid">
        <p class="muted" style="grid-column:1/-1;margin:0">
          ตั้งค่าสำหรับร้านที่กำลังเปิดอยู่: <strong>/{{ shopSlug }}</strong>
        </p>
        <template v-if="lineEffectiveUsesOwnBot">
          <label>
            Channel Access Token
            <input
              v-model="lineChannelToken"
              type="password"
              class="admin-input"
              :placeholder="lineTokenConfigured ? `ตั้งแล้ว (${lineTokenMasked}) — ใส่ใหม่เพื่อเปลี่ยน` : 'ใส่ Channel Access Token'"
              autocomplete="off"
              @blur="saveLineChannelToken"
              @keydown.enter.prevent="saveLineChannelToken"
            />
            <AdminSaveStatus
              :status="autoSaveState('line-push:token').status"
              :error="autoSaveState('line-push:token').error"
              @retry="autoSave.retry('line-push:token')"
            />
          </label>
          <label>
            Channel Secret
            <input
              v-model="lineChannelSecret"
              type="password"
              class="admin-input"
              :placeholder="lineSecretConfigured ? `ตั้งแล้ว (${lineSecretMasked}) — ใส่ใหม่เพื่อเปลี่ยน` : 'ใส่ Channel Secret (32 ตัวอักษร)'"
              autocomplete="off"
              @blur="saveLineChannelSecret"
              @keydown.enter.prevent="saveLineChannelSecret"
            />
            <AdminSaveStatus
              :status="autoSaveState('line-push:secret').status"
              :error="autoSaveState('line-push:secret').error"
              @retry="autoSave.retry('line-push:secret')"
            />
          </label>
        </template>
        <label :style="lineEffectiveUsesOwnBot ? '' : 'grid-column:1/-1'">
          User ID / Group ID รับแจ้งเตือน
          <input
            v-model="linePushToId"
            type="text"
            class="admin-input"
            :placeholder="lineCentralBotEnabled && !lineEffectiveUsesOwnBot
              ? 'Uxxxxxxxx หรือ Cxxxxxxxx — หรือทักบอทกลาง slug ร้านเพื่อผูกอัตโนมัติ'
              : 'Uxxxxxxxx หรือ Cxxxxxxxx — หรือทัก OA สาขานี้แล้วส่ง slug เพื่อผูกอัตโนมัติ'"
            @blur="saveLinePushToId"
            @keydown.enter.prevent="saveLinePushToId"
          />
          <AdminSaveStatus
            :status="autoSaveState('line-push:id').status"
            :error="autoSaveState('line-push:id').error"
            @retry="autoSave.retry('line-push:id')"
          />
        </label>
      </div>
      <section
        v-if="lineEffectiveUsesOwnBot"
        class="line-customer-bot-panel"
        aria-labelledby="line-customer-bot-heading"
      >
        <header class="line-customer-bot-head">
          <div class="line-customer-bot-head-text">
            <h4 id="line-customer-bot-heading" class="line-customer-bot-title">บอทตอบลูกค้าใน LINE</h4>
            <p class="line-customer-bot-intro">
              ใช้กับ OA ของสาขานี้ ปิดแล้วบอทจะไม่ตอบคำสั่งใด ๆ แต่ลูกค้ายังส่งสลิปในแชทให้แอดมินดูได้
            </p>
          </div>
          <AdminSwitch
            v-model="lineCustomerBotEnabled"
            class="line-customer-bot-master-switch"
            label="เปิดบอท"
            :save-status="autoSaveState('line-customer-bot:enabled').status"
            :save-error="autoSaveState('line-customer-bot:enabled').error"
            @update:model-value="toggleLineCustomerBotEnabled"
            @retry="autoSave.retry('line-customer-bot:enabled')"
          />
        </header>
        <p v-if="!lineCustomerBotEnabled" class="line-customer-bot-off-note">
          <i class="ti ti-message-off" aria-hidden="true"></i>
          บอทปิดอยู่ ลูกค้าพิมพ์คำสั่งแล้วจะไม่มีข้อความตอบกลับ
        </p>
        <div v-show="lineCustomerBotEnabled" class="line-customer-bot-templates">
          <div
            class="line-customer-bot-group-tabs"
            role="tablist"
            aria-label="คำสั่งที่ลูกค้าส่งใน LINE"
          >
            <button
              v-for="group in lineCustomerBotCommandGroupsResolved"
              :id="`line-bot-tab-${group.id}`"
              :key="group.id"
              type="button"
              role="tab"
              class="line-customer-bot-group-tab"
              :class="{ active: lineCustomerBotActiveCommand === group.id }"
              :aria-selected="lineCustomerBotActiveCommand === group.id"
              aria-controls="line-bot-tabpanel"
              :tabindex="lineCustomerBotActiveCommand === group.id ? 0 : -1"
              @click="selectLineCustomerBotCommand(group.id)"
              @keydown="onLineCustomerBotTabKeydown($event, group.id)"
            >
              <i :class="['ti', lineCustomerBotTabIcon(group.id)]" aria-hidden="true"></i>
              <span class="line-customer-bot-tab-label">{{ lineCustomerBotTabLabel(group) }}</span>
              <span
                v-if="lineCustomerBotCommandCustomized(group.id)"
                class="line-customer-bot-tab-dot"
                title="มีการแก้จากค่าเริ่มต้น"
              >
                <span class="line-customer-bot-sr">มีการแก้จากค่าเริ่มต้น</span>
              </span>
            </button>
          </div>

          <div
            id="line-bot-tabpanel"
            class="line-customer-bot-tabpanel"
            role="tabpanel"
            :aria-labelledby="`line-bot-tab-${lineCustomerBotActiveCommand}`"
          >
            <div
              v-if="lineCustomerBotActiveTriggerKey"
              class="line-customer-bot-trigger"
            >
              <label class="line-customer-bot-trigger-label" for="line-bot-trigger-input">
                เมื่อลูกค้าพิมพ์
                <span
                  v-if="lineCustomerBotTriggerCustomized(lineCustomerBotActiveTriggerKey)"
                  class="line-customer-bot-field-badge"
                >แก้แล้ว</span>
              </label>
              <div class="line-customer-bot-trigger-control">
                <span class="line-customer-bot-trigger-field">
                  <i class="ti ti-message-circle" aria-hidden="true"></i>
                  <input
                    id="line-bot-trigger-input"
                    v-model="lineCustomerBotTriggers[lineCustomerBotActiveTriggerKey]"
                    type="text"
                    class="line-customer-bot-trigger-input"
                    maxlength="40"
                    autocomplete="off"
                    enterkeyhint="done"
                    aria-describedby="line-bot-trigger-help"
                    @input="autoSave.clearInvalid(`line-customer-bot:trigger:${lineCustomerBotActiveTriggerKey}`)"
                    @blur="saveLineCustomerBotTrigger(lineCustomerBotActiveTriggerKey)"
                    @keydown.enter.prevent="$event.target.blur()"
                  />
                </span>
                <button
                  v-if="lineCustomerBotTriggerCustomized(lineCustomerBotActiveTriggerKey)"
                  type="button"
                  class="btn ghost line-customer-bot-reset-btn"
                  @click="resetLineCustomerBotTrigger(lineCustomerBotActiveTriggerKey)"
                >
                  ใช้「{{ lineCustomerBotDefaultTriggers[lineCustomerBotActiveTriggerKey] }}」
                </button>
              </div>
              <p id="line-bot-trigger-help" class="line-customer-bot-help">
                ต้องพิมพ์ตรงทั้งข้อความ เว้นวรรคได้ ข้อความอื่นที่มีคำนี้ปนอยู่จะไม่ทำงาน
              </p>
              <AdminSaveStatus
                :status="autoSaveState(`line-customer-bot:trigger:${lineCustomerBotActiveTriggerKey}`).status"
                :error="autoSaveState(`line-customer-bot:trigger:${lineCustomerBotActiveTriggerKey}`).error"
                @retry="autoSave.retry(`line-customer-bot:trigger:${lineCustomerBotActiveTriggerKey}`)"
              />
            </div>
            <p v-else-if="lineCustomerBotActiveCommandGroup?.hint" class="line-customer-bot-help line-customer-bot-fixed-trigger">
              <i class="ti ti-lock" aria-hidden="true"></i>
              {{ lineCustomerBotActiveCommandGroup.hint }}
            </p>

            <div class="line-customer-bot-editor-layout">
              <div class="line-customer-bot-fields">
                <h5 class="line-customer-bot-fields-title">บอทตอบว่า</h5>
                <div
                  v-for="meta in lineCustomerBotActiveFields"
                  :key="meta.key"
                  class="line-customer-bot-field"
                  :class="{ 'line-customer-bot-field--active': lineCustomerBotPreviewKey === meta.key }"
                >
                  <div class="line-customer-bot-field-head">
                    <label class="line-customer-bot-field-title" :for="`line-bot-tpl-${meta.key}`">
                      {{ meta.label }}
                    </label>
                    <span
                      v-if="lineCustomerBotFieldCustomized(meta.key)"
                      class="line-customer-bot-field-badge"
                    >แก้แล้ว</span>
                    <code class="line-customer-bot-key" title="รหัสข้อความในระบบ (แก้ไม่ได้)">{{ meta.key }}</code>
                  </div>
                  <textarea
                    :id="`line-bot-tpl-${meta.key}`"
                    v-model="lineCustomerBotTemplates[meta.key]"
                    class="admin-input line-customer-bot-textarea"
                    :rows="lineCustomerBotTextareaRows(meta.key)"
                    :aria-describedby="meta.placeholders ? `line-bot-tpl-hint-${meta.key}` : undefined"
                    @focus="lineCustomerBotPreviewKey = meta.key"
                    @blur="saveLineCustomerBotTemplate(meta.key)"
                  />
                  <p
                    v-if="LINE_CUSTOMER_BOT_AUTO_LIST_NOTES[meta.key]"
                    class="line-customer-bot-help line-customer-bot-auto-note"
                  >
                    <i class="ti ti-list" aria-hidden="true"></i>
                    {{ LINE_CUSTOMER_BOT_AUTO_LIST_NOTES[meta.key] }}
                  </p>
                  <div class="line-customer-bot-field-foot">
                    <span
                      v-if="meta.placeholders"
                      :id="`line-bot-tpl-hint-${meta.key}`"
                      class="line-customer-bot-help"
                    >
                      ใส่ <code v-for="ph in String(meta.placeholders).split(/,\s*/)" :key="ph" class="line-customer-bot-ph">{{ ph }}</code> ได้
                    </span>
                    <AdminSaveStatus
                      :status="autoSaveState(`line-customer-bot:${meta.key}`).status"
                      :error="autoSaveState(`line-customer-bot:${meta.key}`).error"
                      @retry="autoSave.retry(`line-customer-bot:${meta.key}`)"
                    />
                    <button
                      v-if="lineCustomerBotFieldCustomized(meta.key)"
                      type="button"
                      class="btn ghost line-customer-bot-reset-btn"
                      @click="resetLineCustomerBotTemplate(meta.key)"
                    >
                      <i class="ti ti-arrow-back-up" aria-hidden="true"></i>
                      คืนค่าเดิม
                    </button>
                  </div>
                </div>
                <div
                  v-if="lineCustomerBotActiveFieldsCustomized"
                  class="line-customer-bot-reset-group"
                >
                  <button
                    type="button"
                    class="btn ghost line-customer-bot-reset-group-btn"
                    @click="resetLineCustomerBotCommand"
                  >
                    คืนข้อความเริ่มต้นทั้งหมดในแท็บนี้
                  </button>
                  <AdminSaveStatus
                    :status="autoSaveState('line-customer-bot:reset-group').status"
                    :error="autoSaveState('line-customer-bot:reset-group').error"
                    @retry="autoSave.retry('line-customer-bot:reset-group')"
                  />
                </div>
              </div>

              <aside class="line-customer-bot-preview" aria-label="ตัวอย่างในแชท LINE">
                <button
                  type="button"
                  class="line-customer-bot-preview-toggle"
                  :aria-expanded="lineCustomerBotPreviewOpen"
                  aria-controls="line-bot-preview-body"
                  @click="lineCustomerBotPreviewOpen = !lineCustomerBotPreviewOpen"
                >
                  <i class="ti ti-device-mobile-message" aria-hidden="true"></i>
                  ดูตัวอย่างในแชท
                  <i
                    class="ti ti-chevron-down line-customer-bot-preview-chevron"
                    :class="{ open: lineCustomerBotPreviewOpen }"
                    aria-hidden="true"
                  ></i>
                </button>
                <div
                  id="line-bot-preview-body"
                  class="line-customer-bot-preview-body"
                  :class="{ open: lineCustomerBotPreviewOpen }"
                >
                  <div class="line-customer-bot-chat-head">
                    <span class="line-customer-bot-chat-avatar" aria-hidden="true">
                      {{ (shopStore.shopName || shopSlug || 'ร').slice(0, 1) }}
                    </span>
                    <span class="line-customer-bot-chat-name">{{ shopStore.shopName || shopSlug || 'ร้านของคุณ' }}</span>
                  </div>
                  <div class="line-customer-bot-chat" aria-live="polite">
                    <p class="line-customer-bot-bubble line-customer-bot-bubble--customer">
                      <span class="line-customer-bot-sr">ลูกค้า: </span>{{ lineCustomerBotPreviewCustomerText }}
                    </p>
                    <p class="line-customer-bot-bubble line-customer-bot-bubble--bot">
                      <span class="line-customer-bot-sr">บอท: </span>{{ lineCustomerBotPreviewSample || '(ข้อความว่าง ระบบจะใช้ค่าเริ่มต้น)' }}<span v-if="lineCustomerBotPreviewAutoText" class="line-customer-bot-bubble-auto" title="ระบบใส่ให้อัตโนมัติ (แก้ไม่ได้)">{{ lineCustomerBotPreviewAutoText }}</span></p>
                  </div>
                  <p class="line-customer-bot-chat-caption">
                    {{ lineCustomerBotMetaLabel(lineCustomerBotPreviewKey) }}
                  </p>
                </div>
              </aside>
            </div>
          </div>
        </div>
      </section>
      <p v-if="lineEffectiveUsesOwnBot" class="muted" style="margin-top:8px">
        เริ่มที่ manager.line.biz → Messaging API แล้วตั้ง Webhook + Token ที่ LINE Developers (ดูขั้นตอนในกล่องด้านบน)
      </p>
      <p v-else-if="lineCentralBotEnabled && !lineEffectiveUsesOwnBot" class="muted" style="margin-top:8px">
        หลังทักบอทแล้วส่ง slug ผูกแล้ว รีเฟรชหน้านี้เพื่อดู User/Group ID · ร้าน Premium ให้แอดมินหลักเปิด “ใช้ LINE Bot ของร้านเอง” ด้านบน
      </p>
      <p class="muted" style="margin-top:8px">สวิตช์และช่องด้านบนบันทึกทันทีเมื่อเปลี่ยนหรือออกจากช่อง</p>
      <div class="admin-form-row" style="flex-wrap:wrap;margin-top:12px">
        <button
          type="button"
          class="btn ghost admin-action-btn"
          :disabled="!isSuperAdmin && !linePushEnabled"
          :title="!isSuperAdmin && !linePushEnabled ? 'แอดมินหลักปิดแจ้งเตือนไว้' : ''"
          @click="testLinePushSetting"
        >
          ส่งทดสอบ
        </button>
      </div>
      </div>

      <div v-show="activeSettingsSection === 'chat-notify'" id="settings-chat-notify" class="admin-settings-section">
      <div class="admin-section-head">
        <h3>แจ้งเตือนในแอป</h3>
        <p class="muted">เปิดสวิตช์เพื่อส่งแจ้งเตือนในแอป — บันทึกทันทีที่สลับ</p>
      </div>

      <div class="admin-switch-group">
        <h4 class="admin-switch-group-title">แจ้งแอดมิน</h4>
        <div class="admin-switch-stack">
          <AdminSwitch
            v-model="chatNotifyNewBookingEnabled"
            label="มีคิวจองใหม่"
            :save-status="autoSaveState('chat-notify:new_booking_enabled').status"
            :save-error="autoSaveState('chat-notify:new_booking_enabled').error"
            @update:model-value="(v) => saveChatNotifyToggle('new_booking_enabled', v)"
            @retry="autoSave.retry('chat-notify:new_booking_enabled')"
          />
          <AdminSwitch
            v-model="chatNotifyUpcomingAdminEnabled"
            label="ก่อนถึงคิว"
            :save-status="autoSaveState('chat-notify:upcoming_admin_enabled').status"
            :save-error="autoSaveState('chat-notify:upcoming_admin_enabled').error"
            @update:model-value="(v) => saveChatNotifyToggle('upcoming_admin_enabled', v)"
            @retry="autoSave.retry('chat-notify:upcoming_admin_enabled')"
          />
          <AdminSwitch
            v-model="chatNotifyCancelAdminEnabled"
            label="คิวถูกยกเลิก"
            :save-status="autoSaveState('chat-notify:cancel_admin_enabled').status"
            :save-error="autoSaveState('chat-notify:cancel_admin_enabled').error"
            @update:model-value="(v) => saveChatNotifyToggle('cancel_admin_enabled', v)"
            @retry="autoSave.retry('chat-notify:cancel_admin_enabled')"
          />
          <AdminSwitch
            v-model="chatNotifyPaidAdminEnabled"
            label="ชำระเงินแล้ว"
            :save-status="autoSaveState('chat-notify:paid_admin_enabled').status"
            :save-error="autoSaveState('chat-notify:paid_admin_enabled').error"
            @update:model-value="(v) => saveChatNotifyToggle('paid_admin_enabled', v)"
            @retry="autoSave.retry('chat-notify:paid_admin_enabled')"
          />
          <AdminSwitch
            v-model="chatNotifySlipAdminEnabled"
            label="ลูกค้าอัปโหลดสลิป"
            :save-status="autoSaveState('chat-notify:slip_admin_enabled').status"
            :save-error="autoSaveState('chat-notify:slip_admin_enabled').error"
            @update:model-value="(v) => saveChatNotifyToggle('slip_admin_enabled', v)"
            @retry="autoSave.retry('chat-notify:slip_admin_enabled')"
          />
        </div>
      </div>

      <div class="admin-switch-group">
        <h4 class="admin-switch-group-title">แจ้งลูกค้า</h4>
        <div class="admin-switch-stack">
          <AdminSwitch
            v-model="chatNotifyUpcomingCustomerEnabled"
            label="ก่อนถึงคิว"
            :save-status="autoSaveState('chat-notify:upcoming_customer_enabled').status"
            :save-error="autoSaveState('chat-notify:upcoming_customer_enabled').error"
            @update:model-value="(v) => saveChatNotifyToggle('upcoming_customer_enabled', v)"
            @retry="autoSave.retry('chat-notify:upcoming_customer_enabled')"
          />
          <AdminSwitch
            v-model="chatNotifyCancelCustomerEnabled"
            label="คิวถูกยกเลิก"
            :save-status="autoSaveState('chat-notify:cancel_customer_enabled').status"
            :save-error="autoSaveState('chat-notify:cancel_customer_enabled').error"
            @update:model-value="(v) => saveChatNotifyToggle('cancel_customer_enabled', v)"
            @retry="autoSave.retry('chat-notify:cancel_customer_enabled')"
          />
          <AdminSwitch
            v-model="chatNotifyPaidCustomerEnabled"
            label="ชำระเงินแล้ว"
            :save-status="autoSaveState('chat-notify:paid_customer_enabled').status"
            :save-error="autoSaveState('chat-notify:paid_customer_enabled').error"
            @update:model-value="(v) => saveChatNotifyToggle('paid_customer_enabled', v)"
            @retry="autoSave.retry('chat-notify:paid_customer_enabled')"
          />
        </div>
      </div>

      <label class="admin-label-grow" style="display:block;max-width:240px">
        แจ้งก่อนถึงคิว (นาที)
        <input
          v-model.number="chatNotifyUpcomingMinutes"
          type="number"
          min="1"
          max="1440"
          step="1"
          class="admin-input"
          @blur="saveChatNotifySetting"
          @keydown.enter.prevent="saveChatNotifySetting"
        />
        <AdminSaveStatus
          :status="autoSaveState('chat-notify:minutes').status"
          :error="autoSaveState('chat-notify:minutes').error"
          @retry="autoSave.retry('chat-notify:minutes')"
        />
      </label>
      </div>

      <div v-show="activeSettingsSection === 'unpaid'" id="settings-unpaid" class="admin-settings-section">
      <div class="admin-section-head">
        <h3>ยกเลิกอัตโนมัติ</h3>
        <p class="muted">
          คิวสถานะรอชำระเงินที่ไม่ชำระภายในเวลาที่กำหนดจะถูกยกเลิกเอง และช่วงเวลานั้นจะว่างให้จองใหม่
        </p>
      </div>
      <div class="admin-form-row" style="flex-wrap:wrap;align-items:flex-end;gap:12px">
        <div class="admin-switch-stack" style="flex:1;min-width:min(100%,260px)">
          <AdminSwitch
            v-model="unpaidAutoCancelEnabled"
            label="เปิดยกเลิกอัตโนมัติ"
            :save-status="autoSaveState('unpaid:enabled').status"
            :save-error="autoSaveState('unpaid:enabled').error"
            @update:model-value="saveUnpaidAutoCancelToggle"
            @retry="autoSave.retry('unpaid:enabled')"
          />
        </div>
        <label class="admin-label-grow" :class="{ muted: !unpaidAutoCancelEnabled }">
          ยกเลิกหลัง (ชั่วโมง)
          <input
            v-model.number="unpaidExpireHours"
            type="number"
            min="1"
            max="168"
            step="1"
            class="admin-input"
            :disabled="!unpaidAutoCancelEnabled"
            @blur="saveUnpaidAutoCancelSetting"
            @keydown.enter.prevent="saveUnpaidAutoCancelSetting"
          />
        </label>
        <AdminSaveStatus
          :status="autoSaveState('unpaid:hours').status"
          :error="autoSaveState('unpaid:hours').error"
          @retry="autoSave.retry('unpaid:hours')"
        />
      </div>
      <p class="muted" style="margin:8px 0 0">สวิตช์และจำนวนชั่วโมงบันทึกเมื่อเปลี่ยนหรือออกจากช่อง</p>
      <div class="shop-hours-preview">
        <i class="ti ti-clock-pause" style="font-size:16px;color:var(--color-primary)"></i>
        <template v-if="unpaidAutoCancelEnabled">
          ลูกค้าจะเห็นนับถอยหลัง · ยกเลิกอัตโนมัติหลัง
          <strong>{{ unpaidExpireHours }} ชม.</strong>
          นับจากเวลาจอง
        </template>
        <template v-else>ปิดอยู่ — คิวรอชำระจะไม่ถูกยกเลิกเอง</template>
      </div>
      </div>

      <div v-show="activeSettingsSection === 'shops'" id="settings-shops" class="admin-settings-section">
      <div class="admin-section-head">
        <h3>ร้าน / สาขา</h3>
        <p v-if="isSuperAdmin" class="muted">แต่ละร้านมีคิว บริการ และตั้งค่าแยกกัน · URL รูปแบบ <code>/slug/bookings</code></p>
        <p v-else class="muted">สาขาของคุณ · URL <code>/{{ shopSlug }}/bookings</code></p>
      </div>
      <ul v-if="allShops.length" class="admin-shop-list">
        <li v-for="shop in allShops" :key="shop.id" class="admin-shop-row">
          <button
            v-if="isSuperAdmin"
            type="button"
            class="admin-shop-item"
            :class="{ active: shop.slug === shopSlug, inactive: !shop.is_active }"
            @click="switchShopAdmin(shop.slug)"
          >
            <span>{{ shop.name }}</span>
            <span class="muted">/{{ shop.slug }}</span>
            <span v-if="!shop.is_active" class="shop-inactive-badge">ปิด</span>
            <span
              v-else-if="formatShopUsageBadge(shop)"
              class="shop-usage-badge"
              :class="`shop-usage-badge--${formatShopUsageBadge(shop).tone}`"
            >
              {{ formatShopUsageBadge(shop).text }}
            </span>
          </button>
          <div v-else class="admin-shop-item active">
            <span>{{ shop.name }}</span>
            <span class="muted">/{{ shop.slug }}</span>
          </div>
          <div v-if="isSuperAdmin" class="admin-shop-actions">
            <AdminSwitch
              compact
              label="LINE"
              :model-value="shop.line_push_enabled !== false"
              :disabled="lineBranchToggling === shop.slug || !shop.is_active"
              @update:model-value="(v) => toggleShopLinePush(shop, v)"
            />
            <button type="button" class="btn" @click="openShopEdit(shop)">แก้ไข</button>
            <button
              v-if="shop.slug !== 'default'"
              type="button"
              class="btn danger"
              @click="deleteShopBranch(shop)"
            >
              ลบถาวร
            </button>
          </div>
        </li>
      </ul>
      <div v-if="isSuperAdmin" class="admin-form-row" style="flex-wrap:wrap;margin-top:12px">
        <label class="admin-label-grow">
          ชื่อร้านใหม่
          <input v-model="newShopName" class="admin-input" placeholder="เช่น Nail จุฬา" />
        </label>
        <label class="admin-label-grow">
          slug (URL)
          <input
            :value="newShopSlug"
            class="admin-input"
            placeholder="จากชื่อร้าน"
            @input="onNewShopSlugInput"
          />
        </label>
        <label class="admin-label-grow">
          เทมเพลตร้าน
          <select v-model="newShopPreset" class="admin-input">
            <option value="">ไม่ใช้เทมเพลต</option>
            <option v-for="preset in shopPresets" :key="preset.key" :value="preset.key">
              {{ preset.label }}
            </option>
          </select>
        </label>
        <label class="admin-label-grow">
          จำกัดเวลาใช้งาน (วัน)
          <input
            v-model="newShopUsageLimitDays"
            type="number"
            min="1"
            max="3650"
            class="admin-input"
            placeholder="ว่าง = ไม่จำกัด"
          />
          <span class="usage-preset-row">
            <button type="button" class="btn usage-preset-btn" @click="newShopUsageLimitDays = ''">ไม่จำกัด</button>
            <button
              v-for="days in USAGE_PRESET_DAYS"
              :key="`new-usage-${days}`"
              type="button"
              class="btn usage-preset-btn"
              @click="newShopUsageLimitDays = String(days)"
            >
              {{ days }} ว.
            </button>
          </span>
        </label>
        <button type="button" class="btn primary admin-action-btn" style="align-self:flex-end" @click="createShop">
          เพิ่มร้าน
        </button>
      </div>
      </div>

      <div v-show="activeSettingsSection === 'register-pin'" id="settings-register-pin" class="admin-settings-section">
      <div class="admin-section-head">
        <h3>รหัสสร้างร้านค้า</h3>
        <p class="muted">
          รหัส 4 หลักที่ต้องกรอกก่อนสมัครร้านใหม่ — เว้นว่างแล้วบันทึก = ปิดสมัครร้าน (ซ่อนปุ่มในหน้าล็อกอิน)
        </p>
      </div>
      <div class="admin-form-row" style="flex-wrap:wrap">
        <label class="admin-label-grow">
          รหัส 4 หลัก
          <input
            :value="registerShopPin"
            type="text"
            inputmode="numeric"
            maxlength="4"
            pattern="\d{4}"
            class="admin-input register-pin-admin-input"
            placeholder="เช่น 1234 (ว่าง = ปิด)"
            autocomplete="off"
            @input="onRegisterPinInput"
            @blur="saveRegisterShopPinSetting"
            @keydown.enter.prevent="saveRegisterShopPinSetting"
          />
        </label>
        <AdminSaveStatus
          :status="autoSaveState('register-pin').status"
          :error="autoSaveState('register-pin').error"
          @retry="autoSave.retry('register-pin')"
        />
      </div>
      <div class="shop-hours-preview">
        <i class="ti ti-lock" style="font-size:16px;color:var(--color-primary)"></i>
        สถานะ:
        <strong>{{ registerShopPinConfigured ? 'เปิดรับสมัครร้านแล้ว' : 'ยังไม่ตั้งรหัส — ปิดการสมัครร้าน' }}</strong>
      </div>
      </div>

      <div v-show="activeSettingsSection === 'locations'" id="settings-locations" class="admin-settings-section">
      <div class="admin-section-head">
        <h3>สถานที่บริการ</h3>
        <p class="muted">จัดการปุ่ม “เพิ่มสถานที่” ตอนเปิดบริการแต่ละวัน · ชื่อสถานที่ต้องไม่ซ้ำ · ลิงก์แผนที่ใช้ปุ่ม "ดูแผนที่" ตอนจอง/ชำระเงิน</p>
      </div>

      <div v-if="!locationForm.id" class="service-option-form card-inner">
        <h4>เพิ่มสถานที่ใหม่</h4>
        <div class="admin-form-grid admin-option-grid">
          <label>
            ชื่อสถานที่ *
            <input v-model="locationForm.name" type="text" class="admin-input" placeholder="เช่น จุฬา, เกษตร" />
          </label>
          <label>
            รายละเอียด
            <input v-model="locationForm.description" type="text" class="admin-input" placeholder="คำอธิบายสั้นๆ" />
          </label>
          <label>
            ลำดับแสดง
            <input v-model.number="locationForm.sort_order" type="number" min="0" step="1" class="admin-input" />
          </label>
          <label>
            ลิงก์แผนที่
            <input v-model="locationForm.map_url" type="url" class="admin-input" placeholder="https://maps.google.com/..." />
          </label>
          <label class="admin-color-field">
            สีในปฏิทิน
            <div class="color-picker-row">
              <input v-model="locationForm.color" type="color" class="admin-color-input" />
              <input v-model="locationForm.color" type="text" class="admin-input" maxlength="7" placeholder="#C4847A" />
            </div>
            <div class="color-preset-row">
              <button
                v-for="preset in optionColorPresets"
                :key="`loc-${preset.value}`"
                type="button"
                class="color-preset-btn"
                :class="{ active: locationForm.color === preset.value }"
                :style="{ background: preset.value }"
                :title="preset.label"
                :aria-label="preset.label"
                @click="setLocationColor(preset.value)"
              ></button>
            </div>
          </label>
        </div>
        <div class="admin-form-row">
          <AdminSwitch v-model="locationForm.is_active" label="แสดงเป็นปุ่มลัด" />
          <button class="btn primary admin-action-btn" @click="saveServiceLocation">
            เพิ่มสถานที่
          </button>
        </div>
      </div>

      <div v-if="serviceLocations.length === 0" class="state-card" style="margin-top:10px">
        <i class="ti ti-map-pin state-card-icon" aria-hidden="true"></i>
        <p class="state-card-title">ยังไม่มีสถานที่</p>
      </div>
      <div v-for="item in serviceLocations" :key="item.id" class="admin-item">
        <div>
          <strong>{{ item.name }}</strong>
          <span class="option-color-dot" :style="{ background: item.color }" :title="item.color"></span>
          <span :class="item.is_active ? 'badge-active' : 'badge-inactive'">
            {{ item.is_active ? 'แสดงปุ่ม' : 'ซ่อนปุ่ม' }}
          </span>
          <p class="muted">{{ item.description || '-' }}</p>
          <p v-if="item.map_url" class="muted">แผนที่: {{ item.map_url }}</p>
          <p class="muted">ลำดับ {{ item.sort_order }}</p>
        </div>
        <div class="row">
          <button type="button" class="btn" @click="startEditLocation(item)">แก้ไข</button>
          <button type="button" class="btn danger" @click="removeServiceLocation(item)">ลบ</button>
        </div>
      </div>
      </div>

      <div v-show="activeSettingsSection === 'use-coupon'" id="settings-use-coupon" class="admin-settings-section">
      <div class="admin-section-head" style="display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:12px">
        <div>
          <h3>ใช้คูปอง</h3>
          <p class="muted">กรอกรหัสคูปองของลูกค้าเพื่อใช้ส่วนลด</p>
        </div>
        <button type="button" class="btn" @click="openGrantCoupon()">มอบคูปอง</button>
      </div>
      <div class="admin-form-row">
        <label class="admin-label-grow">
          รหัสคูปอง (10 หลัก)
          <input v-model="useCouponCode" type="text" maxlength="10" placeholder="กรอกรหัสคูปอง" class="admin-input" />
        </label>
        <button class="btn primary admin-action-btn" @click="useCoupon">ยืนยันใช้คูปอง</button>
      </div>
      </div>
          </div>
        </div>
      </div>
    </section>

    <section v-show="activeTab === 'ui'" id="settings-ui" class="admin-section admin-drawer-section">
      <div class="admin-drawer-shell">
        <Transition name="admin-drawer-backdrop">
          <button
            v-if="uiNavOpen && isMobile"
            type="button"
            class="admin-drawer-backdrop"
            aria-label="ปิดหัวข้อ UI"
            @click="uiNavOpen = false"
          />
        </Transition>

        <aside class="admin-drawer-nav" :class="{ 'admin-drawer-nav--open': uiNavOpen || !isMobile }">
          <div class="admin-drawer-nav-head">
            <h3 class="admin-drawer-nav-title">หัวข้อ UI</h3>
            <button
              type="button"
              class="admin-drawer-icon-btn admin-drawer-close"
              aria-label="ปิดหัวข้อ UI"
              @click="uiNavOpen = false"
            >
              <i class="ti ti-x" aria-hidden="true"></i>
            </button>
          </div>
          <nav class="admin-drawer-nav-list" aria-label="หัวข้อ UI">
            <button
              v-for="(group, idx) in visibleUiFieldGroups"
              :key="group.title"
              type="button"
              class="tab-btn admin-drawer-nav-item"
              :class="{ active: activeUiSection === idx }"
              :aria-current="activeUiSection === idx ? 'true' : undefined"
              @click="selectUiSection(idx)"
            >
              <i class="ti" :class="group.requiresLinePush ? 'ti-brand-line' : 'ti-adjustments'" aria-hidden="true"></i>
              <span>{{ group.title }}</span>
            </button>
          </nav>
        </aside>

        <div class="admin-drawer-main">
          <header class="admin-drawer-toolbar">
            <button
              type="button"
              class="admin-drawer-icon-btn admin-drawer-menu-btn"
              :aria-expanded="uiNavOpen"
              aria-label="เปิดหัวข้อ UI"
              @click="toggleUiNav"
            >
              <i class="ti ti-menu-2" aria-hidden="true"></i>
            </button>
            <div class="admin-drawer-toolbar-text">
              <strong>{{ activeUiSectionMeta.title }}</strong>
              <span class="muted">/{{ shopSlug }} · template ใช้ {hours} {bookingId} …</span>
            </div>
          </header>

          <div class="admin-drawer-panel">
          <div
            v-for="(group, idx) in visibleUiFieldGroups"
            v-show="activeUiSection === idx"
            :key="group.title"
            class="ui-settings-group admin-settings-section"
          >
            <div class="admin-section-head">
              <h4 class="ui-settings-group-title">{{ group.title }}</h4>
              <p v-if="group.hint" class="muted ui-settings-hint">{{ group.hint }}</p>
            </div>
            <div class="admin-form-grid admin-option-grid">
              <template
                v-for="field in group.fields"
                :key="field.key"
              >
                <div
                  v-if="field.type === 'toggle' && shouldShowUiField(field)"
                  class="ui-field-label ui-field-toggle"
                >
                  <AdminSwitch
                    :model-value="isUiFormToggleOn(field.key)"
                    :label="field.label"
                    :hint="field.hint"
                    :disabled="settingToggleSaving === `ui:${field.key}`"
                    @update:model-value="(v) => onUiToggleChange(field, v)"
                  />
                </div>
                <label
                  v-else-if="shouldShowUiField(field)"
                  class="ui-field-label"
                >
                {{ field.label }}
                <textarea
                  v-if="field.multiline"
                  v-model="uiForm[field.key]"
                  class="admin-input"
                  :rows="field.rows || 3"
                  :placeholder="field.placeholder || ''"
                />
                <input
                  v-else-if="field.type === 'color'"
                  v-model="uiForm[field.key]"
                  type="color"
                  class="admin-color-input ui-color-input"
                />
                <input
                  v-else
                  v-model="uiForm[field.key]"
                  type="text"
                  class="admin-input"
                  :placeholder="field.placeholder || ''"
                />
                <p v-if="field.hint && field.type !== 'toggle'" class="muted ui-field-toggle-hint">{{ field.hint }}</p>
                <div v-if="field.uploadKind" class="ui-image-upload-row">
                  <button
                    type="button"
                    class="btn ghost admin-action-btn ui-image-upload-btn"
                    :disabled="!!uiImageUploading"
                    @click="triggerUiImageUpload(field.uploadKind)"
                  >
                    <i class="ti ti-photo-up" aria-hidden="true"></i>
                    {{
                      uiImageUploading === field.uploadKind
                        ? 'กำลังอัปโหลด...'
                        : 'อัปโหลดจากมือถือ'
                    }}
                  </button>
                  <span class="muted ui-image-upload-hint">เลือกจากแกลเลอรีหรือถ่ายรูป</span>
                </div>
                <img
                  v-if="field.key === 'ui_logo_url' && uiPreviewUrl('ui_logo_url')"
                  :src="uiPreviewUrl('ui_logo_url')"
                  alt="preview logo"
                  class="ui-image-preview"
                  @error="($event.target.style.display = 'none')"
                />
                <img
                  v-if="field.key === 'ui_hero_image_url' && uiPreviewUrl('ui_hero_image_url')"
                  :src="uiPreviewUrl('ui_hero_image_url')"
                  alt="preview hero"
                  class="ui-image-preview ui-image-preview--wide"
                  @error="($event.target.style.display = 'none')"
                />
                <img
                  v-if="field.key === 'ui_kshop_qr_url' && uiPreviewUrl('ui_kshop_qr_url')"
                  :src="uiPreviewUrl('ui_kshop_qr_url')"
                  alt="preview kshop qr"
                  class="ui-image-preview"
                  @error="($event.target.style.display = 'none')"
                />
                <p
                  v-if="(field.key === 'ui_logo_url' || field.key === 'ui_hero_image_url' || field.key === 'ui_kshop_qr_url') && uiImageFieldHint(field.key)"
                  class="muted ui-image-url-warn"
                >
                  {{ uiImageFieldHint(field.key) }}
                </p>
              </label>
              </template>
            </div>
          </div>

          <div class="ui-settings-actions">
            <input
              ref="uiImageFileInput"
              type="file"
              accept="image/*"
              class="ui-image-file-input"
              @change="onUiImageSelected"
            />
            <div v-if="uiFormDirty" class="admin-ui-dirty-spacer" aria-hidden="true"></div>
            <div v-if="uiFormDirty" class="admin-ui-dirty-bar" role="status">
              <p class="admin-ui-dirty-bar-text">มีการแก้ไขที่ยังไม่บันทึก</p>
              <div class="admin-ui-dirty-actions">
                <button type="button" class="btn ghost" :disabled="uiFormSaving" @click="discardUiForm">ยกเลิก</button>
                <button type="button" class="btn primary" :disabled="uiFormSaving" @click="saveUiSettingsAdmin">
                  {{ uiFormSaving ? 'กำลังบันทึก' : 'บันทึก' }}
                </button>
              </div>
            </div>
          </div>
          </div>
        </div>
      </div>
    </section>

    <section v-show="activeTab === 'blocks'" class="admin-section admin-drawer-section admin-blocks-section">
      <div class="admin-drawer-shell">
        <Transition name="admin-drawer-backdrop">
          <button
            v-if="blocksNavOpen && isMobile"
            type="button"
            class="admin-drawer-backdrop"
            aria-label="ปิดหัวข้อเวลา"
            @click="blocksNavOpen = false"
          />
        </Transition>

        <aside class="admin-drawer-nav" :class="{ 'admin-drawer-nav--open': blocksNavOpen || !isMobile }">
          <div class="admin-drawer-nav-head">
            <h3 class="admin-drawer-nav-title">เวลา</h3>
            <button
              type="button"
              class="admin-drawer-icon-btn admin-drawer-close"
              aria-label="ปิดหัวข้อเวลา"
              @click="blocksNavOpen = false"
            >
              <i class="ti ti-x" aria-hidden="true"></i>
            </button>
          </div>
          <nav class="admin-drawer-nav-list" aria-label="หัวข้อเวลา">
            <button
              v-for="section in visibleBlocksSections"
              :key="section.key"
              type="button"
              class="tab-btn admin-drawer-nav-item"
              :class="{ active: activeBlocksSection === section.key }"
              :aria-current="activeBlocksSection === section.key ? 'true' : undefined"
              @click="selectBlocksSection(section.key)"
            >
              <i class="ti" :class="section.icon" aria-hidden="true"></i>
              <span>{{ section.label }}</span>
            </button>
          </nav>
        </aside>

        <div class="admin-drawer-main">
          <header class="admin-drawer-toolbar">
            <button
              type="button"
              class="admin-drawer-icon-btn admin-drawer-menu-btn"
              :aria-expanded="blocksNavOpen"
              aria-label="เปิดหัวข้อเวลา"
              @click="toggleBlocksNav"
            >
              <i class="ti ti-menu-2" aria-hidden="true"></i>
            </button>
            <div class="admin-drawer-toolbar-text">
              <strong>{{ activeBlocksSectionMeta.label }}</strong>
              <span class="muted">{{ blocksToolbarSubtitle }}</span>
            </div>
          </header>

          <div class="admin-drawer-panel">
            <div v-show="activeBlocksSection === 'shop-hours'" id="blocks-shop-hours" class="admin-settings-section">
              <div class="admin-section-head">
                <h3>เวลาเปิด-ปิดปกติ</h3>
                <p class="muted">ใช้ทุกวันที่ไม่ได้ตั้งในแท็บ <strong>เวลาเปิด-ปิดเฉพาะวัน</strong></p>
              </div>
              <div class="admin-form-row" style="flex-wrap:wrap">
                <label class="admin-label-grow">
                  เวลาเปิดร้าน
                  <select v-model.number="shopOpenHour" class="admin-input">
                    <option v-for="h in hourOptions" :key="`open-${h}`" :value="h">{{ formatHmLabel(h, 0) }}</option>
                  </select>
                </label>
                <label class="admin-label-grow">
                  จองสุดท้ายได้ถึง
                  <select v-model.number="shopLastBookingHour" class="admin-input">
                    <option v-for="h in hourOptions" :key="`last-${h}`" :value="h">
                      {{ formatLastBookingOptionLabel(h, bookingSlotHours) }}
                    </option>
                  </select>
                </label>
                <button class="btn primary admin-action-btn" style="align-self:flex-end" @click="saveShopHours">บันทึกเวลาเปิด-ปิด</button>
              </div>
              <div class="shop-hours-preview">
                <i class="ti ti-clock" style="font-size:16px;color:var(--color-primary)"></i>
                ลูกค้าจะเห็นช่วง
                <strong>{{ formatHmLabel(shopOpenHour, 0) }} – {{ formatHmLabel(shopLastBookingHour, 0) }}</strong>
                (ปิดรับ {{ formatHmLabel(shopLastBookingHour + bookingSlotHours, 0) }})
              </div>
            </div>

            <div v-show="activeBlocksSection === 'day-hours'" id="blocks-day-hours" class="admin-settings-section">
              <label v-if="shopFeaturesStore.staffEnabled && dayHoursStaffList.length" class="admin-label-grow" style="display:block;max-width:280px;margin-bottom:12px">
                ตั้งเวลาให้
                <select v-model="dayHoursStaffId" class="admin-input" @change="onDayHoursStaffChange">
                  <option value="">ทั้งร้าน</option>
                  <option v-for="staff in dayHoursStaffList" :key="staff.id" :value="staff.id">
                    {{ staff.name }}
                  </option>
                </select>
              </label>
              <template v-if="!selectedDayHoursDate">
                <div class="admin-section-head">
                  <h3>เวลาเปิด-ปิดเฉพาะวัน</h3>
                  <p v-if="shopFeaturesStore.staffEnabled && dayHoursStaffList.length" class="muted">
                    เลือกทั้งร้านหรือช่าง แล้วกดวันในปฏิทิน · ช่างที่ยังไม่ตั้งเวลาเองจะใช้เวลาของทั้งร้าน ·
                    วันที่ไม่ตั้งจะใช้แท็บ <strong>เวลาเปิด-ปิดปกติ</strong>
                  </p>
                  <p v-else class="muted">
                    สำหรับวันที่อยากเปิด-ปิดไม่ตามปกติ · กดวันในปฏิทินแล้วเพิ่มช่วงเวลา ·
                    วันที่ไม่ตั้งจะใช้แท็บ <strong>เวลาเปิด-ปิดปกติ</strong>
                  </p>
                </div>

                <div class="service-cal-nav">
                  <button type="button" class="btn service-cal-nav-btn" @click="shiftDayHoursMonth(-1)" aria-label="ดูเดือนก่อนหน้าในเวลาเปิด-ปิดเฉพาะวัน">
                    <i class="ti ti-chevron-left" aria-hidden="true"></i>
                  </button>
                  <span class="service-cal-month">{{ dayHoursMonthLabel }}</span>
                  <button type="button" class="btn service-cal-nav-btn" @click="shiftDayHoursMonth(1)" aria-label="ดูเดือนถัดไปในเวลาเปิด-ปิดเฉพาะวัน">
                    <i class="ti ti-chevron-right" aria-hidden="true"></i>
                  </button>
                </div>

                <div class="service-cal-weekdays">
                  <span v-for="wd in serviceWeekdays" :key="`dh-${wd}`" class="service-cal-wd">{{ wd }}</span>
                </div>

                <div class="service-cal-grid">
                  <div v-for="(week, wi) in dayHoursCalendarWeeks" :key="`dh-week-${wi}`" class="service-cal-week">
                    <button
                      v-for="(cell, ci) in week"
                      :key="`dh-${wi}-${ci}`"
                      type="button"
                      class="service-cal-day day-hours-cal-day"
                      :class="{
                        empty: !cell,
                        today: cell?.isToday,
                        'has-hours': cell && dayHoursDayHasEntries(cell.iso) && !dayHoursDayClosed(cell.iso),
                        'is-closed': cell && dayHoursDayClosed(cell.iso),
                      }"
                      :disabled="!cell"
                      @click="cell && openDayHoursDate(cell.iso)"
                    >
                      <span v-if="cell" class="service-cal-num">{{ cell.day }}</span>
                      <span v-if="cell && dayHoursDayClosed(cell.iso)" class="day-hours-cal-badge closed">ปิด</span>
                      <span v-else-if="cell && dayHoursDayCount(cell.iso)" class="day-hours-cal-badge">{{ dayHoursDayCount(cell.iso) }}</span>
                    </button>
                  </div>
                </div>
              </template>

              <template v-else>
                <div class="service-day-header">
                  <button type="button" class="btn service-back-btn" @click="closeDayHoursDate">
                    <i class="ti ti-arrow-left" aria-hidden="true"></i>
                    กลับปฏิทิน
                  </button>
                  <div>
                    <h3>เวลาเปิด-ปิดวันที่ {{ formatServiceDateLabel(selectedDayHoursDate) }}</h3>
                    <p v-if="dayHoursStaffId" class="muted">ช่วงที่ตั้งวันนี้ใช้กับช่างคนนี้เท่านั้น · ถ้ายังไม่ตั้ง ลูกค้าจะเห็นเวลาของทั้งร้าน</p>
                    <p v-else class="muted">ช่วงที่ตั้งวันนี้จะใช้แทนเวลาเปิด-ปิดปกติ · เพิ่มได้หลายรายการจนถึง 23:59</p>
                  </div>
                </div>

                <AdminBookingDaySchedulePanel
                  :hours="dayHoursForSelectedDate"
                  :empty-hint="dayHoursEmptyHint"
                  :staff-scoped="!!dayHoursStaffId"
                  :shop-closed="selectedDayShopClosed"
                  :day-closed="selectedDayClosed"
                  :form-open="dayHourFormOpen"
                  :editing-id="dayHourEditingId"
                  :can-add-more="dayHourCanAddMore"
                  :can-toggle-closure="canToggleSelectedDayClosure"
                  :closure-saving="dayClosureSaving"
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
                  @toggle-closure="toggleSelectedDayClosure"
                  @generate-full-day="generateFullDayHours"
                  @open-add="openDayHourForm"
                  @edit="openDayHourEdit"
                  @remove="removeDayHourEntry"
                  @save="saveDayHourEntry"
                  @cancel-form="closeDayHourForm"
                />
              </template>
            </div>

            <div v-show="activeBlocksSection === 'slot-display'" id="blocks-slot-display" class="admin-settings-section">
              <div class="admin-section-head">
                <h3>ความยาวคิว</h3>
                <p class="muted">กำหนดความยาวคิวและวิธีแสดงช่วงเวลาในหน้าจองลูกค้า</p>
              </div>
              <div class="admin-form-row" style="flex-wrap:wrap;margin-bottom:12px">
                <label class="admin-label-grow">
                  ความยาวคิว (ชม.)
                  <select v-model.number="bookingSlotHours" class="admin-input">
                    <option :value="1">1 ชั่วโมง</option>
                    <option :value="2">2 ชั่วโมง</option>
                    <option :value="3">3 ชั่วโมง</option>
                    <option :value="4">4 ชั่วโมง</option>
                  </select>
                </label>
                <button type="button" class="btn primary admin-action-btn" style="align-self:flex-end" @click="saveBookingSlotHours">
                  บันทึกความยาวคิว
                </button>
              </div>

              <div class="service-option-form card-inner" style="margin-bottom:14px">
                <h4>ขยายเวลาจองตามบริการ</h4>
                <p class="muted">
                  เมื่อเปิด คิวจะยาวตามบริการที่เลือก · คิวถัดไปเริ่มจากเวลาจบจริง (เช่น 13:00–14:20 แล้วต่อ 14:20–15:20) · ช่วงที่ตั้งชนกันถูกรวมเป็นเส้นเดียว · ช่วงพักที่ขาดยังไม่จอง · เศษท้ายวันที่สั้นกว่า 1 ชม. ไม่เปิดเป็นคิวใหม่
                </p>
                <div class="admin-switch-stack" style="margin-bottom:10px">
                  <AdminSwitch
                    v-model="extendBookingByServices"
                    label="ขยายเวลาจองตามบริการ"
                    :save-status="autoSaveState('extend-booking:enabled').status"
                    :save-error="autoSaveState('extend-booking:enabled').error"
                    @update:model-value="(v) => saveExtendBookingToggle('enabled', v)"
                    @retry="autoSave.retry('extend-booking:enabled')"
                  />
                  <AdminSwitch
                    v-if="extendBookingByServices"
                    v-model="extendBookingPastClose"
                    label="ขยายเกินเวลาปิดร้านได้"
                    hint="ลูกค้าจองได้แม้บริการรวมยาวเกินเวลาปิด (ยังติดคิวถัดไปไม่ได้)"
                    :save-status="autoSaveState('extend-booking:past_close_enabled').status"
                    :save-error="autoSaveState('extend-booking:past_close_enabled').error"
                    @update:model-value="(v) => saveExtendBookingToggle('past_close_enabled', v)"
                    @retry="autoSave.retry('extend-booking:past_close_enabled')"
                  />
                </div>
                <div class="shop-hours-preview">
                  <i class="ti ti-hourglass" style="font-size:16px;color:var(--color-primary)"></i>
                  <template v-if="extendBookingByServices">
                    เปิดอยู่ — ตั้ง <strong>ระยะเวลา (นาที)</strong> ในแต่ละบริการด้วย
                  </template>
                  <template v-else>ปิดอยู่ — คิวใช้ความยาวตามที่ตั้งไว้เท่านั้น</template>
                </div>
              </div>

              <div class="service-option-form card-inner" style="margin-bottom:14px">
                <h4>ช่องว่างระหว่างคิว</h4>
                <p class="muted">
                  ไม่เกี่ยวกับความยาวคิวมาตรฐาน — ใช้กำหนดช่วงว่างสั้น ๆ ระหว่างคิว (เช่น 10:15–11:00) ว่าจะเปิดให้จองได้หรือไม่
                </p>
                <div class="admin-switch-stack" style="margin-bottom:10px">
                  <AdminSwitch
                    v-model="bookingMinGapEnabled"
                    label="เปิดจองช่องว่างระหว่างคิว"
                    hint="ปิด = ใช้ค่า 60 นาที (ช่องว่างสั้นกว่า 1 ชม. ไม่เปิดจอง)"
                    :save-status="autoSaveState('booking-min-gap:enabled').status"
                    :save-error="autoSaveState('booking-min-gap:enabled').error"
                    @update:model-value="saveBookingMinGapToggle"
                    @retry="autoSave.retry('booking-min-gap:enabled')"
                  />
                </div>
                <div v-if="bookingMinGapEnabled" class="admin-form-row" style="flex-wrap:wrap;align-items:flex-end;gap:10px">
                  <label class="admin-label-grow">
                    ช่องว่างขั้นต่ำ (นาที)
                    <input
                      v-model.number="bookingMinGapMinutes"
                      type="number"
                      min="15"
                      max="120"
                      step="15"
                      class="admin-input"
                      :disabled="settingToggleSaving === 'booking-min-gap:minutes'"
                      @change="saveBookingMinGapMinutes"
                    />
                  </label>
                  <p class="muted" style="margin:0;flex:1 1 220px">
                    ตัวอย่าง 30 น. → gap 45 น. (10:15–11:00) เปิดจองได้ · 45 น. → gap 45 น. พอดี · 60 น. = ค่าเดิม
                  </p>
                </div>
              </div>

              <div class="booking-view-toggle" role="group" aria-label="รูปแบบแสดงเวลาหน้าจอง">
                <button
                  type="button"
                  class="view-toggle-btn"
                  :class="{ active: bookingDisplayMode === 'normal' }"
                  :disabled="settingToggleSaving === 'booking-display'"
                  @click="selectBookingDisplayMode('normal')"
                >
                  <i class="ti ti-list" aria-hidden="true"></i>
                  ปกติ (ทีละชม.)
                </button>
                <button
                  type="button"
                  class="view-toggle-btn"
                  :class="{ active: bookingDisplayMode === 'slots_2h' }"
                  :disabled="settingToggleSaving === 'booking-display'"
                  @click="selectBookingDisplayMode('slots_2h')"
                >
                  <i class="ti ti-clock" aria-hidden="true"></i>
                  ช่วงบล็อก (กระโดด {{ bookingSlotHours }} ชม.)
                </button>
              </div>
              <div v-if="bookingDisplayMode === 'slots_2h'" class="shop-hours-preview">
                <i class="ti ti-layout-list" style="font-size:16px;color:var(--color-primary)"></i>
                ตัวอย่าง: {{ displaySlotPreview }}
              </div>
            </div>

            <div v-show="activeBlocksSection === 'advance'" id="blocks-advance-days" class="admin-settings-section">
              <div class="admin-section-head">
                <h3>จองล่วงหน้า</h3>
                <p class="muted">
                  กำหนดจำนวนวันล่วงหน้า — เปิด「ขยายวันจองล่วงหน้า」แล้ววันสิ้นสุดจะเลื่อนตามวันนี้
                  · ปิดแล้วจะล็อกวันสิ้นสุดจากวันที่กดบันทึก
                </p>
              </div>
              <div class="admin-switch-group">
                <div class="admin-switch-stack">
                  <AdminSwitch
                    v-model="advanceExtendEnabled"
                    label="ขยายวันจองล่วงหน้า"
                    hint="เปิด = ลูกค้าจองได้ล่วงหน้ากี่วันนับจากวันนี้เสมอ · ปิด = ล็อกวันสิ้นสุดไว้"
                    :save-status="autoSaveState('advance-days:extend').status"
                    :save-error="autoSaveState('advance-days:extend').error"
                    @update:model-value="saveAdvanceExtendToggle"
                    @retry="autoSave.retry('advance-days:extend')"
                  />
                </div>
              </div>
              <div class="admin-form-row">
                <label class="admin-label-grow">
                  จองล่วงหน้าได้ (วัน)
                  <input v-model.number="advanceDays" type="number" min="1" max="365" step="1" class="admin-input" />
                </label>
                <button class="btn primary admin-action-btn" @click="saveAdvanceDays">บันทึก</button>
              </div>
              <div class="shop-hours-preview">
                <i class="ti ti-calendar-event" style="font-size:16px;color:var(--color-primary)"></i>
                เปิดจองถึง <strong>{{ formatBookUntilLabel(bookUntilDate) }}</strong>
                <span v-if="bookUntilDate" class="muted">
                  ({{ advanceDays }} วัน
                  {{ advanceExtendEnabled ? 'นับจากวันนี้ · ขยายอัตโนมัติ' : 'นับจากวันที่กดบันทึกล่าสุด · ล็อกแล้ว' }})
                </span>
              </div>
            </div>

            <div v-show="activeBlocksSection === 'bulk'" class="admin-settings-section">
              <div class="admin-section-head">
                <h3>ปิดหลายวัน</h3>
                <p class="muted">ปิดทั้งวัน หรือ บางช่วงเวลา ตั้งแต่วันที่ที่เลือก</p>
              </div>

      <div class="bulk-block-box">
        <div class="admin-form-grid admin-bulk-settings">
          <label>
            ประเภท
            <select v-model="bulkBlockType" class="admin-input">
              <option value="partial">ปิดบางช่วงเวลา</option>
              <option value="full_day">ปิดทั้งวัน</option>
            </select>
          </label>
          <label v-if="bulkBlockType === 'partial'">
            เริ่ม (ชม.)
            <input v-model="bulkBlockStart" type="number" min="0" max="23" class="admin-input" />
          </label>
          <label v-if="bulkBlockType === 'partial'">
            ถึง (ชม.)
            <input v-model="bulkBlockEnd" type="number" min="1" max="24" class="admin-input" />
          </label>
        </div>
        <div class="admin-form-grid admin-bulk-grid">
          <label>
            เริ่มจากวันที่
            <input v-model="bulkStartDate" type="date" class="admin-input" />
          </label>
          <label>
            จำนวนวัน
            <input v-model.number="bulkDays" type="number" min="1" max="90" class="admin-input" />
          </label>
        </div>
        <div class="admin-form-row">
          <label class="admin-label-grow">
            หมายเหตุ
            <input v-model="bulkBlockNote" type="text" placeholder="เช่น พนักงานไม่พอ / ร้านปิดปรับปรุง" class="admin-input" />
          </label>
        </div>
        <p class="bulk-preview">{{ bulkPreviewText }}</p>
        <div class="bulk-preset-row">
          <button type="button" class="btn" :class="{ primary: bulkDays === 7 }" @click="bulkDays = 7">7 วัน</button>
          <button type="button" class="btn" :class="{ primary: bulkDays === 15 }" @click="bulkDays = 15">15 วัน</button>
          <button type="button" class="btn" :class="{ primary: bulkDays === 30 }" @click="bulkDays = 30">30 วัน</button>
          <button type="button" class="btn primary admin-action-btn" @click="createBulkBlocks">
            ยืนยันปิดล่วงหน้า
          </button>
                </div>
        </div>
      </div>

            <div v-show="activeBlocksSection === 'calendar'" class="admin-settings-section">
              <template v-if="!selectedBlockDate">
                <div class="admin-section-head">
                  <h3>ปิดทีละวัน</h3>
                  <p class="muted">กดวันที่ในปฏิทินเพื่อจัดการรายการปิด · สีตามสถานที่ให้บริการ</p>
                </div>

                <div class="service-cal-nav">
                  <button type="button" class="btn service-cal-nav-btn" @click="shiftBlockMonth(-1)" aria-label="ดูเดือนก่อนหน้าในปฏิทินปิดรับคิว">
                    <i class="ti ti-chevron-left" aria-hidden="true"></i>
                  </button>
                  <span class="service-cal-month">{{ blockMonthLabel }}</span>
                  <button type="button" class="btn service-cal-nav-btn" @click="shiftBlockMonth(1)" aria-label="ดูเดือนถัดไปในปฏิทินปิดรับคิว">
                    <i class="ti ti-chevron-right" aria-hidden="true"></i>
                  </button>
                </div>

                <div class="service-cal-weekdays">
                  <span v-for="wd in serviceWeekdays" :key="`blk-${wd}`" class="service-cal-wd">{{ wd }}</span>
                </div>

                <div class="service-cal-grid">
                  <div v-for="(week, wi) in blockCalendarWeeks" :key="`blk-week-${wi}`" class="service-cal-week">
                    <button
                      v-for="(cell, ci) in week"
                      :key="`blk-${wi}-${ci}`"
                      type="button"
                      class="service-cal-day block-cal-day"
                      :class="{
                        empty: !cell,
                        today: cell?.isToday && !blockDayColor(cell.iso),
                        'has-block': cell && blockDayMarker(cell.iso) && !blockDayColor(cell.iso),
                      }"
                      :style="cell ? blockDayStyle(cell.iso) : undefined"
                      :disabled="!cell"
                      @click="cell && openBlockDay(cell.iso)"
                    >
                      <span v-if="cell" class="service-cal-num">{{ cell.day }}</span>
                      <span
                        v-if="cell && blockDayMarker(cell.iso)"
                        class="block-cal-marker"
                        :class="blockDayMarker(cell.iso)"
                        :title="blockDayMarker(cell.iso) === 'full' ? 'ปิดทั้งวัน' : 'ปิดบางช่วงเวลา'"
                      >
                        {{ blockDayMarker(cell.iso) === 'full' ? '×' : '!' }}
                      </span>
                    </button>
                  </div>
                </div>

                <div class="booking-cal-legend block-cal-legend">
                  <span><span class="block-cal-marker full inline">×</span> ปิดทั้งวัน</span>
                  <span><span class="block-cal-marker partial inline">!</span> ปิดบางช่วงเวลา</span>
                </div>
              </template>

              <template v-else>
                <div class="service-day-header">
                  <button type="button" class="btn service-back-btn" @click="closeBlockDay">
                    <i class="ti ti-arrow-left" aria-hidden="true"></i>
                    กลับปฏิทิน
                  </button>
                  <div>
                    <h3>ปิดรับคิววันที่ {{ formatServiceDateLabel(selectedBlockDate) }}</h3>
                    <p v-if="blockDayColor(selectedBlockDate)" class="muted">
                      สถานที่ให้บริการ:
                      <span
                        class="block-day-color-dot"
                        :style="{ background: blockDayColor(selectedBlockDate) }"
                      ></span>
                    </p>
                  </div>
                </div>

                <div v-if="selectedDayBlocks.length === 0" class="state-card">
                  <i class="ti ti-calendar-off state-card-icon" aria-hidden="true"></i>
                  <p class="state-card-title">ยังไม่มีรายการปิดในวันนี้</p>
                </div>
                <div v-for="item in selectedDayBlocks" :key="item.id" class="admin-item">
                  <div>
                    <strong>
                      {{
                        item.is_full_day
                          ? 'ปิดทั้งวัน'
                          : `ปิดเวลา ${item.start_hour}:00 - ${item.end_hour}:00`
                      }}
                    </strong>
                    <p v-if="item.note" class="muted">{{ item.note }}</p>
                  </div>
                  <button class="btn danger" @click="removeBlock(item.id)">ลบ</button>
                </div>

                <h4 class="admin-subtitle">เพิ่มรายการปิดวันนี้</h4>
      <div class="admin-form-grid">
        <label>
          ประเภท
          <select v-model="blockType" class="admin-input">
            <option value="partial">ปิดบางช่วงเวลา</option>
            <option value="full_day">ปิดทั้งวัน</option>
          </select>
        </label>
        <label v-if="blockType === 'partial'">
          เริ่ม
          <input v-model="blockStart" type="number" min="0" max="23" class="admin-input" />
        </label>
        <label v-if="blockType === 'partial'">
          ถึง
          <input v-model="blockEnd" type="number" min="1" max="24" class="admin-input" />
        </label>
      </div>
      <div class="admin-form-row">
        <label class="admin-label-grow">
          หมายเหตุ
          <input v-model="blockNote" type="text" placeholder="เช่น พนักงานไม่พอ / ร้านปิดปรับปรุง" class="admin-input" />
        </label>
                  <button class="btn primary admin-action-btn" @click="createBlock">เพิ่มรายการปิด</button>
      </div>

                <h4 class="admin-subtitle admin-extra-title">เปิดรับเพิ่ม (นอกเวลาปกติ)</h4>
                <p class="muted admin-extra-hint">
                  เช่น เปิด 19:00–21:00 วันพิเศษ ทั้งที่ปกติปิดรับ 19:00
                </p>

                <div v-if="selectedDayExtraHours.length === 0" class="state-card">
                  <i class="ti ti-clock-plus state-card-icon" aria-hidden="true"></i>
                  <p class="state-card-title">ยังไม่มีช่วงเปิดเพิ่มในวันนี้</p>
                </div>
                <div v-for="item in selectedDayExtraHours" :key="item.id" class="admin-item admin-extra-item">
        <div>
                    <strong>เปิดเพิ่ม {{ item.start_hour }}:00 – {{ item.end_hour }}:00</strong>
                    <p v-if="item.note" class="muted">{{ item.note }}</p>
                  </div>
                  <button class="btn danger" @click="removeExtraHour(item.id)">ลบ</button>
                </div>

                <div class="admin-form-grid">
                  <label>
                    เริ่ม (ชม.)
                    <input v-model="extraStart" type="number" min="0" max="23" class="admin-input" />
                  </label>
                  <label>
                    ถึง (ชม.)
                    <input v-model="extraEnd" type="number" min="1" max="24" class="admin-input" />
                  </label>
                </div>
                <div class="admin-form-row">
                  <label class="admin-label-grow">
                    หมายเหตุ
                    <input v-model="extraNote" type="text" placeholder="เช่น เปิดคิวพิเศษช่วงเย็น" class="admin-input" />
                  </label>
                  <button class="btn primary admin-action-btn" @click="createExtraHour">เพิ่มช่วงเปิดรับ</button>
                </div>
              </template>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- ── รีวิว TikTok / Instagram ── -->
    <section v-show="activeTab === 'reviews'" class="admin-section">
      <div class="admin-section-head">
        <h3>คลิปรีวิว</h3>
        <p class="muted">วางลิงก์ TikTok หรือ Instagram ทีละคลิป</p>
      </div>

      <div id="reviews-clip-form" class="admin-settings-section">
      <template v-if="!clipForm.id">
      <div class="admin-form-row showcase-clip-form">
        <label class="admin-label-grow">
          ลิงก์ TikTok / Instagram
          <input
            v-model="clipForm.tiktok_url"
            type="url"
            class="admin-input"
            placeholder="https://www.tiktok.com/... หรือ https://www.instagram.com/p/..."
          />
        </label>
        <label class="admin-label-grow">
          ชื่อแสดง (ไม่บังคับ)
          <input
            v-model="clipForm.title"
            type="text"
            class="admin-input"
            placeholder="เช่น เจล french"
          />
        </label>
        <label class="admin-filter-item">
          แสดง
          <select v-model="clipForm.is_active" class="admin-input">
            <option :value="true">เปิด</option>
            <option :value="false">ปิด</option>
          </select>
        </label>
        </div>

      <div class="row">
        <button type="button" class="btn primary" @click="saveShowcaseClip">
          เพิ่มคลิป
        </button>
      </div>
      </template>
      </div>

      <div v-if="showcaseClips.length === 0" class="state-card" style="margin-top:14px">
        <i class="ti ti-brand-tiktok state-card-icon" aria-hidden="true"></i>
        <p class="state-card-title">ยังไม่มีคลิป</p>
        <p class="muted">วางลิงก์ด้านบนแล้วกดเพิ่มคลิป</p>
      </div>

      <div v-for="(item, index) in showcaseClips" :key="item.id" class="admin-item showcase-clip-item">
        <div class="showcase-clip-info">
          <img
            v-if="item.id && !showcaseThumbFailed.has(item.id)"
            :src="clipThumbnailSrc(item.id)"
            alt=""
            class="showcase-clip-preview"
            @error="onShowcaseThumbError(item.id)"
          />
          <div v-else class="showcase-clip-preview showcase-clip-preview-empty">ไม่มีปก</div>
          <div>
            <strong>{{ item.title || `คลิป #${index + 1}` }}</strong>
            <span class="user-badge-provider">{{ item.source === 'instagram' ? 'Instagram' : 'TikTok' }}</span>
            <span v-if="!item.is_active" class="user-badge-provider">ปิดแสดง</span>
            <p class="muted">ลำดับ {{ index + 1 }}</p>
          </div>
        </div>
        <div class="row">
          <button type="button" class="btn" :disabled="index === 0" @click="moveShowcaseClip(item, 'up')">
            ↑
          </button>
          <button
            type="button"
            class="btn"
            :disabled="index === showcaseClips.length - 1"
            @click="moveShowcaseClip(item, 'down')"
          >
            ↓
          </button>
          <button type="button" class="btn" @click="refreshShowcaseThumbnail(item)">ดึงปก</button>
          <button type="button" class="btn" @click="startEditClip(item)">แก้ไข</button>
          <button type="button" class="btn" @click="toggleShowcaseClip(item)">
            {{ item.is_active ? 'ปิดแสดง' : 'เปิดแสดง' }}
          </button>
          <button type="button" class="btn danger" @click="removeShowcaseClip(item)">ลบ</button>
        </div>
      </div>
    </section>

    <section v-if="activeTab === 'membership'" class="admin-settings-section">
      <AdminMembershipPanel :active="true" />
    </section>

    <section v-if="activeTab === 'prizes'" class="admin-settings-section">
      <AdminPrizeDrawPanel :active="true" />
    </section>

    <AdminManualPanel v-if="activeTab === 'manual'" />

    <AdminRenewalPanel
      v-if="showRenewalTab && activeTab === 'renewal'"
      :is-super-admin="isSuperAdmin"
      :shop-slug="shopSlug"
      :active="true"
      :branch-usage="currentBranchUsage"
      :branch-shops="branchShopsForRenewal"
      :format-usage-expiry-date="formatUsageExpiryDate"
      @shops-changed="onRenewalShopsChanged"
    />

    <AdminShopFeaturesPanel
      v-if="isSuperAdmin && shopSlug === 'default' && activeTab === 'features'"
      :is-super-admin="isSuperAdmin"
      :shop-slug="shopSlug"
      :active="true"
      @saved="onShopFeaturesPanelSaved"
    />

    <!-- ── ผู้ใช้ ── -->
    <section v-show="activeTab === 'users'" class="admin-section">
      <div class="admin-section-head">
        <h3>รายชื่อผู้ใช้</h3>
        <p v-if="showSuperAdminUserScopeFilter && userBookedScope === 'default_shop'" class="muted">
          เฉพาะผู้ใช้ที่เคยจองสาขา default
        </p>
        <p v-else-if="shopSlug === 'default'" class="muted">ผู้ใช้ทั้งหมดในระบบ</p>
        <p v-else class="muted">ลูกค้าที่เคยจองสาขา /{{ shopSlug }}</p>
      </div>
      <div class="admin-form-row" style="margin-bottom:14px;flex-wrap:wrap">
        <label v-if="showSuperAdminUserScopeFilter" class="admin-label-grow">
          แสดงรายชื่อ
          <select
            v-model="userBookedScope"
            class="admin-input"
            @change="loadUsers({ reset: true })"
          >
            <option value="all">ผู้ใช้ทั้งหมดในระบบ</option>
            <option value="default_shop">ลูกค้าที่จองสาขา default</option>
          </select>
        </label>
        <label class="admin-label-grow">
          ค้นหา
          <input
            v-model="userSearch"
            type="text"
            placeholder="ชื่อหรืออีเมล..."
            class="admin-input"
          />
        </label>
        <button
          v-if="canManageShopAdmins"
          type="button"
          class="btn primary admin-action-btn"
          style="align-self:flex-end"
          @click="openStaffAdd"
        >
          <i class="ti ti-user-plus" aria-hidden="true"></i>
          {{ staffAddBtnLabel }}
        </button>
      </div>

      <p v-if="usersTotal > 0" class="muted admin-users-count">
        แสดง {{ users.length }} จาก {{ usersTotal }} คน
      </p>

      <div v-if="usersLoading" class="state-card">
        <i class="ti ti-loader-2 state-card-icon" aria-hidden="true"></i>
        <span class="state-card-title">กำลังโหลดรายชื่อ</span>
      </div>
      <div v-else-if="filteredUsers.length === 0" class="state-card">
        <i class="ti ti-users state-card-icon" aria-hidden="true"></i>
        <span class="state-card-title">ไม่พบผู้ใช้</span>
      </div>

      <div ref="usersListRef" class="admin-users-list">
      <div v-for="u in filteredUsers" :key="u.id" class="admin-item user-item">
        <div class="user-info">
          <strong>{{ u.name }}</strong>
          <span class="user-badge-provider">{{ providerLabel(u.provider) }}</span>
          <span v-if="u.is_admin" class="user-badge-admin">
            แอดมิน · {{ adminShopLabel(u) }}
          </span>
          <p class="muted">{{ u.email || '-' }}</p>
          <p v-if="u.provider === 'phone'" class="muted">ล็อกอิน: {{ u.provider_id }}</p>
          <p class="muted">
            แต้ม {{ u.total_points }} ·
            จอง {{ u.total_bookings }} ครั้ง ·
            เสร็จ {{ u.completed_bookings }} ครั้ง ·
            ยกเลิก {{ u.cancelled_bookings ?? 0 }} ครั้ง ·
            สมัคร {{ formatDateKey(u.created_at) }}
          </p>
          <p v-if="u.admin_note" class="user-admin-note">หมายเหตุ: {{ u.admin_note }}</p>
        </div>
        <div class="row" style="flex-shrink:0">
          <button type="button" class="btn" @click="openSendMessageModal(u)">ส่งข้อความ</button>
          <button type="button" class="btn primary" @click="openAdminChat(u.id)">ไปแชท</button>
          <button type="button" class="btn primary" @click="openUserHistory(u)">ประวัติจอง</button>
          <button type="button" class="btn" @click="openGrantPoints(u)">มอบแต้ม</button>
          <button type="button" class="btn" @click="openGrantCoupon(u)">มอบคูปอง</button>
          <button type="button" class="btn" @click="editUser(u)">แก้ไขข้อมูล</button>
          <button
            v-if="canToggleUserAdmin(u)"
            class="btn"
            :class="u.is_admin ? 'danger' : ''"
            @click="toggleAdmin(u)"
          >
            {{ u.is_admin ? 'ถอดแอดมิน' : 'ให้สิทธิ์แอดมิน' }}
          </button>
          <button v-if="!u.is_admin" class="btn danger" @click="deleteUser(u)">ลบ</button>
        </div>
      </div>
      <div ref="usersSentinelRef" class="admin-users-sentinel" aria-hidden="true"></div>
      </div>
      <p v-if="usersLoadingMore" class="muted admin-users-loading">กำลังโหลดเพิ่ม...</p>
      <p
        v-else-if="usersHasMore && filteredUsers.length > 0"
        class="muted admin-users-load-hint"
      >
        เลื่อนลงล่างสุดเพื่อโหลดเพิ่มอีก {{ USER_PAGE_SIZE }} คน
      </p>
    </section>

    <Teleport to="body">
      <div
        v-if="shopEditOpen"
        class="booking-edit-backdrop"
        @click.self="closeShopEdit"
      >
        <div class="booking-edit-modal card" role="dialog" aria-labelledby="shop-edit-title">
          <div class="booking-edit-header">
            <h3 id="shop-edit-title">แก้ไขสาขา</h3>
            <button type="button" class="booking-edit-close" aria-label="ปิดหน้าต่างแก้ไขสาขา" @click="closeShopEdit">×</button>
          </div>
          <p v-if="shopEditItem" class="muted booking-edit-meta">/{{ shopEditItem.slug }}</p>
          <label class="booking-edit-field">
            ชื่อสาขา
            <input v-model="shopEditName" id="shop-edit-name-input" class="admin-input" @input="shopEditError = ''" />
          </label>
          <AdminSwitch v-model="shopEditActive" label="เปิดใช้งาน" />
          <label class="booking-edit-field">
            จำกัดเวลาใช้งาน (วัน)
            <input
              v-model="shopEditUsageLimitDays"
              type="number"
              min="1"
              max="3650"
              class="admin-input"
              placeholder="ว่าง = ไม่จำกัด"
              @input="shopEditError = ''"
            />
            <span class="usage-preset-row">
              <button type="button" class="btn usage-preset-btn" @click="shopEditUsageLimitDays = ''">ไม่จำกัด</button>
              <button
                v-for="days in USAGE_PRESET_DAYS"
                :key="`edit-usage-${days}`"
                type="button"
                class="btn usage-preset-btn"
                @click="shopEditUsageLimitDays = String(days)"
              >
                {{ days }} ว.
              </button>
            </span>
          </label>
          <p v-if="shopEditItem?.usage_expires_at" class="muted booking-edit-meta">
            หมดอายุ: {{ formatUsageExpiryDate(shopEditItem.usage_expires_at) }}
            <template v-if="shopEditItem.usage_days_remaining != null">
              · เหลือ {{ shopEditItem.usage_days_remaining }} วัน
            </template>
          </p>
          <label v-if="hasUsageLimitInput(shopEditUsageLimitDays)" class="admin-checkbox">
            <input v-model="shopEditResetUsage" type="checkbox" />
            เริ่มนับระยะเวลาใหม่ (จากวันนี้)
          </label>
          <p v-if="shopEditError" class="alert error">{{ shopEditError }}</p>
          <div class="booking-edit-actions">
            <button type="button" class="btn" :disabled="shopEditSaving" @click="closeShopEdit">ยกเลิก</button>
            <button type="button" class="btn primary" :disabled="shopEditSaving" @click="saveShopEdit">
              {{ shopEditSaving ? 'กำลังบันทึก...' : 'บันทึก' }}
            </button>
          </div>
        </div>
      </div>

      <div
        v-if="chatSendOpen"
        class="booking-edit-backdrop"
        @click.self="closeSendMessageModal"
      >
        <div id="admin-chat-send-modal" class="booking-edit-modal card" role="dialog" aria-labelledby="chat-send-title">
          <div class="booking-edit-header">
            <h3 id="chat-send-title">ส่งข้อความ</h3>
            <button type="button" class="booking-edit-close" aria-label="ปิดหน้าต่างส่งข้อความ" @click="closeSendMessageModal">×</button>
          </div>
          <p v-if="chatSendUser" class="muted booking-edit-meta">
            ถึง <strong>{{ chatSendUser.name }}</strong>
            · {{ chatSendUser.email || '-' }}
          </p>
          <label class="booking-edit-field">
            ข้อความ
            <textarea
              id="admin-chat-send-input"
              v-model="chatSendBody"
              rows="4"
              class="admin-input"
              placeholder="พิมพ์ข้อความ..."
              maxlength="2000"
              @input="chatSendError = ''"
            />
          </label>
          <p v-if="chatSendError" class="alert error">{{ chatSendError }}</p>
          <div class="booking-edit-actions">
            <button type="button" class="btn" :disabled="chatSendSaving" @click="closeSendMessageModal">ยกเลิก</button>
            <button type="button" class="btn primary" :disabled="chatSendSaving || !chatSendBody.trim()" @click="submitSendMessageModal">
              {{ chatSendSaving ? 'กำลังส่ง...' : 'ส่งข้อความ' }}
            </button>
          </div>
        </div>
      </div>

      <div
        v-if="userHistoryOpen"
        class="booking-edit-backdrop"
        @click.self="closeUserHistory"
      >
        <div class="booking-edit-modal card user-history-modal" role="dialog" aria-labelledby="user-history-title">
          <div class="booking-edit-header">
            <h3 id="user-history-title">ประวัติการจอง</h3>
            <button type="button" class="btn booking-edit-close" aria-label="ปิดประวัติการจอง" @click="closeUserHistory">
              <i class="ti ti-x" aria-hidden="true"></i>
            </button>
          </div>

          <template v-if="userHistoryUser">
            <p class="muted booking-edit-meta">
              <strong>{{ userHistoryUser.name }}</strong>
              · {{ userHistoryUser.email || '-' }}
            </p>
            <p class="muted booking-edit-meta">
              {{ providerLabel(userHistoryUser.provider) }}
              <template v-if="userHistoryUser.provider === 'phone'"> · {{ userHistoryUser.provider_id }}</template>
              · แต้ม {{ userHistoryUser.total_points ?? 0 }}
            </p>
          </template>

          <p v-if="userHistoryLoading" class="muted user-history-empty">กำลังโหลด...</p>
          <p v-else-if="userHistoryError" class="user-history-error">{{ userHistoryError }}</p>
          <p v-else-if="userHistoryBookings.length === 0" class="muted user-history-empty">ยังไม่มีประวัติการจอง</p>

          <div v-else class="user-history-list">
            <div v-for="item in userHistoryBookings" :key="item.id" class="user-history-item">
              <div class="user-history-item-main">
                <strong>{{ formatServiceDateLabel(formatDateKey(item.booking_date)) }}</strong>
                <span class="user-history-time">{{ bookingTimeRange(item) }}</span>
                <span class="user-history-status" :class="statusBadgeClass(item.status)">
                  {{ statusLabel(item.status) }}
                </span>
              </div>
              <p v-if="item.nail_options?.length" class="muted user-history-services">
                {{ item.nail_options.map((o) => o.option_name).join(', ') }}
              </p>
              <p class="muted user-history-meta">
                จองเมื่อ {{ formatCreatedAt(item.created_at) }}
                <template v-if="item.status === 'done'">
                  · ยอด {{ formatBookingTotal(item.total) }}
                  <template v-if="item.completed_at"> · เสร็จ {{ formatCreatedAt(item.completed_at) }}</template>
                </template>
              </p>
            </div>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="staffAddOpen"
        id="admin-staff-add-modal"
        class="booking-edit-backdrop"
        @click.self="closeStaffAdd"
      >
        <div class="booking-edit-modal card" role="dialog" aria-labelledby="staff-add-title">
          <div class="booking-edit-header">
            <h3 id="staff-add-title">{{ staffAddBtnLabel }}</h3>
            <button type="button" class="booking-edit-close" aria-label="ปิดหน้าต่างเพิ่มแอดมิน" @click="closeStaffAdd">×</button>
          </div>
          <p v-if="isSuperAdmin" class="muted booking-edit-meta">
            สร้างบัญชีล็อกอินเบอร์โทร + ให้สิทธิ์แอดมินตามสาขาที่เลือก
          </p>
          <p v-else class="muted booking-edit-meta">
            สร้างบัญชีล็อกอินเบอร์โทร + ให้สิทธิ์แอดมินสาขา <strong>/{{ shopSlug }}</strong> เท่านั้น
          </p>

          <label class="booking-edit-field">
            ชื่อ *
            <input
              v-model="staffAddName"
              type="text"
              class="admin-input"
              placeholder="ชื่อที่ใช้ล็อกอิน"
              @input="staffAddError = ''"
            />
          </label>

          <label class="booking-edit-field">
            เบอร์โทร *
            <input
              v-model="staffAddPhone"
              type="tel"
              class="admin-input"
              placeholder="เช่น 0812345678"
              @input="staffAddError = ''"
            />
          </label>

          <label v-if="isSuperAdmin" class="booking-edit-field">
            สาขาที่ดูแล
            <select v-model="staffAddShopSlug" class="admin-input" @change="staffAddError = ''">
              <option value="default">ทุกสาขา (แอดมินหลัก)</option>
              <option v-for="shop in branchShopOptions" :key="shop.id" :value="shop.slug">
                {{ shop.name }} ({{ shop.slug }})
              </option>
            </select>
          </label>

          <p class="muted booking-edit-meta">
            ช่างล็อกอินที่หน้าเข้าสู่ระบบด้วย <strong>ชื่อ + เบอร์โทร</strong> เหมือนลูกค้า
          </p>

          <p v-if="staffAddError" class="alert error">{{ staffAddError }}</p>

          <div class="booking-edit-actions">
            <button type="button" class="btn" :disabled="staffAddSaving" @click="closeStaffAdd">
              ยกเลิก
            </button>
            <button type="button" class="btn primary" :disabled="staffAddSaving" @click="saveStaffAdd">
              {{ staffAddSaving ? 'กำลังสร้าง...' : 'สร้างแอดมิน' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="grantPointsOpen"
        class="booking-edit-backdrop"
        @click.self="closeGrantPoints"
      >
        <div class="booking-edit-modal card" role="dialog" aria-labelledby="grant-points-title">
          <div class="booking-edit-header">
            <h3 id="grant-points-title">มอบแต้ม</h3>
            <button type="button" class="booking-edit-close" aria-label="ปิด" @click="closeGrantPoints">×</button>
          </div>
          <p v-if="grantPointsUser" class="muted booking-edit-meta">
            {{ grantPointsUser.name }} · แต้มปัจจุบัน {{ Number(grantPointsUser.total_points || 0).toLocaleString('th-TH') }}
          </p>
          <label class="booking-edit-field">
            จำนวนแต้มที่มอบเพิ่ม
            <input
              v-model.number="grantPointsAmount"
              type="number"
              min="1"
              step="1"
              class="admin-input"
              placeholder="เช่น 50"
            />
          </label>
          <p class="muted booking-edit-meta">บวกเข้ายอดแต้มของสาขานี้ ไม่หักจากแต้มอื่น</p>
          <p v-if="grantPointsError" class="alert error">{{ grantPointsError }}</p>
          <div class="booking-edit-actions">
            <button type="button" class="btn" :disabled="grantPointsSaving" @click="closeGrantPoints">ยกเลิก</button>
            <button type="button" class="btn primary" :disabled="grantPointsSaving" @click="submitGrantPoints">
              {{ grantPointsSaving ? 'กำลังบันทึก...' : 'มอบแต้ม' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="grantCouponOpen"
        class="booking-edit-backdrop"
        @click.self="closeGrantCoupon"
      >
        <div class="booking-edit-modal card" role="dialog" aria-labelledby="grant-coupon-title">
          <div class="booking-edit-header">
            <h3 id="grant-coupon-title">มอบคูปอง</h3>
            <button type="button" class="booking-edit-close" aria-label="ปิด" @click="closeGrantCoupon">×</button>
          </div>
          <p class="muted booking-edit-meta">มอบให้ลูกค้าโดยไม่หักแต้ม · ใช้ได้ที่สาขานี้</p>
          <label class="booking-edit-field">
            ลูกค้า
            <input
              v-model="grantCouponUserQuery"
              type="search"
              class="admin-input"
              placeholder="ค้นหาชื่อ อีเมล หรือเบอร์โทร"
              autocomplete="off"
              @input="grantCouponUser = null; scheduleGrantCouponUserSearch()"
            />
          </label>
          <ul v-if="grantCouponUserResults.length" class="grant-coupon-user-pick">
            <li v-for="item in grantCouponUserResults" :key="item.id">
              <button type="button" class="btn" @click="selectGrantCouponUser(item)">
                {{ item.name }} · {{ item.email || item.provider_id || '-' }}
              </button>
            </li>
          </ul>
          <p v-else-if="grantCouponUserLoading" class="muted">กำลังค้นหา...</p>
          <p v-else-if="grantCouponUser" class="muted">เลือก: <strong>{{ grantCouponUser.name }}</strong></p>

          <AdminSwitch v-model="grantCouponCustom" label="กำหนดคูปองเอง" hint="ปิด = เลือกจากแบบคูปองที่สร้างไว้" />

          <template v-if="grantCouponCustom">
            <label class="booking-edit-field">
              ชื่อที่แสดง
              <input v-model="grantCouponName" type="text" class="admin-input" maxlength="80" />
            </label>
            <label class="booking-edit-field">
              ส่วนลด (%)
              <input v-model.number="grantCouponDiscount" type="number" min="1" max="100" step="1" class="admin-input" />
            </label>
            <label class="booking-edit-field">
              ใช้ได้ (วัน) — ว่าง = ไม่หมดอายุ
              <input v-model.number="grantCouponValidDays" type="number" min="1" step="1" class="admin-input" />
            </label>
          </template>
          <label v-else class="booking-edit-field">
            แบบคูปอง
            <select v-model="grantCouponOfferId" class="admin-input">
              <option v-if="!grantCouponOffers.length" value="" disabled>ยังไม่มีแบบคูปอง — สร้างด้านบนหรือเปิดกำหนดเอง</option>
              <option v-for="offer in grantCouponOffers" :key="offer.id" :value="offer.id">
                {{ offer.name }} · ลด {{ offer.discount_percent }}% · {{ offer.valid_days ? `ใช้ได้ ${offer.valid_days} วัน` : 'ไม่หมดอายุ' }}
              </option>
            </select>
          </label>

          <p v-if="grantCouponError" class="alert error">{{ grantCouponError }}</p>
          <div class="booking-edit-actions">
            <button type="button" class="btn" :disabled="grantCouponSaving" @click="closeGrantCoupon">ยกเลิก</button>
            <button
              type="button"
              class="btn primary"
              :disabled="grantCouponSaving || !grantCouponUser"
              @click="submitGrantCoupon"
            >
              {{ grantCouponSaving ? 'กำลังมอบ...' : 'มอบคูปอง' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="userEditOpen"
        class="booking-edit-backdrop"
        @click.self="closeUserEdit"
      >
        <div id="admin-user-edit-modal" class="booking-edit-modal card" role="dialog" aria-labelledby="user-edit-title">
          <div class="booking-edit-header">
            <h3 id="user-edit-title">แก้ไขข้อมูลผู้ใช้</h3>
            <button type="button" class="btn booking-edit-close" aria-label="ปิดหน้าต่างแก้ไขผู้ใช้" @click="closeUserEdit">
              <i class="ti ti-x" aria-hidden="true"></i>
            </button>
          </div>

          <p v-if="userEditItem" class="muted booking-edit-meta">
            {{ providerLabel(userEditItem.provider) }} · สมัคร {{ formatDateKey(userEditItem.created_at) }}
          </p>
          <p v-if="userEditItem" class="muted booking-edit-meta user-edit-readonly-stats">
            จอง {{ userEditItem.total_bookings }} ครั้ง · เสร็จ {{ userEditItem.completed_bookings }} ครั้ง ·
            ยกเลิก {{ userEditItem.cancelled_bookings ?? 0 }} ครั้ง
            <span class="user-edit-readonly-hint">(คำนวณจากคิว แก้ไขไม่ได้)</span>
          </p>

          <label class="booking-edit-field">
            ชื่อ
            <input
              v-model="userEditName"
              type="text"
              class="admin-input"
              @input="userEditError = ''"
            />
          </label>

          <label class="booking-edit-field">
            รหัสล็อกอิน
            <input
              v-if="userEditItem?.provider === 'phone'"
              v-model="userEditLoginId"
              type="tel"
              class="admin-input"
              placeholder="เบอร์โทรที่ใช้ล็อกอิน"
              @input="userEditError = ''"
            />
            <input
              v-else
              :value="userEditItem?.provider_id || '-'"
              type="text"
              class="admin-input"
              disabled
            />
            <span v-if="userEditItem?.provider !== 'phone'" class="user-edit-readonly-hint">
              บัญชี {{ providerLabel(userEditItem?.provider) }} ล็อกอินผ่าน {{ providerLabel(userEditItem?.provider) }} โดยตรง
            </span>
          </label>

          <label class="booking-edit-field">
            อีเมล
            <input
              v-model="userEditEmail"
              type="email"
              class="admin-input"
              @input="userEditError = ''"
            />
          </label>

          <label class="booking-edit-field">
            แต้ม
            <input
              v-model.number="userEditPoints"
              type="number"
              min="0"
              step="1"
              class="admin-input"
              @input="userEditError = ''"
            />
          </label>

          <AdminSwitch
            v-if="canEditUserAdminRights(userEditItem)"
            v-model="userEditIsAdmin"
            label="สิทธิ์แอดมิน"
            :disabled="userEditItem?.id === auth.user?.id && userEditItem?.is_admin"
            @update:model-value="userEditError = ''"
          />

          <label v-if="isSuperAdmin && userEditIsAdmin" class="booking-edit-field">
            สาขาที่ดูแล
            <select v-model="userEditAdminShopSlug" class="admin-input" @change="userEditError = ''">
              <option value="default">ทุกสาขา (แอดมินหลัก)</option>
              <option v-for="shop in branchShopOptions" :key="shop.id" :value="shop.slug">
                {{ shop.name }} ({{ shop.slug }})
              </option>
            </select>
          </label>

          <p
            v-else-if="canEditUserAdminRights(userEditItem) && userEditIsAdmin"
            class="muted booking-edit-meta"
          >
            สาขาที่ดูแล: <strong>{{ shopStore.shopName || shopSlug }}</strong> (/{{ shopSlug }})
          </p>

          <label class="booking-edit-field">
            หมายเหตุ
            <textarea
              v-model="userEditNote"
              class="admin-input user-edit-note"
              rows="4"
              placeholder="บันทึกหมายเหตุเกี่ยวกับลูกค้า..."
              @input="userEditError = ''"
            />
          </label>

          <p v-if="userEditError" class="alert error">{{ userEditError }}</p>

          <div class="booking-edit-actions">
            <button type="button" class="btn" :disabled="userEditSaving" @click="closeUserEdit">
              ยกเลิก
            </button>
            <button
              type="button"
              class="btn primary"
              :disabled="userEditSaving"
              @click="saveUserEdit"
            >
              {{ userEditSaving ? 'กำลังบันทึก...' : 'บันทึก' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="bookingAddOpen"
        class="booking-edit-backdrop"
        @click.self="closeBookingAdd"
      >
        <div class="booking-edit-modal card" role="dialog" aria-labelledby="booking-add-title">
          <div class="booking-edit-header">
            <h3 id="booking-add-title">เพิ่มคิว</h3>
            <button type="button" class="btn booking-edit-close" aria-label="ปิดหน้าต่างเพิ่มคิว" @click="closeBookingAdd">
              <i class="ti ti-x" aria-hidden="true"></i>
            </button>
          </div>

          <p class="muted booking-edit-meta">
            วันที่ {{ formatServiceDateLabel(bookingAddDate) }}
            <span v-if="bookingAddDate && bookingAddDate < todayYmd()"> · จองย้อนหลัง</span>
          </p>

          <label class="booking-edit-field">
            ค้นหาลูกค้า
            <input
              v-model="bookingAddUserQuery"
              type="search"
              class="admin-input"
              placeholder="ชื่อ อีเมล หรือเบอร์โทร"
              @input="bookingAddError = ''; queueBookingUserSearch('add')"
            />
          </label>
          <p v-if="bookingAddUserSearching" class="muted booking-edit-hint">กำลังค้นหาลูกค้า...</p>
          <p v-else-if="bookingAddUserQuery.trim() && !bookingAddUserResults.length" class="muted booking-edit-hint">
            ไม่พบลูกค้า · ลูกค้าใหม่ที่ยังไม่เคยจองร้านนี้ ให้พิมพ์เบอร์โทรหรืออีเมลให้ครบ
          </p>

          <label class="booking-edit-field">
            ลูกค้า
            <select v-model="bookingAddUserId" class="admin-input" @change="bookingAddError = ''">
              <option value="">-- เลือกลูกค้า --</option>
              <option v-for="u in bookingAddUsers" :key="u.id" :value="u.id">
                {{ bookingUserOptionLabel(u) }}
              </option>
            </select>
          </label>

          <label v-if="bookingAddHasStaff" class="booking-edit-field">
            ช่าง
            <select v-model="bookingAddStaffId" class="admin-input" @change="onBookingAddStaffChange">
              <option value="">-- เลือกช่าง --</option>
              <option v-for="staff in bookingAddStaffList" :key="staff.id" :value="staff.id">
                {{ staff.name }}
              </option>
            </select>
          </label>

          <label class="booking-edit-field">
            เวลาเริ่ม
            <select
              v-model="bookingAddSlotKey"
              class="admin-input"
              :disabled="bookingAddHasStaff && !bookingAddStaffId"
              @change="bookingAddError = ''"
            >
              <option v-if="bookingAddHasStaff && !bookingAddStaffId" value="" disabled>เลือกช่างก่อน</option>
              <option v-else-if="bookingAddDayClosed" value="" disabled>วันนี้ไม่รับคิว</option>
              <option v-else-if="!bookingAddHourOptions.length" value="" disabled>ไม่มีช่วงเวลาว่าง</option>
              <option v-for="opt in bookingAddHourOptions" :key="opt.key" :value="opt.key">
                {{ opt.label }}
              </option>
            </select>
          </label>

          <label class="booking-edit-field">
            สถานะ
            <select v-model="bookingAddStatus" class="admin-input" @change="bookingAddError = ''">
              <option value="awaiting_payment">{{ BOOKING_STATUS.awaiting_payment.label }}</option>
              <option value="pending">{{ BOOKING_STATUS.pending.label }}</option>
              <option value="done">{{ BOOKING_STATUS.done.label }}</option>
            </select>
          </label>

          <label class="booking-edit-field">
            ยอดเงิน (บาท)
            <input
              v-model="bookingAddTotal"
              type="number"
              min="0"
              step="1"
              class="admin-input"
              :placeholder="bookingAddStatus === 'done' ? `จำเป็นสำหรับสถานะ${BOOKING_STATUS.done.label}` : 'ไม่บังคับ'"
              @input="bookingAddError = ''"
            />
          </label>

          <label
            v-if="bookingAddStatus === 'done' && couponManualCompletionPoints"
            class="booking-edit-field"
          >
            แต้มที่ให้ลูกค้า
            <input
              v-model.number="bookingAddCompletionPoints"
              type="number"
              min="0"
              step="1"
              class="admin-input"
              @input="bookingAddError = ''"
            />
          </label>

          <div class="booking-edit-services">
            <p class="booking-edit-label">บริการ</p>
            <p class="muted booking-edit-hint">
              {{ bookingAddHasStaff && !bookingAddStaffId
                ? 'เลือกช่างก่อน แล้วเลือกบริการของช่างคนนั้น'
                : 'เลือกหมวดหมู่ก่อน แล้วเลือกบริการ · แสดงเฉพาะวันจองนี้' }}
            </p>
            <p v-if="bookingAddLoading" class="muted">กำลังโหลดรายการบริการ...</p>
            <template v-else>
              <div v-if="bookingAddRequiredOptions.length" class="booking-edit-option-list booking-edit-required-list">
                <p class="booking-edit-sub-label">บริการบังคับ</p>
                <label
                  v-for="opt in bookingAddRequiredOptions"
                  :key="`add-req-${opt.id}`"
                  class="booking-edit-option required selected"
                >
                  <input
                    v-model="bookingAddSelectedIds"
                    type="checkbox"
                    class="booking-edit-option-input"
                    :value="String(opt.id)"
                    disabled
                  />
                  <span class="booking-edit-option-name">
                    {{ opt.option_name }}
                    <span v-if="formatBookingOptionDuration(opt)" class="booking-edit-option-duration">
                      {{ formatBookingOptionDuration(opt) }}
                    </span>
                    <span class="booking-edit-required">บังคับ</span>
                  </span>
                  <span v-if="opt.description" class="booking-edit-option-desc">{{ opt.description }}</span>
                </label>
              </div>

              <div v-if="bookingAddBookableCategories.length > 1" class="admin-booking-category-row">
                <button
                  v-for="cat in bookingAddBookableCategories"
                  :key="`add-cat-${cat.id}`"
                  type="button"
                  class="admin-booking-category-btn"
                  :class="{ active: bookingAddSelectedCategoryId === cat.id }"
                  @click="bookingAddSelectedCategoryId = cat.id; bookingAddError = ''"
                >
                  {{ cat.name }}
                  <span class="admin-booking-category-count">({{ cat.count }})</span>
                </button>
              </div>
              <p v-else-if="bookingAddBookableCategories.length === 1" class="muted booking-edit-sub-label">
                หมวด {{ bookingAddBookableCategories[0].name }}
              </p>

              <div v-if="bookingAddCategoryOptions.length" class="booking-edit-option-list">
                <label
                  v-for="opt in bookingAddCategoryOptions"
                  :key="opt.id"
                  class="booking-edit-option"
                  :class="{ selected: bookingAddSelectedIds.includes(String(opt.id)) }"
                >
                  <input
                    v-model="bookingAddSelectedIds"
                    type="checkbox"
                    class="booking-edit-option-input"
                    :value="String(opt.id)"
                    @change="bookingAddError = ''"
                  />
                  <span class="booking-edit-option-name">
                    {{ opt.option_name }}
                    <span v-if="formatBookingOptionDuration(opt)" class="booking-edit-option-duration">
                      {{ formatBookingOptionDuration(opt) }}
                    </span>
                  </span>
                  <span v-if="opt.description" class="booking-edit-option-desc">{{ opt.description }}</span>
                </label>
              </div>
              <p v-else-if="!bookingAddRequiredOptions.length" class="muted">ไม่มีบริการให้เลือก</p>
            </template>
          </div>

          <p
            v-if="bookingAddSelectedIds.length && (bookingAddSelectedTotalMinutes > 0 || extendBookingByServices)"
            class="booking-edit-duration-summary"
          >
            <span v-if="bookingAddSelectedTotalMinutes > 0">
              รวมเวลาบริการ {{ bookingAddServiceDurationLabel }}
            </span>
            <span v-if="extendBookingByServices && bookingAddPredictedEndLabel">
              <template v-if="bookingAddSelectedTotalMinutes > 0"> · </template>
              คาดว่าจบ {{ bookingAddPredictedEndLabel }}
            </span>
          </p>

          <p v-if="bookingAddError" class="alert error">{{ bookingAddError }}</p>

          <div class="booking-edit-actions">
            <button type="button" class="btn" :disabled="bookingAddSaving" @click="closeBookingAdd">
              ยกเลิก
            </button>
            <button
              type="button"
              class="btn primary"
              :disabled="bookingAddSaving || bookingAddLoading"
              @click="saveBookingAdd"
            >
              {{ bookingAddSaving ? 'กำลังบันทึก...' : 'บันทึก' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="bookingEditOpen"
        class="booking-edit-backdrop"
        @click.self="closeBookingEdit"
      >
        <div id="admin-booking-edit-modal" class="booking-edit-modal card" role="dialog" aria-labelledby="booking-edit-title">
          <div class="booking-edit-header">
            <h3 id="booking-edit-title">{{ isBookingRestoreMode ? 'เลือกเวลาเพื่อคืนสถานะจอง' : 'แก้ไขข้อมูลคิว' }}</h3>
            <button type="button" class="btn booking-edit-close" aria-label="ปิดหน้าต่างแก้ไขคิว" @click="closeBookingEdit">
              <i class="ti ti-x" aria-hidden="true"></i>
            </button>
          </div>

          <p v-if="isBookingRestoreMode" class="alert-banner warning booking-restore-banner" role="status">
            <i class="ti ti-alert-triangle" aria-hidden="true"></i>
            <span>{{ bookingRestoreConflictHint }} · เวลาเดิม {{ bookingEditCurrentHourLabel }}</span>
          </p>

          <label class="booking-edit-field">
            วันจอง
            <input
              v-model="bookingEditDate"
              type="date"
              class="admin-input"
              :disabled="bookingEditLoading"
              @change="onBookingEditDateChange"
            />
          </label>

          <p v-if="bookingEditOriginalSlotKey && !isBookingRestoreMode" class="muted booking-edit-current-hour">
            เวลาปัจจุบัน: {{ bookingEditCurrentHourLabel }}
          </p>

          <p
            v-if="bookingEditSelectedIds.length && (bookingEditSelectedTotalMinutes > 0 || extendBookingByServices)"
            class="booking-edit-duration-summary"
          >
            <span v-if="bookingEditSelectedTotalMinutes > 0">
              รวมเวลาบริการ {{ bookingEditServiceDurationLabel }}
            </span>
            <span v-if="extendBookingByServices && bookingEditPredictedEndLabel">
              <template v-if="bookingEditSelectedTotalMinutes > 0"> · </template>
              คาดว่าจบ {{ bookingEditPredictedEndLabel }}
            </span>
          </p>

          <label class="booking-edit-field">
            {{ isBookingRestoreMode ? 'เวลาคิวที่คืนสถานะ' : 'ย้ายไปเวลา' }}
            <select
              v-model="bookingEditMoveToSlotKey"
              class="admin-input"
              :class="{ 'booking-restore-slot': isBookingRestoreMode }"
              :disabled="bookingEditLoading"
              @change="bookingEditError = ''; bookingEditShortenOn = false"
            >
              <option value="">{{ isBookingRestoreMode ? '— เลือกเวลาว่าง —' : '— คงเวลาเดิม —' }}</option>
              <option v-if="bookingEditDayClosed" value="" disabled>วันนี้ไม่รับคิว</option>
              <option v-else-if="!bookingEditHourOptions.length" value="" disabled>
                {{ isBookingRestoreMode ? 'วันนี้ไม่มีช่วงว่าง' : 'ไม่มีช่วงว่างอื่น' }}
              </option>
              <option v-for="opt in bookingEditHourOptions" :key="opt.key" :value="opt.key">
                {{ opt.label }}
              </option>
            </select>
          </label>

          <template v-if="!isBookingRestoreMode">
            <div v-if="canChooseBookingShorten" class="booking-edit-field">
              <label class="booking-edit-shorten-toggle">
                <input
                  v-model="bookingEditShortenOn"
                  type="checkbox"
                  :disabled="bookingEditLoading"
                  @change="onBookingShortenToggle"
                />
                ย่อเวลาจบ
              </label>
              <div v-if="bookingEditShortenOn" class="booking-edit-shorten-row">
                <label>
                  ชั่วโมง
                  <select
                    v-model.number="bookingEditShortenEndH"
                    class="admin-input"
                    :disabled="bookingEditLoading"
                    @change="bookingEditError = ''"
                  >
                    <option v-for="hour in bookingEditShortenContext.hours" :key="hour" :value="hour">
                      {{ String(hour).padStart(2, '0') }}
                    </option>
                  </select>
                </label>
                <label>
                  นาที
                  <input
                    v-model.number="bookingEditShortenEndM"
                    type="number"
                    min="0"
                    max="59"
                    step="1"
                    inputmode="numeric"
                    class="admin-input"
                    :disabled="bookingEditLoading"
                    @input="bookingEditError = ''"
                  />
                </label>
              </div>
            </div>
            <p v-if="bookingEditShortenHint" class="muted booking-edit-hint">{{ bookingEditShortenHint }}</p>
          </template>

          <template v-if="!isBookingRestoreMode">
          <label class="booking-edit-field">
            ค้นหาลูกค้า
            <input
              v-model="bookingEditUserQuery"
              type="search"
              class="admin-input"
              placeholder="ชื่อ อีเมล หรือเบอร์โทร"
              @input="bookingEditError = ''; queueBookingUserSearch('edit')"
            />
          </label>
          <p v-if="bookingEditUserSearching" class="muted booking-edit-hint">กำลังค้นหาลูกค้า...</p>
          <p v-else-if="bookingEditUserQuery.trim() && !bookingEditUserResults.length" class="muted booking-edit-hint">
            ไม่พบลูกค้า · ลูกค้าใหม่ที่ยังไม่เคยจองร้านนี้ ให้พิมพ์เบอร์โทรหรืออีเมลให้ครบ
          </p>

          <label class="booking-edit-field">
            ลูกค้า
            <select v-model="bookingEditUserId" class="admin-input" @change="bookingEditError = ''">
              <option value="">-- เลือกลูกค้า --</option>
              <option v-for="u in bookingEditUsers" :key="u.id" :value="u.id">
                {{ bookingUserOptionLabel(u) }}
              </option>
            </select>
          </label>

          <label class="booking-edit-field">
            ยอดเงิน (บาท)
            <input
              v-model="bookingEditTotal"
              type="number"
              min="0"
              step="1"
              class="admin-input"
              :placeholder="bookingEditItem?.status === 'done' ? 'ยอดบริการของคิวที่ทำเสร็จ' : 'ไม่บังคับ'"
              @input="bookingEditError = ''"
            />
          </label>
          <p
            v-if="bookingEditItem?.status === 'done'"
            class="muted booking-edit-hint"
          >
            คิวทำเสร็จแล้ว — แก้ยอดแล้วกดบันทึกได้ทันที
          </p>

          <div class="booking-edit-services">
            <p class="booking-edit-label">บริการ</p>
            <p class="muted booking-edit-hint">เลือกหมวดหมู่ก่อน แล้วเลือกบริการ · แสดงเฉพาะวันจองนี้</p>
            <p v-if="bookingEditLoading" class="muted">กำลังโหลดรายการบริการ...</p>
            <template v-else>
              <p v-if="bookingEditOrphaned.length" class="booking-edit-orphaned">
                บริการเดิมที่ถูกลบแล้ว (จะถูกเอาออกเมื่อบันทึก):
                {{ bookingEditOrphaned.map((o) => o.option_name).join(', ') }}
              </p>

              <div v-if="bookingEditRequiredOptions.length" class="booking-edit-option-list booking-edit-required-list">
                <p class="booking-edit-sub-label">บริการบังคับ</p>
                <label
                  v-for="opt in bookingEditRequiredOptions"
                  :key="`edit-req-${opt.id}`"
                  class="booking-edit-option required selected"
                >
                  <input
                    v-model="bookingEditSelectedIds"
                    type="checkbox"
                    class="booking-edit-option-input"
                    :value="String(opt.id)"
                    disabled
                  />
                  <span class="booking-edit-option-name">
                    {{ opt.option_name }}
                    <span v-if="formatBookingOptionDuration(opt)" class="booking-edit-option-duration">
                      {{ formatBookingOptionDuration(opt) }}
                    </span>
                    <span class="booking-edit-required">บังคับ</span>
                  </span>
                  <span v-if="opt.description" class="booking-edit-option-desc">{{ opt.description }}</span>
                </label>
              </div>

              <div v-if="bookingEditBookableCategories.length > 1" class="admin-booking-category-row">
                <button
                  v-for="cat in bookingEditBookableCategories"
                  :key="`edit-cat-${cat.id}`"
                  type="button"
                  class="admin-booking-category-btn"
                  :class="{ active: bookingEditSelectedCategoryId === cat.id }"
                  @click="bookingEditSelectedCategoryId = cat.id; bookingEditError = ''"
                >
                  {{ cat.name }}
                  <span class="admin-booking-category-count">({{ cat.count }})</span>
                </button>
              </div>
              <p v-else-if="bookingEditBookableCategories.length === 1" class="muted booking-edit-sub-label">
                หมวด {{ bookingEditBookableCategories[0].name }}
              </p>

              <div v-if="bookingEditCategoryOptions.length" class="booking-edit-option-list">
                <label
                  v-for="opt in bookingEditCategoryOptions"
                  :key="opt.id"
                  class="booking-edit-option"
                  :class="{ selected: bookingEditSelectedIds.includes(String(opt.id)) }"
                >
                  <input
                    v-model="bookingEditSelectedIds"
                    type="checkbox"
                    class="booking-edit-option-input"
                    :value="String(opt.id)"
                    @change="bookingEditError = ''"
                  />
                  <span class="booking-edit-option-name">
                    {{ opt.option_name }}
                    <span v-if="formatBookingOptionDuration(opt)" class="booking-edit-option-duration">
                      {{ formatBookingOptionDuration(opt) }}
                    </span>
                  </span>
                  <span v-if="opt.description" class="booking-edit-option-desc">{{ opt.description }}</span>
                </label>
              </div>
              <p v-else-if="!bookingEditRequiredOptions.length" class="muted">ไม่มีบริการให้เลือกในวันนี้</p>
            </template>
          </div>
          </template>

          <p v-if="bookingEditError" class="alert error">{{ bookingEditError }}</p>

          <div class="booking-edit-actions">
            <button type="button" class="btn" :disabled="bookingEditSaving" @click="closeBookingEdit">
              ยกเลิก
            </button>
            <button
              type="button"
              class="btn primary"
              :disabled="bookingEditSaving || bookingEditLoading || (isBookingRestoreMode && !bookingEditMoveToSlotKey)"
              @click="saveBookingEdit"
            >
              {{
                bookingEditSaving
                  ? (isBookingRestoreMode ? 'กำลังคืนสถานะ...' : 'กำลังบันทึก...')
                  : (isBookingRestoreMode ? 'คืนสถานะจอง' : 'บันทึก')
              }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="dayHourEditingId"
        class="booking-edit-backdrop"
        @click.self="closeDayHourForm"
      >
        <div id="admin-day-hour-edit-modal" class="booking-edit-modal card" role="dialog" aria-labelledby="day-hour-edit-title">
          <div class="booking-edit-header">
            <h3 id="day-hour-edit-title">แก้ไขช่วงเวลา</h3>
            <button type="button" class="booking-edit-close" aria-label="ปิดฟอร์มเวลาเฉพาะวัน" @click="closeDayHourForm">×</button>
          </div>
          <p v-if="selectedDayHoursDate" class="muted booking-edit-meta">
            วันที่ {{ formatServiceDateLabel(selectedDayHoursDate) }}
          </p>
          <p class="muted booking-edit-meta">
            ถ้าขยายเวลาสิ้นสุด ช่วงถัดไปที่ต่อกันจะเลื่อนเวลาเริ่มให้อัตโนมัติ
          </p>
          <div class="admin-form-grid admin-option-grid">
            <label>
              เริ่ม (ชม.)
              <select v-model.number="dayHourStartH" class="admin-input">
                <option v-for="h in dayHourAvailableStartHours" :key="`esh-${h}`" :value="h">
                  {{ String(h).padStart(2, '0') }}
                </option>
              </select>
            </label>
            <label>
              เริ่ม (นาที)
              <select v-model.number="dayHourStartM" class="admin-input">
                <option v-for="m in dayHourAvailableStartMinutes" :key="`esm-${m}`" :value="m">
                  {{ String(m).padStart(2, '0') }}
                </option>
              </select>
            </label>
            <label>
              สิ้นสุด (ชม.)
              <select v-model.number="dayHourEndH" class="admin-input">
                <option v-for="h in dayHourEndHourOptions" :key="`eeh-${h}`" :value="h">
                  {{ String(h).padStart(2, '0') }}
                </option>
              </select>
            </label>
            <label>
              สิ้นสุด (นาที)
              <select v-model.number="dayHourEndM" class="admin-input">
                <option v-for="m in dayHourEndMinuteOptions" :key="`eem-${m}`" :value="m">
                  {{ String(m).padStart(2, '0') }}
                </option>
              </select>
            </label>
          </div>
          <div class="booking-edit-actions">
            <button type="button" class="btn" :disabled="dayHourSaving" @click="closeDayHourForm">
              ยกเลิก
            </button>
            <button type="button" class="btn primary" :disabled="dayHourSaving" @click="saveDayHourEntry">
              {{ dayHourSaving ? 'กำลังบันทึก...' : 'บันทึก' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="categoryForm.id"
        class="booking-edit-backdrop"
        @click.self="resetCategoryForm"
      >
        <div id="admin-category-edit-modal" class="booking-edit-modal card" role="dialog" aria-labelledby="category-edit-title">
          <div class="booking-edit-header">
            <h3 id="category-edit-title">แก้ไขหมวดหมู่</h3>
            <button type="button" class="booking-edit-close" aria-label="ปิดฟอร์มหมวดหมู่" @click="resetCategoryForm">×</button>
          </div>
          <div class="admin-form-grid admin-option-grid">
            <label>
              ชื่อหมวดหมู่ *
              <input v-model="categoryForm.name" type="text" class="admin-input" placeholder="เช่น มือ, เท้า, ต่อเล็บ" />
            </label>
            <label>
              รายละเอียด
              <input v-model="categoryForm.description" type="text" class="admin-input" placeholder="คำอธิบายสั้นๆ" />
            </label>
            <label>
              ลำดับแสดง
              <input v-model.number="categoryForm.sort_order" type="number" min="0" step="1" class="admin-input" />
            </label>
          </div>
          <AdminSwitch v-model="categoryForm.is_active" label="เปิดใช้งาน" />
          <div class="booking-edit-actions">
            <button type="button" class="btn" @click="resetCategoryForm">ยกเลิก</button>
            <button type="button" class="btn primary" @click="saveServiceCategory">บันทึก</button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="optionForm.id"
        class="booking-edit-backdrop"
        @click.self="resetOptionForm"
      >
        <div id="admin-option-edit-modal" class="booking-edit-modal admin-edit-modal-wide card" role="dialog" aria-labelledby="option-edit-title">
          <div class="booking-edit-header">
            <h3 id="option-edit-title">แก้ไขบริการ</h3>
            <button type="button" class="booking-edit-close" aria-label="ปิดฟอร์มแก้ไขบริการ" @click="resetOptionForm">×</button>
          </div>
          <p v-if="optionEditScopeLabel" class="muted booking-edit-meta">{{ optionEditScopeLabel }}</p>
          <div class="admin-form-grid admin-option-grid">
            <label>
              ชื่อบริการ *
              <input v-model="optionForm.option_name" type="text" class="admin-input" placeholder="เช่น ทาสีเจลมือ" />
            </label>
            <label>
              รายละเอียด
              <input v-model="optionForm.description" type="text" class="admin-input" placeholder="คำอธิบายสั้นๆ" />
            </label>
            <label>
              หมวดหมู่
              <select v-model="optionForm.category_id" class="admin-input">
                <option value="">— ไม่ระบุ —</option>
                <option v-for="cat in activeServiceCategories" :key="`edit-cat-${cat.id}`" :value="cat.id">
                  {{ cat.name }}
                </option>
              </select>
            </label>
            <label>
              ราคา (บาท)
              <input v-model.number="optionForm.price" type="number" min="0" step="1" class="admin-input" />
            </label>
            <label>
              ระยะเวลา (นาที)
              <input v-model.number="optionForm.duration_min" type="number" min="0" step="1" class="admin-input" />
            </label>
            <label class="admin-color-field admin-color-field-full">
              <span class="admin-color-label-row">
                สีแสดงในปฏิทิน
                <AdminSwitch compact v-model="optionFormUseColor" label="ใช้สี" />
              </span>
              <template v-if="optionFormUseColor">
                <div class="color-picker-row">
                  <input v-model="optionForm.color" type="color" class="admin-color-input" />
                  <input v-model="optionForm.color" type="text" class="admin-input" maxlength="7" placeholder="#C4847A" />
                </div>
                <div class="color-preset-row">
                  <button
                    v-for="preset in optionColorPresets"
                    :key="`edit-opt-${preset.value}`"
                    type="button"
                    class="color-preset-btn"
                    :class="{ active: optionForm.color === preset.value }"
                    :style="{ background: preset.value }"
                    :title="preset.label"
                    :aria-label="preset.label"
                    @click="setOptionColor(preset.value)"
                  ></button>
                </div>
              </template>
              <p v-else class="muted admin-color-hint">ไม่ใช้สี — วันในปฏิทินจะไม่เปลี่ยนจากบริการนี้</p>
            </label>
          </div>
          <div class="admin-switch-stack option-flag-stack">
            <AdminSwitch v-model="optionForm.is_active" label="แสดงให้ลูกค้าเลือกจอง" />
            <AdminSwitch v-model="optionForm.is_required" label="บังคับเลือกเมื่อจอง" />
          </div>
          <div class="booking-edit-actions">
            <button type="button" class="btn" @click="resetOptionForm">ยกเลิก</button>
            <button type="button" class="btn primary" @click="saveNailOption">บันทึก</button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="showEveryDayForm && !optionForm.id"
        class="booking-edit-backdrop"
        @click.self="closeEveryDayForm"
      >
        <div id="admin-option-add-everyday-modal" class="booking-edit-modal admin-edit-modal-wide card" role="dialog" aria-modal="true" aria-labelledby="option-add-everyday-title">
          <div class="booking-edit-header">
            <h3 id="option-add-everyday-title">เพิ่มบริการทุกวัน</h3>
            <button type="button" class="booking-edit-close" aria-label="ปิดฟอร์มเพิ่มบริการทุกวัน" @click="closeEveryDayForm">×</button>
          </div>
          <p class="muted booking-edit-meta">บริการนี้จะแสดงให้ลูกค้าเลือกได้ทุกวัน</p>
          <div class="admin-form-grid admin-option-grid">
            <label>
              ชื่อบริการ *
              <input v-model="optionForm.option_name" type="text" class="admin-input" placeholder="เช่น ทาสีเจลมือ" />
            </label>
            <label>
              รายละเอียด
              <input v-model="optionForm.description" type="text" class="admin-input" placeholder="คำอธิบายสั้นๆ" />
            </label>
            <label>
              หมวดหมู่
              <select v-model="optionForm.category_id" class="admin-input">
                <option value="">— ไม่ระบุ —</option>
                <option v-for="cat in activeServiceCategories" :key="`add-cat-${cat.id}`" :value="cat.id">
                  {{ cat.name }}
                </option>
              </select>
            </label>
            <label>
              ราคา (บาท)
              <input v-model.number="optionForm.price" type="number" min="0" step="1" class="admin-input" />
            </label>
            <label>
              ระยะเวลา (นาที)
              <input v-model.number="optionForm.duration_min" type="number" min="0" step="1" class="admin-input" />
            </label>
            <label class="admin-color-field admin-color-field-full">
              <span class="admin-color-label-row">
                สีแสดงในปฏิทิน
                <AdminSwitch compact v-model="optionFormUseColor" label="ใช้สี" />
              </span>
              <template v-if="optionFormUseColor">
                <div class="color-picker-row">
                  <input v-model="optionForm.color" type="color" class="admin-color-input" />
                  <input v-model="optionForm.color" type="text" class="admin-input" maxlength="7" placeholder="#C4847A" />
                </div>
                <div class="color-preset-row">
                  <button
                    v-for="preset in optionColorPresets"
                    :key="`add-opt-${preset.value}`"
                    type="button"
                    class="color-preset-btn"
                    :class="{ active: optionForm.color === preset.value }"
                    :style="{ background: preset.value }"
                    :title="preset.label"
                    :aria-label="preset.label"
                    @click="setOptionColor(preset.value)"
                  ></button>
                </div>
              </template>
              <p v-else class="muted admin-color-hint">ไม่ใช้สี — วันในปฏิทินจะไม่เปลี่ยนจากบริการนี้</p>
            </label>
          </div>
          <div class="admin-switch-stack option-flag-stack">
            <AdminSwitch v-model="optionForm.is_active" label="แสดงให้ลูกค้าเลือกจอง" />
            <AdminSwitch v-model="optionForm.is_required" label="บังคับเลือกเมื่อจอง" />
          </div>
          <p v-if="errorMessage" class="alert error" role="alert">{{ errorMessage }}</p>
          <div class="booking-edit-actions">
            <button type="button" class="btn" @click="closeEveryDayForm">ยกเลิก</button>
            <button type="button" class="btn primary" @click="saveNailOption">เพิ่มบริการ</button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="showMonthForm && !optionForm.id"
        class="booking-edit-backdrop"
        @click.self="closeMonthForm"
      >
        <div id="admin-option-add-month-modal" class="booking-edit-modal admin-edit-modal-wide card" role="dialog" aria-modal="true" aria-labelledby="option-add-month-title">
          <div class="booking-edit-header">
            <h3 id="option-add-month-title">เพิ่มบริการเฉพาะเดือน</h3>
            <button type="button" class="booking-edit-close" aria-label="ปิดฟอร์มเพิ่มบริการเฉพาะเดือน" @click="closeMonthForm">×</button>
          </div>
          <p class="muted booking-edit-meta">บริการนี้จะแสดงให้ลูกค้าเลือกได้เฉพาะช่วงวันที่ที่ตั้งไว้</p>
          <div class="admin-form-grid admin-option-grid">
            <label>
              วันที่เริ่ม *
              <input v-model="optionForm.show_from_date" type="date" class="admin-input" required />
            </label>
            <label>
              วันที่สิ้นสุด *
              <input v-model="optionForm.show_to_date" type="date" class="admin-input" required />
            </label>
            <label>
              ชื่อบริการ *
              <input v-model="optionForm.option_name" type="text" class="admin-input" placeholder="เช่น ทาสีเจลมือ" />
            </label>
            <label>
              รายละเอียด
              <input v-model="optionForm.description" type="text" class="admin-input" placeholder="คำอธิบายสั้นๆ" />
            </label>
            <label>
              หมวดหมู่
              <select v-model="optionForm.category_id" class="admin-input">
                <option value="">— ไม่ระบุ —</option>
                <option v-for="cat in activeServiceCategories" :key="`month-cat-${cat.id}`" :value="cat.id">
                  {{ cat.name }}
                </option>
              </select>
            </label>
            <label>
              ราคา (บาท)
              <input v-model.number="optionForm.price" type="number" min="0" step="1" class="admin-input" />
            </label>
            <label>
              ระยะเวลา (นาที)
              <input v-model.number="optionForm.duration_min" type="number" min="0" step="1" class="admin-input" />
            </label>
            <label class="admin-color-field admin-color-field-full">
              <span class="admin-color-label-row">
                สีแสดงในปฏิทิน
                <AdminSwitch compact v-model="optionFormUseColor" label="ใช้สี" />
              </span>
              <template v-if="optionFormUseColor">
                <div class="color-picker-row">
                  <input v-model="optionForm.color" type="color" class="admin-color-input" />
                  <input v-model="optionForm.color" type="text" class="admin-input" maxlength="7" placeholder="#C4847A" />
                </div>
                <div class="color-preset-row">
                  <button
                    v-for="preset in optionColorPresets"
                    :key="`month-opt-${preset.value}`"
                    type="button"
                    class="color-preset-btn"
                    :class="{ active: optionForm.color === preset.value }"
                    :style="{ background: preset.value }"
                    :title="preset.label"
                    :aria-label="preset.label"
                    @click="setOptionColor(preset.value)"
                  ></button>
                </div>
              </template>
              <p v-else class="muted admin-color-hint">ไม่ใช้สี — วันในปฏิทินจะไม่เปลี่ยนจากบริการนี้</p>
            </label>
          </div>
          <div class="admin-switch-stack option-flag-stack">
            <AdminSwitch v-model="optionForm.is_active" label="แสดงให้ลูกค้าเลือกจอง" />
            <AdminSwitch v-model="optionForm.is_required" label="บังคับเลือกเมื่อจอง" />
          </div>
          <p v-if="errorMessage" class="alert error" role="alert">{{ errorMessage }}</p>
          <div class="booking-edit-actions">
            <button type="button" class="btn" @click="closeMonthForm">ยกเลิก</button>
            <button type="button" class="btn primary" @click="saveNailOption">เพิ่มบริการ</button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="locationForm.id"
        class="booking-edit-backdrop"
        @click.self="resetLocationForm"
      >
        <div id="admin-location-edit-modal" class="booking-edit-modal card" role="dialog" aria-labelledby="location-edit-title">
          <div class="booking-edit-header">
            <h3 id="location-edit-title">แก้ไขสถานที่</h3>
            <button type="button" class="booking-edit-close" aria-label="ปิดฟอร์มสถานที่" @click="resetLocationForm">×</button>
          </div>
          <div class="admin-form-grid admin-option-grid">
            <label>
              ชื่อสถานที่ *
              <input v-model="locationForm.name" type="text" class="admin-input" placeholder="เช่น จุฬา, เกษตร" />
            </label>
            <label>
              รายละเอียด
              <input v-model="locationForm.description" type="text" class="admin-input" placeholder="คำอธิบายสั้นๆ" />
            </label>
            <label>
              ลำดับแสดง
              <input v-model.number="locationForm.sort_order" type="number" min="0" step="1" class="admin-input" />
            </label>
            <label>
            ลิงก์แผนที่
            <input v-model="locationForm.map_url" type="url" class="admin-input" placeholder="https://maps.google.com/..." />
          </label>
          <label class="admin-color-field">
              สีในปฏิทิน
              <div class="color-picker-row">
                <input v-model="locationForm.color" type="color" class="admin-color-input" />
                <input v-model="locationForm.color" type="text" class="admin-input" maxlength="7" placeholder="#C4847A" />
              </div>
              <div class="color-preset-row">
                <button
                  v-for="preset in optionColorPresets"
                  :key="`edit-loc-${preset.value}`"
                  type="button"
                  class="color-preset-btn"
                  :class="{ active: locationForm.color === preset.value }"
                  :style="{ background: preset.value }"
                  :title="preset.label"
                  :aria-label="preset.label"
                  @click="setLocationColor(preset.value)"
                ></button>
              </div>
            </label>
          </div>
          <AdminSwitch v-model="locationForm.is_active" label="แสดงเป็นปุ่มลัด" />
          <div class="booking-edit-actions">
            <button type="button" class="btn" @click="resetLocationForm">ยกเลิก</button>
            <button type="button" class="btn primary" @click="saveServiceLocation">บันทึก</button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="clipForm.id"
        class="booking-edit-backdrop"
        @click.self="resetClipForm"
      >
        <div id="admin-clip-edit-modal" class="booking-edit-modal card" role="dialog" aria-labelledby="clip-edit-title">
          <div class="booking-edit-header">
            <h3 id="clip-edit-title">แก้ไขคลิป</h3>
            <button type="button" class="booking-edit-close" aria-label="ปิดฟอร์มคลิปรีวิว" @click="resetClipForm">×</button>
          </div>
          <label class="booking-edit-field">
            ลิงก์ TikTok / Instagram
            <input
              v-model="clipForm.tiktok_url"
              type="url"
              class="admin-input"
              placeholder="https://www.tiktok.com/... หรือ https://www.instagram.com/p/..."
            />
          </label>
          <label class="booking-edit-field">
            ชื่อแสดง (ไม่บังคับ)
            <input
              v-model="clipForm.title"
              type="text"
              class="admin-input"
              placeholder="เช่น เจล french"
            />
          </label>
          <label class="booking-edit-field">
            แสดง
            <select v-model="clipForm.is_active" class="admin-input">
              <option :value="true">เปิด</option>
              <option :value="false">ปิด</option>
            </select>
          </label>
          <div class="booking-edit-actions">
            <button type="button" class="btn" @click="resetClipForm">ยกเลิก</button>
            <button type="button" class="btn primary" @click="saveShowcaseClip">บันทึก</button>
          </div>
        </div>
      </div>
    </Teleport>

  </main>
</template>

<style scoped>
.member-visit-name,
.member-credit-name {
  color: #1d4ed8;
  font-weight: 700;
}
.member-pay-tag {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  background: color-mix(in srgb, currentColor 12%, white);
  font-size: 12px;
  font-weight: 700;
}
.admin-page {
  width: 100%;
  max-width: none;
  min-width: 0;
  margin: 0;
  padding: var(--page-padding-x);
  padding-bottom: max(var(--space-4), var(--bottom-nav-safe));
  background: var(--color-background);
  box-sizing: border-box;
}

.admin-top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3) 0 var(--space-3);
  border-bottom: 1px solid var(--color-border);
  margin-bottom: var(--space-3);
  min-width: 0;
  flex-wrap: wrap;
}

.admin-brand-wrap {
  min-width: 0;
  flex: 1 1 0;
}

.admin-sub {
  margin: 2px 0 0;
  font-size: var(--text-caption);
}

.admin-back-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  min-height: var(--btn-secondary-height);
}

.admin-top-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-shrink: 0;
  flex-wrap: wrap;
}

.admin-site-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: var(--btn-secondary-height);
}

.admin-share-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: var(--btn-secondary-height);
  color: var(--color-primary-dark);
  border-color: color-mix(in srgb, var(--color-primary) 35%, var(--color-border));
  background: var(--color-primary-light);
}

.admin-support-btn {
  border-color: color-mix(in srgb, #06c755 35%, var(--color-border));
  background: color-mix(in srgb, #06c755 12%, var(--color-surface-elevated));
  color: #038a3a;
}

.admin-support-btn:hover {
  background: color-mix(in srgb, #06c755 18%, var(--color-surface-elevated));
}

.admin-share-btn:hover {
  border-color: var(--color-primary);
  background: color-mix(in srgb, var(--color-primary-light) 80%, var(--color-primary) 20%);
}

@media (max-width: 640px) {
  .admin-top-bar {
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-2);
  }

  .admin-brand-wrap {
    flex: 1 1 auto;
  }

  .admin-top-actions {
    width: 100%;
    justify-content: flex-end;
  }
}

.admin-tab-wrap {
  position: relative;
  margin-bottom: 12px;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  overflow: hidden;
}

.admin-tab-wrap::before,
.admin-tab-wrap::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  width: 32px;
  z-index: 2;
  pointer-events: none;
  opacity: 0;
  transition: opacity var(--transition);
}

.admin-tab-wrap::before {
  left: 0;
  background: linear-gradient(to right, var(--color-background), transparent);
}

.admin-tab-wrap::after {
  right: 0;
  background: linear-gradient(to left, var(--color-background), transparent);
}

.admin-tab-wrap--fade-left::before,
.admin-tab-wrap--fade-right::after {
  opacity: 1;
}

.admin-nav {
  display: flex;
  gap: 8px;
  padding: 4px 0 10px;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}

.admin-nav::-webkit-scrollbar {
  display: none;
}

.admin-nav-item {
  flex: 0 0 auto;
  min-width: unset;
  flex-direction: row;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
}

.admin-nav-item i {
  font-size: 18px;
}

.admin-nav-item:hover {
  border-color: var(--color-border-strong);
  color: var(--color-text-secondary);
  background: var(--color-surface-elevated);
}

.admin-nav-item:active {
  transform: scale(0.98);
}

.admin-nav-item.active {
  border-color: color-mix(in srgb, var(--color-primary) 35%, transparent);
  background: var(--color-primary-light);
  color: var(--color-primary-dark);
}

.admin-users-count {
  margin: 0 0 10px;
}

.admin-users-list {
  display: flex;
  flex-direction: column;
  gap: 0;
}

.admin-users-sentinel {
  width: 100%;
  height: 1px;
}

.admin-users-loading,
.admin-users-load-hint {
  margin: 12px 0 0;
  text-align: center;
}

.grant-coupon-user-pick {
  list-style: none;
  margin: 0 0 12px;
  padding: 0;
  display: grid;
  gap: 6px;
  max-height: 180px;
  overflow: auto;
}

.grant-coupon-user-pick .btn {
  width: 100%;
  justify-content: flex-start;
  text-align: left;
}

.admin-push-reminder {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-1);
  width: 100%;
  margin: 0 0 var(--space-3);
  padding: var(--space-2) var(--space-3);
  border: none;
  font-size: var(--text-caption);
  line-height: 1.4;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition: filter var(--transition), transform var(--transition);
}

.admin-push-reminder i {
  flex-shrink: 0;
  margin-right: 1px;
  font-size: 12px;
}

.admin-push-reminder-link {
  flex-shrink: 0;
  text-decoration: underline;
  text-underline-offset: 2px;
  font-weight: 700;
}

.admin-push-reminder:active {
  transform: scale(0.99);
}

.admin-renewal-reminder {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  width: 100%;
  margin: 0 0 var(--space-3);
  padding: 8px 12px;
  border: none;
  font-size: var(--text-caption);
  line-height: 1.45;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition: filter var(--transition), transform var(--transition);
}

.admin-renewal-reminder i {
  flex-shrink: 0;
  font-size: 14px;
}

.admin-renewal-reminder-link {
  flex-shrink: 0;
  text-decoration: underline;
  text-underline-offset: 2px;
  font-weight: 700;
}

.admin-renewal-reminder:active {
  transform: scale(0.99);
}

.alert-banner {
  margin: 0 0 var(--space-3);
}

.admin-divider {
  border: none;
  border-top: 1px solid var(--color-border);
  margin: var(--space-5) 0;
}

.admin-section {
  padding: 0;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
}

.admin-calendar-tab {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  padding: 0;
  background: transparent;
  border: 0;
  box-shadow: none;
}

.admin-section-head {
  margin: 0 0 var(--space-4);
}

.admin-section-head h3 {
  margin: 0 0 var(--space-1);
  font-size: var(--text-h3);
  font-weight: 600;
  color: var(--color-text-primary);
}

.admin-section-head .muted {
  margin: 0;
  font-size: var(--text-caption);
}

.admin-form-row {
  display: flex;
  gap: 12px;
  align-items: end;
  margin-bottom: 10px;
  flex-wrap: wrap;
}

.admin-form-row > .admin-switch {
  flex: 1 1 180px;
  align-self: center;
}

.option-flag-stack {
  margin: 0 0 16px;
}

.option-flag-stack > .admin-switch {
  justify-content: space-between;
}

.admin-form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
  gap: 10px;
  margin-bottom: 10px;
}

.admin-filter-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 10px;
}

.booking-view-toggle {
  display: flex;
  gap: 8px;
  margin-bottom: 14px;
}

.view-toggle-btn {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-pill);
  background: var(--color-surface-muted);
  color: var(--color-text-secondary);
  font-size: var(--text-caption);
  font-weight: 600;
  cursor: pointer;
  font-family: inherit;
  min-height: var(--touch-min);
  transition: background var(--transition), color var(--transition), border-color var(--transition);
}

.view-toggle-btn i { font-size: 16px; }

.view-toggle-btn:hover {
  border-color: var(--color-border-strong);
  color: var(--color-text-primary);
}

.view-toggle-btn.active {
  border-color: color-mix(in srgb, var(--color-primary) 35%, transparent);
  background: var(--color-primary-light);
  color: var(--color-primary-dark);
}

.view-toggle-btn:disabled {
  cursor: default;
  opacity: 0.7;
}

.view-toggle-btn:disabled:hover {
  border-color: var(--color-border);
  color: var(--color-text-secondary);
}

.view-toggle-btn.active:disabled:hover {
  border-color: color-mix(in srgb, var(--color-primary) 35%, transparent);
  color: var(--color-primary-dark);
}

.admin-filter-item {
  background: var(--color-surface-muted);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 8px 10px;
}

.admin-label-grow {
  flex: 1;
  min-width: 0;
}

.admin-input {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  margin-top: 4px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 8px 10px;
  font-size: var(--text-body);
  background: var(--color-surface-elevated);
  color: var(--color-text-primary);
}

.register-pin-admin-input {
  max-width: 160px;
  letter-spacing: 0.35em;
  font-weight: 700;
  text-align: center;
}

.admin-action-btn {
  min-width: 120px;
  font-weight: 600;
}

.admin-option-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.bulk-block-box {
  margin: 12px 0 16px;
  padding: 14px;
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius-card);
  background: var(--color-surface-muted);
}

.bulk-block-box h4,
.admin-subtitle {
  margin: 0 0 8px;
  font-size: 15px;
}

.admin-extra-title {
  margin-top: 1.75rem;
  padding-top: 1rem;
  border-top: 1px solid var(--border-soft, rgba(196, 132, 122, 0.15));
}

.admin-extra-hint {
  margin: 0.35rem 0 0.75rem;
  font-size: 0.85rem;
}

.admin-extra-item strong {
  color: var(--color-primary);
}

.bulk-preview {
  margin: 8px 0 10px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--color-primary) 12%, transparent);
  color: var(--color-primary-dark);
  font-size: var(--text-body);
  font-weight: 600;
}

.showcase-clip-form {
  margin-top: 12px;
}

.showcase-clip-info {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}

.showcase-clip-preview {
  width: 54px;
  height: 72px;
  object-fit: cover;
  border-radius: 8px;
  flex-shrink: 0;
  background: var(--color-text-primary);
}

.showcase-clip-preview-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  color: var(--color-text-muted);
  text-align: center;
  padding: 4px;
}

.admin-bulk-settings {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin-bottom: 10px;
}

.bulk-preset-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.admin-bulk-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.admin-blocks-section label {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.admin-blocks-section .admin-form-grid {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr));
}

.admin-blocks-section .admin-bulk-settings {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 6.5rem), 1fr));
}

.admin-blocks-section .admin-bulk-grid {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
}

.admin-blocks-section .bulk-block-box {
  overflow: hidden;
}

.admin-checkbox {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
}

.badge-active,
.badge-inactive {
  display: inline-block;
  margin-left: 8px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  font-size: 12px;
  font-weight: 600;
}

.badge-active {
  background: color-mix(in srgb, var(--color-success) 16%, transparent);
  color: var(--color-success);
}

.badge-inactive {
  background: color-mix(in srgb, var(--color-error) 12%, transparent);
  color: var(--color-error);
}

.badge-required {
  display: inline-block;
  margin-left: 8px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  background: var(--color-primary-light);
  color: var(--color-primary);
}

.badge-location {
  display: inline-block;
  margin-left: 8px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  font-size: 12px;
  font-weight: 600;
  background: color-mix(in srgb, var(--color-info) 16%, transparent);
  color: var(--color-info);
}

.badge-category {
  display: inline-block;
  margin-left: 8px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  font-size: 12px;
  font-weight: 600;
  background: var(--color-primary-light);
  color: var(--color-primary-dark);
}

.service-category-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}

.service-category-chip {
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--color-primary-light);
  color: var(--color-primary-dark);
  font-size: 13px;
  font-weight: 600;
}

.service-category-chip.inactive {
  opacity: 0.55;
}

.badge-no-color {
  display: inline-block;
  margin-left: 8px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  font-size: 12px;
  font-weight: 600;
  background: var(--color-surface-muted);
  color: var(--color-text-muted);
}

.admin-color-field-full {
  grid-column: 1 / -1;
}

.admin-color-label-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}

.admin-color-label-row > .admin-switch {
  flex: 0 0 auto;
  min-height: 32px;
}

.admin-checkbox-inline {
  margin: 0;
  font-size: 13px;
  font-weight: 500;
}

.admin-color-hint {
  margin: 6px 0 0;
  font-size: 12px;
}

.service-location-add {
  margin-bottom: 14px;
}

.service-location-add h4 {
  margin: 0 0 4px;
  font-size: 15px;
}

.location-preset-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 10px;
}

.location-preset-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 42px;
  padding: 8px 16px;
  font-weight: 600;
}

.location-preset-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.location-preset-dot {
  width: 14px;
  height: 14px;
  border-radius: 999px;
  border: 1px solid rgba(0, 0, 0, .12);
  flex-shrink: 0;
}

.location-preset-added {
  font-size: 11px;
  font-weight: 600;
  color: var(--color-text-muted);
}

.badge-everyday {
  display: inline-block;
  margin-left: 8px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  font-size: var(--text-caption);
  font-weight: 600;
  background: var(--color-primary-light);
  color: var(--color-primary-dark);
}

.service-cal-header h3 {
  margin: 0 0 4px;
}

.service-cal-nav {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  margin: 16px 0 12px;
}

.service-cal-nav-btn {
  width: var(--touch-min);
  height: var(--touch-min);
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.service-cal-month {
  min-width: 160px;
  text-align: center;
  font-size: var(--text-h3);
  font-weight: 700;
  color: var(--color-text-primary);
}

.service-cal-weekdays {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 4px;
  margin-bottom: 4px;
  max-width: 100%;
}

.service-cal-wd {
  text-align: center;
  font-size: var(--text-caption);
  font-weight: 600;
  color: var(--color-text-muted);
  padding: 4px 0;
}

.service-cal-grid {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-width: 100%;
  min-width: 0;
}

.service-cal-week {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 4px;
  max-width: 100%;
}

.service-cal-day {
  position: relative;
  min-height: max(52px, var(--touch-min));
  min-width: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface-elevated);
  padding: 6px 2px;
  cursor: pointer;
  font-family: inherit;
  transition: border-color var(--transition), background var(--transition);
  overflow: hidden;
}

.service-cal-day:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.service-cal-day:not(.empty):hover {
  border-color: color-mix(in srgb, var(--color-primary) 40%, var(--color-border));
  background: var(--color-primary-light);
}

.service-cal-day.empty {
  border: none;
  background: transparent;
  cursor: default;
  min-height: 0;
}

.service-cal-day.today {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--color-primary) 20%, transparent);
}

.service-cal-day.has-options {
  background: color-mix(in srgb, var(--color-primary) 8%, var(--color-surface-elevated));
}

.booking-cal-day,
.block-cal-day {
  min-height: 58px;
}

.block-cal-day.has-block {
  background: var(--color-surface-muted);
}

.block-cal-marker {
  display: block;
  margin-top: 4px;
  font-size: 14px;
  font-weight: 800;
  line-height: 1;
}

.block-cal-marker.full {
  color: var(--color-error);
}

.block-cal-marker.partial {
  color: var(--color-warning);
}

.block-cal-marker.inline {
  display: inline-block;
  margin-top: 0;
  margin-right: 4px;
  vertical-align: middle;
}

.block-cal-legend {
  margin-top: 14px;
}

.day-hours-cal-day {
  position: relative;
}

.day-hours-cal-day.has-hours {
  background: var(--color-primary-light);
}

.day-hours-cal-day.is-closed,
.booking-cal-day.is-closed {
  background: color-mix(in srgb, var(--color-danger, #b42318) 10%, var(--color-surface-elevated));
  border-color: color-mix(in srgb, var(--color-danger, #b42318) 35%, var(--color-border));
}

.day-hours-cal-badge {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  font-weight: 700;
  color: var(--color-primary-dark);
}

.day-hours-cal-badge.closed {
  color: var(--color-danger, #b42318);
}

.day-hours-cal-badge.inline {
  display: inline;
  margin-top: 0;
  margin-right: 4px;
}

.booking-cal-legend-closed {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: var(--space-2, 8px);
  font-size: var(--text-caption, 12px);
  color: var(--color-text-secondary);
}

.queue-staff-filter {
  display: block;
  max-width: 280px;
  margin-bottom: 14px;
}

.day-hour-form {
  margin-top: 14px;
}

.day-hour-add-btn {
  margin-top: 14px;
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}

.day-hour-actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.day-hour-actions .day-hour-add-btn {
  margin-top: 0;
}

.day-hour-add-btn-secondary {
  background: var(--color-surface);
  color: var(--color-primary-dark);
  border: 1px solid color-mix(in srgb, var(--color-primary) 35%, var(--color-border));
}

.day-hour-full-note {
  margin-top: 12px;
}

.block-day-color-dot {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 999px;
  vertical-align: middle;
  margin-left: 4px;
  border: 1px solid rgba(0, 0, 0, .12);
}

.booking-cal-stats {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  margin-top: 4px;
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  flex-wrap: wrap;
}

.booking-stat-paid { color: var(--color-success); }
.booking-stat-sep { color: var(--color-text-muted); }
.booking-stat-unpaid { color: var(--color-primary); }

.booking-stat-cancelled {
  margin-left: 4px;
  color: var(--color-text-secondary);
  font-weight: 800;
}

.booking-cal-alert {
  position: absolute;
  top: 4px;
  right: 5px;
  width: 16px;
  height: 16px;
  border-radius: 999px;
  background: var(--color-warning);
  color: var(--color-surface-elevated);
  font-size: 11px;
  font-weight: 800;
  line-height: 16px;
  text-align: center;
}

.booking-cal-alert.inline {
  position: static;
  display: inline-block;
  vertical-align: middle;
}

.booking-cal-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-3);
  margin-top: var(--space-3);
  font-size: var(--text-caption);
  color: var(--color-text-secondary);
}

.booking-cal-legend .cal-stat-chips--legend {
  margin-top: 0;
}

.legend-paid,
.legend-unpaid,
.legend-cancelled {
  display: inline-block;
  min-width: 18px;
  text-align: center;
  font-weight: 700;
  margin-right: 4px;
}

.legend-paid { color: var(--color-success); }
.legend-unpaid { color: var(--color-primary); }
.legend-cancelled { color: var(--color-text-secondary); }

.service-cal-day.has-bookings {
  background: var(--color-surface-muted);
}

.revenue-cal-day {
  cursor: default;
  min-height: 72px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  overflow: hidden;
}

.revenue-cal-day.has-revenue {
  background: color-mix(in srgb, var(--color-success) 12%, var(--color-surface-elevated));
}

.revenue-cal-day .service-cal-num {
  font-size: 12px;
  line-height: 1.1;
}

.revenue-cal-body {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 1px;
  margin-top: auto;
  padding-top: 2px;
  min-width: 0;
}

.revenue-cal-deposit {
  font-size: 9px;
  font-weight: 700;
  line-height: 1.15;
  color: var(--color-warning);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.revenue-cal-total {
  font-size: 9px;
  font-weight: 700;
  line-height: 1.15;
  color: var(--color-success);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.revenue-cal-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  margin-top: 4px;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.2;
}

.revenue-cal-count {
  font-size: 9px;
  font-weight: 700;
  line-height: 1.15;
  color: var(--color-text-secondary);
  white-space: nowrap;
}

.revenue-cal-cancelled {
  color: var(--color-error);
  font-weight: 800;
}

.revenue-cal-amount {
  flex: 1;
  min-width: 0;
  color: var(--color-success);
  word-break: break-word;
}

.revenue-month-summary {
  margin-top: 20px;
}

.revenue-summary-grid {
  display: flex;
  gap: 8px;
  align-items: stretch;
  width: 100%;
  min-width: 0;
}

.revenue-summary-slot {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-muted);
  text-align: center;
}

.revenue-summary-slot-head {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1);
}

.revenue-summary-slot-head i {
  font-size: 18px;
  color: var(--color-text-muted);
}

.revenue-summary-slot--deposit {
  border-color: color-mix(in srgb, var(--color-deposit) 42%, var(--color-border));
  background: color-mix(in srgb, var(--color-deposit) 10%, var(--color-surface-muted));
}

.revenue-summary-slot--deposit .revenue-summary-slot-head i,
.revenue-summary-slot--deposit .revenue-summary-label {
  color: var(--color-deposit);
}

.revenue-summary-slot--membership {
  border-color: color-mix(in srgb, var(--color-primary) 42%, var(--color-border));
  background: color-mix(in srgb, var(--color-primary) 10%, var(--color-surface-muted));
}

.revenue-summary-slot--membership .revenue-summary-slot-head i,
.revenue-summary-slot--membership .revenue-summary-label {
  color: var(--color-primary);
}

.revenue-summary-slot--total {
  border-color: color-mix(in srgb, var(--color-revenue) 42%, var(--color-border));
  background: color-mix(in srgb, var(--color-revenue) 10%, var(--color-surface-muted));
}

.revenue-summary-slot--total .revenue-summary-slot-head i,
.revenue-summary-slot--total .revenue-summary-label {
  color: var(--color-revenue);
}

.revenue-summary-slot--compare {
  border-color: var(--color-border);
  background: var(--color-surface-muted);
}

.revenue-summary-slot--compare .revenue-summary-slot-head i,
.revenue-summary-slot--compare .revenue-summary-label {
  color: var(--color-text-muted);
}

.revenue-compare-ref {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-secondary);
  line-height: 1.3;
}

.revenue-compare-rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  margin-top: 2px;
}

.revenue-compare-row {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.revenue-compare-metric {
  font-size: 11px;
  color: var(--color-text-muted);
}

.revenue-compare-row .revenue-change {
  font-size: 15px;
  font-weight: 700;
}

.revenue-summary-deposit {
  font-size: 20px;
  font-weight: 800;
  color: var(--color-deposit);
  line-height: 1.2;
}

.revenue-summary-membership {
  font-size: 20px;
  font-weight: 800;
  color: var(--color-primary);
  line-height: 1.2;
}

.revenue-summary-sub {
  font-size: 11px;
  line-height: 1.35;
}

.revenue-change {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
}

.revenue-change i {
  font-size: 14px;
}

.revenue-change--up {
  color: var(--color-success);
}

.revenue-change--down {
  color: var(--color-error);
}

.revenue-change--flat {
  color: var(--color-text-muted);
}

@media (max-width: 520px) {
  .admin-page {
    padding: 12px;
  }

  .admin-section {
    padding: 0;
  }

  .admin-nav-item {
    min-width: unset;
    padding: var(--space-2) var(--space-3);
    font-size: var(--text-caption);
  }

  .admin-nav-item i {
    font-size: 15px;
  }

  .admin-form-grid {
    grid-template-columns: 1fr;
  }

  .admin-filter-row {
    grid-template-columns: 1fr;
  }

  .service-cal-weekdays,
  .service-cal-week {
    gap: 2px;
  }

  .service-cal-wd {
    font-size: 10px;
    padding: 2px 0;
  }

  .service-cal-day {
    min-height: var(--touch-min);
    padding: 3px 1px;
    border-radius: 8px;
  }

  .booking-cal-day,
  .block-cal-day {
    min-height: var(--touch-min);
  }

  .service-cal-num {
    font-size: var(--text-caption);
  }

  .block-cal-marker {
    font-size: 11px;
  }

  .booking-cal-alert {
    width: 14px;
    height: 14px;
    font-size: 9px;
    line-height: 14px;
  }

  .revenue-section .service-cal-weekdays,
  .revenue-section .service-cal-week {
    gap: 2px;
  }

  .revenue-section .service-cal-wd {
    font-size: 10px;
    padding: 2px 0;
  }

  .revenue-section .service-cal-day {
    min-height: 58px;
    padding: 3px 2px;
    border-radius: 8px;
  }

  .revenue-section .revenue-cal-day {
    min-height: 58px;
  }

  .revenue-section .revenue-cal-deposit,
  .revenue-section .revenue-cal-total,
  .revenue-section .revenue-cal-count {
    font-size: 8px;
  }

  .revenue-section .service-cal-num {
    font-size: var(--text-caption);
  }

  .revenue-summary-deposit,
  .revenue-summary-membership,
  .revenue-summary-total {
    font-size: 20px;
  }
}

@media (max-width: 520px) {
  .revenue-summary-grid {
    flex-wrap: wrap;
  }

  .revenue-summary-slot--deposit,
  .revenue-summary-slot--membership,
  .revenue-summary-slot--total {
    flex: 1 1 calc(50% - 4px);
    min-width: 0;
    padding: var(--space-2);
  }

  .revenue-summary-slot--compare {
    flex: 1 1 100%;
  }

  .revenue-summary-deposit,
  .revenue-summary-membership,
  .revenue-summary-total {
    font-size: 18px;
  }

  .revenue-summary-label {
    font-size: 11px;
    line-height: 1.25;
  }

  .revenue-summary-sub {
    font-size: 10px;
  }

  .revenue-compare-rows {
    flex-direction: row;
    justify-content: center;
    gap: 20px;
  }

  .revenue-compare-row {
    flex: 0 1 auto;
  }
}

.revenue-summary-main {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 12px;
}

.revenue-summary-label {
  font-size: var(--text-caption);
  font-weight: 600;
  color: var(--color-text-muted);
}

.revenue-summary-total {
  font-size: 20px;
  font-weight: 800;
  color: var(--color-revenue);
  line-height: 1.2;
}

.revenue-summary-stats {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  margin-top: 10px;
  font-size: 14px;
  color: var(--color-text-secondary);
}

.revenue-stat-item strong {
  font-weight: 800;
  color: var(--color-text-primary);
}

.revenue-stat-cancelled strong {
  color: var(--color-error);
}

.revenue-stat-done strong {
  color: var(--color-success);
}

.revenue-stat-sep {
  color: var(--color-text-muted);
}

.service-cal-num {
  display: block;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.service-cal-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  margin-top: 4px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--color-primary);
  color: var(--color-on-primary);
  font-size: 11px;
  font-weight: 700;
}

.service-everyday-section {
  margin-top: 24px;
  padding-top: 20px;
  border-top: 1px solid var(--color-border);
}

.service-everyday-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}

.service-everyday-head h4 {
  margin: 0;
  font-size: 15px;
}

.service-add-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.service-day-header {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 16px;
  flex-wrap: wrap;
}

.booking-add-btn {
  margin-left: auto;
  flex-shrink: 0;
}

.service-day-header > div {
  flex: 1 1 160px;
  min-width: 0;
}

.admin-item {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: var(--space-3);
  background: var(--color-surface-elevated);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-card);
  padding: var(--space-4);
  box-shadow: var(--shadow-card);
  margin-top: var(--space-3);
}

.admin-item-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: 4px;
}

.admin-item > div:first-child,
.admin-item-body {
  min-width: 0;
}

.admin-item .row {
  flex-wrap: wrap;
  width: 100%;
  gap: 8px;
}

.admin-item .row .btn {
  flex: 1 1 calc(50% - 4px);
  min-width: 0;
  font-size: 12px;
  padding: 10px 8px;
  line-height: 1.35;
  white-space: normal;
  text-align: center;
}

.service-day-header h3 {
  margin: 0 0 4px;
}

.service-back-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.service-option-form {
  margin-bottom: 20px;
}

.card-inner {
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-muted);
}

.card-inner h4 {
  margin: 0 0 12px;
  font-size: 15px;
}

.admin-color-field {
  grid-column: 1 / -1;
}

.color-picker-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
}

.admin-color-input {
  width: 44px;
  height: 40px;
  padding: 2px;
  border: 1px solid var(--color-border-strong);
  border-radius: 10px;
  background: var(--color-surface-elevated);
  cursor: pointer;
}

.color-preset-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

.color-preset-btn {
  position: relative;
  width: 36px;
  height: 36px;
  border-radius: 999px;
  border: 2px solid transparent;
  cursor: pointer;
  padding: 0;
}

/* Extends the tap target to 44px; with the 8px row gap neighbours never overlap. */
.color-preset-btn::before {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 999px;
}

.color-preset-btn.active {
  border-color: var(--color-text-primary);
  box-shadow: 0 0 0 2px var(--color-surface-elevated), 0 0 0 4px var(--color-text-primary);
}

.option-color-dot {
  display: inline-block;
  width: 12px;
  height: 12px;
  margin-left: 8px;
  border-radius: 999px;
  vertical-align: middle;
  border: 1px solid rgba(15, 23, 42, .12);
}

.shop-hours-preview {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  padding: 8px 14px;
  border-radius: 10px;
  background: var(--color-primary-light);
  border: 1px solid var(--color-border);
  font-size: 13px;
  color: var(--color-text-primary);
  max-width: 100%;
  flex-wrap: wrap;
}

.user-item {
  align-items: flex-start;
}

.user-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.user-badge-provider {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  background: var(--color-surface-muted);
  color: var(--color-text-secondary);
  vertical-align: middle;
}

.user-badge-admin {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  background: color-mix(in srgb, var(--color-warning) 18%, transparent);
  color: var(--color-warning);
  vertical-align: middle;
}

.user-admin-note {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--color-text-muted);
  line-height: 1.45;
}

.user-edit-note {
  resize: vertical;
  min-height: 96px;
  font-family: inherit;
}

.user-edit-readonly-stats {
  line-height: 1.5;
}

.user-edit-readonly-hint {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: var(--color-text-muted);
}

.user-history-modal {
  width: min(100%, 520px);
}

.user-history-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: min(60vh, 480px);
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  margin-top: 4px;
}

.user-history-item {
  padding: 12px 14px;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: var(--color-surface-muted);
}

.user-history-item-main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.user-history-time {
  font-size: 13px;
  color: var(--color-text-secondary);
}

.user-history-status {
  font-size: 11px;
  font-weight: 600;
  padding: 3px 8px;
  border-radius: 99px;
}

.user-history-status--awaiting {
  background: color-mix(in srgb, var(--color-warning) 18%, transparent);
  color: var(--color-warning);
}

.user-history-status--pending {
  background: color-mix(in srgb, var(--color-info) 18%, transparent);
  color: var(--color-info);
}

.user-history-status--done {
  background: color-mix(in srgb, var(--color-success) 16%, transparent);
  color: var(--color-success);
}

.user-history-status--cancelled {
  background: var(--color-surface-muted);
  color: var(--color-text-muted);
}

.user-history-services {
  margin: 6px 0 0;
  font-size: 13px;
}

.user-history-meta {
  margin: 4px 0 0;
  font-size: 12px;
}

.user-history-empty {
  margin: 12px 0 0;
  text-align: center;
}

.user-history-error {
  margin: 12px 0 0;
  color: var(--color-error);
  font-size: 13px;
}

.user-item .btn.primary {
  white-space: nowrap;
}

.service-order-btn {
  min-width: var(--touch-min);
  padding: 6px 8px;
}

.service-order-btn i {
  font-size: 16px;
  line-height: 1;
}

.user-edit-admin-check {
  margin-bottom: 14px;
}

@media (max-width: 820px) {
  .user-item .row {
    flex-direction: column;
    align-items: stretch;
    width: 100%;
  }

  .user-item .row .btn {
    width: 100%;
  }

  .service-day-header {
    flex-direction: column;
    align-items: stretch;
  }

  .booking-add-btn {
    margin-left: 0;
    width: 100%;
  }

  .admin-nav-item {
    min-width: unset;
    padding: var(--space-2) var(--space-3);
    font-size: var(--text-caption);
  }

  .admin-nav-item i {
    font-size: 16px;
  }

  .admin-filter-row {
    grid-template-columns: 1fr;
  }

  .admin-option-grid {
    grid-template-columns: 1fr;
  }

  .admin-bulk-grid,
  .admin-bulk-settings {
    grid-template-columns: 1fr;
  }

  .admin-blocks-section .admin-form-grid,
  .admin-blocks-section .admin-bulk-settings,
  .admin-blocks-section .admin-bulk-grid {
    grid-template-columns: 1fr;
  }

  .admin-blocks-section .bulk-preset-row .btn {
    flex: 1 1 calc(50% - 4px);
    min-width: 0;
  }

  .admin-blocks-section .bulk-preset-row .admin-action-btn {
    flex: 1 1 100%;
  }

  .bulk-preset-row .btn {
    flex: 1 1 calc(50% - 8px);
  }

  .admin-form-row {
    flex-direction: column;
    align-items: stretch;
  }

  .admin-form-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .admin-filter-row {
    grid-template-columns: 1fr;
  }

  .admin-action-btn {
    width: 100%;
  }
}

@media (min-width: 600px) {
  .admin-page {
    padding: 20px 24px 28px;
  }

  .admin-top-bar {
    padding: 16px 0 18px;
  }

  .admin-form-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .admin-option-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .admin-filter-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .admin-item {
    gap: 16px;
  }
}

@media (min-width: 768px) {
  .admin-item {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }

  .admin-item .row {
    width: auto;
    flex-wrap: nowrap;
    flex-shrink: 0;
  }

  .admin-item .row .btn {
    flex: 0 1 auto;
    font-size: 14px;
    padding: 8px 12px;
    white-space: nowrap;
  }

  .service-day-header {
    flex-wrap: nowrap;
  }

  .booking-add-btn {
    width: auto;
    margin-left: auto;
  }

  .admin-page {
    padding: 24px 28px 32px;
  }

  .admin-tab-wrap::before,
  .admin-tab-wrap::after {
    display: none;
  }

  .admin-nav {
    flex-wrap: wrap;
    overflow-x: visible;
    gap: 10px;
  }

  .admin-nav-item {
    flex: 1 1 calc(25% - 10px);
    min-width: 120px;
    flex-direction: row;
    justify-content: center;
    padding: 12px 14px;
    font-size: 13px;
  }

  .admin-nav-item i {
    font-size: 17px;
  }

  .admin-section {
    padding: 22px 24px;
  }

  .admin-form-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  .admin-option-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .admin-bulk-settings {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .admin-bulk-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .service-cal-day {
    min-height: 60px;
  }

  .booking-cal-day,
  .block-cal-day {
    min-height: 64px;
  }

  .revenue-cal-day {
    min-height: 80px;
  }
}

@media (min-width: 1024px) {
  .admin-page {
    padding: 28px 32px 40px;
  }

  .admin-nav-item {
    flex: 1 1 calc(14.28% - 10px);
    min-width: 0;
  }

  .admin-form-row {
    flex-wrap: wrap;
  }

  .admin-action-btn {
    width: auto;
    min-width: 140px;
  }

}

.booking-edit-backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--z-admin-modal, 2000);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(15, 23, 42, 0.45);
}

.booking-edit-modal {
  width: min(100%, 480px);
  max-height: min(90vh, 720px);
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: 20px;
  margin: 0;
  position: relative;
  z-index: 1;
}

.admin-edit-modal-wide {
  width: min(100%, 560px);
}

.booking-edit-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}

.booking-edit-header h3 {
  margin: 0;
}

.booking-edit-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  padding: 0;
  min-width: var(--touch-min);
  min-height: var(--touch-min);
  font-size: 22px;
  line-height: 1;
}

.booking-edit-meta {
  margin: 0 0 16px;
}

.booking-edit-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 16px;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.booking-edit-services {
  margin-bottom: 16px;
}

.booking-edit-label {
  margin: 0 0 4px;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.booking-edit-shorten-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
}

.booking-edit-shorten-row {
  display: flex;
  gap: 10px;
  margin-top: 8px;
}

.booking-edit-shorten-row label {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}

.booking-edit-hint {
  margin: 0 0 10px;
  font-size: 12px;
}

.booking-edit-sub-label {
  margin: 0 0 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-muted);
}

.booking-edit-required-list {
  margin-bottom: 12px;
}

.admin-booking-category-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0 0 12px;
}

.admin-booking-category-btn {
  padding: 6px 12px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
  font-size: 13px;
  cursor: pointer;
  font-family: inherit;
  color: var(--color-text-primary);
  min-height: var(--touch-min);
}

.admin-booking-category-btn.active {
  background: var(--color-primary-light);
  border-color: color-mix(in srgb, var(--color-primary) 35%, transparent);
  color: var(--color-primary-dark);
}

.admin-booking-category-btn.active .admin-booking-category-count {
  color: var(--color-primary-dark);
}

.admin-booking-category-count {
  font-size: 12px;
  color: var(--color-text-muted);
}

.booking-edit-orphaned {
  margin: 0 0 10px;
  padding: 10px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--color-error) 12%, transparent);
  color: var(--color-error);
  font-size: 13px;
  line-height: 1.45;
}

.booking-edit-option-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.booking-edit-option {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 10px;
  align-items: start;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: 10px;
  background: var(--color-surface-muted);
  cursor: pointer;
}

.booking-edit-option.selected {
  border-color: color-mix(in srgb, var(--color-primary) 28%, var(--color-border));
  background: color-mix(in srgb, var(--color-primary) 10%, var(--color-surface-elevated));
}

.booking-edit-option.required {
  cursor: default;
}

.booking-edit-option-input {
  margin-top: 3px;
}

.booking-edit-current-hour {
  margin: 0 0 8px;
}

.booking-restore-banner {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  margin: 0 0 var(--space-3);
}

.booking-edit-duration-summary {
  margin: 0 0 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--color-info) 12%, var(--color-surface-elevated));
  color: var(--color-info);
  font-size: 13px;
  line-height: 1.45;
}

.booking-edit-option-duration {
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--color-info) 20%, transparent);
  color: var(--color-info);
  font-size: 11px;
  font-weight: 600;
}

.booking-edit-option-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.booking-edit-required {
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--color-error) 16%, transparent);
  color: var(--color-error);
  font-size: 11px;
  font-weight: 700;
}

.booking-edit-option-desc {
  grid-column: 2;
  font-size: 12px;
  color: var(--color-text-muted);
  line-height: 1.4;
}

.booking-edit-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.admin-settings-section {
  scroll-margin-top: 88px;
}

.admin-drawer-section {
  padding: 0;
  overflow: hidden;
}

.admin-drawer-shell {
  display: flex;
  min-height: 360px;
  position: relative;
  overflow: hidden;
  min-width: 0;
}

.admin-drawer-backdrop {
  position: fixed;
  inset: 0;
  z-index: 35;
  border: none;
  padding: 0;
  background: rgba(45, 36, 36, 0.35);
  cursor: pointer;
}

.admin-drawer-backdrop-enter-active,
.admin-drawer-backdrop-leave-active {
  transition: opacity 0.2s ease;
}

.admin-drawer-backdrop-enter-from,
.admin-drawer-backdrop-leave-to {
  opacity: 0;
}

.admin-drawer-nav {
  flex-shrink: 0;
  width: 260px;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--color-surface-elevated);
  border-right: 1px solid var(--color-border);
  z-index: 36;
}

.admin-drawer-nav-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-3) var(--space-3) var(--space-2);
  flex-shrink: 0;
  border-bottom: 1px solid var(--color-border);
}

.admin-drawer-nav-title {
  margin: 0;
  font-size: var(--text-h3);
  font-weight: 600;
  color: var(--color-text-primary);
}

.admin-drawer-close {
  display: none;
}

.admin-drawer-nav-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--space-2);
  overflow-y: auto;
  flex: 1;
  min-height: 0;
}

.admin-drawer-nav-item {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  padding: var(--space-2) var(--space-3);
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-secondary);
  font-size: var(--text-caption);
  font-weight: 500;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
  font-family: inherit;
  transition: background var(--transition), color var(--transition), border-color var(--transition);
  min-height: var(--touch-min);
}

.admin-drawer-nav-item i {
  flex-shrink: 0;
  font-size: 16px;
  opacity: 0.85;
}

.admin-drawer-nav-item:hover {
  background: var(--color-surface-muted);
  color: var(--color-text-primary);
}

.admin-drawer-nav-item.active {
  background: var(--color-primary-light);
  border-color: color-mix(in srgb, var(--color-primary) 35%, transparent);
  color: var(--color-primary-dark);
  font-weight: 600;
}

.admin-drawer-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.admin-drawer-toolbar {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
  flex-shrink: 0;
  position: sticky;
  top: 0;
  z-index: 2;
}

.admin-drawer-toolbar-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.admin-drawer-toolbar-text strong {
  font-size: var(--text-body);
  color: var(--color-text-primary);
  line-height: var(--lh-tight);
}

.admin-drawer-toolbar-text .muted {
  font-size: var(--text-caption);
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.admin-drawer-icon-btn {
  width: var(--touch-min);
  height: var(--touch-min);
  flex-shrink: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font-size: 20px;
  padding: 0;
}

.admin-drawer-icon-btn:hover {
  background: var(--color-surface-muted);
}

.admin-drawer-panel {
  flex: 1;
  min-width: 0;
  padding: var(--space-4);
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.admin-drawer-panel .admin-settings-section h3,
.admin-drawer-panel .ui-settings-group-title {
  margin-top: 0;
}

@media (min-width: 641px) {
  .admin-drawer-nav {
    width: 260px;
    opacity: 1;
    pointer-events: auto;
    transform: none;
    position: relative;
    flex-shrink: 0;
  }

  .admin-drawer-menu-btn,
  .admin-drawer-close {
    display: none;
  }
}

@media (max-width: 640px) {
  .admin-drawer-nav:not(.admin-drawer-nav--open) {
    width: 0;
    overflow: hidden;
    border-right: none;
    padding: 0;
    opacity: 0;
    pointer-events: none;
  }
}

@media (max-width: 640px) {
  .admin-drawer-nav {
    position: fixed;
    top: 0;
    left: 0;
    bottom: 0;
    width: min(88vw, 280px);
    max-width: 280px;
    transform: translateX(-105%);
    transition: transform 0.25s ease;
    box-shadow: 4px 0 24px rgba(45, 36, 36, 0.12);
  }

  .admin-drawer-nav--open {
    transform: translateX(0);
  }

  .admin-drawer-close {
    display: inline-flex;
  }
}

/* UX.md: หัวข้อเป็นแท็บเม็ดยาเลื่อนแนวนอน ไม่ใช้เมนูซ้อน */
.admin-drawer-shell {
  flex-direction: column;
}

.admin-drawer-nav-head,
.admin-drawer-toolbar,
.admin-drawer-backdrop {
  display: none !important;
}

.admin-drawer-nav,
.admin-drawer-nav.admin-drawer-nav--open,
.admin-drawer-nav:not(.admin-drawer-nav--open) {
  position: relative !important;
  inset: auto !important;
  width: 100% !important;
  max-width: none !important;
  height: auto !important;
  transform: none !important;
  opacity: 1 !important;
  pointer-events: auto !important;
  overflow: visible !important;
  border-right: none !important;
  border-bottom: 1px solid var(--color-border);
  box-shadow: none !important;
  padding: 0 !important;
}

.admin-drawer-nav-list {
  flex-direction: row;
  flex-wrap: nowrap;
  overflow-x: auto;
  padding: var(--space-2) 0 var(--space-3);
  gap: var(--space-2);
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}

.admin-drawer-nav-list::-webkit-scrollbar {
  display: none;
}

.admin-drawer-nav-item {
  width: auto;
  flex: 0 0 auto;
}

.admin-drawer-panel {
  padding: var(--space-4) 0;
}

.admin-shop-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.admin-shop-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.admin-shop-row .admin-shop-item {
  flex: 1 1 220px;
}

.admin-shop-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
  align-items: center;
}

.admin-shop-item.inactive {
  opacity: 0.65;
}

.shop-inactive-badge {
  margin-left: auto;
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--color-error) 16%, transparent);
  color: var(--color-error);
  font-size: 11px;
  font-weight: 700;
}

.shop-usage-badge {
  margin-left: auto;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.shop-usage-badge--ok {
  background: color-mix(in srgb, var(--color-success) 16%, transparent);
  color: var(--color-success);
}

.shop-usage-badge--warn {
  background: color-mix(in srgb, var(--color-warning) 18%, transparent);
  color: var(--color-warning);
}

.shop-usage-badge--expired {
  background: color-mix(in srgb, var(--color-error) 16%, transparent);
  color: var(--color-error);
}

.usage-preset-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

.usage-preset-btn {
  padding: 4px 10px;
  font-size: 12px;
  line-height: 1.2;
}

.line-branch-panel {
  margin: 0 0 16px;
  padding: 14px;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: var(--color-surface-muted);
}

.line-branch-title {
  margin: 0 0 6px;
  font-size: 15px;
}

.line-branch-hint {
  margin: 0 0 12px;
  font-size: 13px;
}

.line-mode-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px;
  margin-bottom: 12px;
}

.line-mode-card {
  margin: 0;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
  font-size: 13px;
  line-height: 1.45;
}

.line-mode-card--active {
  border-color: color-mix(in srgb, var(--color-primary) 35%, var(--color-border));
  background: color-mix(in srgb, var(--color-primary) 6%, var(--color-surface-elevated));
}

.line-mode-card-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 8px;
  font-size: 14px;
}

.line-mode-list {
  margin: 8px 0 0;
  padding-left: 1.1rem;
}

.line-setup-guide {
  margin-bottom: 12px;
  padding: 12px 14px;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: color-mix(in srgb, var(--color-primary) 4%, #fff);
  font-size: 13px;
}

.line-setup-guide summary {
  cursor: pointer;
  font-weight: 600;
  color: var(--color-text-primary);
}

.line-setup-steps {
  margin: 12px 0 0;
  padding-left: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.line-setup-steps a {
  color: var(--color-primary);
}

.line-setup-note {
  margin: 12px 0 0;
}

.line-setup-intro {
  margin: 10px 0 0;
  font-size: 13px;
  line-height: 1.45;
}

.line-setup-preface {
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.45;
}

.line-setup-phase-title {
  margin: 14px 0 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.line-setup-credentials-scroll {
  margin: 12px 0 0;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}

.line-setup-credentials {
  width: 100%;
  min-width: 280px;
  margin: 0;
  border-collapse: collapse;
  font-size: 12px;
}

.line-setup-credentials th,
.line-setup-credentials td {
  padding: 8px 10px;
  border: 1px solid var(--color-border);
  text-align: left;
  vertical-align: top;
}

.line-setup-credentials th {
  background: var(--color-surface-muted);
  font-weight: 600;
}

.line-customer-bot-panel {
  margin-top: var(--space-4);
  padding: var(--space-5);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-card);
  background: var(--color-surface-elevated);
  box-shadow: var(--shadow-card);
}

.line-customer-bot-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
}

.line-customer-bot-head-text {
  min-width: 0;
}

.line-customer-bot-title {
  margin: 0 0 var(--space-1);
  font-size: var(--text-h3);
  font-weight: 600;
  line-height: 1.35;
}

.line-customer-bot-intro {
  margin: 0;
  max-width: 60ch;
  font-size: 13px;
  line-height: 1.55;
  color: var(--color-text-secondary);
}

.line-customer-bot-master-switch {
  flex: 0 0 auto;
}

.line-customer-bot-off-note {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: var(--space-4) 0 0;
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--color-surface-muted);
  font-size: 13px;
  color: var(--color-text-secondary);
}

.line-customer-bot-templates {
  margin-top: var(--space-5);
}

.line-customer-bot-group-tabs {
  display: flex;
  gap: var(--space-1);
  overflow-x: auto;
  margin: 0 calc(-1 * var(--space-5));
  padding: 0 var(--space-5);
  border-bottom: 1px solid var(--color-border);
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
  scroll-snap-type: x proximity;
}

.line-customer-bot-group-tabs::-webkit-scrollbar {
  display: none;
}

.line-customer-bot-group-tab {
  position: relative;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: var(--touch-min);
  max-width: 14rem;
  padding: 0 var(--space-3);
  border: 0;
  background: none;
  color: var(--color-text-secondary);
  font: inherit;
  font-size: 14px;
  cursor: pointer;
  scroll-snap-align: start;
  transition: color var(--transition);
}

.line-customer-bot-group-tab::after {
  content: '';
  position: absolute;
  left: var(--space-2);
  right: var(--space-2);
  bottom: -1px;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--color-primary);
  transform: scaleX(0);
  transition: transform var(--transition);
}

.line-customer-bot-group-tab:hover {
  color: var(--color-text-primary);
}

.line-customer-bot-group-tab.active {
  color: var(--color-primary-dark);
  font-weight: 600;
}

.line-customer-bot-group-tab.active::after {
  transform: scaleX(1);
}

.line-customer-bot-group-tab:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: -4px;
  border-radius: var(--radius-sm);
}

.line-customer-bot-group-tab .ti {
  font-size: 17px;
  flex-shrink: 0;
}

.line-customer-bot-tab-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.line-customer-bot-tab-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-accent);
  flex-shrink: 0;
}

.line-customer-bot-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.line-customer-bot-tabpanel {
  padding-top: var(--space-5);
}

.line-customer-bot-trigger {
  margin-bottom: var(--space-6);
}

.line-customer-bot-trigger-label {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
  font-size: 14px;
  font-weight: 600;
}

.line-customer-bot-trigger-control {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.line-customer-bot-trigger-field {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  flex: 0 1 18rem;
  min-width: 0;
  min-height: 48px;
  padding: 0 var(--space-4);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-pill);
  background: var(--color-surface-elevated);
  transition: border-color var(--transition), box-shadow var(--transition);
}

.line-customer-bot-trigger-field .ti {
  font-size: 18px;
  color: var(--color-line);
  flex-shrink: 0;
}

.line-customer-bot-trigger-field:focus-within {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 18%, transparent);
}

.line-customer-bot-trigger-input {
  flex: 1 1 auto;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  font: inherit;
  font-size: 17px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.line-customer-bot-help {
  margin: var(--space-2) 0 0;
  font-size: var(--text-caption);
  line-height: 1.5;
  color: var(--color-text-secondary);
}

.line-customer-bot-fixed-trigger {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  margin: 0 0 var(--space-6);
  font-size: 13px;
}

.line-customer-bot-fixed-trigger .ti {
  margin-top: 2px;
  color: var(--color-text-muted);
}

.line-customer-bot-editor-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 17rem;
  gap: var(--space-6);
  align-items: start;
}

.line-customer-bot-fields {
  min-width: 0;
}

.line-customer-bot-fields-title {
  margin: 0 0 var(--space-1);
  font-size: 14px;
  font-weight: 600;
}

.line-customer-bot-field {
  padding: var(--space-4) 0;
  border-bottom: 1px solid var(--color-border);
}

.line-customer-bot-field:last-of-type {
  border-bottom: 0;
}

.line-customer-bot-field-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px var(--space-2);
  margin-bottom: var(--space-2);
}

.line-customer-bot-field-title {
  font-size: 14px;
  font-weight: 500;
  color: var(--color-text-primary);
}

.line-customer-bot-key {
  margin-left: auto;
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 6px;
  background: var(--color-surface-muted);
  color: var(--color-text-muted);
  word-break: break-all;
}

.line-customer-bot-field-badge {
  font-size: var(--text-label);
  font-weight: 600;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--color-accent-light);
  color: color-mix(in srgb, var(--color-accent) 55%, var(--color-text-primary));
}

.line-customer-bot-textarea {
  display: block;
  width: 100%;
  min-height: 3.5rem;
  resize: vertical;
  font-family: inherit;
  font-size: 16px;
  line-height: 1.5;
}

.line-customer-bot-field--active .line-customer-bot-textarea {
  border-color: color-mix(in srgb, var(--color-primary) 45%, var(--color-border));
}

.line-customer-bot-field-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 var(--space-3);
  min-height: var(--space-2);
}

.line-customer-bot-field-foot .line-customer-bot-help {
  margin: var(--space-2) auto 0 0;
}

.line-customer-bot-field-foot .admin-save-status {
  min-height: 36px;
}

.line-customer-bot-ph {
  margin: 0 2px;
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--color-primary-light);
  color: var(--color-primary-dark);
  font-size: 11px;
}

.line-customer-bot-reset-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 36px;
  margin-left: auto;
  padding: 4px 10px;
  font-size: 13px;
}

.line-customer-bot-trigger-control .line-customer-bot-reset-btn {
  margin-left: 0;
}

.line-customer-bot-reset-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-border);
}

.line-customer-bot-reset-group-btn {
  min-height: var(--touch-min);
  font-size: 13px;
  color: var(--color-text-secondary);
}

.line-customer-bot-preview {
  position: sticky;
  top: 72px;
  min-width: 0;
}

.line-customer-bot-preview-toggle {
  display: none;
}

.line-customer-bot-preview-body {
  overflow: hidden;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: #8cabd9;
  box-shadow: var(--shadow-md);
}

.line-customer-bot-chat-head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  background: #263142;
  color: #fff;
}

.line-customer-bot-chat-avatar {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--color-primary);
  font-size: 12px;
  font-weight: 600;
  flex-shrink: 0;
}

.line-customer-bot-chat-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
}

.line-customer-bot-chat {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  max-height: min(52vh, 420px);
  overflow-y: auto;
}

.line-customer-bot-bubble {
  margin: 0;
  max-width: 88%;
  padding: 8px 12px;
  border-radius: 18px;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 13px;
  line-height: 1.5;
  color: #111;
  box-shadow: 0 1px 1px rgba(0, 0, 0, 0.08);
}

.line-customer-bot-bubble--customer {
  align-self: flex-end;
  background: #86d97b;
  border-top-right-radius: 6px;
}

.line-customer-bot-bubble--bot {
  align-self: flex-start;
  background: #fff;
  border-top-left-radius: 6px;
}

.line-customer-bot-bubble-auto {
  display: block;
  margin-top: 1.5em;
  padding-left: 8px;
  border-left: 1px dashed #b7c2d3;
  color: #5b6577;
}

.line-customer-bot-auto-note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}

.line-customer-bot-auto-note .ti {
  margin-top: 2px;
  flex-shrink: 0;
}

.line-customer-bot-chat-caption {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  background: rgba(255, 255, 255, 0.72);
  font-size: var(--text-caption);
  color: #263142;
}

@media (prefers-reduced-motion: reduce) {
  .line-customer-bot-group-tab::after,
  .line-customer-bot-preview-chevron {
    transition: none;
  }
}

.line-webhook-copy {
  margin-bottom: 12px;
  padding: 12px 14px;
  border: 1px solid color-mix(in srgb, var(--color-primary) 22%, var(--color-border));
  border-radius: 12px;
  background: var(--color-surface-elevated);
}

.line-webhook-copy-label {
  display: block;
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
}

.line-webhook-copy-row {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 8px;
}

.line-webhook-copy-url {
  flex: 1 1 12rem;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  background: color-mix(in srgb, var(--color-primary) 4%, #fff);
  font-size: 12px;
  line-height: 1.4;
  word-break: break-all;
}

.line-webhook-copy-btn {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  white-space: nowrap;
}

.line-webhook-copy-hint {
  margin: 8px 0 0;
  font-size: 12px;
}

@media (max-width: 640px) {
  .line-mode-cards {
    grid-template-columns: 1fr;
  }

  .line-mode-card {
    padding: 12px;
  }

  .line-mode-card code {
    word-break: break-all;
  }

  .line-webhook-copy-row {
    flex-direction: column;
    align-items: stretch;
  }

  .line-webhook-copy-btn {
    width: 100%;
    justify-content: center;
    min-height: var(--touch-min);
  }

  .line-customer-bot-panel {
    padding: var(--space-4);
  }

  .line-customer-bot-group-tabs {
    margin: 0 calc(-1 * var(--space-4));
    padding: 0 var(--space-4);
  }

  .line-customer-bot-trigger-field {
    flex: 1 1 100%;
  }

  .line-customer-bot-trigger-control .line-customer-bot-reset-btn {
    min-height: var(--touch-min);
  }

  .line-customer-bot-key {
    margin-left: 0;
  }

  .line-customer-bot-reset-btn {
    min-height: var(--touch-min);
  }

  .line-customer-bot-reset-group-btn {
    width: 100%;
    justify-content: center;
  }

  #settings-line .admin-form-grid.admin-option-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 900px) {
  .line-customer-bot-editor-layout {
    grid-template-columns: 1fr;
    gap: var(--space-4);
  }

  .line-customer-bot-preview {
    position: static;
    order: -1;
  }

  .line-customer-bot-preview-toggle {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    min-height: var(--touch-min);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface-elevated);
    color: var(--color-text-primary);
    font: inherit;
    font-size: 14px;
    cursor: pointer;
  }

  .line-customer-bot-preview-toggle .ti-device-mobile-message {
    color: var(--color-line);
    font-size: 18px;
  }

  .line-customer-bot-preview-chevron {
    margin-left: auto;
    transition: transform var(--transition);
  }

  .line-customer-bot-preview-chevron.open {
    transform: rotate(180deg);
  }

  .line-customer-bot-preview-body {
    display: none;
    margin-top: var(--space-2);
  }

  .line-customer-bot-preview-body.open {
    display: block;
  }

  .line-customer-bot-chat {
    max-height: 40vh;
  }
}

.line-branch-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.line-branch-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--color-surface-elevated);
  border: 1px solid var(--color-border);
}

.line-branch-info {
  flex: 1 1 160px;
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.line-branch-toggle {
  margin: 0;
  white-space: nowrap;
}

.line-branch-setup-btn {
  padding: 4px 10px;
  font-size: 12px;
}

.admin-shop-line-toggle {
  margin: 0;
  font-size: 12px;
  white-space: nowrap;
}

.shop-line-badge {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  background: var(--color-surface-muted);
  color: var(--color-text-muted);
  white-space: nowrap;
}

.shop-line-badge--on {
  background: color-mix(in srgb, var(--color-success) 16%, transparent);
  color: var(--color-success);
}

.shop-line-badge--warn {
  background: color-mix(in srgb, var(--color-warning) 18%, transparent);
  color: var(--color-warning);
}

.shop-line-badge--premium {
  background: color-mix(in srgb, var(--color-primary) 16%, transparent);
  color: var(--color-primary-dark);
}

.line-push-status-off {
  color: var(--color-error);
}

.admin-shop-item {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface-elevated);
  cursor: pointer;
  font-family: inherit;
}

.admin-shop-item.active {
  border-color: var(--color-primary);
  background: var(--color-primary-light);
}

.ui-settings-group-title {
  margin: 0 0 8px;
  font-size: 1rem;
}

.ui-settings-hint {
  margin: 0 0 12px;
  font-size: 13px;
}

.ui-field-label {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ui-field-toggle {
  grid-column: 1 / -1;
}

.ui-field-toggle-hint {
  margin: 0;
  font-size: var(--text-caption);
}

.ui-color-input {
  width: 56px;
  height: 40px;
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

.ui-image-preview {
  max-width: 80px;
  max-height: 80px;
  border-radius: 8px;
  object-fit: cover;
  border: 1px solid var(--color-border);
}

.ui-image-preview--wide {
  max-width: 100%;
  max-height: 120px;
}

.ui-settings-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.ui-image-upload-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.ui-image-upload-btn {
  display: inline-flex;
  align-items: center;
  border: 2px solid var(--color-border);
  gap: 6px;
}

.ui-image-upload-hint {
  font-size: 12px;
}

.ui-image-file-input {
  position: absolute;
  width: 0;
  height: 0;
  opacity: 0;
  pointer-events: none;
}

.btn-link {
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  color: var(--color-primary);
  text-decoration: underline;
  cursor: pointer;
}

.admin-setup-wizard {
  margin-bottom: var(--space-3);
  border-color: color-mix(in srgb, var(--color-primary) 25%, var(--color-border));
  background: color-mix(in srgb, var(--color-primary) 6%, var(--color-surface));
}

.admin-setup-wizard-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.admin-setup-wizard-head h3 {
  margin: 0 0 4px;
}

.admin-setup-dismiss {
  flex-shrink: 0;
}

.admin-setup-steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.admin-setup-step {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
}

.admin-setup-step.done {
  opacity: 0.72;
}

.admin-setup-step-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
}

.admin-setup-go {
  min-width: 100px;
}

.admin-booking-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.booking-staff-tag { color: var(--color-primary) !important; font-size: 12px; }
.booking-staff-tag i { font-size: 11px; }

.staff-form-options {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.staff-opt-chip {
  padding: 8px 14px;
  border-radius: var(--radius-pill, 999px);
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text-primary);
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
}
.staff-opt-chip.expired {
  opacity: 0.72;
  border-style: dashed;
}
.staff-opt-chip small {
  display: inline-block;
  margin-left: 6px;
  font-size: 11px;
  opacity: 0.85;
}
.staff-opt-chip.selected {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: var(--color-on-primary);
}
.staff-opt-chip:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.admin-booking-actions .btn {
  min-height: var(--touch-min);
}
</style>
