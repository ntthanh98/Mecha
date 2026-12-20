// @version v2026.12.21-header-pro | @updated 2026-12-21 00:08+07
// Cấu hình mặc định, trạng thái toàn cục và hàm tiện ích

const STORAGE_KEY = 'an_jarvis_companion_v1';

const DEFAULT_STATE = {
  aiName: 'An',
  userName: 'Bạn',
  personality: 'warm',
  groqApiKey: '',
  groqModel: 'llama-3.3-70b-versatile',
  geminiApiKey: '',
  geminiModel: 'gemini-3.8-flash',
  liveReadLookup: true,
  youtubeMusicEnabled: true,
  lyricsEnabled: true,
  youtubeApiKey: '',
  weatherApiKey: '',
  defaultCity: 'Hanoi',
  voiceURI: '',
  voiceRate: 0.96,
  voicePitch: 1.03,
  ttsProvider: 'auto',
  sttProvider: 'auto',
  sttSilenceMs: 2100,
  whisperModel: 'whisper-large-v3-turbo',
  edgeTtsUrl: '/api/edge-tts',
  edgeTtsVoice: 'vi-VN-HoaiMyNeural',
  azureSpeechKey: '',
  azureSpeechRegion: 'southeastasia',
  azureSpeechVoice: 'vi-VN-HoaiMyNeural',
  googleTtsKey: '',
  googleTtsVoice: 'vi-VN-Neural2-A',
  elevenApiKey: '',
  elevenVoiceId: 'EXAVITQu4vr4xnSDxMaL',
  elevenModel: 'eleven_flash_v2_5',
  elevenAutoSwitchVoice: true,
  elevenVoiceStoryId: '',
  elevenVoiceComfortId: '',
  elevenVoicesCache: [],
  supabaseUrl: '',
  supabaseKey: '',
  syncId: '',
  lastSyncAt: '',
  habits: [],
  learnings: [],
  logs: [],
  messages: [],
  storyIndex: 0,
  jokeIndex: 0,
  reader: { title: '', text: '', url: '', nextUrl: '', chunkIndex: 0, sleepMinutes: 0 },
  readerLibrary: [],
  readerRate: 1.0,
  readerAmbient: 'off',
  bargainStyle: 'friendly',
  headerLayout: 'compact',
  musicTaste: { likedSongs: [], dislikedSongs: [], likedArtists: [], recentPlayed: [] }
};

const PERSONALITY_LABELS = {
  warm: 'Ấm áp & Sâu sắc',
  playful: 'Vui tính & Lầy lội',
  gentle: 'Nhẹ nhàng & Tinh tế'
};

const STORIES = [
  'Có một quán cà phê nhỏ ở góc phố chỉ mở lúc 11 giờ đêm. Chủ quán không bán theo thực đơn, mà hỏi khách hôm nay lòng bạn nặng cỡ nào, rồi pha một tách trà hoa cúc ấm.',
  'Trong tiệm sửa đồng hồ cũ, đồng hồ đeo tay bảo đồng hồ treo tường: Mỗi lần tôi chỉ bước đúng một giây thôi, đâu có bước cả một năm cùng lúc nên chẳng bao giờ mệt.'
];

const JOKES = [
  'Tại sao con cá không bao giờ chơi bài? Vì nó sợ bị câu đó!',
  'Cái gì càng rửa càng bẩn? Là nước đó! Nghỉ tay hít thở sâu một chút nhé.'
];

let state = loadState();
let isConversationAwake = false;
let manualMicMode = false;
let isAiSpeaking = false;
let isMicActive = false;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let recognition = null;
let awakeTimer = null;
let interimCommitTimer = null;
let lastInterimText = '';
let consecutiveSpeechErrors = 0;
let lastCommittedInterim = '';
let lastCommittedAt = 0;
let lastHandledText = '';
let lastHandledAt = 0;
let isProcessingReply = false;
let lastRecPausedAt = 0;
let isWhisperRecording = false;
let isWhisperTranscribing = false;
let pendingMusicSuggestion = null;
let rejectedMusicSuggestions = [];
let pendingStorySuggestion = null;
let rejectedStorySuggestions = [];
let isBargainMode = false;
let bargainContext = [];
let pendingImageAttachment = null;
let userTurnCountSinceMemory = 0;
const ttsAudio = new Audio();

let currentGeo = null;
let currentWeather = null;
let voiceEnergy = 0.08;
let targetEnergy = 0.08;
let currentVisualMode = 'idle';
let waveActivity = 0;
let isChatExpanded = false;
let currentOrbRgb = { r: 100, g: 116, b: 139 };
let targetOrbRgb = { r: 100, g: 116, b: 139 };
let orbSpeedMult = 1;
const VISUAL_PALETTES = {
  idle:      { r: 100, g: 116, b: 139, speed: 0.7 },
  listening: { r: 34,  g: 211, b: 238, speed: 1.0 },
  thinking:  { r: 192, g: 132, b: 252, speed: 1.85 },
  speaking:  { r: 45,  g: 212, b: 191, speed: 1.35 },
  error:     { r: 248, g: 113, b: 113, speed: 1.1 }
};
let audioAnalyser = null;
let freqData = null;
let animFrameId = null;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const merged = { ...DEFAULT_STATE, ...JSON.parse(raw) };
      if (!merged.elevenModel || merged.elevenModel === 'eleven_multilingual_v2') {
        merged.elevenModel = 'eleven_flash_v2_5';
      }
      return merged;
    }
  } catch (e) {}
  return { ...DEFAULT_STATE };
}

function saveState() {
  try {
    if (Array.isArray(state.messages) && state.messages.length > 60) {
      state.messages = state.messages.slice(-60);
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (!window._isApplyingCloudSync && typeof scheduleCloudPush === 'function') {
      scheduleCloudPush();
    }
  } catch (e) {}
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripViTones(str) {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
}

function getTimeGreeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 11) return 'Chào buổi sáng';
  if (h >= 11 && h < 14) return 'Chào buổi trưa';
  if (h >= 14 && h < 18) return 'Chào buổi chiều';
  return 'Chào buổi tối';
}

let toastTimer = null;
function showToast(msg) {
  const box = document.getElementById('toastBox');
  const txt = document.getElementById('toastText');
  if (!box || !txt) return;
  txt.textContent = msg;
  box.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.add('hidden'), 3000);
}

