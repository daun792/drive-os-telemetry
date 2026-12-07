<script setup>
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAccount } from '../composables/account.js';
import { notify } from '../composables/ui.js';

const router = useRouter();
const { account, profiles, loadingProfiles, profileError, service } = useAccount();
const busy = ref(false);
const preview = ref(null);
const allProfiles = computed(() => [service.GUEST_PROFILE, ...profiles.value]);
const selected = computed(() => preview.value || account.value?.profile || service.GUEST_PROFILE);
const current = (profile) => !profile.uid ? account.value?.isGuest : account.value?.isMember && account.value.uid === profile.uid;
const roleLabel = (profile) => ({ guest: '기본 계정', user: '일반 사용자', admin: '관리자' }[profile.role] || '권한 확인 중');
async function choose(profile) {
  if (busy.value) return;
  if (current(profile)) return router.push({ name: 'home' });
  if (profile.uid) return router.push({ name: 'login', query: { email: profile.email || '', provider: profile.provider, nickname: profile.nickname } });
  busy.value = true;
  try {
    await service.useGuest();
    notify('기본 계정(SSAFY)으로 전환했습니다.');
    await router.push({ name: 'home' });
  } catch (error) { notify(service.errorMessage(error), 'warn'); }
  finally { busy.value = false; }
}
</script>

<template>
  <section class="page profiles-page">
    <div class="profile-heading"><div><p class="eyebrow">DRIVER IDENTITY</p><h1 class="page-title">누가 운전하시나요?</h1><p class="muted">내 프로필로 Drive OS를 시작하세요.</p></div><RouterLink class="button secondary" :to="{ name: 'login' }">이메일로 로그인</RouterLink></div>
    <p v-if="loadingProfiles" class="muted" role="status">등록된 프로필을 불러오는 중입니다…</p>
    <p v-if="profileError" class="error-text" role="alert">프로필 목록을 불러오지 못했습니다. {{ profileError }}</p>
    <p v-else-if="account?.status === 'offline'" class="error-text" role="status">Firebase 설정이 없어 회원 프로필을 불러올 수 없습니다. SSAFY 기본 계정은 사용할 수 있습니다.</p>
    <div class="profile-layout">
      <div class="profile-grid">
        <button v-for="profile in allProfiles" :key="profile.uid || 'guest'" type="button" class="profile-card" :class="{ current: current(profile) }" :disabled="busy" :aria-label="`${profile.nickname}, ${current(profile) ? '현재 사용 중' : profile.uid ? '인증 후 전환' : '비밀번호 없이 전환'}`" @mouseenter="preview = profile" @focus="preview = profile" @click="choose(profile)">
          <span class="profile-avatar"><img v-if="profile.photoURL" :src="profile.photoURL" alt="" /><span v-else>{{ profile.nickname.slice(0, 1) }}</span></span>
          <strong>{{ profile.nickname }}</strong><small>{{ current(profile) ? '현재 사용 중' : !profile.uid ? '바로 전환' : profile.provider === 'google.com' ? 'Google 인증' : '비밀번호 인증' }}</small>
        </button>
        <RouterLink class="profile-card add-profile" :to="{ name: 'signup' }"><span class="profile-avatar">＋</span><strong>프로필 추가</strong><small>회원가입</small></RouterLink>
      </div>
      <aside class="card preview-card"><p class="eyebrow">YOUR DRIVE, YOUR WAY</p><h2>{{ selected.nickname }}</h2><span class="badge">{{ roleLabel(selected) }}</span><p class="muted">{{ current(selected) ? '지금 이 프로필로 인포테인먼트를 사용하고 있습니다.' : !selected.uid ? '비밀번호 없이 바로 전환되는 공용 계정입니다. 챗봇과 개인 설정은 로그인 후 이용하세요.' : selected.provider === 'google.com' ? 'Google 계정 인증을 마치면 프로필이 전환됩니다.' : '비밀번호를 확인한 뒤 이 프로필로 전환됩니다.' }}</p><p v-if="!loadingProfiles && !profileError && !profiles.length" class="muted">프로필 추가로 첫 회원 계정을 만들어 보세요.</p></aside>
    </div>
  </section>
</template>

<style scoped>
.profile-heading{display:flex;justify-content:space-between;align-items:center;gap:20px}.profile-layout{display:grid;grid-template-columns:minmax(0,1fr) 250px;gap:24px;margin-top:28px}.profile-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:16px;align-content:start}.profile-card{display:flex;flex-direction:column;align-items:center;gap:12px;padding:22px 12px;border:1px solid var(--border,#304b48);border-radius:18px;background:var(--surface,#182f2d);color:inherit;text-decoration:none;cursor:pointer;transition:transform .2s,border-color .2s}.profile-card:hover,.profile-card:focus-visible{transform:translateY(-3px);border-color:var(--accent,#77d9ba)}.profile-card.current{border-color:var(--accent,#77d9ba);background:rgba(92,194,160,.1)}.profile-card small{color:var(--muted,#9db5ae)}.profile-avatar{display:grid;place-items:center;width:72px;height:72px;border-radius:22px;background:rgba(116,216,184,.12);font-size:28px;color:var(--accent,#77d9ba);overflow:hidden}.profile-avatar img{width:100%;height:100%;object-fit:cover}.preview-card{align-self:start;padding:24px}.preview-card h2{font-size:26px;margin:16px 0}.preview-card p{line-height:1.7}.add-profile{border-style:dashed}@media(max-width:800px){.profile-layout{grid-template-columns:1fr}.preview-card{display:none}.profile-heading{align-items:start;flex-direction:column}.profile-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>
