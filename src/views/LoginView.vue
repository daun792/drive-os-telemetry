<script setup>
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAccount } from '../composables/account.js';
import { notify } from '../composables/ui.js';
import { validEmail } from '../services/accountForms.js';
const route = useRoute();
const router = useRouter();
const { account, profiles, service } = useAccount();
const email = ref('');
const password = ref('');
const error = ref('');
const busy = ref(false);
let active = true;
onBeforeUnmount(() => { active = false; password.value = ''; });
const target = computed(() => profiles.value.find((profile) => profile.email?.toLowerCase() === email.value.trim().toLowerCase()));
const googleOnly = computed(() => target.value?.provider === 'google.com' || (route.query.provider === 'google.com' && email.value === route.query.email));
const title = computed(() => target.value?.nickname ? `${target.value.nickname} 님으로 전환` : route.query.nickname && email.value === route.query.email ? `${route.query.nickname} 님으로 전환` : '다시 만나 반가워요');
watch(() => route.query.email, (value) => { email.value = typeof value === 'string' ? value : ''; password.value = ''; error.value = ''; }, { immediate: true });
async function login(google = false) {
  if (busy.value) return;
  error.value = '';
  if (!google && !validEmail(email.value)) { error.value = '유효한 이메일을 입력하세요.'; return; }
  if (!google && !password.value) { error.value = '비밀번호를 입력하세요.'; return; }
  busy.value = true;
  try {
    const snapshot = await (google ? service.loginWithGoogle(email.value.trim() || undefined) : service.login(email.value, password.value));
    if (!active) return;
    password.value = '';
    notify(snapshot.switchedAccount ? `선택한 프로필과 다른 Google 계정(${snapshot.profile.nickname})으로 로그인했습니다.` : `${snapshot.profile.nickname} 님, 환영합니다.`);
    await router.push({ name: 'home' });
  } catch (failure) { if (active) error.value = service.errorMessage(failure); }
  finally { busy.value = false; }
}
</script>

<template>
  <section class="page account-page"><div class="account-intro"><p class="eyebrow">WELCOME BACK</p><h1 class="page-title">{{ title }}</h1><p class="muted">인증을 마치면 개인 프로필과 드라이브 설정을 불러옵니다.</p><RouterLink :to="{ name: 'profiles' }" class="button secondary">다른 프로필 선택</RouterLink></div>
    <div class="card login-card"><form class="form-grid" @submit.prevent="login(false)"><h2>로그인</h2><p v-if="account?.status === 'offline'" class="error-text">계정 기능을 사용하려면 config.js의 FIREBASE_CONFIG를 설정하세요.</p><label class="field">이메일<input v-model="email" type="email" autocomplete="username" placeholder="driver@example.com" required :disabled="busy" /></label><label v-if="!googleOnly" class="field">비밀번호<input v-model="password" type="password" autocomplete="current-password" placeholder="비밀번호 입력" required :disabled="busy" /></label><p v-else class="muted">이 프로필은 Google 계정으로 로그인합니다.</p><p v-if="error" class="error-text" role="alert">{{ error }}</p><button v-if="!googleOnly" type="submit" class="button primary" :disabled="busy">{{ busy ? '인증 중…' : '로그인하고 시작' }}</button></form><div class="divider">{{ googleOnly ? 'GOOGLE ACCOUNT' : '또는' }}</div><button type="button" class="button secondary google-button" :disabled="busy" @click="login(true)"><span class="google-mark">G</span>{{ busy ? '인증 중…' : 'Google로 로그인' }}</button><p class="muted signup-link">처음 오셨나요? <RouterLink :to="{ name: 'signup' }">프로필 만들기</RouterLink></p></div>
  </section>
</template>

<style scoped>
.account-page{display:grid;grid-template-columns:minmax(0,1fr) minmax(280px,400px);gap:48px;align-items:center;max-width:950px;margin:auto}.account-intro .page-title{font-size:clamp(28px,4vw,40px)}.account-intro>p{line-height:1.8}.account-intro>.button{margin-top:24px}.login-card{padding:30px}.login-card h2{margin:0 0 10px}.divider{display:flex;align-items:center;gap:14px;margin:24px 0;color:var(--muted,#9db5ae);font-size:11px;letter-spacing:1.5px}.divider::before,.divider::after{content:'';flex:1;height:1px;background:var(--border,#304b48)}.google-button{width:100%;justify-content:center}.google-mark{display:inline-grid;place-items:center;width:22px;height:22px;background:#fff;border-radius:50%;color:#4285f4;font-weight:800;margin-right:8px}.signup-link{text-align:center;font-size:13px;margin:24px 0 0}.signup-link a{color:var(--accent,#77d9ba)}@media(max-width:800px){.account-page{grid-template-columns:1fr;gap:24px}.login-card{padding:22px}.account-intro>.button{margin-top:10px}}
</style>
