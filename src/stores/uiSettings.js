import { defineStore } from 'pinia'
import api from '../api/axios'
import { formatUiText } from '../utils/formatUiText'
import { resolveUiImageUrl } from '../utils/resolveUiImageUrl'
import { applyPageMeta } from '../utils/pageMeta'
import { logoIconVersion, syncShopIcons } from '../utils/shopManifest'
import { useShopFeaturesStore } from './shopFeatures'

const FALLBACK = {
  ui_brand_main: 'Nail',
  ui_brand_accent: 'Thuean',
  ui_tagline: 'จองคิวง่าย · สะสมแต้ม',
  ui_page_title: 'Nail Thuean',
  ui_logo_url: '',
  ui_hero_image_url: '',
  ui_color_primary: '#C4847A',
  ui_color_primary_dark: '#A66B62',
  ui_color_primary_light: '#F5E8E6',
}

function applyTheme(settings, shopSlug = '', shopName = '') {
  const root = document.documentElement
  const primary = settings.ui_color_primary || FALLBACK.ui_color_primary
  const dark = settings.ui_color_primary_dark || FALLBACK.ui_color_primary_dark
  const light = settings.ui_color_primary_light || FALLBACK.ui_color_primary_light
  root.style.setProperty('--color-primary', primary)
  root.style.setProperty('--color-primary-dark', dark)
  root.style.setProperty('--color-primary-light', light)

  const slug = shopSlug || (typeof localStorage !== 'undefined' ? localStorage.getItem('shopSlug') : '') || ''
  const pageTitle = settings.ui_page_title || FALLBACK.ui_page_title
  const title = pageTitle !== FALLBACK.ui_page_title ? pageTitle : (shopName || pageTitle)
  const description = settings.ui_tagline || FALLBACK.ui_tagline
  const image = resolveUiImageUrl(settings.ui_logo_url, slug)
  applyPageMeta({
    title,
    description,
    image,
    url: typeof window !== 'undefined' ? window.location.href : '',
  })
  if (slug) {
    syncShopIcons({
      shopSlug: slug,
      iconVersion: logoIconVersion(settings.ui_logo_url),
    })
  }
}

export const useUiSettingsStore = defineStore('uiSettings', {
  state: () => ({
    settings: { ...FALLBACK },
    loadedForSlug: '',
    loading: false,
  }),
  getters: {
    t: (state) => (key, vars) => formatUiText(state.settings[key] ?? '', vars),
    brandMain: (state) => state.settings.ui_brand_main || FALLBACK.ui_brand_main,
    brandAccent: (state) => state.settings.ui_brand_accent || FALLBACK.ui_brand_accent,
    tagline: (state) => state.settings.ui_tagline || FALLBACK.ui_tagline,
    logoUrl: (state) => resolveUiImageUrl(state.settings.ui_logo_url, state.loadedForSlug),
    heroImageUrl: (state) => resolveUiImageUrl(state.settings.ui_hero_image_url, state.loadedForSlug),
    showShopLocationNav: (state) => /^https?:\/\//i.test(String(state.settings.ui_shop_map_url || '').trim()),
    shopLocationNavLabel: (state) => state.settings.ui_shop_location_nav_label || 'ที่อยู่ร้าน',
    get: (state) => (key, fallback = '') => state.settings[key] ?? fallback,
  },
  actions: {
    async fetch(shopName = '') {
      this.loading = true
      try {
        const { data } = await api.get('/api/bookings/ui-settings')
        this.settings = { ...FALLBACK, ...(data || {}) }
        this.loadedForSlug = localStorage.getItem('shopSlug') || ''
        try {
          useShopFeaturesStore().applyFromUiSettings(data)
        } catch {
          /* pinia may not be ready in tests */
        }
        applyTheme(this.settings, this.loadedForSlug, shopName)
        return this.settings
      } catch (err) {
        const slug = (typeof localStorage !== 'undefined' ? localStorage.getItem('shopSlug') : '') || ''
        const code = err?.response?.data?.code
        // Mark loaded on permanent shop blocks so navigation doesn't retry forever.
        if (code === 'SHOP_USAGE_EXPIRED' || err?.response?.status === 403) {
          this.loadedForSlug = slug
        }
        applyTheme(FALLBACK, slug, shopName)
        return this.settings
      } finally {
        this.loading = false
      }
    },
    applyLocal(partial) {
      this.settings = { ...this.settings, ...partial }
      applyTheme(this.settings)
    },
    reset() {
      this.settings = { ...FALLBACK }
      this.loadedForSlug = ''
    },
  },
})
