<script setup>
import { computed, reactive, ref, watch, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import { useAccount } from '../composables/account.js';
import { useSettings } from '../composables/settings.js';
import { notify, confirmAction } from '../composables/ui.js';
import { passwordIssues } from '../services/accountForms.js';
const router = useRouter();
const { account, service } = useAccount();
const { settings, setSettings } = useSettings();
const section = ref('profile');
const nickname = ref('');
const busy = ref('');
const error = ref('');
const password = reactive({ current: '', next: '', confirmation: '' });
let active = true;
const profile = computed(() => account.value?.profile || service.GUEST_PROFILE);
const memberReady = computed(() => account.value?.isMember && account.value.status === 'ready');
const noPassword = computed(() => profile.value.provider === 'google.com');
const roleLabel = computed(() => ({ guest: '기본 계정', user: '일반 사용자', admin: '관리자' }[profile.value.role] || '권한 확인 중'));
const wallpapers = [ { id: 'interior', label: '차량 실내' }, { id: 'aurora', label: '오로라' }, { id: 'sunset', label: '노을' }, { id: 'ocean', label: '심해' }, { id: 'midnight', label: '미드나잇' } ];
const customWallpaper = computed(() => profile.value.wallpaper && !profile.value.wallpaper.startsWith('preset:'));
const clearPasswords = () => { password.current = password.next = password.confirmation = ''; };
watch(() => [account.value?.uid, profile.value.nickname], () => { nickname.value = profile.value.nickname; }, { immediate: true });
watch(() => account.value?.uid, () => { clearPasswords(); error.value = ''; });
watch(section, () => { clearPasswords(); error.value = ''; });
onBeforeUnmount(() => { active = false; clearPasswords(); });
async function run(key, operation, message) {
  if (busy.value) return;
  if (!memberReady.value) { error.value = account.value?.isGuest ? service.errorMessage({ code: 'account/guest-restricted' }) : '계정 정보를 확인한 뒤 다시 시도하세요.'; return; }
  const uid = account.value.uid;
  busy.value = key;
  error.value = '';
  try {
    await operation();
    if (active && uid === account.value?.uid) notify(message);
  } catch (failure) { if (active && uid === account.value?.uid) error.value = service.errorMessage(failure); }
  finally { busy.value = ''; }
}
function saveNickname() {
  if (nickname.value.trim() === profile.value.nickname) { notify('바뀐 내용이 없습니다.'); return; }
  return run('nickname', () => service.updateNickname(nickname.value), '닉네임을 변경했습니다.');
}
async function savePassword() {
  if (noPassword.value) return;
  const issue = passwordIssues(password.current, password.next, password.confirmation, service.limits.PASSWORD_MIN);
  if (issue) { error.value = issue; return; }
  await run('password', async () => {
    try { await service.changePassword(password.current, password.next); clearPasswords(); }
    catch (failure) { if (failure.code === 'auth/invalid-credential') throw { code: 'auth/wrong-password', message: '현재 비밀번호가 틀렸습니다.' }; throw failure; }
  }, '비밀번호를 변경했습니다.');
}
function upload(event, type) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  return run(type, () => type === 'photo' ? service.uploadProfilePhoto(file) : service.uploadWallpaper(file), type === 'photo' ? '프로필 사진을 변경했습니다.' : '내 사진으로 배경화면을 변경했습니다.');
}
async function accountAction() {
  if (busy.value) return;
  if (!account.value?.isMember) return router.push({ name: 'profiles' });
  const uid = account.value.uid;
  if (!await confirmAction({ title: '로그아웃', message: `${profile.value.nickname} 님의 세션을 종료하고 기본 계정(SSAFY)으로 전환할까요?`, confirmLabel: '로그아웃' })) return;
  if (!active || account.value?.uid !== uid) return;
  busy.value = 'logout';
  try { await service.useGuest(); if (active) { notify('기본 계정(SSAFY)으로 전환했습니다.'); await router.push({ name: 'home' }); } }
  catch (failure) { if (active) error.value = service.errorMessage(failure); }
  finally { busy.value = ''; }
}
function displaySetting(changes) { setSettings(changes); notify('화면·지도 설정을 저장했습니다.'); }
</script>

