<script setup>
defineProps({
  title: { type: String, required: true },
  sections: { type: Array, required: true },
  active: { type: [String, Number], required: true },
})
defineEmits(['select'])
</script>

<template>
  <nav class="admin-drawer-nav-list" :aria-label="title">
    <p>{{ title }}</p>
    <button
      v-for="item in sections"
      :key="item.key"
      type="button"
      class="admin-drawer-nav-item"
      :aria-current="active === item.key ? 'true' : undefined"
      @click="$emit('select', item.key)"
    >
      <i class="ti" :class="item.icon" aria-hidden="true"></i>
      {{ item.label }}
    </button>
    <label class="section-picker">
      <i class="ti ti-list-details" aria-hidden="true"></i>
      <select
        :value="active"
        :aria-label="title"
        @change="$emit('select', sections[$event.target.selectedIndex].key)"
      >
        <option v-for="item in sections" :key="item.key" :value="item.key">{{ item.label }}</option>
      </select>
      <i class="ti ti-chevron-down" aria-hidden="true"></i>
    </label>
  </nav>
</template>

<style scoped>
nav {
  position: sticky;
  top: 20px;
  padding: 10px;
  border-radius: var(--radius-card);
  border: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
  box-shadow: var(--shadow-sm);
  max-height: calc(100dvh - 40px);
  overflow-y: auto;
  scrollbar-width: thin;
}
p { margin: 6px 10px 12px; color: var(--color-text-secondary); font-weight: 600; font-size: 13px; }
button {
  display: flex;
  align-items: center;
  min-height: 46px;
  width: 100%;
  gap: 10px;
  padding: 9px 12px;
  font-size: 14px;
  background: transparent;
  border: 0;
  border-radius: 10px;
  text-align: left;
  color: var(--color-text-secondary);
  cursor: pointer;
}
button + button { margin-top: 2px; }
button:hover { background: var(--color-surface-muted); }
button[aria-current] {
  background: var(--color-primary-light);
  color: var(--action-ink);
  font-weight: 600;
}
i { font-size: 19px; flex-shrink: 0; }
.section-picker { display: none; }
@media (max-width: 1119px) {
  nav { position: static; padding: 0; border: 0; max-height: none; background: none; box-shadow: none; overflow: visible; }
  button, p { display: none; }
  .section-picker { display: flex; align-items: center; position: relative; color: var(--action-ink); }
  .section-picker i { position: absolute; left: 14px; pointer-events: none; }
  .section-picker i:last-child { left: auto; right: 14px; }
  select {
    appearance: none;
    width: 100%;
    min-width: 0;
    min-height: 48px;
    padding: 8px 44px;
    border: 1px solid var(--color-border-strong);
    border-radius: 12px;
    background: var(--color-surface-elevated);
    color: inherit;
    font-size: 16px;
    font-weight: 600;
    cursor: pointer;
    text-overflow: ellipsis;
  }
}
</style>
