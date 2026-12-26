<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { useShopStore } from '../stores/shop'
import api from '../api/axios'
import { REGISTER_UI_FIELD_GROUPS, UI_FORM_DEFAULTS } from '../constants/uiSettingsFields'
import { compressImage } from '../utils/compressChatImage'
import { imageUrlHint } from '../utils/imageUrl'
import {
  formatHmLabel,
  formatLastBookingOptionLabel,
  MAX_SLOT_HOURS,
  MIN_SLOT_HOURS,
  normalizeBookingSlotHours,
  normalizeShopLastBookingHour,
  normalizeShopOpenHour,
} from '../utils/bookingSlots'
import defaultShopImage from '../assets/nail-satin.webp'
import { useMobileKeyboardViewport } from '../composables/useMobileKeyboardViewport'
import { isCreatableShopSlug, slugifyShopName, splitBrandName } from '../utils/shopSlug'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const shopStore = useShopStore()

const step = ref(1)
const registerPin = ref('')
const registerEnabled = ref(true)
const pinVerified = ref(false)
const name = ref('')
const phone = ref('')
const shopSlug = ref('')
const shopName = ref('')
const slugEdited = ref(false)
const brandEdited = ref(false)
const uiForm = ref({ ...UI_FORM_DEFAULTS })
const submitting = ref(false)
const errorMessage = ref('')
const uiImageUploading = ref('')
const pendingUiUploadKind = ref('')
const uiImageFileInput = ref(null)
const pendingLogoFile = ref(null)
const pendingHeroFile = ref(null)
const pendingKshopFile = ref(null)
const registerServices = ref([])
const shopPresets = ref([])
const selectedPreset = ref('')
const serviceDraft = ref({
  option_name: '',
  description: '',
  price: 0,
  duration_min: 60,
  category_name: '',
})
const shopOpenHour = ref(9)
const shopLastBookingHour = ref(18)
const bookingSlotHours = ref(2)
const advanceDays = ref(30)

const {
  pageRef: registerPageRef,
  inAppBrowser,
  keyboardOpen,
  scrollFieldIntoView,
  mountViewportBindings,
} = useMobileKeyboardViewport()

const uiFieldGroups = REGISTER_UI_FIELD_GROUPS
const presetStep = 4
const scheduleStep = 4 + uiFieldGroups.length + 1
const serviceStep = scheduleStep + 1
const totalSteps = serviceStep
const openHourOptions = Array.from({ length: 20 }, (_, i) => i + 1)
const slotHourOptions = Array.from(
  { length: MAX_SLOT_HOURS - MIN_SLOT_HOURS + 1 },
  (_, i) => i + MIN_SLOT_HOURS,
)
const loginSlug = computed(() => route.params.shopSlug || 'default')

const groupIcons = {
  'แบรนด์ & รูปภาพ': 'ti-palette',
  'ชำระเงิน': 'ti-credit-card',
  'ชำระเงิน & LINE': 'ti-credit-card',
  'สีธีม': 'ti-color-swatch',
}

const currentUiGroupIndex = computed(() => step.value - 5)
const currentUiGroup = computed(() => {
  const idx = currentUiGroupIndex.value
  if (idx < 0 || idx >= uiFieldGroups.length) return null
  return uiFieldGroups[idx]
})

const isPresetStep = computed(() => step.value === presetStep)
const isScheduleStep = computed(() => step.value === scheduleStep)
const isServiceStep = computed(() => step.value === serviceStep)
const isLastStep = computed(() => isServiceStep.value)
const selectedPresetMeta = computed(() => (
  shopPresets.value.find((item) => item.key === selectedPreset.value) || null
))
const presetCategoryNames = computed(() => {
  const names = []
  for (const cat of selectedPresetMeta.value?.categories || []) {
    if (cat.name && !names.includes(cat.name)) names.push(cat.name)
  }
  for (const svc of registerServices.value) {
    if (svc.category_name && !names.includes(svc.category_name)) names.push(svc.category_name)
  }
  return names
})

const lastBookingHourOptions = computed(() => {
  const open = normalizeShopOpenHour(shopOpenHour.value)
  const slot = normalizeBookingSlotHours(bookingSlotHours.value)
  return Array.from({ length: 23 }, (_, i) => i).filter((h) => h >= open + slot && h <= 22)
})

const stepTitle = computed(() => {
  if (step.value === 1) return 'รหัสสร้างร้าน'
  if (step.value === 2) return 'บัญชีเจ้าของ'
  if (step.value === 3) return 'ข้อมูลร้าน'
  if (isPresetStep.value) return 'ประเภทร้าน'
  if (isServiceStep.value) return 'เพิ่มบริการ'
  if (isScheduleStep.value) return 'เวลา & การจอง'
  return currentUiGroup.value?.title || 'ตั้งค่า UI'
})

const pageTitle = computed(() => {
  const brandTab = uiForm.value.ui_page_title?.trim()
  if (step.value >= 5 && currentUiGroupIndex.value === 0 && brandTab) {
    return brandTab
  }
  return `สมัครร้านค้า — ${stepTitle.value}`
})

const progressPct = computed(() => Math.round((step.value / totalSteps) * 100))

let savedDocumentTitle = ''

function loginPath() {
  return `/${loginSlug.value}/login`
}

function applyShopNameDerived(value) {
  const name = String(value || '').trim()
  if (!slugEdited.value) {
    shopSlug.value = slugifyShopName(name)
  }
  if (!brandEdited.value) {
    const split = splitBrandName(name)
    uiForm.value.ui_brand_main = split.main
    uiForm.value.ui_brand_accent = split.accent
  }
}

function onShopSlugInput(event) {
  const next = slugifyShopName(event.target.value)
  shopSlug.value = next
  slugEdited.value = Boolean(next)
}

function onRegisterPinInput(event) {
  registerPin.value = String(event.target.value || '').replace(/\D/g, '').slice(0, 4)
}

function validateStepPin() {
  if (!/^\d{4}$/.test(registerPin.value)) {
    errorMessage.value = 'กรุณากรอกรหัส 4 หลัก'
    return false
  }
  return true
}

function normalizeRegisterPhoneInput(raw) {
  let digits = String(raw || '').replace(/\D/g, '')
  if (digits.startsWith('66') && digits.length === 11) {
    digits = `0${digits.slice(2)}`
  }
  if (digits.length > 10) {
    digits = digits.slice(-10)
  }
  return digits
}

function onPhoneInput(event) {
  phone.value = normalizeRegisterPhoneInput(event.target.value)
}

function validateStepOwner() {
  if (!name.value.trim()) {
    errorMessage.value = 'กรุณากรอกชื่อ'
    return false
  }
  const ownerPhone = normalizeRegisterPhoneInput(phone.value)
  phone.value = ownerPhone
  if (!/^0\d{9}$/.test(ownerPhone)) {
    errorMessage.value = 'กรุณากรอกเบอร์โทร 10 หลัก (เช่น 0812345678)'
    return false
  }
  return true
}

