'use strict';
/*
 * GMS 중계 함수 (F305). 브라우저 → 이 함수 → GMS(gms.ssafy.io) 순으로 호출합니다.
 *
 * 왜 필요한가: GMS는 어떤 응답에도 Access-Control-Allow-Origin을 붙이지 않아, 브라우저에서 직접
 *              호출하면 CORS로 반드시 차단됩니다(요청은 도달하지만 응답을 JS가 읽을 수 없음).
 *              CORS는 브라우저가 강제하는 규칙이라 클라이언트 코드로는 풀 수 없고, 서버가 중계해야 합니다.
 *
 * 키 보관: GMS_KEY는 Secret Manager에 저장하고 실행 시점에만 주입합니다. 소스·클라이언트에 남지 않습니다.
 *          firebase functions:secrets:set GMS_KEY
 *
 * 인증:   공개 URL이므로 Firebase ID 토큰을 검증하고, 기본 계정(익명)과 권한 없는 계정은 거부합니다(PJT4 F408).
 * 비용:   maxInstances로 동시 실행을 제한해 예기치 않은 과금을 막습니다.
 */
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const { getApps, initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { Readable } = require('node:stream');

const GMS_KEY = defineSecret('GMS_KEY');
// 비워 두면 로컬 개발 오리진과 이 프로젝트의 Firebase Hosting 도메인을 허용합니다.
const ALLOWED_ORIGINS = defineString('GMS_ALLOWED_ORIGINS', { default: '' });
// GMS 엔드포인트가 바뀌거나 테스트로 다른 상류를 물릴 때만 지정합니다.
const UPSTREAM_BASE = defineString('GMS_BASE_URL', { default: 'https://gms.ssafy.io/gmsapi/api.openai.com/v1' });

const CHAT_ROLES = ['user', 'admin'];
const MAX_MESSAGES = 40;
const MAX_CHARS = 24000;
const UPSTREAM_TIMEOUT_MS = 60000;
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

if (!getApps().length) initializeApp();

function isAllowedOrigin(origin) {
  if (!origin) return false;
  const configured = ALLOWED_ORIGINS.value().split(',').map((s) => s.trim()).filter(Boolean);
  if (configured.length) return configured.includes(origin);
  if (LOCAL_ORIGIN.test(origin)) return true;
  const project = process.env.GCLOUD_PROJECT || '';
  return Boolean(project) && [`https://${project}.web.app`, `https://${project}.firebaseapp.com`].includes(origin);
}

/** 모델이 지어낸 값이 아닌, 클라이언트가 보낸 대화만 통과시키기 위한 최소 검증. */
function validateBody(body) {
  if (!body || typeof body !== 'object') return '요청 본문이 올바르지 않습니다.';
  if (!Array.isArray(body.messages) || body.messages.length === 0) return 'messages가 비어 있습니다.';
  if (body.messages.length > MAX_MESSAGES) return `messages는 최대 ${MAX_MESSAGES}개까지 보낼 수 있습니다.`;
  let total = 0;
  for (const message of body.messages) {
    if (!message || typeof message.content !== 'string' || !['system', 'user', 'assistant'].includes(message.role)) {
      return 'messages 형식이 올바르지 않습니다.';
    }
    total += message.content.length;
  }
  if (total > MAX_CHARS) return `대화 길이가 너무 깁니다(${total}자).`;
  return null;
}

/**
 * PJT4 F408: 클라이언트의 화면 차단과 별개로 서버에서도 챗봇 권한을 확인합니다.
 * 기본 SSAFY 계정(익명 인증)은 거부하고, users/{uid}.role이 허가된 등급일 때만 GMS로 중계합니다.
 */
async function verifyCaller(req) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return { ok: false, status: 401, reason: '인증 토큰이 없습니다.' };
  let decoded;
  try {
    decoded = await getAuth().verifyIdToken(token);
  } catch {
    return { ok: false, status: 401, reason: '인증 토큰이 유효하지 않습니다.' };
  }
  if (decoded.firebase?.sign_in_provider === 'anonymous') {
    return { ok: false, status: 403, reason: '기본 계정으로는 챗봇을 이용할 수 없습니다.' };
  }
  const profile = await getFirestore().doc(`users/${decoded.uid}`).get();
  if (!CHAT_ROLES.includes(profile.get('role'))) {
    return { ok: false, status: 403, reason: '챗봇 이용 권한이 없는 계정입니다.' };
  }
  return { ok: true, uid: decoded.uid };
}

const handler = async (req, res) => {
  const origin = req.get('origin') || '';
  const allowed = isAllowedOrigin(origin);

  res.set('Vary', 'Origin');
  res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.set('Access-Control-Max-Age', '3600');
  if (allowed) res.set('Access-Control-Allow-Origin', origin);

  if (req.method === 'OPTIONS') {
    res.status(allowed ? 204 : 403).end();
    return;
  }
  if (!allowed) {
    console.warn(`차단된 오리진: "${origin}"`);
    res.status(403).json({ error: '등록되지 않은 오리진입니다.' });
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST만 지원합니다.' });
    return;
  }

  const caller = await verifyCaller(req);
  if (!caller.ok) {
    res.status(caller.status).json({ error: caller.reason });
    return;
  }

  const invalid = validateBody(req.body);
  if (invalid) {
    res.status(400).json({ error: invalid });
    return;
  }

  const controller = new AbortController();
  res.on('close', () => controller.abort()); // 브라우저가 끊으면 상류도 정리합니다.
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const upstream = await fetch(`${UPSTREAM_BASE.value().replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${GMS_KEY.value()}` },
      body: JSON.stringify({
        model: req.body.model || 'gpt-4.1-mini',
        messages: req.body.messages,
        stream: req.body.stream !== false,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      console.error(`GMS 오류 ${upstream.status}: ${detail.slice(0, 500)}`);
      res.status(upstream.status).type(upstream.headers.get('content-type') || 'application/json').send(detail);
      return;
    }

    res.status(200);
    res.set('Content-Type', upstream.headers.get('content-type') || 'application/json');
    res.set('Cache-Control', 'no-cache');
    res.set('X-Accel-Buffering', 'no'); // 중간 버퍼링을 막아 SSE 조각이 즉시 전달되게 합니다.
    if (!upstream.body) {
      res.end();
      return;
    }
    Readable.fromWeb(upstream.body).pipe(res);
  } catch (error) {
    clearTimeout(timer);
    if (res.writableEnded) return;
    console.error('GMS 연결 실패:', error.message || error);
    if (res.headersSent) res.end();
    else res.status(502).json({ error: `GMS 연결 실패: ${error.message || error}` });
  }
};

exports.gmsChat = onRequest(
  {
    region: 'asia-northeast3',
    secrets: [GMS_KEY],
    timeoutSeconds: 120,
    memory: '256MiB',
    maxInstances: 5, // 과금 상한을 잡아 두는 안전장치입니다.
    cors: false, // CORS는 위에서 직접 처리합니다.
  },
  handler,
);

// 테스트에서 핸들러만 따로 실행할 수 있게 노출합니다.
exports.__handler = handler;
