/*
 * GMS(Global Model Service) Chat Completions 클라이언트 (F305).
 * OpenAI를 직접 호출하지 않고 GMS 엔드포인트로만 호출합니다 (명세 1.2-3).
 *
 * GMS는 어떤 응답에도 Access-Control-Allow-Origin을 붙이지 않아 브라우저 직접 호출은 반드시 실패합니다.
 * CORS는 브라우저가 강제하는 규칙이라 클라이언트에서 풀 수 없고, 중계 서버가 필요합니다. 그래서 경로가 셋입니다.
 *
 *   1) function — Cloud Functions 중계(권장, 배포형). 로그인한 사용자의 Firebase ID 토큰으로 호출자를 확인합니다.
 *   2) proxy    — 로컬 Node 프록시(tools/gms-proxy.mjs). 개발·시연용.
 *   3) direct   — 설정이 아무것도 없을 때의 경로. CORS로 차단되므로 안내 문구만 제공합니다.
 */
(() => {
  const config = window.APP_CONFIG || {};
  const BASE_URL = (config.GMS_BASE_URL || 'https://gms.ssafy.io/gmsapi/api.openai.com/v1').replace(/\/+$/, '');
  const FUNCTION_URL = (config.GMS_FUNCTION_URL || '').replace(/\/+$/, '');
  const PROXY_URL = (config.GMS_PROXY_URL || '').replace(/\/+$/, '');

  const TRANSPORT = FUNCTION_URL ? 'function' : PROXY_URL ? 'proxy' : 'direct';
  const ENDPOINT = FUNCTION_URL || `${PROXY_URL || BASE_URL}/chat/completions`;
  const MODEL = config.GMS_MODEL || 'gpt-4.1-mini';
  const FIRST_BYTE_TIMEOUT_MS = 30000;
  const HEALTH_TIMEOUT_MS = 3000;

  const isConfigured = () => TRANSPORT !== 'direct' || Boolean(config.GMS_KEY);

  /** fetch가 TypeError를 던지는 경우(서버 미도달 / CORS 차단)의 경로별 안내 문구. */
  const connectionHint = () => ({
    function: `중계 함수(${FUNCTION_URL})에 연결하지 못했습니다. 배포 상태와 config.js의 GMS_FUNCTION_URL을 확인하세요.`,
    proxy: `프록시(${PROXY_URL})에 연결하지 못했습니다. tools/start-gms-proxy.bat 을 실행해 프록시를 켜 주세요.`,
    direct: 'GMS는 브라우저에서 직접 호출할 수 없습니다(CORS 차단). GMS_FUNCTION_URL 또는 GMS_PROXY_URL을 설정하세요.',
  }[TRANSPORT]);

  /** 챗봇은 로그인한 일반 사용자·관리자만 쓸 수 있으므로(F408) 기본 계정(익명) 세션의 토큰은 보내지 않습니다. */
  async function memberUser() {
    const session = await window.FirebaseSession?.ready();
    const user = session?.auth.currentUser;
    return user && !user.isAnonymous ? user : null;
  }

  /**
   * 중계 함수는 공개 URL이라 Firebase 로그인 ID 토큰으로 호출자를 확인합니다.
   * @returns {Promise<Record<string, string>>}
   */
  async function buildHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    if (TRANSPORT === 'direct') {
      if (config.GMS_KEY) headers.Authorization = `Bearer ${config.GMS_KEY}`;
      return headers;
    }
    if (TRANSPORT === 'proxy') return headers; // 키는 프록시가 붙입니다.

    const user = await memberUser();
    if (!user) throw new Error('챗봇은 로그인한 사용자만 이용할 수 있습니다.');
    headers.Authorization = `Bearer ${await user.getIdToken()}`;
    return headers;
  }

  /**
   * 연결 가능 여부 확인. 배지·진단용이며 실패해도 예외를 던지지 않습니다.
   * @returns {Promise<{ok: boolean, reason?: string}>}
   */
  async function checkHealth() {
    if (!isConfigured()) return { ok: false, reason: 'GMS 호출 경로가 설정되지 않았습니다.' };
    if (TRANSPORT === 'direct') return { ok: false, reason: connectionHint() };

    if (TRANSPORT === 'function') {
      // 함수는 상시 대기 상태라 호출 자체를 확인하면 과금·콜드스타트만 유발합니다.
      // 실제 실패 지점은 인증이므로 토큰 발급 가능 여부만 봅니다. 로그인 전에는 설정만 확인합니다.
      if (!window.FirebaseSession?.hasConfig()) return { ok: false, reason: '중계 함수 인증에 필요한 FIREBASE_CONFIG가 없습니다.' };
      try {
        const user = await memberUser();
        if (user) await user.getIdToken();
        return { ok: true };
      } catch (error) {
        return { ok: false, reason: `인증 토큰 발급 실패: ${error.message}` };
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
    try {
      const response = await fetch(`${PROXY_URL}/health`, { signal: controller.signal, cache: 'no-store' });
      return response.ok ? { ok: true } : { ok: false, reason: `프록시 응답 ${response.status}` };
    } catch {
      return { ok: false, reason: connectionHint() };
    } finally {
      clearTimeout(timer);
    }
  }

  async function readEventStream(body, onDelta) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let pending = '';
    for (;;) {
      const { done, value } = await reader.read();
      pending += decoder.decode(value ?? new Uint8Array(), { stream: !done });
      const lines = pending.split('\n');
      pending = done ? '' : lines.pop();
      for (const line of lines) {
        const data = line.startsWith('data:') ? line.slice(5).trim() : '';
        if (!data || data === '[DONE]') continue;
        try {
          const delta = JSON.parse(data).choices?.[0]?.delta?.content;
          if (delta) onDelta(delta);
        } catch {
          // 조각난 keep-alive 줄은 무시합니다.
        }
      }
      if (done) return;
    }
  }

  /** 상태 코드별 원인 힌트. 로그를 못 보는 상황에서 원인을 좁혀 줍니다. */
  function statusHint(status) {
    if (status === 401) return TRANSPORT === 'function' ? ' (로그인 토큰이 거부됨)' : ' (GMS 키가 만료되었거나 권한이 없습니다)';
    if (status === 403) return TRANSPORT === 'function' ? ' (챗봇 권한이 없는 계정이거나 허용되지 않은 오리진)' : ' (GMS 키 권한을 확인하세요)';
    if (status === 404) return ' (엔드포인트 경로나 모델명을 확인하세요)';
    if (status === 429) return ' (요청이 몰렸습니다. 잠시 후 다시 시도하세요)';
    return '';
  }

  /**
   * @param {{messages: {role: string, content: string}[], signal?: AbortSignal, onDelta: (text: string) => void}} options
   * 응답이 스트림이면 조각마다, 아니면 전체를 한 번에 onDelta로 전달합니다. 실패 시 Error를 던집니다.
   */
  async function streamChat({ messages, signal, onDelta }) {
    if (!isConfigured()) throw new Error('GMS 호출 경로가 설정되지 않았습니다.');
    if (TRANSPORT === 'direct') throw new Error(connectionHint());

    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, FIRST_BYTE_TIMEOUT_MS);

    try {
      const headers = await buildHeaders();

      let response;
      try {
        response = await fetch(ENDPOINT, {
          method: 'POST',
          headers,
          body: JSON.stringify({ model: MODEL, messages, stream: true }),
          signal: controller.signal,
        });
      } catch (error) {
        // TypeError = 서버에 닿지 못했거나 CORS로 막힌 경우. 상태 코드가 없어 구분이 불가능하므로 안내로 대체합니다.
        if (error instanceof TypeError) throw new Error(connectionHint());
        throw error;
      }
      clearTimeout(timer);

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(`GMS 응답 오류 ${response.status}${statusHint(response.status)}${detail ? `: ${detail.slice(0, 120)}` : ''}`);
      }

      if ((response.headers.get('content-type') || '').includes('text/event-stream') && response.body) {
        await readEventStream(response.body, onDelta);
        return;
      }
      const content = (await response.json()).choices?.[0]?.message?.content;
      if (!content) throw new Error('GMS 응답에 내용이 없습니다.');
      onDelta(content);
    } catch (error) {
      if (error.name === 'AbortError') throw new Error(signal?.aborted ? '요청이 취소되었습니다.' : 'GMS 응답 시간이 초과되었습니다.');
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }

  window.AIClient = {
    isConfigured,
    checkHealth,
    streamChat,
    model: MODEL,
    endpoint: ENDPOINT,
    transport: TRANSPORT,
    viaProxy: TRANSPORT === 'proxy',
  };
})();