function validateStepShop() {
  if (!shopName.value.trim()) {
    errorMessage.value = 'กรุณาระบุชื่อร้าน'
    return false
  }
  if (!slugEdited.value) {
    shopSlug.value = slugifyShopName(shopName.value)
  } else {
    shopSlug.value = slugifyShopName(shopSlug.value)
  }
  if (!shopSlug.value) {
    errorMessage.value = 'กรุณาตั้งชื่อร้านที่มีตัวอักษรหรือตัวเลข สำหรับ URL'
    return false
  }
  if (!isCreatableShopSlug(shopSlug.value)) {
    errorMessage.value = 'ชื่อนี้ใช้เป็น URL ไม่ได้ กรุณาเปลี่ยนชื่อร้าน'
    return false
  }
  return true
}

function uiFieldHasValue(key) {
  const val = String(uiForm.value[key] ?? '').trim()
  if (val === 'pending-upload') return true
  return val !== ''
}

function shouldShowRegisterField(field) {
  if (field.hideInRegister) return false
  if (!field.hideWhen) return true
  return !uiFieldHasValue(field.hideWhen)
}

function registerGroupFields(group) {
  if (!group) return []
  return group.fields.filter((field) => shouldShowRegisterField(field))
}

function validatePresetStep() {
  if (!selectedPreset.value || !selectedPresetMeta.value) {
    errorMessage.value = 'กรุณาเลือกประเภทร้าน'
    return false
  }
  return true
}

function flattenPresetServices(preset) {
  const list = []
  for (const cat of preset?.categories || []) {
    for (const svc of cat.services || []) {
      list.push({
        option_name: svc.option_name,
        description: svc.description || null,
        price: Number(svc.price) || 0,
        duration_min: Number(svc.duration_min) || 0,
        is_active: true,
        is_required: false,
        category_name: cat.name,
      })
    }
  }
  return list
}

function presetServiceCount(preset) {
  return flattenPresetServices(preset).length
}

function selectPreset(key) {
  const preset = shopPresets.value.find((item) => item.key === key)
  if (!preset) return
  selectedPreset.value = preset.key
  registerServices.value = flattenPresetServices(preset)
  if (preset.tagline) {
    uiForm.value.ui_tagline = preset.tagline
  }
  serviceDraft.value.category_name = preset.categories?.[0]?.name || ''
  errorMessage.value = ''
}

function validateServiceStep() {
  if (registerServices.value.length >= 1) return true
  errorMessage.value = 'กรุณาเพิ่มบริการอย่างน้อย 1 รายการ'
  return false
}

function resetServiceDraft() {
  serviceDraft.value = {
    option_name: '',
    description: '',
    price: 0,
    duration_min: 60,
    category_name: presetCategoryNames.value[0] || '',
  }
}

function addRegisterService() {
  const name = String(serviceDraft.value.option_name || '').trim()
  if (!name) {
    errorMessage.value = 'กรุณากรอกชื่อบริการ'
    return
  }

  const price = Number(serviceDraft.value.price)
  const durationMin = Number(serviceDraft.value.duration_min)
  if (!Number.isFinite(price) || price < 0) {
    errorMessage.value = 'ราคาไม่ถูกต้อง'
    return
  }
  if (!Number.isFinite(durationMin) || durationMin < 0) {
    errorMessage.value = 'ระยะเวลา (นาที) ต้องไม่ติดลบ'
    return
  }

  registerServices.value.push({
    option_name: name,
    description: String(serviceDraft.value.description || '').trim() || null,
    price,
    duration_min: durationMin,
    is_active: true,
    is_required: false,
    category_name: String(serviceDraft.value.category_name || '').trim(),
  })
  resetServiceDraft()
  errorMessage.value = ''
}

function removeRegisterService(index) {
  registerServices.value.splice(index, 1)
}

function formatServicePrice(value) {
  return Number(value || 0).toLocaleString('th-TH')
}

function validateScheduleStep() {
  shopOpenHour.value = normalizeShopOpenHour(shopOpenHour.value)
  bookingSlotHours.value = normalizeBookingSlotHours(bookingSlotHours.value)
  shopLastBookingHour.value = normalizeShopLastBookingHour(
    shopLastBookingHour.value,
    shopOpenHour.value,
    bookingSlotHours.value,
  )

  if (!Number.isInteger(advanceDays.value) || advanceDays.value < 1 || advanceDays.value > 365) {
    errorMessage.value = 'จำนวนวันจองล่วงหน้าต้องอยู่ระหว่าง 1-365'
    return false
  }
  return true
}

async function saveRegisterScheduleSettings() {
  await api.patch('/api/admin/settings/booking-slot-hours', { slot_hours: bookingSlotHours.value })
  await api.patch('/api/admin/settings/shop-hours', {
    open_hour: shopOpenHour.value,
    last_booking_hour: shopLastBookingHour.value,
  })
  await api.patch('/api/admin/settings/advance-days', { advance_days: advanceDays.value })
}

function validateUiGroup(group) {
  if (!group) return true
  for (const field of registerGroupFields(group)) {
    if (field.optional) continue
    const val = String(uiForm.value[field.key] ?? '').trim()
    const hasPendingUpload =
      (field.uploadKind === 'logo' && pendingLogoFile.value)
      || (field.uploadKind === 'hero' && pendingHeroFile.value)
      || (field.uploadKind === 'kshop_qr' && pendingKshopFile.value)
    if (!val && !hasPendingUpload) {
      errorMessage.value = `กรุณากรอก "${field.label}" ให้ครบ`
      return false
    }
  }
  return true
}

function validateAllUi() {
  for (const group of uiFieldGroups) {
    if (!validateUiGroup(group)) return false
  }
  return true
}

async function verifyRegisterPinStep() {
  errorMessage.value = ''
  if (!validateStepPin()) return false
  submitting.value = true
  try {
    await api.post('/api/auth/verify-register-pin', { pin: registerPin.value })
    pinVerified.value = true
    return true
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'รหัสไม่ถูกต้อง'
    return false
  } finally {
    submitting.value = false
  }
}

function ownerBlockedFromRegisterShop() {
  if (auth.isSuperAdmin) {
    return 'บัญชีแอดมินหลักไม่สามารถสมัครร้านผ่านหน้านี้ได้'
  }
  if ((auth.managedShopSlugs || []).length > 0) {
    return 'บัญชีนี้เคยเป็นแอดมินสาขาแล้ว ไม่สามารถสมัครร้านใหม่ได้ · เข้าแอดมินร้านเดิมแทน'
  }
  return ''
}

