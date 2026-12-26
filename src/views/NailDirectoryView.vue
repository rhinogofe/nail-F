<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import SalonCover from '../components/SalonCover.vue'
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
const results = ref(null)
const failedHero = ref('')
const failedLogo = ref('')
const loadFailed = ref(false)
const listMode = ref(false)
const filtered = computed(() => Boolean(query.value.trim() || provinceFilter.value || nearMe.value))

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
  loadFailed.value = false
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
    loadFailed.value = true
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

function showResults() {
  results.value?.focus({ preventScroll: true })
  results.value?.scrollIntoView({ block: 'start' })
}

function clearFilters() {
  query.value = ''
  provinceFilter.value = ''
  clearNearMe()
}

onMounted(loadPage)
onUnmounted(() => {
  origin.value = null
})
</script>

<template>
  <main class="directory">
    <header class="masthead">
      <img v-if="logoUrl && logoUrl !== failedLogo" :src="logoUrl" alt="Nail Thuean" class="hero-logo" @error="failedLogo = logoUrl" />
      <div v-else class="wordmark">
        <svg viewBox="0 0 48 48" width="42" height="42" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
          <path d="M24 42C11 31 15 17 24 7c9 10 13 24 0 35Z"/>
          <path d="M24 42C12 41 5 31 6 16c9 3 18 13 18 26Zm0 0c12-1 19-11 18-26-9 3-18 13-18 26Z"/>
          <path fill="currentColor" stroke="none" d="M36 1q1 7 7 8-6 1-7 8-1-7-7-8 6-1 7-8Z"/>
        </svg>
        Nail Thuean
      </div>
      <div class="head-actions">
        <button v-if="auth.isSuperAdmin" type="button" class="edit-btn" :aria-pressed="editing" @click="editing = !editing">
          <i class="ti ti-edit" aria-hidden="true"></i>{{ editing ? 'ปิดแก้ไข' : 'แก้ไขหน้านี้' }}
        </button>
        <button type="button" class="near" :aria-pressed="nearMe" :disabled="locating" @click="toggleNearMe">
          <i class="ti" :class="locating ? 'ti-loader-2 spin' : 'ti-current-location'" aria-hidden="true"></i>
          {{ locating ? 'กำลังหาตำแหน่ง' : nearMe ? 'แสดงทุกร้าน' : 'ร้านใกล้ฉัน' }}
        </button>
      </div>
    </header>
    <section class="hero" :class="{ custom: heroUrl && heroUrl !== failedHero }">
      <img v-if="heroUrl && heroUrl !== failedHero" class="custom-photo" :src="heroUrl" alt="" @error="failedHero = heroUrl" />
      <div class="hero-inner">
        <div class="eyebrow" lang="en">Nail salon finder</div>
        <h1>{{ branding.name || 'ค้นหาร้านเล็บ' }}</h1>
        <p>เลือกร้านที่ถูกใจ แล้วจองคิวออนไลน์ได้เลย</p>
      </div>
      <form class="search-card" role="search" @submit.prevent="showResults">
        <label class="search-field">
          <i class="ti ti-search" aria-hidden="true"></i>
          <input v-model="query" type="search" enterkeyhint="search" autocomplete="off" aria-label="ค้นหาชื่อร้าน จังหวัด หรือที่อยู่" placeholder="ชื่อร้าน จังหวัด หรือที่อยู่" />
        </label>
        <label class="province" v-if="provinces.length">
          <i class="ti ti-map-pin" aria-hidden="true"></i>
          <select v-model="provinceFilter" aria-label="กรองจังหวัด">
            <option value="">ทุกจังหวัด</option>
            <option v-for="name in provinces" :key="name">{{ name }}</option>
          </select>
          <i class="ti ti-chevron-down" aria-hidden="true"></i>
        </label>
        <button class="submit" type="submit">ค้นหา</button>
      </form>
    </section>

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
          <img v-if="heroUrl" :src="heroUrl" alt="" class="preview banner" />
          <label class="file-btn">
            เลือกรูปพื้นหลัง
            <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="Boolean(uploadingKind)" @change="uploadImage('hero', $event)" />
          </label>
          <button type="button" class="ghost" :disabled="!heroUrl || Boolean(uploadingKind)" @click="removeImage('hero')">ลบพื้นหลัง</button>
        </div>
      </div>
    </section>

    <section class="results" ref="results" tabindex="-1" aria-labelledby="results-title">
      <div class="toolbar">
        <h2 id="results-title">{{ nearMe ? 'ร้านใกล้ฉัน' : filtered ? 'ผลการค้นหา' : 'ร้านทั้งหมด' }}</h2>
        <span class="count" role="status">{{ loading ? 'กำลังโหลด' : visibleShops.length + ' ร้าน' }}</span>
        <div class="modes" role="group" aria-label="รูปแบบการแสดงผล">
          <button type="button" :aria-pressed="!listMode" aria-label="แบบตาราง" @click="listMode = false"><i class="ti ti-layout-grid" aria-hidden="true"></i></button>
          <button type="button" :aria-pressed="listMode" aria-label="แบบรายการ" @click="listMode = true"><i class="ti ti-list" aria-hidden="true"></i></button>
        </div>
      </div>
      <button v-if="filtered" type="button" class="clear" @click="clearFilters">ล้างตัวกรอง <i class="ti ti-x" aria-hidden="true"></i></button>
      <p v-if="errorMessage && !loadFailed" class="note warn" role="alert">{{ errorMessage }}</p>

      <div v-if="loading" class="grid" aria-busy="true" aria-label="กำลังโหลดร้าน">
        <div v-for="n in 6" :key="n" class="card skeleton">
          <div class="photo"></div>
          <div class="body">
            <span class="bone bone-title"></span>
            <span class="bone bone-line"></span>
          </div>
        </div>
      </div>
      <div v-else-if="loadFailed" class="state-card" role="alert">
        <i class="ti ti-cloud-off state-card-icon" aria-hidden="true"></i>
        <p class="state-card-title">{{ errorMessage || 'โหลดร้านไม่สำเร็จ' }}</p>
        <button type="button" class="near" @click="loadPage"><i class="ti ti-refresh" aria-hidden="true"></i>ลองอีกครั้ง</button>
      </div>
      <div v-else-if="!visibleShops.length" class="state-card">
        <i class="ti ti-building-store state-card-icon" aria-hidden="true"></i>
        <p class="state-card-title">{{ filtered ? 'ไม่พบร้านตามที่ค้นหา' : 'ยังไม่มีร้านเปิดรับจอง' }}</p>
        <p v-if="filtered" class="muted">ลองค้นหาด้วยชื่อร้านอื่น หรือเปลี่ยนจังหวัด</p>
      </div>
      <div v-else class="grid" :class="{ list: listMode }">
        <article v-for="(shop, index) in visibleShops" :key="shop.id" class="card">
          <div class="photo">
            <SalonCover :src="coverUrl(shop)" alt="" :loading="index < 3 ? 'eager' : 'lazy'" />
            <span v-if="distanceLabel(shop)" class="photo-chip">{{ distanceLabel(shop) }}</span>
          </div>
          <div class="body">
            <div class="details">
              <h3><RouterLink :to="'/' + shop.slug">{{ shop.name }}</RouterLink></h3>
              <p class="place"><i class="ti ti-map-pin" aria-hidden="true"></i>{{ placeLine(shop) }}</p>
              <p v-if="shop.address" class="addr">{{ shop.address }}</p>
            </div>
            <button type="button" class="book" :aria-label="'จองคิว ' + shop.name" @click="bookShop(shop)">
              จองคิว <i class="ti ti-arrow-up-right" aria-hidden="true"></i>
            </button>
          </div>
        </article>
      </div>
    </section>
  </main>
