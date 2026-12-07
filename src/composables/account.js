import { shallowRef, ref } from 'vue';

const account = shallowRef(null);
const profiles = shallowRef([]);
const loadingProfiles = ref(false);
const profileError = ref('');
let stopIdentity;
let stopProfiles;

export function startAccount() {
  const service = window.Account;
  account.value = service.current;
  stopIdentity = service.onChange((snapshot) => {
    account.value = snapshot;
    stopProfiles?.();
    stopProfiles = null;
    profiles.value = [];
    profileError.value = '';
    loadingProfiles.value = snapshot.status === 'loading';
    if (snapshot.status === 'loading' || snapshot.status === 'offline') return;
    loadingProfiles.value = true;
    stopProfiles = service.watchProfiles((items) => {
      profiles.value = items;
      loadingProfiles.value = false;
    }, (error) => {
      profileError.value = service.errorMessage(error);
      loadingProfiles.value = false;
    });
  });
}

export function stopAccount() {
  stopIdentity?.();
  stopProfiles?.();
  stopIdentity = stopProfiles = null;
}

export function useAccount() {
  return { account, profiles, loadingProfiles, profileError, service: window.Account };
}