<template>
  <section class="page settings-page"><p class="eyebrow">PREFERENCES</p><h1 class="page-title">설정</h1><div class="settings-layout"><aside class="settings-sidebar"><div class="identity card"><span class="settings-avatar"><img v-if="profile.photoURL" :src="profile.photoURL" alt="" /><span v-else>{{ profile.nickname.slice(0, 1) }}</span></span><strong>{{ profile.nickname }}</strong><small class="muted">{{ roleLabel }}</small></div><nav aria-label="설정 항목" class="settings-nav"><button v-for="item in [{ id:'profile', label:'내 프로필' },{ id:'password', label:'비밀번호' },{ id:'wallpaper', label:'배경화면' },{ id:'display', label:'화면·지도' }]" :key="item.id" type="button" :class="{ active: section === item.id }" :aria-current="section === item.id ? 'page' : undefined" @click="section = item.id">{{ item.label }}<span>›</span></button><RouterLink v-if="account?.isAdmin" :to="{ name:'admin' }">회원 관리<span class="badge">관리자</span></RouterLink></nav><button type="button" class="button secondary account-action" :disabled="!!busy" @click="accountAction">{{ account?.isMember ? '로그아웃' : '로그인 · 사용자 전환' }}</button></aside><div class="settings-content card"><div v-if="!account?.isMember && section !== 'display'" class="guest-notice"><strong>기본 계정(SSAFY)은 정보를 변경할 수 없습니다.</strong><p class="muted">로그인하면 닉네임, 사진과 배경을 내 계정에 저장할 수 있습니다.</p><RouterLink :to="{ name: 'profiles' }" class="button secondary">사용자 전환</RouterLink></div><p v-if="account?.status === 'loading'" class="muted" role="status">계정 정보를 확인 중입니다…</p><p v-if="account?.status === 'error'" class="error-text" role="alert">{{ service.errorMessage(account.error) }}</p><p v-if="error" class="error-text" role="alert">{{ error }}</p>
      <section v-if="section === 'profile'"><h2>내 프로필</h2><p class="muted">{{ profile.email || '로그인 없이 쓰는 공용 계정' }}</p><div class="photo-row"><span class="settings-avatar large"><img v-if="profile.photoURL" :src="profile.photoURL" alt="프로필 사진" /><span v-else>{{ profile.nickname.slice(0, 1) }}</span></span><div><label class="button secondary file-button" :class="{ disabled: !memberReady || !!busy }">{{ busy === 'photo' ? '업로드 중…' : '사진 변경' }}<input type="file" accept="image/*" :disabled="!memberReady || !!busy" @change="upload($event, 'photo')" /></label><button v-if="account?.isMember && profile.photoURL" type="button" class="button secondary" :disabled="!memberReady || !!busy" @click="run('removePhoto', () => service.removeProfilePhoto(), '기본 이미지로 되돌렸습니다.')">사진 삭제</button><p class="muted file-help">이미지 파일 · 최대 5MB</p></div></div><form class="form-grid" @submit.prevent="saveNickname"><label class="field">닉네임<input v-model="nickname" :maxlength="service.limits.NICKNAME_MAX" :readonly="!memberReady" :disabled="!!busy" autocomplete="nickname" required /></label><button class="button primary" type="submit" :disabled="!memberReady || !!busy">{{ busy === 'nickname' ? '저장 중…' : '닉네임 저장' }}</button></form></section>
      <section v-else-if="section === 'password'"><h2>비밀번호 변경</h2><p v-if="noPassword && account?.isMember" class="muted">Google 계정은 Google 계정 설정에서 비밀번호를 관리합니다.</p><p v-else class="muted">현재 비밀번호를 확인한 뒤 새 비밀번호로 변경합니다.</p><form class="form-grid" @submit.prevent="savePassword"><fieldset :disabled="!memberReady || noPassword || !!busy"><input type="text" :value="profile.email || ''" autocomplete="username" class="password-username" aria-label="계정 이메일" readonly /><label class="field">현재 비밀번호<input v-model="password.current" type="password" autocomplete="current-password" required /></label><label class="field">새 비밀번호<input v-model="password.next" type="password" autocomplete="new-password" :minlength="service.limits.PASSWORD_MIN" required /></label><label class="field">새 비밀번호 확인<input v-model="password.confirmation" type="password" autocomplete="new-password" required /></label><button class="button primary" type="submit">{{ busy === 'password' ? '변경 중…' : '비밀번호 변경' }}</button></fieldset></form></section>
      <section v-else-if="section === 'wallpaper'"><h2>배경화면</h2><p class="muted">차량 실내에 어울리는 분위기를 선택하세요.</p><div class="wallpaper-grid" role="group" aria-label="배경화면 프리셋"><button v-for="wallpaper in wallpapers" :key="wallpaper.id" type="button" class="wallpaper-option" :aria-pressed="profile.wallpaper === `preset:${wallpaper.id}`" :disabled="!memberReady || !!busy" @click="run('wallpaper', () => service.setWallpaperPreset(wallpaper.id), `배경화면을 '${wallpaper.label}'(으)로 변경했습니다.`)"><span class="wallpaper-swatch" :class="wallpaper.id"></span><span>{{ wallpaper.label }} {{ profile.wallpaper === `preset:${wallpaper.id}` ? '✓' : '' }}</span></button><div v-if="customWallpaper" class="wallpaper-option"><span class="wallpaper-swatch"><img :src="profile.wallpaper" alt="현재 배경화면" /></span><span>내 사진 ✓</span></div></div><label class="button secondary file-button" :class="{ disabled: !memberReady || !!busy }">{{ busy === 'wallpaper' ? '변경 중…' : '내 사진 올리기' }}<input type="file" accept="image/*" :disabled="!memberReady || !!busy" @change="upload($event, 'wallpaper')" /></label><p class="muted file-help">이미지 파일 · 최대 10MB</p></section>
      <section v-else><h2>화면·지도</h2><p class="muted">이 기기에 저장되며 기본 계정에서도 사용할 수 있습니다.</p><div class="form-grid"><label class="field">화면 테마<select :value="settings.theme" @change="displaySetting({ theme: $event.target.value })"><option value="dark">다크 · 야간 주행</option><option value="light">라이트 · 주간 주행</option></select></label><label class="field">지도 위치 마커<select :value="settings.marker" @change="displaySetting({ marker: $event.target.value })"><option value="pin">핀</option><option value="dot">원형</option><option value="car">자동차</option></select></label><label class="field">경로 색상<div class="color-row"><input type="color" :value="settings.routeColor" aria-label="경로 색상 선택" @change="displaySetting({ routeColor: $event.target.value })" /><span class="muted">{{ settings.routeColor }}</span></div></label></div></section>
    </div></div></section>