async function goStepOwner() {
  errorMessage.value = ''
  if (!validateStepOwner()) return

  submitting.value = true
  try {
    const { data } = await api.post('/api/auth/phone-login', {
      name: name.value.trim(),
      phone: phone.value.trim(),
    })
    auth.setToken(data.token)
    await auth.fetchMe()

    const blocked = ownerBlockedFromRegisterShop()
    if (blocked) {
      errorMessage.value = blocked
      auth.logout()
      return
    }

    uiForm.value = {
      ...UI_FORM_DEFAULTS,
      ui_bank_account_name: '',
      ui_bank_account_no: '',
      ui_page_title: '',
    }
    slugEdited.value = false
    brandEdited.value = false
    shopName.value = name.value.trim()
    applyShopNameDerived(shopName.value)
    step.value = 3
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'เข้าสู่ระบบไม่สำเร็จ — ตรวจชื่อและเบอร์ให้ตรงบัญชีเดิม'
  } finally {
    submitting.value = false
  }
}

async function goNext() {
  errorMessage.value = ''

  if (step.value === 1) {
    if (await verifyRegisterPinStep()) step.value = 2
    return
  }

  if (step.value === 2) {
    await goStepOwner()
    return
  }

  if (step.value === 3) {
    if (!validateStepShop()) return
    if (!uiForm.value.ui_page_title?.trim()) {
      uiForm.value.ui_page_title = shopName.value.trim()
    }
    step.value = presetStep
    return
  }

  if (isPresetStep.value) {
    if (!validatePresetStep()) return
    step.value += 1
    return
  }

  if (isServiceStep.value) {
    if (!validateServiceStep()) return
    await submitRegister()
    return
  }

  if (isScheduleStep.value) {
    if (!validateScheduleStep()) return
    step.value += 1
    return
  }

  if (currentUiGroup.value) {
    if (!validateUiGroup(currentUiGroup.value)) return
    step.value += 1
    return
  }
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
  if (!file || !kind) return

  uiImageUploading.value = kind
  errorMessage.value = ''
  try {
    const maxWidth = kind === 'logo' ? 800 : kind === 'kshop_qr' ? 1200 : 1920
    const { base64, mime } = await compressImage(file, { maxWidth, quality: 0.85 })
    if (kind === 'logo') {
      pendingLogoFile.value = { base64, mime }
      uiForm.value.ui_logo_url = 'pending-upload'
    } else if (kind === 'kshop_qr') {
      pendingKshopFile.value = { base64, mime }
      uiForm.value.ui_kshop_qr_url = 'pending-upload'
    } else {
      pendingHeroFile.value = { base64, mime }
      uiForm.value.ui_hero_image_url = 'pending-upload'
    }
  } catch (err) {
    errorMessage.value = err?.message || 'อ่านไฟล์รูปไม่สำเร็จ'
  } finally {
    uiImageUploading.value = ''
  }
}

async function uploadPendingImages(targetSlug) {
  const prevSlug = localStorage.getItem('shopSlug')
  localStorage.setItem('shopSlug', targetSlug)
  try {
    for (const kind of ['logo', 'hero', 'kshop_qr']) {
      const pending = kind === 'logo'
        ? pendingLogoFile.value
        : kind === 'hero'
          ? pendingHeroFile.value
          : pendingKshopFile.value
      if (!pending) continue
      const { data } = await api.post('/api/admin/settings/ui/upload', {
        kind,
        image_data: pending.base64,
        image_mime: pending.mime,
      })
      if (data.settings) {
        uiForm.value = { ...uiForm.value, ...data.settings }
      }
    }
  } finally {
    if (prevSlug) localStorage.setItem('shopSlug', prevSlug)
    else localStorage.removeItem('shopSlug')
  }
}

async function submitRegister() {
  if (!validateStepShop() || !validatePresetStep() || !validateAllUi() || !validateScheduleStep() || !validateServiceStep()) return
  if (!pinVerified.value || !/^\d{4}$/.test(registerPin.value)) {
    errorMessage.value = 'กรุณายืนยันรหัสสร้างร้านใหม่'
    step.value = 1
    return
  }

  submitting.value = true
  try {
    const payloadUi = { ...uiForm.value }
    if (payloadUi.ui_logo_url === 'pending-upload') payloadUi.ui_logo_url = ''
    if (payloadUi.ui_hero_image_url === 'pending-upload') payloadUi.ui_hero_image_url = ''
    if (payloadUi.ui_kshop_qr_url === 'pending-upload') payloadUi.ui_kshop_qr_url = ''

    if (!payloadUi.ui_page_title?.trim()) {
      payloadUi.ui_page_title = shopName.value.trim() || payloadUi.ui_brand_main?.trim() || 'Nail Thuean'
    }

    const { data } = await api.post('/api/auth/register-shop', {
      shop_slug: shopSlug.value.trim().toLowerCase(),
      shop_name: shopName.value.trim(),
      register_pin: registerPin.value,
      preset: selectedPreset.value,
      services: registerServices.value,
      ui: payloadUi,
    })

    if (data.token) auth.setToken(data.token)
    if (data.user) auth.user = data.user

    localStorage.setItem('shopSlug', data.shop.slug)
    await shopStore.loadShop(data.shop.slug).catch(() => null)

    if (pendingLogoFile.value || pendingHeroFile.value || pendingKshopFile.value) {
      await uploadPendingImages(data.shop.slug)
    }

    await saveRegisterScheduleSettings()

    router.replace(`/${data.shop.slug}/admin`)
  } catch (error) {
    const fields = error?.response?.data?.fields
    if (fields?.length) {
      const labelByKey = Object.fromEntries(
        uiFieldGroups.flatMap((group) => group.fields.map((field) => [field.key, field.label])),
      )
      const labels = fields.map((key) => labelByKey[key] || key)
      errorMessage.value = `กรุณากรอกให้ครบ: ${labels.join(', ')}`
    } else {
      errorMessage.value = error?.response?.data?.error || 'สมัครร้านไม่สำเร็จ'
    }
  } finally {
    submitting.value = false
  }
}

function goBack() {
  errorMessage.value = ''
  if (step.value > 1) {
    step.value -= 1
    return
  }
  router.push(loginPath())
}

function onUiFieldInput(field) {
  if (field.key === 'ui_brand_main' || field.key === 'ui_brand_accent') {
    brandEdited.value = true
  }
}

watch(shopName, (value) => {
  applyShopNameDerived(value)
})

watch([shopOpenHour, bookingSlotHours], () => {
  const open = normalizeShopOpenHour(shopOpenHour.value)
  const slot = normalizeBookingSlotHours(bookingSlotHours.value)
  const minLast = open + slot
  if (shopLastBookingHour.value < minLast) {
    shopLastBookingHour.value = minLast
  } else if (shopLastBookingHour.value > 22) {
    shopLastBookingHour.value = 22
  }
})

watch(pageTitle, (title) => {
  document.title = title
})

