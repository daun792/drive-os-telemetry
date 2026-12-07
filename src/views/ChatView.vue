<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import { useAccount } from '../composables/account.js';
import { useTelemetry } from '../composables/telemetry.js';
import { notify, confirmAction } from '../composables/ui.js';
import { analysisRecords } from '../services/reportData.js';
import { requestChatTurn } from '../services/chatTurn.js';

const { account } = useAccount();
const aiConfigured = window.AIClient.isConfigured();
const sttSupported = window.Speech.sttSupported;
const { logs, label } = useTelemetry();
const users = computed(() => [...new Set(logs.value.map((log) => log.user))].sort());
const user = ref('');
watch(users, (items) => { if (!items.includes(user.value)) user.value = items[0] || ''; }, { immediate: true });
const analysis = computed(() => window.DrivingAnalysis.analyze(analysisRecords(logs.value.filter((log) => log.user === user.value)), window.VEHICLE_PROFILE));
const messages = ref([]);
const draft = ref('');
const busy = ref(false);
const restoring = ref(true);
const storage = ref('연결 중');
const list = ref(null);
const voiceActive = ref(false);
const readAloud = ref(false);
const speaker = window.Speech.createSpeaker();
speaker.setEnabled(false);
let recognizer;
let store;
let controller;
let generation = 0;
let disposed = false;
const suggestions = ['내 주행 습관 분석해 줘', '소모품 교체 시기 알려 줘', '연비 좋아지는 운전 팁 알려 줘', '최근 위험 이벤트가 있었어?'];
const time = (timestamp) => new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' }).format(timestamp);
function scroll() { nextTick(() => { if (list.value) list.value.scrollTop = list.value.scrollHeight; }); }
function cancel() { controller?.abort(); speaker.cancel(); recognizer?.abort(); }
async function restore() {
  const current = ++generation;
  cancel();
  busy.value = false;
  restoring.value = true;
  messages.value = [];
  store = null;
  try {
    const candidate = await window.ChatStore.create(account.value?.uid);
    const history = await candidate.loadAll();
    if (disposed || current !== generation) return;
    store = candidate;
    messages.value = history.slice(-300);
    storage.value = candidate.mode === 'cloud' ? '계정별 클라우드 저장' : '이 브라우저에 저장';
    scroll();
  } catch (failure) {
    if (disposed || current !== generation) return;
    storage.value = '기록 저장소 연결 오류';
    notify(`대화 기록을 불러오지 못했습니다. ${failure.message}`, 'warn');
  } finally { if (current === generation) restoring.value = false; }
}
async function persist(message) {
  if (!store) return;
  try { await store.save({ id: message.id, role: message.role, text: message.text, createdAt: message.createdAt, note: message.note || null }); }
  catch (failure) { storage.value = '기록 저장 오류'; notify(`대화 저장 실패: ${failure.message}`, 'warn'); }
}
async function send(question = draft.value) {
  if (busy.value || restoring.value || !question.trim() || !account.value?.canUseChat) return;
  const current = generation;
  const history = messages.value.filter((message) => !message.pending).map((message) => ({ ...message }));
  const lastTime = messages.value.at(-1)?.createdAt || 0;
  const query = question.trim().slice(0, 2000);
  const prompt = reactive({ id: crypto.randomUUID(), role: 'user', text: query, createdAt: Math.max(Date.now(), lastTime + 1), note: null });
  const answer = reactive({ id: crypto.randomUUID(), role: 'assistant', text: '', createdAt: prompt.createdAt + 1, pending: true, note: null });
  const report = analysis.value;
  const source = `${label.value} / 사용자 ${user.value || '없음'}`;
  messages.value.push(prompt, answer);
  draft.value = '';
  busy.value = true;
  controller = new AbortController();
  scroll();
  await persist(prompt);
  try {
    if (!window.AIClient.isConfigured()) {
      answer.text = window.DrivingAnalysis.localAnswer(query, report);
      answer.note = `로컬 규칙 기반 응답 · ${source}`;
      if (readAloud.value) { speaker.push(answer.text); speaker.flush(); }
    } else {
      const context = window.DrivingAnalysis.buildContext(report, source);
      await requestChatTurn({ question: query, history, context, account: account.value, transport: window.AIClient, signal: controller.signal, onDelta(text) {
        if (disposed || current !== generation) return;
        answer.text += text;
        if (readAloud.value) speaker.push(text);
        scroll();
      } });
      speaker.flush();
      answer.note = source;
    }
  } catch (failure) {
    if (disposed || current !== generation) return;
    if (controller.signal.aborted) {
      answer.text ||= '요청을 취소했습니다.';
      answer.note = '취소된 응답';
      answer.failed = true;
    } else {
      answer.text = window.DrivingAnalysis.localAnswer(query, report);
      answer.note = `AI 연결 실패: ${failure.message} / 로컬 규칙 기반 응답 · ${source}`;
    }
    speaker.cancel();
  } finally {
    if (!disposed && current === generation) {
      answer.pending = false;
      busy.value = false;
      await persist(answer);
      scroll();
    }
  }
}
async function clearHistory() {
  if (!await confirmAction({ title: '대화 기록 삭제', message: '현재 계정의 대화 기록을 삭제할까요?', confirmLabel: '삭제' })) return;
  generation++;
  cancel();
  busy.value = false;
  try { if (store) await store.clear(); messages.value = []; notify('현재 계정의 대화 기록을 삭제했습니다.'); }
  catch (failure) { notify(`삭제 실패: ${failure.message}`, 'error'); }
}
function toggleVoice() { if (!recognizer) return; if (voiceActive.value) recognizer.stop(); else recognizer.start(); }
watch(readAloud, (value) => speaker.setEnabled(value));
watch(() => account.value?.uid, () => { if (!disposed) restore(); });
onMounted(() => {
  recognizer = window.Speech.createRecognizer({ onStart: () => { voiceActive.value = true; }, onInterim: (text) => { draft.value = text; }, onFinal: (text) => send(text), onEnd: () => { voiceActive.value = false; }, onError: (message) => notify(message, 'warn') });
  restore();
});
onUnmounted(() => { disposed = true; generation++; cancel(); });
</script>

