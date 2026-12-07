/*
 * Firebase 앱 공유 초기화 (PJT4 인증·사용자 관리 + PJT3 대화 저장·GMS 중계 함수 인증에서 함께 사용).
 *
 * Authentication · Firestore · Storage 인스턴스를 한 번만 만듭니다. 모듈마다 따로 초기화하면
 * 로그인 세션이 갈려 Firestore 보안 규칙의 request.auth와 함수 인증 주체가 어긋납니다.
 * 로그인 상태 관리는 js/account.js가 담당하고, 여기서는 연결만 책임집니다.
 * 초기화 실패는 예외를 던지지 않고 null을 돌려주며, 호출 측이 각자 폴백을 정합니다.
 */
import { app as appSdk, auth as authSdk, firestore as firestoreSdk, storage as storageSdk } from '../src/services/firebaseSdk.js';
(() => {
  const APP_NAME = 'drive-os';

  /** @type {Promise<{app: object, auth: object, db: object, storage: object, sdk: object}|null>|null} */
  let session = null;

  const hasConfig = () => {
    const config = window.APP_CONFIG?.FIREBASE_CONFIG;
    return Boolean(config?.apiKey && config?.projectId);
  };

  /** 로컬 개발용: config.js의 FIREBASE_EMULATOR_HOST가 있으면 실제 프로젝트 대신 에뮬레이터에 연결합니다. */
  function connectEmulators(host, { auth, db, storage }, sdk) {
    sdk.auth.connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
    sdk.firestore.connectFirestoreEmulator(db, host, 8080);
    sdk.storage.connectStorageEmulator(storage, host, 9199);
  }

  async function connect() {
    const config = window.APP_CONFIG.FIREBASE_CONFIG;
    const sdk = { app: appSdk, auth: authSdk, firestore: firestoreSdk, storage: storageSdk };
    const app = appSdk.initializeApp(config, APP_NAME);
    const services = {
      auth: authSdk.getAuth(app),
      db: firestoreSdk.getFirestore(app),
      storage: storageSdk.getStorage(app),
    };
    authSdk.useDeviceLanguage(services.auth); // Google 로그인 팝업을 브라우저 언어(한국어)로 표시합니다.
    const emulatorHost = window.APP_CONFIG.FIREBASE_EMULATOR_HOST;
    if (emulatorHost) connectEmulators(emulatorHost, services, sdk);
    return { app, ...services, sdk, emulated: Boolean(emulatorHost) };
  }

  /**
   * 초기화된 Firebase 연결을 돌려줍니다. 설정이 없거나 SDK를 불러오지 못하면 null입니다.
   * 여러 번 호출해도 초기화는 한 번만 일어납니다.
   * @returns {Promise<object|null>}
   */
  function ready() {
    if (!hasConfig()) return Promise.resolve(null);
    if (!session) {
      session = connect().catch((error) => {
        console.warn('[firebase] 초기화 실패, 폴백 경로를 사용합니다.', error);
        session = null; // 다음 호출에서 재시도할 수 있도록 되돌립니다.
        return null;
      });
    }
    return session;
  }

  window.FirebaseSession = { ready, hasConfig };
})();
