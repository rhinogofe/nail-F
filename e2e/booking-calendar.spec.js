import { test, expect } from '@playwright/test'
import { adminApi } from './helpers/adminSettings.js'

function bangkokYmd(offset = 0) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
  const [y, m, d] = today.split('-').map(Number)
  const dt = new Date(y, m - 1, d + offset)
  const yy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

async function openCalendar(page) {
  await page.goto('/default/admin')
  const nav = page.getByRole('navigation', { name: 'เมนูแอดมิน' })
  await expect(nav).toBeVisible({ timeout: 15000 })
  await nav.getByRole('button', { name: 'ปฏิทินจอง' }).click()
  const calendar = page.getByRole('region', { name: 'ปฏิทินจอง' })
  await expect(calendar).toBeVisible()
  const shopTab = calendar.getByRole('tab', { name: 'ทั้งร้าน' })
  if (await shopTab.count()) {
    await shopTab.click()
  }
  await expect(calendar.getByText('กำลังโหลดปฏิทิน…')).toHaveCount(0, { timeout: 15000 })
  return calendar
}

async function restoreDayHours(page, day, original) {
  const current = await adminApi(page, 'GET', `/api/admin/day-hours/${day}`)
  const rows = Array.isArray(current.data) ? current.data : []
  for (const row of rows) {
    await adminApi(page, 'DELETE', `/api/admin/day-hours/${row.id}`)
  }
  for (const row of original || []) {
    await adminApi(page, 'POST', '/api/admin/day-hours', {
      schedule_date: day,
      start_hour: row.start_hour,
      start_minute: row.start_minute ?? 0,
      end_hour: row.end_hour,
      end_minute: row.end_minute ?? 0,
    })
  }
}

test.describe('ปฏิทินจอง', () => {
  test('loads timeline, legend, and day-hours editor', async ({ page }) => {
    const calendar = await openCalendar(page)
    await expect(calendar.getByRole('heading', { name: /ปฏิทินจอง/ })).toBeVisible()
    await expect(calendar.getByText('ว่าง (แบบลูกค้า)')).toBeVisible()
    await expect(calendar.getByText('ปิดไม่ให้จอง', { exact: true })).toBeVisible()

    const day = bangkokYmd(0)
    const before = await adminApi(page, 'GET', `/api/admin/day-hours/${day}`)
    const original = Array.isArray(before.data) ? before.data : []
    try {
      await calendar.getByRole('button', { name: 'แก้ไขเวลาทั้งวัน' }).first().click()
      const drawer = page.getByRole('dialog')
      await expect(drawer.getByRole('heading', { name: 'แก้ไขเวลาทั้งวัน' })).toBeVisible()
      await expect(drawer.getByText('กำลังสร้างช่วงเวลา…')).toHaveCount(0, { timeout: 15000 })
      await drawer.locator('.drawer-foot').getByRole('button', { name: 'ปิด', exact: true }).click()
      await expect(drawer).toHaveCount(0)
    } finally {
      await restoreDayHours(page, day, original)
    }
  })

  test('clicking a red outside-hours bar can open that time', async ({ page }) => {
    const calendar = await openCalendar(page)
    const day = bangkokYmd(2)
    const month = day.slice(0, 7)

    const before = await adminApi(page, 'GET', `/api/admin/day-hours/${day}`)
    expect(before.status).toBe(200)
    const original = Array.isArray(before.data) ? before.data : []
    const createdIds = []

    const restore = async () => {
      const current = await adminApi(page, 'GET', `/api/admin/day-hours/${day}`)
      const rows = Array.isArray(current.data) ? current.data : []
      for (const row of rows) {
        await adminApi(page, 'DELETE', `/api/admin/day-hours/${row.id}`)
      }
      for (const row of original) {
        await adminApi(page, 'POST', '/api/admin/day-hours', {
          schedule_date: day,
          start_hour: row.start_hour,
          start_minute: row.start_minute ?? 0,
          end_hour: row.end_hour,
          end_minute: row.end_minute ?? 0,
        })
      }
    }

    try {
      for (const row of original) {
        await adminApi(page, 'DELETE', `/api/admin/day-hours/${row.id}`)
      }
      const seeded = await adminApi(page, 'POST', '/api/admin/day-hours', {
        schedule_date: day,
        start_hour: 10,
        start_minute: 30,
        end_hour: 11,
        end_minute: 30,
      })
      expect(seeded.status, JSON.stringify(seeded.data)).toBe(201)
      createdIds.push(seeded.data.id)

      await calendar.getByRole('button', { name: 'รีเฟรช' }).click()
      await expect(calendar.getByText('กำลังโหลดปฏิทิน…')).toHaveCount(0, { timeout: 15000 })

      const col = calendar.locator('.day-col').nth(2)
      await expect(col.locator('.blocked-bar').last()).toBeVisible({ timeout: 10000 })
      await col.locator('.blocked-bar').last().click({ position: { x: 12, y: 8 } })

      const drawer = page.getByRole('dialog')
      await expect(drawer.getByRole('button', { name: 'เปิดให้จองช่วงนี้' }).first()).toBeVisible()
      await drawer.getByRole('button', { name: 'เปิดให้จองช่วงนี้' }).first().click()
      await page.locator('.swal2-popup').getByRole('button', { name: 'เปิดให้จอง' }).click()
      await expect(page.locator('.swal2-popup')).toHaveCount(0, { timeout: 10000 })
      await expect(drawer.getByRole('button', { name: 'เพิ่มคิว' })).toBeVisible({ timeout: 10000 })

      const after = await adminApi(page, 'GET', `/api/admin/day-hours/${day}`)
      const windows = Array.isArray(after.data) ? after.data : []
      expect(
        windows.some((w) => Number(w.start_hour) === 11 && Number(w.start_minute ?? 0) === 30),
        `expected 11:30 window, got ${JSON.stringify(windows)}`
      ).toBeTruthy()
    } finally {
      await restore()
      void createdIds
      void month
    }
  })

  test('mobile keeps desktop-sized day columns and scrolls sideways', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const calendar = await openCalendar(page)
    const col = calendar.locator('.day-col').first()
    await expect(col).toBeVisible()
    const width = await col.evaluate((el) => Math.round(el.getBoundingClientRect().width))
    expect(width).toBeGreaterThanOrEqual(120)
    const scroll = calendar.locator('.cal-scroll')
    const canScrollX = await scroll.evaluate((el) => el.scrollWidth > el.clientWidth + 8)
    expect(canScrollX).toBeTruthy()
  })
})
