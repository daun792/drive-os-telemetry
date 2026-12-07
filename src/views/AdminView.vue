<script setup>
import { computed, ref, onBeforeUnmount } from 'vue';
import { useAccount } from '../composables/account.js';
import { notify, confirmAction } from '../composables/ui.js';
const { account, profiles, loadingProfiles, profileError, service } = useAccount();
const search = ref('');
const busyUid = ref('');
const error = ref('');
let active = true;
onBeforeUnmount(() => { active = false; });
const visible = computed(() => {
  const query = search.value.trim().toLowerCase();
  return profiles.value.filter((profile) => !query || `${profile.nickname} ${profile.email || ''}`.toLowerCase().includes(query));
});
const adminCount = computed(() => profiles.value.filter((profile) => profile.role === 'admin').length);
const dateText = (value) => value ? new Intl.DateTimeFormat('ko-KR', { dateStyle:'medium', timeZone:'Asia/Seoul' }).format(value) : '확인 중';
async function changeRole(profile) {
  if (!account.value?.isAdmin || account.value.status !== 'ready' || profile.uid === account.value.uid || busyUid.value) return;
  const adminUid = account.value.uid;
  const role = profile.role === 'admin' ? 'user' : 'admin';
  const promote = role === 'admin';
  const confirmed = await confirmAction({ title: promote ? '관리자 권한 부여' : '관리자 권한 해제', message: promote ? `${profile.nickname} 님을 관리자로 승격할까요? 관리자는 회원 목록을 열람하고 다른 회원의 권한을 바꿀 수 있습니다.` : `${profile.nickname} 님의 관리자 권한을 해제하고 일반 사용자로 변경할까요?`, confirmLabel: promote ? '승격' : '권한 해제' });
  if (!confirmed || !active || !account.value?.isAdmin || adminUid !== account.value.uid || busyUid.value) return;
  busyUid.value = profile.uid;
  error.value = '';
  try { await service.setRole(profile.uid, role); if (active) notify(`${profile.nickname} 님을 ${promote ? '관리자' : '일반 사용자'}로 변경했습니다.`); }
  catch (failure) { if (active) error.value = service.errorMessage(failure); }
  finally { busyUid.value = ''; }
}
</script>

<template>
  <section class="page admin-page"><template v-if="account?.isAdmin"><div class="admin-heading"><div><p class="eyebrow">ADMINISTRATION</p><h1 class="page-title">회원 관리</h1><p class="muted">전체 {{ profiles.length }}명 · 관리자 {{ adminCount }}명</p></div><RouterLink class="button secondary" :to="{ name: 'settings' }">설정으로 돌아가기</RouterLink></div><div class="card admin-card"><div class="admin-toolbar"><label class="field">회원 검색<input v-model="search" type="search" placeholder="닉네임 · 이메일 검색" /></label><span class="badge">{{ visible.length }}명 표시</span></div><p v-if="loadingProfiles" class="muted" role="status">회원 목록을 불러오는 중입니다…</p><p v-if="profileError || error" class="error-text" role="alert">{{ profileError || error }}</p><div class="table-wrap"><table><thead><tr><th scope="col">회원</th><th scope="col">이메일</th><th scope="col">로그인</th><th scope="col">가입일</th><th scope="col">권한</th><th scope="col">권한 변경</th></tr></thead><tbody><tr v-for="profile in visible" :key="profile.uid"><td><div class="member-identity"><span class="member-avatar"><img v-if="profile.photoURL" :src="profile.photoURL" alt="" /><span v-else>{{ profile.nickname.slice(0, 1) }}</span></span><strong>{{ profile.nickname }}<small v-if="profile.uid === account.uid"> (나)</small></strong></div></td><td>{{ profile.email || '—' }}</td><td>{{ profile.provider === 'google.com' ? 'Google' : '이메일' }}</td><td>{{ dateText(profile.createdAt) }}</td><td><span class="badge" :class="{ administrator: profile.role === 'admin' }">{{ profile.role === 'admin' ? '관리자' : profile.role === 'user' ? '일반 사용자' : '권한 확인 중' }}</span></td><td><button type="button" class="button secondary role-button" :disabled="profile.uid === account.uid || !!busyUid || account.status !== 'ready'" @click="changeRole(profile)">{{ profile.uid === account.uid ? '본인 · 변경 불가' : busyUid === profile.uid ? '변경 중…' : profile.role === 'admin' ? '일반으로 변경' : '관리자로 승격' }}</button></td></tr><tr v-if="!visible.length && !loadingProfiles"><td colspan="6" class="empty-state">조건에 맞는 회원이 없습니다.</td></tr></tbody></table></div><p class="muted admin-note">자기 자신의 권한은 변경할 수 없습니다. 변경 내용은 회원 프로필에 실시간으로 반영됩니다.</p></div></template><div v-else class="card empty-state"><h1>관리자만 사용할 수 있습니다.</h1><p class="muted">현재 계정에는 회원 권한을 관리할 권한이 없습니다.</p><RouterLink class="button secondary" :to="{ name:'home' }">홈으로 돌아가기</RouterLink></div></section>
</template>

<style scoped>
.admin-heading{display:flex;align-items:center;justify-content:space-between;gap:20px}.admin-card{padding:24px;margin-top:24px}.admin-toolbar{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-bottom:20px}.admin-toolbar .field{max-width:340px;flex:1}.table-wrap{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:12px;text-align:left;white-space:nowrap}th{font-weight:500;color:var(--muted,#9db5ae);padding:12px 14px;border-bottom:1px solid var(--border,#304b48)}td{padding:16px 14px;border-bottom:1px solid var(--border,#304b48)}.member-identity{display:flex;gap:10px;align-items:center}.member-avatar{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:rgba(116,216,184,.13);color:var(--accent,#77d9ba);overflow:hidden;flex-shrink:0}.member-avatar img{width:100%;height:100%;object-fit:cover}.role-button{font-size:11px;white-space:nowrap}.administrator{color:var(--accent,#77d9ba);background:rgba(116,216,184,.13)}.admin-note{font-size:12px;line-height:1.8;margin:18px 0 0}@media(max-width:750px){.admin-heading{flex-direction:column;align-items:start}.admin-card{padding:16px}.admin-toolbar{align-items:end}td,th{padding:12px 10px}}
</style>
