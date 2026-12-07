import { createRouter, createWebHashHistory } from 'vue-router';
import { notify } from './composables/ui.js';

const routes = [
  { path: '/', name: 'home', component: () => import('./views/HomeView.vue') },
  { path: '/navigation', name: 'navigation', component: () => import('./views/NavigationView.vue') },
  { path: '/weather', name: 'weather', component: () => import('./views/WeatherView.vue') },
  { path: '/logs', name: 'logs', component: () => import('./views/LogsView.vue') },
  { path: '/report', name: 'report', component: () => import('./views/ReportView.vue') },
  { path: '/chat', name: 'chat', component: () => import('./views/ChatView.vue') },
  { path: '/profiles', name: 'profiles', component: () => import('./views/ProfilesView.vue') },
  { path: '/login', name: 'login', component: () => import('./views/LoginView.vue') },
  { path: '/signup', name: 'signup', component: () => import('./views/SignupView.vue') },
  { path: '/settings', name: 'settings', component: () => import('./views/SettingsView.vue') },
  { path: '/admin', name: 'admin', component: () => import('./views/AdminView.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/' },
];
const router = createRouter({ history: createWebHashHistory(), routes });
router.beforeEach((to) => {
  if (to.name === 'chat' && !window.Account?.current.canUseChat) {
    notify('AI 챗봇은 로그인한 일반 사용자와 관리자가 이용할 수 있습니다.', 'warn');
    return { name: 'profiles' };
  }
  if (to.name === 'admin' && !window.Account?.current.isAdmin) {
    notify('관리자 계정으로 로그인하세요.', 'warn');
    return { name: 'settings' };
  }
});
export default router;
