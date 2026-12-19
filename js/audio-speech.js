// @version v2026.12.20-audit2 | @updated 2026-12-20 02:03+07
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
  if (typeof isReaderPlaying !== 'undefined' && isReaderPlaying) {
    isReaderPlaying = false;
    if (typeof updateReaderUi === 'function') updateReaderUi();
  }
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

function speakWithBrowser(clean, opts = {}) {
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
    if (typeof opts.onComplete === 'function') {
      opts.onComplete();
    } else {
      resumeRecognitionAfterSpeech(480);
    }
  };
  u.onend = finishSpeak;
  u.onerror = finishSpeak;
  clearTimeout(window._speakSafetyTimer);
  window._speakSafetyTimer = setTimeout(finishSpeak, Math.max(4000, clean.length * 95));
  setTimeout(() => {
    try { window.speechSynthesis.speak(u); } catch (e) { finishSpeak(); }
  }, isIOS ? 80 : 0);
}


function resolveElevenVoiceForContext(opts = {}) {
  const mainId = (state.elevenVoiceId || 'EXAVITQu4vr4xnSDxMaL').trim();
  if (state.elevenAutoSwitchVoice === false) return mainId;
  const ctx = opts.voiceContext || (opts.expressive ? 'story' : 'main');
  if (ctx === 'story' && (state.elevenVoiceStoryId || '').trim()) {
    return state.elevenVoiceStoryId.trim();
  }
  if (ctx === 'comfort' && (state.elevenVoiceComfortId || '').trim()) {
    return state.elevenVoiceComfortId.trim();
  }
  return mainId;
}

function populateElevenVoiceDropdowns() {
  const cache = Array.isArray(state.elevenVoicesCache) ? state.elevenVoicesCache : [];
  const fill = (id, emptyLabel, currentVal) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const opts = [`<option value="">${escapeHtml(emptyLabel)}</option>`];
    let matched = !currentVal;
    cache.forEach((v) => {
      if (!v || !v.id) return;
      if (v.id === currentVal) matched = true;
      const desc = v.label ? ` (${v.label})` : '';
      opts.push(`<option value="${escapeHtml(v.id)}">${escapeHtml((v.name || v.id) + desc)}</option>`);
    });
    if (currentVal && !matched) {
      opts.push(`<option value="${escapeHtml(currentVal)}">Đang dùng: ${escapeHtml(currentVal)}</option>`);
    }
    sel.innerHTML = opts.join('');
    sel.value = currentVal || '';
  };
  fill('selectElevenVoiceMain', 'Giọng chính: dùng ô Voice ID ở trên', (state.elevenVoiceId || '').trim());
  fill('selectElevenVoiceStory', 'Kể chuyện: dùng lại giọng chính', (state.elevenVoiceStoryId || '').trim());
  fill('selectElevenVoiceComfort', 'Tâm sự / Vui vẻ: dùng lại giọng chính', (state.elevenVoiceComfortId || '').trim());
}

async function fetchElevenLabsVoices(keyOverride = '') {
  const key = (keyOverride || state.elevenApiKey || '').trim();
  const statusEl = document.getElementById('elevenVoicesStatus');
  if (!key) {
    if (statusEl) statusEl.textContent = 'Hãy nhập ElevenLabs API Key trước khi tải danh sách giọng.';
    showToast('Chưa có ElevenLabs API Key.');
    return [];
  }
  if (statusEl) statusEl.textContent = 'Đang tải danh sách giọng từ ElevenLabs...';
  try {
    const res = await fetch('https://api.elevenlabs.io/v1/voices', {
      headers: { 'xi-api-key': key }
    });
    if (!res.ok) {
      const msg = `Không tải được danh sách giọng (${res.status}). Hãy bật quyền Voices: Read cho API Key.`;
      if (statusEl) statusEl.textContent = msg;
      showToast(msg);
      return [];
    }
    const data = await res.json();
    const list = (data && Array.isArray(data.voices) ? data.voices : []).map((v) => {
      const labels = v.labels || {};
      const cat = String(v.category || '').toLowerCase();
      const tierTag = cat === 'premade' ? 'Free API' : (cat === 'cloned' || cat === 'generated' ? 'Của bạn' : 'Library · Pro');
      const meta = [tierTag, labels.gender, labels.accent || labels.language].filter(Boolean).slice(0, 2).join(' · ');
      return { id: v.voice_id, name: v.name || v.voice_id, label: meta, category: cat };
    });
    state.elevenVoicesCache = list;
    saveState();
    populateElevenVoiceDropdowns();
    if (statusEl) {
      statusEl.textContent = list.length > 0
        ? `Đã tải ${list.length} giọng. Chọn giọng cho từng ngữ cảnh và bấm "Nghe" để thử.`
        : 'Tài khoản chưa có giọng nào. Hãy thêm giọng trong My Voices trên ElevenLabs.';
    }
    return list;
  } catch (e) {
    if (statusEl) statusEl.textContent = 'Lỗi kết nối khi tải danh sách giọng ElevenLabs.';
    return [];
  }
}

