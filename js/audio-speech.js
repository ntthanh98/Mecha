// @version v2026.12.20-story-studio | @updated 2026-12-20 15:23+07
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
let micVisualizerCtx = null;
let whisperMediaRecorder = null;
let whisperStream = null;
let whisperChunks = [];
let whisperVadTimer = null;
let whisperMaxTimer = null;
let whisperVadCtx = null;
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
    if (isMicActive && !isAiSpeaking && !isProcessingReply && !isWhisperRecording && !isWhisperTranscribing && recognition) {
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

function getAiNameAliases() {
  const aiPlain = stripViTones((state && state.aiName) || 'an').trim();
  const aliases = new Set([aiPlain]);
  if (aiPlain === 'an') {
    ['anh', 'an', 'en', 'a n'].forEach((a) => aliases.add(a));
  } else if (aiPlain === 'cam') {
    ['cam', 'kam', 'cám', 'căm', 'cằm', 'ca m'].forEach((a) => aliases.add(stripViTones(a)));
  }
  return Array.from(aliases).filter(Boolean);
}

function isCallingAiName(text) {
  const lower = String(text || '').toLowerCase().trim();
  const plain = stripViTones(lower).replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!plain) return false;
  const aiLower = ((state && state.aiName) || 'An').toLowerCase().trim();
  const aiPlain = stripViTones(aiLower);
  const aliases = getAiNameAliases();
  if (lower === aiLower || lower.startsWith(`${aiLower} `)) return true;
  if (plain === aiPlain || plain.startsWith(`${aiPlain} `)) return true;
  for (const a of aliases) {
    if (
      plain === a ||
      plain.includes(`${a} oi`) ||
      plain.includes(`chao ${a}`) ||
      plain.includes(`nay ${a}`) ||
      plain.includes(`alo ${a}`) ||
      plain.includes(`hey ${a}`)
    ) return true;
  }
  return false;
}

function normalizeVietnameseTranscript(text) {
  let out = String(text || '').replace(/\s+/g, ' ').trim();
  if (!out) return '';
  const aiName = ((state && state.aiName) || 'An').trim();
  const aiPlain = stripViTones(aiName);
  if (aiPlain === 'cam') {
    out = out.replace(/^(cám|căm|cằm|kam|ca m)(\s+ơi\b|\s*[,.!?]|\s+)/i, `${aiName}$2`);
  } else if (aiPlain === 'an') {
    out = out.replace(/^(ăn|en|a n)(\s+ơi\b|\s*[,.!?]|\s+)/i, `${aiName}$2`);
  }
  return out;
}

function getInterimCommitDelay(text) {
  const base = Math.min(3500, Math.max(1400, Number((state && state.sttSilenceMs) || 2100)));
  const clean = String(text || '').trim();
  if (!clean) return base;
  if (/[.!?]$/.test(clean)) return Math.max(1350, base - 350);
  const words = clean.split(/\s+/).length;
  if (words <= 2) return Math.min(3500, base + 250);
  if (words >= 9) return Math.max(1500, base - 200);
  return base;
}

function pickBestSpeechAlternative(result) {
  if (!result || !result.length) return { transcript: '', confidence: 0 };
  let best = null;
  let bestScore = -1;
  for (let j = 0; j < result.length; j++) {
    const alt = result[j];
    const t = alt && alt.transcript ? String(alt.transcript).trim() : '';
    if (!t) continue;
    const conf = typeof alt.confidence === 'number' ? alt.confidence : 0;
    const hasWake = isCallingAiName(t);
    // Filter very low-confidence noise when multiple alternatives exist or no wake word
    if (conf > 0 && conf < 0.25 && !hasWake && result.length > 1) continue;
    let score = (conf > 0 ? conf * 100 : 60) - j * 4 + (hasWake ? 28 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = { transcript: t, confidence: conf };
    }
  }
  if (!best && result[0] && result[0].transcript) {
    return { transcript: String(result[0].transcript).trim(), confidence: Number(result[0].confidence) || 0 };
  }
  return best || { transcript: '', confidence: 0 };
}

