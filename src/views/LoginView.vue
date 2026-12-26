<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { useShopStore } from '../stores/shop'
import { useUiSettingsStore } from '../stores/uiSettings'
import api from '../api/axios'
import SalonCover from '../components/SalonCover.vue'
import { useMobileKeyboardViewport } from '../composables/useMobileKeyboardViewport'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const shopStore = useShopStore()
const ui = useUiSettingsStore()
const name = ref('')
const phone = ref('')
const submitting = ref(false)
const forgotOpen = ref(false)
const forgotPhone = ref('')
const forgotLoading = ref(false)
const forgotNames = ref([])
const forgotMessage = ref('')
const forgotError = ref('')
const errorMessage = ref('')
const registerShopEnabled = ref(false)
const {
  pageRef: loginPageRef,
  inAppBrowser,
  keyboardOpen,
  scrollFieldIntoView,
  mountViewportBindings,
} = useMobileKeyboardViewport()

const shopSlug = computed(() => route.params.shopSlug || shopStore.slug || 'default')
const logoFailed = ref(false)
const displayName = computed(() => {
  const main = ui.brandMain
  const accent = ui.brandAccent
  if (accent) return `${main}${accent}`
  return shopStore.shopName || main
})

const shopExpired = computed(() => Boolean(shopStore.shop?.usage_expired))
const shopExpiryMessage = computed(() => shopStore.error || 'สาขานี้หมดระยะเวลาใช้งานแล้ว กรุณาติดต่อผู้ดูแลระบบ')

function bookingsPath() {
  return `/${shopSlug.value}/bookings`
}

function afterLoginPath() {
  const value = String(route.query.redirect || '')
  const prefix = `/${shopSlug.value}/`
  if (value.startsWith(prefix) && !value.includes('://') && !value.startsWith('//')) return value
  return bookingsPath()
}

function loginPath() {
  return `/${shopSlug.value}/login`
}

function logoutExpired() {
  auth.logout()
  router.replace(loginPath())
}

onMounted(async () => {
  await mountViewportBindings()

  try {
    const { data } = await api.get('/api/auth/register-shop/config')
    registerShopEnabled.value = Boolean(data?.enabled)
  } catch {
    registerShopEnabled.value = false
  }

  const token = route.query.token
  if (typeof token === 'string' && token) {
    auth.setToken(token)
    try {
      await auth.fetchMe()
      router.replace(afterLoginPath())
    } catch {
      router.replace(loginPath())
    }
  }
})

function normalizeLoginPhone(value) {
  return String(value || '').replace(/[^\d+]/g, '').trim()
}

function openForgotNames() {
  forgotOpen.value = true
  forgotError.value = ''
  forgotMessage.value = ''
  forgotNames.value = []
  if (!forgotPhone.value && phone.value) {
    forgotPhone.value = normalizeLoginPhone(phone.value)
  }
}

function closeForgotNames() {
  forgotOpen.value = false
}

function applyForgotName(chosenName) {
  name.value = chosenName
  closeForgotNames()
}

async function lookupNamesByPhone() {
  forgotError.value = ''
  forgotMessage.value = ''
  forgotNames.value = []
  const normalized = normalizeLoginPhone(forgotPhone.value)
  forgotPhone.value = normalized

  if (!normalized) {
    forgotError.value = 'กรุณากรอกเบอร์โทร'
    return
  }

  forgotLoading.value = true
  try {
    const { data } = await api.post('/api/auth/phone-lookup-names', { phone: normalized })
    forgotNames.value = data?.names || []
    forgotMessage.value = data?.message || ''
  } catch (error) {
    forgotError.value = error?.response?.data?.error || 'ค้นหาชื่อไม่สำเร็จ'
  } finally {
    forgotLoading.value = false
  }
}

