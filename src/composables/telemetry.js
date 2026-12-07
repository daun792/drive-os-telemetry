import { shallowRef, ref, reactive } from 'vue';
import { normalizeLog } from '../services/telemetry.js';
import { demoLogs } from '../data/demoLogs.js';
import { createSnapshotController, readLocalLogs, saveLocalRecords, saveCloudRecords } from '../services/logSource.js';
import * as firebaseSdk from '../services/firebaseSdk.js';

const logs = shallowRef([]);
const knownUsers = ref([]);
const mode = ref('demo');
const label = ref('PJT5 합성 시연 데이터');
const connection = ref('시연');
const error = ref('');
const updatedAt = ref(null);
const skipped = ref(0);
const excluded = shallowRef([]);
const ready = ref(false);
const thresholds = reactive({ speed: 100, temperature: 110, acceleration: 3, braking: -3.5 });
const queryFilters = reactive({ start: '', end: '', user: '' });
const controller = createSnapshotController();
let session;
let channel;
let generation = 0;
let privateApp;

function accept(records) {
  const omitted = [];
  const normalized = records.flatMap((record, index) => {
    const log = normalizeLog(record, record.id || `log-${index}`);
    if (!log) omitted.push({ id: record.id || `log-${index}`, reason: record.warnings?.find((warning) => warning.startsWith('시간')) || '원본 시각 또는 로그 레벨을 올바르게 해석할 수 없습니다.', raw: record.raw || JSON.stringify(record) });
    return log ? [{ ...log, sourceFile: record.sourceFile || '', lineNumber: record.lineNumber || 0 }] : [];
  });
  logs.value = normalized;
  excluded.value = omitted;
  skipped.value = records.length - normalized.length;
  const users = normalized.map((log) => log.user);
  knownUsers.value = [...new Set(mode.value === 'cloud' ? [...knownUsers.value, ...users] : users)].sort();
  updatedAt.value = Date.now();
  ready.value = true;
}

export function selectDemo(kind = 'pjt5') {
  generation++;
  controller.stop();
  mode.value = kind === 'pjt4' ? 'sample' : 'demo';
  label.value = kind === 'pjt4' ? 'PJT4 원본 샘플 · 2,665행' : 'PJT5 합성 시연 데이터';
  connection.value = '시연';
  error.value = '';
  accept(kind === 'pjt4' ? (window.SAMPLE_DRIVING_LOG || []).map((raw, index) => ({ raw, id: `pjt4-${index}`, sourceFile: 'sample-driving-log.txt', lineNumber: index + 1 })) : demoLogs());
}

export async function selectLocal() {
  const current = ++generation;
  controller.stop();
  mode.value = 'local';
  label.value = '로컬 업로드 · IndexedDB';
  connection.value = '불러오는 중';
  error.value = '';
  ready.value = false;
  logs.value = [];
  try {
    const records = await readLocalLogs();
    if (current !== generation) return;
    accept(records);
    connection.value = '로컬';
  } catch (failure) {
    if (current !== generation) return;
    error.value = failure.message;
    connection.value = '저장소 오류';
  }
}

function subscribeCloud() {
  if (!session || mode.value !== 'cloud') return;
  error.value = '';
  connection.value = '연결 중';
  ready.value = false;
  try {
    controller.start(session.sdk, session.db, queryFilters, (snapshot) => {
      accept(snapshot.docs.map((document) => ({ ...document.data(), id: document.id })));
      connection.value = snapshot.metadata.fromCache ? '캐시' : 'LIVE';
      error.value = '';
    }, (failure) => {
      connection.value = '연결 오류';
      error.value = cloudError(failure);
      ready.value = false;
    });
  } catch (failure) { connection.value = '조회 조건 오류'; error.value = failure.message; }
}

export function setCloudFilters(filters) {
  const changed = ['start', 'end', 'user'].some((key) => queryFilters[key] !== (filters[key] || ''));
  Object.assign(queryFilters, { start: filters.start || '', end: filters.end || '', user: filters.user || '' });
  if (changed) subscribeCloud();
}

export function cloudError(failure) {
  if (failure.code === 'permission-denied') return '로그 운영자 권한이 없습니다. Firebase의 operators/{UID} enabled 설정을 확인하세요.';
  if (failure.code === 'failed-precondition') return '사용자·날짜 조회에 필요한 인덱스가 준비되지 않았습니다. logs/firestore.indexes.json을 배포하세요.';
  return window.Account?.errorMessage(failure) || failure.message || String(failure);
}

export async function connectCloud({ config, email, password, useCurrent = false }) {
  const current = ++generation;
  const sdk = firebaseSdk;
  let candidate;
  try {
    let db, auth;
    if (useCurrent) {
      const shared = await window.FirebaseSession.ready();
      if (!shared || !shared.auth.currentUser) throw Error('먼저 회원으로 로그인하거나 운영자 이메일로 연결하세요.');
      db = shared.db;
      auth = shared.auth;
    } else {
      if (!config?.apiKey || !config?.projectId || !config?.appId) throw Error('apiKey, projectId, appId를 포함한 Firebase 웹 설정이 필요합니다.');
      candidate = sdk.app.initializeApp(config, `pjt5-log-${crypto.randomUUID()}`);
      db = sdk.firestore.getFirestore(candidate);
      auth = sdk.auth.getAuth(candidate);
      await sdk.auth.setPersistence(auth, sdk.auth.inMemoryPersistence);
      await sdk.auth.signInWithEmailAndPassword(auth, email, password);
    }
    await sdk.firestore.getDocs(sdk.firestore.query(sdk.firestore.collection(db, 'telematics_logs'), sdk.firestore.limit(1)));
    if (current !== generation) { if (candidate) await sdk.app.deleteApp(candidate); return; }
    controller.stop();
    if (privateApp) await sdk.app.deleteApp(privateApp);
    privateApp = candidate;
    session = { db, auth, sdk: sdk.firestore };
    mode.value = 'cloud';
    label.value = `Firestore · ${db.app.options.projectId}`;
    knownUsers.value = [];
    logs.value = [];
    subscribeCloud();
  } catch (failure) {
    if (candidate) await sdk.app.deleteApp(candidate);
    throw Error(cloudError(failure));
  }
}

export async function uploadRecords(records, progress) {
  if (mode.value === 'cloud') {
    if (!session || !ready.value) throw Error('Firebase 연결을 확인한 후 업로드하세요.');
    await saveCloudRecords(session, records, progress);
  } else {
    await saveLocalRecords(records);
    await selectLocal();
    progress?.(records.length, records.length);
    channel?.postMessage('updated');
  }
}

export async function startTelemetry() {
  selectDemo();
  try {
    const records = await readLocalLogs();
    if (records.length && mode.value === 'demo') await selectLocal();
  } catch { /* selectable local mode reports the storage error */ }
  try {
    channel = new BroadcastChannel('drive-log-events');
    channel.onmessage = () => { if (mode.value === 'local') selectLocal(); };
  } catch { /* optional cross-tab synchronization */ }
}

export function stopTelemetry() {
  generation++;
  controller.stop();
  channel?.close();
  channel = null;
  const appToDelete = privateApp;
  if (appToDelete) firebaseSdk.app.deleteApp(appToDelete).catch(() => {});
  privateApp = null;
  session = null;
}

export function useTelemetry() { return { logs, knownUsers, mode, label, connection, error, updatedAt, skipped, excluded, ready, thresholds }; }
