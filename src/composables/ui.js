import { shallowRef } from 'vue';

const toast = shallowRef(null);
const modal = shallowRef(null);
let timer;
export function notify(message, type = 'info') {
  clearTimeout(timer);
  toast.value = { message, type };
  timer = setTimeout(() => { toast.value = null; }, 5000);
}
export function confirmAction({ title, message, confirmLabel = '확인' }) {
  if (modal.value) modal.value.resolve(false);
  return new Promise((resolve) => { modal.value = { title, message, confirmLabel, resolve }; });
}
export function resolveModal(answer) {
  modal.value?.resolve(answer);
  modal.value = null;
}
export function useUi() { return { toast, modal }; }
