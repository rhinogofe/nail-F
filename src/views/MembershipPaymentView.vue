<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import QRCode from 'qrcode'
import generatePayload from 'promptpay-qr'
import api from '../api/axios'
import { useUiSettingsStore } from '../stores/uiSettings'
import { useShopRoute } from '../composables/useShopRoute'
import { resolveUiImageUrl } from '../utils/resolveUiImageUrl'
import { compressImage } from '../utils/compressChatImage'
import { dismissBlockingOverlays, scheduleOverlayCleanup } from '../utils/dismissBlockingOverlays'

const route = useRoute()
const router = useRouter()
const ui = useUiSettingsStore()
const { shopSlug, shopPath } = useShopRoute()

const orderId = computed(() => route.params.orderId)
const showBoughtNotice = computed(() => route.query.bought === '1')
const order = ref(null)
const loading = ref(true)
const errorMessage = ref('')
const qrCodeImage = ref('')
const copyHint = ref('')
const copyOk = ref(false)
const slipUploading = ref(false)
const slipDeleting = ref(false)
const slipError = ref('')
const slipMessage = ref('')
const slipFileInput = ref(null)
const slipImageUrl = ref('')

const bankName = computed(() => ui.get('ui_bank_name', ''))
const bankAccountName = computed(() => ui.get('ui_bank_account_name', ''))
const bankAccountNo = computed(() => ui.get('ui_bank_account_no', ''))
const lineChatUrl = computed(() => ui.get('ui_line_chat_url', 'https://line.me'))
const lineButtonLabel = computed(() => ui.get('ui_line_button_label', 'ส่งสลิปทาง LINE'))
const copyAccountHint = computed(() => ui.get('ui_copy_account_hint', 'แตะเพื่อคัดลอก'))
const promptpayId = computed(() => String(ui.get('ui_promptpay_id', '') || '').replace(/\D/g, ''))
const kshopQrUrl = computed(() => {
  const raw = ui.get('ui_kshop_qr_url', '')
  return raw ? resolveUiImageUrl(raw, shopSlug.value) : ''
})
const slipUploadEnabled = computed(() => {
  const raw = String(ui.get('ui_payment_slip_upload_enabled', '0')).trim().toLowerCase()
  return raw !== '0' && raw !== 'false' && raw !== 'off'
})
const payAmount = computed(() => Number(order.value?.price) || 0)
const canPay = computed(() => order.value?.status === 'pending')
const kindText = computed(() => (
  order.value?.kind === 'credits'
    ? `${Number(order.value.quantity).toLocaleString('th-TH')} เครดิต`
    : `${Number(order.value?.quantity || 0).toLocaleString('th-TH')} ครั้ง`
))

function backToMembership() {
  dismissBlockingOverlays()
  scheduleOverlayCleanup()
  router.push(shopPath('/membership'))
}

async function refreshQr() {
  qrCodeImage.value = ''
  if (!canPay.value || payAmount.value <= 0) return
  if (kshopQrUrl.value) {
    qrCodeImage.value = kshopQrUrl.value
    return
  }
  if (!promptpayId.value) return
  try {
    const payload = generatePayload(promptpayId.value, { amount: payAmount.value })
    qrCodeImage.value = await QRCode.toDataURL(payload, {
      width: 320,
      margin: 2,
      color: { dark: '#2D2424', light: '#FFFFFF' },
    })
  } catch {
    qrCodeImage.value = ''
  }
}

async function loadSlipImage() {
  if (slipImageUrl.value) URL.revokeObjectURL(slipImageUrl.value)
  slipImageUrl.value = ''
  if (!order.value?.slip_filename) return
  try {
    const { data } = await api.get(`/api/membership/orders/${orderId.value}/slip`, { responseType: 'blob' })
    slipImageUrl.value = URL.createObjectURL(data)
  } catch {
    slipImageUrl.value = ''
  }
}

