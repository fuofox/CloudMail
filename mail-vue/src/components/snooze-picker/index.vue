<template>
  <el-dialog v-model="visible" :title="$t('snoozePickTime')" width="340px" append-to-body>
    <div class="cm-snooze-options">
      <button type="button" v-for="opt in presets" :key="opt.key" @click="pick(opt.time())">
        <Icon icon="lucide:clock" width="16" height="16" />
        <span>{{ $t(opt.label) }}</span>
        <span class="cm-snooze-when">{{ formatWhen(opt.time()) }}</span>
      </button>
      <div class="cm-snooze-custom">
        <span>{{ $t('snoozeCustom') }}</span>
        <el-date-picker v-model="customTime" type="datetime" :placeholder="$t('snoozePickTime')"
                        value-format="x" :disabled-date="disablePast" style="width: 100%" />
      </div>
      <button type="button" class="cm-snooze-cancel" v-if="showCancel" @click="pick(null)">
        <Icon icon="lucide:bell-off" width="16" height="16" />
        <span>{{ $t('snoozeCancel') }}</span>
      </button>
    </div>
    <template #footer>
      <el-button @click="visible = false">{{ $t('cancel') }}</el-button>
      <el-button type="primary" :disabled="!customTime" @click="pick(Number(customTime))">{{ $t('confirm') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import {ref} from "vue";
import {Icon} from "@iconify/vue";

const emit = defineEmits(['pick'])
const visible = ref(false)
const customTime = ref(null)
const showCancel = ref(false)

function atTime(base, hour, minute = 0) {
  const d = new Date(base)
  d.setHours(hour, minute, 0, 0)
  return d.getTime()
}

const presets = [
  {key: '1h', label: 'snoozeIn1Hour', time: () => Date.now() + 3600 * 1000},
  {key: 'tonight', label: 'snoozeTonight', time: () => {
    const t = atTime(Date.now(), 20)
    return t > Date.now() ? t : atTime(Date.now() + 86400 * 1000, 20)
  }},
  {key: 'tomorrow', label: 'snoozeTomorrow', time: () => atTime(Date.now() + 86400 * 1000, 9)},
  {key: 'nextWeek', label: 'snoozeNextWeek', time: () => {
    const d = new Date()
    const add = ((8 - d.getDay()) % 7) || 7 // 下周一
    return atTime(Date.now() + add * 86400 * 1000, 9)
  }},
]

function formatWhen(ts) {
  const d = new Date(ts)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function disablePast(date) {
  return date.getTime() < Date.now() - 86400 * 1000
}

function open(withCancel = false) {
  showCancel.value = withCancel
  customTime.value = null
  visible.value = true
}

function pick(ts) {
  visible.value = false
  emit('pick', ts)
}

defineExpose({open})
</script>

<style scoped>
.cm-snooze-options { display: flex; flex-direction: column; gap: 6px; }
.cm-snooze-options > button {
  display: flex; align-items: center; gap: 10px; width: 100%;
  padding: 10px 12px; border: 1px solid var(--el-border-color-light);
  border-radius: var(--cm-radius-md); background: transparent; color: inherit;
  cursor: pointer; font-size: 14px; text-align: left;
}
.cm-snooze-options > button:hover { background: var(--el-fill-color-light); }
.cm-snooze-when { margin-left: auto; opacity: .55; font-size: 12px; }
.cm-snooze-custom { display: flex; flex-direction: column; gap: 6px; padding: 6px 2px; font-size: 14px; }
.cm-snooze-cancel { color: var(--el-color-danger); }
</style>
