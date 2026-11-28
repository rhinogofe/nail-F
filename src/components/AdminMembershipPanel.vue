<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import api from '../api/axios'
import { useShopRoute } from '../composables/useShopRoute'
import { useShopRealtime } from '../composables/useShopRealtime'

const { shopSlug } = useShopRoute()

const props = defineProps({
  active: { type: Boolean, default: false },
})

const packages = ref([])
const orders = ref([])
const slipUrls = ref({})
const loading = ref(false)
const saving = ref(false)
const errorMessage = ref('')
const notice = ref('')
const editingId = ref('')
const formOpen = ref(false)
const form = ref(emptyForm())

function emptyForm() {
  return { name: '', kind: 'visits', price: 0, quantity: 10, is_active: true }
}

function kindLabel(kind) {
  return kind === 'credits' ? 'เครดิต' : 'จำนวนครั้ง'
}

function quantityText(item) {
  const unit = item.kind === 'credits' ? 'เครดิต' : 'ครั้ง'
  return `${Number(item.quantity).toLocaleString('th-TH')} ${unit}`
}

function clearSlipUrls() {
  for (const url of Object.values(slipUrls.value)) URL.revokeObjectURL(url)
  slipUrls.value = {}
}

async function loadSlipPreviews(list) {
  clearSlipUrls()
  const next = {}
  await Promise.all((list || []).filter((item) => item.slip_filename).map(async (item) => {
    try {
      const { data } = await api.get(`/api/admin/membership/orders/${item.id}/slip`, {
        responseType: 'blob',
        params: { v: item.slip_filename },
      })
      next[item.id] = URL.createObjectURL(data)
    } catch {
      next[item.id] = ''
    }
  }))
  slipUrls.value = next
}

