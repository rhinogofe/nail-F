<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import api from '../api/axios'
import { useAuthStore } from '../stores/auth'
import { useShopStore } from '../stores/shop'
import { apiMediaUrl, resolveUiImageUrl } from '../utils/resolveUiImageUrl'

const router = useRouter()
const auth = useAuthStore()
const shopStore = useShopStore()

const loading = ref(true)
const locating = ref(false)
const errorMessage = ref('')
const notice = ref('')
const query = ref('')
const nearMe = ref(false)
const origin = ref(null)
const shops = ref([])
const branding = ref({ name: 'ค้นหาร้านเล็บ', logo_url: '', hero_url: '' })
const editing = ref(false)
const uploadingKind = ref('')
const provinceFilter = ref('')
const searchCardRef = ref(null)

const heroUrl = computed(() => apiMediaUrl(branding.value.hero_url))
const logoUrl = computed(() => apiMediaUrl(branding.value.logo_url))

const provinces = computed(() => {
  const names = new Set()
  for (const shop of shops.value) {
    const name = String(shop.province || '').trim()
    if (name) names.add(name)
  }
  return [...names].sort((a, b) => a.localeCompare(b, 'th'))
})

const visibleShops = computed(() => {
  const text = query.value.trim().toLowerCase()
  let list = shops.value.filter((shop) => {
    if (provinceFilter.value && shop.province !== provinceFilter.value) return false
    if (!text) return true
    return `${shop.name} ${shop.address} ${shop.province}`.toLowerCase().includes(text)
  })
  if (nearMe.value && origin.value) {
    list = list
      .map((shop) => ({ ...shop, distance_km: distanceKm(origin.value, shop) }))
      .sort((a, b) => {
        if (a.distance_km == null && b.distance_km == null) return a.name.localeCompare(b.name, 'th')
        if (a.distance_km == null) return 1
        if (b.distance_km == null) return -1
        return a.distance_km - b.distance_km
      })
  }
  return list
})

const resultLabel = computed(() => {
  const n = visibleShops.value.length
  if (nearMe.value) return `${n} ร้านใกล้คุณ`
  if (query.value.trim() || provinceFilter.value) return `พบ ${n} ร้าน`
  return `${n} ร้านในระบบ`
})

function distanceKm(from, shop) {
  if (shop.lat == null || shop.lng == null) return null
  const toRad = (value) => (value * Math.PI) / 180
  const dLat = toRad(shop.lat - from.lat)
  const dLng = toRad(shop.lng - from.lng)
  const lat1 = toRad(from.lat)
  const lat2 = toRad(shop.lat)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.asin(Math.sqrt(h))
}

function coverUrl(shop) {
  return resolveUiImageUrl(shop.hero_url || shop.logo_url, shop.slug)
}

function distanceLabel(shop) {
  if (shop.distance_km == null) return ''
  if (shop.distance_km < 1) return `${Math.round(shop.distance_km * 1000)} ม.`
  return `${shop.distance_km.toFixed(1)} กม.`
}

function placeLine(shop) {
  return shop.province || (nearMe.value ? 'ยังไม่มีพิกัดร้าน' : 'ยังไม่ระบุจังหวัด')
}

function openShop(shop) {
  shopStore.setSlug(shop.slug)
  router.push(`/${shop.slug}`)
}

function bookShop(shop) {
  shopStore.setSlug(shop.slug)
  if (!auth.isLoggedIn) {
    router.push({ path: `/${shop.slug}/login`, query: { redirect: `/${shop.slug}/bookings` } })
    return
  }
  router.push(`/${shop.slug}/bookings`)
}

function findNearMe() {
  errorMessage.value = ''
  if (!navigator.geolocation) {
    errorMessage.value = 'เบราว์เซอร์นี้ใช้ตำแหน่งไม่ได้'
    return
  }
  locating.value = true
  navigator.geolocation.getCurrentPosition(
    (position) => {
      origin.value = { lat: position.coords.latitude, lng: position.coords.longitude }
      nearMe.value = true
      locating.value = false
    },
    () => {
      locating.value = false
      errorMessage.value = 'ไม่ได้รับตำแหน่ง เปิดสิทธิ์ตำแหน่งแล้วลองอีกครั้ง'
    },
    { enableHighAccuracy: true, timeout: 12000 }
  )
}

