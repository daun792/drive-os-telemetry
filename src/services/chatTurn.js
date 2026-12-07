export async function requestChatTurn({ question, history = [], context = '', account, transport, signal, onDelta }) {
  if (!account?.canUseChat) throw Error('로그인한 사용자만 AI 챗봇을 이용할 수 있습니다.');
  if (!question?.trim()) throw Error('질문을 입력하세요.');
  if (signal?.aborted) throw Error('요청이 취소되었습니다.');
  const messages = [
    { role: 'system', content: `당신은 차량 주행 기록을 설명하는 한국어 어시스턴트입니다. 아래 측정된 사실만 근거로 답하고 없는 센서 값이나 주행 이력을 만들어내지 마세요. 시연 자료인 경우 이를 밝혀 주세요. 차량 진단을 확정하지 말고 기록상의 기준 초과만 설명하세요.\n\n${context}` },
    ...history.filter((message) => ['user', 'assistant'].includes(message.role) && message.text && !message.pending && !message.failed).slice(-10).map((message) => ({ role: message.role, content: message.text })),
    { role: 'user', content: question.trim() },
  ];
  let result = '';
  await transport.streamChat({ messages, signal, onDelta: (text) => { if (signal?.aborted) return; result += text; onDelta?.(text); } });
  if (signal?.aborted) throw Error('요청이 취소되었습니다.');
  return result;
}
