<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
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
          <article>
            <span>เครดิตที่เหลือ</span>
            <strong>{{ creditBalance.toLocaleString('th-TH') }}</strong>
          </article>
        </section>

        <section v-if="memberships.length" class="block">
          <h2>ของฉัน</h2>
          <article v-for="item in memberships" :key="item.id" class="card">
            <div>
              <strong>{{ item.package_name }}</strong>
              <p class="muted">{{ kindLabel(item.kind) }} · {{ quantityLabel(item) }}</p>
            </div>
            <div class="card-actions">
              <span class="pill" :class="item.status">{{ balanceLabel(item) }}</span>
              <button v-if="item.status === 'pending'" type="button" class="btn" @click="goPay(item.id)">ชำระ</button>
            </div>
          </article>
        </section>

        <section class="block">
          <h2>แพ็กเกจของสาขา</h2>
          <p v-if="packages.length === 0" class="muted">สาขานี้ยังไม่มีแพ็กเกจ</p>
          <article v-for="item in packages" :key="item.id" class="card package-card">
            <div>
              <strong>{{ item.name }}</strong>
              <p class="muted">{{ kindLabel(item.kind) }} · {{ quantityLabel(item) }}</p>
              <p class="price">{{ Number(item.price).toLocaleString('th-TH') }} บาท</p>
            </div>
            <button type="button" class="btn primary" :disabled="buyingId === item.id" @click="buyPackage(item)">
              {{ buyingId === item.id ? 'กำลังส่ง...' : 'ซื้อ' }}
            </button>
          </article>
          <p class="muted hint">กดซื้อแล้วไปหน้าชำระของสาขานี้ เครดิต 1 หน่วยเท่ากับ 1 บาท</p>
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
  gap: var(--space-4);
  padding: var(--space-4);
}
.balance-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-3);
}
.balance-row article,
.card {
  background: var(--color-surface-elevated);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-3);
}
.balance-row span,
.muted {
  color: var(--color-text-muted);
  font-size: var(--text-caption);
}
.balance-row strong {
  display: block;
  margin-top: 4px;
  font-size: 1.4rem;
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
}
.card p { margin: 2px 0 0; }
.price { font-weight: 700; color: var(--color-text-primary); }
.pill {
  flex: 0 0 auto;
  font-size: var(--text-caption);
  font-weight: 700;
  color: var(--color-primary-dark);
}
.pill.pending { color: var(--color-warning); }
.hint { margin-top: var(--space-2); }
.note {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
}
.note.ok { background: color-mix(in srgb, var(--color-success) 16%, white); }
.note.warn { background: color-mix(in srgb, var(--color-error) 14%, white); }
.card-actions { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
.pay-panel { border: 1px solid var(--color-border); border-radius: var(--radius-md); padding: var(--space-3); }
.qr { width: min(100%, 240px); border-radius: var(--radius-md); }
.bank-btn { display: flex; flex-direction: column; align-items: flex-start; width: 100%; }
.bank-btn span { color: var(--color-text-muted); font-size: var(--text-caption); }
</style>