async function loadOrder() {
  loading.value = true
  errorMessage.value = ''
  try {
    await ui.fetch().catch(() => null)
    const { data } = await api.get('/api/membership/mine')
    const found = (data?.memberships || []).find((item) => item.id === orderId.value)
    if (!found) {
      errorMessage.value = 'ไม่พบรายการนี้ หรือยืนยันไปแล้ว'
      order.value = null
      return
    }
    order.value = found
    await refreshQr()
    if (found.slip_filename) await loadSlipImage()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดหน้าชำระไม่สำเร็จ'
  } finally {
    loading.value = false
  }
}

async function copyAccountNo() {
  try {
    await navigator.clipboard.writeText(bankAccountNo.value)
    copyHint.value = ui.get('ui_copy_success', 'คัดลอกแล้ว')
    copyOk.value = true
    setTimeout(() => {
      copyHint.value = ''
      copyOk.value = false
    }, 2000)
  } catch {
    copyHint.value = 'คัดลอกไม่สำเร็จ'
    copyOk.value = false
  }
}

function openLine() {
  const text = encodeURIComponent(
    `ซื้อเมมเบอร์ ${order.value?.package_name || ''} ${payAmount.value} บาท`
  )
  window.open(`${lineChatUrl.value}?text=${text}`, '_blank', 'noopener')
}

async function onSlipSelected(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file || !canPay.value || order.value?.slip_filename) return
  slipUploading.value = true
  slipError.value = ''
  slipMessage.value = ''
  try {
    const { base64, mime } = await compressImage(file, { maxWidth: 1600, quality: 0.85 })
    const { data } = await api.post(`/api/membership/orders/${orderId.value}/slip`, {
      image_data: base64,
      image_mime: mime,
    })
    order.value = {
      ...order.value,
      slip_filename: data?.slip?.slip_filename,
      slip_status: 'pending',
    }
    slipMessage.value = 'อัปโหลดสลิปแล้ว — รอแอดมินตรวจ'
    await loadSlipImage()
  } catch (err) {
    slipError.value = err?.response?.data?.error || 'อัปโหลดสลิปไม่สำเร็จ'
  } finally {
    slipUploading.value = false
  }
}

async function deleteSlip() {
  if (!order.value?.slip_filename || slipDeleting.value) return
  slipDeleting.value = true
  slipError.value = ''
  slipMessage.value = ''
  try {
    const { data } = await api.delete(`/api/membership/orders/${orderId.value}/slip`)
    slipMessage.value = data?.message || 'ลบสลิปแล้ว — อัปโหลดใหม่ได้'
    if (slipImageUrl.value) URL.revokeObjectURL(slipImageUrl.value)
    slipImageUrl.value = ''
    order.value = { ...order.value, slip_filename: null, slip_status: null }
  } catch (err) {
    slipError.value = err?.response?.data?.error || 'ลบสลิปไม่สำเร็จ'
  } finally {
    slipDeleting.value = false
  }
}

onMounted(loadOrder)
onUnmounted(() => {
  if (slipImageUrl.value) URL.revokeObjectURL(slipImageUrl.value)
})
</script>

