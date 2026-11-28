<script setup>
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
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
    <p v-if="loading" class="muted">กำลังเปิดร้าน...</p>
    <p v-else-if="errorMessage" class="note">{{ errorMessage }}</p>
    <article v-else-if="shop" class="card">
      <div class="photo">
        <img v-if="coverUrl()" :src="coverUrl()" :alt="shop.name" />
      </div>
      <h1>{{ shop.name }}</h1>
      <p class="muted">{{ shop.province || 'ไม่ระบุ' }}</p>
      <p v-if="shop.address" class="muted">{{ shop.address }}</p>
      <a v-if="shop.map_url" class="map" :href="shop.map_url" target="_blank" rel="noopener">เปิดแผนที่</a>
      <button type="button" class="book" @click="book">จองคิว</button>
      <button type="button" class="back" @click="router.push('/')">กลับไปค้นหาร้าน</button>
    </article>
  </main>
</template>

<style scoped>
.intro { min-height: 100%; padding: 24px 16px 40px; background: #fff; }
.card { max-width: 520px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
.photo { border-radius: 18px; overflow: hidden; background: #f6eee9; aspect-ratio: 16 / 9; }
.photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
h1 { margin: 0; }
.muted { margin: 0; color: var(--color-text-muted); }
.map { color: inherit; }
.book, .back {
  border: none;
  border-radius: 999px;
  min-height: 44px;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
.book { background: #1d2433; color: #fff; }
.back { background: #fff; border: 1px solid var(--color-border); }
.note { padding: 12px; border-radius: 12px; background: #fdecec; }
</style>
