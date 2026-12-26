<script setup>
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { useChatUnread } from '../composables/useChatUnread'
import { useUiSettingsStore } from '../stores/uiSettings'
import { useShopFeaturesStore } from '../stores/shopFeatures'

defineProps({
  active: {
    type: String,
    default: 'bookings',
  },
})

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const ui = useUiSettingsStore()
const shopFeatures = useShopFeaturesStore()
const { unreadCount } = useChatUnread()

const shopSlug = computed(() => route.params.shopSlug || localStorage.getItem('shopSlug') || 'default')
const showAdminNav = computed(() => auth.canAccessShopAdmin(shopSlug.value))
const showReviewsNav = computed(() => shopFeatures.navReviews)
const showLocationNav = computed(() => shopFeatures.navLocation && ui.showShopLocationNav)
const showChatNav = computed(() => shopFeatures.navChat)
const showMembershipNav = computed(() => shopFeatures.membershipEnabled)
const showPrizeNav = computed(() => shopFeatures.prizeDrawEnabled)
const locationNavLabel = computed(() => ui.shopLocationNavLabel)

const items = computed(() => [
  { key: 'bookings', icon: 'calendar', label: 'จอง' },
  { key: 'reviews', icon: 'star', label: 'รีวิว', hidden: !showReviewsNav.value },
  { key: 'location', icon: 'map-pin', label: locationNavLabel.value, hidden: !showLocationNav.value },
  { key: 'chat', icon: 'message-circle', label: 'แชท', hidden: !showChatNav.value },
  { key: 'membership', icon: 'id', label: 'เมมเบอร์', hidden: !showMembershipNav.value },
  { key: 'prizes', icon: 'gift', label: 'สุ่มรางวัล', hidden: !showPrizeNav.value },
  { key: 'profile', icon: 'user', label: 'บัญชี' },
  { key: 'admin', icon: 'shield', label: 'แอดมิน', hidden: !showAdminNav.value },
].filter(item => !item.hidden))

function go(path) {
  const target = `/${shopSlug.value}${path}`
  if (route.path === target) return
  router.replace(target)
}
</script>

<template>
  <nav class="bottom-nav" aria-label="เมนูหลัก">
    <RouterLink to="/" class="nav-brand" aria-label="กลับไปค้นหาร้าน">
      <i class="ti ti-building-store" aria-hidden="true"></i> ค้นหาร้าน <i class="ti ti-chevron-right" aria-hidden="true"></i>
    </RouterLink>
    <button
      v-for="item in items"
      :key="item.key"
      type="button"
      class="nav-item"
      :class="{ active: active === item.key }"
      :aria-current="active === item.key ? 'page' : undefined"
      @click="go('/' + item.key)"
    >
      <i class="ti" :class="'ti-' + item.icon" aria-hidden="true"></i>
      <span class="nav-label">{{ item.label }}</span>
      <span v-if="item.key === 'chat' && unreadCount > 0" class="nav-badge">{{ unreadCount > 99 ? '99+' : unreadCount }}</span>
    </button>
  </nav>
</template>

<style scoped>
.bottom-nav {
  position: fixed;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%);
  width: 100%;
  max-width: var(--page-max-width);
  min-height: var(--bottom-nav-total);
  padding: 0 env(safe-area-inset-right) var(--bottom-nav-safe) env(safe-area-inset-left);
  background: color-mix(in srgb, var(--color-surface-elevated) 92%, transparent);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  border-top: 1px solid var(--color-border);
  box-shadow: var(--shadow-nav);
  display: flex;
  z-index: var(--z-nav);
}

.nav-item {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  font-size: var(--text-label);
  font-weight: 500;
  color: var(--color-text-secondary);
  background: none;
  border: none;
  cursor: pointer;
  font-family: inherit;
  transition: color var(--transition);
  position: relative;
  min-height: var(--bottom-nav-height);
  padding: var(--space-1) var(--space-1) var(--space-2);
}

.nav-item i {
  font-size: 22px;
  line-height: 1;
}

.nav-label {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nav-item.active {
  color: var(--action-ink);
  font-weight: 600;
  background: color-mix(in srgb, var(--color-primary-light) 65%, transparent);
  border-radius: 0;
  box-shadow: inset 0 3px var(--action-fill);
}

.nav-item.active i {
  transform: translateY(-1px);
}

.nav-item:active:not(.active) {
  transform: scale(0.96);
}

@media (prefers-reduced-motion: reduce) {
  .nav-item.active i {
    transform: none;
  }
}

.nav-badge {
  position: absolute;
  top: 6px;
  left: calc(50% + 10px);
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: var(--radius-pill);
  background: var(--color-error);
  color: var(--color-on-primary);
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  display: grid;
  place-items: center;
  box-shadow: 0 0 0 2px var(--color-surface-elevated);
}

@media (hover: hover) {
  .nav-item:hover:not(.active) {
    color: var(--color-text-secondary);
  }
}

.nav-brand { display: none; }

@media (max-width: 899px) {
  .nav-item { padding: 4px 0; }
  .nav-label {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    white-space: normal;
    overflow-wrap: anywhere;
    line-height: 1.4;
  }
  .nav-badge {
    top: 4px;
    left: auto;
    right: max(1px, calc(50% - 25px));
    padding-inline: 3px;
  }
}

@media (max-width: 419px) {
  .bottom-nav:has(.nav-item:nth-last-child(n+7)) .nav-item {
    font-size: clamp(11px, 3vw, 12px);
    font-weight: 500;
  }
}

@media (min-width: 900px) {
  .nav-brand {
    display: flex;
    align-items: center;
    gap: 12px;
    text-decoration: none;
    color: var(--action-ink);
    font-size: 17px;
    font-weight: 600;
    padding: 12px 12px 24px;
    margin-bottom: 16px;
    border-bottom: 1px solid var(--color-border);
  }
  .nav-brand i { font-size: 22px; }
  .nav-brand .ti-chevron-right { margin-left: auto; font-size: 16px; }
  .bottom-nav {
    top: 0;
    bottom: 0;
    left: 0;
    transform: none;
    width: var(--sidebar-width);
    max-width: none;
    min-height: 100svh;
    height: 100svh;
    flex-direction: column;
    justify-content: flex-start;
    gap: var(--space-1);
    padding: var(--space-4) var(--space-3);
    padding-top: max(var(--space-5), env(safe-area-inset-top, 0px));
    padding-bottom: max(var(--space-4), env(safe-area-inset-bottom, 0px));
    border-top: none;
    border-right: 1px solid var(--color-border);
    box-shadow: none;
    background: var(--color-surface-elevated);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    overflow-y: auto;
  }

  .nav-item {
    flex: 0 0 auto;
    flex-direction: row;
    justify-content: flex-start;
    gap: var(--space-3);
    width: 100%;
    min-height: 50px;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    font-size: 15px;
  }

  .nav-item.active {
    border-radius: var(--radius-md);
    box-shadow: none;
    margin: 0;
    padding: var(--space-2) var(--space-3);
  }

  .nav-item.active i {
    transform: none;
  }

  .nav-badge {
    top: 50%;
    left: auto;
    right: var(--space-2);
    transform: translateY(-50%);
  }

  @media (hover: hover) {
    .nav-item:hover:not(.active) {
      background: color-mix(in srgb, var(--color-primary-light) 45%, transparent);
      color: var(--color-text-primary);
    }
  }
}
</style>
