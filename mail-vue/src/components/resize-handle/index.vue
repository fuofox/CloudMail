<template>
  <div
    class="cm-resize-handle" :class="`cm-handle-${pane}`"
    :title="title"
    @pointerdown="startPaneDrag($event, pane)"
    @dblclick="resetPane(pane)"
  ></div>
</template>

<script setup>
import { startPaneDrag, resetPane } from '@/theme/panes.js'

defineProps({
  pane: { type: String, required: true }, // aside | account
  title: { type: String, default: '拖动调整宽度，双击恢复默认' },
})
</script>
