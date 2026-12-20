// @version v2026.12.20-story-studio | @updated 2026-12-20 15:23+07
// Đồng bộ đám mây hai chiều qua Supabase REST API (không cần backend trung gian)
const SUPABASE_TABLE = 'an_sync_profiles';
const SUPABASE_SETUP_SQL = `create table if not exists an_sync_profiles (
  sync_id text primary key,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table an_sync_profiles enable row level security;
drop policy if exists "Allow anon sync" on an_sync_profiles;
create policy "Allow anon sync" on an_sync_profiles
  for all using (true) with check (true);
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.an_sync_profiles to anon, authenticated;`;

let cloudPushTimer = null;
let isCloudSyncBusy = false;

function getSupabaseBaseUrl() {
  return (state.supabaseUrl || '').trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
}

function buildSupabaseHeaders(extra = {}) {
  const key = (state.supabaseKey || '').trim();
  const headers = { apikey: key, ...extra };
  // New sb_publishable_ keys are not JWTs; only attach Authorization Bearer for legacy eyJ... JWT keys
  if (key.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

function isCloudSyncConfigured() {
  return Boolean(getSupabaseBaseUrl() && (state.supabaseKey || '').trim() && (state.syncId || '').trim());
}

function refreshSettingsModalInputs() {
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el && val !== undefined && val !== null) el.value = val;
  };
  setVal('inputAiName', state.aiName);
  setVal('inputUserName', state.userName);
  setVal('selectPersonality', state.personality);
}

function updateSyncStatusUi(msg, isError = false) {
  const el = document.getElementById('syncStatusText');
  if (!el) return;
  el.textContent = msg;
  el.className = isError
    ? 'text-[11px] text-rose-300 leading-snug'
    : 'text-[11px] text-cyan-300/80 leading-snug';
}

function mergeArrayByKey(localArr, remoteArr, keyFn, maxItems) {
  const map = new Map();
  (Array.isArray(remoteArr) ? remoteArr : []).forEach((item) => {
    if (!item) return;
    const k = keyFn(item);
    if (k) map.set(k, item);
  });
  (Array.isArray(localArr) ? localArr : []).forEach((item) => {
    if (!item) return;
    const k = keyFn(item);
    if (k && !map.has(k)) map.set(k, item);
  });
  const merged = Array.from(map.values());
  return typeof maxItems === 'number' ? merged.slice(-maxItems) : merged;
}

function mergeArrayNewestFirst(localArr, remoteArr, keyFn, maxItems) {
  const map = new Map();
  (Array.isArray(localArr) ? localArr : []).forEach((item) => {
    if (!item) return;
    const k = keyFn(item);
    if (k) map.set(k, item);
  });
  (Array.isArray(remoteArr) ? remoteArr : []).forEach((item) => {
    if (!item) return;
    const k = keyFn(item);
    if (k && !map.has(k)) map.set(k, item);
  });
  const merged = Array.from(map.values());
  return typeof maxItems === 'number' ? merged.slice(0, maxItems) : merged;
}

async function readSupabaseErrorDetail(res) {
  try {
    const raw = await res.text();
    if (!raw) return '';
    try {
      const parsed = JSON.parse(raw);
      return parsed.message || parsed.hint || parsed.error_description || parsed.error || raw;
    } catch {
      return raw;
    }
  } catch {
    return '';
  }
}

