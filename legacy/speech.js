/* Chrome Web Speech API 래퍼: 음성 인식(STT, F311)과 음성 출력(TTS, F313). */
(() => {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;
  const LANG = 'ko-KR';

  const STT_ERRORS = {
    'not-allowed': '마이크 권한이 차단되어 있어요. 주소창의 자물쇠 아이콘에서 마이크를 허용해 주세요.',
    'service-not-allowed': '이 환경에서는 음성 인식을 쓸 수 없어요. localhost 또는 https에서 열어 주세요.',
    'no-speech': '음성이 들리지 않았어요. 마이크 버튼을 누르고 다시 말씀해 주세요.',
    'audio-capture': '마이크를 찾을 수 없어요. 연결 상태를 확인해 주세요.',
    network: '음성 인식 서버에 연결할 수 없어요. 네트워크를 확인해 주세요.',
  };

  /**
   * @param {{onStart: () => void, onInterim: (text: string) => void, onFinal: (text: string) => void,
   *          onEnd: () => void, onError: (message: string) => void}} handlers
   */
  function createRecognizer(handlers) {
    if (!Recognition) return null;
    const recognition = new Recognition();
    recognition.lang = LANG;
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    let listening = false;
    let finalText = '';

    recognition.onstart = () => {
      listening = true;
      finalText = '';
      handlers.onStart();
    };
    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalText += transcript;
        else interim += transcript;
      }
      handlers.onInterim((finalText + interim).trim());
    };
    recognition.onerror = (event) => {
      if (event.error !== 'aborted') handlers.onError(STT_ERRORS[event.error] || `음성 인식 오류: ${event.error}`);
    };
    recognition.onend = () => {
      listening = false;
      handlers.onEnd();
      if (finalText.trim()) handlers.onFinal(finalText.trim());
    };

    return {
      get listening() {
        return listening;
      },
      start() {
        if (listening) return;
        try {
          recognition.start();
        } catch {
          handlers.onError('음성 인식을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.');
        }
      },
      // stop은 지금까지 인식한 내용을 확정하고, abort는 버립니다.
      stop: () => listening && recognition.stop(),
      abort: () => listening && recognition.abort(),
    };
  }

  /* 스트리밍 텍스트를 문장 단위로 끊어 읽습니다. 긴 발화가 중간에 끊기는 Chrome 문제도 피할 수 있습니다. */
  function createSpeaker() {
    let enabled = Boolean(synth);
    let buffer = '';

    const clean = (text) =>
      text
        .replace(/[*_#`>]/g, '')
        .replace(/^\s*[-•]\s+/gm, '')
        .replace(/\p{Extended_Pictographic}/gu, '')
        .trim();

    const speak = (text) => {
      const sentence = clean(text);
      if (!enabled || !sentence) return;
      const utterance = new SpeechSynthesisUtterance(sentence);
      utterance.lang = LANG;
      utterance.rate = 1.05;
      const voice = synth.getVoices().find((item) => item.lang?.replace('_', '-').startsWith('ko'));
      if (voice) utterance.voice = voice;
      synth.speak(utterance);
    };

    return {
      supported: Boolean(synth),
      get enabled() {
        return enabled;
      },
      setEnabled(value) {
        enabled = Boolean(synth) && value;
        if (!enabled) this.cancel();
      },
      push(text) {
        buffer += text;
        const parts = buffer.split(/(?<=[.!?])\s+|\n+/);
        buffer = parts.pop();
        parts.forEach(speak);
      },
      flush() {
        speak(buffer);
        buffer = '';
      },
      cancel() {
        buffer = '';
        synth?.cancel();
      },
    };
  }

  window.Speech = { sttSupported: Boolean(Recognition), createRecognizer, createSpeaker };
})();
