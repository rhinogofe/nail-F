const DEFAULT_LINE_CHAT_URL = 'https://line.me'

export function normalizeLineChatUrl(raw) {
  return String(raw || '').trim()
}

/** แสดงปุ่มติดต่อเมื่อร้านตั้งลิงก์ LINE เอง (ไม่ใช่ค่าเริ่มต้น https://line.me เฉย ๆ) */
export function isShopLineChatConfigured(raw) {
  const url = normalizeLineChatUrl(raw)
  if (!url) return false
  const lowered = url.replace(/\/$/, '').toLowerCase()
  if (lowered === DEFAULT_LINE_CHAT_URL) return false
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}