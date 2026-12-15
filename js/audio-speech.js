// @version v2026.12.16-d | @updated 2026-12-16 01:16+07 | Expressive TTS + Story Sound Effects
// Âm thanh, nhận diện giọng nói (STT) và tổng hợp giọng nói (TTS)

ttsAudio.playsInline = true;
const storyBgmAudio = new Audio();
storyBgmAudio.playsInline = true;
storyBgmAudio.loop = true;
let isAudioUnlocked = false;
let currentAudioUrl = null;
let currentBgmUrl = null;
let liveAudioCtx = null;
let liveGainNode = null;
let liveCompressorNode = null;
let micVisualizerStream = null;
let lastAiSpokeText = '';
let lastAiSpokeEndedAt = 0;

function setAudioSessionMode(mode) {
  try {
    if (typeof navigator !== 'undefined' && navigator.audioSession && navigator.audioSession.type !== mode) {
      navigator.audioSession.type = mode;
    }
  } catch (e) {}
}

function setMicStreamEnabled(enabled) {
  if (!micVisualizerStream) return;
  try {
    micVisualizerStream.getAudioTracks().forEach((t) => {
      t.enabled = Boolean(enabled);
    });
  } catch (e) {}
}

function pauseRecognitionForSpeech() {
  clearTimeout(interimCommitTimer);
  lastInterimText = '';
  lastRecPausedAt = Date.now();
  setMicStreamEnabled(false);
  const el = document.getElementById('interimTranscript');
  if (el) el.textContent = '';
  if (recognition) {
    try { recognition.abort(); } catch (e) {
      try { recognition.stop(); } catch (e2) {}
    }
  }
}

function resumeRecognitionAfterSpeech(delayMs = 450) {
  lastAiSpokeEndedAt = Date.now();
  setTimeout(() => {
    if (isMicActive && !isAiSpeaking && !isProcessingReply && recognition) {
      setAudioSessionMode('play-and-record');
      setMicStreamEnabled(true);
      setAudioSessionMode('play-and-record');
    setMicStreamEnabled(true);
    try { recognition.start(); } catch (e) {}
    }
  }, delayMs);
}

async function waitForPlaybackAudioReady() {
  if (typeof isIOS !== 'undefined' && isIOS && typeof lastRecPausedAt === 'number') {
    const elapsed = Date.now() - lastRecPausedAt;
    if (elapsed < 180) {
      await new Promise((r) => setTimeout(r, 180 - elapsed));
    }
  }
  setAudioSessionMode('playback');
  const ctx = ensureLiveAudioCtx();
  if (ctx && (ctx.state === 'suspended' || ctx.state === 'interrupted')) {
    try { await ctx.resume(); } catch (e) {}
  }
  return ctx;
}

function isLikelyAiEcho(spoken) {
  if (!lastAiSpokeText || Date.now() - lastAiSpokeEndedAt > 2200) return false;
  const normSpoken = spoken.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const normAi = lastAiSpokeText.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!normSpoken || normSpoken.length < 4) return false;
  if (normAi.includes(normSpoken)) return true;
  const words = normSpoken.split(' ').filter((w) => w.length > 1);
  if (words.length >= 3) {
    const matched = words.filter((w) => normAi.includes(w)).length;
    if (matched / words.length >= 0.7) return true;
  }
  return false;
}

function ensureLiveAudioCtx() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!liveAudioCtx) {
    liveAudioCtx = new Ctx();
    try {
      liveCompressorNode = liveAudioCtx.createDynamicsCompressor();
      liveCompressorNode.threshold.value = -16;
      liveCompressorNode.knee.value = 18;
      liveCompressorNode.ratio.value = 3;
      liveCompressorNode.attack.value = 0.005;
      liveCompressorNode.release.value = 0.15;
      liveGainNode = liveAudioCtx.createGain();
      liveGainNode.gain.value = 1.35;
      liveCompressorNode.connect(liveGainNode);
      liveGainNode.connect(liveAudioCtx.destination);
    } catch (e) {
      liveCompressorNode = null;
      liveGainNode = null;
    }
  }
  setAudioSessionMode('playback');
  if (liveAudioCtx.state === 'suspended' || liveAudioCtx.state === 'interrupted') {
    liveAudioCtx.resume().catch(() => {});
  }
  return liveAudioCtx;
}

function getLiveOutputNode() {
  const ctx = ensureLiveAudioCtx();
  if (!ctx) return null;
  return liveCompressorNode || ctx.destination;
}

