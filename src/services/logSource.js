import { parseLine, parseTime } from './parser.js';

export function queryConstraints(sdk, filters = {}) {
  if (filters.start && filters.end && filters.start > filters.end) throw Error('종료 날짜는 시작 날짜보다 빠를 수 없습니다.');
  const result = [];
  if (filters.user) result.push(sdk.where('user', '==', filters.user));
  for (const [name, time, operator] of [['start', 'T00:00:00+09:00', '>='], ['end', 'T23:59:59.999+09:00', '<=']]) {
    if (!filters[name]) continue;
    const timestamp = parseTime(filters[name] + time);
    if (!Number.isFinite(timestamp)) throw Error('올바른 날짜를 입력하세요.');
    result.push(sdk.where('timestamp', operator, sdk.Timestamp.fromMillis(timestamp)));
  }
  result.push(sdk.orderBy('timestamp', 'desc'));
  return result;
}

export function createSnapshotController() {
  let unsubscribe;
  let generation = 0;
  function stop() {
    generation++;
    unsubscribe?.();
    unsubscribe = null;
  }
  function start(sdk, db, filters, onData, onError) {
    stop();
    const current = generation;
    const query = sdk.query(sdk.collection(db, 'telematics_logs'), ...queryConstraints(sdk, filters));
    unsubscribe = sdk.onSnapshot(query, { includeMetadataChanges: true },
      (snapshot) => { if (current === generation) onData(snapshot); },
      (error) => { if (current === generation) onError(error); });
  }
  return { start, stop };
}

export function parseUpload(text, sourceFile, parser = parseLine, receivedAt = Date.now(), uploadId = globalThis.crypto.randomUUID()) {
  if (new TextEncoder().encode(text).length > 20 * 1024 * 1024) throw Error('20 MB 이하의 파일을 선택하세요.');
  const records = [];
  for (const [index, value] of text.replace(/^\uFEFF/, '').split(/\r?\n/).entries()) {
    if (!value.trim()) continue;
    if (new TextEncoder().encode(value).length > 200000) throw Error(`${index + 1}행이 200 KB를 초과합니다.`);
    const record = { id: `${uploadId}_${index + 1}`, raw: value, sourceFile, lineNumber: index + 1, uploadId, receivedAt };
    try { parser(value, record); } catch (error) { throw Error(`${index + 1}행: ${error.message}`); }
    records.push(record);
  }
  if (!records.length) throw Error('파일에 로그가 없습니다.');
  return records;
}

export function openLocalDatabase() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(Error('이 브라우저는 IndexedDB를 지원하지 않습니다.'));
    const request = indexedDB.open('drive-telematics-v1', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('raw_telematics_logs', { keyPath: 'id' });
      request.result.createObjectStore('telematics_logs', { keyPath: 'id' });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

export async function readLocalLogs() {
  const db = await openLocalDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('telematics_logs').objectStore('telematics_logs').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

export async function saveLocalRecords(records) {
  const parsed = records.map((record) => ({ record, log: parseLine(record.raw, record) }));
  const db = await openLocalDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(['raw_telematics_logs', 'telematics_logs'], 'readwrite');
      for (const { record, log } of parsed) {
        transaction.objectStore('raw_telematics_logs').put({ ...record, status: log.parseStatus === 'ok' ? 'processed' : 'warning' });
        transaction.objectStore('telematics_logs').put({ ...log, id: record.id });
      }
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || Error('로그 저장이 취소되었습니다.'));
    });
  } finally { db.close(); }
}

export async function saveCloudRecords(session, records, progress) {
  const { db, auth, sdk: fs } = session;
  if (!auth.currentUser) throw Error('로그 운영자 로그인 후 업로드하세요.');
  for (let offset = 0; offset < records.length; offset += 100) {
    const items = records.slice(offset, offset + 100);
    const batch = fs.writeBatch(db);
    const existing = await Promise.all(items.map((record) => fs.getDocFromServer(fs.doc(db, 'raw_telematics_logs', record.id))));
    let writes = 0;
    for (const [index, record] of items.entries()) {
      if (existing[index].exists()) {
        const previous = existing[index].data();
        if (previous.raw !== record.raw || previous.uploadedBy !== auth.currentUser.uid) throw Error('업로드 ID가 기존 원문과 충돌합니다. 파일을 다시 선택하세요.');
        continue;
      }
      const { id, ...fields } = record;
      batch.set(fs.doc(db, 'raw_telematics_logs', id), { ...fields, uploadedBy: auth.currentUser.uid, status: 'pending' });
      writes++;
    }
    if (writes) await batch.commit();
    progress?.(Math.min(offset + items.length, records.length), records.length);
  }
}
