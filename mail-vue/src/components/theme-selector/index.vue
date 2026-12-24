<template>
  <div class="theme-options" role="radiogroup" :aria-label="t('themeStyle')">
    <label
      v-for="theme in THEMES"
      :key="theme.id"
      class="theme-card"
      :class="{ 'is-selected': uiStore.theme === theme.id }"
    >
      <span class="theme-preview" :style="{ background: theme.preview.bg }" aria-hidden="true">
        <span class="preview-sidebar" :style="{ background: theme.preview.sidebar }">
          <i :style="{ background: theme.preview.accent }"/><i :style="{ background: theme.preview.bar }"/><i :style="{ background: theme.preview.bar }"/>
        </span>
        <span class="preview-list" :style="{ background: theme.preview.surface }">
          <i :style="{ background: theme.preview.bar }"/><i :style="{ background: theme.preview.line }"/><i :style="{ background: theme.preview.line }"/>
        </span>
        <span class="preview-main" :style="{ background: theme.preview.surface }">
          <i :style="{ background: theme.preview.bar }"/><i :style="{ background: theme.preview.line }"/><i :style="{ background: theme.preview.line }"/>
        </span>
      </span>
      <span class="theme-caption">
        <span>{{ t(theme.labelKey) }}</span>
        <input
          type="radio"
          :name="groupName"
          :value="theme.id"
          :checked="uiStore.theme === theme.id"
          @change="uiStore.setTheme(theme.id)"
        >
      </span>
    </label>
  </div>
</template>

<script setup>
import {useId} from 'vue'
import {useI18n} from 'vue-i18n'
import {useUiStore} from '@/store/ui.js'
import {THEMES} from '@/theme/themes.js'

const {t} = useI18n()
const uiStore = useUiStore()
const groupName = useId()
</script>

<style scoped lang="scss">
.theme-options {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 180px));
  gap: 16px;
  width: 100%;
  max-width: 620px;
}
.theme-card {
  min-width: 0;
  padding: 8px;
  border: 1px solid var(--el-border-color);
  border-radius: var(--cm-radius-lg);
  background: var(--el-bg-color);
  cursor: pointer;
  transition: border-color .15s ease, box-shadow .15s ease, transform .15s ease;
  &:hover { border-color: var(--el-color-primary); transform: translateY(-1px); }
  &.is-selected {
    border-color: var(--el-color-primary);
    box-shadow: 0 0 0 1px var(--el-color-primary), var(--cm-shadow);
  }
  &:has(input:focus-visible) { outline: 2px solid var(--el-color-primary); outline-offset: 3px; }
}
.theme-preview {
  display: flex;
  gap: 3px;
  aspect-ratio: 1.6;
  overflow: hidden;
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--cm-radius-md);
  padding: 5px;
  i { display: block; height: 6px; border-radius: var(--cm-radius-pill); }
  .preview-sidebar {
    display: grid; align-content: start; gap: 7px; width: 24%;
    padding: 8px 5px; border-radius: var(--cm-radius-sm);
    i:first-child { height: 10px; border-radius: var(--cm-radius-sm); }
  }
  .preview-list {
    display: grid; align-content: start; gap: 9px; width: 34%;
    padding: 8px 6px; border-radius: var(--cm-radius-sm);
    i:first-child { width: 70%; }
  }
  .preview-main {
    display: grid; flex: 1; align-content: start; gap: 9px;
    padding: 8px 6px; border-radius: var(--cm-radius-sm);
    i:first-child { width: 55%; height: 8px; }
  }
}
.theme-caption {
  display: flex; align-items: center; justify-content: space-between;
  gap: 8px; min-height: 32px; padding-top: 4px;
  font-size: 14px; color: var(--el-text-color-primary);
  input { flex-shrink: 0; margin: 0; accent-color: var(--el-color-primary); cursor: pointer; }
}
</style>