</template>

<style scoped>
.settings-layout{display:grid;grid-template-columns:205px minmax(0,1fr);gap:24px;margin-top:24px}.identity{display:flex;flex-direction:column;align-items:center;gap:10px;padding:20px}.settings-avatar{width:58px;height:58px;border-radius:18px;display:grid;place-items:center;background:rgba(116,216,184,.13);color:var(--accent,#77d9ba);font-size:22px;overflow:hidden}.settings-avatar img{width:100%;height:100%;object-fit:cover}.settings-avatar.large{width:84px;height:84px}.settings-nav{display:grid;gap:5px;margin:18px 0}.settings-nav button,.settings-nav a{display:flex;justify-content:space-between;gap:10px;align-items:center;padding:13px 15px;border:0;border-radius:9px;background:transparent;color:var(--muted,#9db5ae);font:inherit;text-decoration:none;cursor:pointer}.settings-nav button.active{background:rgba(100,210,175,.12);color:var(--accent,#77d9ba)}.account-action{width:100%;justify-content:center;font-size:12px}.settings-content{padding:30px;min-width:0}.settings-content h2{margin:0 0 12px}.settings-content section>p{margin-bottom:24px}.settings-content .form-grid{max-width:420px}.settings-content fieldset{border:0;margin:0;padding:0;display:grid;gap:18px;min-width:0}.guest-notice{padding:18px;border-radius:12px;background:rgba(206,173,114,.08);border:1px solid rgba(206,173,114,.25);margin-bottom:24px;font-size:13px}.guest-notice p{line-height:1.7}.photo-row{display:flex;gap:18px;align-items:center;margin:24px 0}.photo-row .button{font-size:12px;margin-right:8px}.file-button{position:relative;cursor:pointer;overflow:hidden}.file-button input{position:absolute;inset:0;opacity:0;width:100%;cursor:pointer}.file-button:focus-within{outline:2px solid var(--accent,#77d9ba);outline-offset:3px}.file-button.disabled{opacity:.45;cursor:default}.file-help{font-size:11px;margin:10px 0}.wallpaper-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:22px 0}.wallpaper-option{display:flex;flex-direction:column;gap:10px;border:1px solid var(--border,#304b48);border-radius:12px;padding:8px;background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer}.wallpaper-option[aria-pressed=true]{border-color:var(--accent,#77d9ba)}.wallpaper-swatch{height:75px;width:100%;border-radius:8px;overflow:hidden;background:#101d29}.wallpaper-swatch img{width:100%;height:100%;object-fit:cover}.interior{background:linear-gradient(135deg,#333124,#071b1a)}.aurora{background:linear-gradient(135deg,#113840,#509979,#251952)}.sunset{background:linear-gradient(135deg,#f8b96a,#8a4759,#253857)}.ocean{background:linear-gradient(135deg,#175c79,#072c45,#06121d)}.midnight{background:linear-gradient(135deg,#1a2248,#0a101c)}.color-row{display:flex;align-items:center;gap:16px}.color-row input{width:70px;height:44px;padding:5px}.password-username{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden;opacity:0}@media(max-width:750px){.settings-layout{grid-template-columns:1fr;gap:16px}.identity{display:none}.settings-nav{grid-template-columns:repeat(2,1fr);margin:0 0 10px}.settings-content{padding:22px}.wallpaper-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.photo-row{align-items:start}.account-action{width:auto}}
</style>
