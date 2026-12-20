// @version v2026.12.20-music-ai | @updated 2026-12-20 14:44+07
// Giao diện hội thoại, bộ nhớ và khởi tạo ứng dụng

function createMessageNode(m) {
  const wrap = document.createElement('div');
  if (m.role === 'user') {
    wrap.className = 'flex justify-end msg-enter';
    const imgBadge = m.hasImage ? '<div class="text-[10px] text-cyan-300/90 mb-0.5">📷 Đã đính kèm ảnh</div>' : '';
    wrap.innerHTML = `<div class="max-w-[85%] bg-cyan-500/20 border border-cyan-400/35 text-cyan-50 rounded-2xl rounded-br-sm px-3.5 py-2 text-xs sm:text-sm leading-relaxed">${imgBadge}${escapeHtml(m.text)}</div>`;
  } else {
    wrap.className = 'flex justify-start msg-enter';
    const routeBadge = m.routeTag
      ? `<span class="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/25 text-[9px] font-medium text-cyan-300 align-middle">${escapeHtml(m.routeTag)}</span>`
      : '';
    wrap.innerHTML = `<div class="max-w-[88%] bg-slate-900/90 border border-cyan-500/20 text-slate-100 rounded-2xl rounded-bl-sm px-3.5 py-2 text-xs sm:text-sm leading-relaxed">${routeBadge}${escapeHtml(m.text)}${m.learnedTag ? `<div class="mt-1 text-[10px] text-amber-300">✨ Đã học: ${escapeHtml(m.learnedTag)}</div>` : ''}</div>`;
  }
  return wrap;
}

function appendMessage(m) {
  const el = document.getElementById('chatMessages');
  if (!el) return;
  if (state.messages.length === 1) el.innerHTML = '';
  el.appendChild(createMessageNode(m));
  el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
}

function renderMessages() {
  const el = document.getElementById('chatMessages');
  if (!el) return;
  if (state.messages.length === 0) {
    el.innerHTML = `<p class="text-center text-xs text-cyan-300/60 py-6">Hãy cất tiếng gọi <strong class="text-cyan-300">"${escapeHtml(state.aiName)} ơi"</strong> để bắt đầu trò chuyện.</p>`;
    return;
  }
  el.innerHTML = '';
  state.messages.forEach((m) => el.appendChild(createMessageNode(m)));
  el.scrollTop = el.scrollHeight;
}

function clearPendingImage() {
  pendingImageAttachment = null;
  const bar = document.getElementById('imagePreviewBar');
  const thumb = document.getElementById('imagePreviewThumb');
  const fileInp = document.getElementById('cameraFileInput');
  if (bar) bar.classList.add('hidden');
  if (thumb) thumb.src = '';
  if (fileInp) fileInp.value = '';
}

function compressImageFile(file, maxDim = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được file ảnh'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Định dạng ảnh không hỗ trợ'));
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w >= h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const base64Data = dataUrl.split(',')[1] || '';
        resolve({ mimeType: 'image/jpeg', base64Data, previewUrl: dataUrl, name: file.name || 'image.jpg' });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

let ytPlayer = null;
let ytApiLoadingPromise = null;
let isMusicPlaying = false;
let musicQueue = [];
let musicQueueIndex = 0;
let musicRepeatMode = 'off'; // 'off' | 'all' | 'one'
let musicProgressTimer = null;
let isMusicSeeking = false;

function getMusicTasteState() {
  if (!state.musicTaste || typeof state.musicTaste !== 'object') {
    state.musicTaste = { likedSongs: [], dislikedSongs: [], likedArtists: [], recentPlayed: [] };
  }
  const mt = state.musicTaste;
  if (!Array.isArray(mt.likedSongs)) mt.likedSongs = [];
  if (!Array.isArray(mt.dislikedSongs)) mt.dislikedSongs = [];
  if (!Array.isArray(mt.likedArtists)) mt.likedArtists = [];
  if (!Array.isArray(mt.recentPlayed)) mt.recentPlayed = [];
  return mt;
}

function recordMusicPlayed(track) {
  if (!track || !track.title) return;
  const mt = getMusicTasteState();
  const title = String(track.title).trim().slice(0, 80);
  mt.recentPlayed = [title, ...mt.recentPlayed.filter((s) => s.toLowerCase() !== title.toLowerCase())].slice(0, 25);
  saveState();
}

function recordMusicLike(track) {
  if (!track || !track.title) return false;
  const mt = getMusicTasteState();
  const title = String(track.title).trim().slice(0, 80);
  const artist = String(track.channel || '').replace(/\s*(?:Official|Topic|VEVO|Music)\s*$/i, '').trim().slice(0, 50);
  mt.likedSongs = [title, ...mt.likedSongs.filter((s) => s.toLowerCase() !== title.toLowerCase())].slice(0, 30);
  mt.dislikedSongs = mt.dislikedSongs.filter((s) => s.toLowerCase() !== title.toLowerCase());
  if (artist && artist.toLowerCase() !== 'youtube') {
    mt.likedArtists = [artist, ...mt.likedArtists.filter((s) => s.toLowerCase() !== artist.toLowerCase())].slice(0, 20);
  }
  saveState();
  return true;
}

function recordMusicDislike(songTitle) {
  const title = String(songTitle || '').trim().slice(0, 80);
  if (!title) return false;
  const mt = getMusicTasteState();
  mt.dislikedSongs = [title, ...mt.dislikedSongs.filter((s) => s.toLowerCase() !== title.toLowerCase())].slice(0, 30);
  mt.likedSongs = mt.likedSongs.filter((s) => s.toLowerCase() !== title.toLowerCase());
  saveState();
  return true;
}

let radioBuildNonce = 0;
async function enrichMusicQueueWithRadio(primaryTrack) {
  if (!primaryTrack || !primaryTrack.videoId) return;
  if (typeof suggestRelatedSongTitles !== 'function' || typeof searchYouTubeMusic !== 'function') return;
  const myNonce = ++radioBuildNonce;
  try {
    const relatedTitles = await suggestRelatedSongTitles(primaryTrack, 4);
    if (myNonce !== radioBuildNonce || !relatedTitles.length) return;
    const seenIds = new Set([primaryTrack.videoId]);
    const radioTracks = [primaryTrack];
    for (const rTitle of relatedTitles) {
      if (myNonce !== radioBuildNonce) return;
      const found = await searchYouTubeMusic(rTitle);
      if (found && found.ok && found.videoId && !seenIds.has(found.videoId)) {
        seenIds.add(found.videoId);
        radioTracks.push(found);
      }
      if (radioTracks.length >= 5) break;
    }
    if (myNonce === radioBuildNonce && radioTracks.length > 1) {
      const currentVid = musicQueue[musicQueueIndex] && musicQueue[musicQueueIndex].videoId;
      musicQueue = radioTracks;
      const newIdx = musicQueue.findIndex((t) => t.videoId === currentVid);
      musicQueueIndex = newIdx >= 0 ? newIdx : 0;
      renderMusicQueue();
    }
  } catch (e) {}
}

function formatMusicTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function stopMusicProgressTimer() {
  if (musicProgressTimer) {
    clearInterval(musicProgressTimer);
    musicProgressTimer = null;
  }
}

function startMusicProgressTimer() {
  stopMusicProgressTimer();
  musicProgressTimer = setInterval(() => {
    if (!ytPlayer || isMusicSeeking) return;
    try {
      const cur = typeof ytPlayer.getCurrentTime === 'function' ? ytPlayer.getCurrentTime() : 0;
      const dur = typeof ytPlayer.getDuration === 'function' ? ytPlayer.getDuration() : 0;
      const curEl = document.getElementById('musicCurrentTime');
      const durEl = document.getElementById('musicDuration');
      const rngEl = document.getElementById('musicProgressRange');
      if (curEl) curEl.textContent = formatMusicTime(cur);
      if (durEl && dur > 0) durEl.textContent = formatMusicTime(dur);
      if (rngEl && dur > 0) {
        rngEl.max = String(Math.floor(dur));
        rngEl.value = String(Math.min(Math.floor(dur), Math.floor(cur)));
      }
    } catch (e) {}
  }, 500);
}

function updateMusicRepeatUi() {
  const btn = document.getElementById('btnMusicRepeat');
  if (!btn) return;
  if (musicRepeatMode === 'one') {
    btn.className = 'p-2 rounded-xl bg-cyan-500/25 border border-cyan-400/60 text-cyan-200 transition flex items-center justify-center shrink-0';
    btn.title = 'Chế độ lặp: Lặp lại 1 bài';
    btn.innerHTML = '<i data-lucide="repeat-1" class="w-3.5 h-3.5"></i>';
  } else if (musicRepeatMode === 'all') {
    btn.className = 'p-2 rounded-xl bg-cyan-500/20 border border-cyan-400/45 text-cyan-200 transition flex items-center justify-center shrink-0';
    btn.title = 'Chế độ lặp: Lặp cả hàng đợi';
    btn.innerHTML = '<i data-lucide="repeat" class="w-3.5 h-3.5"></i>';
  } else {
    btn.className = 'p-2 rounded-xl bg-slate-900/90 border border-cyan-500/25 text-slate-300 hover:text-cyan-200 hover:bg-cyan-950/60 transition flex items-center justify-center shrink-0';
    btn.title = 'Chế độ lặp: Tắt';
    btn.innerHTML = '<i data-lucide="repeat" class="w-3.5 h-3.5"></i>';
  }
  if (window.lucide) window.lucide.createIcons();
}

function renderMusicQueue() {
  const wrap = document.getElementById('musicQueueWrap');
  const list = document.getElementById('musicQueueList');
  if (!wrap || !list) return;
  if (!musicQueue.length || musicQueue.length <= 1) {
    wrap.classList.add('hidden');
    list.innerHTML = '';
    return;
  }
  wrap.classList.remove('hidden');
  list.innerHTML = musicQueue.map((item, idx) => {
    const active = idx === musicQueueIndex;
    const cls = active
      ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-100'
      : 'border-cyan-500/15 bg-slate-900/75 text-slate-300 hover:border-cyan-400/40';
    const shortTitle = String(item.title || 'Bài hát').slice(0, 28);
    return `<button type="button" data-qidx="${idx}" class="shrink-0 max-w-[160px] text-left rounded-lg border px-2 py-1 text-[10px] transition ${cls}">
      <div class="font-semibold truncate">#${idx + 1} ${escapeHtml(shortTitle)}</div>
      <div class="text-[9px] text-slate-400 truncate">${escapeHtml(item.channel || 'YouTube')}</div>
    </button>`;
  }).join('');
  list.querySelectorAll('button[data-qidx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-qidx'));
      if (!Number.isNaN(idx)) playMusicQueueIndex(idx);
    });
  });
}

function updateMusicMediaSession(track) {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !track) return;
  try {
    if (typeof MediaMetadata !== 'undefined') {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title || 'Nhạc YouTube',
        artist: track.channel || 'YouTube',
        artwork: track.thumb ? [{ src: track.thumb, sizes: '480x360', type: 'image/jpeg' }] : []
      });
    }
    navigator.mediaSession.setActionHandler('play', () => {
      if (ytPlayer && typeof ytPlayer.playVideo === 'function') ytPlayer.playVideo();
    });
    navigator.mediaSession.setActionHandler('pause', () => {
      if (ytPlayer && typeof ytPlayer.pauseVideo === 'function') ytPlayer.pauseVideo();
    });
    navigator.mediaSession.setActionHandler('previoustrack', () => playPrevMusicTrack());
    navigator.mediaSession.setActionHandler('nexttrack', () => playNextMusicTrack(false));
    navigator.mediaSession.setActionHandler('stop', () => stopYouTubeMusicMode());
  } catch (e) {}
}

function playMusicQueueIndex(idx) {
  if (!musicQueue.length) return false;
  const wrapped = ((idx % musicQueue.length) + musicQueue.length) % musicQueue.length;
  musicQueueIndex = wrapped;
  openYouTubeMusicMode(musicQueue[musicQueueIndex], true);
  return true;
}

