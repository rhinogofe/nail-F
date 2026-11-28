<script setup>
import { computed, onMounted, ref } from 'vue'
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

const heroUrl = computed(() => apiMediaUrl(branding.value.hero_url))
const logoUrl = computed(() => apiMediaUrl(branding.value.logo_url))

const visibleShops = computed(() => {
  const text = query.value.trim().toLowerCase()
  let list = shops.value.filter((shop) => {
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

onMounted(loadPage)
</script>

<template>
  <div class="directory">
    <section class="hero" :class="{ 'has-photo': Boolean(heroUrl) }">
      <div class="hero-media">
        <img v-if="heroUrl" :src="heroUrl" alt="" />
      </div>
      <div class="hero-bar">
        <img v-if="logoUrl" :src="logoUrl" alt="โลโก้" class="hero-logo" />
        <span v-else class="hero-mark">เล็บ</span>
        <button v-if="auth.isSuperAdmin" type="button" class="edit-btn" @click="editing = !editing">
          {{ editing ? 'ปิดแก้ไข' : 'แก้ไขหน้านี้' }}
        </button>
      </div>
      <div class="hero-inner">
        <h1>{{ branding.name || 'ค้นหาร้านเล็บ' }}</h1>
        <form class="search-card" @submit.prevent>
          <label>
            ค้นหาร้าน
            <input v-model="query" type="search" placeholder="ชื่อร้าน หรือที่อยู่" />
          </label>
          <div class="search-actions">
            <button type="button" class="near" :disabled="locating" @click="nearMe ? clearNearMe() : findNearMe()">
              {{ locating ? 'กำลังหาตำแหน่ง...' : nearMe ? 'แสดงทุกร้าน' : 'ใกล้ฉัน' }}
            </button>
          </div>
        </form>
      </div>
    </section>

    <section v-if="editing && auth.isSuperAdmin" class="editor">
      <h2>รูปหน้าค้นหาร้าน</h2>
      <p v-if="notice" class="note ok">{{ notice }}</p>
      <div class="editor-row">
        <div>
          <p>โลโก้</p>
          <img v-if="logoUrl" :src="logoUrl" alt="" class="preview logo" />
          <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="Boolean(uploadingKind)" @change="uploadImage('logo', $event)" />
          <button type="button" :disabled="!logoUrl || Boolean(uploadingKind)" @click="removeImage('logo')">ลบโลโก้</button>
        </div>
        <div>
          <p>รูปพื้นหลัง</p>
          <img v-if="heroUrl" :src="heroUrl" alt="" class="preview hero" />
          <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="Boolean(uploadingKind)" @change="uploadImage('hero', $event)" />
          <button type="button" :disabled="!heroUrl || Boolean(uploadingKind)" @click="removeImage('hero')">ลบพื้นหลัง</button>
        </div>
      </div>
    </section>

    <section class="results">
      <p v-if="errorMessage" class="note warn">{{ errorMessage }}</p>
      <p v-if="loading" class="muted">กำลังโหลดร้าน...</p>
      <p v-else-if="!visibleShops.length" class="muted">ไม่พบร้านตามที่ค้นหา</p>
      <div v-else class="grid">
        <article v-for="shop in visibleShops" :key="shop.id" class="card" @click="openShop(shop)">
          <div class="photo">
            <img v-if="coverUrl(shop)" :src="coverUrl(shop)" :alt="shop.name" />
            <span v-else class="photo-fallback">{{ shop.name.slice(0, 1) }}</span>
          </div>
          <div class="body">
            <h2>{{ shop.name }}</h2>
            <p class="muted">{{ shop.province || 'ไม่ระบุ' }}</p>
            <p v-if="shop.address" class="muted">{{ shop.address }}</p>
            <p v-if="distanceLabel(shop)" class="distance">{{ distanceLabel(shop) }}</p>
            <p v-else-if="nearMe" class="muted">ยังไม่มีพิกัดร้าน</p>
            <button type="button" class="book" @click.stop="bookShop(shop)">จอง</button>
          </div>
        </article>
      </div>
    </section>
  </div>
</template>

<style scoped>
.directory { min-height: 100%; background: #fff; }
.hero { position: relative; padding-bottom: 42px; }
.hero-media {
  position: absolute;
  inset: 0 0 36px 0;
  overflow: hidden;
  border-radius: 0 0 32px 32px;
  background: linear-gradient(160deg, #6d3b3b 0%, #c4847a 55%, #e7c3b8 100%);
}
.hero-media img { width: 100%; height: 100%; object-fit: cover; }
.hero-media::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(to bottom, rgba(0,0,0,.28), rgba(0,0,0,.05) 60%, transparent);
}
.hero-bar, .hero-inner { position: relative; z-index: 1; }
.hero-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: calc(env(safe-area-inset-top, 0px) + 12px) 16px 0;
}
.hero-logo { height: 40px; max-width: 140px; object-fit: contain; filter: drop-shadow(0 1px 6px rgba(0,0,0,.35)); }
.hero-mark { color: #fff; font-weight: 700; text-shadow: 0 1px 6px rgba(0,0,0,.35); }
.edit-btn, .near, .book, .editor button {
  border: none;
  border-radius: 999px;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
.edit-btn { background: rgba(255,255,255,.94); padding: 8px 14px; }
.hero-inner { display: flex; flex-direction: column; align-items: center; padding: 28px 16px 0; }
.hero-inner h1 {
  margin: 0 0 16px;
  color: #fff;
  text-align: center;
  font-size: clamp(24px, 5vw, 36px);
  text-shadow: 0 2px 12px rgba(0,0,0,.35);
}
.search-card {
  width: min(720px, 100%);
  background: #fff;
  border-radius: 24px;
  padding: 16px 16px 28px;
  box-shadow: 0 12px 40px rgba(0, 21, 41, .14);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.search-card label { display: flex; flex-direction: column; gap: 6px; font-size: 13px; }
.search-card input {
  border: 1px solid var(--color-border);
  border-radius: 12px;
  min-height: 44px;
  padding: 0 12px;
  font: inherit;
}
.search-actions { display: flex; justify-content: center; }
.near {
  background: var(--color-primary, #c4847a);
  color: #fff;
  min-height: 42px;
  padding: 0 22px;
}
.results, .editor { padding: 8px 16px 28px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 14px; }
.card {
  border: 1px solid var(--color-border);
  border-radius: 18px;
  overflow: hidden;
  background: #fff;
  cursor: pointer;
}
.photo { aspect-ratio: 16 / 10; background: #f6eee9; }
.photo img, .photo-fallback { width: 100%; height: 100%; object-fit: cover; display: block; }
.photo-fallback { display: grid; place-items: center; font-size: 32px; font-weight: 700; color: #c4847a; }
.body { padding: 12px; display: flex; flex-direction: column; gap: 6px; }
.body h2 { margin: 0; font-size: 1.05rem; }
.muted { margin: 0; color: var(--color-text-muted); font-size: 13px; }
.distance { margin: 0; font-weight: 700; }
.book { align-self: stretch; min-height: 40px; background: #1d2433; color: #fff; }
.editor { display: flex; flex-direction: column; gap: 10px; }
.editor-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
.preview { width: 100%; object-fit: cover; border-radius: 12px; background: #f6eee9; }
.preview.logo { height: 72px; object-fit: contain; }
.preview.hero { height: 120px; }
.editor button { margin-top: 8px; background: #fff; border: 1px solid var(--color-border); padding: 8px 12px; }
.note { margin: 0 0 8px; padding: 10px 12px; border-radius: 12px; }
.note.ok { background: #e8f6ee; }
.note.warn { background: #fdecec; }
</style>
