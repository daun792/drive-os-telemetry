<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppIcon from './components/AppIcon.vue';
import { useAccount, stopAccount } from './composables/account.js';
import { useSettings } from './composables/settings.js';
import { useUi, resolveModal } from './composables/ui.js';
import { startTelemetry, stopTelemetry, useTelemetry } from './composables/telemetry.js';

const route = useRoute();
const router = useRouter();
const { account } = useAccount();
const { settings } = useSettings();
const { toast, modal } = useUi();
const { connection } = useTelemetry();
const clock = ref('');
const online = ref(navigator.onLine);
let timer;
const menus = [
  ['home', '홈'], ['navigation', '내비게이션'], ['weather', '날씨'], ['logs', '데이터 시각화'], ['report', '주행 리포트'], ['chat', 'AI 어시스턴트'],
];
const name = computed(() => account.value?.profile?.nickname || 'SSAFY');
const photo = computed(() => account.value?.profile?.photoURL || 'assets/profile-ssafy.svg');
const wallpaper = computed(() => account.value?.profile?.wallpaper || 'preset:interior');
const preset = computed(() => wallpaper.value.startsWith('preset:') ? wallpaper.value.slice(7) : 'custom');
const customBackground = computed(() => preset.value === 'custom' ? { '--wallpaper-image': `url(${JSON.stringify(wallpaper.value)})` } : {});
function updateClock() { clock.value = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(Date.now()); }
function networkChange() { online.value = navigator.onLine; }
function back() { if (router.options.history.state.back) router.back(); else router.push({ name: 'home' }); }
function closeKey(event) { if (event.key === 'Escape') resolveModal(false); }
watch(account, (snapshot) => {
  if (route.name === 'chat' && !snapshot.canUseChat) router.replace({ name: 'profiles' });
  if (route.name === 'admin' && !snapshot.isAdmin) router.replace({ name: 'settings' });
});
onMounted(() => {
  updateClock();
  timer = setInterval(updateClock, 1000);
  window.addEventListener('online', networkChange);
  window.addEventListener('offline', networkChange);
  window.addEventListener('keydown', closeKey);
  startTelemetry();
});
onUnmounted(() => {
  clearInterval(timer);
  stopTelemetry();
  stopAccount();
  window.removeEventListener('online', networkChange);
  window.removeEventListener('offline', networkChange);
  window.removeEventListener('keydown', closeKey);
});
</script>

<template>
  <div class="car-shell" :data-wallpaper="preset" :style="customBackground">
    <div class="tablet" :data-theme="settings.theme" :data-account="account?.isAdmin ? 'admin' : account?.isMember ? 'member' : 'guest'">
      <header class="system-header">
        <div class="header-left"><button v-if="route.name !== 'home'" class="icon-button" aria-label="뒤로 가기" @click="back"><AppIcon name="back" /></button><RouterLink class="brand" :to="{ name: 'home' }">DRIVE<span>OS</span><small>05</small></RouterLink></div>
        <div class="header-system"><time>{{ clock }}</time><span class="network"><AppIcon name="wifi" />{{ online ? '온라인' : '오프라인' }}</span><span class="battery">▰ 100%</span></div>
        <RouterLink class="identity" :to="{ name: 'profiles' }"><span>안녕하세요! <strong>{{ name }}</strong>님</span><img :src="photo" alt="사용자 프로필" /></RouterLink>
      </header>
      <div class="tablet-body">
        <aside class="side-nav" aria-label="주요 메뉴">
          <div class="nav-kicker">ON THE ROAD</div>
          <nav><RouterLink v-for="[key, text] in menus" :key="key" :to="{ name: key }" :class="{ selected: route.name === key }"><AppIcon :name="key" /><span>{{ text }}</span><span v-if="key === 'logs'" class="nav-new">NEW</span></RouterLink></nav>
          <div class="nav-bottom"><div class="source-status"><span class="status-dot" :class="{ live: connection === 'LIVE' }"></span>{{ connection }}<small>DRIVING DATA</small></div><RouterLink :to="{ name: 'settings' }" :class="{ selected: route.name === 'settings' }"><AppIcon name="settings" /><span>설정</span></RouterLink><RouterLink v-if="account?.isAdmin" :to="{ name: 'admin' }"><AppIcon name="user" /><span>회원 관리</span></RouterLink></div>
        </aside>
        <main id="mainContent" class="app-content"><RouterView /></main>
      </div>
      <footer class="system-footer"><RouterLink class="footer-home" :to="{ name: 'home' }" aria-label="홈으로"><AppIcon name="home" /></RouterLink><span class="footer-project">SSAFY · 서울 21반 <i></i> 박민지 · 정다은</span><div class="footer-shortcuts"><RouterLink :to="{ name: 'profiles' }" aria-label="사용자 전환"><AppIcon name="user" /></RouterLink><RouterLink :to="{ name: 'settings' }" aria-label="설정"><AppIcon name="settings" /></RouterLink></div></footer>
      <Transition name="toast"><div v-if="toast" class="toast-message" :class="toast.type" role="status">{{ toast.message }}</div></Transition>
      <div v-if="modal" class="modal-backdrop" @click.self="resolveModal(false)"><section class="modal-card card" role="alertdialog" aria-modal="true" aria-labelledby="modalTitle"><h2 id="modalTitle">{{ modal.title }}</h2><p>{{ modal.message }}</p><div class="dialog-actions"><button class="button secondary" @click="resolveModal(false)">취소</button><button class="button primary" autofocus @click="resolveModal(true)">{{ modal.confirmLabel }}</button></div></section></div>
    </div>
    <p class="shell-caption">DRIVE OS / DATA VISUALIZATION <span>EMBEDDED PROJECT 05</span></p>
  </div>
</template>
