<script setup>
defineProps({
  status: { type: String, default: 'idle' },
  error: { type: String, default: '' },
})

defineEmits(['retry'])
</script>

<template>
  <span
    v-if="status && status !== 'idle'"
    class="admin-save-status"
    :data-status="status"
    role="status"
    @click.prevent
  >
    <i v-if="status === 'saving'" class="ti ti-loader-2 admin-save-status-spin" aria-hidden="true"></i>
    <span v-if="status === 'saving'" class="admin-save-status-text">กำลังบันทึก</span>

    <i v-if="status === 'saved'" class="ti ti-check" aria-hidden="true"></i>
    <span v-if="status === 'saved'" class="admin-save-status-text">บันทึกแล้ว</span>

    <i v-if="status === 'invalid'" class="ti ti-alert-circle" aria-hidden="true"></i>
    <span v-if="status === 'invalid'" class="admin-save-status-text">{{ error }}</span>

    <template v-if="status === 'error'">
      <i class="ti ti-alert-triangle" aria-hidden="true"></i>
      <span class="admin-save-status-text">{{ error || 'บันทึกไม่สำเร็จ' }}</span>
      <button type="button" class="btn ghost admin-save-retry" @click="$emit('retry')">
        ลองใหม่
      </button>
    </template>
  </span>
</template>

<style>
.admin-save-status {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  max-width: 100%;
  width: fit-content;
  margin-block: 5px;
  padding: 5px 10px;
  min-height: 30px;
  border-radius: 10px;
  background: var(--color-surface-muted);
  font-size: var(--text-caption);
  font-weight: 500;
  color: var(--color-text-secondary);
}

.admin-save-status .ti { font-size: 17px; }
.admin-save-status-text { overflow-wrap: anywhere; }

.admin-save-status[data-status='saved'] {
  background: #eaf7f0;
  color: #21623f;
}

.admin-save-status[data-status='invalid'],
.admin-save-status[data-status='error'] {
  background: #fff1f0;
  color: #982a36;
}

.admin-save-status-spin {
  animation: spin 0.8s linear infinite;
}

.admin-save-retry {
  min-height: var(--touch-min);
  padding-inline: var(--space-3);
}

.admin-ui-dirty-bar {
  position: fixed;
  left: 50%;
  bottom: calc(var(--space-3) + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  width: min(560px, calc(100% - 2 * var(--space-3)));
  z-index: var(--z-overlay);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-3);
  background: var(--color-surface-elevated);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-lg);
}

.admin-ui-dirty-bar-text {
  flex: 1 1 160px;
  margin: 0;
  font-size: var(--text-body);
  font-weight: 600;
}

.admin-ui-dirty-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.admin-ui-dirty-spacer {
  height: 120px;
}
</style>
