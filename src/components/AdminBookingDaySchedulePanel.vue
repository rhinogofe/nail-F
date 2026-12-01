<script setup>
defineProps({
  hours: {
    type: Array,
    default: () => [],
  },
  emptyHint: {
    type: String,
    default: 'วันนี้ใช้เวลาเปิด-ปิดปกติ',
  },
  staffScoped: {
    type: Boolean,
    default: false,
  },
  shopClosed: {
    type: Boolean,
    default: false,
  },
  dayClosed: {
    type: Boolean,
    default: false,
  },
  formOpen: {
    type: Boolean,
    default: false,
  },
  editingId: {
    type: [Number, String],
    default: null,
  },
  canAddMore: {
    type: Boolean,
    default: true,
  },
  canToggleClosure: {
    type: Boolean,
    default: true,
  },
  closureSaving: {
    type: Boolean,
    default: false,
  },
  generating: {
    type: Boolean,
    default: false,
  },
  saving: {
    type: Boolean,
    default: false,
  },
  startHour: {
    type: Number,
    default: 9,
  },
  startMinute: {
    type: Number,
    default: 0,
  },
  endHour: {
    type: Number,
    default: 18,
  },
  endMinute: {
    type: Number,
    default: 0,
  },
  startHourOptions: {
    type: Array,
    default: () => [],
  },
  startMinuteOptions: {
    type: Array,
    default: () => [],
  },
  endHourOptions: {
    type: Array,
    default: () => [],
  },
  endMinuteOptions: {
    type: Array,
    default: () => [],
  },
  formatRange: {
    type: Function,
    required: true,
  },
  compact: {
    type: Boolean,
    default: false,
  },
  showIntro: {
    type: Boolean,
    default: true,
  },
  inlineEdit: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits([
  'update:startHour',
  'update:startMinute',
  'update:endHour',
  'update:endMinute',
  'toggle-closure',
  'generate-full-day',
  'open-add',
  'edit',
  'remove',
  'save',
  'cancel-form',
])
</script>

<template>
  <div class="admin-day-schedule" :class="{ 'admin-day-schedule--compact': compact }">
    <div v-if="compact && showIntro" class="admin-day-schedule-head">
      <h4 class="admin-subtitle">วันจอง / เวลาจอง</h4>
      <p class="muted">เปิด–ปิดรับคิววันนี้ และตั้งช่วงเวลาเฉพาะวัน · ไม่ต้องสลับแท็บเวลา</p>
    </div>

    <div v-if="shopClosed && staffScoped" class="state-card">
      <i class="ti ti-calendar-off state-card-icon" aria-hidden="true"></i>
      <p class="state-card-title">ทั้งร้านปิดไม่รับคิววันนี้</p>
      <p class="muted">สลับไปที่ทั้งร้าน แล้วกดเปิดรับคิว ถ้าต้องการให้วันนี้รับคิวอีกครั้ง</p>
    </div>
    <div v-else-if="dayClosed" class="state-card">
      <i class="ti ti-calendar-off state-card-icon" aria-hidden="true"></i>
      <p class="state-card-title">{{ staffScoped ? 'ช่างคนนี้ไม่รับคิววันนี้' : 'ทั้งร้านไม่รับคิววันนี้' }}</p>
      <p class="muted">ช่วงเวลาที่ตั้งไว้ยังอยู่ พอกดเปิดรับคิวจะกลับมาใช้ได้</p>
    </div>
    <div v-else-if="hours.length === 0" class="state-card">
      <i class="ti ti-clock state-card-icon" aria-hidden="true"></i>
      <p class="state-card-title">{{ generating ? 'กำลังสร้างช่วงเวลา…' : 'ยังไม่ตั้งเวลาเฉพาะวัน' }}</p>
      <p class="muted">{{ emptyHint }}</p>
    </div>

    <div v-for="item in hours" :key="item.id" class="admin-item">
      <div>
        <strong>{{ formatRange(item) }}</strong>
      </div>
      <div class="row">
        <button type="button" class="btn" @click="emit('edit', item)">แก้ไข</button>
        <button type="button" class="btn danger" @click="emit('remove', item.id)">ลบ</button>
      </div>
    </div>

    <div v-if="formOpen && (!editingId || inlineEdit)" class="day-hour-form card-inner">
      <h4>{{ editingId ? 'แก้ไขช่วงเวลา' : 'เพิ่มช่วงเวลา' }}</h4>
      <p v-if="editingId" class="muted day-hour-edit-note">
        ถ้าขยายเวลาสิ้นสุด ช่วงถัดไปที่ต่อกันจะเลื่อนเวลาเริ่มให้อัตโนมัติ
      </p>
      <div class="admin-form-grid admin-option-grid">
        <label>
          เริ่ม (ชม.)
          <select
            class="admin-input"
            :value="startHour"
            @change="emit('update:startHour', Number($event.target.value))"
          >
            <option v-for="h in startHourOptions" :key="`sh-${h}`" :value="h">
              {{ String(h).padStart(2, '0') }}
            </option>
          </select>
        </label>
        <label>
          เริ่ม (นาที)
          <select
            class="admin-input"
            :value="startMinute"
            @change="emit('update:startMinute', Number($event.target.value))"
          >
            <option v-for="m in startMinuteOptions" :key="`sm-${m}`" :value="m">
              {{ String(m).padStart(2, '0') }}
            </option>
          </select>
        </label>
        <label>
          สิ้นสุด (ชม.)
          <select
            class="admin-input"
            :value="endHour"
            @change="emit('update:endHour', Number($event.target.value))"
          >
            <option v-for="h in endHourOptions" :key="`eh-${h}`" :value="h">
              {{ String(h).padStart(2, '0') }}
            </option>
          </select>
        </label>
        <label>
          สิ้นสุด (นาที)
          <select
            class="admin-input"
            :value="endMinute"
            @change="emit('update:endMinute', Number($event.target.value))"
          >
            <option v-for="m in endMinuteOptions" :key="`em-${m}`" :value="m">
              {{ String(m).padStart(2, '0') }}
            </option>
          </select>
        </label>
      </div>
      <div class="admin-form-row">
        <button type="button" class="btn primary admin-action-btn" :disabled="saving" @click="emit('save')">
          {{ saving ? 'กำลังบันทึก...' : 'บันทึก' }}
        </button>
        <button type="button" class="btn admin-action-btn" @click="emit('cancel-form')">ยกเลิก</button>
      </div>
    </div>

    <div v-if="!formOpen || (editingId && !inlineEdit)" class="day-hour-actions">
      <button
        v-if="canToggleClosure"
        type="button"
        class="btn danger day-hour-add-btn"
        :disabled="closureSaving"
        @click="emit('toggle-closure')"
      >
        <i class="ti ti-calendar-off" aria-hidden="true"></i>
        {{ closureSaving ? 'กำลังบันทึก...' : (dayClosed ? 'เปิดรับคิวอีกครั้ง' : 'ปิดไม่รับคิววันนี้') }}
      </button>
      <button
        v-if="!dayClosed"
        type="button"
        class="btn primary day-hour-add-btn"
        :disabled="generating"
        @click="emit('generate-full-day')"
      >
        <i class="ti ti-calendar-plus" aria-hidden="true"></i>
        {{ generating ? 'กำลังสร้าง...' : 'เพิ่มเวลาทั้งวัน' }}
      </button>
      <button
        v-if="canAddMore && !dayClosed"
        type="button"
        class="btn primary day-hour-add-btn day-hour-add-btn-secondary"
        @click="emit('open-add')"
      >
        <i class="ti ti-plus" aria-hidden="true"></i>
        เพิ่มช่วงเวลา
      </button>
      <p v-if="!canAddMore && hours.length" class="muted day-hour-full-note">
        ครบช่วงเวลาในวันนี้แล้ว (ถึง 23:59)
      </p>
    </div>
  </div>
</template>

<style scoped>
.admin-day-schedule {
  margin-bottom: 16px;
}

.admin-day-schedule--compact {
  padding: 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md, 12px);
  background: color-mix(in srgb, var(--color-surface) 92%, var(--color-primary) 8%);
}

.admin-day-schedule-head {
  margin-bottom: 10px;
}

.admin-day-schedule-head .admin-subtitle {
  margin: 0 0 4px;
}

.admin-day-schedule-head .muted {
  margin: 0;
}

.day-hour-form {
  margin-top: 14px;
}

.day-hour-form .admin-option-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.day-hour-form .admin-form-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.day-hour-form .admin-form-row .btn {
  flex: 1;
  min-width: 120px;
}

.day-hour-edit-note {
  margin: 0;
}

.day-hour-add-btn {
  margin-top: 14px;
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}

.day-hour-actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.day-hour-actions .day-hour-add-btn {
  margin-top: 0;
}

.day-hour-add-btn-secondary {
  background: var(--color-surface);
  color: var(--color-primary-dark);
  border: 1px solid color-mix(in srgb, var(--color-primary) 35%, var(--color-border));
}

.day-hour-full-note {
  margin-top: 12px;
}
</style>