function isWhisperHallucination(text) {
  const clean = String(text || '').trim();
  if (!clean || !/[\p{L}\p{N}]/u.test(clean)) return true;
  const low = clean.toLowerCase();
  const junkPatterns = [
    'cảm ơn các bạn đã theo dõi',
    'cảm ơn đã xem video',
    'hãy subscribe cho kênh',
    'đăng ký kênh',
    'subtitles by',
    'thank you for watching',
    'thanks for watching',
    'amara.org',
    'mbc 뉴스'
  ];
  return junkPatterns.some((p) => low.includes(p)) && clean.length < 70;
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
  const pendingRaw = lastInterimText.trim();
  const pending = normalizeVietnameseTranscript(pendingRaw);
  if (!pending || isAiSpeaking || isProcessingReply || isWhisperRecording || isLikelyAiEcho(pending)) return;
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

function updateWhisperButtonUi() {
  const btn = document.getElementById('btnWhisperMic');
  if (!btn) return;
  if (isWhisperRecording) {
    btn.className = 'p-2 rounded-full border border-rose-400/80 bg-rose-500/30 text-rose-100 animate-pulse transition shrink-0';
    btn.title = 'Đang ghi âm Groq Whisper — chạm để gửi ngay';
  } else if (isWhisperTranscribing) {
    btn.className = 'p-2 rounded-full border border-amber-400/70 bg-amber-500/20 text-amber-200 transition shrink-0';
    btn.title = 'Đang nhận diện giọng nói...';
  } else {
    btn.className = 'p-2 rounded-full border border-emerald-500/25 bg-slate-900/70 text-emerald-300/80 hover:text-emerald-200 hover:border-emerald-400/60 transition shrink-0';
    btn.title = 'Ghi âm bằng Groq Whisper (chuẩn tiếng Việt)';
  }
}

function getBestAudioMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  for (const m of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch (e) {}
  }
  return '';
}

function cleanupWhisperResources() {
  clearInterval(whisperVadTimer);
  clearTimeout(whisperMaxTimer);
  whisperVadTimer = null;
  whisperMaxTimer = null;
  if (whisperVadCtx) {
    try { whisperVadCtx.close(); } catch (e) {}
    whisperVadCtx = null;
  }
  if (whisperStream) {
    try { whisperStream.getTracks().forEach((t) => t.stop()); } catch (e) {}
    whisperStream = null;
  }
  whisperMediaRecorder = null;
}

function buildWhisperPrompt() {
  const aiName = ((state && state.aiName) || 'An').trim();
  const userName = ((state && state.userName) || '').trim();
  const city = ((state && state.defaultCity) || '').trim();
  const parts = [`Hội thoại tiếng Việt với trợ lý AI tên ${aiName}`];
  if (userName && userName.toLowerCase() !== 'bạn') {
    parts.push(`người dùng tên ${userName}`);
  }
  if (city) {
    parts.push(`khu vực ${city}`);
  }
  const memItems = [];
  if (state && Array.isArray(state.learnings)) {
    state.learnings.slice(-4).forEach((item) => {
      const txt = typeof item === 'string' ? item : (item && (item.note || item.text || item.topic) || '');
      const clean = String(txt).replace(/\s+/g, ' ').trim();
      if (clean && clean.length <= 40) memItems.push(clean);
    });
  }
  if (memItems.length) {
    parts.push(`từ khóa hay dùng: ${memItems.join(', ')}`);
  }
  parts.push('giữ đúng dấu tiếng Việt.');
  return parts.join('; ').slice(0, 260);
}