function clearNearMe() {
  nearMe.value = false
  origin.value = null
}

function toggleNearMe() {
  if (nearMe.value) clearNearMe()
  else findNearMe()
}

async function loadPage() {
  loading.value = true
  errorMessage.value = ''
  try {
    const [brandRes, shopRes] = await Promise.all([
      api.get('/api/shops/directory-branding'),
      api.get('/api/shops/directory'),
    ])
    branding.value = brandRes.data || branding.value
    shops.value = shopRes.data?.shops || []
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดร้านไม่สำเร็จ'
  } finally {
    loading.value = false
  }
}

async function fileToPayload(file, maxWidth) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxWidth / bitmap.width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86))
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
  return { image_data: dataUrl, image_mime: 'image/jpeg' }
}

async function uploadImage(kind, event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  uploadingKind.value = kind
  notice.value = ''
  errorMessage.value = ''
  try {
    const payload = await fileToPayload(file, kind === 'logo' ? 800 : 1600)
    const { data } = await api.post('/api/shops/directory-branding/image', { kind, ...payload })
    branding.value = data.branding || branding.value
    notice.value = kind === 'logo' ? 'อัปโหลดโลโก้แล้ว' : 'อัปโหลดรูปพื้นหลังแล้ว'
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'อัปโหลดรูปไม่สำเร็จ'
  } finally {
    uploadingKind.value = ''
  }
}

async function removeImage(kind) {
  uploadingKind.value = kind
  notice.value = ''
  errorMessage.value = ''
  try {
    const { data } = await api.delete(`/api/shops/directory-branding/image/${kind}`)
    branding.value = data.branding || branding.value
    notice.value = kind === 'logo' ? 'ลบโลโก้แล้ว' : 'ลบรูปพื้นหลังแล้ว'
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ลบรูปไม่สำเร็จ'
  } finally {
    uploadingKind.value = ''
  }
}

function focusSearch() {
  searchCardRef.value?.querySelector('input')?.focus()
}

onMounted(loadPage)
onUnmounted(() => {
  origin.value = null
})
</script>