async function loginWithPhone() {
  errorMessage.value = ''
  const payload = {
    name: name.value.trim(),
    phone: normalizeLoginPhone(phone.value),
  }
  phone.value = payload.phone

  if (!payload.name || !payload.phone) {
    errorMessage.value = 'กรุณากรอกชื่อและเบอร์โทรให้ครบ'
    return
  }

  submitting.value = true
  try {
    const { data } = await api.post('/api/auth/phone-login', payload)
    auth.setToken(data.token)
    await auth.fetchMe()
    router.replace(afterLoginPath())
  } catch (error) {
    errorMessage.value = error?.response?.data?.error || 'เข้าสู่ระบบไม่สำเร็จ'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <main
    ref="loginPageRef"
    class="login-page app-page app-page--standalone"
    :class="{
      'login-page--in-app': inAppBrowser,
      'login-page--keyboard': keyboardOpen,
    }"
  >
    <section class="card login-card login-pretty">
      <div v-if="!inAppBrowser" class="login-hero-wrap">
        <SalonCover :src="ui.heroImageUrl" :alt="`ภาพปก ${displayName}`" class="login-hero-image" />
      </div>
      <div class="login-body">
        <div class="brand-row" :class="{ 'brand-row--in-app': inAppBrowser }">
          <div class="brand-icon">
            <img v-if="ui.logoUrl && !logoFailed" :src="ui.logoUrl" @error="logoFailed = true" :alt="`โลโก้ ${displayName}`" class="brand-logo-image" />
            <i v-else class="ti ti-flower" aria-hidden="true"></i>
          </div>
          <div class="login-brand-copy">
            <h1 class="login-brand-title">
              {{ ui.brandMain }}<span v-if="ui.brandAccent" class="login-brand-accent">{{ ui.brandAccent }}</span>
            </h1>
            <p class="login-tagline">{{ ui.tagline }}</p>
          </div>
        </div>

        <div v-if="shopExpired" class="login-expired" role="alert">
          <p class="alert-banner error">{{ shopExpiryMessage }}</p>
          <div class="login-expired-actions">
            <RouterLink to="/" class="btn primary login-expired-home">กลับไปหน้ารายการร้าน</RouterLink>
            <button
              v-if="auth.isLoggedIn"
              type="button"
              class="btn login-expired-logout"
              @click="logoutExpired"
            >
              ออกจากระบบ
            </button>
          </div>
        </div>
        <form v-else class="login-form" @submit.prevent="loginWithPhone" @focusin="scrollFieldIntoView">
          <h2 class="login-title">เข้าสู่ระบบ</h2>
          <label class="field">
            <i class="ti ti-user field-icon" aria-hidden="true"></i>
            <input
              v-model="name"
              type="text"
              name="name"
              autocomplete="name"
              placeholder="ชื่อผู้จอง"
              aria-label="ชื่อผู้จอง"
            />
          </label>
          <label class="field">
            <i class="ti ti-phone field-icon" aria-hidden="true"></i>
            <input
              v-model="phone"
              type="tel"
              name="tel"
              autocomplete="tel"
              inputmode="numeric"
              maxlength="10"
              placeholder="เบอร์โทร 10 หลัก"
              aria-label="เบอร์โทร"
            />
          </label>
          <p class="login-hint">
            ลูกค้าใหม่ใช้ชื่อและเบอร์โทรได้ทันที หากเคยจองแล้ว ใช้ชื่อและเบอร์เดิม
          </p>
          <button type="button" class="login-forgot-btn" @click="openForgotNames">
            ลืมชื่อผู้จอง?
          </button>
          <div
            v-if="forgotOpen"
            class="login-forgot-panel"
            role="region"
            aria-label="ลืมชื่อผู้จอง"
          >
            <p class="login-forgot-title">ดูชื่อผู้จองจากเบอร์โทร</p>
            <label class="field">
              <i class="ti ti-phone field-icon" aria-hidden="true"></i>
              <input
                v-model="forgotPhone"
                type="tel"
                inputmode="numeric"
                maxlength="10"
                placeholder="เบอร์โทร 10 หลัก"
                aria-label="เบอร์สำหรับค้นหาชื่อผู้จอง"
                @keydown.enter.prevent="lookupNamesByPhone"
              />
            </label>
            <div class="login-forgot-actions">
              <button type="button" class="btn" :disabled="forgotLoading" @click="lookupNamesByPhone">
                {{ forgotLoading ? 'กำลังค้นหา...' : 'แสดงชื่อผู้จอง' }}
              </button>
              <button type="button" class="btn ghost" @click="closeForgotNames">ปิด</button>
            </div>
            <p v-if="forgotError" class="alert-banner error" role="alert">{{ forgotError }}</p>
            <p v-if="forgotMessage" class="login-forgot-msg">{{ forgotMessage }}</p>
            <ul v-if="forgotNames.length" class="login-forgot-names">
              <li v-for="item in forgotNames" :key="item">
                <span>{{ item }}</span>
                <button type="button" class="btn small" @click="applyForgotName(item)">ใช้ชื่อนี้</button>
              </li>
            </ul>
          </div>
          <p v-if="errorMessage" class="alert-banner error" role="alert">{{ errorMessage }}</p>
          <button
            type="submit"
            class="btn primary login-submit"
            :disabled="submitting"
            :aria-busy="submitting"
          >
            {{ submitting ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบด้วยชื่อและเบอร์' }}
          </button>

          <template v-if="registerShopEnabled">
            <div class="login-divider" aria-hidden="true">
              <span>หรือ</span>
            </div>

            <RouterLink :to="`/${shopSlug}/register-shop`" class="login-register-btn">
              <span class="login-register-icon">
                <i class="ti ti-building-store" aria-hidden="true"></i>
              </span>
              <span class="login-register-text">
                <strong>สมัครร้านค้า</strong>
                <small>เปิดร้านใหม่และเริ่มรับจองออนไลน์</small>
              </span>
              <i class="ti ti-chevron-right login-register-arrow" aria-hidden="true"></i>
            </RouterLink>
          </template>

          <p class="login-privacy">ข้อมูลของคุณใช้เพื่อยืนยันตัวตนและติดต่อการจองเท่านั้น</p>
        </form>
      </div>
    </section>
  </main>
</template>

<style scoped>
.login-expired {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  width: 100%;
}

.login-expired-actions {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.login-expired-logout {
  background: transparent;
  border: 1px solid color-mix(in srgb, var(--color-primary) 28%, transparent);
  color: var(--color-primary-dark, var(--color-primary));
}

.login-page {
  /* LINE / in-app browser: อย่า center ใน 100dvh ตายตัว — คีย์บอร์ดเปิดแล้วจะโดนบีบ */
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  height: auto !important;
  min-height: 100dvh;
  max-height: none;
  overflow: visible;
  padding: max(var(--space-4), env(safe-area-inset-top, 0px)) var(--page-padding-x)
    max(var(--space-6), env(safe-area-inset-bottom, 0px));
  padding-bottom: max(
    var(--space-6),
    env(safe-area-inset-bottom, 0px),
    var(--page-keyboard-gap, 0px)
  );
  background: transparent;
  box-sizing: border-box;
}

.login-page--keyboard :deep(.login-hero-wrap),
.login-page--keyboard :deep(.login-divider),
.login-page--keyboard :deep(.login-register-btn),
.login-page--keyboard :deep(.login-privacy),
.login-page--keyboard :deep(.login-hint) {
  display: none;
}

.login-page--keyboard :deep(.brand-row) {
  margin-top: 0;
}

.login-page--keyboard :deep(.brand-icon) {
  width: 48px;
  height: 48px;
}

.login-page--keyboard :deep(.login-brand-title) {
  font-size: 20px;
}

.login-page--keyboard :deep(.login-tagline) {
  display: none;
}

.login-page--keyboard :deep(.login-body) {
  padding-top: var(--space-3);
  gap: var(--space-3);
}

.login-page--keyboard :deep(.login-card) {
  flex-shrink: 0;
}

/* โหมด LINE / IG / FB — ฟอร์มอยู่บนสุด ไม่มีแบนเนอร์ */
.login-page--in-app {
  padding-top: max(var(--space-3), env(safe-area-inset-top, 0px));
}

.login-page--in-app :deep(.login-body) {
  padding: var(--space-4) var(--space-4) var(--space-5);
  gap: var(--space-3);
}

.login-page--in-app :deep(.brand-row--in-app) {
  margin-top: 0;
}

.login-page--in-app :deep(.brand-icon) {
  width: 48px;
  height: 48px;
}

.login-page--in-app :deep(.login-brand-title) {
  font-size: 22px;
}

.login-page--in-app :deep(.login-tagline) {
  font-size: 12px;
  margin-top: 2px;
}

.login-page--in-app :deep(.login-privacy) {
  font-size: 11px;
  line-height: 1.45;
}

.login-page--in-app :deep(.login-register-text small) {
  display: none;
}

.login-divider {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin: var(--space-3) 0 var(--space-2);
  color: var(--color-text-muted);
  font-size: var(--text-caption);
}

.login-divider::before,
.login-divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--color-border);
}

.login-register-btn {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  min-height: var(--touch-min);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
  text-decoration: none;
  color: inherit;
  transition: border-color var(--transition), box-shadow var(--transition), transform var(--transition), background var(--transition);
}

.login-register-btn:hover {
  border-color: color-mix(in srgb, var(--color-primary) 40%, var(--color-border));
  box-shadow: var(--shadow-sm);
  background: var(--color-primary-light);
}

.login-register-btn:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.login-register-btn:active {
  transform: scale(0.99);
}

.login-register-icon {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-md);
  display: grid;
  place-items: center;
  background: var(--color-primary-light);
  color: var(--color-primary-dark);
  flex-shrink: 0;
}

.login-register-icon i {
  font-size: 20px;
}

.login-register-text {
  flex: 1;
  min-width: 0;
  text-align: left;
}

.login-register-text strong {
  display: block;
  font-size: var(--text-body);
  color: var(--color-text-primary);
}

.login-register-text small {
  display: block;
  margin-top: 2px;
  font-size: var(--text-caption);
  color: var(--color-text-secondary);
}

.login-register-arrow {
  color: var(--color-text-muted);
  flex-shrink: 0;
}

.login-forgot-btn {
  align-self: flex-start;
  margin: 0;
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  font-size: var(--text-caption);
  font-weight: 600;
  color: var(--color-primary);
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.login-forgot-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid color-mix(in srgb, var(--color-primary) 22%, var(--color-border));
  background: color-mix(in srgb, var(--color-primary) 5%, var(--color-surface-elevated));
}

.login-forgot-title {
  margin: 0;
  font-size: var(--text-caption);
  font-weight: 600;
  color: var(--color-text-primary);
}

.login-forgot-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.login-forgot-msg {
  margin: 0;
  font-size: var(--text-caption);
  color: var(--color-text-secondary);
}

.login-forgot-names {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.login-forgot-names li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--color-surface-elevated);
  border: 1px solid var(--color-border);
}

