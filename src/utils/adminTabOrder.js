/** Keep in sync with backend/src/constants/adminTabOrder.js */
export const ADMIN_TAB_ORDER_DEFAULT = [
  'bookings',
  'calendar',
  'revenue',
  'services',
  'staff',
  'membership',
  'prizes',
  'settings',
  'ui',
  'blocks',
  'reviews',
  'renewal',
  'manual',
  'users',
]

export const ADMIN_TAB_ORDER_META = [
  { tabKey: 'bookings', featureKey: 'tab_bookings', label: 'จัดการคิว' },
  { tabKey: 'calendar', featureKey: 'tab_calendar', label: 'ปฏิทินจอง' },
  { tabKey: 'revenue', featureKey: 'tab_revenue', label: 'สรุปยอด' },
  { tabKey: 'services', featureKey: 'tab_services', label: 'บริการ' },
  { tabKey: 'staff', featureKey: 'feat_staff', label: 'ช่าง', orderOnly: true },
  { tabKey: 'membership', featureKey: 'feat_membership', label: 'เมมเบอร์', orderOnly: true },
  { tabKey: 'prizes', featureKey: 'feat_prize_draw', label: 'สุ่มรางวัล', orderOnly: true },
  { tabKey: 'settings', featureKey: 'tab_settings', label: 'ตั้งค่า' },
  { tabKey: 'ui', featureKey: 'tab_ui', label: 'UI' },
  { tabKey: 'blocks', featureKey: 'tab_blocks', label: 'เวลา' },
  { tabKey: 'reviews', featureKey: 'tab_reviews', label: 'รีวิว' },
  { tabKey: 'renewal', featureKey: 'tab_renewal', label: 'ต่ออายุ' },
  { tabKey: 'manual', featureKey: 'tab_manual', label: 'คู่มือ' },
  { tabKey: 'users', featureKey: 'tab_users', label: 'ผู้ใช้' },
]

export function normalizeAdminTabOrder(raw) {
  const known = new Set(ADMIN_TAB_ORDER_DEFAULT)
  const parts = Array.isArray(raw) ? raw : String(raw || '').split(',')
  const out = []
  const seen = new Set()
  for (const part of parts) {
    const key = String(part || '').trim()
    if (!known.has(key) || seen.has(key)) continue
    seen.add(key)
    out.push(key)
  }
  for (const key of ADMIN_TAB_ORDER_DEFAULT) {
    if (!seen.has(key)) out.push(key)
  }
  return out
}