async function pullCloudState(silent = false) {
  if (!isCloudSyncConfigured()) return { ok: false, reason: 'not-configured' };
  const baseUrl = getSupabaseBaseUrl();
  const key = state.supabaseKey.trim();
  const syncId = state.syncId.trim();
  const url = `${baseUrl}/rest/v1/${SUPABASE_TABLE}?sync_id=eq.${encodeURIComponent(syncId)}&select=payload,updated_at`;

  const res = await fetch(url, {
    headers: buildSupabaseHeaders()
  });
  if (!res.ok) {
    const detail = await readSupabaseErrorDetail(res);
    const errText = detail
      ? `Lỗi kéo dữ liệu (${res.status}): ${detail}`
      : `Lỗi kéo dữ liệu (${res.status})`;
    if (!silent) updateSyncStatusUi(errText, true);
    return { ok: false, error: errText };
  }
  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length === 0 || !rows[0].payload) {
    return { ok: true, empty: true };
  }
  const remote = rows[0].payload;
  window._isApplyingCloudSync = true;
  try {
    state.habits = mergeArrayNewestFirst(state.habits, remote.habits, (h) => h.id || `${h.category}:${h.content}`, 80);
    state.logs = mergeArrayNewestFirst(state.logs, remote.logs, (l) => l.id || l.date, 60);
    state.learnings = mergeArrayNewestFirst(state.learnings, remote.learnings, (l) => l.id || l.title, 40);
    state.messages = mergeArrayByKey(state.messages, remote.messages, (m) => m.id || `${m.time}:${m.role}:${m.text}`, 60);
    state.messages.sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));
    if (remote.musicTaste && typeof remote.musicTaste === 'object') {
      const localMt = (state.musicTaste && typeof state.musicTaste === 'object')
        ? state.musicTaste
        : { likedSongs: [], dislikedSongs: [], likedArtists: [], recentPlayed: [] };
      const mergeStrList = (a, b, cap) => {
        const out = [];
        const seen = new Set();
        [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].forEach((x) => {
          const s = String(x || '').trim();
          const k = s.toLowerCase();
          if (s && !seen.has(k)) { seen.add(k); out.push(s); }
        });
        return out.slice(0, cap);
      };
      state.musicTaste = {
        likedSongs: mergeStrList(localMt.likedSongs, remote.musicTaste.likedSongs, 30),
        dislikedSongs: mergeStrList(localMt.dislikedSongs, remote.musicTaste.dislikedSongs, 30),
        likedArtists: mergeStrList(localMt.likedArtists, remote.musicTaste.likedArtists, 20),
        recentPlayed: mergeStrList(localMt.recentPlayed, remote.musicTaste.recentPlayed, 25)
      };
    }
    if (remote.updatedAt && (!state.lastSyncAt || remote.updatedAt > state.lastSyncAt)) {
      if (remote.aiName) state.aiName = remote.aiName;
      if (remote.userName) state.userName = remote.userName;
      if (remote.personality) state.personality = remote.personality;
    }
    state.lastSyncAt = new Date().toISOString();
    saveState();
  } finally {
    window._isApplyingCloudSync = false;
  }

  refreshSettingsModalInputs();
  if (typeof updateUiLabels === 'function') updateUiLabels();
  if (typeof renderMessages === 'function') renderMessages();
  if (typeof renderHabits === 'function') renderHabits();
  if (typeof renderLogs === 'function') renderLogs();
  if (typeof renderLearnings === 'function') renderLearnings();
  return { ok: true, empty: false };
}

async function pushCloudState(silent = false) {
  if (!isCloudSyncConfigured()) return { ok: false, reason: 'not-configured' };
  const baseUrl = getSupabaseBaseUrl();
  const key = state.supabaseKey.trim();
  const syncId = state.syncId.trim();
  const nowIso = new Date().toISOString();

  const body = {
    sync_id: syncId,
    updated_at: nowIso,
    payload: {
      aiName: state.aiName,
      userName: state.userName,
      personality: state.personality,
      habits: state.habits.slice(0, 80),
      logs: state.logs.slice(0, 60),
      learnings: (state.learnings || []).slice(0, 40),
      messages: state.messages.slice(-60),
      musicTaste: state.musicTaste || { likedSongs: [], dislikedSongs: [], likedArtists: [], recentPlayed: [] },
      updatedAt: nowIso
    }
  };

  const res = await fetch(`${baseUrl}/rest/v1/${SUPABASE_TABLE}?on_conflict=sync_id`, {
    method: 'POST',
    headers: buildSupabaseHeaders({
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal'
    }),
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const detail = await readSupabaseErrorDetail(res);
    const errText = detail
      ? `Lỗi đẩy đồng bộ (${res.status}): ${detail}`
      : `Lỗi đẩy đồng bộ (${res.status})`;
    if (!silent) updateSyncStatusUi(errText, true);
    return { ok: false, error: errText };
  }

  window._isApplyingCloudSync = true;
  try {
    state.lastSyncAt = nowIso;
    saveState();
  } finally {
    window._isApplyingCloudSync = false;
  }
  const timeLabel = new Date(nowIso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  updateSyncStatusUi(`Đã đồng bộ đám mây lúc ${timeLabel}`);
  return { ok: true };
}

async function syncNow(silent = false) {
  if (!isCloudSyncConfigured()) {
    updateSyncStatusUi('Chưa cấu hình đủ Supabase URL, Anon Key và Mã đồng bộ.');
    return;
  }
  if ((state.supabaseKey || '').trim().startsWith('sb_secret_')) {
    updateSyncStatusUi('Bạn đang dán nhầm Secret key (sb_secret_). Hãy dùng Publishable key (sb_publishable_).', true);
    return;
  }
  if (isCloudSyncBusy) return;
  isCloudSyncBusy = true;
  if (!silent) updateSyncStatusUi('Đang đồng bộ hai chiều...');
  try {
    const pullRes = await pullCloudState(silent);
    if (!pullRes.ok) return;
    const pushRes = await pushCloudState(silent);
    if (pushRes.ok && !silent) {
      showToast('Đã đồng bộ dữ liệu đám mây thành công!');
    }
  } catch (e) {
    if (!silent) updateSyncStatusUi('Không kết nối được tới Supabase.', true);
  } finally {
    isCloudSyncBusy = false;
  }
}

function scheduleCloudPush() {
  if (!isCloudSyncConfigured()) return;
  clearTimeout(cloudPushTimer);
  cloudPushTimer = setTimeout(() => {
    pushCloudState(true).catch(() => {});
  }, 1500);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && isCloudSyncConfigured()) {
    syncNow(true);
  }
});