<template>
  <div class="directory">
    <section class="hero" :class="{ 'has-photo': Boolean(heroUrl) }">
      <div class="hero-media" aria-hidden="true">
        <img v-if="heroUrl" :src="heroUrl" alt="" />
      </div>
      <div class="hero-bar">
        <img v-if="logoUrl" :src="logoUrl" alt="" class="hero-logo" />
        <span v-else class="hero-mark">เล็บ</span>
        <button v-if="auth.isSuperAdmin" type="button" class="edit-btn" @click="editing = !editing">
          {{ editing ? 'ปิดแก้ไข' : 'แก้ไขหน้านี้' }}
        </button>
      </div>
      <div class="hero-inner">
        <h1>{{ branding.name || 'ค้นหาร้านเล็บ' }}</h1>
        <p class="hero-lead">เลือกร้าน แล้วจองคิวได้เลย</p>
      </div>
    </section>

    <div class="search-wrap">
      <form ref="searchCardRef" class="search-card" @submit.prevent="focusSearch">
        <label class="search-field">
          <span>ค้นหาร้าน</span>
          <span class="search-input-wrap">
            <i class="ti ti-search" aria-hidden="true"></i>
            <input
              v-model="query"
              type="search"
              inputmode="search"
              enterkeyhint="search"
              autocomplete="off"
              placeholder="ชื่อร้าน จังหวัด หรือที่อยู่"
            />
          </span>
        </label>
        <button
          type="button"
          class="near"
          :class="{ on: nearMe }"
          :disabled="locating"
          @click="toggleNearMe"
        >
          <i class="ti" :class="locating ? 'ti-loader-2 spin' : 'ti-current-location'" aria-hidden="true"></i>
          {{ locating ? 'กำลังหาตำแหน่ง' : nearMe ? 'แสดงทุกร้าน' : 'ใกล้ฉัน' }}
        </button>
      </form>
    </div>

    <section v-if="editing && auth.isSuperAdmin" class="editor">
      <h2>รูปหน้าค้นหาร้าน</h2>
      <p v-if="notice" class="note ok">{{ notice }}</p>
      <div class="editor-row">
        <div class="editor-col">
          <p>โลโก้</p>
          <img v-if="logoUrl" :src="logoUrl" alt="" class="preview logo" />
          <label class="file-btn">
            เลือกรูปโลโก้
            <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="Boolean(uploadingKind)" @change="uploadImage('logo', $event)" />
          </label>
          <button type="button" class="ghost" :disabled="!logoUrl || Boolean(uploadingKind)" @click="removeImage('logo')">ลบโลโก้</button>
        </div>
        <div class="editor-col">
          <p>รูปพื้นหลัง</p>
          <img v-if="heroUrl" :src="heroUrl" alt="" class="preview hero" />
          <label class="file-btn">
            เลือกรูปพื้นหลัง
            <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="Boolean(uploadingKind)" @change="uploadImage('hero', $event)" />
          </label>
          <button type="button" class="ghost" :disabled="!heroUrl || Boolean(uploadingKind)" @click="removeImage('hero')">ลบพื้นหลัง</button>
        </div>
      </div>
    </section>

    <section class="results">
      <p v-if="errorMessage" class="note warn" role="alert">{{ errorMessage }}</p>

      <div v-if="provinces.length > 1" class="chips" role="tablist" aria-label="กรองจังหวัด">
        <button type="button" class="chip" :class="{ on: !provinceFilter }" @click="provinceFilter = ''">ทั้งหมด</button>
        <button
          v-for="name in provinces"
          :key="name"
          type="button"
          class="chip"
          :class="{ on: provinceFilter === name }"
          @click="provinceFilter = name"
        >
          {{ name }}
        </button>
      </div>

      <div v-if="loading" class="grid" aria-busy="true" aria-label="กำลังโหลดร้าน">
        <div v-for="n in 6" :key="n" class="card skeleton">
          <div class="photo"></div>
          <div class="body">
            <span class="bone bone-title"></span>
            <span class="bone bone-line"></span>
            <span class="bone bone-btn"></span>
          </div>
        </div>
      </div>

      <div v-else-if="!visibleShops.length" class="state-card">
        <i class="ti ti-building-store state-card-icon" aria-hidden="true"></i>
        <p class="state-card-title">ไม่พบร้านตามที่ค้นหา</p>
        <p class="empty-sub">ลองชื่ออื่น จังหวัดอื่น หรือกดใกล้ฉัน</p>
      </div>

      <template v-else>
        <p class="count">{{ resultLabel }}</p>
        <div class="grid">
          <article
            v-for="shop in visibleShops"
            :key="shop.id"
            class="card"
            @click="openShop(shop)"
          >
            <div class="photo">
              <img v-if="coverUrl(shop)" :src="coverUrl(shop)" :alt="shop.name" />
              <span v-else class="photo-fallback">{{ shop.name.slice(0, 1) }}</span>
              <span v-if="distanceLabel(shop)" class="photo-chip">{{ distanceLabel(shop) }}</span>
            </div>
            <div class="body">
              <h2>{{ shop.name }}</h2>
              <p class="place">
                <i class="ti ti-map-pin" aria-hidden="true"></i>
                {{ placeLine(shop) }}
              </p>
              <p v-if="shop.address" class="addr">{{ shop.address }}</p>
              <button type="button" class="book" @click.stop="bookShop(shop)">จองคิว</button>
            </div>
          </article>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped>
.directory {
  min-height: 100%;
  background: var(--color-background);
  padding-bottom: max(28px, env(safe-area-inset-bottom, 0px));
}

.hero {
  position: relative;
  min-height: 220px;
  padding-bottom: 56px;
}

.hero-media {
  position: absolute;
  inset: 0 0 40px 0;
  overflow: hidden;
  border-radius: 0 0 36px 36px;
  background:
    radial-gradient(120% 80% at 80% 0%, rgba(255, 236, 214, 0.45), transparent 55%),
    linear-gradient(160deg, #5c2e2e 0%, #c4847a 52%, #e8c4b6 100%);
}

.hero-media img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.hero-media::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(45, 24, 24, 0.42) 0%, rgba(45, 24, 24, 0.12) 48%, rgba(45, 24, 24, 0.28) 100%);
  pointer-events: none;
}

.hero-bar,
.hero-inner {
  position: relative;
  z-index: 1;
}

.hero-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: calc(env(safe-area-inset-top, 0px) + 12px) 16px 0;
}

