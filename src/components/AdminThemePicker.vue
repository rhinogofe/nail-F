<script setup>
import { computed, nextTick, ref } from 'vue'
import { DEFAULT_COLORS, SHOP_THEMES, matchShopTheme, shopThemeVars } from '../constants/shopThemes'

const form = defineModel({ type: Object, required: true })
defineProps({
  fields: { type: Array, required: true },
  disabled: Boolean,
})

const selected = computed(() => matchShopTheme(form.value))
const preview = computed(() => shopThemeVars(form.value))
const layout = ref(null)
const days = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.']

function applyColors(colors) {
  form.value = { ...form.value, ...colors }
}

async function choosePreset(theme) {
  applyColors(theme.colors)
  await nextTick()
  // On narrow screens the preview sits below the choices and the save bar.
  const rect = layout.value?.getBoundingClientRect()
  if (rect && rect.width <= 565 && rect.bottom > window.innerHeight - 96 && rect.top > 90) {
    layout.value.scrollIntoView({ block: 'start' })
  }
}
</script>

<template>
  <div class="theme-picker">
    <div ref="layout" class="theme-layout">
      <div class="themes" role="group" aria-label="ธีมสำเร็จรูป">
        <button
          v-for="theme in SHOP_THEMES"
          :key="theme.name"
          type="button"
          class="preset"
          :aria-pressed="selected === theme"
          :disabled="disabled"
          :style="shopThemeVars(theme.colors)"
          @click="choosePreset(theme)"
        >
          <span class="palette" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="name">{{ theme.name }}<small>{{ theme.font }}</small></span>
          <i v-if="selected === theme" class="ti ti-circle-check-filled" aria-hidden="true"></i>
        </button>
      </div>

      <div class="shop-theme-preview" :style="preview" :data-shop-theme="selected ? '' : null">
        <div class="preview-label" aria-live="polite">
          ตัวอย่างหน้าจอง
          <strong>{{ selected?.name || 'กำหนดเอง' }}</strong>
        </div>
        <div class="sample">
          <div class="sample-brand">
            <i class="ti ti-sparkles" aria-hidden="true"></i>
            <span>{{ form.ui_brand_main || 'Nail' }}<b>{{ form.ui_brand_accent || '' }}</b></span>
          </div>
          <div class="days">
            <div v-for="(day, i) in days" :key="day">
              {{ day }}<strong>{{ 12 + i }}</strong>
            </div>
          </div>
          <div class="slot">
            <div>10:00 – 11:00<small>● &nbsp;ว่าง</small></div>
            <span>จอง</span>
          </div>
          <div class="sample-nav" aria-hidden="true">
            <i class="ti ti-calendar"></i>
            <i class="ti ti-star"></i>
            <i class="ti ti-message-circle"></i>
            <i class="ti ti-user"></i>
          </div>
        </div>
      </div>
    </div>

    <div class="custom-head">
      <strong>ปรับสีเอง</strong>
      <button type="button" :disabled="disabled" @click="applyColors(DEFAULT_COLORS)">
        <i class="ti ti-restore" aria-hidden="true"></i> คืนสีเริ่มต้น
      </button>
    </div>
    <p>เมื่อปรับสีเอง ระบบจะใช้ฟอนต์มาตรฐานของร้าน</p>
    <div class="fields">
      <label v-for="field in fields" :key="field.key" :data-ui-field="field.key">
        <input
          type="color"
          class="ui-color-input"
          :aria-label="field.label"
          :value="form[field.key] || DEFAULT_COLORS[field.key]"
          :disabled="disabled"
          @input="applyColors({ [field.key]: $event.target.value.toUpperCase() })"
        />
        <span>{{ field.label }}<small>{{ form[field.key] || DEFAULT_COLORS[field.key] }}</small></span>
      </label>
    </div>
  </div>
</template>