<template>
  <div class="payment-page app-page app-page--standalone">
    <header class="back-header app-header">
      <div class="back-header-row">
        <button type="button" class="back-btn-icon" aria-label="กลับ" @click="backToMembership">
          <i class="ti ti-arrow-left" aria-hidden="true"></i>
        </button>
        <h1 class="back-title app-page-title">ชำระเมมเบอร์</h1>
      </div>
    </header>

    <main class="payment-content">
      <div v-if="showBoughtNotice && !errorMessage" class="alert-banner success payment-booked-notice">
        <i class="ti ti-circle-check" aria-hidden="true"></i>
        <span>ซื้อแล้ว — กรุณาชำระตามช่องทางของสาขานี้ แล้วรอสาขายืนยัน</span>
      </div>

      <div v-if="loading" class="state-card">
        <i class="ti ti-loader-2 state-card-icon" aria-hidden="true"></i>
        <p class="state-card-title">กำลังโหลดข้อมูลการชำระ</p>
      </div>

      <div v-else-if="errorMessage" class="state-card payment-expired">
        <i class="ti ti-calendar-off state-card-icon" aria-hidden="true"></i>
        <p class="state-card-title">{{ errorMessage }}</p>
        <button type="button" class="btn ghost back-link" @click="backToMembership">กลับหน้าเมมเบอร์</button>
      </div>

      <template v-else-if="order">
        <section class="summary-card">
          <div class="summary-row">
            <span class="summary-label"><i class="ti ti-id" aria-hidden="true"></i> แพ็กเกจ</span>
            <span class="summary-val">{{ order.package_name }}</span>
          </div>
          <div class="summary-row">
            <span class="summary-label"><i class="ti ti-ticket" aria-hidden="true"></i> ได้รับ</span>
            <span class="summary-val">{{ kindText }}</span>
          </div>
          <div class="summary-deposit">
            <span class="deposit-label">ยอดชำระ</span>
            <span class="deposit-amount tabular-nums">{{ payAmount.toLocaleString('th-TH') }} บาท</span>
          </div>
        </section>

        <p v-if="order.status === 'active'" class="alert-banner success payment-booked-notice">
          <i class="ti ti-circle-check" aria-hidden="true"></i>
          <span>สาขายืนยันแล้ว ใช้เมมเบอร์นี้ได้ที่สาขานี้</span>
        </p>

        <template v-if="canPay">
          <p v-if="payAmount <= 0" class="muted">แพ็กนี้ไม่มียอดที่ต้องโอน รอสาขายืนยัน</p>

          <section v-if="qrCodeImage" class="qr-panel">
            <p class="qr-label">สแกนเพื่อชำระเมมเบอร์</p>
            <div class="qr-card">
              <img :src="qrCodeImage" alt="QR ชำระเมมเบอร์" class="qr-image" />
            </div>
          </section>

          <button
            v-if="bankAccountNo"
            type="button"
            class="bank-card"
            :aria-label="`คัดลอกเลขบัญชี ${bankAccountNo}`"
            @click="copyAccountNo"
          >
            <div class="bank-info">
              <p class="bank-name"><i class="ti ti-building-bank" aria-hidden="true"></i> {{ bankName }}</p>
              <p class="bank-detail">ชื่อบัญชี: {{ bankAccountName }}</p>
              <p class="bank-account">เลขบัญชี: {{ bankAccountNo }}</p>
            </div>
            <span class="copy-action" :class="{ 'is-ok': copyHint && copyOk, 'is-fail': copyHint && !copyOk }">
              <i class="ti" :class="copyHint ? (copyOk ? 'ti-check' : 'ti-alert-circle') : 'ti-copy'" aria-hidden="true"></i>
              {{ copyHint || copyAccountHint }}
            </span>
          </button>

          <button type="button" class="btn-line line-cta" @click="openLine">
            <i class="ti ti-brand-line" aria-hidden="true"></i>
            {{ lineButtonLabel }}
          </button>

          <section v-if="slipUploadEnabled" class="slip-upload-panel">
            <p class="slip-upload-label">หรืออัปโหลดสลิปในระบบ</p>
            <img v-if="slipImageUrl" :src="slipImageUrl" alt="สลิปที่ส่งให้แอดมิน" class="slip-submitted-image" />
            <input
              ref="slipFileInput"
              class="slip-file-input"
              type="file"
              accept="image/*"
              @change="onSlipSelected"
            />
            <button
              v-if="!order.slip_filename"
              type="button"
              class="btn primary slip-submit-btn"
              :disabled="slipUploading"
              @click="slipFileInput?.click()"
            >
              {{ slipUploading ? 'กำลังอัปโหลด...' : 'อัปโหลดสลิป' }}
            </button>
            <button
              v-else
              type="button"
              class="btn ghost slip-delete-btn"
              :disabled="slipDeleting"
              @click="deleteSlip"
            >
              {{ slipDeleting ? 'กำลังลบ...' : 'ลบเพื่ออัปโหลดสลิปใหม่' }}
            </button>
            <p v-if="slipMessage" class="slip-success">{{ slipMessage }}</p>
            <p v-if="slipError" class="slip-error">{{ slipError }}</p>
          </section>

          <div class="payment-notice alert-banner warning">
            <i class="ti ti-alert-triangle" aria-hidden="true"></i>
            <span>ชำระตามบัญชีของสาขานี้ เมมเบอร์จะใช้ได้หลังสาขายืนยัน</span>
          </div>
        </template>

        <button type="button" class="btn ghost back-link" @click="backToMembership">กลับหน้าเมมเบอร์</button>
      </template>
    </main>
  </div>