function playNextMusicTrack(autoEnded = false) {
  if (!musicQueue.length) return false;
  if (autoEnded && musicRepeatMode === 'one') {
    if (ytPlayer && typeof ytPlayer.seekTo === 'function') {
      try {
        ytPlayer.seekTo(0, true);
        if (typeof ytPlayer.playVideo === 'function') ytPlayer.playVideo();
        return true;
      } catch (e) {}
    }
  }
  const nextIdx = musicQueueIndex + 1;
  if (nextIdx >= musicQueue.length) {
    if (autoEnded && musicRepeatMode === 'off') {
      setMusicPlayingUi(false);
      return false;
    }
    musicQueueIndex = 0;
  } else {
    musicQueueIndex = nextIdx;
  }
  openYouTubeMusicMode(musicQueue[musicQueueIndex], true);
  return true;
}

function playPrevMusicTrack() {
  if (!musicQueue.length) return false;
  const prevIdx = musicQueueIndex - 1 < 0 ? musicQueue.length - 1 : musicQueueIndex - 1;
  musicQueueIndex = prevIdx;
  openYouTubeMusicMode(musicQueue[musicQueueIndex], true);
  return true;
}

function handleMusicVoiceCommand(text) {
  const stage = document.getElementById('musicStage');
  const isMusicOpen = stage && !stage.classList.contains('hidden');
  if (!isMusicOpen) return null;
  const low = String(text || '').toLowerCase().trim();
  if (/^(?:bài\s*tiếp|tiếp\s*theo|chuyển\s*bài|qua\s*bài|next|skip|bài\s*khác)/i.test(low)) {
    playNextMusicTrack(false);
    return 'Đã chuyển sang bài tiếp theo.';
  }
  if (/^(?:bài\s*trước|lùi\s*bài|quay\s*lại\s*bài\s*trước|prev|previous)/i.test(low)) {
    playPrevMusicTrack();
    return 'Đã quay lại bài trước.';
  }
  if (/^(?:tạm\s*dừng\s*nhạc|dừng\s*tạm|pause\s*nhạc|tạm\s*dừng)$/i.test(low)) {
    if (ytPlayer && typeof ytPlayer.pauseVideo === 'function') try { ytPlayer.pauseVideo(); } catch (e) {}
    setMusicPlayingUi(false);
    return 'Đã tạm dừng nhạc.';
  }
  if (/^(?:tiếp\s*tục\s*nhạc|phát\s*tiếp|nghe\s*tiếp\s*nhạc|resume|tiếp\s*tục)$/i.test(low)) {
    if (ytPlayer && typeof ytPlayer.playVideo === 'function') try { ytPlayer.playVideo(); } catch (e) {}
    setMusicPlayingUi(true);
    return 'Đã phát tiếp nhạc.';
  }
  if (/^(?:tắt\s*nhạc|dừng\s*nhạc|đóng\s*nhạc|ngừng\s*nhạc)$/i.test(low)) {
    stopYouTubeMusicMode();
    return 'Đã tắt nhạc.';
  }
  if (/lặp\s*lại\s*bài\s*này|bật\s*lặp\s*1/i.test(low)) {
    musicRepeatMode = 'one';
    updateMusicRepeatUi();
    return 'Đã bật lặp lại 1 bài.';
  }
  if (/tắt\s*lặp/i.test(low)) {
    musicRepeatMode = 'off';
    updateMusicRepeatUi();
    return 'Đã tắt chế độ lặp.';
  }
  if (/bài\s*này\s*hay|thích\s*bài\s*này|lưu\s*bài\s*này|yêu\s*thích\s*bài/i.test(low)) {
    const cur = musicQueue[musicQueueIndex];
    if (cur && recordMusicLike(cur)) {
      return `Đã lưu "${cur.title}" vào gu nhạc yêu thích của bạn!`;
    }
  }
  if (/ghét\s*bài\s*này|không\s*thích\s*bài\s*này|đừng\s*bật\s*bài\s*này/i.test(low)) {
    const cur = musicQueue[musicQueueIndex];
    if (cur) {
      recordMusicDislike(cur.title);
      playNextMusicTrack(false);
      return `Đã ghi nhớ bỏ qua "${cur.title}" và chuyển sang bài khác.`;
    }
  }
  return null;
}

function loadYouTubeIframeApi() {
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (ytApiLoadingPromise) return ytApiLoadingPromise;
  ytApiLoadingPromise = new Promise((resolve) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') prevReady();
      resolve();
    };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  });
  return ytApiLoadingPromise;
}

function setMusicPlayingUi(playing, needsTap = false) {
  isMusicPlaying = Boolean(playing);
  const stage = document.getElementById('musicStage');
  const btn = document.getElementById('btnMusicPlayPause');
  if (stage) stage.classList.toggle('is-playing', isMusicPlaying);
  if (btn) {
    const label = isMusicPlaying ? 'Tạm dừng' : (needsTap ? 'Chạm để phát nhạc' : 'Phát tiếp');
    const icon = isMusicPlaying ? 'pause' : 'play';
    btn.innerHTML = `<i data-lucide="${icon}" class="w-3.5 h-3.5"></i><span id="musicPlayPauseLabel">${label}</span>`;
    if (needsTap) {
      btn.classList.add('ring-2', 'ring-cyan-300', 'animate-pulse');
    } else {
      btn.classList.remove('ring-2', 'ring-cyan-300', 'animate-pulse');
    }
    if (window.lucide) window.lucide.createIcons();
  }
}

function stopYouTubeMusicMode() {
  clearTimeout(ytAutoplayWatchdog);
  stopMusicProgressTimer();
  try {
    if (ytPlayer && typeof ytPlayer.stopVideo === 'function') ytPlayer.stopVideo();
  } catch (e) {}
  setMusicPlayingUi(false);
  const musicStage = document.getElementById('musicStage');
  const orbStage = document.getElementById('orbStage');
  if (musicStage) musicStage.classList.add('hidden');
  if (orbStage) orbStage.classList.remove('hidden');
  if (typeof resumeRecognitionAfterSpeech === 'function') resumeRecognitionAfterSpeech(300);
}


function getWeatherLucideName(weatherId, isDay) {
  const id = Number(weatherId) || 800;
  if (id >= 200 && id < 300) return 'cloud-lightning';
  if (id >= 300 && id < 600) return 'cloud-rain';
  if (id >= 600 && id < 700) return 'cloud-snow';
  if (id >= 700 && id < 800) return 'cloud-fog';
  if (id === 800) return isDay === false ? 'moon' : 'sun';
  return isDay === false ? 'cloud-moon' : 'cloud-sun';
}

function renderWeatherStage(w) {
  if (!w || w.error) return;
  const locText = document.getElementById('weatherLocationText');
  const tempEl = document.getElementById('weatherTemp');
  const descEl = document.getElementById('weatherDescLine');
  const humEl = document.getElementById('weatherHumidity');
  const windEl = document.getElementById('weatherWind');
  const visEl = document.getElementById('weatherVisibility');
  const heroIcon = document.getElementById('weatherHeroIcon');

  const sourceLabel = w.source === 'gps' ? 'Đang bật định vị' : 'Thành phố mặc định';
  if (locText) locText.textContent = `${w.city || 'Khu vực của bạn'} • ${sourceLabel}`;
  if (tempEl) tempEl.textContent = w.temp !== null && w.temp !== undefined ? `${Math.round(w.temp)}°C` : '--°C';

  const parts = [];
  if (w.description) parts.push(w.description);
  if (w.feelsLike !== null && w.feelsLike !== undefined) parts.push(`Cảm giác ${Math.round(w.feelsLike)}°C`);
  if (descEl) descEl.textContent = parts.join(' • ') || 'Thời tiết hiện tại';

  if (humEl) humEl.textContent = w.humidity !== null && w.humidity !== undefined ? `${w.humidity}%` : '--%';
  if (windEl) windEl.textContent = w.windKmh !== null && w.windKmh !== undefined ? `${w.windKmh} km/h` : '-- km/h';
  if (visEl) visEl.textContent = w.visibilityKm !== null && w.visibilityKm !== undefined ? `${w.visibilityKm} km` : '-- km';

  if (heroIcon) {
    const iconName = getWeatherLucideName(w.weatherId, w.isDay);
    heroIcon.innerHTML = `<i data-lucide="${iconName}" class="w-10 h-10"></i>`;
    if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
  }
  if (typeof startWeatherFx === 'function') {
    startWeatherFx(w.weatherId, w.isDay, w.temp);
  }
  const fWrap = document.getElementById('weatherForecastWrap');
  const fRow = document.getElementById('weatherForecastRow');
  if (fWrap && fRow) {
    if (Array.isArray(w.forecast) && w.forecast.length > 0) {
      fWrap.classList.remove('hidden');
      fRow.innerHTML = w.forecast.map((f, idx) => `
        <button type="button" data-fx-id="${f.weatherId}" data-fx-temp="${f.tempMax ?? 22}" data-fx-desc="${escapeHtml(f.description)}" data-fx-day="${escapeHtml(f.dayLabel)}"
          class="shrink-0 min-w-[66px] px-2 py-1.5 rounded-xl bg-slate-900/75 border ${idx === 0 ? 'border-cyan-400/50' : 'border-cyan-500/20'} hover:border-cyan-300/60 transition text-center">
          <div class="text-[10px] font-semibold text-cyan-100">${escapeHtml(f.dayLabel)}</div>
          <i data-lucide="${getWeatherLucideName(f.weatherId, true)}" class="w-4 h-4 text-cyan-300 mx-auto my-1"></i>
          <div class="text-[10px] font-bold text-white">${f.tempMin ?? '--'}°/${f.tempMax ?? '--'}°</div>
          <div class="text-[9px] text-sky-300/80">${f.rainProb !== null && f.rainProb !== undefined ? f.rainProb + '% mưa' : ''}</div>
        </button>
      `).join('');
      if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
      fRow.querySelectorAll('button[data-fx-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const fxId = Number(btn.dataset.fxId) || 800;
          const fxTemp = Number(btn.dataset.fxTemp);
          if (typeof startWeatherFx === 'function') startWeatherFx(fxId, true, fxTemp);
          if (descEl) descEl.textContent = `${btn.dataset.fxDay}: ${btn.dataset.fxDesc}`;
          if (heroIcon) {
            heroIcon.innerHTML = `<i data-lucide="${getWeatherLucideName(fxId, true)}" class="w-10 h-10"></i>`;
            if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
          }
        });
      });
    } else {
      fWrap.classList.add('hidden');
      fRow.innerHTML = '';
    }
  }
}

function stopWeatherMode(skipOrbRestore = false) {
  if (typeof stopWeatherLocationWatch === 'function') stopWeatherLocationWatch();
  if (typeof stopWeatherFx === 'function') stopWeatherFx();
  const weatherStage = document.getElementById('weatherStage');
  const orbStage = document.getElementById('orbStage');
  const musicStage = document.getElementById('musicStage');
  if (weatherStage) weatherStage.classList.add('hidden');
  if (!skipOrbRestore && orbStage && (!musicStage || musicStage.classList.contains('hidden'))) {
    orbStage.classList.remove('hidden');
  }
}

function openWeatherMode(initialWeather) {
  const musicStage = document.getElementById('musicStage');
  if (musicStage && !musicStage.classList.contains('hidden')) {
    if (typeof stopYouTubeMusicMode === 'function') stopYouTubeMusicMode();
  }
  const orbStage = document.getElementById('orbStage');
  const weatherStage = document.getElementById('weatherStage');
  if (orbStage) orbStage.classList.add('hidden');
  if (weatherStage) weatherStage.classList.remove('hidden');

  if (initialWeather) renderWeatherStage(initialWeather);

  if (typeof startWeatherLocationWatch === 'function') {
    startWeatherLocationWatch(async (newGeo) => {
      if (typeof fetchOpenWeatherByCoordsOrCity === 'function') {
        const fresh = await fetchOpenWeatherByCoordsOrCity(newGeo);
        if (fresh && !fresh.error) {
          currentWeather = fresh;
          renderWeatherStage(fresh);
        }
      }
    });
  }
}

