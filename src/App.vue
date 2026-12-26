<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from './stores/auth'
import { useShopStore } from './stores/shop'
import AppUpdateBanner from './components/AppUpdateBanner.vue'
import { useAppUpdate } from './composables/useAppUpdate'
import {
  initPushNotificationsWhenReady,
} from './utils/pushNotifications'
import { syncShopManifestLink } from './utils/shopManifest'

const route = useRoute()
const shell = ref(null)
watch(() => route.path, () => shell.value?.scrollTo(0, 0), { flush: 'post' })
const auth = useAuthStore()
const shopStore = useShopStore()
const isBookingSiteRoute = computed(() => Boolean(route.meta.bookingSite))
const isWideRoute = computed(() => Boolean(route.meta.wide))
const isAdminRoute = computed(() => /\/admin$/.test(route.path) && !isBookingSiteRoute.value)
const isNavRoute = computed(() =>
  /\/(bookings|reviews|location|chat|profile)(\/|$)/.test(route.path) || /\/(membership|prizes)$/.test(route.path),
)
const { updateAvailable, reload } = useAppUpdate()

let stopPushListener = null

function syncManifestFromRoute() {
  syncShopManifestLink({
    shopSlug: route.params.shopSlug,
    shopName: route.params.shopSlug ? shopStore.shopName : undefined,
  })
}

function syncPushListener() {
  stopPushListener?.()
  stopPushListener = null
  if (!auth.isLoggedIn) return
  initPushNotificationsWhenReady()
    .then((stop) => {
      if (typeof stop === 'function') stopPushListener = stop
    })
    .catch(() => {})
}

function syncBookingSiteScroll() {
  document.documentElement.classList.toggle('booking-site-open', isBookingSiteRoute.value)
}

onMounted(() => {
  syncManifestFromRoute()
  syncPushListener()
  syncBookingSiteScroll()
})

onUnmounted(() => {
  stopPushListener?.()
  document.documentElement.classList.remove('booking-site-open')
})

watch(
  () => [route.params.shopSlug, shopStore.shop?.name],
  () => {
    syncManifestFromRoute()
  },
  { immediate: true },
)

watch(() => auth.isLoggedIn, () => {
  syncPushListener()
})

watch(isBookingSiteRoute, () => {
  syncBookingSiteScroll()
}, { immediate: true })
</script>

<template>
  <div
    ref="shell"
    class="app-shell"
    :class="{
      'app-shell--admin': isAdminRoute,
      'app-shell--nav': isNavRoute,
      'app-shell--booking-site': isBookingSiteRoute,
      'app-shell--wide': isWideRoute,
      'app-shell--standalone': !isWideRoute && !isAdminRoute && !isBookingSiteRoute && !isNavRoute,
    }"
  >
    <AppUpdateBanner :visible="updateAvailable" @reload="reload" />
    <router-view />
  </div>
</template>

<style>
.app-shell {
  height: 100%;
  width: 100%;
  max-width: var(--page-max-width);
  margin: 0 auto;
  background: var(--color-background);
  position: relative;
  isolation: isolate;
  overflow: hidden;
}

.app-shell--admin {
  max-width: none;
  width: 100%;
  overflow: hidden;
  box-sizing: border-box;
  background: var(--color-background);
}

.app-shell--booking-site {
  max-width: none;
  width: 100%;
  height: auto;
  min-height: 100%;
  overflow: visible;
  background: var(--bg, #fbf4f1);
}

.app-shell--wide {
  max-width: none;
  width: 100%;
  height: 100%;
  overflow-x: hidden;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior-y: contain;
  background: var(--color-background);
}

.app-shell--standalone {
  max-width: none;
  overflow-y: auto;
  background: var(--welcome-bg);
  overscroll-behavior-y: contain;
}

.app-shell--standalone .app-page {
  max-width: none;
  background: transparent;
}

@media (min-width: 900px) {
  .app-shell--nav {
    max-width: none;
    width: 100%;
  }

  .app-shell--nav .app-update-banner {
    left: var(--sidebar-width);
    transform: none;
    width: calc(100% - var(--sidebar-width));
  }

  .app-shell--admin .app-update-banner {
    left: 0;
    transform: none;
    width: 100%;
  }
}
</style>