</template>

<style scoped>
.payment-page { padding-bottom: max(var(--space-4), var(--bottom-nav-safe)); }
.back-title { margin: 0; min-width: 0; }
.payment-content { padding: var(--page-padding-x); display: flex; flex-direction: column; gap: var(--space-3); }
.payment-booked-notice { display: flex; align-items: flex-start; gap: var(--space-2); }
.summary-card {
  background: var(--color-surface-elevated);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-card);
  padding: var(--space-4);
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.summary-row { display: flex; justify-content: space-between; align-items: center; gap: var(--space-2); }
.summary-label { color: var(--color-text-secondary); display: inline-flex; align-items: center; gap: var(--space-2); }
.summary-val { font-weight: 500; text-align: right; }
.summary-deposit {
  margin-top: var(--space-2);
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-border);
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
.deposit-label { color: var(--color-text-secondary); }
.deposit-amount { font-size: var(--text-number); font-weight: 700; color: var(--color-primary); }
.qr-panel { text-align: center; }
.qr-label { margin: 0 0 var(--space-2); font-weight: 600; }
.qr-card {
  background: var(--color-surface-elevated);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-card);
  padding: var(--space-5);
  display: grid;
  place-items: center;
}
.qr-image { width: 100%; max-width: 260px; border-radius: var(--radius-md); background: white; padding: var(--space-2); }
.bank-card {
  width: 100%;
  text-align: left;
  background: var(--color-surface-elevated);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-card);
  padding: var(--space-3) var(--space-4);
  cursor: pointer;
  font-family: inherit;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}
.bank-name { margin: 0 0 var(--space-1); font-weight: 600; display: flex; align-items: center; gap: var(--space-2); }
.bank-detail, .bank-account { margin: 0; font-size: var(--text-caption); color: var(--color-text-secondary); }
.copy-action { flex-shrink: 0; font-size: var(--text-label); color: var(--color-primary); display: flex; flex-direction: column; align-items: center; gap: var(--space-1); }
.copy-action.is-ok { color: var(--color-success); }
.copy-action.is-fail { color: var(--color-error); }
.line-cta i { font-size: 22px; }
.slip-upload-panel {
  background: var(--color-surface-elevated);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-card);
  padding: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.slip-upload-label { margin: 0; font-weight: 600; text-align: center; }
.slip-file-input { display: none; }
.slip-upload-actions { display: flex; flex-direction: column; gap: var(--space-2); }
.slip-select-btn, .slip-submit-btn, .slip-delete-btn, .back-link { width: 100%; }
.slip-preview, .slip-submitted-image { width: 100%; max-width: 280px; margin: 0 auto; border-radius: var(--radius-md); border: 1px solid var(--color-border); }
.slip-success { margin: 0; color: var(--color-success); text-align: center; font-size: var(--text-caption); }
.slip-error { margin: 0; color: var(--color-error); text-align: center; font-size: var(--text-caption); }
.payment-notice { display: flex; align-items: flex-start; gap: var(--space-2); }
.muted { color: var(--color-text-muted); }
</style>