.login-forgot-names .btn.small {
  min-height: 36px;
  padding: 0 12px;
  font-size: var(--text-caption);
}

.login-card { max-width: 480px; margin-block: auto; box-shadow: var(--shadow-lg); }
.login-hero-wrap { aspect-ratio: 2.2; }
.login-hero-wrap::after { background: linear-gradient(transparent 65%, #46153333); }
.brand-row { align-items: center; margin-top: 0; }
.brand-icon { color: var(--action-ink); background: var(--color-primary-light); font-size: 30px; width: 54px; height: 54px; }
.login-brand-title { overflow-wrap: anywhere; }
.login-brand-accent, .login-forgot-btn { color: var(--action-ink); }
.login-title { margin: 0; font-size: 18px; }
.login-body, .login-form { grid-template-columns: minmax(0, 1fr); }
.login-form .field { min-height: 50px; }
.login-divider { margin: 2px 0; }
.login-forgot-btn { min-height: 40px; }
.login-hint { line-height: 1.65; }
@media (min-width: 800px) {
  .login-page:not(.login-page--in-app, .login-page--keyboard) .login-card {
    max-width: 980px;
    grid-template-columns: minmax(0, 1fr) minmax(400px, 1.1fr);
    gap: 0;
  }
  .login-hero-wrap { aspect-ratio: auto; }
  .login-hero-image { position: absolute; inset: 0; }
  .login-body { padding: clamp(28px, 3.4vw, 48px); align-self: center; }
  .login-title { font-size: 22px; }
}
</style>
