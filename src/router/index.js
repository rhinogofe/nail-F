import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { useShopStore } from '../stores/shop'
import { useUiSettingsStore } from '../stores/uiSettings'
import { useShopFeaturesStore } from '../stores/shopFeatures'

import NailDirectoryView from '../views/NailDirectoryView.vue'
import LoginView from '../views/LoginView.vue'
import BookingView from '../views/BookingView.vue'
import ProfileView from '../views/ProfileView.vue'
import ReviewsView from '../views/ReviewsView.vue'
import AdminView from '../views/AdminView.vue'
import PaymentView from '../views/PaymentView.vue'
import ChatView from '../views/ChatView.vue'
import ShopLocationView from '../views/ShopLocationView.vue'
import { dismissBlockingOverlays, scheduleOverlayCleanup } from '../utils/dismissBlockingOverlays'
import { releaseAllBodyScrollLocks } from '../utils/bodyScrollLock'
import { resetPageScroll } from '../utils/pageScroll'

const shopChildren = [
  { path: 'login', component: LoginView, meta: { guest: true } },
  { path: 'register-shop', component: () => import('../views/RegisterShopView.vue'), meta: { registerShop: true } },
  { path: 'bookings', component: BookingView, meta: { requiresAuth: true } },
  { path: 'reviews', component: ReviewsView, meta: { requiresAuth: true } },
  { path: 'location', component: ShopLocationView, meta: { requiresAuth: true } },
  { path: 'chat', component: ChatView, meta: { requiresAuth: true } },
  { path: 'profile', component: ProfileView, meta: { requiresAuth: true } },
  { path: 'membership/pay/:orderId', component: () => import('../views/MembershipPaymentView.vue'), meta: { requiresAuth: true } },
  { path: 'membership', component: () => import('../views/MembershipView.vue'), meta: { requiresAuth: true } },
  { path: 'prizes', component: () => import('../views/PrizeDrawView.vue'), meta: { requiresAuth: true } },
  { path: 'payment/:bookingId', component: PaymentView, meta: { requiresAuth: true } },
  { path: 'admin', component: AdminView, meta: { requiresAuth: true, requiresAdmin: true } },
  {
    path: 'booking-site/admin',
    component: () => import('../views/BookingSiteAdminView.vue'),
    meta: { requiresAuth: true, requiresAdmin: true, bookingSite: true },
  },
  {
    path: 'booking-site',
    component: () => import('../views/BookingSiteView.vue'),
    meta: { bookingSite: true },
  },
  { path: 'auth/callback', component: LoginView, meta: { guest: true } },
  {
    path: '',
    component: () => import('../views/ShopIntroView.vue'),
    meta: { wide: true },
    beforeEnter: (to) => {
      const auth = useAuthStore()
      if (auth.isLoggedIn) return `/${to.params.shopSlug}/bookings`
      return true
    },
  },
]

const router = createRouter({
  history: createWebHistory(),
  // iOS PWA restores stale scroll offsets on back navigation, which leaves the
  // sticky header pushed off-screen and swallows taps until the user scrolls.
  scrollBehavior(to) {
    if (to.hash) return { el: to.hash }
    return { left: 0, top: 0 }
  },
  routes: [
    { path: '/', component: NailDirectoryView, meta: { wide: true } },
    {
      path: '/:shopSlug',
      children: shopChildren,
    },
    // Legacy redirects
    { path: '/login', redirect: '/default/login' },
    { path: '/bookings', redirect: '/default/bookings' },
    { path: '/reviews', redirect: '/default/reviews' },
    { path: '/location', redirect: '/default/location' },
    { path: '/chat', redirect: '/default/chat' },
    { path: '/profile', redirect: '/default/profile' },
    { path: '/membership', redirect: '/default/membership' },
    { path: '/admin', redirect: '/default/admin' },
    { path: '/auth/callback', redirect: '/default/auth/callback' },
    { path: '/register-shop', redirect: '/default/register-shop' },
    { path: '/payment/:bookingId', redirect: (to) => `/default/payment/${to.params.bookingId}` },
  ],
})

function shopPath(shopSlug, suffix) {
  return `/${shopSlug}${suffix}`
}