<style scoped>
.theme-picker { container-type: inline-size; }
.theme-layout { display: grid; grid-template-columns: minmax(220px, 4fr) minmax(280px, 5fr); gap: 24px; }
.themes { display: grid; gap: 8px; }
button { cursor: pointer; font: inherit; border: none; background: none; }
button:disabled, input:disabled { opacity: .6; cursor: wait; }
.preset {
  display: flex;
  align-items: center;
  gap: 14px;
  text-align: left;
  padding: 9px 14px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
  border-radius: 14px;
  color: var(--color-primary-dark);
  font: 500 15px/1.45 var(--theme-body), var(--font-body);
}
.preset:hover, .preset[aria-pressed=true] { border-color: var(--color-primary); background: var(--color-primary-light); }
.preset[aria-pressed=true] { box-shadow: inset 0 0 0 1px var(--color-primary); }
.preset .ti { margin-left: auto; color: var(--color-primary); font-size: 22px; }
.palette { display: flex; }
.palette i { width: 25px; height: 25px; border-radius: 50%; border: 2px solid white; background: var(--color-primary-dark); }
.palette i + i { margin-left: -8px; background: var(--color-primary); }
.palette i:last-child { background: var(--color-primary-light); }
small { display: block; font: 12px/1.4 var(--font-body); color: var(--color-text-secondary); }
.shop-theme-preview {
  min-width: 0;
  padding: 18px;
  border-radius: 18px;
  background: var(--welcome-bg);
  border: 1px solid var(--color-border);
  color: var(--color-text-primary);
  font-family: var(--font-body);
  display: grid;
  align-content: center;
  gap: 12px;
}
.preview-label, .custom-head, .slot { display: flex; justify-content: space-between; align-items: center; gap: 6px; flex-wrap: wrap; }
.preview-label { font-size: 13px; color: var(--color-text-secondary); }
.preview-label strong { color: var(--action-ink); }
.sample { background: var(--color-surface-elevated); border: 1px solid var(--color-border); border-radius: 15px; padding: 16px 14px 0; overflow: hidden; }
.sample-brand { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 18px; }
.sample-brand span { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.sample-brand i, .sample-brand b { color: var(--color-primary); }
.days { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; margin: 14px 0; }
.days div { border: 1px solid var(--color-border); padding: 6px 0; border-radius: 11px; text-align: center; font-size: 12px; color: var(--color-text-secondary); }
.days strong { display: block; font-size: 16px; }
.days div:first-child { background: var(--color-primary-light); color: var(--action-ink); }
.days div:nth-child(2), .slot span { background: var(--action-fill); color: white; border-color: var(--action-fill); }
.slot { background: var(--slot-free-bg); border: 1px solid var(--slot-free-border); border-radius: 12px; padding: 10px; font-size: 14px; font-weight: 600; }
.slot small { color: #2c704d; }
.slot span { padding: 7px 16px; border-radius: 10px; }
.sample-nav { margin: 16px -14px 0; display: flex; border-top: 1px solid var(--color-border); color: var(--color-text-secondary); }
.sample-nav i { flex: 1; padding: 12px 0; text-align: center; font-size: 20px; }
.sample-nav i:first-child { color: var(--action-ink); background: var(--color-primary-light); box-shadow: inset 0 3px var(--action-fill); }
.custom-head { border-top: 1px solid var(--color-border); margin-top: 22px; padding-top: 12px; }
.custom-head button { min-height: 44px; color: var(--action-ink); font-size: 14px; }
p { margin: 0 0 12px; font-size: 13px; color: var(--color-text-secondary); }
.fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 148px), 1fr)); gap: 12px; }
.fields label { display: flex; gap: 10px; align-items: center; font-size: 14px; scroll-margin-block: 90px; cursor: pointer; }
.fields input { width: 46px; height: 46px; padding: 3px; border: 1px solid var(--color-border-strong); border-radius: 12px; background: white; cursor: pointer; }
input::-webkit-color-swatch-wrapper { padding: 0; }
input::-webkit-color-swatch { border: 0; border-radius: 8px; }
@container (max-width: 565px) {
  .theme-layout { grid-template-columns: minmax(0, 1fr); gap: 14px; scroll-margin-top: 12px; }
  .themes { gap: 6px; }
  .preset { min-height: 46px; padding: 7px 10px; gap: 10px; }
  .name { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 8px; }
  .shop-theme-preview { padding: 10px; }
  .days { gap: 4px; margin: 10px 0; }
  .sample { padding: 10px 9px 0; }
  .sample-nav { margin: 12px -9px 0; }
  .slot span { padding-inline: 10px; }
}
@container (max-width: 310px) {
  .name small { display: none; }
  .fields label { justify-content: space-between; flex-direction: row-reverse; }
  .theme-layout { gap: 8px; }
  .themes { gap: 4px; }
  .preset { font-size: 14px; min-height: 44px; }
  .shop-theme-preview { padding: 7px; gap: 6px; }
  .sample-nav, .sample-brand { display: none; }
  .sample { padding: 8px; }
  .days { margin: 0 0 8px; }
  .days div { padding: 2px 0; }
  .slot { padding: 6px; }
}
</style>
