<!-- Replaces VitePress's sun-and-moon switch with the landing page's theme pill: a white or black
     stone and the theme's name. Wired in through an alias in config.mts. -->
<script lang="ts" setup>
import { inject, onMounted, ref } from 'vue';
import { useData } from 'vitepress';

const { isDark } = useData();
// VitePress provides this to animate the switch; flipping isDark is the fallback.
const toggleAppearance = inject('toggle-appearance', () => {
  isDark.value = !isDark.value;
});
// aria-pressed waits for the browser: the server can't know the theme, and hydration keeps
// attributes as the server wrote them.
const mounted = ref(false);
onMounted(() => { mounted.value = true; });
</script>

<template>
  <button
    class="theme-pill"
    type="button"
    aria-label="Dark theme"
    :aria-pressed="mounted ? isDark : undefined"
    @click="toggleAppearance"
  >
    <i aria-hidden="true" />
    <!-- Both names are rendered and CSS shows one: the server can't know the visitor's theme, so
         text that depends on isDark wouldn't match what the browser renders. -->
    <span class="light">Light</span>
    <span class="dark">Dark</span>
  </button>
</template>

<style scoped>
.theme-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 12px 5px 7px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 999px;
  background: transparent;
  color: var(--vp-c-text-1);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  transition: border-color .25s;
}
.theme-pill:hover {
  border-color: var(--vp-c-text-3);
}
.theme-pill i {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #fff 0 18%, #dcd8cf 55%, #a9a497 100%);
  box-shadow: 0 1px 2px rgb(0 0 0 / .3);
}
.theme-pill .dark,
.dark .theme-pill .light {
  display: none;
}
.dark .theme-pill .dark {
  display: inline;
}
.dark .theme-pill i {
  background: radial-gradient(circle at 35% 35%, #666 0 12%, #222 55%, #000 100%);
}
</style>