let ytAutoplayWatchdog = null;

async function openYouTubeMusicMode(track, keepQueue = false) {
  if (!track || !track.videoId) return;
  if (!keepQueue) {
    if (Array.isArray(track.queue) && track.queue.length > 0) {
      musicQueue = track.queue.slice();
      musicQueueIndex = 0;
    } else {
      musicQueue = [track];
      musicQueueIndex = 0;
    }
  }
  updateMusicRepeatUi();
  renderMusicQueue();
  updateMusicMediaSession(track);
  recordMusicPlayed(track);
  if (!keepQueue) {
    enrichMusicQueueWithRadio(track);
  }
  const curEl = document.getElementById('musicCurrentTime');
  const durEl = document.getElementById('musicDuration');
  const rngEl = document.getElementById('musicProgressRange');
  if (curEl) curEl.textContent = '00:00';
  if (durEl) durEl.textContent = '00:00';
  if (rngEl) rngEl.value = '0';
  if (typeof isReaderPlaying !== 'undefined' && isReaderPlaying && typeof stopReaderPlayback === 'function') {
    stopReaderPlayback();
  }
  if (typeof clearReaderSleepTimer === 'function') clearReaderSleepTimer();
  if (typeof stopAllSpeech === 'function') stopAllSpeech();
  if (typeof pauseRecognitionForSpeech === 'function') pauseRecognitionForSpeech();
  if (typeof setAudioSessionMode === 'function') setAudioSessionMode('playback');
  if (typeof stopWeatherMode === 'function') stopWeatherMode(true);

  const orbStage = document.getElementById('orbStage');
  const musicStage = document.getElementById('musicStage');
  const thumb = document.getElementById('musicThumb');
  const title = document.getElementById('musicTitle');
  const channel = document.getElementById('musicChannel');
  const ext = document.getElementById('btnMusicExternal');

  const coverSrc = track.thumb || 'assets/ai-logo.png';
  if (thumb) thumb.src = coverSrc;
  if (title) title.textContent = track.title || 'Đang phát nhạc';
  if (channel) channel.textContent = track.channel || 'YouTube';
  if (ext) ext.href = track.url || `https://www.youtube.com/watch?v=${track.videoId}`;
  if (orbStage) orbStage.classList.add('hidden');
  if (musicStage) musicStage.classList.remove('hidden');
  setMusicPlayingUi(true);

  await loadYouTubeIframeApi();
  clearTimeout(ytAutoplayWatchdog);
  const armAutoplayCheck = () => {
    clearTimeout(ytAutoplayWatchdog);
    ytAutoplayWatchdog = setTimeout(() => {
      try {
        if (ytPlayer && typeof ytPlayer.getPlayerState === 'function') {
          const st = ytPlayer.getPlayerState();
          if (st !== 1 && st !== 3) {
            setMusicPlayingUi(false, true);
            if (typeof showToast === 'function') showToast('Trình duyệt chặn tự phát — chạm nút phát để nghe ngay.');
          }
        }
      } catch (e) {}
    }, 1600);
  };

  if (ytPlayer && typeof ytPlayer.loadVideoById === 'function') {
    try {
      if (typeof ytPlayer.unMute === 'function') ytPlayer.unMute();
      if (typeof ytPlayer.setVolume === 'function') ytPlayer.setVolume(100);
      ytPlayer.loadVideoById(track.videoId);
      if (typeof ytPlayer.playVideo === 'function') ytPlayer.playVideo();
    } catch (e) {}
    setTimeout(() => {
      try {
        if (ytPlayer && typeof ytPlayer.getPlayerState === 'function') {
          const st = ytPlayer.getPlayerState();
          if (st !== 1 && st !== 3 && typeof ytPlayer.mute === 'function') {
            ytPlayer.mute();
            if (typeof ytPlayer.playVideo === 'function') ytPlayer.playVideo();
            setTimeout(() => {
              try {
                if (typeof ytPlayer.unMute === 'function') ytPlayer.unMute();
                if (typeof ytPlayer.setVolume === 'function') ytPlayer.setVolume(100);
              } catch (e) {}
            }, 300);
          }
        }
      } catch (e) {}
    }, 650);
    armAutoplayCheck();
  } else {
    ytPlayer = new window.YT.Player('ytPlayerHost', {
      height: '200',
      width: '200',
      videoId: track.videoId,
      playerVars: { autoplay: 1, playsinline: 1, rel: 0, controls: 0, fs: 0, modestbranding: 1, origin: window.location.origin },
      events: {
        onReady: (ev) => {
          try {
            if (typeof ev.target.unMute === 'function') ev.target.unMute();
            if (typeof ev.target.setVolume === 'function') ev.target.setVolume(100);
            ev.target.playVideo();
          } catch (e) {}
          armAutoplayCheck();
        },
        onStateChange: (ev) => {
          if (!window.YT || !window.YT.PlayerState) return;
          if (ev.data === window.YT.PlayerState.PLAYING) {
            clearTimeout(ytAutoplayWatchdog);
            try {
              if (typeof ev.target.unMute === 'function') ev.target.unMute();
              if (typeof ev.target.setVolume === 'function') ev.target.setVolume(100);
            } catch (e) {}
            setMusicPlayingUi(true);
            startMusicProgressTimer();
          } else if (ev.data === window.YT.PlayerState.PAUSED) {
            setMusicPlayingUi(false);
            stopMusicProgressTimer();
          } else if (ev.data === window.YT.PlayerState.ENDED) {
            stopMusicProgressTimer();
            const moved = playNextMusicTrack(true);
            if (!moved) setMusicPlayingUi(false);
          }
        },
        onError: () => {
          stopMusicProgressTimer();
          if (musicQueue.length > 1) {
            if (typeof showToast === 'function') showToast('Video này bị chặn phát nhúng — đang chuyển sang bản khác...');
            playNextMusicTrack(false);
          } else {
            if (typeof showToast === 'function') showToast('Video này bị chặn nhúng. Hãy bấm "Mở ngoài" để nghe trên YouTube.');
            setMusicPlayingUi(false, true);
          }
        }
      }
    });
  }
}

async function handleSpokenInput(transcript) {
  const text = transcript.trim();
  if (!text || isProcessingReply) return;
  if (text.toLowerCase() === lastHandledText.toLowerCase() && Date.now() - lastHandledAt < 2500) {
    return;
  }
  lastHandledText = text;
  lastHandledAt = Date.now();

  const calledName = isCallingAiName(text);
  if (calledName || manualMicMode) isConversationAwake = true;
  if (!isConversationAwake && !calledName && !manualMicMode) return;

  if (typeof pendingMusicSuggestion !== 'undefined' && pendingMusicSuggestion) {
    const pLow = text.toLowerCase().replace(/[.!?,]/g, '').trim();
    const isYes = /^(?:đồng ý|ok|oke|okay|được|được đấy|bật đi|mở đi|phát đi|nghe đi|chốt|ừ|uh|có|có chứ|hay đấy|triển đi|chơi luôn|bật luôn|mở luôn|phát luôn|đồng ý bật|bật bài đó|mở bài đó|nghe bài đó)$/i.test(pLow);
    const isNo = /^(?:không|không đồng ý|ko|k|chưa thích|không thích|bài khác|đổi bài|đổi bài khác|gợi ý khác|gợi ý bài khác|chọn bài khác|bỏ qua|khác đi|khác|chán quá)$/i.test(pLow);
    if (isYes) {
      const chosen = pendingMusicSuggestion.suggestedTitle;
      const preVerified = pendingMusicSuggestion.track;
      pendingMusicSuggestion = null;
      rejectedMusicSuggestions = [];
      isProcessingReply = true;
      addMessage('user', text);
      try {
        const track = (preVerified && preVerified.ok && preVerified.videoId)
          ? preVerified
          : await searchYouTubeMusic(chosen);
        if (track && track.ok) {
          addMessage('assistant', `Đang mở bài ${track.title}.`);
          await openYouTubeMusicMode(track);
        } else {
          const msg = `Chưa tìm được "${chosen}" trên YouTube. Bạn thử nói tên bài khác nhé.`;
          addMessage('assistant', msg);
          await speakText(msg);
        }
      } finally {
        isProcessingReply = false;
      }
      return;
    }
    if (isNo) {
      const prev = pendingMusicSuggestion;
      rejectedMusicSuggestions.push(prev.suggestedTitle);
      recordMusicDislike(prev.suggestedTitle);
      if (rejectedMusicSuggestions.length > 10) rejectedMusicSuggestions = rejectedMusicSuggestions.slice(-10);
      isProcessingReply = true;
      addMessage('user', text);
      try {
        let nextSong = await suggestSongForMood(prev.moodText, rejectedMusicSuggestions);
        let verified = await searchYouTubeMusic(nextSong);
        if ((!verified || !verified.ok) && nextSong) {
          rejectedMusicSuggestions.push(nextSong);
          nextSong = await suggestSongForMood(prev.moodText, rejectedMusicSuggestions);
          verified = await searchYouTubeMusic(nextSong);
        }
        const displayName = (verified && verified.ok) ? verified.title : nextSong;
        pendingMusicSuggestion = {
          moodText: prev.moodText,
          suggestedTitle: displayName,
          track: (verified && verified.ok) ? verified : null
        };
        const msg = `Vậy mình đổi sang bài "${displayName}" nhé! Bạn đồng ý bật không, hay muốn bài khác?`;
        addMessage('assistant', msg);
        await speakText(msg);
      } finally {
        isProcessingReply = false;
      }
      return;
    }
    // User asked something unrelated — clear pending suggestion and continue normally
    pendingMusicSuggestion = null;
  }
  const musicCmdReply = typeof handleMusicVoiceCommand === 'function' ? handleMusicVoiceCommand(text) : null;
  if (musicCmdReply) {
    if (typeof showToast === 'function') showToast(musicCmdReply);
    if (typeof resumeRecognitionAfterSpeech === 'function') resumeRecognitionAfterSpeech(350);
    return;
  }
  if (typeof isReaderPlaying !== 'undefined' && isReaderPlaying) {
    if (typeof stopReaderPlayback === 'function') stopReaderPlayback();
    if (typeof clearReaderSleepTimer === 'function') clearReaderSleepTimer();
  }
  isProcessingReply = true;
  refreshAwakeTimeout();
  setVisualMode('listening');

  const activeImage = pendingImageAttachment;
  if (activeImage) clearPendingImage();
  const userMsg = { id: 'u_' + Date.now(), role: 'user', text, hasImage: Boolean(activeImage), time: new Date().toISOString() };
  state.messages.push(userMsg);
  const learned = extractHabitsFromText(text);
  saveState();
  appendMessage(userMsg);

  if (learned.length > 0) showToast(`Đã ghi nhớ: ${learned[0]}`);

  try {
    if (typeof pauseRecognitionForSpeech === 'function') pauseRecognitionForSpeech();
    setVisualMode('thinking');
    const replyObj = await buildReply(text, calledName, activeImage);
    const reply = replyObj.text;
    const isErrReply = /^(Gemini API báo lỗi|Lỗi OpenWeatherMap|Không kết nối được)/.test(reply);
    const aiMsg = {
      id: 'a_' + Date.now(),
      role: 'ai',
      text: reply,
      routeTag: replyObj.routeTag || null,
      learnedTag: learned.join(', ') || null,
      time: new Date().toISOString()
    };
    state.messages.push(aiMsg);
    saveState();
    appendMessage(aiMsg);
    if (isErrReply) {
      setVisualMode('error', reply.slice(0, 42));
      setTimeout(() => {
        if (!isAiSpeaking) setVisualMode(isMicActive ? 'listening' : 'idle');
      }, 3500);
    }
    if (replyObj.openWeatherStage && replyObj.weatherData) {
      const ws = document.getElementById('weatherStage');
      if (!ws || ws.classList.contains('hidden')) openWeatherMode(replyObj.weatherData);
    }
    if (replyObj.musicTrack) {
      await openYouTubeMusicMode(replyObj.musicTrack);
    } else if (replyObj.spokenAlready) {
      lastAiSpokeText = reply;
      if (replyObj.remainingMs > 0) {
        const waitMs = Math.max(450, replyObj.remainingMs + 200);
        clearTimeout(window._speakSafetyTimer);
        window._speakSafetyTimer = setTimeout(() => {
          isAiSpeaking = false;
          setVisualMode(isMicActive ? 'listening' : 'idle');
          if (typeof resumeRecognitionAfterSpeech === 'function') resumeRecognitionAfterSpeech(450);
        }, waitMs);
      }
    } else {
      speakText(reply, { expressive: Boolean(replyObj.expressive), sfxPrompt: replyObj.sfxPrompt || null, sfxVolume: replyObj.sfxVolume, voiceContext: replyObj.voiceContext || 'main' });
    }

    // Background smart memory extraction (Groq first, Gemini fallback) every 5 user turns
    userTurnCountSinceMemory += 1;
    const hasMemoryKey = Boolean((state.groqApiKey || '').trim() || (state.geminiApiKey || '').trim());
    if (hasMemoryKey && !isErrReply && userTurnCountSinceMemory >= 5) {
      userTurnCountSinceMemory = 0;
      extractSmartMemoryWithGemini(state.messages.slice(-6)).then((smartAdded) => {
        if (smartAdded.length > 0) showToast(`✨ Bộ nhớ AI: ${smartAdded[0]}`);
      });
    }
  } finally {
    isProcessingReply = false;
  }
}

