/*
 * 대화 기록 저장소 (PJT3 F314 → PJT4에서 사용자별로 분리). FIREBASE_CONFIG가 있으면 Firestore,
 * 없거나 연결에 실패하면 localStorage로 폴백합니다. 두 구현 모두 { mode, loadAll(), save(message), clear() } 계약을 따릅니다.
 * Firestore 경로: chat_sessions/{로그인한 사용자 uid}/messages/{message.id} — 계정을 바꾸면 그 사용자의 대화만 보입니다.
 */
(() => {
  const LOCAL_KEY = 'drive-chat-history-v2';
  const MAX_LOCAL_MESSAGES = 300;

  const isMessage = (value) =>
    value && typeof value.id === 'string' && typeof value.text === 'string' && ['user', 'assistant'].includes(value.role) && Number.isFinite(value.createdAt);
  const toRecord = ({ id, role, text, createdAt, note }) => ({ id, role, text, createdAt, note: note ?? null });

  function createLocalStore(uid) {
    const key = `${LOCAL_KEY}:${uid || 'local'}`;
    const read = () => {
      try {
        const parsed = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(parsed) ? parsed.filter(isMessage) : [];
      } catch {
        return [];
      }
    };
    const write = (messages) => {
      try {
        localStorage.setItem(key, JSON.stringify(messages.slice(-MAX_LOCAL_MESSAGES)));
      } catch (error) {
        console.warn('[chat-store] 로컬 저장 실패', error);
      }
    };
    return {
      mode: 'local',
      loadAll: async () => read(),
      save: async (message) => write([...read().filter((item) => item.id !== message.id), toRecord(message)]),
      clear: async () => write([]),
    };
  }

  // Firebase 연결과 로그인 세션은 window.FirebaseSession / window.Account가 한 번만 만듭니다(ai-client와 같은 사용자).
  function createCloudStore(session, uid) {
    const fs = session.sdk.firestore;
    const messages = fs.collection(session.db, 'chat_sessions', uid, 'messages');

    return {
      mode: 'cloud',
      loadAll: async () => {
        const snapshot = await fs.getDocs(fs.query(messages, fs.orderBy('createdAt', 'asc')));
        return snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id })).filter(isMessage);
      },
      save: (message) => fs.setDoc(fs.doc(messages, message.id), toRecord(message)),
      clear: async () => {
        const snapshot = await fs.getDocs(messages);
        // writeBatch는 500건 제한이 있어 나눠서 지웁니다.
        for (let i = 0; i < snapshot.docs.length; i += 400) {
          const batch = fs.writeBatch(session.db);
          snapshot.docs.slice(i, i + 400).forEach((doc) => batch.delete(doc.ref));
          await batch.commit();
        }
      },
    };
  }

  /** @param {string|null} uid 로그인한 사용자 uid. 없으면 이 브라우저에만 저장합니다. */
  async function create(uid) {
    try {
      const session = await window.FirebaseSession?.ready();
      if (session && uid) return createCloudStore(session, uid);
    } catch (error) {
      console.warn('[chat-store] Firestore 연결 실패, 로컬 저장으로 전환합니다.', error);
    }
    return createLocalStore(uid);
  }

  window.ChatStore = { create };
})();