onMounted(async () => {
  savedDocumentTitle = document.title
  document.title = pageTitle.value
  await mountViewportBindings()

  try {
    const { data } = await api.get('/api/auth/register-shop/config')
    registerEnabled.value = Boolean(data?.enabled)
    shopPresets.value = Array.isArray(data?.presets) ? data.presets : []
    if (!registerEnabled.value) {
      errorMessage.value = 'ยังไม่เปิดรับสมัครร้าน กรุณาติดต่อผู้ดูแลระบบ'
    }
  } catch {
    registerEnabled.value = false
    errorMessage.value = 'โหลดสถานะสมัครร้านไม่สำเร็จ'
  }

  if (auth.token && !auth.user) {
    try {
      await auth.fetchMe()
    } catch {
      auth.logout()
    }
  }
  if (auth.isLoggedIn && auth.isAdmin && (auth.managedShopSlugs?.length || auth.isSuperAdmin)) {
    router.replace(`/${auth.primaryAdminShopSlug || loginSlug.value}/admin`)
  }
})

onUnmounted(() => {
  document.title = savedDocumentTitle || 'Nail Thuean'
})
</script>

<template>
  <main
    ref="registerPageRef"
    class="register-page app-page app-page--standalone"
    :class="{
      'register-page--in-app': inAppBrowser,
      'register-page--keyboard': keyboardOpen,
    }"
  >
    <section class="card register-card">
      <header v-if="inAppBrowser" class="register-in-app-head">
        <button type="button" aria-label="กลับ" class="register-back register-back--inline" @click="goBack">
          <i class="ti ti-arrow-left" aria-hidden="true"></i>
        </button>
        <div class="register-in-app-head-text">
          <h1>สมัครร้านค้า</h1>
          <p>{{ stepTitle }} · ขั้นที่ {{ step }}/{{ totalSteps }}</p>
        </div>
      </header>

      <div v-else class="register-hero">
        <img :src="defaultShopImage" alt="" class="register-hero-img" />
        <div class="register-hero-overlay">
          <button type="button" aria-label="กลับ" class="register-back" @click="goBack">
            <i class="ti ti-arrow-left" aria-hidden="true"></i>
          </button>
          <div class="register-hero-text">
            <span class="register-hero-badge">
              <i class="ti ti-building-store" aria-hidden="true"></i>
              เปิดร้านใหม่
            </span>
            <h1>สมัครร้านค้า</h1>
            <p>{{ stepTitle }}</p>
          </div>
        </div>
      </div>

      <div class="register-body" @focusin="scrollFieldIntoView">
        <div class="register-progress-wrap">
          <div class="register-progress-track" aria-hidden="true">
            <div class="register-progress-fill" :style="{ width: `${progressPct}%` }"></div>
          </div>
          <p class="register-progress-label">ขั้นที่ {{ step }} / {{ totalSteps }}</p>
        </div>

        <p v-if="errorMessage" class="alert-banner error register-alert">{{ errorMessage }}</p>

        <!-- Step 1: PIN -->
        <div v-if="step === 1" class="register-panel">
          <div class="register-panel-head">
            <h2>รหัสสร้างร้าน</h2>
            <p class="muted">กรอกรหัส 4 หลักจากผู้ดูแลระบบ</p>
          </div>

          <label class="field register-pin-field">
            <i class="ti ti-lock field-icon" aria-hidden="true"></i>
            <input
              :value="registerPin"
              type="text"
              inputmode="numeric"
              maxlength="4"
              pattern="\d{4}"
              class="register-pin-input"
              placeholder="••••"
              autocomplete="off"
              :disabled="!registerEnabled"
              @input="onRegisterPinInput"
            />
          </label>

          <p class="register-note">
            <i class="ti ti-shield-lock" aria-hidden="true"></i>
            รหัสนี้ได้จากแอดมินหลัก — ใช้ครั้งเดียวต่อการสมัคร
          </p>

          <button
            type="button"
            class="btn primary register-cta"
            :disabled="submitting || !registerEnabled"
            @click="goNext"
          >
            {{ submitting ? 'กำลังตรวจสอบ...' : 'ถัดไป' }}
            <i v-if="!submitting" class="ti ti-arrow-right" aria-hidden="true"></i>
          </button>
        </div>

        <!-- Step 2: Owner -->
        <div v-else-if="step === 2" class="register-panel">
          <div class="register-panel-head">
            <h2>ข้อมูลเจ้าของร้าน</h2>
            <p class="muted">ล็อกอินด้วยชื่อ+เบอร์ (บัญชีลูกค้าเดิมใช้ได้) ถ้ายังไม่เคยเป็นแอดมินสาขาใด · เบอร์ใหม่จะสร้างบัญชีให้</p>
          </div>

          <div class="register-fields">
            <label class="field">
              <i class="ti ti-user field-icon" aria-hidden="true"></i>
              <input v-model="name" type="text" placeholder="ไอดี Login" />
            </label>
            <label class="field">
              <i class="ti ti-phone field-icon" aria-hidden="true"></i>
              <input
                :value="phone"
                type="tel"
                inputmode="numeric"
                maxlength="10"
                pattern="0[0-9]{9}"
                placeholder="0812345678"
                autocomplete="tel"
                @input="onPhoneInput"
              />
            </label>
          </div>

          <p class="register-note">
            <i class="ti ti-shield-lock" aria-hidden="true"></i>
            เบอร์ต้องครบ 10 หลัก · ใช้ชื่อผู้จองเดิมถ้าเคยล็อกอินจองคิวแล้ว
          </p>

          <button type="button" class="btn primary register-cta" :disabled="submitting" @click="goNext">
            {{ submitting ? 'กำลังดำเนินการ...' : 'ถัดไป' }}
            <i v-if="!submitting" class="ti ti-arrow-right" aria-hidden="true"></i>
          </button>
        </div>

        <!-- Step 3: Shop meta -->
        <div v-else-if="step === 3" class="register-panel">
          <div class="register-panel-head">
            <h2>ข้อมูลร้าน</h2>
            <p class="muted">ตั้งชื่อร้าน ระบบจะสร้าง URL ให้เอง และตัดช่องว่างกับอักขระพิเศษ</p>
          </div>

          <div class="register-meta-card">
            <label class="register-meta-field">
              <span>ชื่อร้าน</span>
              <input v-model="shopName" type="text" class="input" placeholder="ชื่อร้าน" />
            </label>
            <label class="register-meta-field">
              <span>URL ร้าน (slug)</span>
              <div class="register-slug-row">
                <span class="register-slug-prefix">/</span>
                <input
                  :value="shopSlug"
                  type="text"
                  class="input register-slug-input"
                  placeholder="จากชื่อร้าน"
                  @input="onShopSlugInput"
                />
                <span class="register-slug-suffix">/bookings</span>
              </div>
            </label>
          </div>
          <p class="register-note">
            <i class="ti ti-link" aria-hidden="true"></i>
            URL สร้างจากชื่อร้านให้อัตโนมัติ ช่องว่างกลายเป็น - อักขระพิเศษถูกตัดออก ตัวอักษรไทยใช้ได้
          </p>

          <button type="button" class="btn primary register-cta" :disabled="submitting" @click="goNext">
            ถัดไป
            <i class="ti ti-arrow-right" aria-hidden="true"></i>
          </button>
        </div>

        <!-- Step 4: Shop type preset -->
        <div v-else-if="isPresetStep" class="register-panel">
          <div class="register-panel-head">
            <h2>ประเภทร้าน</h2>
            <p class="muted">เลือกแบบที่ใกล้ร้านคุณ ระบบจะใส่บริการเบื้องต้นให้ แล้วตั้งค่าอื่นตามค่าเริ่มต้นของร้านใหม่</p>
          </div>

          <p v-if="!shopPresets.length" class="register-note">
            <i class="ti ti-alert-circle" aria-hidden="true"></i>
            โหลดเทมเพลตร้านไม่สำเร็จ กรุณารีเฟรชหน้านี้
          </p>
          <div v-else class="register-preset-list" role="listbox" aria-label="ประเภทร้าน">
            <button
              v-for="preset in shopPresets"
              :key="preset.key"
              type="button"
              class="register-preset-btn"
              :class="{ 'is-selected': selectedPreset === preset.key }"
              role="option"
              :aria-selected="selectedPreset === preset.key"
              @click="selectPreset(preset.key)"
            >
              <span class="register-group-icon" aria-hidden="true">
                <i class="ti" :class="preset.icon || 'ti-building-store'"></i>
              </span>
              <span class="register-preset-copy">
                <strong>{{ preset.label }}</strong>
                <span>{{ preset.hint }}</span>
                <span class="register-preset-count">{{ presetServiceCount(preset) }} บริการตั้งต้น</span>
              </span>
              <i
                class="ti register-preset-check"
                :class="selectedPreset === preset.key ? 'ti-circle-check-filled' : 'ti-circle'"
                aria-hidden="true"
              ></i>
            </button>
          </div>

          <p class="register-note">
            <i class="ti ti-info-circle" aria-hidden="true"></i>
            ฟังก์ชัน เวลาเปิดร้าน และมัดจำ ยังใช้ค่าที่ระบบตั้งไว้สำหรับร้านใหม่ ปรับได้ในขั้นถัดไปและในแอดมิน
          </p>

          <button
            type="button"
            class="btn primary register-cta"
            :disabled="submitting || !selectedPreset"
            @click="goNext"
          >
            ถัดไป
            <i class="ti ti-arrow-right" aria-hidden="true"></i>
          </button>
        </div>

        <!-- Steps 5–6: UI groups -->
        <div v-else-if="currentUiGroup" class="register-panel">
          <div class="register-panel-head register-panel-head--group">
            <span class="register-group-icon">
              <i class="ti" :class="groupIcons[currentUiGroup.title] || 'ti-settings'" aria-hidden="true"></i>
            </span>
            <div>
              <h2>{{ currentUiGroup.title }}</h2>
              <p v-if="currentUiGroup.hint" class="muted">{{ currentUiGroup.hint }}</p>
            </div>
          </div>

          <div class="register-ui-fields">
            <label v-for="field in registerGroupFields(currentUiGroup)" :key="field.key" class="register-ui-field">
              <span class="register-ui-label">{{ field.label }}</span>

              <div v-if="field.uploadKind" class="register-upload-row">
                <input
                  v-model="uiForm[field.key]"
                  type="text"
                  class="input"
                  :placeholder="field.placeholder || 'URL รูป (ไม่บังคับ)'"
                />
                <button
                  type="button"
                  class="btn register-upload-btn"
                  :disabled="Boolean(uiImageUploading)"
                  @click="triggerUiImageUpload(field.uploadKind)"
                >
                  <i class="ti ti-upload" aria-hidden="true"></i>
                  {{ uiImageUploading === field.uploadKind ? '...' : 'อัปโหลด' }}
                </button>
              </div>

              <textarea
                v-else-if="field.multiline"
                v-model="uiForm[field.key]"
                class="input register-textarea"
                :rows="field.rows || 3"
                :placeholder="field.placeholder || ''"
              />

              <div v-else-if="field.type === 'color'" class="register-color-row">
                <input v-model="uiForm[field.key]" type="color" class="register-color-picker" />
                <input v-model="uiForm[field.key]" type="text" class="input" />
              </div>

              <input
                v-else
                v-model="uiForm[field.key]"
                :type="field.type || 'text'"
                class="input"
                :placeholder="field.placeholder || ''"
                @input="onUiFieldInput(field)"
              />

              <p
                v-if="field.uploadKind && uiForm[field.key] === 'pending-upload'"
                class="register-upload-ok"
              >
                <i class="ti ti-check" aria-hidden="true"></i>
                เลือกรูปแล้ว — จะอัปโหลดเมื่อสมัครร้าน
              </p>
              <p
                v-if="(field.key === 'ui_logo_url' || field.key === 'ui_hero_image_url' || field.key === 'ui_kshop_qr_url') && imageUrlHint(uiForm[field.key])"
                class="register-url-warn"
              >
                {{ imageUrlHint(uiForm[field.key]) }}
              </p>
            </label>
          </div>

          <input
            ref="uiImageFileInput"
            type="file"
            accept="image/*"
            class="ui-image-file-input"
            @change="onUiImageSelected"
          />

          <button type="button" class="btn primary register-cta" :disabled="submitting" @click="goNext">
            ถัดไป
            <i class="ti ti-arrow-right" aria-hidden="true"></i>
          </button>
        </div>

        <!-- Step 6: Schedule -->
        <div v-else-if="isScheduleStep" class="register-panel">
          <div class="register-panel-head register-panel-head--group">
            <span class="register-group-icon">
              <i class="ti ti-clock" aria-hidden="true"></i>
            </span>
            <div>
              <h2>เวลา & การจอง</h2>
              <p class="muted">ตั้งเวลาเปิด-ปิดร้าน ความยาวคิว และระยะเวลาที่ลูกค้าจองล่วงหน้าได้</p>
            </div>
          </div>

          <div class="register-meta-card register-schedule-form">
            <label class="register-meta-field">
              <span>เวลาเปิดร้าน</span>
              <select v-model.number="shopOpenHour" class="input">
                <option v-for="h in openHourOptions" :key="`open-${h}`" :value="h">
                  {{ formatHmLabel(h, 0) }}
                </option>
              </select>
            </label>
            <label class="register-meta-field">
              <span>จองสุดท้ายได้ถึง</span>
              <select v-model.number="shopLastBookingHour" class="input">
                <option v-for="h in lastBookingHourOptions" :key="`last-${h}`" :value="h">
                  {{ formatLastBookingOptionLabel(h, bookingSlotHours) }}
                </option>
              </select>
            </label>
            <label class="register-meta-field">
              <span>ความยาวคิว (ชม.)</span>
              <select v-model.number="bookingSlotHours" class="input">
                <option v-for="h in slotHourOptions" :key="`slot-${h}`" :value="h">
                  {{ h }} ชั่วโมง
                </option>
              </select>
            </label>
            <label class="register-meta-field">
              <span>จองล่วงหน้าได้ (วัน)</span>
              <input
                v-model.number="advanceDays"
                type="number"
                min="1"
                max="365"
                step="1"
                class="input"
              />
            </label>
          </div>

          <div class="register-schedule-preview">
            <i class="ti ti-clock" aria-hidden="true"></i>
            <span>
              ลูกค้าจองได้
              <strong>{{ formatHmLabel(shopOpenHour, 0) }} – {{ formatHmLabel(shopLastBookingHour, 0) }}</strong>
              (ปิดรับ {{ formatHmLabel(shopLastBookingHour + bookingSlotHours, 0) }})
              · คิวละ {{ bookingSlotHours }} ชม.
              · ล่วงหน้า {{ advanceDays }} วัน
            </span>
          </div>

          <button type="button" class="btn primary register-cta" :disabled="submitting" @click="goNext">
            ถัดไป
            <i class="ti ti-arrow-right" aria-hidden="true"></i>
          </button>
        </div>

        <!-- Step 7: Services -->
        <div v-else-if="isServiceStep" class="register-panel">
          <div class="register-panel-head register-panel-head--group">
            <span class="register-group-icon">
              <i class="ti ti-list-check" aria-hidden="true"></i>
            </span>
            <div>
              <h2>เพิ่มบริการ</h2>
              <p class="muted">
                <template v-if="selectedPresetMeta">
                  เทมเพลต {{ selectedPresetMeta.label }} ใส่บริการเบื้องต้นไว้แล้ว ปรับราคาหรือลบได้
                </template>
                <template v-else>เพิ่มอย่างน้อย 1 บริการที่ลูกค้าจะเลือกจองได้</template>
              </p>
            </div>
          </div>

          <div v-if="registerServices.length" class="register-service-list">
            <div
              v-for="(item, index) in registerServices"
              :key="`${item.option_name}-${index}`"
              class="register-service-item"
            >
              <div>
                <strong>{{ item.option_name }}</strong>
                <p class="register-service-meta muted">
                  <template v-if="item.category_name">{{ item.category_name }} · </template>
                  {{ formatServicePrice(item.price) }} บาท
                  <template v-if="Number(item.duration_min) > 0"> · {{ item.duration_min }} นาที</template>
                </p>
              </div>
              <button
                type="button"
                class="register-service-remove"
                aria-label="ลบบริการ"
                @click="removeRegisterService(index)"
              >
                <i class="ti ti-trash" aria-hidden="true"></i>
              </button>
            </div>
          </div>

          <div class="register-meta-card register-service-form">
            <label v-if="presetCategoryNames.length" class="register-meta-field">
              <span>หมวด</span>
              <select v-model="serviceDraft.category_name" class="input">
                <option v-for="catName in presetCategoryNames" :key="catName" :value="catName">
                  {{ catName }}
                </option>
              </select>
            </label>
            <label class="register-meta-field">
              <span>ชื่อบริการ *</span>
              <input
                v-model="serviceDraft.option_name"
                type="text"
                class="input"
                placeholder="เช่น ทาสีเจลมือ"
              />
            </label>
            <label class="register-meta-field">
              <span>รายละเอียด</span>
              <input
                v-model="serviceDraft.description"
                type="text"
                class="input"
                placeholder="คำอธิบายสั้นๆ (ไม่บังคับ)"
              />
            </label>
            <div class="register-service-row">
              <label class="register-meta-field">
                <span>ราคา (บาท)</span>
                <input
                  v-model.number="serviceDraft.price"
                  type="number"
                  min="0"
                  step="1"
                  class="input"
                />
              </label>
              <label class="register-meta-field">
                <span>ระยะเวลา (นาที)</span>
                <input
                  v-model.number="serviceDraft.duration_min"
                  type="number"
                  min="0"
                  step="1"
                  class="input"
                />
              </label>
            </div>
            <button type="button" class="btn register-add-service-btn" @click="addRegisterService">
              <i class="ti ti-plus" aria-hidden="true"></i>
              เพิ่มบริการ
            </button>
          </div>

          <p class="register-note">
            <i class="ti ti-info-circle" aria-hidden="true"></i>
            บริการจะแสดงให้ลูกค้าเลือกจองทุกวัน · แก้ไขเพิ่มเติมได้ในแอดมินภายหลัง
          </p>

          <button type="button" class="btn primary register-cta" :disabled="submitting" @click="goNext">
            {{ submitting ? 'กำลังสร้างร้าน...' : 'สมัครร้านและเข้าแอดมิน' }}
            <i v-if="!submitting" class="ti ti-sparkles" aria-hidden="true"></i>
          </button>
        </div>
      </div>
    </section>
  </main>