function renderHabits() {
  const list = document.getElementById('habitsList');
  document.getElementById('habitCountBadge').textContent = state.habits.length;
  document.getElementById('habitTabCount').textContent = state.habits.length;
  if (!list) return;
  if (state.habits.length === 0) {
    list.innerHTML = '<p class="text-center text-xs text-slate-400 py-8">Chưa có thói quen nào. Khi bạn nói chuyện, AI sẽ tự ghi lại.</p>';
    return;
  }
  list.innerHTML = state.habits.map((h) => `
    <div class="bg-slate-900/80 border border-cyan-500/20 rounded-xl p-2.5 flex items-start justify-between gap-2">
      <div>
        <span class="inline-block px-2 py-0.5 rounded text-[10px] font-semibold bg-cyan-500/15 text-cyan-300 mb-1">${escapeHtml(h.category)}</span>
        <p class="text-xs text-slate-200">${escapeHtml(h.content)}</p>
      </div>
      <button type="button" title="Xóa thói quen" data-del-habit="${h.id}" class="text-slate-500 hover:text-rose-400 p-1 cursor-pointer"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
    </div>
  `).join('');
  if (window.lucide) window.lucide.createIcons();
}

function renderLogs() {
  const list = document.getElementById('logsList');
  document.getElementById('logCountBadge').textContent = state.logs.length;
  if (!list) return;
  if (state.logs.length === 0) {
    list.innerHTML = '<p class="text-center text-xs text-slate-400 py-8">Chưa có nhật ký trò chuyện nào được lưu.</p>';
    return;
  }
  list.innerHTML = state.logs.map((l) => `
    <div class="bg-slate-900/80 border border-cyan-500/20 rounded-xl p-3 space-y-1">
      <div class="flex justify-between text-[11px] text-cyan-300 font-semibold"><span>${escapeHtml(l.dateLabel)}</span><span>${l.msgCount} câu</span></div>
      <p class="text-xs text-slate-300">${escapeHtml(l.summary)}</p>
    </div>
  `).join('');
}

function renderLearnings() {
  const list = document.getElementById('learningsList');
  const badge = document.getElementById('learnCountBadge');
  const items = state.learnings || [];
  if (badge) badge.textContent = items.length;
  if (!list) return;
  if (items.length === 0) {
    list.innerHTML = '<p class="text-center text-xs text-slate-400 py-8">Chưa có bài học nào. Dán link, chọn file hoặc dán đoạn chia sẻ để AI học cách nói chuyện tự nhiên hơn.</p>';
    return;
  }
  list.innerHTML = items.map((item) => `
    <div class="bg-slate-900/80 border border-cyan-500/20 rounded-xl p-2.5 space-y-1.5">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold bg-purple-500/20 text-purple-200 mb-1">${escapeHtml(item.source || 'Văn bản')}</span>
          <p class="text-xs font-semibold text-cyan-100 truncate">${escapeHtml(item.title)}</p>
        </div>
        <button type="button" title="Xóa bài học" data-del-learn="${item.id}" class="text-slate-500 hover:text-rose-400 p-1 cursor-pointer shrink-0"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
      </div>
      ${item.speakingStyle ? `<p class="text-[11px] text-cyan-300/90"><strong class="text-cyan-200">Văn phong:</strong> ${escapeHtml(item.speakingStyle)}</p>` : ''}
      ${item.keyTakeaways ? `<p class="text-[11px] text-slate-300"><strong class="text-slate-200">Ý chính:</strong> ${escapeHtml(item.keyTakeaways)}</p>` : ''}
    </div>
  `).join('');
  if (window.lucide) window.lucide.createIcons();
}


function updateUiLabels() {
  document.getElementById('headerAiName').textContent = state.aiName;
  setVisualMode(isAiSpeaking ? 'speaking' : (isMicActive ? 'listening' : 'idle'));
}


// --- Audiobook / Long Story Reader + Sleep Timer ---
let isReaderPlaying = false;
let readerChunks = [];
let readerSleepTimer = null;
let readerSleepTickTimer = null;
let readerSleepEndAt = 0;

function splitBookChunks(rawText, maxLen = 520) {
  const clean = String(rawText || '').replace(/\r\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
  if (!clean) return [];
  const paragraphs = clean.split(/\n+/);
  const chunks = [];
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    if (trimmed.length <= maxLen) {
      chunks.push(trimmed);
      continue;
    }
    const sentences = trimmed.match(/[^.!?…]+[.!?…]*\s*/g) || [trimmed];
    let buf = '';
    for (const st of sentences) {
      if ((buf + st).length > maxLen && buf.trim()) {
        chunks.push(buf.trim());
        buf = st;
      } else {
        buf += st;
      }
    }
    if (buf.trim()) chunks.push(buf.trim());
  }
  return chunks;
}

function getReaderState() {
  if (!state.reader || typeof state.reader !== 'object') {
    state.reader = { title: '', text: '', chunkIndex: 0, sleepMinutes: 0 };
  }
  return state.reader;
}

function updateSleepTimerBadge() {
  const badge = document.getElementById('sleepTimerBadge');
  if (!badge) return;
  if (!readerSleepEndAt) {
    badge.textContent = 'Chưa hẹn giờ';
    return;
  }
  const remainSec = Math.max(0, Math.ceil((readerSleepEndAt - Date.now()) / 1000));
  const mm = String(Math.floor(remainSec / 60)).padStart(2, '0');
  const ss = String(remainSec % 60).padStart(2, '0');
  badge.textContent = `Tắt sau ${mm}:${ss}`;
}

function clearReaderSleepTimer() {
  clearTimeout(readerSleepTimer);
  clearInterval(readerSleepTickTimer);
  readerSleepTimer = null;
  readerSleepTickTimer = null;
  readerSleepEndAt = 0;
  updateSleepTimerBadge();
}

function armReaderSleepTimer(minutes) {
  clearReaderSleepTimer();
  const mins = Number(minutes) || 0;
  if (mins <= 0) return;
  readerSleepEndAt = Date.now() + mins * 60 * 1000;
  updateSleepTimerBadge();
  readerSleepTickTimer = setInterval(updateSleepTimerBadge, 1000);
  readerSleepTimer = setTimeout(() => {
    stopReaderPlayback();
    clearReaderSleepTimer();
    if (typeof showToast === 'function') showToast('Đã đến giờ hẹn — tạm dừng đọc sách. Chúc bạn ngủ ngon!');
  }, mins * 60 * 1000);
}

function updateReaderUi() {
  const rs = getReaderState();
  const progText = document.getElementById('readerProgressText');
  const progBar = document.getElementById('readerProgressBar');
  const preview = document.getElementById('readerCurrentPreview');
  const btnPlay = document.getElementById('btnReaderPlayPause');
  const lbl = document.getElementById('readerPlayPauseLabel');

  const total = readerChunks.length;
  const idx = Math.min(Math.max(0, rs.chunkIndex || 0), Math.max(0, total - 1));
  if (progText) {
    if (total === 0) progText.textContent = 'Chưa có nội dung';
    else progText.textContent = `Đoạn ${idx + 1} / ${total} (${Math.round(((idx + 1) / total) * 100)}%)`;
  }
  if (progBar) {
    progBar.style.width = total > 0 ? `${Math.round(((idx + 1) / total) * 100)}%` : '0%';
  }
  if (preview) {
    preview.textContent = total > 0 ? `“${readerChunks[idx].slice(0, 120)}${readerChunks[idx].length > 120 ? '...' : ''}”` : '';
  }
  if (lbl) lbl.textContent = isReaderPlaying ? 'Tạm dừng' : (idx > 0 && idx < total ? 'Nghe tiếp' : 'Bắt đầu đọc');
  if (btnPlay) {
    const ic = btnPlay.querySelector('i');
    if (ic) ic.setAttribute('data-lucide', isReaderPlaying ? 'pause' : 'play');
    if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
  }
}

function stopReaderPlayback() {
  isReaderPlaying = false;
  if (typeof stopAllSpeech === 'function') stopAllSpeech();
  updateReaderUi();
}