router.beforeEach(async (to) => {
  releaseAllBodyScrollLocks()
  dismissBlockingOverlays()
  const auth = useAuthStore()
  const shopStore = useShopStore()
  const uiStore = useUiSettingsStore()
  const shopFeatures = useShopFeaturesStore()
  const shopSlug = to.params.shopSlug

  if (!shopSlug) {
    // Directory / non-shop routes: drop stale shop payload so the next shop
    // entry always reloads (avoids carrying usage_expired from a previous branch).
    shopStore.invalidateActiveShop()
  }

  if (shopSlug) {
    // Compare the loaded shop object, not just setSlug() — openShop/bookShop
    // updates slug before navigation while shop may still be the previous branch.
    if (!shopStore.shop || shopStore.shop.slug !== shopSlug) {
      try {
        await shopStore.loadShop(shopSlug)
      } catch {
        return '/'
      }
    }
    // Expired shops block public APIs (403). Skip the fetch so we don't spam
    // ui-settings during navigation — especially when a logged-in user would
    // otherwise bounce bookings ↔ login forever.
    if (shopStore.shop?.usage_expired) {
      if (auth.token && !auth.user) {
        await auth.fetchMe(shopSlug).catch(() => null)
      }
      const canAdmin = auth.canAccessShopAdmin(shopSlug)
      if (!canAdmin) {
        shopStore.error = shopStore.error || 'สาขานี้หมดระยะเวลาใช้งานแล้ว กรุณาติดต่อผู้ดูแลระบบ'
        // Stay on login/register; never bounce logged-in users back to bookings.
        if (!to.meta.guest && !to.meta.registerShop) {
          return shopPath(shopSlug, '/login')
        }
        return true
      }
    } else if (!uiStore.loadedForSlug || uiStore.loadedForSlug !== shopSlug) {
      await uiStore.fetch(shopStore.shopName).catch(() => null)
    }

    const pathSuffix = to.path.replace(`/${shopSlug}`, '') || '/'
    if (pathSuffix.endsWith('/reviews') && !shopFeatures.navReviews) {
      return shopPath(shopSlug, '/bookings')
    }
    if (pathSuffix.endsWith('/location') && (!shopFeatures.navLocation || !uiStore.showShopLocationNav)) {
      return shopPath(shopSlug, '/bookings')
    }
    if (pathSuffix.endsWith('/chat') && !shopFeatures.navChat) {
      return shopPath(shopSlug, '/bookings')
    }
    if ((pathSuffix === '/membership' || pathSuffix.startsWith('/membership/')) && !shopFeatures.membershipEnabled) {
      return shopPath(shopSlug, '/bookings')
    }
    if (pathSuffix === '/prizes' && !shopFeatures.prizeDrawEnabled) {
      return shopPath(shopSlug, '/bookings')
    }
    const isBookingSitePath = pathSuffix === '/booking-site' || pathSuffix.startsWith('/booking-site/')
    if (isBookingSitePath && !shopFeatures.bookingSiteEnabled) {
      if (pathSuffix.startsWith('/booking-site/admin')) {
        return shopPath(shopSlug, '/admin')
      }
      return shopPath(shopSlug, '/bookings')
    }
  }

  // แต้มแยกตามสาขา — โหลด /me เมื่อยังไม่มี user หรือเพิ่งสลับร้าน
  if (auth.token && !auth.user) {
    try {
      await auth.fetchMe(shopSlug || '')
    } catch {
      if (shopSlug) return shopPath(shopSlug, '/login')
      return '/'
    }
  } else if (auth.token && shopSlug && auth.meShopSlug !== shopSlug) {
    await auth.fetchMe(shopSlug).catch(() => null)
  }

  if (to.meta.requiresAuth && !auth.isLoggedIn) {
    if (shopSlug) return shopPath(shopSlug, '/login')
    return '/'
  }
  if (to.meta.requiresAdmin && !auth.canAccessShopAdmin(shopSlug)) {
    if (shopSlug) return shopPath(shopSlug, '/bookings')
    return '/'
  }
  if (to.meta.guest && auth.isLoggedIn && !to.meta.registerShop) {
    // Stay on login when the branch is expired for non-admins (avoids redirect loop).
    if (shopSlug && shopStore.shop?.usage_expired && !auth.canAccessShopAdmin(shopSlug)) {
      return true
    }
    if (shopSlug) return shopPath(shopSlug, '/bookings')
    return '/'
  }

  return true
})

router.afterEach(() => {
  releaseAllBodyScrollLocks()
  dismissBlockingOverlays()
  scheduleOverlayCleanup()
  resetPageScroll()
})

export default router
