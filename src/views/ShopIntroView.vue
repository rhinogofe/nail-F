<script setup>
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SalonCover from '../components/SalonCover.vue'
import api from '../api/axios'
import { useAuthStore } from '../stores/auth'
import { useShopStore } from '../stores/shop'
import { resolveUiImageUrl } from '../utils/resolveUiImageUrl'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const shopStore = useShopStore()
const loading = ref(true)
const shop = ref(null)
const errorMessage = ref('')

function coverUrl() {
  if (!shop.value) return ''
  return resolveUiImageUrl(shop.value.hero_url || shop.value.logo_url, shop.value.slug)
}

function book() {
  if (!shop.value) return
  shopStore.setSlug(shop.value.slug)
  if (!auth.isLoggedIn) {
    router.push({ path: `/${shop.value.slug}/login`, query: { redirect: `/${shop.value.slug}/bookings` } })
    return
  }
  router.push(`/${shop.value.slug}/bookings`)
}

onMounted(async () => {
  const slug = String(route.params.shopSlug || '')
  if (auth.isLoggedIn) {
    router.replace(`/${slug}/bookings`)
    return
  }
  try {
    const { data } = await api.get('/api/shops/directory')
    shop.value = (data?.shops || []).find((item) => item.slug === slug) || null
    if (!shop.value) errorMessage.value = 'ไม่พบร้านนี้'
    else shopStore.setSlug(slug)
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดร้านไม่สำเร็จ'
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <main class="intro">
    <p v-if="loading" class="muted" role="status">กำลังเปิดร้าน...</p>
    <article v-else class="card">
      <div class="photo"><SalonCover :src="coverUrl()" :alt="shop?.name" /></div>
      <div class="info">
        <RouterLink class="back" to="/"><i class="ti ti-arrow-left" aria-hidden="true"></i>กลับไปค้นหาร้าน</RouterLink>
        <p v-if="errorMessage" class="alert-banner error" role="alert">{{ errorMessage }}</p>
        <template v-else-if="shop">
          <h1>{{ shop.name }}</h1>
          <p class="place"><i class="ti ti-map-pin" aria-hidden="true"></i>{{ shop.province || 'ยังไม่ระบุจังหวัด' }}</p>
          <p v-if="shop.address" class="muted">{{ shop.address }}</p>
          <a v-if="shop.map_url" class="map" :href="shop.map_url" target="_blank" rel="noopener">เปิดแผนที่ <i class="ti ti-external-link" aria-hidden="true"></i></a>
          <button type="button" class="btn primary" @click="book"><i class="ti ti-calendar-plus" aria-hidden="true"></i> จองคิว</button>
        </template>
      </div>
    </article>
  </main>
</template>

<style scoped>
.intro {
  min-height: 100%;
  padding: max(24px,env(safe-area-inset-top)) var(--page-padding-x) max(32px,env(safe-area-inset-bottom));
  display: grid;
  place-items: center;
  background: var(--welcome-bg);
}
.card {
  display: grid;
  width: min(100%, 540px);
  padding: 0;
  border-radius: var(--radius-login);
  overflow: hidden;
  box-shadow: var(--shadow-lg);
}
.photo { position: relative; aspect-ratio: 1.8; }
.photo img { position: absolute; width: 100%; height: 100%; object-fit: cover; }
.info { padding: clamp(20px,4vw,56px); overflow-wrap: anywhere; min-width: 0; }
h1 { margin: 16px 0; font-size: clamp(26px,3vw,40px); line-height: 1.3; }
.place, a { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--color-text-secondary); }
.place i, .map { color: var(--action-ink); }
a { min-height: 44px; width: fit-content; text-decoration: none; font-weight: 600; }
a:hover { text-decoration: underline; }
.muted { margin: 6px 0; }
.btn { width: 100%; margin-top: 28px; }
@media (min-width: 800px) {
  .card { width: min(100%, 960px); grid-template-columns: 1fr 1fr; }
  .photo { aspect-ratio: auto; min-height: 410px; }
  .info { align-self: center; }
}
</style>