.hero-logo {
  height: 40px;
  max-width: min(160px, 46vw);
  object-fit: contain;
  filter: drop-shadow(0 2px 8px rgba(0, 0, 0, 0.35));
}

.hero-mark {
  color: #fff;
  font-family: var(--font-display), var(--font-body);
  font-weight: 600;
  font-size: 22px;
  text-shadow: 0 1px 8px rgba(0, 0, 0, 0.4);
}

.edit-btn,
.near,
.book,
.ghost,
.file-btn,
.chip {
  border: none;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.edit-btn {
  flex-shrink: 0;
  background: rgba(255, 255, 255, 0.94);
  color: var(--color-text-primary);
  min-height: 44px;
  padding: 0 14px;
  border-radius: 999px;
  box-shadow: 0 4px 16px rgba(45, 36, 36, 0.16);
}

.hero-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 28px 20px 0;
  text-align: center;
}

.hero-inner h1 {
  margin: 0;
  color: #fff;
  font-family: var(--font-display), var(--font-body);
  font-size: clamp(28px, 8vw, 48px);
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.15;
  text-shadow: 0 2px 16px rgba(0, 0, 0, 0.38);
  max-width: 16em;
}

.hero-lead {
  margin: 8px 0 0;
  color: rgba(255, 246, 238, 0.92);
  font-size: 15px;
  text-shadow: 0 1px 8px rgba(0, 0, 0, 0.35);
}

.search-wrap {
  position: sticky;
  top: env(safe-area-inset-top, 0px);
  z-index: 20;
  margin-top: -52px;
  padding: 8px 16px 12px;
  pointer-events: none;
}

.search-card {
  pointer-events: auto;
  width: min(720px, 100%);
  margin: 0 auto;
  background: var(--color-surface-elevated);
  border-radius: 24px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  box-shadow: 0 10px 32px rgba(45, 36, 36, 0.16);
}

.search-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.search-input-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 48px;
  padding: 0 14px;
  border: 1px solid var(--color-border);
  border-radius: 14px;
  background: var(--color-surface);
}

.search-input-wrap:focus-within {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 18%, transparent);
}

.search-input-wrap i {
  color: var(--color-primary);
  font-size: 18px;
}

.search-card input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  min-height: 48px;
  padding: 0;
  font-family: inherit;
  font-size: 16px;
  color: var(--color-text-primary);
}

.search-card input:focus {
  outline: none;
}

.near {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  background: var(--color-primary);
  color: #fff;
  min-height: 48px;
  padding: 0 20px;
  border-radius: 999px;
  box-shadow: 0 8px 20px color-mix(in srgb, var(--color-primary) 42%, transparent);
}

.near.on {
  background: var(--color-text-primary);
  box-shadow: 0 8px 20px rgba(45, 36, 36, 0.28);
}

.near:disabled {
  opacity: 0.72;
}

.results,
.editor {
  width: min(1120px, 100%);
  margin: 0 auto;
  padding: 12px 16px 8px;
  box-sizing: border-box;
}

.count {
  margin: 0 0 14px;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.chips {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding: 0 2px 14px;
  margin: 0 0 4px;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}

.chips::-webkit-scrollbar {
  display: none;
}

.chip {
  flex-shrink: 0;
  min-height: 40px;
  padding: 0 14px;
  border-radius: 999px;
  background: var(--color-surface-elevated);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
}

.chip.on {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: #fff;
}

.grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 14px;
}

.card {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--color-border);
  border-radius: 20px;
  overflow: hidden;
  background: var(--color-surface-elevated);
  box-shadow: 0 6px 20px rgba(45, 36, 36, 0.06);
  cursor: pointer;
}

.photo {
  position: relative;
  aspect-ratio: 16 / 10;
  background: var(--color-primary-light);
  overflow: hidden;
}