<template><section class="page chat-page"><div class="page-title"><div><div class="eyebrow">AI DRIVING ASSISTANT</div><h1>나의 주행을 이해하는 대화</h1><p>{{ aiConfigured ? '연결된 AI' : '로컬 기록 분석' }} · {{ storage }}</p></div><button class="button secondary" :disabled="restoring" @click="clearHistory">대화 지우기</button></div><div class="chat-source"><span>{{ label }}</span><label>분석 사용자<select v-model="user" aria-label="챗봇 분석 사용자"><option v-for="item in users" :key="item">{{ item }}</option></select></label></div><div ref="list" class="chat-messages" aria-live="polite"><div v-if="!messages.length" class="chat-welcome"><div class="assistant-orb"><AppIcon name="chat" /></div><h2>주행 기록에서 무엇을 알고 싶으세요?</h2><p>운전 습관, 소모품, 주행 중 위험 신호를<br />기록을 바탕으로 함께 살펴볼게요.</p><span class="badge">{{ restoring ? '대화 기록을 불러오는 중…' : '분석할 측정값만 근거로 답합니다' }}</span></div><article v-for="message in messages" :key="message.id" class="chat-message" :class="message.role"><div class="message-avatar"><AppIcon :name="message.role === 'assistant' ? 'chat' : 'user'" /></div><div class="message-body"><div class="message-bubble"><p>{{ message.text || (message.pending ? '주행 기록을 살펴보고 있어요…' : '') }}</p><small v-if="message.note && !message.pending">{{ message.note }}</small></div><time>{{ time(message.createdAt) }}</time></div></article></div><div class="chat-suggestions"><button v-for="question in suggestions" :key="question" :disabled="busy || restoring" @click="send(question)">{{ question }}</button></div><div class="chat-controls"><span>{{ voiceActive ? '듣고 있어요. 말씀해 주세요.' : '질문을 입력하거나 음성으로 물어보세요.' }}</span><label><input v-model="readAloud" type="checkbox" :disabled="!speaker.supported" />응답 읽기</label></div><form class="chat-form" @submit.prevent="send()"><button class="voice-button" type="button" :disabled="!sttSupported || busy || restoring" :class="{ listening: voiceActive }" :aria-label="voiceActive ? '음성 입력 종료' : '음성 입력 시작'" @click="toggleVoice">🎙</button><input v-model="draft" type="text" placeholder="내 주행 습관 분석해 줘" aria-label="챗봇 질문" maxlength="2000" :disabled="restoring" /><button v-if="busy" class="button secondary" type="button" @click="cancel">중지</button><button v-else class="button primary" :disabled="restoring || !draft.trim()">보내기<AppIcon name="arrow" /></button></form></section></template>