function unlockAudioPlayback() {
  const ctx = ensureLiveAudioCtx();
  if (ctx) {
    try {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch (e) {}
  }
  if (typeof window.speechSynthesis !== 'undefined') {
    try {
      const unlock = new SpeechSynthesisUtterance(' ');
      unlock.volume = 0;
      window.speechSynthesis.speak(unlock);
    } catch (e) {}
  }
  if (!isAudioUnlocked) {
    try {
      ttsAudio.src = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
      const p = ttsAudio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => { isAudioUnlocked = true; }).catch(() => {});
      } else {
        isAudioUnlocked = true;
      }
    } catch (e) {}
  }
}

function refreshAwakeTimeout() {
  clearTimeout(awakeTimer);
  if (manualMicMode) return;
  awakeTimer = setTimeout(() => {
    if (manualMicMode) return;
    isConversationAwake = false;
    if (isMicActive && !isAiSpeaking) setVisualMode('listening');
  }, 60000);
}

function isCallingAiName(text) {
  const lower = text.toLowerCase().trim();
  const plain = stripViTones(text);
  const aiLower = state.aiName.toLowerCase().trim();
  const aiPlain = stripViTones(state.aiName);
  if (
    lower === aiLower ||
    lower.includes(`${aiLower} ơi`) ||
    lower.includes(`chào ${aiLower}`) ||
    lower.includes(`này ${aiLower}`) ||
    lower.includes(`alo ${aiLower}`) ||
    lower.startsWith(`${aiLower} `) ||
    plain.includes(`${aiPlain} oi`) ||
    plain.includes(`chao ${aiPlain}`)
  ) return true;
  if (aiPlain === 'an') {
    return plain === 'an' || plain === 'anh' || plain.includes('anh oi') || plain.includes('an oi');
  }
  return false;
}


function getRankedVietnameseVoices() {
  if (typeof window.speechSynthesis === 'undefined') return [];
  const voices = window.speechSynthesis.getVoices() || [];
  return voices
    .filter((v) => v.lang && v.lang.toLowerCase().startsWith('vi'))
    .sort((a, b) => {
      const s = (v) => ((/natural|online/i.test(v.name) ? 50 : 0) + (/hoaimy|namminh/i.test(v.name) ? 30 : 0) + (/google/i.test(v.name) ? 20 : 0));
      return s(b) - s(a);
    });
}

function populateVoiceDropdown() {
  const sel = document.getElementById('selectVoice');
  if (!sel) return;
  const list = getRankedVietnameseVoices();
  sel.innerHTML = '<option value="">Tự động chọn giọng tự nhiên nhất</option>' +
    list.map((v) => `<option value="${escapeHtml(v.voiceURI)}">${escapeHtml(v.name)}</option>`).join('');
  sel.value = state.voiceURI || '';
}

let liveActiveSources = [];
let liveNextPlayTime = 0;

function stopLiveAudioQueue() {
  liveActiveSources.forEach((src) => {
    try { src.stop(); } catch (e) {}
  });
  liveActiveSources = [];
  if (liveAudioCtx) {
    liveNextPlayTime = liveAudioCtx.currentTime;
  }
}

function stopAllSpeech() {
  clearTimeout(window._speakSafetyTimer);
  stopLiveAudioQueue();
  if (typeof window.speechSynthesis !== 'undefined' && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
    try { window.speechSynthesis.cancel(); } catch (e) {}
  }
  try {
    ttsAudio.pause();
    ttsAudio.onended = null;
    ttsAudio.onerror = null;
  } catch (e) {}
  if (currentAudioUrl) {
    URL.revokeObjectURL(currentAudioUrl);
    currentAudioUrl = null;
  }
  stopStoryBgm();
  isAiSpeaking = false;
}

function stopStoryBgm() {
  try {
    storyBgmAudio.pause();
    storyBgmAudio.currentTime = 0;
  } catch (e) {}
  if (currentBgmUrl) {
    URL.revokeObjectURL(currentBgmUrl);
    currentBgmUrl = null;
  }
}

async function playElevenSoundEffect(promptText, volume = 0.28) {
  const elevenKey = (state.elevenApiKey || '').trim();
  if (!elevenKey || !promptText) return false;
  try {
    const res = await fetch('https://api.elevenlabs.io/v1/sound-generation', {
      method: 'POST',
      headers: {
        'xi-api-key': elevenKey,
        'Content-Type': 'application/json',
        'Accept': 'audio/mpeg'
      },
      body: JSON.stringify({
        text: promptText,
        duration_seconds: 8,
        prompt_influence: 0.4
      })
    });
    if (!res.ok) return false;
    const blob = await res.blob();
    stopStoryBgm();
    currentBgmUrl = URL.createObjectURL(blob);
    storyBgmAudio.src = currentBgmUrl;
    storyBgmAudio.volume = volume;
    await storyBgmAudio.play();
    return true;
  } catch (e) {
    return false;
  }
}

