<template>
  <el-alert v-if="failed" type="error" :closable="false" show-icon :title="$t('tgLoadError')">
    <el-button size="small" @click="retry">{{ $t('retry') }}</el-button>
  </el-alert>
  <TgCard v-else :key="retryKey" @status="$emit('status', $event)"/>
</template>

<script setup>
import {onErrorCaptured, ref} from 'vue'
import TgCard from '@/views/setting/tg-card.vue'

// 错误边界只包 TG 卡本身：此前 onErrorCaptured 挂在整个推送渠道组件上，
// 任意子组件（渠道列表图标、统一开关等）异常都会误触发 TG 报错，
// 且 TgCard 永不挂载、填写表单不显示。接口加载失败由 TgCard 内部处理
// （报错条 + 表单同屏），这里只兜渲染异常。
defineEmits(['status'])
const failed = ref(false)
const retryKey = ref(0)
onErrorCaptured((err) => {
  console.error('[tg-panel]', err)
  failed.value = true
  return false
})
function retry() {
  failed.value = false
  retryKey.value++
}
</script>
