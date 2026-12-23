<template>
  <div v-for="item in rows" :key="item" style="background: var(--el-bg-color)">
    <div :class="'email-row cm-skeleton-row ' + type">
      <el-checkbox disabled class="checkbox"></el-checkbox>
      <div class="pc-star" v-if="showStar">
        <Icon style="color: var(--el-border-color)" icon="lucide:star" width="18" height="18"/>
      </div>
      <div class="cm-skeleton-avatar"></div>
      <div class="cm-skeleton-main">
        <el-skeleton animated>
          <template #template>
            <el-skeleton-item variant="text" style="width: 55%; height: 15px;"/>
            <el-skeleton-item variant="text" style="width: 85%; height: 13px; margin-top: 6px;"/>
          </template>
        </el-skeleton>
      </div>
      <div class="cm-skeleton-time">
        <el-skeleton animated>
          <template #template>
            <el-skeleton-item variant="text" style="width: 52px; height: 13px;"/>
          </template>
        </el-skeleton>
      </div>
    </div>
  </div>
</template>
<script setup>
const props = defineProps({
  rows: {
    type: Number,
    default: 1
  },
  showStar: {
    type: Boolean,
    default: true
  },
  accountShow: {
    type: Boolean,
    default: false
  },
  showStatus: {
    type: Boolean,
    default: false
  },
  showUserInfo: {
    type: Boolean,
    default: false
  },
  type: {
    type: String,
    default: ''
  }
})
import {Icon} from "@iconify/vue";
</script>

<style scoped lang="scss">

.phone-star {
  display: none;
}

.pc-star {
  display: flex;
  width: 40px;
}

:deep(.el-skeleton__item) {
  position: relative;
  top: 2px;
}

@media (max-width: 1366px) {
  .pc-star {
    display: none;
  }
  .phone-star {
    display: block;
    align-self: end;
    padding-right: 16px;
    padding-top: 8px;
  }
  .star-pd {
    padding-top: 6px !important;
  }
}


.cm-skeleton-row { display: flex; align-items: center; height: 64px; padding: 8px 12px 8px 0; box-sizing: border-box; overflow: hidden; }
.cm-skeleton-row .checkbox { flex: 0 0 auto; padding-left: 14px; padding-right: 6px; }
.cm-skeleton-avatar { flex: 0 0 auto; width: 34px; height: 34px; border-radius: 50%; background: var(--el-fill-color); margin: 0 8px 0 2px; }
.cm-skeleton-main { flex: 1 1 auto; min-width: 0; padding-right: 10px; }
.cm-skeleton-time { flex: 0 0 auto; align-self: flex-start; padding-top: 2px; }
</style>