</template>

<style scoped>
.register-page {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  height: auto !important;
  min-height: 100dvh;
  max-height: none;
  overflow: visible;
  padding: max(var(--space-4), env(safe-area-inset-top, 0px)) var(--page-padding-x)
    max(var(--space-8), env(safe-area-inset-bottom, 0px));
  padding-bottom: max(
    var(--space-8),
    env(safe-area-inset-bottom, 0px),
    var(--page-keyboard-gap, 0px)
  );
  box-sizing: border-box;
}

.register-card {
  width: 100%;
  max-width: 440px;
  padding: 0;
  display: flex;
  flex-direction: column;
  max-height: calc(
    100dvh - var(--space-4) - var(--space-8) - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)
  );
  overflow: hidden;
  border-radius: var(--radius-login);
  box-shadow: var(--shadow-card);
  border: 1px solid var(--color-border);
}

.register-page--keyboard .register-card {
  max-height: none;
  overflow: visible;
}

.register-page--keyboard .register-body {
  overflow: visible;
  flex: none;
}

.register-page--keyboard .register-hero {
  display: none;
}

.register-page--keyboard .register-card {
  flex-shrink: 0;
}

.register-page--in-app {
  padding-top: max(var(--space-3), env(safe-area-inset-top, 0px));
}

.register-page--in-app .register-card {
  max-height: none;
  overflow: visible;
}