async function loadAll() {
  if (!props.active) return
  loading.value = true
  errorMessage.value = ''
  try {
    const [packageRes, orderRes] = await Promise.all([
      api.get('/api/admin/membership/packages'),
      api.get('/api/admin/membership/orders'),
    ])
    packages.value = packageRes.data?.packages || []
    orders.value = orderRes.data?.orders || []
    await loadSlipPreviews(orders.value)
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดเมมเบอร์ไม่สำเร็จ'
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

function editPackage(item) {
  editingId.value = item.id
  form.value = {
    name: item.name,
    kind: item.kind,
    price: Number(item.price),
    quantity: Number(item.quantity),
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

async function savePackage() {
  if (saving.value) return
  saving.value = true
  errorMessage.value = ''
  notice.value = ''
  const payload = {
    name: form.value.name,
    kind: form.value.kind,
    price: Number(form.value.price),
    quantity: Number(form.value.quantity),
    is_active: form.value.is_active,
  }
  try {
    if (editingId.value) {
      await api.patch(`/api/admin/membership/packages/${editingId.value}`, payload)
      notice.value = 'บันทึกแพ็กเกจแล้ว'
    } else {
      await api.post('/api/admin/membership/packages', payload)
      notice.value = 'สร้างแพ็กเกจแล้ว'
    }
    formOpen.value = false
    editingId.value = ''
    form.value = emptyForm()
    await loadAll()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'บันทึกไม่สำเร็จ'
  } finally {
    saving.value = false
  }
}

async function removePackage(item) {
  errorMessage.value = ''
  notice.value = ''
  try {
    const { data } = await api.delete(`/api/admin/membership/packages/${item.id}`)
    notice.value = data?.message || 'ลบแพ็กเกจแล้ว'
    if (editingId.value === item.id) closeForm()
    await loadAll()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ลบไม่สำเร็จ'
  }
}

async function confirmOrder(item) {
  errorMessage.value = ''
  try {
    const { data } = await api.post(`/api/admin/membership/orders/${item.id}/confirm`)
    notice.value = data?.message || 'เปิดใช้แล้ว'
    await loadAll()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ยืนยันไม่สำเร็จ'
  }
}

async function rejectOrder(item) {
  errorMessage.value = ''
  try {
    const { data } = await api.post(`/api/admin/membership/orders/${item.id}/reject`)
    notice.value = data?.message || 'ปฏิเสธแล้ว'
    await loadAll()
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ปฏิเสธไม่สำเร็จ'
  }
}

watch(() => props.active, (open) => {
  if (open) void loadAll()
})
useShopRealtime({
  enabled: computed(() => props.active),
  shopSlug,
  auth: true,
  onChange: (event) => {
    if (event?.type === 'membership_slip' && props.active) void loadAll()
  },
})

onMounted(() => {
  if (props.active) void loadAll()
})
onUnmounted(clearSlipUrls)
</script>

<template>
  <div class="member-admin">
    <div class="member-head">
      <div class="admin-section-head">
        <h3>เมมเบอร์</h3>
        <p class="muted">สร้างแพ็กแบบจำนวนครั้งหรือเครดิต ราคาตั้งเอง ใช้ได้เฉพาะสาขานี้</p>
      </div>
      <button type="button" class="btn primary" @click="openCreate">เพิ่มแพ็คเกจ</button>
    </div>
    <p v-if="errorMessage && !formOpen" class="note warn">{{ errorMessage }}</p>
    <p v-if="notice" class="note ok">{{ notice }}</p>

    <p v-if="loading" class="muted">กำลังโหลด...</p>
    <ul v-else class="list">
      <li v-for="item in packages" :key="item.id">
        <div>
          <strong>{{ item.name }}</strong>
          <p class="muted">
            {{ kindLabel(item.kind) }} · {{ quantityText(item) }} · {{ Number(item.price).toLocaleString('th-TH') }} บาท
            · {{ item.is_active ? 'เปิดขาย' : 'ปิด' }}
          </p>
        </div>
        <div class="actions">
          <button type="button" class="btn" @click="editPackage(item)">แก้ไข</button>
          <button type="button" class="btn" @click="removePackage(item)">ลบ</button>
        </div>
      </li>
    </ul>

    <h4>คำขอซื้อ</h4>
    <p v-if="!orders.length" class="muted">ยังไม่มีคำขอ</p>
    <ul class="list">
      <li v-for="item in orders" :key="item.id" class="order-card">
        <div class="order-body">
          <strong>{{ item.user_name }}</strong>
          <p class="muted">
            {{ item.package_name }} · {{ kindLabel(item.kind) }} · {{ quantityText(item) }}
            · {{ Number(item.price).toLocaleString('th-TH') }} บาท
          </p>
          <p class="muted">
            {{ item.status === 'pending' ? 'รอยืนยัน' : item.status === 'active' ? 'ใช้งานอยู่' : 'ปฏิเสธแล้ว' }}
            <template v-if="item.slip_status === 'pending'"> · สลิปรอตรวจ</template>
            <template v-if="item.status === 'active'">
              · เหลือ {{ item.kind === 'credits' ? item.credits_remaining : item.visits_remaining }}
            </template>
          </p>
          <a v-if="slipUrls[item.id]" :href="slipUrls[item.id]" target="_blank" rel="noopener noreferrer">
            <img :src="slipUrls[item.id]" alt="สลิปที่ลูกค้าส่ง" class="slip-preview" />
          </a>
          <p v-else-if="item.slip_filename" class="muted">โหลดรูปสลิปไม่ได้</p>
        </div>
        <div v-if="item.status === 'pending'" class="actions">
          <button type="button" class="btn primary" @click="confirmOrder(item)">ยืนยัน</button>
          <button type="button" class="btn" @click="rejectOrder(item)">ปฏิเสธ</button>
        </div>
      </li>
    </ul>
    <Teleport to="body">
      <div v-if="formOpen" class="member-modal" @click.self="closeForm">
        <form class="member-dialog" @submit.prevent="savePackage">
          <h3>{{ editingId ? 'แก้ไขแพ็คเกจ' : 'เพิ่มแพ็คเกจ' }}</h3>
          <p v-if="errorMessage" class="note warn">{{ errorMessage }}</p>
          <label>
            ชื่อแพ็กเกจ
            <input v-model="form.name" class="admin-input" maxlength="80" required />
          </label>
          <label>
            ประเภท
            <select v-model="form.kind" class="admin-input" :disabled="!!editingId">
              <option value="visits">จำนวนครั้ง</option>
              <option value="credits">เครดิต</option>
            </select>
          </label>
          <label>
            ราคา (บาท)
            <input v-model.number="form.price" class="admin-input" type="number" min="0" step="1" required />
          </label>
          <label>
            {{ form.kind === 'credits' ? 'จำนวนเครดิต' : 'จำนวนครั้ง' }}
            <input v-model.number="form.quantity" class="admin-input" type="number" min="1" step="1" required />
          </label>
          <label class="check">
            <input v-model="form.is_active" type="checkbox" />
            เปิดขาย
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
.member-admin { display: flex; flex-direction: column; gap: 12px; }
.member-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.member-modal {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(20, 12, 8, .46);
}
.member-dialog {
  width: min(100%, 420px);
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0;
  padding: 20px;
  border-radius: 20px;
  background: var(--color-surface-elevated, #fff);
  box-shadow: 0 18px 50px rgba(0, 0, 0, .18);
  animation: member-pop .28s cubic-bezier(.2, 1.3, .4, 1);
}
.member-dialog h3 { margin: 0; }
.member-dialog label, .check {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}
.check { flex-direction: row; align-items: center; }
.member-dialog .actions { justify-content: flex-end; }
@keyframes member-pop {
  from { transform: scale(.86); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.list li, .note {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 10px 12px;
  background: var(--color-surface-elevated);
}
.list li { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
.order-card { align-items: flex-start; }
.order-body { min-width: 0; }
.slip-preview {
  display: block;
  width: min(100%, 220px);
  margin-top: 8px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
}
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
.muted { margin: 2px 0 0; color: var(--color-text-muted); font-size: 13px; }
.note { margin: 0; }
.note.ok { background: color-mix(in srgb, var(--color-success) 16%, white); }
.note.warn { background: color-mix(in srgb, var(--color-error) 14%, white); }
h4 { margin: 8px 0 0; }
</style>