async function previewElevenVoice(voiceId) {
  const id = (voiceId || state.elevenVoiceId || '').trim();
  if (!id) {
    showToast('Chưa có Voice ID để nghe thử.');
    return;
  }
  const inpKey = document.getElementById('inputElevenKey');
  const prevKey = state.elevenApiKey;
  if (inpKey && inpKey.value.trim()) state.elevenApiKey = inpKey.value.trim();
  const selModel = document.getElementById('selectElevenModel');
  const prevModel = state.elevenModel;
  if (selModel && selModel.value) state.elevenModel = selModel.value;
  try {
    await speakText(`Chào bạn, mình là ${state.aiName}. Mình đang đọc thử giọng tiếng Việt cho bạn nghe nhé.`, {
      voiceIdOverride: id
    });
  } finally {
    state.elevenApiKey = prevKey;
    state.elevenModel = prevModel;
  }
}


async function playAudioBlobWithLifecycle(blob, clean, opts = {}) {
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
    if (typeof opts.onComplete === 'function') {
      opts.onComplete();
    } else {
      resumeRecognitionAfterSpeech(480);
    }
  };
  ttsAudio.onended = finishAudio;
  ttsAudio.onerror = finishAudio;
  clearTimeout(window._speakSafetyTimer);
  window._speakSafetyTimer = setTimeout(finishAudio, Math.max(12000, clean.length * 165));
  try {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator && typeof MediaMetadata === 'function') {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: opts.expressive ? 'Đang kể chuyện' : `${state.aiName} đang trả lời`,
        artist: state.aiName || 'An AI',
        album: 'Trợ lý giọng nói'
      });
      navigator.mediaSession.setActionHandler('play', () => { ttsAudio.play().catch(() => {}); });
      navigator.mediaSession.setActionHandler('pause', () => { ttsAudio.pause(); });
      navigator.mediaSession.setActionHandler('stop', () => { stopAllSpeech(); });
    }
  } catch (e) {}
  await ttsAudio.play();
}

async function speakWithEdgeProxy(clean, opts = {}) {
  const url = (state.edgeTtsUrl || '').trim();
  if (!url) return false;
  const voice = (state.edgeTtsVoice || state.azureSpeechVoice || 'vi-VN-HoaiMyNeural').trim();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: clean, voice })
    });
    if (!res.ok) return false;
    const blob = await res.blob();
    if (!blob || blob.size === 0) return false;
    await playAudioBlobWithLifecycle(blob, clean, opts);
    return true;
  } catch (e) {
    return false;
  }
}

