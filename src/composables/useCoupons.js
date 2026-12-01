import { ref, computed } from 'vue'
import Swal from 'sweetalert2'
import api from '../api/axios'
import { useAuthStore } from '../stores/auth'

const DEFAULT_COUPON = {
  discountPercent: 20,
  requiredPoints: 100,
  completionPoints: 10,
  manualCompletionPoints: false,
  offers: [],
}

function offerLabel(offer) {
  const days = Number(offer?.valid_days)
  const life = Number.isInteger(days) && days > 0 ? ` · ใช้ได้ ${days} วัน` : ''
  return `${offer.name} · ลด ${offer.discount_percent}% · ${Number(offer.required_points).toLocaleString('th-TH')} แต้ม${life}`
}

function formatExpiry(iso) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('th-TH', { dateStyle: 'medium' })
}

function couponStatusLine(coupon) {
  if (coupon.expires_at && new Date(coupon.expires_at).getTime() <= Date.now()) {
    return 'หมดอายุแล้ว'
  }
  const until = formatExpiry(coupon.expires_at)
  return until ? `ใช้ได้ถึง ${until}` : 'ไม่หมดอายุ'
}

export function useCoupons() {
  const auth = useAuthStore()
  const myCoupons = ref([])
  const couponSettings = ref({ ...DEFAULT_COUPON })
  const settingsLoaded = ref(false)

  const couponOffers = computed(() => couponSettings.value.offers || [])
  const canRedeem = computed(() => {
    const points = Number(auth.user?.total_points ?? 0)
    return couponOffers.value.some((item) => points >= Number(item.required_points))
  })

  async function loadCouponSettings() {
    try {
      const { data } = await api.get('/api/coupons/settings')
      const offers = Array.isArray(data?.offers) ? data.offers : []
      const first = offers[0]
      couponSettings.value = {
        discountPercent: Number(first?.discount_percent || data?.discount_percent) || DEFAULT_COUPON.discountPercent,
        requiredPoints: Number(first?.required_points || data?.required_points) || DEFAULT_COUPON.requiredPoints,
        completionPoints: Number(data?.completion_points ?? DEFAULT_COUPON.completionPoints),
        manualCompletionPoints: Boolean(data?.manual_completion_points),
        offers,
      }
      settingsLoaded.value = true
    } catch {
      couponSettings.value = { ...DEFAULT_COUPON, offers: [] }
    }
  }

  async function loadMyCoupons() {
    try {
      const { data } = await api.get('/api/coupons/my')
      myCoupons.value = (data || []).filter((c) => !c.is_used)
    } catch {
      myCoupons.value = []
    }
  }

  async function ensureCouponSettings() {
    if (!settingsLoaded.value) await loadCouponSettings()
  }

  async function pickOffer() {
    const offers = couponOffers.value
    if (!offers.length) return null
    if (offers.length === 1) {
      const offer = offers[0]
      const result = await Swal.fire({
        title: `แลก${offer.name}`,
        text: `${offerLabel(offer)} ใช่หรือไม่?`,
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: 'แลกคูปอง',
        cancelButtonText: 'ยกเลิก',
      })
      return result.isConfirmed ? offer : null
    }
    const inputOptions = Object.fromEntries(offers.map((item) => [item.id, offerLabel(item)]))
    const result = await Swal.fire({
      title: 'เลือกคูปองที่จะแลก',
      input: 'select',
      inputOptions,
      inputPlaceholder: 'เลือกแบบคูปอง',
      showCancelButton: true,
      confirmButtonText: 'แลกคูปอง',
      cancelButtonText: 'ยกเลิก',
      inputValidator: (value) => (value ? undefined : 'เลือกคูปอง'),
    })
    if (!result.isConfirmed) return null
    return offers.find((item) => String(item.id) === String(result.value)) || null
  }

  async function redeemCoupon() {
    await ensureCouponSettings()
    const offer = await pickOffer()
    if (!offer) return
    try {
      const { data } = await api.post('/api/coupons/redeem', { offer_id: offer.id })
      await auth.fetchMe()
      await loadMyCoupons()
      const until = formatExpiry(data?.coupon?.expires_at)
      await Swal.fire({
        title: 'แลกคูปองสำเร็จ',
        html: `รหัสคูปองของคุณ:<br><strong style="font-size:22px">${data?.coupon?.coupon_code || '-'}</strong><br><span style="color:#64748b">ส่วนลด ${data?.coupon?.discount_percent ?? offer.discount_percent}%${until ? `<br>ใช้ได้ถึง ${until}` : ''}</span>`,
        icon: 'success',
      })
    } catch (error) {
      await Swal.fire({
        title: 'แลกคูปองไม่สำเร็จ',
        text: error?.response?.data?.error || 'เกิดข้อผิดพลาด',
        icon: 'error',
      })
    }
  }

  async function showMyCoupons() {
    await loadMyCoupons()
    const html = myCoupons.value.length
      ? myCoupons.value.map((c) =>
          `<div style="padding:8px 0;border-bottom:1px solid #eee;text-align:left">
            <strong>${c.coupon_code}</strong><br/>${c.offer_name ? `${c.offer_name} · ` : ''}ส่วนลด ${c.discount_percent}%<br/><span style="color:#64748b">${couponStatusLine(c)}</span>
          </div>`).join('')
      : '<p>ยังไม่มีคูปอง</p>'
    await Swal.fire({
      title: 'คูปองของฉัน',
      html: `<div style="max-height:240px;overflow:auto">${html}</div>`,
      confirmButtonText: 'ปิด',
    })
  }

  return {
    myCoupons,
    couponSettings,
    couponOffers,
    canRedeem,
    loadCouponSettings,
    loadMyCoupons,
    redeemCoupon,
    showMyCoupons,
  }
}