.photo img,
.photo-fallback {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.photo-fallback {
  display: grid;
  place-items: center;
  font-family: var(--font-display), var(--font-body);
  font-size: 40px;
  font-weight: 600;
  color: var(--color-primary);
}

.photo-chip {
  position: absolute;
  left: 12px;
  bottom: 12px;
  background: rgba(45, 24, 24, 0.72);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 999px;
}

.body {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.body h2 {
  margin: 0;
  font-size: 1.1rem;
  line-height: 1.3;
  color: var(--color-text-primary);
  overflow-wrap: anywhere;
}

.place,
.addr,
.empty-sub {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 13px;
}

.place {
  display: flex;
  align-items: flex-start;
  gap: 4px;
  font-weight: 600;
}

.place i {
  color: var(--color-primary);
  font-size: 16px;
  margin-top: 1px;
}

.addr {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 2.6em;
}

.book {
  align-self: stretch;
  margin-top: 8px;
  min-height: 48px;
  border-radius: 999px;
  background: var(--color-primary);
  color: #fff;
  box-shadow: 0 6px 16px color-mix(in srgb, var(--color-primary) 32%, transparent);
}

.editor {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.editor h2 {
  margin: 0;
  font-size: 18px;
}

.editor-row {
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
}

.editor-col {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
  border: 1px solid var(--color-border);
  border-radius: 18px;
  background: var(--color-surface-elevated);
}

.editor-col p {
  margin: 0;
  font-weight: 700;
}

.preview {
  width: 100%;
  object-fit: cover;
  border-radius: 12px;
  background: var(--color-primary-light);
}

.preview.logo {
  height: 72px;
  object-fit: contain;
}

.preview.hero {
  height: 120px;
}

.file-btn,
.ghost {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  border-radius: 999px;
  padding: 0 14px;
}

.file-btn {
  background: var(--color-primary);
  color: #fff;
}

.file-btn input {
  display: none;
}

.ghost {
  background: var(--color-surface);
  color: var(--color-text-primary);
  border: 1px solid var(--color-border);
}

.ghost:disabled,
.file-btn:has(input:disabled) {
  opacity: 0.55;
}

.note {
  margin: 0 0 8px;
  padding: 12px 14px;
  border-radius: 14px;
}

.note.ok {
  background: #e8f6ee;
  color: #215536;
}

.note.warn {
  background: #fdecec;
  color: #8a2f2f;
}

.empty-sub {
  margin-top: 4px;
}

.skeleton .photo,
.bone {
  background: linear-gradient(90deg, #f0e6e2 0%, #f7f1ee 50%, #f0e6e2 100%);
  background-size: 200% 100%;
  animation: shine 1.2s ease-in-out infinite;
}

.bone {
  display: block;
  border-radius: 8px;
  height: 14px;
}

.bone-title {
  width: 58%;
  height: 18px;
}

.bone-line {
  width: 82%;
}

.bone-btn {
  width: 100%;
  height: 48px;
  border-radius: 999px;
  margin-top: 8px;
}

.spin {
  animation: spin 0.9s linear infinite;
}

@keyframes shine {
  to {
    background-position: -200% 0;
  }
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.edit-btn:focus-visible,
.near:focus-visible,
.book:focus-visible,
.chip:focus-visible,
.ghost:focus-visible,
.file-btn:focus-visible {
  outline: 2px solid var(--color-primary-dark);
  outline-offset: 2px;
}

@media (hover: hover) and (pointer: fine) {
  .card:hover {
    transform: translateY(-3px);
    box-shadow: 0 14px 28px rgba(45, 36, 36, 0.12);
  }

  .card:hover .photo img {
    transform: scale(1.04);
  }

  .photo img {
    transition: transform 280ms ease;
  }

  .card {
    transition: transform 220ms ease, box-shadow 220ms ease;
  }

  .book:hover,
  .near:hover,
  .file-btn:hover {
    background: var(--color-primary-hover);
  }
}

@media (min-width: 640px) {
  .hero {
    min-height: 280px;
  }

  .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .editor-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (min-width: 900px) {
  .hero {
    min-height: 340px;
    padding-bottom: 64px;
  }

  .hero-media {
    inset: 0 0 52px 0;
    border-radius: 0 0 48px 48px;
  }

  .hero-inner {
    padding-top: 40px;
  }

  .search-card {
    flex-direction: row;
    align-items: end;
    padding: 18px 20px;
    gap: 12px;
  }

  .search-field {
    flex: 1;
  }

  .near {
    width: auto;
    min-width: 148px;
    min-height: 48px;
  }

  .grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 18px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .card,
  .photo img,
  .skeleton .photo,
  .bone,
  .spin {
    animation: none;
    transition: none;
  }
}
</style>
