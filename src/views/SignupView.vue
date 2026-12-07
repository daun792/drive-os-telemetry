<script setup>
import { computed, reactive, ref, watch, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import { useAccount } from '../composables/account.js';
import { notify } from '../composables/ui.js';
import { signupIssues, validEmail } from '../services/accountForms.js';
const router = useRouter();
const { account, service } = useAccount();
const form = reactive({ nickname: '', email: '', password: '', confirmation: '' });
const emailState = ref('empty');
const emailMessage = ref('');
const error = ref('');
const busy = ref(false);
const attempted = ref(false);
let checkTimer;
let sequence = 0;
let active = true;
const issues = computed(() => signupIssues(form, emailState.value, service.limits));
const ready = computed(() => Object.keys(issues.value).length === 0 && !busy.value);
async function checkEmail(value) {
  const token = ++sequence;
  const email = value.trim().toLowerCase();
  emailState.value = 'checking';
  emailMessage.value = '가입 여부를 확인하고 있습니다…';
  try {
    const taken = await service.isEmailRegistered(email);
    if (!active || token !== sequence) return null;
    emailState.value = taken ? 'taken' : 'available';
    emailMessage.value = taken ? '이미 가입된 이메일입니다.' : '사용할 수 있는 이메일입니다.';
  } catch (failure) {
    if (!active || token !== sequence) return null;
    emailState.value = 'unknown';
    emailMessage.value = `중복 여부를 확인하지 못했습니다. 가입 단계에서 다시 확인합니다. ${service.errorMessage(failure)}`;
  }
  return emailState.value;
}
watch(() => form.email, (value) => {
  clearTimeout(checkTimer);
  sequence += 1;
  error.value = '';
  if (!value.trim()) { emailState.value = 'empty'; emailMessage.value = ''; }
  else if (!validEmail(value)) { emailState.value = 'invalid'; emailMessage.value = '이메일 형식이 올바르지 않습니다.'; }
  else { emailState.value = 'checking'; emailMessage.value = '가입 여부를 확인하고 있습니다…'; checkTimer = setTimeout(() => checkEmail(value), 350); }
}, { flush: 'sync' });
onBeforeUnmount(() => { active = false; sequence += 1; clearTimeout(checkTimer); form.password = form.confirmation = ''; });
async function finish(snapshot) {
  if (!active) return;
  form.password = form.confirmation = '';
  notify(`가입 완료! ${snapshot.profile.nickname} 님, 환영합니다.`);
  await router.push({ name: 'home' });
}
async function signup() {
  attempted.value = true;
  if (!ready.value) return;
  busy.value = true;
  error.value = '';
  clearTimeout(checkTimer);
  const submission = { ...form };
  try {
    const state = await checkEmail(submission.email);
    if (!active || state === null || state === 'taken') return;
    await finish(await service.signup({ nickname: submission.nickname, email: submission.email, password: submission.password }));
  } catch (failure) {
    if (!active) return;
    error.value = service.errorMessage(failure);
    if (failure.code === 'auth/email-already-in-use') { emailState.value = 'taken'; emailMessage.value = '이미 가입된 이메일입니다.'; }
  } finally { busy.value = false; }
}
async function googleSignup() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try { await finish(await service.loginWithGoogle()); }
  catch (failure) { if (active) error.value = service.errorMessage(failure); }
  finally { busy.value = false; }
}
</script>

<template>
  <section class="page signup-page"><div class="signup-heading"><p class="eyebrow">MAKE IT YOURS</p><h1 class="page-title">새 드라이버 프로필</h1><p class="muted">차량을 함께 사용해도, 나만의 설정과 대화는 내 계정에.</p></div><div class="card signup-card"><p v-if="account?.status === 'offline'" class="error-text">Firebase 설정이 없어 회원가입을 사용할 수 없습니다. config.js의 FIREBASE_CONFIG를 확인하세요.</p><form class="form-grid" @submit.prevent="signup"><fieldset :disabled="busy"><label class="field">닉네임<input v-model="form.nickname" autocomplete="nickname" :maxlength="service.limits.NICKNAME_MAX" placeholder="운전자 이름" required /><small v-if="attempted && issues.nickname" class="error-text">{{ issues.nickname }}</small></label><label class="field">이메일<input v-model="form.email" type="email" autocomplete="username" placeholder="driver@example.com" required :aria-invalid="['taken','invalid'].includes(emailState)" aria-describedby="signup-email-status" /><small id="signup-email-status" :class="{ 'error-text': ['taken','invalid'].includes(emailState), available: emailState === 'available', muted: !['taken','invalid','available'].includes(emailState) }" role="status">{{ emailMessage }}</small></label><div class="password-grid"><label class="field">비밀번호<input v-model="form.password" type="password" autocomplete="new-password" :minlength="service.limits.PASSWORD_MIN" :placeholder="`${service.limits.PASSWORD_MIN}자 이상`" required /><small v-if="form.password && issues.password" class="error-text">{{ issues.password }}</small></label><label class="field">비밀번호 확인<input v-model="form.confirmation" type="password" autocomplete="new-password" placeholder="한 번 더 입력" required /><small v-if="form.confirmation && issues.confirmation" class="error-text">{{ issues.confirmation }}</small></label></div><p v-if="error" class="error-text" role="alert">{{ error }}</p><button type="submit" class="button primary signup-submit" :disabled="!ready">{{ busy ? '가입 중…' : '프로필 만들고 시작' }}</button></fieldset></form><div class="signup-bottom"><button class="button secondary" type="button" :disabled="busy" @click="googleSignup">Google로 가입·로그인</button><RouterLink :to="{ name: 'profiles' }" class="muted">프로필 선택으로 돌아가기</RouterLink></div><p class="muted signup-note">Google 계정은 첫 로그인 시 회원 프로필이 생성됩니다.</p></div></section>
</template>

<style scoped>
.signup-page{max-width:720px;margin:auto}.signup-heading{margin-bottom:24px}.signup-card{padding:30px}.signup-card fieldset{border:0;margin:0;padding:0;display:grid;gap:20px;min-width:0}.password-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}.field small{line-height:1.6;min-height:18px}.available{color:var(--accent,#77d9ba)}.signup-submit{width:100%;justify-content:center;margin-top:6px}.signup-bottom{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-top:22px;padding-top:22px;border-top:1px solid var(--border,#304b48)}.signup-bottom a{font-size:13px}.signup-note{font-size:12px;line-height:1.6;margin-bottom:0}@media(max-width:650px){.signup-card{padding:22px}.password-grid{grid-template-columns:1fr}.signup-bottom{flex-direction:column;align-items:stretch;text-align:center}}
</style>
