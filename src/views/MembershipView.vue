<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import Swal from 'sweetalert2'
import api from '../api/axios'
import BottomNav from '../components/BottomNav.vue'
import BrandMark from '../components/BrandMark.vue'
import AccountMenuDrawer from '../components/AccountMenuDrawer.vue'
import { useShopRoute } from '../composables/useShopRoute'
import { dismissBlockingOverlays } from '../utils/dismissBlockingOverlays'

const router = useRouter()
const { shopPath } = useShopRoute()

const packages = ref([])
const memberships = ref([])
const loading = ref(true)
const errorMessage = ref('')
const notice = ref('')
const buyingId = ref('')

const activeMemberships = computed(() => memberships.value.filter((item) => item.status === 'active'))
const visitBalance = computed(() => activeMemberships.value
  .filter((item) => item.kind === 'visits')
  .reduce((sum, item) => sum + Number(item.visits_remaining || 0), 0))
const creditBalance = computed(() => activeMemberships.value
  .filter((item) => item.kind === 'credits')
  .reduce((sum, item) => sum + Number(item.credits_remaining || 0), 0))

function kindLabel(kind) {
  return kind === 'credits' ? 'เครดิต' : 'จำนวนครั้ง'
}

function quantityLabel(item) {
  return item.kind === 'credits'
    ? `${Number(item.quantity).toLocaleString('th-TH')} เครดิต`
    : `${Number(item.quantity).toLocaleString('th-TH')} ครั้ง`
}

function balanceLabel(item) {
  if (item.status === 'pending') return 'รอสาขายืนยัน'
  if (item.kind === 'credits') {
    return `เหลือ ${Number(item.credits_remaining).toLocaleString('th-TH')} เครดิต`
  }
  return `เหลือ ${Number(item.visits_remaining).toLocaleString('th-TH')} ครั้ง`
}

function validDaysText(item) {
  const days = Number(item?.valid_days)
  if (!Number.isInteger(days) || days < 1) return ''
  return `ใช้ได้ ${days} วันหลังได้รับ`
}

function expiresText(item) {
  if (!item?.expires_at) return ''
  const date = new Date(item.expires_at)
  if (Number.isNaN(date.getTime())) return ''
  return `หมดอายุ ${date.toLocaleDateString('th-TH', { dateStyle: 'medium' })}`
}

async function loadMembership() {
  loading.value = true
  errorMessage.value = ''
  try {
    const [packageRes, mineRes] = await Promise.all([
      api.get('/api/membership/packages'),
      api.get('/api/membership/mine'),
    ])
    packages.value = packageRes.data?.packages || []
    memberships.value = mineRes.data?.memberships || []
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'โหลดเมมเบอร์ไม่สำเร็จ'
  } finally {
    loading.value = false
  }
}

function goPay(orderId, bought = false) {
  dismissBlockingOverlays()
  router.push({
    path: shopPath(`/membership/pay/${orderId}`),
    query: bought ? { bought: '1' } : {},
  })
}

async function buyPackage(item) {
  if (buyingId.value) return
  const owned = activeMemberships.value.find((row) => (
    row.package_id === item.id || row.package_name === item.name
  ))
  const confirm = await Swal.fire({
    title: 'ยืนยันการซื้อ?',
    text: [
      `ซื้อ ${item.name}`,
      `${quantityLabel(item)} · ${Number(item.price).toLocaleString('th-TH')} บาท`,
      owned ? 'ยอดที่เหลือจะถูกรวมกับแพ็กเกจเดิม' : '',
    ].filter(Boolean).join('\n'),
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'ไปชำระเงิน',
    cancelButtonText: 'ยกเลิก',
    confirmButtonColor: '#C4847A',
    customClass: { container: 'swal-over-app-modal' },
  })
  if (!confirm.isConfirmed) return
  buyingId.value = item.id
  notice.value = ''
  errorMessage.value = ''
  try {
    const { data } = await api.post('/api/membership/purchase', { package_id: item.id })
    const orderId = data?.membership?.id
    if (!orderId) {
      errorMessage.value = 'สร้างรายการไม่สำเร็จ'
      return
    }
    goPay(orderId, true)
  } catch (err) {
    errorMessage.value = err?.response?.data?.error || 'ซื้อแพ็กเกจไม่สำเร็จ'
  } finally {
    buyingId.value = ''
  }
}

onMounted(loadMembership)
</script>