.register-page--in-app .register-body {
  overflow: visible;
  flex: none;
}

.register-in-app-head {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-4) var(--space-2);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
}

.register-in-app-head-text {
  flex: 1;
  min-width: 0;
}

.register-in-app-head-text h1 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.25rem;
  font-weight: 600;
  line-height: 1.25;
  color: var(--color-text-primary);
}

.register-in-app-head-text p {
  margin: 4px 0 0;
  font-size: var(--text-caption);
  color: var(--color-text-secondary);
}

.register-back--inline {
  position: static;
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-muted);
  box-shadow: none;
}

.register-page--in-app .register-progress-label {
  text-align: left;
}

.register-hero {
  position: relative;
  aspect-ratio: 16 / 7;
  overflow: hidden;
}

.register-hero-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.register-hero-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  padding: var(--space-4) var(--space-5) var(--space-5);
  background: linear-gradient(
    to top,
    color-mix(in srgb, var(--color-text-primary) 78%, transparent) 0%,
    color-mix(in srgb, var(--color-primary) 22%, transparent) 50%,
    transparent 100%
  );
}

.register-back {
  position: absolute;
  top: var(--space-3);
  left: var(--space-3);
  width: 36px;
  height: 36px;
  border: none;
  border-radius: var(--radius-md);
  background: color-mix(in srgb, #fff 92%, transparent);
  color: var(--color-text-primary);
  display: grid;
  place-items: center;
  cursor: pointer;
  box-shadow: var(--shadow-sm);
  transition: transform var(--transition), background var(--transition);
}

.register-back:active {
  transform: scale(0.96);
}

.register-hero-text {
  color: #fff;
}

.register-hero-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  background: color-mix(in srgb, #fff 18%, transparent);
  border: 1px solid color-mix(in srgb, #fff 28%, transparent);
  margin-bottom: var(--space-2);
}

.register-hero-text h1 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.65rem;
  font-weight: 600;
  line-height: 1.2;
}

.register-hero-text p {
  margin: 6px 0 0;
  font-size: var(--text-caption);
  opacity: 0.92;
}

.register-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: var(--space-4) var(--space-5) var(--space-5);
}