async function speakWithAzureSpeech(clean, opts = {}) {
  const key = (state.azureSpeechKey || '').trim();
  const region = (state.azureSpeechRegion || 'southeastasia').trim();
  if (!key || !region) return false;
  const voice = (state.azureSpeechVoice || 'vi-VN-HoaiMyNeural').trim();
  const safeText = clean.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const ssml = `<speak version='1.0' xml:lang='vi-VN'><voice name='${voice}'>${safeText}</voice></speak>`;
  try {
    const res = await fetch(`https://${encodeURIComponent(region)}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': key,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3'
      },
      body: ssml
    });
    if (!res.ok) {
      showToast(`Azure TTS lỗi (${res.status}), đang chuyển giọng dự phòng.`);
      return false;
    }
    const blob = await res.blob();
    await playAudioBlobWithLifecycle(blob, clean, opts);
    return true;
  } catch (e) {
    return false;
  }
}

async function speakWithGoogleCloudTts(clean, opts = {}) {
  const key = (state.googleTtsKey || '').trim();
  if (!key) return false;
  const voiceName = (state.googleTtsVoice || 'vi-VN-Neural2-A').trim();
  try {
    const res = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input: { text: clean },
        voice: { languageCode: 'vi-VN', name: voiceName },
        audioConfig: { audioEncoding: 'MP3', speakingRate: Number(state.voiceRate) || 0.98 }
      })
    });
    if (!res.ok) {
      showToast(`Google TTS lỗi (${res.status}), đang chuyển giọng dự phòng.`);
      return false;
    }
    const data = await res.json();
    if (!data || !data.audioContent) return false;
    const bin = atob(data.audioContent);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: 'audio/mpeg' });
    await playAudioBlobWithLifecycle(blob, clean, opts);
    return true;
  } catch (e) {
    return false;
  }
}

async function speakText(text, opts = {}) {
  try {
    const clean = text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/[\u{1F300}-\u{1FAFF}]/gu, '').trim();
    if (!clean) return;
    stopAllSpeech();

    lastAiSpokeText = clean;
    pauseRecognitionForSpeech();

    if (opts.sfxPrompt) {
      playElevenSoundEffect(opts.sfxPrompt, typeof opts.sfxVolume === 'number' ? opts.sfxVolume : 0.28);
    }

    const provider = opts.voiceIdOverride ? 'elevenlabs' : (state.ttsProvider || 'auto');
    const tryOrder = provider === 'auto'
      ? ['edge', 'azure', 'google', 'elevenlabs']
      : (provider === 'browser' ? [] : [provider]);

    if (tryOrder.length > 0) {
      isAiSpeaking = true;
      setVisualMode('speaking');
    }

    for (const pName of tryOrder) {
      if (pName === 'edge' && (state.edgeTtsUrl || '').trim()) {
        if (await speakWithEdgeProxy(clean, opts)) return;
      } else if (pName === 'azure' && (state.azureSpeechKey || '').trim()) {
        if (await speakWithAzureSpeech(clean, opts)) return;
      } else if (pName === 'google' && (state.googleTtsKey || '').trim()) {
        if (await speakWithGoogleCloudTts(clean, opts)) return;
      } else if (pName === 'elevenlabs' && (state.elevenApiKey || '').trim()) {
        const elevenOk = await (async () => {
      const voiceId = (opts.voiceIdOverride || resolveElevenVoiceForContext(opts)).trim();
      const modelId = (!state.elevenModel || state.elevenModel === 'eleven_multilingual_v2')
        ? 'eleven_flash_v2_5'
        : state.elevenModel;
      try {
        const supportsLangCode = modelId === 'eleven_flash_v2_5' || modelId === 'eleven_turbo_v2_5' || modelId === 'eleven_v3' || modelId === 'eleven_v4';
        const callElevenTts = (vId, useLang = supportsLangCode) => {
          const payload = {
            text: clean,
            model_id: modelId,
            voice_settings: opts.expressive
              ? (modelId === 'eleven_v3' || modelId === 'eleven_v4'
                  ? { stability: 0.38, similarity_boost: 0.80, style: 0.40, use_speaker_boost: true }
                  : { stability: 0.38, similarity_boost: 0.80 })
              : { stability: 0.45, similarity_boost: 0.78 }
          };
          if (useLang) payload.language_code = 'vi';
          return fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(vId)}`, {
            method: 'POST',
            headers: {
              'xi-api-key': elevenKey,
              'Content-Type': 'application/json',
              'Accept': 'audio/mpeg'
            },
            body: JSON.stringify(payload)
          });
        };

        let res = await callElevenTts(voiceId, supportsLangCode);
        if (!res.ok && supportsLangCode && (res.status === 400 || res.status === 422)) {
          res = await callElevenTts(voiceId, false);
        }
        if (!res.ok && (res.status === 400 || res.status === 402 || res.status === 404 || res.status === 422)) {
          try {
            const vRes = await fetch('https://api.elevenlabs.io/v1/voices', {
              headers: { 'xi-api-key': elevenKey }
            });
            if (vRes.ok) {
              const vData = await vRes.json();
              const voicesArr = (vData && Array.isArray(vData.voices)) ? vData.voices : [];
              const firstVoice = voicesArr.find((v) => v && v.category === 'premade') || voicesArr[0];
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
          window._speakSafetyTimer = setTimeout(finishAudio, Math.max(12000, clean.length * 165));
          try {
            if (typeof navigator !== 'undefined' && 'mediaSession' in navigator && typeof MediaMetadata === 'function') {
              navigator.mediaSession.metadata = new MediaMetadata({
                title: opts.expressive ? 'Đang kể chuyện' : `${state.aiName} đang trả lời`,
                artist: state.aiName || 'An AI',
                album: 'Trợ lý giọng nói'
              });
              navigator.mediaSession.setActionHandler('play', () => { ttsAudio.play().catch(() => {}); });
              navigator.mediaSession.setActionHandler('pause', () => { ttsAudio.pause(); });
              navigator.mediaSession.setActionHandler('stop', () => { stopAllSpeech(); });
            }
          } catch (e) {}
          await ttsAudio.play();
          return true;
        }
        let elevenDetail = '';
        try {
          const errData = await res.json();
          const d = errData && errData.detail;
          elevenDetail = typeof d === 'string' ? d : (d && (d.message || d.status)) || '';
        } catch (e) {}
        showToast(elevenDetail ? `ElevenLabs (${res.status}): ${elevenDetail.slice(0, 70)}` : `ElevenLabs lỗi (${res.status}), chuyển sang giọng máy.`);
        return false;
      } catch (e) {
        showToast('Không phát được ElevenLabs, chuyển sang giọng máy.');
        return false;
      }
        })();
        if (elevenOk) return;
      }
    }

    speakWithBrowser(clean, opts);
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
