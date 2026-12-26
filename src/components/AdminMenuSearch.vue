<script setup>
import { computed, nextTick, ref } from 'vue'

const props = defineProps({
  tabs: { type: Array, required: true },
  sections: { type: Object, required: true },
  active: { type: String, required: true },
})
const emit = defineEmits(['navigate'])
const dialog = ref(null)
const input = ref(null)
const query = ref('')

const keywords = {
  deposit: 'การเงิน จ่าย โอน ชำระเต็มจำนวน ยอดมัดจำ',
  unpaid: 'หมดเวลา ชำระเงิน คิวค้างจ่าย',
  coupon: 'สะสมแต้ม ส่วนลด คะแนน',
  'chat-notify': 'แชท ข้อความ',
  line: 'ไลน์ บอท LINE OA',
  locations: 'ที่อยู่ จุดให้บริการ แผนที่',
  'shop-hours': 'เวลาทำการ เปิดร้าน ปิดร้าน',
  'day-hours': 'เวลาพิเศษ รายวัน',
  'slot-display': 'ระยะเวลา ช่วงเวลา ช่องว่าง',
  bulk: 'วันหยุด ปิดร้าน',
  calendar: 'วันหยุด ปิดรับจอง ปิดช่วงเวลา',
}

function normalize(text) {
  return text.toLowerCase().replace(/[\s/\-]+/g, '')
}

const groups = computed(() => {
  const term = normalize(query.value)
  const result = []
  for (const tab of props.tabs) {
    const group = term ? tab.label : tab.group
    const matches = []
    if (!term || normalize(tab.label).includes(term)) matches.push(tab)
    if (term) {
      for (const section of props.sections[tab.key] || []) {
        const target = { key: tab.key, section: section.key, icon: section.icon, label: section.label }
        if (normalize(section.label + ' ' + (keywords[section.key] || '')).includes(term)) {
          matches.push(target)
        }
        for (const field of section.fields || []) {
          if (normalize(field.label).includes(term)) {
            matches.push({ ...target, label: field.label, field: field.key, hint: section.label })
          }
        }
      }
    }
    if (!matches.length) continue
    if (result.at(-1)?.title !== group) result.push({ title: group, items: [] })
    result.at(-1).items.push(...matches)
  }
  return result
})

function open() {
  query.value = ''
  dialog.value.showModal()
  nextTick(() => input.value.focus())
}

function navigate(item) {
  if (!item) return
  dialog.value.close()
  emit('navigate', item)
}
</script>

<template>
  <button type="button" class="menu-trigger" aria-haspopup="dialog" aria-label="ค้นหาเมนูและการตั้งค่า" @click="open">
    <i class="ti ti-search" aria-hidden="true"></i>
    <span>ค้นหาเมนูและการตั้งค่า</span>
  </button>
  <Teleport to="body">
    <dialog ref="dialog" aria-label="เมนูและการตั้งค่า" @click.self="dialog.close()">
      <div class="search-panel">
        <header>
          <i class="ti ti-search" aria-hidden="true"></i>
          <input
            ref="input"
            v-model="query"
            type="search"
            aria-label="ค้นหาเมนูและการตั้งค่า"
            placeholder="ค้นหาเมนูและการตั้งค่า"
            autocomplete="off"
            @keydown.enter.prevent="navigate(groups[0]?.items[0])"
          />
          <button type="button" aria-label="ปิด" @click="dialog.close()"><i class="ti ti-x" aria-hidden="true"></i></button>
        </header>
        <div :key="query" class="results">
          <p v-if="!groups.length" role="status">ไม่พบเมนู ลองค้นหาด้วยคำอื่น</p>
          <section v-for="group in groups" :key="group.title">
            <h3>{{ group.title }}</h3>
            <button
              v-for="item in group.items"
              :key="[item.key, item.section, item.field].join(':')"
              type="button"
              :aria-current="!query && item.key === active ? 'page' : undefined"
              @click="navigate(item)"
            >
              <i class="ti" :class="item.icon" aria-hidden="true"></i>
              <span>{{ item.label }}<small v-if="item.hint">{{ item.hint }}</small></span>
              <i class="ti ti-chevron-right" aria-hidden="true"></i>
            </button>
          </section>
        </div>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
button, header { display: flex; gap: 10px; align-items: center; }
button { background: transparent; border: 0; cursor: pointer; color: inherit; min-height: 44px; border-radius: 10px; }
i { font-size: 20px; flex: none; }
.menu-trigger {
  width: 100%;
  padding: 8px 12px;
  background: var(--color-background);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  font-size: 14px;
  text-align: left;
}
.menu-trigger:hover { border-color: var(--color-primary); }
dialog {
  width: min(540px, calc(100% - 24px));
  padding: 0;
  border: none;
  border-radius: 20px;
  color: var(--color-text-primary);
  background: var(--color-surface-elevated);
  box-shadow: var(--shadow-lg);
  margin: min(10dvh, 80px) auto auto;
}
dialog::backdrop { background: var(--color-overlay); }
.search-panel { display: flex; flex-direction: column; max-height: 80dvh; }
header { padding: 10px 14px 10px 20px; color: var(--action-ink); border-bottom: 1px solid var(--color-border); }
header button { justify-content: center; width: 44px; }
input { flex: 1; min-width: 0; font-size: 16px; border: none; color: inherit; padding-block: 6px; }
.results { padding: 0 14px 16px; overflow-y: auto; overscroll-behavior: contain; }
h3, small { font-size: 13px; color: var(--color-text-muted); }
h3 { margin: 16px 10px 4px; }
small { display: block; }
.results button { width: 100%; text-align: left; padding: 8px 12px; min-height: 48px; }
.results button i:last-child { margin-left: auto; font-size: 16px; }
button[aria-current], dialog button:hover { color: var(--action-ink); background: var(--color-primary-light); }
.results p { padding: 24px; text-align: center; }
@media (max-width: 1199px) {
  .menu-trigger { width: 44px; flex: none; justify-content: center; background: var(--color-surface-elevated); }
  .menu-trigger span { display: none; }
}
</style>
