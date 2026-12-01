<script setup>
import { onMounted, ref } from 'vue'
import api from '../api/axios'

const offers = ref([])
const loading = ref(false)
const saving = ref(false)
const errorMessage = ref('')
const notice = ref('')
const editingId = ref('')
const formOpen = ref(false)
const form = ref(emptyForm())

function emptyForm() {
  return {
    name: '',
    discount_percent: 20,
    required_points: 100,
    valid_days: '',
    is_active: true,
  }
}

function validDaysText(item) {
  const days = Number(item?.valid_days)
  if (!Number.isInteger(days) || days < 1) return 'ไม่หมดอายุ'
  return `ใช้ได้ ${days} วันหลังแลก`
}

async function loadOffers() {
  loading.value = true
  errorMessage.value = ''
  try {
    const { data } = await api.get('/api/admin/coupon-offers')
    offers.value = data?.offers || []
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดคูปองไม่สำเร็จ'
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editingId.value = ''
  form.value = emptyForm()
  errorMessage.value = ''
  formOpen.value = true
}

function editOffer(item) {
  editingId.value = item.id
  form.value = {
    name: item.name,
    discount_percent: Number(item.discount_percent) || 20,
    required_points: Number(item.required_points) || 100,
    valid_days: item.valid_days || '',
    is_active: item.is_active !== false,
  }
  errorMessage.value = ''
  formOpen.value = true
}

function closeForm() {
  if (saving.value) return
  formOpen.value = false
  editingId.value = ''
  form.value = emptyForm()
}

function payload() {
  return {
    name: form.value.name,
    discount_percent: Number(form.value.discount_percent),
    required_points: Number(form.value.required_points),
    valid_days: Number.isInteger(Number(form.value.valid_days)) && Number(form.value.valid_days) > 0 ? Number(form.value.valid_days) : null,
    is_active: form.value.is_active,
  }
}

async function saveOffer() {
  if (saving.value) return
  saving.value = true
  errorMessage.value = ''
  notice.value = ''
  try {
    if (editingId.value) {
      await api.patch(`/api/admin/coupon-offers/${editingId.value}`, payload())
      notice.value = 'บันทึกคูปองแล้ว'
    } else {
      await api.post('/api/admin/coupon-offers', payload())
      notice.value = 'สร้างคูปองแล้ว'
    }
    formOpen.value = false
    editingId.value = ''
    form.value = emptyForm()
    await loadOffers()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'บันทึกไม่สำเร็จ'
  } finally {
    saving.value = false
  }
}

async function removeOffer(item) {
  errorMessage.value = ''
  notice.value = ''
  try {
    const { data } = await api.delete(`/api/admin/coupon-offers/${item.id}`)
    notice.value = data?.message || 'ลบคูปองแล้ว'
    if (editingId.value === item.id) closeForm()
    await loadOffers()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ลบไม่สำเร็จ'
  }
}

onMounted(loadOffers)
</script>

<template>
  <div class="coupon-offers">
    <div class="coupon-offers-head">
      <div>
        <h4>คูปองที่ลูกค้าแลกได้</h4>
        <p class="muted">สร้างได้หลายแบบ แต่ละแบบกำหนดส่วนลด แต้มที่ใช้ และวันหมดอายุนับจากวันที่แลก</p>
      </div>
      <button type="button" class="btn primary" @click="openCreate">เพิ่มคูปอง</button>
    </div>
    <p v-if="errorMessage && !formOpen" class="note warn">{{ errorMessage }}</p>
    <p v-if="notice" class="note ok">{{ notice }}</p>
    <p v-if="loading" class="muted">กำลังโหลด...</p>
    <ul v-else class="list">
      <li v-if="!offers.length" class="empty muted">ยังไม่มีคูปอง</li>
      <li v-for="item in offers" :key="item.id">
        <div>
          <strong>{{ item.name }}</strong>
          <p class="muted">
            ลด {{ item.discount_percent }}% · ใช้ {{ Number(item.required_points).toLocaleString('th-TH') }} แต้ม
            · {{ validDaysText(item) }}
            · {{ item.is_active ? 'เปิดแลก' : 'ปิด' }}
          </p>
        </div>
        <div class="actions">
          <button type="button" class="btn" @click="editOffer(item)">แก้ไข</button>
          <button type="button" class="btn" @click="removeOffer(item)">ลบ</button>
        </div>
      </li>
    </ul>
    <Teleport to="body">
      <div v-if="formOpen" class="coupon-modal" @click.self="closeForm">
        <form class="coupon-dialog" @submit.prevent="saveOffer">
          <h3>{{ editingId ? 'แก้ไขคูปอง' : 'เพิ่มคูปอง' }}</h3>
          <p v-if="errorMessage" class="note warn">{{ errorMessage }}</p>
          <label>
            ชื่อคูปอง
            <input v-model="form.name" class="admin-input" maxlength="40" required />
          </label>
          <label>
            ส่วนลด (%)
            <input v-model.number="form.discount_percent" class="admin-input" type="number" min="1" max="100" step="1" required />
          </label>
          <label>
            แต้มที่ใช้แลก
            <input v-model.number="form.required_points" class="admin-input" type="number" min="1" step="1" required />
          </label>
          <label>
            ใช้ได้กี่วันหลังแลก
            <input v-model.number="form.valid_days" class="admin-input" type="number" min="1" max="3650" step="1" placeholder="เว้นว่างถ้าไม่หมดอายุ" />
          </label>
          <label class="check">
            <input v-model="form.is_active" type="checkbox" />
            เปิดให้แลก
          </label>
          <div class="actions">
            <button type="button" class="btn" :disabled="saving" @click="closeForm">ยกเลิก</button>
            <button type="submit" class="btn primary" :disabled="saving">
              {{ saving ? 'กำลังบันทึก...' : 'บันทึก' }}
            </button>
          </div>
        </form>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.coupon-offers { display: flex; flex-direction: column; gap: 12px; margin-top: 8px; }
.coupon-offers-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.coupon-offers-head h4 { margin: 0 0 4px; }
.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.list li, .note {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 10px 12px;
  background: var(--color-surface-elevated);
}
.list li { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
.empty { justify-content: center; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
.muted { margin: 2px 0 0; color: var(--color-text-muted); font-size: 13px; }
.note { margin: 0; }
.note.ok { background: color-mix(in srgb, var(--color-success) 16%, white); }
.note.warn { background: color-mix(in srgb, var(--color-error) 14%, white); }
.coupon-modal {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(20, 12, 8, .46);
}
.coupon-dialog {
  width: min(100%, 420px);
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0;
  padding: 20px;
  border-radius: 20px;
  background: var(--color-surface-elevated, #fff);
  box-shadow: 0 18px 50px rgba(0, 0, 0, .18);
}
.coupon-dialog h3 { margin: 0; }
.coupon-dialog label, .check {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}
.check { flex-direction: row; align-items: center; }
.coupon-dialog .actions { justify-content: flex-end; }
</style>