async function transcribeWithGroqWhisper(blob) {
  const key = ((state && state.groqApiKey) || '').trim();
  if (!key) throw new Error('Thiếu Groq API Key');
  const mime = (blob && blob.type) || 'audio/webm';
  const ext = mime.includes('mp4') ? 'mp4' : (mime.includes('ogg') ? 'ogg' : 'webm');
  const model = (state && state.whisperModel === 'whisper-large-v3')
    ? 'whisper-large-v3'
    : 'whisper-large-v3-turbo';
  const form = new FormData();
  form.append('file', blob, `voice.${ext}`);
  form.append('model', model);
  form.append('language', 'vi');
  form.append('temperature', '0');
  form.append('response_format', 'json');
  form.append('prompt', buildWhisperPrompt());

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Groq Whisper (${res.status}): ${errText.slice(0, 120)}`);
  }
  const data = await res.json();
  return normalizeVietnameseTranscript((data && data.text) || '');
}

function stopWhisperRecording() {
  if (!isWhisperRecording) return;
  isWhisperRecording = false;
  clearInterval(whisperVadTimer);
  clearTimeout(whisperMaxTimer);
  whisperVadTimer = null;
  whisperMaxTimer = null;
  updateWhisperButtonUi();
  if (whisperMediaRecorder && whisperMediaRecorder.state !== 'inactive') {
    try { whisperMediaRecorder.stop(); } catch (e) { cleanupWhisperResources(); }
  } else {
    cleanupWhisperResources();
  }
}

async function startWhisperRecording() {
  const key = ((state && state.groqApiKey) || '').trim();
  if (!key) {
    if (typeof showToast === 'function') showToast('Hãy nhập Groq API Key trong Cài đặt → API Keys để dùng Whisper.');
    return false;
  }
  if ((state && state.sttProvider) === 'browser') {
    if (typeof showToast === 'function') showToast('Đang chọn STT "Chỉ trình duyệt". Đổi sang Tự động hoặc Groq Whisper trong Cài đặt.');
    return false;
  }
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    if (typeof showToast === 'function') showToast('Trình duyệt không hỗ trợ ghi âm MediaRecorder.');
    return false;
  }
  if (isWhisperRecording) {
    stopWhisperRecording();
    return true;
  }
  if (typeof isReaderPlaying !== 'undefined' && isReaderPlaying && typeof stopReaderPlayback === 'function') {
    stopReaderPlayback();
  }
  if (typeof stopAllSpeech === 'function') stopAllSpeech();
  pauseRecognitionForSpeech();
  setAudioSessionMode('play-and-record');

  try {
    whisperStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
  } catch (e) {
    if (typeof showToast === 'function') showToast('Không thể truy cập micro. Hãy cấp quyền micro cho trình duyệt.');
    resumeRecognitionAfterSpeech(300);
    return false;
  }

  whisperChunks = [];
  const mime = getBestAudioMimeType();
  // Speech band-pass filtering (85Hz high-pass + 7.8kHz low-pass) to cut fan/wind/rumble noise
  let streamToRecord = whisperStream;
  let vadAnalyser = null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (Ctx) {
    try {
      whisperVadCtx = new Ctx();
      if (whisperVadCtx.state === 'suspended') {
        whisperVadCtx.resume().catch(() => {});
      }
      const src = whisperVadCtx.createMediaStreamSource(whisperStream);
      const hp = whisperVadCtx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 85;
      const lp = whisperVadCtx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 7800;
      vadAnalyser = whisperVadCtx.createAnalyser();
      vadAnalyser.fftSize = 512;
      src.connect(hp);
      hp.connect(lp);
      lp.connect(vadAnalyser);
      if (typeof whisperVadCtx.createMediaStreamDestination === 'function') {
        const dest = whisperVadCtx.createMediaStreamDestination();
        lp.connect(dest);
        if (dest.stream && dest.stream.getAudioTracks().length > 0) {
          streamToRecord = dest.stream;
        }
      }
    } catch (e) {
      streamToRecord = whisperStream;
      vadAnalyser = null;
    }
  }
  try {
    whisperMediaRecorder = mime ? new MediaRecorder(streamToRecord, { mimeType: mime }) : new MediaRecorder(streamToRecord);
  } catch (e) {
    whisperMediaRecorder = new MediaRecorder(whisperStream);
  }

  whisperMediaRecorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) whisperChunks.push(ev.data);
  };

  whisperMediaRecorder.onstop = async () => {
    const chunks = whisperChunks.slice();
    const recMime = (whisperMediaRecorder && whisperMediaRecorder.mimeType) || mime || 'audio/webm';
    cleanupWhisperResources();
    const el = document.getElementById('interimTranscript');
    if (!chunks.length) {
      if (el) el.textContent = '';
      resumeRecognitionAfterSpeech(350);
      return;
    }
    const blob = new Blob(chunks, { type: recMime });
    if (blob.size < 1200) {
      if (el) el.textContent = '';
      resumeRecognitionAfterSpeech(350);
      return;
    }
    isWhisperTranscribing = true;
    updateWhisperButtonUi();
    if (el) el.textContent = 'Đang nhận diện bằng Groq Whisper...';
    try {
      const text = await transcribeWithGroqWhisper(blob);
      if (el) el.textContent = '';
      isWhisperTranscribing = false;
      updateWhisperButtonUi();
      if (!text || isWhisperHallucination(text)) {
        if (typeof showToast === 'function') showToast('Chưa nghe rõ giọng nói, bạn thử nói lại nhé.');
        resumeRecognitionAfterSpeech(350);
        return;
      }
      isConversationAwake = true;
      manualMicMode = true;
      handleSpokenInput(text);
    } catch (err) {
      isWhisperTranscribing = false;
      updateWhisperButtonUi();
      if (el) el.textContent = '';
      if (typeof showToast === 'function') showToast((err && err.message) || 'Lỗi nhận diện Groq Whisper.');
      resumeRecognitionAfterSpeech(450);
    }
  };

  isWhisperRecording = true;
  updateWhisperButtonUi();
  const el = document.getElementById('interimTranscript');
  if (el) el.textContent = 'Đang nghe (Groq Whisper)...';
  setVisualMode('listening');
  whisperMediaRecorder.start(250);

  // Adaptive Noise Floor VAD: calibrate ambient noise over first 300ms (2 ticks), then auto-stop after 1.6s silence
  if (vadAnalyser) {
    try {
      const data = new Uint8Array(vadAnalyser.fftSize);
      let hasSpoken = false;
      let lastLoudAt = Date.now();
      let calibTicks = 0;
      let calibSum = 0;
      let speechThreshold = 0.032;
      whisperVadTimer = setInterval(() => {
        if (!isWhisperRecording) return;
        vadAnalyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        if (calibTicks < 2) {
          calibSum += rms;
          calibTicks += 1;
          if (calibTicks === 2) {
            const noiseFloor = calibSum / 2;
            speechThreshold = Math.max(0.024, Math.min(0.11, noiseFloor * 2.6 + 0.014));
          }
          return;
        }
        if (rms > speechThreshold) {
          hasSpoken = true;
          lastLoudAt = Date.now();
        } else if (hasSpoken && Date.now() - lastLoudAt > 1600) {
          stopWhisperRecording();
        }
      }, 150);
    } catch (e) {}
  }

  whisperMaxTimer = setTimeout(() => {
    if (isWhisperRecording) stopWhisperRecording();
  }, 25000);
  return true;
}

function toggleWhisperRecording() {
  if (isWhisperRecording) stopWhisperRecording();
  else startWhisperRecording();
}

async function startMicAndSpeech() {
  if (!isIOS && typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    try {
      const hasLiveTrack = micVisualizerStream && micVisualizerStream.getAudioTracks().some((t) => t.readyState === 'live');
      if (!hasLiveTrack) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        micVisualizerStream = stream;
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) {
          if (!micVisualizerCtx) micVisualizerCtx = new Ctx();
          if (micVisualizerCtx.state === 'suspended') {
            micVisualizerCtx.resume().catch(() => {});
          }
          const src = micVisualizerCtx.createMediaStreamSource(stream);
          audioAnalyser = micVisualizerCtx.createAnalyser();
          audioAnalyser.fftSize = 64;
          freqData = new Uint8Array(audioAnalyser.frequencyBinCount);
          src.connect(audioAnalyser);
        }
      } else {
        setMicStreamEnabled(true);
        if (micVisualizerCtx && micVisualizerCtx.state === 'suspended') {
          micVisualizerCtx.resume().catch(() => {});
        }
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
    try { recognition.maxAlternatives = 3; } catch (e) {}
    recognition.onresult = (event) => {
      if (isAiSpeaking || isProcessingReply || isWhisperRecording || isWhisperTranscribing) {
        clearTimeout(interimCommitTimer);
        lastInterimText = '';
        return;
      }
      consecutiveSpeechErrors = 0;
      let interim = '';
      let finalStr = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i];
        const picked = pickBestSpeechAlternative(r);
        if (!picked.transcript) continue;
        if (r.isFinal) finalStr += picked.transcript + ' ';
        else interim += picked.transcript + ' ';
      }
      interim = interim.trim();
      const el = document.getElementById('interimTranscript');
      if (finalStr.trim()) {
        const cleanFinal = normalizeVietnameseTranscript(finalStr.trim());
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
      if (interim) {
        interimCommitTimer = setTimeout(commitInterimFallback, getInterimCommitDelay(interim));
      }
    };
    recognition.onerror = (err) => {
      const code = err && err.error ? err.error : '';
      if (code === 'no-speech' || code === 'aborted') {
        return;
      }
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
      if (lastInterimText.trim() && !isAiSpeaking && !isProcessingReply && !isWhisperRecording && !isWhisperTranscribing) {
        commitInterimFallback();
      }
      if (isMicActive && !isAiSpeaking && !isProcessingReply && !isWhisperRecording && !isWhisperTranscribing) {
        setTimeout(() => {
          if (isMicActive && !isAiSpeaking && !isProcessingReply && !isWhisperRecording && !isWhisperTranscribing) {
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