function speakWithBrowser(clean) {
  if (typeof window.speechSynthesis === 'undefined') {
    isAiSpeaking = false;
    setVisualMode(isMicActive ? 'listening' : 'idle');
    return;
  }
  const voices = getRankedVietnameseVoices();
  const voice = (state.voiceURI && window.speechSynthesis.getVoices().find((v) => v.voiceURI === state.voiceURI)) || voices[0] || null;

  isAiSpeaking = true;
  lastAiSpokeText = clean;
  pauseRecognitionForSpeech();
  setVisualMode('speaking');

  const u = new SpeechSynthesisUtterance(clean);
  u.lang = voice ? voice.lang : 'vi-VN';
  if (voice) u.voice = voice;
  u.rate = Number(state.voiceRate) || 0.96;
  u.pitch = Number(state.voicePitch) || 1.03;

  let finished = false;
  const finishSpeak = () => {
    if (finished) return;
    finished = true;
    clearTimeout(window._speakSafetyTimer);
    stopStoryBgm();
    isAiSpeaking = false;
    setVisualMode(isMicActive ? 'listening' : 'idle');
    resumeRecognitionAfterSpeech(480);
  };
  u.onend = finishSpeak;
  u.onerror = finishSpeak;
  clearTimeout(window._speakSafetyTimer);
  window._speakSafetyTimer = setTimeout(finishSpeak, Math.max(4000, clean.length * 95));
  setTimeout(() => {
    try { window.speechSynthesis.speak(u); } catch (e) { finishSpeak(); }
  }, isIOS ? 80 : 0);
}