<style scoped>
.chat-page{height:100%;display:flex;flex-direction:column;min-height:500px}.page-title{flex-shrink:0;margin-bottom:15px}.chat-source{display:flex;justify-content:space-between;align-items:center;font-size:10px;color:var(--muted);padding:10px 12px;background:var(--soft);border:1px solid var(--border);border-radius:9px;margin-bottom:12px;gap:10px}.chat-source label{display:flex;align-items:center;gap:10px;white-space:nowrap}.chat-source select{padding:5px 8px;font-size:10px;max-width:150px}.chat-messages{flex:1;overflow:auto;scrollbar-width:thin;padding:15px 3px;min-height:150px}.chat-welcome{text-align:center;margin:25px auto}.assistant-orb{width:58px;height:58px;border:1px solid #42e3ad44;background:#42e3ad09;border-radius:50%;margin:0 auto 18px;display:grid;place-items:center;color:var(--accent)}.assistant-orb svg{width:26px;height:26px}.chat-welcome h2{font-size:17px;font-weight:500;margin-bottom:12px}.chat-welcome p{color:var(--muted);font-size:11px;line-height:1.9;margin-bottom:18px}.chat-message{display:flex;gap:10px;margin:0 0 22px;max-width:85%;align-items:flex-start}.chat-message.user{flex-direction:row-reverse;margin-left:auto}.message-avatar{width:29px;height:29px;border-radius:50%;display:grid;place-items:center;border:1px solid var(--border);color:var(--accent);background:var(--card);flex-shrink:0}.message-avatar svg{width:15px;height:15px}.message-body{min-width:0}.message-bubble{background:var(--card);border:1px solid var(--border);border-radius:3px 12px 12px;padding:12px 15px;font-size:12px;line-height:1.8}.message-bubble p{white-space:pre-wrap;overflow-wrap:anywhere}.message-bubble small{display:block;font-size:9px;color:var(--muted);border-top:1px solid var(--border);margin-top:10px;padding-top:8px;white-space:pre-wrap;overflow-wrap:anywhere}.user .message-bubble{background:#42e3ad13;border-color:#42e3ad20;border-radius:12px 3px 12px 12px}.message-body time{display:block;color:var(--muted);font-size:8px;margin-top:5px}.user .message-body time{text-align:right}.chat-suggestions{display:flex;gap:8px;overflow:auto;margin:8px 0 10px;flex-shrink:0;scrollbar-width:none}.chat-suggestions button{border:1px solid var(--border);background:var(--soft);color:var(--muted);font-size:9px;border-radius:20px;padding:8px 11px;white-space:nowrap}.chat-suggestions button:hover{color:var(--accent);border-color:#42e3ad44}.chat-controls{display:flex;justify-content:space-between;color:var(--muted);font-size:9px;margin:0 0 10px;align-items:center}.chat-controls label{display:flex;align-items:center;gap:5px}.chat-form{display:flex;gap:9px;align-items:center;flex-shrink:0}.chat-form input{flex:1;padding:13px;font-size:12px}.chat-form .button{height:42px}.chat-form .button svg{width:15px;height:15px}.voice-button{border:1px solid var(--border);background:var(--card);border-radius:9px;width:42px;height:42px;flex-shrink:0;color:var(--muted);font-size:17px}.voice-button.listening{border-color:var(--accent);background:#42e3ad19}@media(max-width:760px){.chat-page{min-height:100%}.page-title h1{font-size:17px}.page-title .button{font-size:9px;padding:8px}.chat-source{flex-direction:column;align-items:flex-start;font-size:9px}.chat-source label{width:100%;justify-content:space-between;font-size:9px}.chat-source select{max-width:180px}.chat-welcome h2{font-size:14px}.chat-welcome p{font-size:10px}.chat-message{max-width:96%;gap:7px}.message-bubble{font-size:11px;padding:10px 12px}.message-avatar{width:25px;height:25px}.chat-form{gap:6px}.chat-form input{padding:10px;font-size:11px}.chat-form .button{font-size:10px;padding:10px;height:38px}.chat-form .button svg{display:none}.voice-button{width:33px;height:38px;font-size:15px}.chat-controls>span{font-size:8px}.chat-controls label{font-size:8px}.chat-suggestions button{font-size:8px}}
</style>
