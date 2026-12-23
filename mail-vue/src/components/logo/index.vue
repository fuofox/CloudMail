<template>
  <svg class="cm-logo" viewBox="0 0 48 48" role="img" aria-label="logo">
    <defs>
      <linearGradient :id="gid" x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="var(--el-color-primary)" />
        <stop offset="1" stop-color="var(--cm-logo-end, #22d3ee)" />
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="44" height="44" rx="12" :fill="`url(#${gid})`" />
    <path d="M11 16.5 24 26l13-9.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M11 16.5V32a2.5 2.5 0 0 0 2.5 2.5h21A2.5 2.5 0 0 0 37 32V16.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" opacity=".92" />
    <circle cx="37" cy="11" r="3.2" fill="#fff" opacity=".95" />
  </svg>
</template>
<script setup>
import { computed } from 'vue'
const gid = computed(() => 'cm-logo-grad-' + Math.random().toString(36).slice(2, 8))
</script>
<style scoped>
.cm-logo { width: 36px; height: 36px; flex-shrink: 0; display: block; }
</style>