function playReaderCurrentChunk() {
  const rs = getReaderState();
  if (!readerChunks.length) {
    readerChunks = splitBookChunks(rs.text);
  }
  if (!readerChunks.length) {
    showToast('Hãy dán nội dung hoặc chọn file .txt trước khi nghe.');
    isReaderPlaying = false;
    updateReaderUi();
    return;
  }
  if (rs.chunkIndex >= readerChunks.length) {
    rs.chunkIndex = 0;
  }
  isReaderPlaying = true;
  if (typeof pauseRecognitionForSpeech === 'function') pauseRecognitionForSpeech();
  saveState();
  updateReaderUi();

  const currentIdx = rs.chunkIndex;
  const text = readerChunks[currentIdx];
  speakText(text, {
    expressive: true,
    voiceContext: 'story',
    onComplete: () => {
      if (!isReaderPlaying) return;
      rs.chunkIndex = currentIdx + 1;
      saveState();
      if (rs.chunkIndex < readerChunks.length) {
        updateReaderUi();
        setTimeout(() => {
          if (isReaderPlaying) playReaderCurrentChunk();
        }, 280);
      } else {
        isReaderPlaying = false;
        rs.chunkIndex = 0;
        saveState();
        clearReaderSleepTimer();
        updateReaderUi();
        if (typeof resumeRecognitionAfterSpeech === 'function') resumeRecognitionAfterSpeech(480);
        showToast('Đã đọc hết nội dung!');
      }
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  const bootIntro = document.getElementById('appleBootIntro');
  const introName = document.getElementById('introAiName');
  if (introName) introName.textContent = state.aiName || 'An';
  if (bootIntro) {
    const dismissIntro = () => {
      if (bootIntro.classList.contains('is-leaving')) return;
      bootIntro.classList.add('is-leaving');
      setTimeout(() => bootIntro.classList.add('hidden'), 520);
    };
    bootIntro.addEventListener('click', dismissIntro);
    setTimeout(dismissIntro, 1950);
  }
  if (window.lucide) window.lucide.createIcons();
  initSciFiVisuals();
  updateUiLabels();
  renderMessages();
  renderHabits();
  renderLogs();
  renderLearnings();
  populateVoiceDropdown();
  startMicAndSpeech();
  if (typeof isCloudSyncConfigured === 'function' && isCloudSyncConfigured()) {
    syncNow(true);
  }

  if (typeof window.speechSynthesis !== 'undefined' && 'onvoiceschanged' in window.speechSynthesis) {
    window.speechSynthesis.onvoiceschanged = populateVoiceDropdown;
  }

  document.getElementById('voiceStatusPill').addEventListener('click', () => {
    stopAllSpeech();
    unlockAudioPlayback();
    consecutiveSpeechErrors = 0;
    isAiSpeaking = false;
    isConversationAwake = true;
    refreshAwakeTimeout();
    if (recognition) {
      try { recognition.stop(); } catch (e) {}
    }
    setTimeout(() => startMicAndSpeech(), 120);
  });

  const chatPanel = document.getElementById('chatPanel');
  const orbCanvasEl = document.getElementById('orbCanvas');
  const btnToggleChat = document.getElementById('btnToggleChatSize');
  const chatMessagesEl = document.getElementById('chatMessages');
  const btnMicToggle = document.getElementById('btnMicToggle');
  const btnWhisperMic = document.getElementById('btnWhisperMic');
  if (btnWhisperMic) {
    btnWhisperMic.addEventListener('click', (e) => {
      e.stopPropagation();
      unlockAudioPlayback();
      if (typeof toggleWhisperRecording === 'function') toggleWhisperRecording();
    });
  }

  function setChatExpanded(expanded) {
    isChatExpanded = expanded;
    if (expanded) {
      chatPanel.className = 'w-full h-[46vh] sm:h-72 shrink-0 flex flex-col rounded-3xl border border-cyan-400/35 bg-slate-950/80 backdrop-blur-md overflow-hidden transition-all duration-300 ease-out';
      if (chatMessagesEl) chatMessagesEl.classList.remove('hidden');
      orbCanvasEl.className = 'w-40 h-40 sm:w-52 sm:h-52 transition-all duration-300';
      if (btnToggleChat) btnToggleChat.innerHTML = '<i data-lucide="chevron-down" class="w-4 h-4"></i>';
    } else {
      chatPanel.className = 'w-full shrink-0 flex flex-col rounded-3xl border border-cyan-500/20 bg-slate-950/65 backdrop-blur-md overflow-hidden transition-all duration-300 ease-out';
      if (chatMessagesEl) chatMessagesEl.classList.add('hidden');
      orbCanvasEl.className = 'w-72 h-72 sm:w-96 sm:h-96 transition-all duration-300';
      if (btnToggleChat) btnToggleChat.innerHTML = '<i data-lucide="chevron-up" class="w-4 h-4"></i>';
    }
    if (window.lucide) window.lucide.createIcons();
    setTimeout(() => {
      const el = document.getElementById('chatMessages');
      if (el) el.scrollTop = el.scrollHeight;
    }, 220);
  }

  if (btnMicToggle) {
    btnMicToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      stopAllSpeech();
      unlockAudioPlayback();
      consecutiveSpeechErrors = 0;
      isAiSpeaking = false;
      manualMicMode = !manualMicMode;
      if (manualMicMode) {
        isConversationAwake = true;
        clearTimeout(awakeTimer);
        showToast(`Đã bật chế độ nói trực tiếp (không cần gọi "${state.aiName}")`);
        if (recognition) {
          try { recognition.stop(); } catch (err) {}
        }
        setTimeout(() => startMicAndSpeech(), 120);
      } else {
        isConversationAwake = false;
        showToast(`Đã quay về chế độ gọi tên "${state.aiName} ơi"`);
      }
      setVisualMode(isMicActive ? 'listening' : 'idle');
    });
  }

  btnToggleChat.addEventListener('click', (e) => {
    e.stopPropagation();
    setChatExpanded(!isChatExpanded);
  });

  document.getElementById('orbStage').addEventListener('click', (e) => {
    if (e.target.closest('#voiceStatusPill')) return;
    if (isChatExpanded) setChatExpanded(false);
  });

  document.getElementById('manualChatInput').addEventListener('focus', () => {
    if (!isChatExpanded) setChatExpanded(true);
    setTimeout(() => {
      const el = document.getElementById('chatMessages');
      if (el) el.scrollTop = el.scrollHeight;
    }, 300);
  });

  document.getElementById('manualChatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    unlockAudioPlayback();
    const inp = document.getElementById('manualChatInput');
    let val = inp.value.trim();
    if (!val && pendingImageAttachment) {
      val = 'Hãy xem ảnh này và mô tả hoặc giải thích ngắn gọn giúp mình.';
    }
    if (!val) return;
    inp.value = '';
    isConversationAwake = true;
    handleSpokenInput(val);
  });

  const btnOpenCam = document.getElementById('btnOpenCamera');
  const camInput = document.getElementById('cameraFileInput');
  const btnClearImg = document.getElementById('btnClearImage');
  if (btnOpenCam && camInput) {
    btnOpenCam.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        camInput.click();
      }
    });
  }
  if (camInput) {
    camInput.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const compressed = await compressImageFile(file);
        pendingImageAttachment = compressed;
        const bar = document.getElementById('imagePreviewBar');
        const thumb = document.getElementById('imagePreviewThumb');
        const lbl = document.getElementById('imagePreviewLabel');
        if (thumb) thumb.src = compressed.previewUrl;
        if (lbl) lbl.textContent = 'Đã đính kèm ảnh — hãy nói hoặc gõ câu hỏi';
        if (bar) bar.classList.remove('hidden');
        isConversationAwake = true;
        refreshAwakeTimeout();
        showToast('Đã đính kèm ảnh! Hãy nói hoặc bấm Gửi để An xem.');
      } catch (err) {
        showToast('Không xử lý được ảnh này, bạn thử ảnh khác nhé.');
      }
    });
  }
  if (btnClearImg) {
    btnClearImg.addEventListener('click', clearPendingImage);
  }

  const btnMusicPP = document.getElementById('btnMusicPlayPause');
  const btnMusicStop = document.getElementById('btnMusicStop');
  const btnMusicClose = document.getElementById('btnMusicClose');
  if (btnMusicPP) {
    btnMusicPP.addEventListener('click', () => {
      if (!ytPlayer) return;
      try {
        if (isMusicPlaying) {
          ytPlayer.pauseVideo();
          setMusicPlayingUi(false);
        } else {
          if (typeof setAudioSessionMode === 'function') setAudioSessionMode('playback');
          if (typeof ytPlayer.unMute === 'function') ytPlayer.unMute();
          if (typeof ytPlayer.setVolume === 'function') ytPlayer.setVolume(100);
          ytPlayer.playVideo();
          setMusicPlayingUi(true);
        }
      } catch (e) {}
    });
  }
  const btnMusicPrev = document.getElementById('btnMusicPrev');
  const btnMusicNext = document.getElementById('btnMusicNext');
  const btnMusicRepeat = document.getElementById('btnMusicRepeat');
  const musicProgressRange = document.getElementById('musicProgressRange');
  if (btnMusicPrev) btnMusicPrev.addEventListener('click', () => playPrevMusicTrack());
  if (btnMusicNext) btnMusicNext.addEventListener('click', () => playNextMusicTrack(false));
  if (btnMusicRepeat) {
    btnMusicRepeat.addEventListener('click', () => {
      musicRepeatMode = musicRepeatMode === 'off' ? 'all' : (musicRepeatMode === 'all' ? 'one' : 'off');
      updateMusicRepeatUi();
      showToast(musicRepeatMode === 'one' ? 'Lặp lại 1 bài' : (musicRepeatMode === 'all' ? 'Lặp cả hàng đợi' : 'Đã tắt lặp lại'));
    });
  }
  if (musicProgressRange) {
    musicProgressRange.addEventListener('input', () => {
      isMusicSeeking = true;
      const curEl = document.getElementById('musicCurrentTime');
      if (curEl) curEl.textContent = formatMusicTime(Number(musicProgressRange.value) || 0);
    });
    musicProgressRange.addEventListener('change', () => {
      const targetSec = Number(musicProgressRange.value) || 0;
      if (ytPlayer && typeof ytPlayer.seekTo === 'function') {
        try { ytPlayer.seekTo(targetSec, true); } catch (e) {}
      }
      isMusicSeeking = false;
    });
  }
  if (btnMusicStop) btnMusicStop.addEventListener('click', stopYouTubeMusicMode);
  if (btnMusicClose) btnMusicClose.addEventListener('click', stopYouTubeMusicMode);

  const btnWeatherClose = document.getElementById('btnWeatherClose');
  const btnWeatherRefresh = document.getElementById('btnWeatherRefresh');
  const btnMorningBrief = document.getElementById('btnMorningBrief');
  const readerModal = document.getElementById('readerModal');
  const btnOpenReader = document.getElementById('btnOpenReader');
  const btnCloseReader = document.getElementById('btnCloseReader');
  const inpReaderTitle = document.getElementById('readerTitleInput');
  const inpReaderText = document.getElementById('readerTextInput');
  const inpReaderFile = document.getElementById('readerFileInput');
  const selSleep = document.getElementById('selectSleepTimer');
  const btnRPlay = document.getElementById('btnReaderPlayPause');
  const btnRPrev = document.getElementById('btnReaderPrev');
  const btnRNext = document.getElementById('btnReaderNext');
  const btnRReset = document.getElementById('btnReaderReset');

  const syncReaderFromInputs = () => {
    const rs = getReaderState();
    const newText = inpReaderText ? inpReaderText.value : '';
    const textChanged = newText.trim() !== String(rs.text || '').trim();
    rs.title = inpReaderTitle ? inpReaderTitle.value.trim() : '';
    rs.text = newText;
    readerChunks = splitBookChunks(rs.text);
    if (textChanged) rs.chunkIndex = 0;
    if (selSleep) rs.sleepMinutes = Number(selSleep.value) || 0;
    saveState();
    updateReaderUi();
  };

  if (btnOpenReader && readerModal) {
    btnOpenReader.addEventListener('click', () => {
      const rs = getReaderState();
      if (inpReaderTitle) inpReaderTitle.value = rs.title || '';
      if (inpReaderText) inpReaderText.value = rs.text || '';
      if (selSleep) selSleep.value = String(rs.sleepMinutes || 0);
      readerChunks = splitBookChunks(rs.text);
      updateReaderUi();
      updateSleepTimerBadge();
      readerModal.classList.remove('hidden');
    });
  }
  if (btnCloseReader && readerModal) {
    btnCloseReader.addEventListener('click', () => readerModal.classList.add('hidden'));
  }
  if (inpReaderText) inpReaderText.addEventListener('input', syncReaderFromInputs);
  if (inpReaderTitle) inpReaderTitle.addEventListener('input', syncReaderFromInputs);
  if (inpReaderFile) {
    inpReaderFile.addEventListener('change', (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (inpReaderTitle && !inpReaderTitle.value.trim()) {
          inpReaderTitle.value = file.name.replace(/\.txt$/i, '');
        }
        if (inpReaderText) inpReaderText.value = String(reader.result || '');
        syncReaderFromInputs();
        showToast(`Đã nạp ${readerChunks.length} đoạn từ "${file.name}".`);
      };
      reader.readAsText(file, 'utf-8');
      ev.target.value = '';
    });
  }
  if (selSleep) {
    selSleep.addEventListener('change', () => {
      const mins = Number(selSleep.value) || 0;
      getReaderState().sleepMinutes = mins;
      saveState();
      if (isReaderPlaying) armReaderSleepTimer(mins);
      else updateSleepTimerBadge();
    });
  }
  if (btnRPlay) {
    btnRPlay.addEventListener('click', () => {
      if (typeof unlockAudioPlayback === 'function') unlockAudioPlayback();
      syncReaderFromInputs();
      if (isReaderPlaying) {
        stopReaderPlayback();
      } else {
        const mins = selSleep ? (Number(selSleep.value) || 0) : 0;
        if (mins > 0 && !readerSleepEndAt) armReaderSleepTimer(mins);
        playReaderCurrentChunk();
      }
    });
  }
  if (btnRPrev) {
    btnRPrev.addEventListener('click', () => {
      const rs = getReaderState();
      rs.chunkIndex = Math.max(0, (rs.chunkIndex || 0) - 1);
      saveState();
      if (isReaderPlaying) playReaderCurrentChunk();
      else updateReaderUi();
    });
  }
  if (btnRNext) {
    btnRNext.addEventListener('click', () => {
      const rs = getReaderState();
      if (!readerChunks.length) readerChunks = splitBookChunks(rs.text);
      rs.chunkIndex = Math.min(Math.max(0, readerChunks.length - 1), (rs.chunkIndex || 0) + 1);
      saveState();
      if (isReaderPlaying) playReaderCurrentChunk();
      else updateReaderUi();
    });
  }
  if (btnRReset) {
    btnRReset.addEventListener('click', () => {
      stopReaderPlayback();
      clearReaderSleepTimer();
      getReaderState().chunkIndex = 0;
      saveState();
      updateReaderUi();
      showToast('Đã đưa vị trí đọc về đoạn 1.');
    });
  }
  if (btnMorningBrief) {
    btnMorningBrief.addEventListener('click', () => {
      if (typeof unlockAudioPlayback === 'function') unlockAudioPlayback();
      handleSpokenInput('Chào buổi sáng');
    });
  }
  if (btnWeatherClose) btnWeatherClose.addEventListener('click', () => stopWeatherMode());
  const heroIconBtn = document.getElementById('weatherHeroIcon');
  if (heroIconBtn) {
    const previewList = [
      { id: 211, isDay: true, temp: 24, label: 'Xem thử: Sấm chớp & mưa giông' },
      { id: 501, isDay: true, temp: 22, label: 'Xem thử: Mưa rào' },
      { id: 800, isDay: true, temp: 30, label: 'Xem thử: Nắng đẹp' },
      { id: 803, isDay: true, temp: 12, label: 'Xem thử: Trời lạnh sương giá' },
      { id: 800, isDay: false, temp: 22, label: 'Xem thử: Đêm quang sao' }
    ];
    let pIdx = 0;
    heroIconBtn.addEventListener('click', () => {
      const fx = previewList[pIdx++ % previewList.length];
      if (typeof startWeatherFx === 'function') startWeatherFx(fx.id, fx.isDay, fx.temp);
      const dEl = document.getElementById('weatherDescLine');
      if (dEl) dEl.textContent = fx.label;
      heroIconBtn.innerHTML = `<i data-lucide="${getWeatherLucideName(fx.id, fx.isDay)}" class="w-10 h-10"></i>`;
      if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
    });
  }
  if (btnWeatherRefresh) {
    btnWeatherRefresh.addEventListener('click', async () => {
      if (typeof requestGeoAndWeather === 'function') {
        const w = await requestGeoAndWeather();
        if (w && !w.error) {
          renderWeatherStage(w);
          showToast('Đã cập nhật vị trí & thời tiết mới nhất.');
        } else if (w && w.error) {
          showToast(w.error);
        }
      }
    });
  }
  window.addEventListener('pagehide', () => {
    if (typeof stopWeatherLocationWatch === 'function') stopWeatherLocationWatch();
  });

  const sidebar = document.getElementById('memorySidebar');
  const backdrop = document.getElementById('memoryBackdrop');
  const closeMem = () => { sidebar.classList.add('translate-x-full'); backdrop.classList.add('hidden'); };
  document.getElementById('btnOpenMemory').addEventListener('click', () => {
    sidebar.classList.remove('translate-x-full');
    backdrop.classList.remove('hidden');
  });
  document.getElementById('btnCloseMemory').addEventListener('click', closeMem);
  backdrop.addEventListener('click', closeMem);

  const tabH = document.getElementById('tabHabits');
  const tabL = document.getElementById('tabLogs');
  const tabLn = document.getElementById('tabLearn');
  const panH = document.getElementById('panelHabits');
  const panL = document.getElementById('panelLogs');
  const panLn = document.getElementById('panelLearn');
  const activeTabCls = 'py-2 px-2 rounded-lg text-[11px] font-semibold bg-cyan-500/20 text-cyan-200 border border-cyan-400/30 transition';
  const idleTabCls = 'py-2 px-2 rounded-lg text-[11px] font-semibold text-slate-400 hover:text-cyan-200 transition';

  function switchMemoryTab(which) {
    panH.classList.toggle('hidden', which !== 'habits');
    panL.classList.toggle('hidden', which !== 'logs');
    panLn.classList.toggle('hidden', which !== 'learn');
    tabH.className = which === 'habits' ? activeTabCls : idleTabCls;
    tabL.className = which === 'logs' ? activeTabCls : idleTabCls;
    tabLn.className = which === 'learn' ? activeTabCls : idleTabCls;
  }
  tabH.addEventListener('click', () => switchMemoryTab('habits'));
  tabL.addEventListener('click', () => switchMemoryTab('logs'));
  tabLn.addEventListener('click', () => switchMemoryTab('learn'));

  document.getElementById('learningsList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-del-learn]');
    if (!btn) return;
    state.learnings = (state.learnings || []).filter((item) => item.id !== btn.getAttribute('data-del-learn'));
    saveState();
    renderLearnings();
  });

  const learnFileInp = document.getElementById('learnFileInput');
  const learnTextInp = document.getElementById('learnTextInput');
  const learnUrlInp = document.getElementById('learnUrlInput');
  const btnLearnSub = document.getElementById('btnLearnSubmit');

  document.getElementById('btnPickLearnFile').addEventListener('click', () => learnFileInp.click());
  learnFileInp.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      btnLearnSub.disabled = true;
      btnLearnSub.textContent = 'Đang đọc file...';
      const ok = await analyzeAndLearnContent(`File: ${file.name}`, String(reader.result || ''));
      btnLearnSub.disabled = false;
      btnLearnSub.textContent = 'Phân tích & Học ngay';
      learnFileInp.value = '';
      if (ok) showToast(`Đã học xong từ file ${file.name}.`);
    };
    reader.readAsText(file, 'utf-8');
  });

  document.getElementById('btnLearnFromUrl').addEventListener('click', async () => {
    const url = learnUrlInp.value.trim();
    if (!url || !/^https?:\/\//i.test(url)) return showToast('Vui lòng nhập link bắt đầu bằng https://');
    const btnUrl = document.getElementById('btnLearnFromUrl');
    btnUrl.disabled = true;
    btnUrl.textContent = 'Đang tải...';
    try {
      const res = await fetch(`https://r.jina.ai/${url}`);
      if (!res.ok) throw new Error('Blocked');
      const txt = await res.text();
      if (txt.trim().length < 30) throw new Error('Empty');
      const ok = await analyzeAndLearnContent('Link bài viết', txt);
      if (ok) {
        learnUrlInp.value = '';
        showToast('Đã đọc và học xong từ link.');
      }
    } catch (err) {
      showToast('Trang này chặn đọc tự động — hãy copy chữ dán vào ô bên dưới nhé.');
    } finally {
      btnUrl.disabled = false;
      btnUrl.textContent = 'Đọc link';
    }
  });

  btnLearnSub.addEventListener('click', async () => {
    const txt = learnTextInp.value.trim();
    if (!txt) return showToast('Hãy dán nội dung hoặc chọn file trước.');
    btnLearnSub.disabled = true;
    btnLearnSub.textContent = 'Đang phân tích...';
    const ok = await analyzeAndLearnContent('Chia sẻ', txt);
    btnLearnSub.disabled = false;
    btnLearnSub.textContent = 'Phân tích & Học ngay';
    if (ok) {
      learnTextInp.value = '';
      showToast('AI đã học xong văn phong & ý chính.');
    }
  });

  document.getElementById('btnExportLearnings').addEventListener('click', () => {
    const items = state.learnings || [];
    if (items.length === 0) return showToast('Chưa có dữ liệu học tập để lưu.');
    const blob = new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'an_ai_hoc_tap.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    showToast('Đã tải xuống tệp an_ai_hoc_tap.json.');
  });

  const impLearnInp = document.getElementById('importLearnFileInput');
  document.getElementById('btnImportLearnings').addEventListener('click', () => impLearnInp.click());
  impLearnInp.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const arr = JSON.parse(String(reader.result || '[]'));
        if (!Array.isArray(arr)) throw new Error('Invalid');
        state.learnings = arr.concat(state.learnings || []).slice(0, 25);
        saveState();
        renderLearnings();
        showToast('Đã nạp dữ liệu học tập từ file.');
      } catch (err) {
        showToast('File JSON học tập không hợp lệ.');
      }
      impLearnInp.value = '';
    };
    reader.readAsText(file, 'utf-8');
  });

  document.getElementById('habitsList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-del-habit]');
    if (!btn) return;
    state.habits = state.habits.filter((h) => h.id !== btn.getAttribute('data-del-habit'));
    saveState();
    renderHabits();
  });

  document.getElementById('manualHabitForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const cat = document.getElementById('manualHabitCategory').value;
    const inp = document.getElementById('manualHabitInput');
    const val = inp.value.trim();
    if (!val) return;
    if (addHabit(cat, val)) {
      inp.value = '';
      showToast(`Đã lưu vào bộ nhớ (${cat}).`);
    } else {
      showToast('Ghi nhớ này đã có sẵn.');
    }
  });

  const btnSaveSess = document.getElementById('btnSaveSession');
  btnSaveSess.addEventListener('click', async () => {
    if (state.messages.length === 0) return showToast('Chưa có lời thoại nào để lưu.');
    const msgsSnapshot = state.messages.slice();
    const firstUser = msgsSnapshot.find((m) => m.role === 'user');
    let summaryText = firstUser ? `"${firstUser.text.slice(0, 60)}"` : 'Cuộc trò chuyện ngắn';

    if ((state.geminiApiKey || '').trim()) {
      btnSaveSess.disabled = true;
      const origHtml = btnSaveSess.innerHTML;
      btnSaveSess.innerHTML = '<span>Đang tóm tắt &amp; học thói quen...</span>';
      try {
        await extractSmartMemoryWithGemini(msgsSnapshot.slice(-12));
        const convoText = msgsSnapshot.slice(-12).map((m) => `${m.role === 'user' ? state.userName : state.aiName}: ${m.text}`).join('\n');
        const aiSum = await callGeminiSimplePrompt(`Tóm tắt ngắn gọn trong 1-2 câu (tiếng Việt, không markdown) nội dung chính và cảm xúc của cuộc trò chuyện sau:\n${convoText}`);
        if (aiSum) summaryText = aiSum;
      } finally {
        btnSaveSess.disabled = false;
        btnSaveSess.innerHTML = origHtml;
      }
    }

    state.logs.unshift({
      id: 'l_' + Date.now(),
      dateLabel: new Date().toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }),
      msgCount: msgsSnapshot.length,
      summary: summaryText
    });
    state.messages = [];
    isConversationAwake = false;
    userTurnCountSinceMemory = 0;
    clearTimeout(awakeTimer);
    saveState();
    renderLogs();
    renderLearnings();
    renderMessages();
    updateUiLabels();
    showToast('Đã lưu nhật ký & cập nhật bộ nhớ.');
  });

  const modal = document.getElementById('settingsModal');
  const inpAi = document.getElementById('inputAiName');
  const inpUser = document.getElementById('inputUserName');
  const selPers = document.getElementById('selectPersonality');
  const inpGroqKey = document.getElementById('inputGroqKey');
  const selGroqModel = document.getElementById('selectGroqModel');
  const inpGemKey = document.getElementById('inputGeminiKey');
  const selGemModel = document.getElementById('selectGeminiModel');
  const inpWeatherKey = document.getElementById('inputWeatherKey');
  const inpDefCity = document.getElementById('inputDefaultCity');
  const selVoice = document.getElementById('selectVoice');
  const rngRate = document.getElementById('rangeVoiceRate');
  const rngPitch = document.getElementById('rangeVoicePitch');
  const inpElevenKey = document.getElementById('inputElevenKey');
  const inpElevenVoice = document.getElementById('inputElevenVoiceId');
  const selElevenModel = document.getElementById('selectElevenModel');
  const inpSupaUrl = document.getElementById('inputSupabaseUrl');
  const inpSupaKey = document.getElementById('inputSupabaseKey');
  const inpSyncId = document.getElementById('inputSyncId');

  rngRate.addEventListener('input', () => { document.getElementById('voiceRateValue').textContent = Number(rngRate.value).toFixed(2) + 'x'; });
  rngPitch.addEventListener('input', () => { document.getElementById('voicePitchValue').textContent = Number(rngPitch.value).toFixed(2); });

  const btnCopySql = document.getElementById('btnCopySupabaseSql');
  if (btnCopySql) {
    btnCopySql.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(SUPABASE_SETUP_SQL);
        showToast('Đã sao chép lệnh SQL tạo bảng Supabase!');
      } catch (e) {
        showToast('Không sao chép được tự động, xem lệnh SQL trong README.md.');
      }
    });
  }

  const btnSyncNow = document.getElementById('btnSyncNow');
  if (btnSyncNow) {
    btnSyncNow.addEventListener('click', async () => {
      state.supabaseUrl = inpSupaUrl.value.trim();
      state.supabaseKey = inpSupaKey.value.trim();
      state.syncId = inpSyncId.value.trim();
      saveState();
      await syncNow(false);
    });
  }

  document.getElementById('btnTestVoice').addEventListener('click', () => {
    unlockAudioPlayback();
    state.voiceURI = selVoice.value;
    state.voiceRate = Number(rngRate.value);
    state.voicePitch = Number(rngPitch.value);
    const svProv = document.getElementById('selectTtsProvider');
    if (svProv) state.ttsProvider = svProv.value;
    const svAzV = document.getElementById('selectAzureVoice');
    if (svAzV) { state.azureSpeechVoice = svAzV.value; state.edgeTtsVoice = svAzV.value; }
    const svGoV = document.getElementById('selectGoogleTtsVoice');
    if (svGoV) state.googleTtsVoice = svGoV.value;
    const svAzK = document.getElementById('inputAzureSpeechKey');
    if (svAzK) state.azureSpeechKey = svAzK.value.trim();
    const svAzR = document.getElementById('inputAzureSpeechRegion');
    if (svAzR) state.azureSpeechRegion = svAzR.value.trim() || 'southeastasia';
    const svGoK = document.getElementById('inputGoogleTtsKey');
    if (svGoK) state.googleTtsKey = svGoK.value.trim();
    const svEdge = document.getElementById('inputEdgeTtsUrl');
    if (svEdge) state.edgeTtsUrl = svEdge.value.trim();
    state.elevenApiKey = inpElevenKey.value.trim();
    state.elevenVoiceId = inpElevenVoice.value.trim() || 'EXAVITQu4vr4xnSDxMaL';
    state.elevenModel = selElevenModel.value;
    const togAutoSave = document.getElementById('toggleElevenAutoVoice');
    if (togAutoSave) state.elevenAutoSwitchVoice = togAutoSave.checked;
    const selMainSave = document.getElementById('selectElevenVoiceMain');
    if (selMainSave && selMainSave.value) state.elevenVoiceId = selMainSave.value;
    const selStorySave = document.getElementById('selectElevenVoiceStory');
    if (selStorySave) state.elevenVoiceStoryId = selStorySave.value;
    const selComfortSave = document.getElementById('selectElevenVoiceComfort');
    if (selComfortSave) state.elevenVoiceComfortId = selComfortSave.value;
    state.supabaseUrl = inpSupaUrl.value.trim();
    state.supabaseKey = inpSupaKey.value.trim();
    state.syncId = inpSyncId.value.trim();
    speakText(`Chào ${inpUser.value.trim() || state.userName}, hệ thống giọng nói đã sẵn sàng.`);
  });

  // Chuyển tab trong modal Cài đặt & nút hiện/ẩn API Key
  const switchSettingsTab = (tabName) => {
    const map = { voice: 'settingsTabVoice', keys: 'settingsTabKeys', cloud: 'settingsTabCloud' };
    Object.entries(map).forEach(([k, id]) => {
      const panel = document.getElementById(id);
      if (panel) panel.classList.toggle('hidden', k !== tabName);
    });
    document.querySelectorAll('[data-settings-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.settingsTab === tabName);
    });
  };
  document.querySelectorAll('[data-settings-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchSettingsTab(btn.dataset.settingsTab));
  });
  document.querySelectorAll('[data-toggle-secret]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.toggleSecret);
      if (!target) return;
      const isPwd = target.type === 'password';
      target.type = isPwd ? 'text' : 'password';
      btn.innerHTML = `<i data-lucide="${isPwd ? 'eye-off' : 'eye'}" class="w-3.5 h-3.5"></i>`;
      if (window.lucide) window.lucide.createIcons();
    });
  });

  document.getElementById('btnOpenSettings').addEventListener('click', () => {
    switchSettingsTab('voice');
    populateVoiceDropdown();
    inpAi.value = state.aiName;
    inpUser.value = state.userName;
    selPers.value = state.personality;
    if (inpGroqKey) inpGroqKey.value = state.groqApiKey || '';
    if (selGroqModel) selGroqModel.value = state.groqModel || 'llama-3.3-70b-versatile';
    inpGemKey.value = state.geminiApiKey || '';
    selGemModel.value = state.geminiModel || 'gemini-3.8-flash';
    const togLiveRead = document.getElementById('toggleLiveReadLookup');
    if (togLiveRead) togLiveRead.checked = state.liveReadLookup !== false;
    const togYt = document.getElementById('toggleYoutubeMusic');
    if (togYt) togYt.checked = state.youtubeMusicEnabled !== false;
    const inpYtKey = document.getElementById('inputYoutubeKey');
    if (inpYtKey) inpYtKey.value = state.youtubeApiKey || '';
    inpWeatherKey.value = state.weatherApiKey || '';
    inpDefCity.value = state.defaultCity || 'Hanoi';
    selVoice.value = state.voiceURI || '';
    rngRate.value = state.voiceRate;
    rngPitch.value = state.voicePitch;
    inpElevenKey.value = state.elevenApiKey || '';
    inpElevenVoice.value = state.elevenVoiceId || 'EXAVITQu4vr4xnSDxMaL';
    const togAutoVoice = document.getElementById('toggleElevenAutoVoice');
    if (togAutoVoice) togAutoVoice.checked = state.elevenAutoSwitchVoice !== false;
    const elTtsProv = document.getElementById('selectTtsProvider');
    if (elTtsProv) elTtsProv.value = state.ttsProvider || 'auto';
    const elSttProv = document.getElementById('selectSttProvider');
    if (elSttProv) elSttProv.value = state.sttProvider || 'auto';
    const elSttSil = document.getElementById('inputSttSilenceMs');
    if (elSttSil) elSttSil.value = String(state.sttSilenceMs || 2100);
    const elWhisperMod = document.getElementById('selectWhisperModel');
    if (elWhisperMod) elWhisperMod.value = state.whisperModel || 'whisper-large-v3-turbo';
    const elAzVoice = document.getElementById('selectAzureVoice');
    if (elAzVoice) elAzVoice.value = state.azureSpeechVoice || 'vi-VN-HoaiMyNeural';
    const elGoVoice = document.getElementById('selectGoogleTtsVoice');
    if (elGoVoice) elGoVoice.value = state.googleTtsVoice || 'vi-VN-Neural2-A';
    const elAzKey = document.getElementById('inputAzureSpeechKey');
    if (elAzKey) elAzKey.value = state.azureSpeechKey || '';
    const elAzReg = document.getElementById('inputAzureSpeechRegion');
    if (elAzReg) elAzReg.value = state.azureSpeechRegion || 'southeastasia';
    const elGoKey = document.getElementById('inputGoogleTtsKey');
    if (elGoKey) elGoKey.value = state.googleTtsKey || '';
    const elEdgeUrl = document.getElementById('inputEdgeTtsUrl');
    if (elEdgeUrl) elEdgeUrl.value = state.edgeTtsUrl || '/api/edge-tts';
    if (typeof populateElevenVoiceDropdowns === 'function') populateElevenVoiceDropdowns();
    selElevenModel.value = state.elevenModel || 'eleven_flash_v2_5';
    inpSupaUrl.value = state.supabaseUrl || '';
    inpSupaKey.value = state.supabaseKey || '';
    inpSyncId.value = state.syncId || '';
    if (typeof updateSyncStatusUi === 'function') {
      if (isCloudSyncConfigured()) {
        const lbl = state.lastSyncAt ? `Đã đồng bộ lần cuối: ${new Date(state.lastSyncAt).toLocaleString('vi-VN')}` : 'Sẵn sàng đồng bộ đám mây.';
        updateSyncStatusUi(lbl);
      } else {
        updateSyncStatusUi('Chưa cấu hình Cloud Sync.');
      }
    }
    document.getElementById('voiceRateValue').textContent = Number(state.voiceRate).toFixed(2) + 'x';
    document.getElementById('voicePitchValue').textContent = Number(state.voicePitch).toFixed(2);
    modal.classList.remove('hidden');
  });
  document.getElementById('btnCloseSettings').addEventListener('click', () => modal.classList.add('hidden'));

  document.getElementById('btnExportConfig').addEventListener('click', async () => {
    const payload = JSON.stringify({
      aiName: inpAi.value.trim() || state.aiName,
      userName: inpUser.value.trim() || state.userName,
      personality: selPers.value,
      groqApiKey: inpGroqKey ? inpGroqKey.value.trim() : (state.groqApiKey || ''),
      groqModel: selGroqModel ? selGroqModel.value : (state.groqModel || 'llama-3.3-70b-versatile'),
      geminiApiKey: inpGemKey.value.trim(),
      geminiModel: selGemModel.value,
      liveReadLookup: (document.getElementById('toggleLiveReadLookup') ? document.getElementById('toggleLiveReadLookup').checked : state.liveReadLookup !== false),
      youtubeMusicEnabled: (document.getElementById('toggleYoutubeMusic') ? document.getElementById('toggleYoutubeMusic').checked : state.youtubeMusicEnabled !== false),
      youtubeApiKey: (document.getElementById('inputYoutubeKey') ? document.getElementById('inputYoutubeKey').value.trim() : (state.youtubeApiKey || '')),
      weatherApiKey: inpWeatherKey.value.trim(),
      defaultCity: inpDefCity.value.trim() || 'Hanoi',
      voiceURI: selVoice.value,
      voiceRate: Number(rngRate.value),
      voicePitch: Number(rngPitch.value),
      ttsProvider: (document.getElementById('selectTtsProvider') ? document.getElementById('selectTtsProvider').value : (state.ttsProvider || 'auto')),
      sttProvider: (document.getElementById('selectSttProvider') ? document.getElementById('selectSttProvider').value : (state.sttProvider || 'auto')),
      sttSilenceMs: (document.getElementById('inputSttSilenceMs') ? Math.min(3500, Math.max(1400, Number(document.getElementById('inputSttSilenceMs').value) || 2100)) : (state.sttSilenceMs || 2100)),
      whisperModel: (document.getElementById('selectWhisperModel') ? document.getElementById('selectWhisperModel').value : (state.whisperModel || 'whisper-large-v3-turbo')),
      edgeTtsUrl: (document.getElementById('inputEdgeTtsUrl') ? document.getElementById('inputEdgeTtsUrl').value.trim() : (state.edgeTtsUrl || '/api/edge-tts')),
      azureSpeechKey: (document.getElementById('inputAzureSpeechKey') ? document.getElementById('inputAzureSpeechKey').value.trim() : (state.azureSpeechKey || '')),
      azureSpeechRegion: (document.getElementById('inputAzureSpeechRegion') ? document.getElementById('inputAzureSpeechRegion').value.trim() : (state.azureSpeechRegion || 'southeastasia')),
      azureSpeechVoice: (document.getElementById('selectAzureVoice') ? document.getElementById('selectAzureVoice').value : (state.azureSpeechVoice || 'vi-VN-HoaiMyNeural')),
      googleTtsKey: (document.getElementById('inputGoogleTtsKey') ? document.getElementById('inputGoogleTtsKey').value.trim() : (state.googleTtsKey || '')),
      googleTtsVoice: (document.getElementById('selectGoogleTtsVoice') ? document.getElementById('selectGoogleTtsVoice').value : (state.googleTtsVoice || 'vi-VN-Neural2-A')),
      elevenApiKey: inpElevenKey.value.trim(),
      elevenVoiceId: inpElevenVoice.value.trim() || 'EXAVITQu4vr4xnSDxMaL',
      elevenModel: selElevenModel.value,
      elevenAutoSwitchVoice: (document.getElementById('toggleElevenAutoVoice') ? document.getElementById('toggleElevenAutoVoice').checked : state.elevenAutoSwitchVoice !== false),
      elevenVoiceStoryId: (document.getElementById('selectElevenVoiceStory') ? document.getElementById('selectElevenVoiceStory').value : (state.elevenVoiceStoryId || '')),
      elevenVoiceComfortId: (document.getElementById('selectElevenVoiceComfort') ? document.getElementById('selectElevenVoiceComfort').value : (state.elevenVoiceComfortId || '')),
      supabaseUrl: inpSupaUrl.value.trim(),
      supabaseKey: inpSupaKey.value.trim(),
      syncId: inpSyncId.value.trim(),
      habits: state.habits
    });
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(payload);
      } else {
        const ta = document.createElement('textarea');
        ta.value = payload;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, 99999);
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      showToast('Đã sao chép cấu hình để dán sang thiết bị khác.');
    } catch (e) {
      showToast('Không thể tự sao chép, hãy kiểm tra quyền clipboard.');
    }
  });

  const importWrap = document.getElementById('importConfigWrap');
  const importInput = document.getElementById('importConfigInput');
  document.getElementById('btnToggleImport').addEventListener('click', () => {
    importWrap.classList.toggle('hidden');
  });

  document.getElementById('btnApplyImport').addEventListener('click', () => {
    try {
      const parsed = JSON.parse(importInput.value.trim());
      if (!parsed || typeof parsed !== 'object') throw new Error('Invalid');
      state = {
        ...state,
        aiName: parsed.aiName || state.aiName,
        userName: parsed.userName || state.userName,
        personality: parsed.personality || state.personality,
        groqApiKey: parsed.groqApiKey !== undefined ? String(parsed.groqApiKey).trim() : (state.groqApiKey || ''),
        groqModel: parsed.groqModel || state.groqModel || 'llama-3.3-70b-versatile',
        geminiApiKey: parsed.geminiApiKey || '',
        geminiModel: parsed.geminiModel || state.geminiModel,
        liveReadLookup: parsed.liveReadLookup !== undefined ? Boolean(parsed.liveReadLookup) : state.liveReadLookup !== false,
        youtubeMusicEnabled: parsed.youtubeMusicEnabled !== undefined ? Boolean(parsed.youtubeMusicEnabled) : state.youtubeMusicEnabled !== false,
        youtubeApiKey: parsed.youtubeApiKey !== undefined ? String(parsed.youtubeApiKey).trim() : (state.youtubeApiKey || ''),
        weatherApiKey: parsed.weatherApiKey || '',
        defaultCity: parsed.defaultCity || state.defaultCity,
        voiceURI: parsed.voiceURI || '',
        voiceRate: Number(parsed.voiceRate) || 0.96,
        voicePitch: Number(parsed.voicePitch) || 1.03,
        ttsProvider: parsed.ttsProvider || state.ttsProvider || 'auto',
        sttProvider: parsed.sttProvider || state.sttProvider || 'auto',
        sttSilenceMs: Math.min(3500, Math.max(1400, Number(parsed.sttSilenceMs) || state.sttSilenceMs || 2100)),
        whisperModel: parsed.whisperModel === 'whisper-large-v3' ? 'whisper-large-v3' : (state.whisperModel || 'whisper-large-v3-turbo'),
        edgeTtsUrl: parsed.edgeTtsUrl !== undefined ? String(parsed.edgeTtsUrl).trim() : (state.edgeTtsUrl || '/api/edge-tts'),
        azureSpeechKey: parsed.azureSpeechKey !== undefined ? String(parsed.azureSpeechKey).trim() : (state.azureSpeechKey || ''),
        azureSpeechRegion: parsed.azureSpeechRegion || state.azureSpeechRegion || 'southeastasia',
        azureSpeechVoice: parsed.azureSpeechVoice || state.azureSpeechVoice || 'vi-VN-HoaiMyNeural',
        googleTtsKey: parsed.googleTtsKey !== undefined ? String(parsed.googleTtsKey).trim() : (state.googleTtsKey || ''),
        googleTtsVoice: parsed.googleTtsVoice || state.googleTtsVoice || 'vi-VN-Neural2-A',
        elevenApiKey: parsed.elevenApiKey || '',
        elevenVoiceId: parsed.elevenVoiceId || 'EXAVITQu4vr4xnSDxMaL',
        elevenModel: parsed.elevenModel || 'eleven_flash_v2_5',
        elevenAutoSwitchVoice: parsed.elevenAutoSwitchVoice !== undefined ? Boolean(parsed.elevenAutoSwitchVoice) : state.elevenAutoSwitchVoice !== false,
        elevenVoiceStoryId: parsed.elevenVoiceStoryId !== undefined ? String(parsed.elevenVoiceStoryId).trim() : (state.elevenVoiceStoryId || ''),
        elevenVoiceComfortId: parsed.elevenVoiceComfortId !== undefined ? String(parsed.elevenVoiceComfortId).trim() : (state.elevenVoiceComfortId || ''),
        supabaseUrl: parsed.supabaseUrl !== undefined ? parsed.supabaseUrl : (state.supabaseUrl || ''),
        supabaseKey: parsed.supabaseKey !== undefined ? parsed.supabaseKey : (state.supabaseKey || ''),
        syncId: parsed.syncId !== undefined ? parsed.syncId : (state.syncId || ''),
        habits: Array.isArray(parsed.habits) ? parsed.habits : state.habits
      };
      saveState();
      inpAi.value = state.aiName;
      inpUser.value = state.userName;
      selPers.value = state.personality;
      if (inpGroqKey) inpGroqKey.value = state.groqApiKey || '';
      if (selGroqModel) selGroqModel.value = state.groqModel || 'llama-3.3-70b-versatile';
      inpGemKey.value = state.geminiApiKey;
      selGemModel.value = state.geminiModel;
      const togLiveImp = document.getElementById('toggleLiveReadLookup');
      if (togLiveImp) togLiveImp.checked = state.liveReadLookup !== false;
      const togYtImp = document.getElementById('toggleYoutubeMusic');
      if (togYtImp) togYtImp.checked = state.youtubeMusicEnabled !== false;
      const inpYtImp = document.getElementById('inputYoutubeKey');
      if (inpYtImp) inpYtImp.value = state.youtubeApiKey || '';
      inpWeatherKey.value = state.weatherApiKey;
      inpDefCity.value = state.defaultCity;
      selVoice.value = state.voiceURI;
      rngRate.value = state.voiceRate;
      rngPitch.value = state.voicePitch;
      inpElevenKey.value = state.elevenApiKey;
      inpElevenVoice.value = state.elevenVoiceId;
      selElevenModel.value = state.elevenModel;
      const togAutoImp = document.getElementById('toggleElevenAutoVoice');
      if (togAutoImp) togAutoImp.checked = state.elevenAutoSwitchVoice !== false;
      if (typeof populateElevenVoiceDropdowns === 'function') populateElevenVoiceDropdowns();
      inpSupaUrl.value = state.supabaseUrl || '';
      inpSupaKey.value = state.supabaseKey || '';
      inpSyncId.value = state.syncId || '';
      document.getElementById('voiceRateValue').textContent = Number(state.voiceRate).toFixed(2) + 'x';
      document.getElementById('voicePitchValue').textContent = Number(state.voicePitch).toFixed(2);
      updateUiLabels();
      renderHabits();
      renderMessages();
      importInput.value = '';
      importWrap.classList.add('hidden');
      showToast('Đã nhập cấu hình thành công.');
    } catch (e) {
      showToast('Chuỗi cấu hình JSON không hợp lệ.');
    }
  });
  document.getElementById('btnSaveSettings').addEventListener('click', () => {
    state.aiName = inpAi.value.trim() || 'An';
    state.userName = inpUser.value.trim() || 'Bạn';
    state.personality = selPers.value;
    if (inpGroqKey) state.groqApiKey = inpGroqKey.value.trim();
    if (selGroqModel) state.groqModel = selGroqModel.value;
    state.geminiApiKey = inpGemKey.value.trim();
    state.geminiModel = selGemModel.value;
    const togLiveReadSave = document.getElementById('toggleLiveReadLookup');
    if (togLiveReadSave) state.liveReadLookup = togLiveReadSave.checked;
    const togYtSave = document.getElementById('toggleYoutubeMusic');
    if (togYtSave) state.youtubeMusicEnabled = togYtSave.checked;
    const inpYtKeySave = document.getElementById('inputYoutubeKey');
    if (inpYtKeySave) state.youtubeApiKey = inpYtKeySave.value.trim();
    state.weatherApiKey = inpWeatherKey.value.trim();
    state.defaultCity = inpDefCity.value.trim() || 'Hanoi';
    state.voiceURI = selVoice.value;
    state.voiceRate = Number(rngRate.value);
    state.voicePitch = Number(rngPitch.value);
    state.elevenApiKey = inpElevenKey.value.trim();
    state.elevenVoiceId = inpElevenVoice.value.trim() || 'EXAVITQu4vr4xnSDxMaL';
    state.elevenModel = selElevenModel.value;
    saveState();
    updateUiLabels();
    renderMessages();
    modal.classList.add('hidden');
    showToast('Đã lưu cài đặt.');
  });

  const btnLoadVoices = document.getElementById('btnLoadElevenVoices');
  if (btnLoadVoices) {
    btnLoadVoices.addEventListener('click', () => {
      if (typeof fetchElevenLabsVoices === 'function') {
        fetchElevenLabsVoices(inpElevenKey.value.trim());
      }
    });
  }
  const selMainVoice = document.getElementById('selectElevenVoiceMain');
  if (selMainVoice) {
    selMainVoice.addEventListener('change', () => {
      if (selMainVoice.value) inpElevenVoice.value = selMainVoice.value;
    });
  }
  const bindPreview = (btnId, getId) => {
    const b = document.getElementById(btnId);
    if (!b) return;
    b.addEventListener('click', () => {
      if (typeof previewElevenVoice === 'function') previewElevenVoice(getId());
    });
  };
  bindPreview('btnPreviewVoiceMain', () => (selMainVoice && selMainVoice.value) || inpElevenVoice.value.trim());
  bindPreview('btnPreviewVoiceStory', () => {
    const sEl = document.getElementById('selectElevenVoiceStory');
    return (sEl && sEl.value) || inpElevenVoice.value.trim();
  });
  bindPreview('btnPreviewVoiceComfort', () => {
    const cEl = document.getElementById('selectElevenVoiceComfort');
    return (cEl && cEl.value) || inpElevenVoice.value.trim();
  });

  let resetArmed = false;
  const btnReset = document.getElementById('btnResetConfirm');
  btnReset.addEventListener('click', () => {
    if (!resetArmed) {
      resetArmed = true;
      btnReset.textContent = 'Bấm lần nữa để xác nhận xóa';
      setTimeout(() => { resetArmed = false; btnReset.textContent = 'Xóa toàn bộ trí nhớ'; }, 3500);
      return;
    }
    resetArmed = false;
    btnReset.textContent = 'Xóa toàn bộ trí nhớ';
    state = { ...DEFAULT_STATE };
    isConversationAwake = false;
    clearTimeout(awakeTimer);
    saveState();
    updateUiLabels();
    renderHabits();
    renderLogs();
    renderMessages();
    modal.classList.add('hidden');
    showToast('Đã làm mới toàn bộ trí nhớ.');
  });
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}
