/*
 * 계정 서비스 (PJT4 F401 ~ F415). 화면 요소는 다루지 않고 인증 세션·사용자 문서·권한만 관리합니다.
 *
 * 세션 종류
 *   guest  — 기본 SSAFY 계정. Firebase 익명 인증으로 비밀번호 없이 즉시 유효한 세션을 만듭니다 (F406).
 *            보안 규칙이 익명 세션의 쓰기와 챗봇 이용을 막으므로, 클라이언트를 우회해도 제한이 유지됩니다 (F402, F403).
 *   member — 이메일/비밀번호 또는 Google 계정으로 로그인한 일반 사용자·관리자 (F405, F407, F415).
 *
 * Firestore users/{uid} 문서가 닉네임·권한·프로필 사진·배경화면의 단일 진실 공급원입니다.
 * 본인 문서를 onSnapshot으로 구독하므로 값이 바뀌면 구독 중인 화면 전체에 즉시 반영됩니다 (F401, F409, F412, F413).
 */
(() => {
  const ROLES = ['user', 'admin'];
  const NICKNAME_MAX = 16;
  const PASSWORD_MIN = 6;
  const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
  const WALLPAPER_MAX_BYTES = 10 * 1024 * 1024;
  const WAIT_TIMEOUT_MS = 12000;
  const DEFAULT_WALLPAPER = 'preset:interior';
  const GUEST_PROFILE = Object.freeze({
    uid: null,
    email: null,
    nickname: 'SSAFY',
    role: 'guest',
    provider: 'guest',
    photoURL: 'assets/profile-ssafy.svg',
    wallpaper: DEFAULT_WALLPAPER,
  });

  const listeners = new Set();
  let fb = null; // FirebaseSession.ready() 결과. 초기화 이후에는 동기적으로 접근합니다(팝업은 사용자 동작 직후 열어야 함).
  let unsubscribeProfile = null;
  let guestStarting = null;
  let pendingSignup = null; // 회원가입 직후 만들어질 users 문서에 넣을 닉네임
  let state = { status: 'loading', kind: 'guest', uid: null, profile: GUEST_PROFILE, error: null };

  class AccountError extends Error {
    constructor(code, message) {
      super(message || code);
      this.code = code;
    }
  }

  /* ---------- 상태 전파 ---------- */
  function current() {
    const isMember = state.kind === 'member';
    const role = state.profile?.role ?? null;
    return {
      ...state,
      isGuest: !isMember,
      isMember,
      isAdmin: isMember && role === 'admin',
      // F408: Firestore에서 읽은 권한 필드가 허가된 등급일 때만 챗봇을 엽니다. 문서를 읽기 전에는 닫혀 있습니다.
      canUseChat: isMember && state.status === 'ready' && ROLES.includes(role),
    };
  }

  function emit(next) {
    state = { ...state, ...next };
    const snapshot = current();
    listeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch (error) {
        console.error('[account] 구독자 처리 실패', error);
      }
    });
  }

  /** @param {(account: object) => void} listener 즉시 한 번, 이후 상태가 바뀔 때마다 호출됩니다. */
  function onChange(listener) {
    listeners.add(listener);
    listener(current());
    return () => listeners.delete(listener);
  }

  function waitFor(predicate, { failWhen, timeoutMs = WAIT_TIMEOUT_MS } = {}) {
    return new Promise((resolve, reject) => {
      let timer = 0;
      const check = (snapshot) => {
        if (predicate(snapshot)) {
          finish();
          resolve(snapshot);
        } else if (failWhen?.(snapshot)) {
          finish();
          reject(snapshot.error || new AccountError('account/unknown'));
        }
      };
      const finish = () => {
        clearTimeout(timer);
        listeners.delete(check);
      };
      timer = setTimeout(() => {
        finish();
        reject(new AccountError('account/timeout'));
      }, timeoutMs);
      listeners.add(check);
      check(current());
    });
  }

  const waitForMember = (uid) =>
    waitFor((s) => s.isMember && s.uid === uid && s.status === 'ready', {
      failWhen: (s) => s.uid === uid && s.status === 'error',
    });

  /* ---------- 사용자 문서 ---------- */
  const emailName = (email) => (email || '').split('@')[0] || '사용자';
  const providerOf = (user) => (user.providerData.some((item) => item.providerId === 'google.com') ? 'google.com' : 'password');

  function toProfile(uid, data) {
    return {
      uid,
      email: data.email ?? null,
      nickname: data.nickname || emailName(data.email),
      // 등급 값이 없거나 알 수 없으면 null로 두어 권한이 필요한 기능을 모두 닫습니다 (F408).
      role: ROLES.includes(data.role) ? data.role : null,
      provider: data.provider || 'password',
      photoURL: data.photoURL || null,
      photoPath: data.photoPath || null,
      wallpaper: data.wallpaper || DEFAULT_WALLPAPER,
      wallpaperPath: data.wallpaperPath || null,
      createdAt: data.createdAt?.toMillis?.() ?? null,
    };
  }

  /** users 문서를 읽기 전까지 보여 줄 임시 프로필. 권한(role)은 비워 둡니다. */
  function provisionalProfile(user) {
    return toProfile(user.uid, {
      email: user.email,
      nickname: user.displayName,
      provider: providerOf(user),
      photoURL: user.photoURL,
    });
  }

  async function createUserDoc(user) {
    const fs = fb.sdk.firestore;
    const email = (user.email || '').toLowerCase();
    const pending = pendingSignup?.email === email ? pendingSignup : null;
    pendingSignup = null;
    // 보안 규칙이 role == 'user'인 생성만 허용하므로, 관리자 권한은 기존 관리자만 부여할 수 있습니다 (F412).
    await fs.setDoc(fs.doc(fb.db, 'users', user.uid), {
      uid: user.uid,
      email,
      nickname: (pending?.nickname || user.displayName || emailName(email)).slice(0, NICKNAME_MAX),
      role: 'user',
      provider: providerOf(user),
      photoURL: user.photoURL || null,
      photoPath: null,
      wallpaper: DEFAULT_WALLPAPER,
      wallpaperPath: null,
      createdAt: fs.serverTimestamp(),
      updatedAt: fs.serverTimestamp(),
    });
  }

  function watchOwnProfile(user) {
    const fs = fb.sdk.firestore;
    let createAttempted = false;
    let confirmed = false; // 서버가 문서를 한 번이라도 확인했는지
    unsubscribeProfile = fs.onSnapshot(
      fs.doc(fb.db, 'users', user.uid),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (fb.auth.currentUser?.uid !== user.uid) return;
        if (snapshot.exists()) {
          // 새로 만든 문서는 서버(보안 규칙)가 받아들인 뒤에 준비 완료로 봅니다. 이후 수정은 즉시 화면에 반영합니다.
          if (!snapshot.metadata.hasPendingWrites) confirmed = true;
          if (confirmed) emit({ status: 'ready', kind: 'member', uid: user.uid, profile: toProfile(user.uid, snapshot.data()), error: null });
          return;
        }
        // 캐시에 없을 뿐 서버에는 있을 수 있으므로 서버 응답으로 확인된 경우에만 새로 만듭니다.
        // 회원가입 직후와 Google 첫 로그인이 이 경로로 들어옵니다 (F407, F415). 거부되면 다시 시도하지 않습니다.
        if (snapshot.metadata.fromCache || createAttempted) return;
        createAttempted = true;
        createUserDoc(user).catch((error) => {
          console.warn('[account] 사용자 문서 생성 실패', error);
          if (fb.auth.currentUser?.uid === user.uid) emit({ status: 'error', error });
        });
      },
      (error) => {
        console.warn('[account] 사용자 문서 구독 실패', error);
        if (fb.auth.currentUser?.uid === user.uid) emit({ status: 'error', error });
      },
    );
  }

  /* ---------- 세션 ---------- */
  function startGuestSession() {
    if (!guestStarting) {
      guestStarting = fb.sdk.auth
        .signInAnonymously(fb.auth)
        .catch((error) => {
          // 익명 로그인이 꺼져 있어도 SSAFY 화면은 유지합니다. 다만 Firestore를 읽을 수 없어 프로필 목록이 비어 보입니다.
          console.warn('[account] 기본 계정 세션 생성 실패 · Authentication > 익명 로그인을 사용 설정하세요.', error);
          emit({ status: 'ready', kind: 'guest', uid: null, profile: GUEST_PROFILE, error });
        })
        .finally(() => (guestStarting = null));
    }
    return guestStarting;
  }

  function handleAuth(user) {
    unsubscribeProfile?.();
    unsubscribeProfile = null;
    if (!user) {
      // 이 앱에는 '로그아웃 상태'가 없습니다. 세션이 없으면 곧바로 기본 SSAFY 계정 세션을 만듭니다.
      emit({ status: 'loading', kind: 'guest', uid: null, profile: GUEST_PROFILE, error: null });
      startGuestSession();
    } else if (user.isAnonymous) {
      emit({ status: 'ready', kind: 'guest', uid: user.uid, profile: GUEST_PROFILE, error: null });
    } else {
      emit({ status: 'loading', kind: 'member', uid: user.uid, profile: provisionalProfile(user), error: null });
      watchOwnProfile(user);
    }
  }

  function requireFirebase() {
    if (!fb) throw new AccountError('account/offline');
    return fb;
  }

  function requireMember() {
    requireFirebase();
    const snapshot = current();
    if (!snapshot.isMember) throw new AccountError('account/guest-restricted');
    return snapshot;
  }

  /** F406: 기본 SSAFY 계정으로 즉시 전환합니다. 비밀번호 단계가 없습니다. */
  async function useGuest() {
    if (!fb) return current();
    if (!fb.auth.currentUser?.isAnonymous) await fb.sdk.auth.signOut(fb.auth);
    return waitFor((s) => s.isGuest && s.status !== 'loading');
  }

  /** F405: 선택한 프로필의 이메일과 입력한 비밀번호로 인증합니다. */
  async function login(email, password) {
    const { sdk, auth } = requireFirebase();
    const { user } = await sdk.auth.signInWithEmailAndPassword(auth, email.trim(), password);
    return waitForMember(user.uid);
  }

  /** F415: Google OAuth 팝업. 처음 로그인하면 users 문서가 자동으로 만들어집니다. */
  async function loginWithGoogle(hintEmail) {
    const { sdk, auth } = requireFirebase();
    const provider = new sdk.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account', ...(hintEmail ? { login_hint: hintEmail } : {}) });
    const { user } = await sdk.auth.signInWithPopup(auth, provider);
    const snapshot = await waitForMember(user.uid);
    return { ...snapshot, switchedAccount: Boolean(hintEmail) && user.email?.toLowerCase() !== hintEmail.toLowerCase() };
  }

  /** F407: 가입과 동시에 로그인 상태가 되므로 별도 재로그인 없이 바로 홈으로 갈 수 있습니다. */
  async function signup({ nickname, email, password }) {
    const { sdk, auth } = requireFirebase();
    const cleanNickname = validateNickname(nickname);
    const normalized = email.trim().toLowerCase();
    pendingSignup = { email: normalized, nickname: cleanNickname };
    try {
      const { user } = await sdk.auth.createUserWithEmailAndPassword(auth, normalized, password);
      sdk.auth.updateProfile(user, { displayName: cleanNickname }).catch(() => {});
      return await waitForMember(user.uid);
    } catch (error) {
      pendingSignup = null;
      throw error;
    }
  }

  /** F414: 이메일 가입 여부를 Firestore users 컬렉션에서 확인합니다. */
  async function isEmailRegistered(email) {
    const { sdk, db } = requireFirebase();
    const fs = sdk.firestore;
    const query = fs.query(fs.collection(db, 'users'), fs.where('email', '==', email.trim().toLowerCase()), fs.limit(1));
    return !(await fs.getDocs(query)).empty;
  }

  /** 프로필 선택 화면·관리자 회원 목록용 실시간 구독 (F404, F411). 가입 순으로 정렬합니다. */
  function watchProfiles(onData, onError) {
    if (!fb) {
      onError?.(new AccountError('account/offline'));
      return () => {};
    }
    const fs = fb.sdk.firestore;
    return fs.onSnapshot(
      fs.collection(fb.db, 'users'),
      (snapshot) => {
        const profiles = snapshot.docs.map((doc) => toProfile(doc.id, doc.data()));
        // 방금 만든 문서는 서버 시각이 아직 없으므로 가장 마지막으로 보냅니다.
        profiles.sort((a, b) => (a.createdAt ?? Infinity) - (b.createdAt ?? Infinity));
        onData(profiles);
      },
      (error) => onError?.(error),
    );
  }

  /* ---------- 내 정보 변경 (F409, F413) ---------- */
  function validateNickname(nickname) {
    const clean = String(nickname ?? '').trim();
    if (!clean || clean.length > NICKNAME_MAX) throw new AccountError('account/nickname');
    return clean;
  }

  async function updateOwnProfile(fields) {
    const { uid } = requireMember();
    const fs = fb.sdk.firestore;
    await fs.updateDoc(fs.doc(fb.db, 'users', uid), { ...fields, updatedAt: fs.serverTimestamp() });
  }

  const updateNickname = (nickname) => updateOwnProfile({ nickname: validateNickname(nickname) });

  async function changePassword(currentPassword, nextPassword) {
    requireMember();
    const { sdk, auth } = fb;
    const user = auth.currentUser;
    if (!user.providerData.some((item) => item.providerId === 'password')) throw new AccountError('account/no-password');
    if (String(nextPassword).length < PASSWORD_MIN) throw new AccountError('auth/weak-password');
    // 비밀번호 변경은 최근 로그인을 요구하므로 현재 비밀번호로 먼저 재인증합니다.
    await sdk.auth.reauthenticateWithCredential(user, sdk.auth.EmailAuthProvider.credential(user.email, currentPassword));
    await sdk.auth.updatePassword(user, nextPassword);
  }

  /** 긴 변을 maxSide로 줄여 WebP로 다시 인코딩합니다. 원본(수 MB)을 그대로 올리지 않아 저장 용량과 로딩 시간을 아낍니다. */
  async function shrinkImage(file, maxSide) {
    const bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap) throw new AccountError('account/image-type');
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.88));
    if (!blob) throw new AccountError('account/image-type');
    return blob;
  }

  /** Firebase Storage에 올리고 다운로드 URL을 돌려줍니다. 경로에 시각을 넣어 같은 이름의 파일이 덮어써지지 않게 합니다. */
  async function uploadImage(file, folder, { maxSide, maxBytes }) {
    const { uid } = requireMember();
    if (!file || !/^image\//.test(file.type)) throw new AccountError('account/image-type');
    if (file.size > maxBytes) throw new AccountError('account/image-size', `${Math.round(maxBytes / 1024 / 1024)}MB`);
    const blob = await shrinkImage(file, maxSide);
    const st = fb.sdk.storage;
    const path = `${folder}/${uid}/${Date.now()}.${blob.type === 'image/webp' ? 'webp' : 'png'}`;
    const reference = st.ref(fb.storage, path);
    await st.uploadBytes(reference, blob, { contentType: blob.type, cacheControl: 'public, max-age=31536000' });
    return { url: await st.getDownloadURL(reference), path };
  }

  function deleteQuietly(path) {
    if (!path || !fb) return;
    const st = fb.sdk.storage;
    st.deleteObject(st.ref(fb.storage, path)).catch((error) => console.warn('[account] 이전 파일 삭제 실패', path, error));
  }

  async function uploadProfilePhoto(file) {
    const previous = requireMember().profile.photoPath;
    const { url, path } = await uploadImage(file, 'profiles', { maxSide: 512, maxBytes: PHOTO_MAX_BYTES });
    await updateOwnProfile({ photoURL: url, photoPath: path });
    if (previous !== path) deleteQuietly(previous);
  }

  async function removeProfilePhoto() {
    const previous = requireMember().profile.photoPath;
    await updateOwnProfile({ photoURL: null, photoPath: null });
    deleteQuietly(previous);
  }

  async function setWallpaperPreset(id) {
    const previous = requireMember().profile.wallpaperPath;
    await updateOwnProfile({ wallpaper: `preset:${id}`, wallpaperPath: null });
    deleteQuietly(previous);
  }

  async function uploadWallpaper(file) {
    const previous = requireMember().profile.wallpaperPath;
    const { url, path } = await uploadImage(file, 'wallpapers', { maxSide: 1920, maxBytes: WALLPAPER_MAX_BYTES });
    await updateOwnProfile({ wallpaper: url, wallpaperPath: path });
    if (previous !== path) deleteQuietly(previous);
  }

  /* ---------- 관리자 (F410 ~ F412) ---------- */
  async function setRole(uid, role) {
    requireFirebase();
    const snapshot = current();
    if (!snapshot.isAdmin) throw new AccountError('account/admin-only');
    if (uid === snapshot.uid) throw new AccountError('account/self-role');
    if (!ROLES.includes(role)) throw new AccountError('account/role');
    const fs = fb.sdk.firestore;
    await fs.updateDoc(fs.doc(fb.db, 'users', uid), { role, updatedAt: fs.serverTimestamp() });
  }

  /* ---------- 오류 문구 ---------- */
  const MESSAGES = {
    'auth/invalid-email': '유효한 이메일 형식이 아닙니다.',
    'auth/invalid-credential': '이메일이 등록되지 않았거나 비밀번호가 틀렸습니다.',
    'auth/wrong-password': '비밀번호가 틀렸습니다.',
    'auth/user-not-found': '등록되지 않은 이메일입니다.',
    'auth/missing-password': '비밀번호를 입력하세요.',
    'auth/weak-password': `비밀번호는 ${PASSWORD_MIN}자 이상이어야 합니다.`,
    'auth/email-already-in-use': '이미 가입된 이메일입니다.',
    'auth/too-many-requests': '시도가 너무 많아 잠시 차단되었습니다. 잠시 후 다시 시도하세요.',
    'auth/network-request-failed': '네트워크에 연결할 수 없습니다.',
    'auth/popup-closed-by-user': 'Google 로그인 창이 닫혔습니다.',
    'auth/cancelled-popup-request': 'Google 로그인 창이 닫혔습니다.',
    'auth/popup-blocked': '팝업이 차단되었습니다. 브라우저 주소창에서 팝업을 허용하세요.',
    'auth/unauthorized-domain': '이 주소는 Firebase 승인 도메인이 아닙니다. http://localhost 로 접속하거나 콘솔에서 도메인을 추가하세요.',
    'auth/operation-not-allowed': 'Firebase 콘솔 Authentication에서 이 로그인 방식을 사용 설정하세요.',
    'auth/admin-restricted-operation': 'Firebase 콘솔 Authentication에서 익명 로그인을 사용 설정하세요.',
    'auth/account-exists-with-different-credential': '같은 이메일로 가입된 다른 로그인 방식이 있습니다. 그 방식으로 로그인하세요.',
    'auth/requires-recent-login': '보안을 위해 다시 로그인한 뒤 시도하세요.',
    'permission-denied': '권한이 없습니다. Firestore 보안 규칙이 배포되었는지 확인하세요.',
    'unavailable': 'Firestore에 연결할 수 없습니다. 네트워크를 확인하세요.',
    'storage/unauthorized': '파일을 올릴 권한이 없습니다. Storage 보안 규칙을 확인하세요.',
    'storage/unauthenticated': '로그인한 사용자만 파일을 올릴 수 있습니다.',
    'storage/retry-limit-exceeded': '업로드 시간이 초과되었습니다. 네트워크를 확인하세요.',
    'account/offline': 'config.js에 FIREBASE_CONFIG를 입력해야 계정 기능을 사용할 수 있습니다.',
    'account/guest-restricted': '기본 계정(SSAFY)은 정보를 변경할 수 없습니다.',
    'account/nickname': `닉네임은 1~${NICKNAME_MAX}자로 입력하세요.`,
    'account/no-password': 'Google 계정은 Google에서 비밀번호를 관리합니다.',
    'account/image-type': '이미지 파일(JPG, PNG, WebP 등)만 올릴 수 있습니다.',
    'account/admin-only': '관리자만 사용할 수 있습니다.',
    'account/self-role': '자기 자신의 권한은 변경할 수 없습니다.',
    'account/role': '알 수 없는 권한 등급입니다.',
    'account/timeout': '응답이 늦어지고 있습니다. 네트워크와 보안 규칙을 확인하세요.',
  };

  function errorMessage(error) {
    if (error?.code === 'account/image-size') return `파일이 너무 큽니다. ${error.message} 이하로 올려 주세요.`;
    return MESSAGES[error?.code] || error?.message || '알 수 없는 오류가 발생했습니다.';
  }

  /* ---------- 시작 ---------- */
  const ready = (async () => {
    fb = await window.FirebaseSession?.ready();
    if (!fb) {
      emit({ status: 'offline', kind: 'guest', uid: null, profile: GUEST_PROFILE });
      return;
    }
    fb.sdk.auth.onAuthStateChanged(fb.auth, handleAuth);
  })();

  window.Account = {
    ready: () => ready.then(() => waitFor((s) => s.status !== 'loading')),
    get current() {
      return current();
    },
    onChange,
    useGuest,
    login,
    loginWithGoogle,
    signup,
    isEmailRegistered,
    watchProfiles,
    updateNickname,
    changePassword,
    uploadProfilePhoto,
    removeProfilePhoto,
    setWallpaperPreset,
    uploadWallpaper,
    setRole,
    errorMessage,
    GUEST_PROFILE,
    DEFAULT_WALLPAPER,
    limits: { NICKNAME_MAX, PASSWORD_MIN, PHOTO_MAX_BYTES, WALLPAPER_MAX_BYTES },
  };
})();
