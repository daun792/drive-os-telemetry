import test from 'node:test';
import assert from 'node:assert/strict';
import { requestChatTurn } from '../src/services/chatTurn.js';

test('guest chat is denied before transport receives any private context', async () => {
  let called = false;
  await assert.rejects(requestChatTurn({ question: '내 기록', history: [], context: 'private log', account: { canUseChat: false }, transport: { streamChat: async () => { called = true; } } }), /로그인/);
  assert.equal(called, false);
});

test('a turn sends measured context and the question exactly once, excluding failed/pending history', async () => {
  let sent;
  const deltas = [];
  const text = await requestChatTurn({
    question: '안전 점수 알려줘',
    context: '최고 속도 72km/h',
    account: { canUseChat: true },
    history: [{ role: 'user', text: '이전 질문' }, { role: 'assistant', text: '이전 답변' }, { role: 'assistant', text: '미완료', pending: true }, { role: 'assistant', text: '실패', failed: true }],
    transport: { streamChat: async (options) => { sent = options.messages; options.onDelta('측정값은 '); options.onDelta('72입니다.'); } },
    onDelta: (delta) => deltas.push(delta),
  });
  assert.deepEqual(sent.slice(1), [{ role: 'user', content: '이전 질문' }, { role: 'assistant', content: '이전 답변' }, { role: 'user', content: '안전 점수 알려줘' }]);
  assert.match(sent[0].content, /최고 속도 72km\/h/);
  assert.equal(text, '측정값은 72입니다.');
  assert.deepEqual(deltas, ['측정값은 ', '72입니다.']);
});

test('empty or pre-cancelled questions never start a network turn', async () => {
  const base = { account: { canUseChat: true }, history: [], context: '', transport: { streamChat: () => { throw Error('must not call'); } } };
  await assert.rejects(requestChatTurn({ ...base, question: '   ' }), /질문/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(requestChatTurn({ ...base, question: '분석', signal: controller.signal }), /취소/);
});
