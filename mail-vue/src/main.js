// After a redeploy, an already-open tab can reference hashed chunks that no
// longer exist; reload once to pick up the new index instead of white-screening.
window.addEventListener('vite:preloadError', () => {
    const key = 'cm-preload-reload-at';
    const last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last > 30000) {
        sessionStorage.setItem(key, String(Date.now()));
        window.location.reload();
    }
});
import {createApp} from 'vue';
import App from './App.vue';
import router from './router';
import './style.css';
import { init } from '@/init/init.js';
import { createPinia } from 'pinia';
import piniaPersistedState from 'pinia-plugin-persistedstate';
import 'element-plus/theme-chalk/dark/css-vars.css';
import 'nprogress/nprogress.css';
import perm from "@/perm/perm.js";
import './theme/themes.css';
import './theme/minimal.css';
import './theme/polish.css';
import './theme/flat-icons.js';
import {applyPanes} from '@/theme/panes.js';
applyPanes()
import {applyThemeToDom, storedThemeId} from '@/theme/themes.js';
applyThemeToDom(storedThemeId())
const pinia = createPinia().use(piniaPersistedState)
import i18n from "@/i18n/index.js";
const app = createApp(App).use(pinia)
await init()
app.use(router).use(i18n).directive('perm',perm)
app.config.devtools = true;

app.mount('#app');