.register-panel {
  display: flex;
  flex-direction: column;
  min-height: min-content;
}

.register-progress-wrap {
  margin-bottom: var(--space-4);
}

.register-progress-track {
  height: 6px;
  border-radius: 999px;
  background: var(--color-border);
  overflow: hidden;
}

.register-progress-fill {
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--color-primary), var(--color-primary-dark));
  transition: width 0.35s ease;
}

.register-progress-label {
  margin: 8px 0 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-secondary);
  text-align: center;
}

.register-alert {
  margin-bottom: var(--space-3);
}

.register-panel-head h2 {
  margin: 0 0 4px;
  font-size: 1.05rem;
  font-weight: 700;
}

.register-panel-head p {
  margin: 0 0 var(--space-4);
  font-size: var(--text-caption);
}

.register-panel-head--group {
  display: flex;
  gap: var(--space-3);
  align-items: flex-start;
}

.register-panel-head--group h2 {
  margin-bottom: 2px;
}

.register-panel-head--group p {
  margin: 0;
}

.register-group-icon {
  width: 44px;
  height: 44px;
  border-radius: var(--radius-lg);
  display: grid;
  place-items: center;
  background: var(--color-primary-light);
  color: var(--color-primary-dark);
  flex-shrink: 0;
  box-shadow: inset 0 1px 0 color-mix(in srgb, #fff 60%, transparent);
}

.register-fields {
  display: grid;
  gap: var(--space-3);
}

.register-pin-field {
  margin-bottom: var(--space-2);
}

.register-pin-input {
  width: 100%;
  border: 0;
  outline: 0;
  font-size: 1.5rem;
  font-weight: 700;
  letter-spacing: 0.45em;
  text-align: center;
  font-family: inherit;
  color: var(--color-text-primary);
  background: transparent;
  min-width: 0;
}

.register-fields .field {
  border-radius: var(--radius-lg);
  padding: var(--space-3) var(--space-4);
  background: var(--color-surface-elevated);
  box-shadow: inset 0 1px 0 color-mix(in srgb, #fff 80%, transparent);
}

.register-fields .field:focus-within {
  border-color: var(--color-primary);
  box-shadow:
    0 0 0 3px color-mix(in srgb, var(--color-primary) 14%, transparent),
    inset 0 1px 0 color-mix(in srgb, #fff 80%, transparent);
}

.register-panel :is(input.input, select.input, textarea.input, textarea.register-textarea) {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: 12px 14px;
  font-size: var(--text-body);
  font-family: inherit;
  line-height: 1.45;
  color: var(--color-text-primary);
  background: var(--color-surface-elevated);
  outline: none;
  min-width: 0;
  transition:
    border-color var(--transition),
    box-shadow var(--transition),
    background var(--transition);
  box-shadow: inset 0 1px 0 color-mix(in srgb, #fff 85%, transparent);
}

.register-panel :is(input.input, textarea.input, textarea.register-textarea)::placeholder {
  color: var(--color-text-muted);
  opacity: 0.9;
}

.register-panel :is(input.input, select.input, textarea.input, textarea.register-textarea):focus {
  border-color: var(--color-primary);
  background: #fff;
  box-shadow:
    0 0 0 3px color-mix(in srgb, var(--color-primary) 14%, transparent),
    inset 0 1px 0 color-mix(in srgb, #fff 85%, transparent);
}

.register-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: var(--space-3) 0;
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-lg);
  background: var(--color-primary-light);
  color: var(--color-text-secondary);
  font-size: var(--text-caption);
  line-height: 1.45;
}

.register-note i {
  flex-shrink: 0;
  margin-top: 2px;
  color: var(--color-primary);
}

.register-cta {
  width: 100%;
  min-height: var(--btn-primary-height);
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: var(--space-4);
  border-radius: var(--radius-lg);
  flex-shrink: 0;
  position: sticky;
  bottom: 0;
  z-index: 2;
  padding-top: var(--space-3);
  padding-bottom: max(var(--space-1), env(safe-area-inset-bottom, 0px));
}

.register-panel .btn.primary.register-cta {
  background: var(--action-fill);
  border-color: var(--action-fill);
  color: #fff;
}

.register-panel .btn.primary.register-cta:hover:not(:disabled) {
  background: var(--color-primary-hover);
  border-color: var(--color-primary-hover);
  color: #fff;
}

.register-panel .btn.primary.register-cta:active:not(:disabled) {
  background: var(--color-primary-dark, var(--color-primary));
  border-color: var(--color-primary-dark, var(--color-primary));
  color: #fff;
}

.register-panel .btn.primary.register-cta:disabled {
  opacity: 0.55;
  color: #fff;
}

.register-meta-card {
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  background: linear-gradient(
    135deg,
    var(--color-primary-light) 0%,
    var(--color-surface-elevated) 100%
  );
  border: 1px solid color-mix(in srgb, var(--color-primary) 18%, var(--color-border));
  display: grid;
  gap: var(--space-4);
  margin-bottom: var(--space-2);
  box-shadow: var(--shadow-sm);
}

.register-meta-field {
  display: grid;
  gap: 6px;
}

.register-meta-field > span {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.register-slug-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface-elevated);
  min-height: calc(var(--touch-min) + 4px);
  box-shadow: inset 0 1px 0 color-mix(in srgb, #fff 85%, transparent);
  transition:
    border-color var(--transition),
    box-shadow var(--transition);
}

.register-slug-row:focus-within {
  border-color: var(--color-primary);
  box-shadow:
    0 0 0 3px color-mix(in srgb, var(--color-primary) 14%, transparent),
    inset 0 1px 0 color-mix(in srgb, #fff 85%, transparent);
}

.register-slug-prefix,
.register-slug-suffix {
  font-size: var(--text-caption);
  color: var(--color-text-muted);
  white-space: nowrap;
}

.register-slug-input {
  border: none !important;
  box-shadow: none !important;
  padding-left: 0;
  padding-right: 0;
  min-width: 0;
}

.register-ui-fields {
  display: grid;
  gap: var(--space-4);
}

.register-ui-field {
  display: grid;
  gap: 8px;
}

.register-ui-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-secondary);
  padding-left: 2px;
}

.register-textarea {
  resize: vertical;
  min-height: 88px;
}

.register-upload-row {
  display: flex;
  gap: var(--space-2);
  align-items: stretch;
}

.register-upload-row .input {
  flex: 1;
  min-width: 0;
}

.register-upload-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  border-radius: var(--radius-lg);
  padding-inline: var(--space-3);
  min-height: calc(var(--touch-min) + 4px);
  border-color: color-mix(in srgb, var(--color-primary) 30%, var(--color-border));
  background: var(--color-primary-light);
  color: var(--color-primary-dark);
  font-weight: 600;
}

.register-upload-btn:hover:not(:disabled) {
  border-color: var(--color-primary);
  background: color-mix(in srgb, var(--color-primary-light) 70%, #fff 30%);
}

.register-color-row {
  display: flex;
  gap: var(--space-2);
  align-items: stretch;
}

.register-color-row .input {
  flex: 1;
}

.register-color-picker {
  width: 48px;
  height: auto;
  min-height: calc(var(--touch-min) + 4px);
  padding: 4px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface-elevated);
  cursor: pointer;
  flex-shrink: 0;
  overflow: hidden;
}

.register-upload-ok {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 12px;
  color: var(--color-primary-dark);
}

.register-url-warn {
  margin: 0;
  font-size: 11px;
  color: var(--color-text-muted);
}

.ui-image-file-input {
  display: none;
}

.register-preset-list {
  display: grid;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
}

.register-preset-btn {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  min-height: var(--touch-min);
  padding: var(--space-3);
  text-align: left;
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
  color: var(--color-text-primary);
  cursor: pointer;
  box-shadow: var(--shadow-sm);
  transition:
    border-color var(--transition),
    background var(--transition),
    box-shadow var(--transition);
}

.register-preset-btn:hover {
  border-color: color-mix(in srgb, var(--color-primary) 40%, var(--color-border));
}

.register-preset-btn:focus-visible {
  outline: none;
  border-color: var(--color-primary);
  box-shadow:
    0 0 0 3px color-mix(in srgb, var(--color-primary) 14%, transparent),
    var(--shadow-sm);
}

.register-preset-btn.is-selected {
  border-color: var(--color-primary);
  background: color-mix(in srgb, var(--color-primary-light) 78%, var(--color-surface-elevated));
  box-shadow:
    0 0 0 3px color-mix(in srgb, var(--color-primary) 14%, transparent),
    var(--shadow-sm);
}

.register-preset-btn .register-group-icon {
  width: 40px;
  height: 40px;
}

.register-preset-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.register-preset-copy strong {
  font-size: 14px;
  font-weight: 700;
}

.register-preset-copy > span {
  font-size: 12px;
  color: var(--color-text-secondary);
}

.register-preset-count {
  font-weight: 600;
  color: var(--color-primary-dark, var(--color-primary));
}

.register-preset-check {
  flex-shrink: 0;
  font-size: 20px;
  color: var(--color-text-muted);
}

.register-preset-btn.is-selected .register-preset-check {
  color: var(--color-primary);
}

.register-service-list {
  display: grid;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
}

.register-service-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
}