async function speakText(text, opts = {}) {
  try {
    const clean = text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/[\u{1F300}-\u{1FAFF}]/gu, '').trim();
    if (!clean) return;
    stopAllSpeech();

    lastAiSpokeText = clean;
    pauseRecognitionForSpeech();

    if (opts.sfxPrompt) {
      playElevenSoundEffect(opts.sfxPrompt, 0.28);
    }

    const elevenKey = (state.elevenApiKey || '').trim();
    if (elevenKey) {
      const voiceId = (state.elevenVoiceId || 'EXAVITQu4vr4xnSDxMaL').trim();
      const modelId = state.elevenModel || 'eleven_multilingual_v2';
      isAiSpeaking = true;
      setVisualMode('speaking');

      try {
        const callElevenTts = (vId) => fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(vId)}`, {
          method: 'POST',
          headers: {
            'xi-api-key': elevenKey,
            'Content-Type': 'application/json',
            'Accept': 'audio/mpeg'
          },
          body: JSON.stringify({
            text: clean,
            model_id: modelId,
            voice_settings: opts.expressive
              ? (modelId === 'eleven_multilingual_v2'
                  ? { stability: 0.35, similarity_boost: 0.78, style: 0.45, use_speaker_boost: true }
                  : { stability: 0.35, similarity_boost: 0.78 })
              : { stability: 0.5, similarity_boost: 0.75 }
          })
        });

        let res = await callElevenTts(voiceId);
        if (!res.ok && (res.status === 400 || res.status === 404 || res.status === 422)) {
          try {
            const vRes = await fetch('https://api.elevenlabs.io/v1/voices', {
              headers: { 'xi-api-key': elevenKey }
            });
            if (vRes.ok) {
              const vData = await vRes.json();
              const firstVoice = vData && Array.isArray(vData.voices) && vData.voices[0];
              if (firstVoice && firstVoice.voice_id && firstVoice.voice_id !== voiceId) {
                res = await callElevenTts(firstVoice.voice_id);
              }
            }
          } catch (e) {}
        }

        if (res.ok) {
          const blob = await res.blob();
          currentAudioUrl = URL.createObjectURL(blob);
          ttsAudio.src = currentAudioUrl;

          let finished = false;
          const finishAudio = () => {
            if (finished) return;
            finished = true;
            clearTimeout(window._speakSafetyTimer);
            if (currentAudioUrl) {
              URL.revokeObjectURL(currentAudioUrl);
              currentAudioUrl = null;
            }
            stopStoryBgm();
            isAiSpeaking = false;
            setVisualMode(isMicActive ? 'listening' : 'idle');
            resumeRecognitionAfterSpeech(480);
          };
          ttsAudio.onended = finishAudio;
          ttsAudio.onerror = finishAudio;
          clearTimeout(window._speakSafetyTimer);
          window._speakSafetyTimer = setTimeout(finishAudio, Math.max(8000, clean.length * 120));
          await ttsAudio.play();
          return;
        }
        let elevenDetail = '';
        try {
          const errData = await res.json();
          const d = errData && errData.detail;
          elevenDetail = typeof d === 'string' ? d : (d && (d.message || d.status)) || '';
        } catch (e) {}
        showToast(elevenDetail ? `ElevenLabs (${res.status}): ${elevenDetail.slice(0, 70)}` : `ElevenLabs lỗi (${res.status}), chuyển sang giọng máy.`);
      } catch (e) {
        showToast('Không phát được ElevenLabs, chuyển sang giọng máy.');
      }
    }

    speakWithBrowser(clean);
  } catch (e) {
    isAiSpeaking = false;
  }
}


function commitInterimFallback() {
  clearTimeout(interimCommitTimer);
  const pending = lastInterimText.trim();
  if (!pending || isAiSpeaking || isProcessingReply || isLikelyAiEcho(pending)) return;
  lastInterimText = '';
  lastCommittedInterim = pending;
  lastCommittedAt = Date.now();
  const el = document.getElementById('interimTranscript');
  if (el) el.textContent = '';
  if (recognition) {
    try { recognition.stop(); } catch (e) {}
  }
  handleSpokenInput(pending);
}

async function startMicAndSpeech() {
  if (!isIOS && typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      micVisualizerStream = stream;
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        const ctx = new Ctx();
        const src = ctx.createMediaStreamSource(stream);
        audioAnalyser = ctx.createAnalyser();
        audioAnalyser.fftSize = 64;
        freqData = new Uint8Array(audioAnalyser.frequencyBinCount);
        src.connect(audioAnalyser);
      }
    } catch (e) {}
  }

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    setVisualMode('idle', 'Trình duyệt không hỗ trợ SpeechRecognition');
    return;
  }
  if (!recognition) {
    recognition = new SpeechRec();
    recognition.lang = 'vi-VN';
    recognition.continuous = !isIOS;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      if (isAiSpeaking || isProcessingReply) {
        clearTimeout(interimCommitTimer);
        lastInterimText = '';
        return;
      }
      consecutiveSpeechErrors = 0;
      let interim = '';
      let finalStr = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i];
        if (r.isFinal) finalStr += r[0].transcript + ' ';
        else interim += r[0].transcript;
      }
      const el = document.getElementById('interimTranscript');
      if (finalStr.trim()) {
        const cleanFinal = finalStr.trim();
        clearTimeout(interimCommitTimer);
        lastInterimText = '';
        if (el) el.textContent = '';
        if (
          lastCommittedInterim &&
          cleanFinal.toLowerCase() === lastCommittedInterim.toLowerCase() &&
          Date.now() - lastCommittedAt < 3000
        ) {
          lastCommittedInterim = '';
          return;
        }
        if (isLikelyAiEcho(cleanFinal)) return;
        handleSpokenInput(cleanFinal);
        return;
      }
      lastInterimText = interim;
      if (el) el.textContent = interim ? `"${interim}"` : '';
      clearTimeout(interimCommitTimer);
      if (interim.trim()) {
        interimCommitTimer = setTimeout(commitInterimFallback, 1300);
      }
    };
    recognition.onerror = (err) => {
      const code = err && err.error ? err.error : '';
      if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
        isMicActive = false;
        setVisualMode('idle', 'Chạm vào đây để cấp quyền micro');
        return;
      }
      consecutiveSpeechErrors += 1;
      if (isIOS && consecutiveSpeechErrors >= 3) {
        isMicActive = false;
        setVisualMode('idle', `Chạm vào đây để bật lại micro gọi "${state.aiName}"`);
      }
    };
    recognition.onend = () => {
      if (lastInterimText.trim() && !isAiSpeaking && !isProcessingReply) {
        commitInterimFallback();
      }
      if (isMicActive && !isAiSpeaking && !isProcessingReply) {
        setTimeout(() => {
          if (isMicActive && !isAiSpeaking && !isProcessingReply) {
            try { recognition.start(); } catch (e) {
              isMicActive = false;
              setVisualMode('idle', `Chạm vào đây để bật micro gọi "${state.aiName}"`);
            }
          }
        }, 220);
      }
    };
  }
  try {
    recognition.start();
    isMicActive = true;
    setVisualMode('listening');
  } catch (e) {
    setVisualMode('idle', `Chạm để bật micro gọi "${state.aiName}"`);
  }
}


// Tự động mở khóa âm thanh ở lần chạm đầu tiên trên iOS Safari / Chrome
['pointerdown', 'touchstart'].forEach((evtName) => {
  document.addEventListener(evtName, () => {
    if (!isAudioUnlocked || (liveAudioCtx && liveAudioCtx.state !== 'running')) {
      unlockAudioPlayback();
    }
  }, { passive: true });
});
