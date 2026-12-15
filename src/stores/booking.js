import { defineStore } from 'pinia'
import api from '../api/axios'
import { normalizeBookingOptionsResponse } from '../utils/bookingOptionsResponse'
import { normalizeShopOpenHour, normalizeShopLastBookingHour, normalizeBookingSlotHours, resolveEffectiveMinGapMinutes } from '../utils/bookingSlots'

function toLocalYmd(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function parseYmd(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function normalizeDateKey(value) {
  if (!value) return ''
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
    return toLocalYmd(new Date(value))
  }
  return toLocalYmd(new Date(value))
}

export const useBookingStore = defineStore('booking', {
  state: () => ({
    bookingsByDate: {},
    blocksByDate: {},
    extraHoursByDate: {},
    dayHoursByDate: {},
    dayClosedByDate: {},
    /** { [ymd]: 'open' | 'full' } จาก API strip-availability */
    stripAvailabilityByDate: {},
    /** { [ymd]: { shop: boolean, staffIds: string[] } } */
    dayClosuresByDate: {},
    nailOptions: [],
    allNailOptions: [],
    serviceCategories: [],
    serviceLocations: [],
    staff: [],
    myBookings: [],
    loading: false,
    shopOpenHour: 9,
    shopLastBookingHour: 18,
    bookingSlotHours: 2,
    extendBookingByServices: false,
    extendBookingPastClose: false,
    bookingMinGapEnabled: false,
    bookingMinGapMinutes: 60,
    advanceDays: 30,
    bookUntilDate: '',
    advanceExtendEnabled: true,
    bookingDisplayMode: 'slots_2h',
    unpaidAutoCancelEnabled: true,
    unpaidExpireHours: 24,
  }),
  getters: {
    effectiveMinGapMinutes: (state) =>
      resolveEffectiveMinGapMinutes(state.bookingMinGapEnabled, state.bookingMinGapMinutes),
  },
  actions: {
    async fetchByDate(date, { silent = false } = {}) {
      if (!date) return []
      if (!silent) this.loading = true
      try {
        const { data } = await api.get('/api/bookings', { params: { date } })
        if (Array.isArray(data)) {
          this.bookingsByDate[date] = data
          if (!this.blocksByDate[date]) this.blocksByDate[date] = []
          return data
        }

        this.bookingsByDate[date] = data.bookings || []
        this.blocksByDate[date] = (data.blocks || []).map((item) => ({
          ...item,
          block_date: normalizeDateKey(item.block_date),
        }))
        return this.bookingsByDate[date]
      } finally {
        if (!silent) this.loading = false
      }
    },
    async fetchStripAvailability(from, to, staffId) {
      if (!from || !to) return {}
      const params = { from, to }
      if (staffId) params.staff_id = staffId
      try {
        const { data } = await api.get('/api/bookings/strip-availability', { params })
        const days = data?.days && typeof data.days === 'object' ? data.days : {}
        this.stripAvailabilityByDate = { ...days }
        return days
      } catch (err) {
        if (err?.response?.status === 403) {
          this.stripAvailabilityByDate = {}
        }
        throw err
      }
    },
    async fetchDayHoursRange(from, to, staffId) {
      if (!from || !to) return []
      const params = { from, to }
      if (staffId) params.staff_id = staffId
      const { data } = await api.get('/api/bookings/day-hours', { params })
      const next = { ...this.dayHoursByDate }
      const dateCursor = parseYmd(from)
      const toDate = parseYmd(to)
      while (dateCursor <= toDate) {
        const key = toLocalYmd(dateCursor)
        next[key] = []
        dateCursor.setDate(dateCursor.getDate() + 1)
      }
      for (const row of data || []) {
        const key = normalizeDateKey(row.schedule_date)
        if (!next[key]) next[key] = []
        next[key].push({
          ...row,
          start_hour: Number(row.start_hour),
          start_minute: Number(row.start_minute ?? 0),
          end_hour: Number(row.end_hour),
          end_minute: Number(row.end_minute ?? 0),
        })
      }
      this.dayHoursByDate = next
      return data
    },
    async fetchBlocksRange(from, to) {
      const { data } = await api.get('/api/bookings/blocks', { params: { from, to } })
      const fromDate = parseYmd(from)
      const toDate = parseYmd(to)
      const dateCursor = new Date(fromDate)
      while (dateCursor <= toDate) {
        const key = toLocalYmd(dateCursor)
        this.blocksByDate[key] = []
        dateCursor.setDate(dateCursor.getDate() + 1)
      }

      for (const item of data || []) {
        const key = normalizeDateKey(item.block_date)
        if (!this.blocksByDate[key]) this.blocksByDate[key] = []
        this.blocksByDate[key].push({ ...item, block_date: key })
      }
      return data
    },
    async fetchDayClosuresRange(from, to) {
      const { data } = await api.get('/api/bookings/day-closures', { params: { from, to } })
      const next = { ...this.dayClosuresByDate }
      const fromDate = parseYmd(from)
      const toDate = parseYmd(to)
      const dateCursor = new Date(fromDate)
      while (dateCursor <= toDate) {
        const key = toLocalYmd(dateCursor)
        next[key] = { shop: false, staffIds: [] }
        dateCursor.setDate(dateCursor.getDate() + 1)
      }
      for (const item of data || []) {
        const key = normalizeDateKey(item.schedule_date)
        if (!next[key]) next[key] = { shop: false, staffIds: [] }
        if (!item.staff_id) {
          next[key].shop = true
        } else {
          const sid = String(item.staff_id)
          if (!next[key].staffIds.includes(sid)) next[key].staffIds.push(sid)
        }
      }
      this.dayClosuresByDate = next
      return data
    },
    async fetchDayHoursForDate(date, staffId) {
      if (!date) return []
      try {
        const params = { date }
        if (staffId) params.staff_id = staffId
        const [hoursRes, closedRes] = await Promise.all([
          api.get('/api/bookings/day-hours', { params }),
          api.get('/api/bookings/day-closure', { params }),
        ])
        const data = hoursRes.data
        const rows = (data || []).map((row) => ({
          ...row,
          start_hour: Number(row.start_hour),
          start_minute: Number(row.start_minute ?? 0),
          end_hour: Number(row.end_hour),
          end_minute: Number(row.end_minute ?? 0),
        }))
        this.dayHoursByDate = { ...this.dayHoursByDate, [date]: rows }
        this.dayClosedByDate = { ...this.dayClosedByDate, [date]: Boolean(closedRes.data?.closed) }
        return rows
      } catch {
        this.dayHoursByDate = { ...this.dayHoursByDate, [date]: [] }
        this.dayClosedByDate = { ...this.dayClosedByDate, [date]: false }
        return []
      }
    },
    async fetchExtraHoursRange(from, to) {
      const { data } = await api.get('/api/bookings/extra-hours', { params: { from, to } })
      const fromDate = parseYmd(from)
      const toDate = parseYmd(to)
      const dateCursor = new Date(fromDate)
      while (dateCursor <= toDate) {
        const key = toLocalYmd(dateCursor)
        this.extraHoursByDate[key] = []
        dateCursor.setDate(dateCursor.getDate() + 1)
      }

      for (const item of data || []) {
        const key = normalizeDateKey(item.extra_date)
        if (!this.extraHoursByDate[key]) this.extraHoursByDate[key] = []
        this.extraHoursByDate[key].push({ ...item, extra_date: key })
      }
      return data
    },
    async fetchStaff() {
      const { data } = await api.get('/api/bookings/staff')
      this.staff = Array.isArray(data) ? data : []
      return this.staff
    },
    async bookSlot(booking_date, slotOrHour, option_ids, staff_id) {
      const payload = typeof slotOrHour === 'object' && slotOrHour != null
        ? {
          booking_date,
          start_hour: slotOrHour.startHour,
          start_minute: slotOrHour.startMinute ?? 0,
          end_hour: slotOrHour.endHour,
          end_minute: slotOrHour.endMinute ?? 0,
          option_ids: option_ids || [],
        }
        : {
          booking_date,
          start_hour: slotOrHour,
          option_ids: option_ids || [],
        }
      if (staff_id) payload.staff_id = staff_id
      const { data } = await api.post('/api/bookings', payload)
      await this.fetchByDate(booking_date)
      await this.fetchMyBookings()
      return data?.booking
    },
    async fetchNailOptions(date) {
      const params = date ? { date } : {}
      const { data } = await api.get('/api/bookings/options', { params })
      const normalized = normalizeBookingOptionsResponse(data)
      this.serviceCategories = normalized.categories
      this.nailOptions = normalized.options
      this.serviceLocations = normalized.locations
      return this.nailOptions
    },
    async fetchAllNailOptions() {
      try {
        const { data } = await api.get('/api/bookings/options')
        const normalized = normalizeBookingOptionsResponse(data)
        this.allNailOptions = normalized.options
        this.serviceLocations = normalized.locations
        return this.allNailOptions
      } catch {
        return this.allNailOptions
      }
    },
    async cancelBooking(bookingId, date) {
      await api.delete(`/api/bookings/${bookingId}`)
      if (date) await this.fetchByDate(date)
      await this.fetchMyBookings()
    },
    async fetchMyBookings() {
      const { data } = await api.get('/api/bookings/my')
      this.myBookings = data
      return data
    },
    async fetchShopHours() {
      try {
        const { data } = await api.get('/api/bookings/shop-hours')
        this.shopOpenHour = normalizeShopOpenHour(data.open_hour)
        this.shopLastBookingHour = normalizeShopLastBookingHour(
          data.last_booking_hour,
          this.shopOpenHour,
          data.slot_hours
        )
        this.bookingSlotHours = normalizeBookingSlotHours(data.slot_hours)
        this.extendBookingByServices = data.extend_booking_by_services === true
        this.extendBookingPastClose = data.extend_booking_past_close === true
        this.bookingMinGapEnabled = data.booking_min_gap_enabled === true
        this.bookingMinGapMinutes = Number(data.booking_min_gap_minutes) || 60
      } catch {
        // ใช้ค่า default ถ้าโหลดไม่ได้
      }
    },
    async fetchAdvanceDays() {
      try {
        const { data } = await api.get('/api/bookings/advance-days')
        this.advanceDays = data.advance_days ?? 30
        this.bookUntilDate = data.book_until_date || ''
        this.advanceExtendEnabled = data.extend_enabled !== false
      } catch {
        // ใช้ค่า default ถ้าโหลดไม่ได้
      }
    },
    async fetchBookingDisplay() {
      try {
        const { data } = await api.get('/api/bookings/booking-display')
        this.bookingDisplayMode = data.display_mode === 'slots_2h' ? 'slots_2h' : 'normal'
      } catch {
        // ใช้ค่า default ถ้าโหลดไม่ได้
      }
    },
    async fetchUnpaidExpireSetting() {
      try {
        const { data } = await api.get('/api/bookings/unpaid-expire-setting')
        this.unpaidAutoCancelEnabled = data.enabled !== false
        this.unpaidExpireHours = Number(data.expire_hours) || 24
      } catch {
        // ใช้ค่า default
      }
    },
    async fetchBookingSettings() {
      await Promise.all([
        this.fetchShopHours(),
        this.fetchAdvanceDays(),
        this.fetchBookingDisplay(),
        this.fetchUnpaidExpireSetting(),
      ])
    },
  },
})
