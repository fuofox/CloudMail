<template>
  <svg class="cm-logo" viewBox="0 0 48 48" role="img" aria-label="logo" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path class="cm-logo-ink" d="M8 10h11M13.5 10v18M8 19h11M8 28h11l-3 8" />
    <path class="cm-logo-accent" d="M24 13l8 7 8-7M24 13v17a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V13" />
  </svg>
</template>
<style scoped>
.cm-logo { width: 36px; height: 36px; flex-shrink: 0; display: block; }
.cm-logo path { fill: none; stroke-width: 3.4; }
.cm-logo-ink { stroke: var(--el-text-color-primary); }
.cm-logo-accent { stroke: var(--cm-logo-accent, var(--el-color-primary)); }
</style>
