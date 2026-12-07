import { reactive } from 'vue';

let saved = {};
try { saved = JSON.parse(localStorage.getItem('drive-map-settings') || '{}'); } catch { /* invalid storage */ }
const settings = reactive({
  theme: ['dark', 'light'].includes(saved.theme) ? saved.theme : 'dark',
  marker: ['pin', 'dot', 'car'].includes(saved.marker) ? saved.marker : 'pin',
  routeColor: /^#[0-9a-f]{6}$/i.test(saved.routeColor || '') ? saved.routeColor : '#42e3ad',
});

function setSettings(changes) {
  Object.assign(settings, changes);
  try { localStorage.setItem('drive-map-settings', JSON.stringify(settings)); } catch { /* storage unavailable */ }
}

export function useSettings() { return { settings, setSettings }; }