</template>

<style scoped>
.directory {
  --wine: #842444;
  --color-primary: var(--wine);
  --color-primary-dark: #601530;
  --color-primary-light: #fbeaf0;
  --color-text-primary: #302029;
  --color-text-secondary: #705f67;
  min-height: 100%;
  color: var(--color-text-primary);
  background: #fffcfb;
  padding: env(safe-area-inset-top) max(16px, 4vw, env(safe-area-inset-left), env(safe-area-inset-right)) max(48px, env(safe-area-inset-bottom));
}
.directory > * { width: min(100%, 1240px); margin-inline: auto; }
.masthead, .wordmark, .head-actions, button, .toolbar, .modes, .place, .eyebrow, .search-field, .province {
  display: flex;
  align-items: center;
  gap: 8px;
}
.masthead { min-height: clamp(72px, 6vw, 92px); justify-content: space-between; flex-wrap: wrap; padding-block: 12px; }
.wordmark { color: var(--wine); font: 600 clamp(24px, 2.6vw, 34px)/1 var(--font-display); letter-spacing: -.045em; }
.hero-logo { max-width: 44%; height: 48px; object-fit: contain; }
.head-actions { flex-wrap: wrap; }
button { justify-content: center; background: transparent; color: inherit; cursor: pointer; border: none; font-weight: 600; }
button:disabled { cursor: wait; opacity: .7; }
.near, .edit-btn, .clear, .book {
  border-radius: 99px;
  padding: 8px 18px;
  font-size: 14px;
  color: var(--wine);
  min-height: 44px;
}
.near { border: 1px solid #dfbec9; background: #fff; }
.near i { font-size: 20px; }
.near[aria-pressed=true], .near:hover, .book:hover { background: var(--wine); color: white; }
.hero {
  position: relative;
  isolation: isolate;
  border-radius: clamp(20px, 2vw, 32px);
  background: #fae5e4;
  overflow: hidden;
  display: grid;
  align-content: center;
  padding: clamp(36px, 4.7vw, 68px) clamp(24px, 5vw, 76px);
}
.hero::before, .hero::after, .custom-photo {
  content: '';
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  z-index: -1;
}
.hero:not(.custom)::before { background: url('../assets/nail-satin.webp') right center / auto 112% no-repeat; }
.hero::after { background: linear-gradient(90deg, #fceae9 0%, #fceae9ef 27%, #fceae900 60%); }
.custom::after { background: linear-gradient(90deg,#fceae9 0%, #fceae9ed 35%,transparent 85%); }
.hero-inner { color: #50162a; width: 56%; overflow-wrap: anywhere; }
.eyebrow { text-transform: uppercase; font: 600 12px/1.6 Arial, sans-serif; letter-spacing: .19em; color: var(--wine); gap: 12px; }
.eyebrow::before { content: ''; width: 34px; height: 1px; background: currentColor; }
h1 { margin: 12px 0 0; font-size: clamp(40px, 4.6vw, 68px); line-height: 1.28; letter-spacing: -.035em; }
.hero-inner p { margin: 4px 0 0; font-size: clamp(15px, 1.35vw, 19px); color: #68414c; }
.search-card {
  display: flex;
  gap: 10px;
  width: min(550px, 58%);
  margin-top: clamp(24px, 2.4vw, 36px);
  background: white;
  box-shadow: 0 8px 28px #63163214;
  border-radius: 18px;
  padding: 8px;
}
.search-field { flex: 1; min-width: 0; padding-left: 12px; }
.search-card i { color: var(--wine); font-size: 21px; }
.search-card input, .search-card select { min-width: 0; background: transparent; border: none; color: inherit; width: 100%; min-height: 46px; padding: 0; }
.search-card input::placeholder { color: #796973; }
.province { width: 31%; position: relative; padding-inline: 15px 8px; }
.province::before { content: ''; position: absolute; left: 0; height: 55%; border-left: 1px solid var(--color-border); }
.search-card select { appearance: none; cursor: pointer; padding: 0 22px 0 28px; text-overflow: ellipsis; font-size: 15px; }
.province i { position: absolute; pointer-events: none; }
.province .ti-chevron-down { right: 10px; font-size: 15px; }
.submit { min-height: 46px; border-radius: 12px; background: var(--wine); color: #fff; padding: 0 26px; font-size: 16px; }
.submit:hover { background: var(--color-primary-dark); }
.results { padding-top: clamp(28px, 3vw, 48px); outline: none; }
.toolbar { margin-bottom: 20px; gap: 12px; }
h2, h3, .place, .addr { margin: 0; }
h2 { font-size: clamp(21px, 2vw, 28px); letter-spacing: -.025em; }
.count, .clear, .book { background: var(--color-primary-light); }
.count { padding: 3px 10px; font-size: 14px; font-weight: 600; border-radius: 99px; color: var(--wine); }
.clear { margin-bottom: 16px; }
.modes { margin-left: auto; background: white; padding: 3px; border: 1px solid var(--color-border); border-radius: 14px; gap: 0; }
.modes button { font-size: 21px; width: 42px; height: 38px; border-radius: 10px; color: var(--color-text-secondary); }
.modes [aria-pressed=true] { color: white; background: var(--wine); }
.grid { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: clamp(16px, 2vw, 28px); }
.card { position: relative; display: flex; flex-direction: column; padding: 0; overflow: hidden; box-shadow: 0 4px 20px #46223208; }
.card:focus-within { outline: 2px solid var(--wine); outline-offset: 3px; }
.photo { position: relative; aspect-ratio: 1.85; background: #f5e6e6; overflow: hidden; }
.photo img { display: block; width: 100%; height: 100%; object-fit: cover; }
.photo-chip { position: absolute; left: 10px; bottom: 10px; border-radius: 24px; background: #fff; color: var(--wine); font-size: 13px; padding: 4px 10px; }
.body { display: flex; gap: 12px; align-items: flex-start; padding: clamp(14px, 1.4vw, 22px); flex: 1; min-width: 0; }
.details { min-width: 0; overflow-wrap: anywhere; flex: 1; }
h3 { font-size: clamp(18px, 1.45vw, 22px); line-height: 1.4; }
h3 a { text-decoration: none; color: inherit; }
h3 a::after { content: ''; position: absolute; inset: 0; }
.place, .addr { color: var(--color-text-secondary); font-size: 14px; margin-top: 5px; gap: 5px; }
.place i { color: var(--wine); font-size: 17px; }
.addr { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.book { position: relative; padding-inline: 14px; flex: none; gap: 4px; }
.book i { font-size: 17px; }
.list { grid-template-columns: minmax(0,1fr); }
.list .card { flex-direction: row; }
.list .photo { width: 25%; aspect-ratio: auto; }
.list .photo img { position: absolute; }
.list .body { align-items: center; min-height: 140px; }
.state-card { gap: 12px; }
.state-card .near { margin: 14px auto 0; }
.editor { margin-top: 20px; }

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

.preview.banner {
  height: 120px;
}

.file-btn,
.ghost {
  font-weight: 600;
  cursor: pointer;
  border: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  border-radius: 999px;
  padding: 0 14px;
}

.file-btn {
  position: relative;
  background: var(--color-primary);
  color: #fff;
}

.file-btn input {
  position: absolute;
  inset: 0;
  width: 100%;
  opacity: 0;
  cursor: pointer;
}

.file-btn:focus-within {
  outline: 2px solid var(--color-primary-dark);
  outline-offset: 3px;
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

@media (hover: hover) {
  .card { transition: box-shadow var(--transition); }
  .card:hover { box-shadow: 0 8px 22px #56163417; }
  .card:hover h3 { color: var(--wine); }
  .card:hover img { transform: scale(1.03); }
  .card img { transition: transform 300ms ease; }
}
@media (min-width: 640px) {
  .editor-row { grid-template-columns: repeat(2, minmax(0,1fr)); }
}
@media (max-width: 1030px) {
  .grid:not(.list) { grid-template-columns: repeat(2, minmax(0,1fr)); }
  .search-card { width: min(540px, 86%); }
  .hero:not(.custom)::before { background-size: auto 100%; background-position: right top; }
  .hero::after { background: linear-gradient(90deg,#fceae9 10%, #fceae9ea 35%, transparent 70%); }
}
@media (max-width: 700px) {
  .hero { padding: 28px 16px 16px; }
  .hero:not(.custom)::before { background-size: auto 78%; background-position: right -40px top; mask-image: linear-gradient(black 52%, transparent 78%); }
  .hero::after, .custom::after {
    background: linear-gradient(0deg, #fae5e4 36%, transparent 55%), linear-gradient(90deg, #fceae9 0%, #fceae9f5 40%, transparent 85%);
  }
  .hero-inner { width: 72%; }
  .hero-inner p { max-width: 17ch; text-wrap: balance; }
  .search-card { width: 100%; margin-top: 24px; gap: 4px; }
  .search-field { padding-left: 6px; }
  .province { padding-left: 10px; }
  .submit { padding-inline: 18px; }
  .grid:not(.list) { grid-template-columns: minmax(0, 1fr); }
  .list .body { flex-direction: column; align-items: flex-start; gap: 6px; padding: 12px; }
  .list .photo { width: 32%; }
  .list .book { padding-inline: 12px; }
  .list .addr { font-size: 13px; }
  .toolbar { margin-bottom: 14px; gap: 8px; }
}
@media (max-width: 540px) {
  .hero:not(.custom)::before { background-size: auto 65%; background-position: right -105px top; mask-image: linear-gradient(black 55%, transparent 65%); }
  .hero-inner { width: 85%; }
  .eyebrow { font-size: 10px; gap: 7px; }
  .eyebrow::before { width: 18px; }
  h1 { font-size: clamp(29px, 8vw, 40px); margin-top: 8px; }
  .search-card { display: grid; grid-template-columns: 1fr auto; }
  .search-field { grid-column: 1 / -1; }
  .province { width: 100%; min-width: 0; padding-left: 6px; }
  .province::before { display: none; }
  .search-card:has(.province) .search-field { border-bottom: 1px solid var(--color-border); }
  .submit { grid-column: 2; }
  .search-field:nth-last-child(2) { grid-column: 1; }
  .wordmark svg { width: 32px; }
  .wordmark { gap: 3px; }
  .near { padding-inline: 12px; }
}
@media (max-width: 370px) {
  .wordmark { font-size: 20px; }
  .near { font-size: 13px; gap: 4px; padding-inline: 9px; }
  .modes button { width: 36px; }
  .count { font-size: 12px; padding-inline: 7px; }
  .search-field { gap: 4px; }
  .search-field:nth-last-child(2) { grid-column: 1 / -1; }
  .search-field:nth-last-child(2) + .submit { grid-column: 1 / -1; }
}
</style>