.register-service-item strong {
  display: block;
  font-size: 14px;
}

.register-service-meta {
  margin: 4px 0 0;
  font-size: 12px;
}

.register-service-remove {
  width: 36px;
  height: 36px;
  border: none;
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--color-danger, #c0392b) 10%, transparent);
  color: var(--color-danger, #c0392b);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
}

.register-service-form {
  margin-bottom: var(--space-3);
}

.register-service-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-3);
}

.register-add-service-btn {
  width: 100%;
  justify-content: center;
  gap: 6px;
}

.register-schedule-form {
  margin-bottom: var(--space-3);
}

.register-schedule-preview {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: var(--space-3);
  margin-bottom: var(--space-3);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--color-primary-light) 70%, transparent);
  border: 1px solid color-mix(in srgb, var(--color-primary) 16%, var(--color-border));
  font-size: 12px;
  line-height: 1.5;
  color: var(--color-text-secondary);
}

.register-schedule-preview i {
  color: var(--color-primary);
  font-size: 16px;
  margin-top: 2px;
  flex-shrink: 0;
}

.register-schedule-preview strong {
  color: var(--color-text-primary);
}

@media (min-width: 480px) {
  .register-page {
    padding-top: var(--space-6);
  }
}

.register-card { max-width: 560px; margin-block: auto; box-shadow: var(--shadow-lg); }
.register-body { min-width: 0; overflow-wrap: anywhere; }
.register-hero { min-height: 190px; max-height: 220px; flex: none; width: 100%; }
.register-hero-img { position: absolute; object-position: 67% center; }
.register-hero-overlay { background: linear-gradient(0deg,#33081ed9,transparent); }
.register-hero-text h1, .register-in-app-head-text h1 { font-family: var(--font-body); line-height: 1.45; }
.register-back { width: 44px; height: 44px; }
.register-back--inline { position: static; }
@media (max-height: 600px) {
  .register-cta { position: static; }
  .register-page .register-card { max-height: none; overflow: visible; }
  .register-body { overflow: visible; }
}
@media (min-width: 850px) {
  .register-page:not(.register-page--in-app,.register-page--keyboard) .register-card {
    max-width: 1060px;
    display: grid;
    grid-template-columns: 36% minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
  }
  .register-hero { aspect-ratio: auto; max-height: none; min-height: 0; }
  .register-hero-overlay { padding: 32px; }
  .register-body { padding: clamp(24px, 3vw, 42px); }
}
</style>