<template>
  <div class="app-page app-page--nav membership-page">
    <header class="app-header page-head">
      <BrandMark />
      <div class="page-head-row">
        <div>
          <h1 class="app-page-title">เมมเบอร์</h1>
          <p class="muted">แพ็กเกจของสาขานี้ ใช้ได้เฉพาะสาขาที่ซื้อ</p>
        </div>
        <AccountMenuDrawer />
      </div>
    </header>

    <main class="membership-main">
      <div v-if="loading" class="state-card">
        <i class="ti ti-loader-2 state-card-icon" aria-hidden="true"></i>
        <p class="state-card-title">กำลังโหลดแพ็กเกจ</p>
      </div>

      <template v-else>
        <p v-if="errorMessage" class="note warn">{{ errorMessage }}</p>
        <p v-if="notice" class="note ok">{{ notice }}</p>

        <section class="balance-row">
          <article>
            <span>ครั้งที่เหลือ</span>
            <strong>{{ visitBalance.toLocaleString('th-TH') }}</strong>
          </article>
          <article class="credits">
            <span>เครดิตที่เหลือ</span>
            <strong>{{ creditBalance.toLocaleString('th-TH') }}</strong>
          </article>
        </section>

        <section v-if="memberships.length" class="block">
          <h2>ของฉัน</h2>
          <article v-for="item in memberships" :key="item.id" class="card mine" :class="item.status">
            <div>
              <span class="pill" :class="item.status">{{ balanceLabel(item) }}</span>
              <strong>{{ item.package_name }}</strong>
              <p class="muted">{{ kindLabel(item.kind) }} · {{ quantityLabel(item) }}</p>
              <p v-if="expiresText(item)" class="muted">{{ expiresText(item) }}</p>
            </div>
            <button v-if="item.status === 'pending'" type="button" class="btn primary" @click="goPay(item.id)">ชำระ</button>
          </article>
        </section>

        <section class="block">
          <h2>แพ็กเกจของสาขา</h2>
          <p v-if="packages.length === 0" class="empty">สาขานี้ยังไม่มีแพ็กเกจ</p>
          <article v-for="item in packages" :key="item.id" class="card package-card">
            <div>
              <span class="pill kind">{{ kindLabel(item.kind) }}</span>
              <strong>{{ item.name }}</strong>
              <p class="muted">{{ quantityLabel(item) }}</p>
              <p v-if="validDaysText(item)" class="muted">{{ validDaysText(item) }}</p>
              <p class="price">{{ Number(item.price).toLocaleString('th-TH') }} บาท</p>
            </div>
            <button type="button" class="btn primary" :disabled="buyingId === item.id" @click="buyPackage(item)">
              {{ buyingId === item.id ? 'กำลังส่ง...' : 'ซื้อ' }}
            </button>
          </article>
          <p class="muted hint">กดซื้อแล้วยืนยันก่อนไปหน้าชำระของสาขานี้ เครดิต 1 หน่วยเท่ากับ 1 บาท ซื้อแพ็กเกจเดิมซ้ำจะรวมยอดที่เหลือเป็นใบเดียว</p>
        </section>
      </template>
    </main>
    <BottomNav active="membership" />
  </div>
</template>

<style scoped>
.page-head-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}
.membership-main {
  display: flex;
  flex-direction: column;
  gap: var(--space-5, 20px);
  padding: var(--space-4);
}
.balance-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}
.balance-row article {
  padding: 14px 16px;
  border-radius: 16px;
  border: 1px solid color-mix(in srgb, var(--color-primary) 16%, var(--color-border));
  background: linear-gradient(165deg, color-mix(in srgb, var(--color-primary) 16%, #fff) 0%, #fff 70%);
  box-shadow: 0 1px 2px rgba(48, 28, 18, 0.06);
}
.balance-row article.credits {
  background: linear-gradient(165deg, color-mix(in srgb, var(--color-success, #3d9a6a) 14%, #fff) 0%, #fff 70%);
}
.balance-row span,
.muted {
  color: var(--color-text-secondary);
  font-size: var(--text-caption);
}
.balance-row article > span { font-weight: 600; font-size: 14px; }
.membership-main .block .card .btn { min-width: 80px; }
.membership-main .block .card .price { color: var(--action-ink); }
.balance-row strong {
  display: block;
  margin-top: 6px;
  font-size: 1.6rem;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
}
.block h2 {
  margin: 0 0 var(--space-2);
  font-size: 1rem;
}
.card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-2);
  background: var(--color-surface-elevated);
  border: 1px solid var(--color-border);
  border-radius: 16px;
  padding: 14px 16px;
  box-shadow: 0 1px 2px rgba(48, 28, 18, 0.05);
}
.card.mine.pending {
  border-color: color-mix(in srgb, var(--color-primary) 28%, var(--color-border));
}
.card p { margin: 2px 0 0; }
.card strong { display: block; margin-top: 6px; font-size: 16px; }
.price {
  margin-top: 8px;
  font-size: 1.25rem;
  font-weight: 700;
  letter-spacing: -0.03em;
  color: var(--color-text-primary);
}
.pill {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  background: color-mix(in srgb, var(--color-primary) 12%, #fff);
  color: var(--color-primary-dark);
}
.pill.kind { background: color-mix(in srgb, var(--color-primary) 16%, #fff); }
.pill.pending { background: color-mix(in srgb, var(--color-primary) 16%, #fff); color: var(--color-primary-dark); }
.pill.active { background: color-mix(in srgb, var(--color-success) 16%, #fff); color: #14633a; }
.empty {
  margin: 0;
  padding: 16px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--color-primary) 6%, #fff);
}
.hint { margin-top: var(--space-2); }
.note {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border-radius: 12px;
}
.note.ok { background: color-mix(in srgb, var(--color-success) 16%, white); }
.note.warn { background: color-mix(in srgb, var(--color-error) 14%, white); }
.package-card { align-items: flex-end; }
.pay-panel { border: 1px solid var(--color-border); border-radius: var(--radius-md); padding: var(--space-3); }
.qr { width: min(100%, 240px); border-radius: var(--radius-md); }
.bank-btn { display: flex; flex-direction: column; align-items: flex-start; width: 100%; }
.bank-btn span { color: var(--color-text-muted); font-size: var(--text-caption); }
</style>
