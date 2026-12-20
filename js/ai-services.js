// @version v2026.12.20-bargain-ui | @updated 2026-12-20 21:01+07
// Định tuyến thông minh, Gemini Live API (WebSocket), REST + Google Search, Học tập, Thời tiết & Định vị

function addHabit(category, content) {
  const trimmed = content.trim();
  if (!trimmed) return false;
  if (state.habits.some((h) => h.content.toLowerCase() === trimmed.toLowerCase())) return false;
  state.habits.unshift({
    id: 'h_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
    category,
    content: trimmed,
    learnedAt: new Date().toISOString()
  });
  saveState();
  renderHabits();
  return true;
}

function extractHabitsFromText(text) {
  const lower = text.toLowerCase();
  const learned = [];
  const isQuestion = /\?$/.test(text.trim()) || /\b(gì|nào|đâu|ai|sao)\b/i.test(lower);

  if (!isQuestion) {
    const nameMatch = text.match(/(?:mình tên là|tôi tên là|gọi mình là)\s+([A-Za-zÀ-ỹ]+(?:\s+[A-Za-zÀ-ỹ]+){0,2})/i);
    if (nameMatch && nameMatch[1]) {
      const n = nameMatch[1].trim().replace(/[.,!?]+$/, '');
      if (n.length >= 2 && n.length <= 25) {
        state.userName = n;
        if (addHabit('Tên gọi', `Tên của bạn là ${n}`)) learned.push(`Tên: ${n}`);
      }
    }
  }

  const likeMatch = text.match(/(?:mình thích|tôi thích|rất thích|hay uống|thích uống|thích ăn|ghiền|mê)\s+([^.,;!?]+?)(?=\s+(?:nhưng|mà|vì|nên|rồi)\b|[.,;!?]|$)/i);
  if (!isQuestion && likeMatch && likeMatch[1]) {
    const item = likeMatch[1].trim();
    if (item.length >= 3 && item.length <= 60 && addHabit('Sở thích', `Thích ${item}`)) learned.push(`Thích ${item}`);
  }
  if ((lower.includes('thức khuya') || lower.includes('ngủ muộn')) && addHabit('Giờ giấc', 'Hay thức khuya')) {
    learned.push('Hay thức khuya');
  }
  if ((lower.includes('buồn') || lower.includes('mệt') || lower.includes('áp lực')) && addHabit('Tâm trạng', 'Từng chia sẻ thấy mệt/áp lực')) {
    learned.push('Ghi nhận tâm trạng');
  }
  return learned;
}


async function fetchOpenWeatherByCoordsOrCity(geo) {
  const key = (state.weatherApiKey || '').trim();
  if (!key) return null;
  const query = geo
    ? `lat=${geo.lat}&lon=${geo.lon}`
    : `q=${encodeURIComponent((state.defaultCity || 'Hanoi').trim())}`;
  try {
    const res = await fetch(`https://api.openweathermap.org/data/2.5/weather?${query}&appid=${encodeURIComponent(key)}&units=metric&lang=vi`);
    if (!res.ok) return { error: `Lỗi OpenWeatherMap (${res.status})` };
    const data = await res.json();
    const weatherItem = data.weather && data.weather[0] ? data.weather[0] : {};
    const iconCode = weatherItem.icon || '02d';
    return {
      city: data.name || state.defaultCity || 'Khu vực của bạn',
      temp: data.main ? data.main.temp : null,
      feelsLike: data.main && data.main.feels_like !== undefined ? data.main.feels_like : null,
      tempMin: data.main && data.main.temp_min !== undefined ? data.main.temp_min : null,
      tempMax: data.main && data.main.temp_max !== undefined ? data.main.temp_max : null,
      humidity: data.main ? data.main.humidity : null,
      windKmh: data.wind && data.wind.speed !== undefined ? Math.round(data.wind.speed * 3.6) : null,
      visibilityKm: data.visibility !== undefined ? Math.round((data.visibility / 1000) * 10) / 10 : null,
      description: weatherItem.description || '',
      weatherId: weatherItem.id || 800,
      iconCode,
      isDay: !String(iconCode).endsWith('n'),
      source: geo ? 'gps' : 'city'
    };
  } catch (e) {
    return { error: 'Không kết nối được dịch vụ thời tiết.' };
  }
}

let currentAddress = null;

async function getBrowserCoords(forceFresh = false) {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return currentGeo;
  const tryPos = (highAcc, timeoutMs, maxAgeMs) => new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        accuracy: pos.coords.accuracy || null
      }),
      () => resolve(null),
      { timeout: timeoutMs, maximumAge: maxAgeMs, enableHighAccuracy: highAcc }
    );
  });
  let geo = await tryPos(true, 9000, forceFresh ? 0 : 15000);
  if (!geo) {
    geo = await tryPos(false, 5000, 60000);
  }
  if (geo) currentGeo = geo;
  return forceFresh ? (geo || currentGeo) : currentGeo;
}

async function getCurrentAddress() {
  const geo = await getBrowserCoords(true);
  if (!geo) return { error: 'Bạn chưa bật hoặc chưa cấp quyền vị trí (GPS) cho trình duyệt nên mình chưa xác định được nơi bạn đang đứng.' };
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${geo.lat}&lon=${geo.lon}&accept-language=vi`);
    if (res.ok) {
      const data = await res.json();
      const a = data.address || {};
      const parts = [
        a.road || a.pedestrian || a.residential,
        a.suburb || a.quarter || a.neighbourhood || a.village,
        a.city_district || a.county || a.town,
        a.city || a.state
      ].filter((v, i, arr) => v && arr.indexOf(v) === i);
      const label = parts.join(', ') || data.display_name;
      if (label) {
        currentAddress = label;
        return { address: label, geo };
      }
    }
  } catch (e) {}
  return { address: `tọa độ ${geo.lat.toFixed(4)}, ${geo.lon.toFixed(4)}`, geo };
}

let weatherWatchId = null;

function stopWeatherLocationWatch() {
  if (weatherWatchId !== null && typeof navigator !== 'undefined' && navigator.geolocation && typeof navigator.geolocation.clearWatch === 'function') {
    try { navigator.geolocation.clearWatch(weatherWatchId); } catch (e) {}
  }
  weatherWatchId = null;
}

function startWeatherLocationWatch(onGeoUpdate) {
  stopWeatherLocationWatch();
  if (typeof navigator === 'undefined' || !navigator.geolocation || typeof navigator.geolocation.watchPosition !== 'function') {
    return false;
  }
  try {
    weatherWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        const nextGeo = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        const movedEnough = !currentGeo ||
          Math.abs(currentGeo.lat - nextGeo.lat) > 0.004 ||
          Math.abs(currentGeo.lon - nextGeo.lon) > 0.004;
        currentGeo = nextGeo;
        if (movedEnough && typeof onGeoUpdate === 'function') {
          onGeoUpdate(nextGeo);
        }
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 8000 }
    );
    return true;
  } catch (e) {
    return false;
  }
}

async function resolveShortGeoLabel(geo) {
  if (!geo) return null;
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&addressdetails=1&lat=${geo.lat}&lon=${geo.lon}&accept-language=vi`);
    if (!res.ok) return null;
    const data = await res.json();
    const a = data.address || {};
    const district = a.suburb || a.quarter || a.city_district || a.county || a.town || a.village || '';
    const city = a.city || a.state || a.province || '';
    const parts = [district, city].filter((v, i, arr) => v && arr.indexOf(v) === i);
    return parts.join(', ') || null;
  } catch (e) {
    return null;
  }
}


function wmoToWeatherId(code) {
  const c = Number(code) || 0;
  if (c === 0) return 800;
  if (c === 1 || c === 2) return 802;
  if (c === 3) return 804;
  if (c === 45 || c === 48) return 741;
  if (c >= 51 && c <= 57) return 300;
  if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return 501;
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 601;
  if (c >= 95) return 211;
  return 802;
}

function wmoToViDesc(code) {
  const c = Number(code) || 0;
  if (c === 0) return 'trời quang, nắng đẹp';
  if (c === 1) return 'ít mây';
  if (c === 2) return 'mây rải rác';
  if (c === 3) return 'nhiều mây';
  if (c === 45 || c === 48) return 'có sương mù';
  if (c >= 51 && c <= 57) return 'mưa phùn nhẹ';
  if (c >= 61 && c <= 65) return 'có mưa';
  if (c >= 66 && c <= 67) return 'mưa lạnh';
  if (c >= 71 && c <= 77) return 'có tuyết';
  if (c >= 80 && c <= 82) return 'mưa rào';
  if (c >= 95) return 'mưa giông, sấm chớp';
  return 'mây thay đổi';
}

async function fetchOpenMeteo7DayForecast(geo) {
  if (!geo) return [];
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=7`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    const d = data && data.daily;
    if (!d || !Array.isArray(d.time)) return [];
    return d.time.map((dateStr, idx) => {
      const code = d.weather_code ? d.weather_code[idx] : 2;
      const max = d.temperature_2m_max ? Math.round(d.temperature_2m_max[idx]) : null;
      const min = d.temperature_2m_min ? Math.round(d.temperature_2m_min[idx]) : null;
      const rainProb = d.precipitation_probability_max ? d.precipitation_probability_max[idx] : null;
      const dt = new Date(dateStr + 'T00:00:00');
      const dayLabel = idx === 0 ? 'Hôm nay'
        : (idx === 1 ? 'Mai'
          : dt.toLocaleDateString('vi-VN', { weekday: 'short' }));
      return {
        date: dateStr,
        dayLabel,
        weatherId: wmoToWeatherId(code),
        description: wmoToViDesc(code),
        tempMax: max,
        tempMin: min,
        rainProb
      };
    });
  } catch (e) {
    return [];
  }
}

const FALLBACK_STORIES_CATALOG = [
  { title: 'Cây tre trăm đốt', genre: 'Cổ tích', summary: 'Chàng nông dân hiền lành vượt qua thử thách của phú ông nhờ câu thần chú khắc nhập, khắc xuất.', url: '' },
  { title: 'Sự tích bánh chưng bánh giầy', genre: 'Cổ tích', summary: 'Lang Liêu dâng lên vua Hùng món bánh tượng trưng cho trời và đất, khởi nguồn hương vị Tết Việt.', url: '' },
  { title: 'Quán cà phê 11 giờ đêm', genre: 'Ru ngủ', summary: 'Một quán nhỏ giữa phố chỉ mở lúc khuya, nơi mỗi vị khách được lắng nghe cùng tách trà hoa cúc ấm.', url: '' },
  { title: 'Người gác đèn hải đăng', genre: 'Ru ngủ', summary: 'Tiếng sóng vỗ êm đềm quanh ngọn hải đăng cũ và những lá thư bình yên trôi dạt vào bờ.', url: '' },
  { title: 'Chuyến xe buýt cuối cùng', genre: 'Kinh dị nhẹ', summary: 'Lên nhầm chuyến xe muộn lúc 0 giờ qua con phố mờ sương, mọi hành khách đều lặng lẽ một cách kỳ lạ.', url: '' },
  { title: 'Con mèo biết nói tiếng người', genre: 'Truyện cười', summary: 'Chú mèo mướp bỗng nhiên phát biểu ý kiến về bữa tối và lịch làm việc của chủ nhà mỗi sáng.', url: '' },
  { title: 'Bản đồ hòn đảo mây', genre: 'Phiêu lưu', summary: 'Hai người bạn trẻ lần theo la bàn đồng cổ đi tìm hòn đảo chỉ xuất hiện sau những cơn mưa mùa hạ.', url: '' }
];

async function searchOrSuggestStory(queryText, genreHint = '', excludeList = []) {
  const cleanQ = String(queryText || '').trim();
  const genre = String(genreHint || '').trim();
  const excluded = Array.isArray(excludeList) ? excludeList.filter(Boolean).slice(-12) : [];
  const exNorm = new Set(excluded.map((s) => stripViTones(String(s)).trim()));
  const excludeNote = excluded.length ? ` KHÔNG chọn lại các truyện sau: ${excluded.join(', ')}.` : '';

  const gemKey = ((state && state.geminiApiKey) || '').trim();
  if (cleanQ && gemKey) {
    try {
      const model = (state && state.geminiModel) || 'gemini-3.8-flash';
      const prompt = `Tìm truyện tiếng Việt có tên hoặc chủ đề "${cleanQ}"${genre ? ` (thể loại ${genre})` : ''}.${excludeNote} Chỉ trả về JSON thuần: {"title":"Tên truyện","genre":"Thể loại ngắn","summary":"Tóm tắt hấp dẫn 1-2 câu","url":"https://... nếu tìm thấy nguồn đọc công khai, nếu không để rỗng"}`;
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(gemKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          tools: [{ google_search: {} }],
          generationConfig: { maxOutputTokens: 260, temperature: 0.4 }
        })
      });
      if (res.ok) {
        const data = await res.json();
        const parts = (((data.candidates || [])[0] || {}).content || {}).parts || [];
        const raw = parts.map((p) => p.text || '').join(' ');
        const m = raw.match(/\{[\s\S]*?\}/);
        if (m) {
          const parsed = JSON.parse(m[0]);
          if (parsed && parsed.title) {
            return {
              ok: true,
              title: String(parsed.title).trim(),
              genre: String(parsed.genre || genre || 'Truyện').trim(),
              summary: String(parsed.summary || '').trim() || 'Câu chuyện hay phù hợp để nghe thư giãn.',
              url: /^https?:\/\//i.test(String(parsed.url || '')) ? String(parsed.url).trim() : ''
            };
          }
        }
      }
    } catch (e) {}
  }

  const groqKey = ((state && state.groqApiKey) || '').trim();
  const prompt = cleanQ
    ? `Người dùng muốn nghe truyện về: "${cleanQ}"${genre ? ` (thể loại ${genre})` : ''}.${excludeNote} Hãy chọn 1 truyện cụ thể bằng tiếng Việt. Chỉ trả về JSON thuần: {"title":"Tên truyện","genre":"Thể loại ngắn","summary":"Tóm tắt 1-2 câu"}`
    : `Hãy gợi ý 1 truyện tiếng Việt hấp dẫn${genre ? ` thuộc thể loại ${genre}` : ' (ưu tiên cổ tích, ru ngủ, truyện ngắn sâu sắc)'}.${excludeNote} Chỉ trả về JSON thuần: {"title":"Tên truyện","genre":"Thể loại ngắn","summary":"Tóm tắt 1-2 câu"}`;

  if (groqKey) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${groqKey}` },
        body: JSON.stringify({
          model: (state && state.groqModel) || 'llama-3.3-70b-versatile',
          temperature: 0.8,
          max_tokens: 200,
          messages: [{ role: 'user', content: prompt }]
        })
      });
      if (res.ok) {
        const data = await res.json();
        const txt = (((data.choices || [])[0] || {}).message || {}).content || '';
        const m = txt.match(/\{[\s\S]*?\}/);
        if (m) {
          const parsed = JSON.parse(m[0]);
          if (parsed && parsed.title) {
            return {
              ok: true,
              title: String(parsed.title).trim(),
              genre: String(parsed.genre || genre || 'Truyện').trim(),
              summary: String(parsed.summary || '').trim(),
              url: ''
            };
          }
        }
      }
    } catch (e) {}
  }

  if (gemKey) {
    try {
      const model = (state && state.geminiModel) || 'gemini-3.8-flash';
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(gemKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: 200, temperature: 0.8 }
        })
      });
      if (res.ok) {
        const data = await res.json();
        const raw = (((((data.candidates || [])[0] || {}).content || {}).parts || [])[0] || {}).text || '';
        const m = raw.match(/\{[\s\S]*?\}/);
        if (m) {
          const parsed = JSON.parse(m[0]);
          if (parsed && parsed.title) {
            return {
              ok: true,
              title: String(parsed.title).trim(),
              genre: String(parsed.genre || genre || 'Truyện').trim(),
              summary: String(parsed.summary || '').trim(),
              url: ''
            };
          }
        }
      }
    } catch (e) {}
  }

  const matchesGenre = FALLBACK_STORIES_CATALOG.filter((s) => !genre || stripViTones(s.genre).includes(stripViTones(genre)));
  const pool = matchesGenre.length ? matchesGenre : FALLBACK_STORIES_CATALOG;
  const avail = pool.filter((s) => !exNorm.has(stripViTones(s.title).trim()));
  const pick = (avail.length ? avail : pool)[Math.floor(Math.random() * (avail.length || pool.length))];
  return { ok: true, ...pick };
}

async function generateStoryTextForReader(title, genre = '', summary = '') {
  const prompt = `Hãy kể đầy đủ, truyền cảm bằng tiếng Việt câu chuyện "${title}"${genre ? ` (thể loại: ${genre})` : ''}.${summary ? ` Ý chính: ${summary}.` : ''} Viết thành 4–6 đoạn văn rõ ràng, giàu hình ảnh, dễ nghe khi đọc thành tiếng (khoảng 18–26 câu), KHÔNG dùng markdown, KHÔNG dùng ký tự đặc biệt hay tiêu đề phụ.`;
  const groqKey = ((state && state.groqApiKey) || '').trim();
  if (groqKey) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${groqKey}` },
        body: JSON.stringify({
          model: (state && state.groqModel) || 'llama-3.3-70b-versatile',
          temperature: 0.75,
          max_tokens: 1600,
          messages: [{ role: 'user', content: prompt }]
        })
      });
      if (res.ok) {
        const data = await res.json();
        const txt = (((data.choices || [])[0] || {}).message || {}).content || '';
        if (txt.trim().length > 100) return txt.trim();
      }
    } catch (e) {}
  }
  const gemKey = ((state && state.geminiApiKey) || '').trim();
  if (gemKey) {
    try {
      const model = (state && state.geminiModel) || 'gemini-3.8-flash';
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(gemKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: 1600, temperature: 0.75 }
        })
      });
      if (res.ok) {
        const data = await res.json();
        const raw = (((((data.candidates || [])[0] || {}).content || {}).parts || [])[0] || {}).text || '';
        if (raw.trim().length > 100) return raw.trim();
      }
    } catch (e) {}
  }
  return `${title}. ${summary || 'Đây là một câu chuyện hay và ấm áp.'}

Bạn hãy nhập Groq hoặc Gemini API Key trong Cài đặt để AI kể đầy đủ câu chuyện này, hoặc dán link / file .txt vào tab Thư viện nhé.`;
}

async function resolveCityCoords(cityName) {
  const clean = String(cityName || 'Hanoi').trim();
  if (!clean) return null;
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=1&language=vi&format=json`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const first = data && Array.isArray(data.results) ? data.results[0] : null;
    if (first && typeof first.latitude === 'number' && typeof first.longitude === 'number') {
      return { lat: first.latitude, lon: first.longitude };
    }
  } catch (e) {}
  return null;
}

async function requestGeoAndWeather() {
  const geo = await getBrowserCoords(true);
  let targetGeo = geo || currentGeo;
  const [w, geoLabel, initialForecast] = await Promise.all([
    fetchOpenWeatherByCoordsOrCity(targetGeo),
    targetGeo ? resolveShortGeoLabel(targetGeo) : Promise.resolve(null),
    targetGeo ? fetchOpenMeteo7DayForecast(targetGeo) : Promise.resolve([])
  ]);
  let forecast = initialForecast;
  if ((!Array.isArray(forecast) || forecast.length === 0) && w && !w.error) {
    const fallbackGeo = (w.coord && typeof w.coord.lat === 'number' && typeof w.coord.lon === 'number')
      ? { lat: w.coord.lat, lon: w.coord.lon }
      : await resolveCityCoords(w.city || (state && state.defaultCity) || 'Hanoi');
    if (fallbackGeo) {
      forecast = await fetchOpenMeteo7DayForecast(fallbackGeo);
    }
  }
  if (w && !w.error) {
    if (geoLabel) {
      w.city = geoLabel;
      currentAddress = geoLabel;
    }
    if (Array.isArray(forecast) && forecast.length > 0) {
      w.forecast = forecast;
    }
    currentWeather = w;
  }
  return w;
}

async function callGeminiSimplePrompt(promptText) {
  const key = (state.geminiApiKey || '').trim();
  if (!key) return null;
  const model = state.geminiModel || 'gemini-3.8-flash';
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: promptText }] }] })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const parts = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
    return parts ? parts.map((p) => p.text || '').join('').trim() : null;
  } catch (e) {
    return null;
  }
}


async function callGroqChat(userText, opts = {}) {
  const key = (state.groqApiKey || '').trim();
  if (!key) return { hasKey: false, text: null, model: null, error: null };

  const preferred = (state.groqModel || 'llama-3.3-70b-versatile').trim();
  const candidates = [preferred, 'llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3-32b']
    .filter((v, i, arr) => v && arr.indexOf(v) === i);

  const messages = [
    { role: 'system', content: opts.systemPrompt || buildSystemPrompt() }
  ];
  if (!opts.skipHistory && Array.isArray(state.messages) && state.messages.length > 0) {
    const recent = state.messages.slice(-6);
    for (let i = 0; i < recent.length; i++) {
      const m = recent[i];
      if (!m || !m.text) continue;
      const isDupLast = i === recent.length - 1 && m.role === 'user' && m.text.trim() === userText.trim();
      if (isDupLast) continue;
      messages.push({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text });
    }
  }
  messages.push({ role: 'user', content: userText });

  let lastError = null;
  for (const model of candidates) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${key}`
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: opts.temperature !== undefined ? opts.temperature : 0.7,
          max_tokens: opts.maxTokens || 700
        })
      });
      if (!res.ok) {
        let detail = '';
        try {
          const errData = await res.json();
          detail = (errData.error && errData.error.message) ? errData.error.message : '';
        } catch (e) {}
        lastError = `Lỗi Groq (${res.status})${detail ? ': ' + detail : ''}`;
        if (res.status === 401) {
          return { hasKey: true, text: null, model, error: 'Groq API Key không hợp lệ (401).' };
        }
        continue;
      }
      const data = await res.json();
      let text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content
        ? String(data.choices[0].message.content)
        : '';
      text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/[*#`]+/g, '').trim();
      if (text) {
        return { hasKey: true, text, model, error: null };
      }
    } catch (e) {
      lastError = 'Không kết nối được Groq API.';
    }
  }
  return { hasKey: true, text: null, model: preferred, error: lastError || 'Groq không phản hồi.' };
}

async function callGroqSimplePrompt(promptText) {
  const res = await callGroqChat(promptText, {
    systemPrompt: 'Bạn là trợ lý phân tích hội thoại chính xác. Luôn trả về đúng định dạng được yêu cầu, không giải thích thêm.',
    skipHistory: true,
    temperature: 0.2,
    maxTokens: 320
  });
  return res.text || null;
}

async function extractSmartMemoryWithGemini(recentMessages) {
  const groqKey = (state.groqApiKey || '').trim();
  const gemKey = (state.geminiApiKey || '').trim();
  if ((!groqKey && !gemKey) || !recentMessages || recentMessages.length === 0) return [];
  const existing = state.habits.slice(0, 20).map((h) => `[${h.category}] ${h.content}`).join('; ') || 'Chưa có';
  const convo = recentMessages.map((m) => `${m.role === 'user' ? state.userName : state.aiName}: ${m.text}`).join('\n');
  const prompt =
    `Phân tích đoạn hội thoại sau để nắm bắt những điều thực sự có ý nghĩa về người dùng (${state.userName}): ` +
    `hoạt động yêu thích, niềm vui, điều khiến họ hào hứng/bận tâm, mục tiêu hướng đến, hoặc thói quen/lối sống.\n` +
    `Bộ nhớ đã có: ${existing}\n` +
    `Hội thoại:\n${convo}\n\n` +
    `Chỉ trả về JSON thuần (không markdown, không giải thích) theo mẫu: ` +
    `{"insights":[{"category":"Hoạt động yêu thích|Niềm vui|Mục tiêu & Định hướng|Lối sống|Tên gọi","content":"cụm ngắn gọn tối đa 15 từ"}]}. ` +
    `Nếu chỉ là câu xã giao (như "Ok", "Xin chào", hỏi thời tiết) hoặc trùng bộ nhớ đã có, trả về {"insights":[]}. Tối đa 2 mục mới.`;

  let raw = null;
  if (groqKey) raw = await callGroqSimplePrompt(prompt);
  if (!raw && gemKey) raw = await callGeminiSimplePrompt(prompt);
  if (!raw) return [];
  try {
    const cleaned = raw.replace(/```json|```/gi, '').trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return [];
    const parsed = JSON.parse(match[0]);
    const list = Array.isArray(parsed.insights) ? parsed.insights : [];
    const added = [];
    for (const item of list.slice(0, 2)) {
      const cat = (item.category || 'Hoạt động yêu thích').trim();
      const content = (item.content || '').trim();
      if (content.length >= 4 && addHabit(cat, content)) {
        added.push(`${cat}: ${content}`);
      }
    }
    return added;
  } catch (e) {
    return [];
  }
}

function buildSystemPrompt(opts = {}) {
  const habitsText = state.habits.length > 0
    ? state.habits.slice(0, 12).map((h) => h.content).join('; ')
    : 'Chưa có thói quen nào';
  const locationCtx = currentAddress ? ` Vị trí hiện tại của người dùng: ${currentAddress}.` : '';
  const learnedStyles = (state.learnings || []).slice(0, 6).map((l) => l.speakingStyle).filter(Boolean).join(' | ');
  const learnedKnowledge = (state.learnings || []).slice(0, 6).map((l) => `${l.title}: ${l.keyTakeaways}`).filter(Boolean).join(' ; ');
  const styleLearnCtx = learnedStyles ? ` Cách nói chuyện & ngữ điệu đã học (hãy vận dụng tự nhiên, không cứng nhắc): ${learnedStyles}.` : '';
  const knowledgeLearnCtx = learnedKnowledge ? ` Kiến thức đã học từ bài chia sẻ trước: ${learnedKnowledge}.` : '';
  const weatherText = currentWeather
    ? `${currentWeather.city}, ${Math.round(currentWeather.temp)}°C, ${currentWeather.description}`
    : 'Chưa có dữ liệu thời tiết';
  const nowStr = new Date().toLocaleString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const styleLabel = PERSONALITY_LABELS[state.personality] || PERSONALITY_LABELS.warm;
  let historyBrief = '';
  if (opts.includeHistorySummary && state.messages.length > 0) {
    const recent = state.messages.slice(-6).map((m) => `${m.role === 'user' ? state.userName : state.aiName}: ${m.text}`).join(' | ');
    historyBrief = ` Ngữ cảnh vừa trao đổi: ${recent}.`;
  }
  return (
    `Bạn tên là ${state.aiName}, nói chuyện tự nhiên, thông minh và có chiều sâu như người bạn đồng hành thực thụ. ` +
    `Người dùng tên là ${state.userName}. Phong cách giao tiếp: ${styleLabel}. Thời gian hiện tại: ${nowStr}. ` +
    `Thói quen đã học của người dùng: ${habitsText}. Thời tiết hiện tại: ${weatherText}.${locationCtx}${styleLearnCtx}${knowledgeLearnCtx}${historyBrief} ` +
    `QUY TẮC BẮT BUỘC: LUÔN LUÔN trả lời 100% bằng tiếng Việt có dấu tự nhiên, kể cả khi người dùng chỉ chào ngắn (vd: Hi, Hello, Alo). KHÔNG trả lời bằng tiếng Anh, KHÔNG dùng ký tự markdown, viết câu ngắn gọn (2-4 câu) dễ nghe khi đọc thành tiếng.`
  );
}

function classifyInputIntent(userText) {
  const lower = userText.toLowerCase().trim();
  const pad = ` ${lower} `;
  if (state.youtubeMusicEnabled !== false) {
    if (/(?:\s)(?:dừng\s+nhạc|tắt\s+nhạc|ngừng\s+nhạc|ngừng\s+phát\s+nhạc|tắt\s+bài\s+hát|stop\s+music)(?=[\s.,?!;:]|$)/i.test(pad)) {
      return 'music_stop';
    }
    if (/(?:\s)(?:không\s+biết\s+nghe\s+(?:bài|nhạc)?\s*gì|chưa\s+biết\s+nghe\s+(?:bài|nhạc)?\s*gì|gợi\s+ý\s+(?:bài\s+hát|bài\s+nhạc|bài|nhạc)|đề\s+xuất\s+(?:bài\s+hát|bài|nhạc)|nghe\s+(?:bài|nhạc)?\s*gì\s+(?:bây\s+giờ|cho\s+hay|hay|được|nhỉ|giờ)|chọn\s+(?:giúp\s+|hộ\s+)?(?:mình\s+|tôi\s+)?(?:1\s+|một\s+)?bài|có\s+(?:bài|nhạc)\s+nào\s+(?:hay|vui|buồn|chill|nhẹ|dễ\s+chịu|hợp)|cho\s+chút\s+nhạc|đang\s+(?:buồn|mệt|chán).*?(?:nghe\s+gì|bật\s+gì|nhạc)|bài\s+(?:giống|kiểu\s+như)|nhạc\s+kiểu\s+như)(?=[\s.,?!;:]|$)/i.test(pad)) {
      return 'music_suggest';
    }
    if (/(?:\s)(?:(?:mở|phát|bật|nghe|cho\s+nghe|tìm|hát)\s+(?:giúp\s+|hộ\s+|cho\s+)?(?:mình\s+|tôi\s+|anh\s+|em\s+|bạn\s+|ta\s+)?(?:một\s+|1\s+)?(?:bài\s+hát|bài\s+nhạc|ca\s+khúc|bản\s+nhạc|bài|nhạc|mv)|nghe\s+thử\s+bài|nhạc\s+(?:tết|xuân|chill|buồn|trẻ|bolero|vàng|đỏ|lofi|tập\s+trung|ngủ))(?=[\s.,?!;:]|$)/i.test(pad)) {
      return 'music';
    }
  }
  if (/(?:\s)(?:tắt\s+(?:chế\s+độ\s+)?mặc\s+cả|thoát\s+(?:chế\s+độ\s+)?mặc\s+cả|ngừng\s+mặc\s+cả)(?=[\s.,?!;:]|$)/i.test(pad)) {
    return 'bargain_off';
  }
  if (/(?:\s)(?:bật\s+(?:chế\s+độ\s+)?mặc\s+cả|chế\s+độ\s+mặc\s+cả|vào\s+chế\s+độ\s+mặc\s+cả|trả\s+giá\s+giúp)(?=[\s.,?!;:]|$)/i.test(pad)) {
    return 'bargain_on';
  }
  if (/(?:\s)(?:chào\s+buổi\s+sáng|bản\s+tin\s+(?:buổi\s+)?sáng|điểm\s+tin\s+(?:buổi\s+)?sáng|tóm\s+tắt\s+buổi\s+sáng|morning\s+brief)(?=[\s.,?!;:]|$)/i.test(pad)) {
    return 'morning_brief';
  }
  if (/(?:\s)(?:hãy\s+|tự\s+|lên\s+mạng\s+|tìm\s+kiếm\s+(?:và|rồi)\s+|tìm\s+hiểu\s+(?:và|rồi)\s+|nghiên\s+cứu\s+(?:và|rồi)\s+)?(?:học\s+(?:về|cách|làm|nấu|pha|thuộc|thêm\s+về)|ghi\s+nhớ\s+kiến\s+thức)(?=[\s.,?!;:]|$)/i.test(pad)) {
    return 'learn';
  }
  if (/(?:\s)(tôi|mình|em|anh|chị|ta)\s+(?:đang\s+)?(?:ở đâu|chỗ nào|địa điểm nào)(?=[\s.,?!;:]|$)|(?:\s)(vị trí|tọa độ|địa chỉ)\s+(hiện tại|của tôi|của mình)(?=[\s.,?!;:]|$)/i.test(pad)) {
    return 'location';
  }
  if (/(?:\s)(?:kể\s+(?:cho\s+\S+\s+)?(?:nghe\s+)?(?:một\s+|1\s+)?(?:câu\s+)?(?:chuyện|truyện)|chuyện\s+ma|truyện\s+ma)(?=[\s.,?!;:]|$)/i.test(pad)) {
    return 'story';
  }
  if (/(?:\s)(?:đóng\s+thời\s+tiết|tắt\s+thời\s+tiết|thoát\s+thời\s+tiết|ngừng\s+xem\s+thời\s+tiết|close\s+weather|stop\s+weather)(?=[\s.,?!;:]|$)/i.test(pad)) {
    return 'weather_stop';
  }
  if (/(?:\s)(thời tiết|nhiệt độ|bao nhiêu độ|mấy độ|trời hôm nay|mưa không|nắng không|dự báo)(?=[\s.,?!;:]|$)/i.test(pad)) {
    return 'weather';
  }
  if (/(?:\s)(đọc báo|bài báo|trang báo|tin tức|tin mới|báo hôm nay|thời sự|có gì mới|ngày hôm nay|hôm nay có|tìm kiếm|tìm giúp|tìm cho|tìm\s+\d*\s*bài|tra cứu|tra giúp|tìm hiểu|giải thích|khái niệm|định nghĩa|hướng dẫn|cách làm|công thức|lịch sử|tại sao|vì sao|là gì|ai là|khi nào|ở đâu|bao nhiêu|so sánh|tóm tắt|đánh giá|review|mấy giờ|ngày mấy|lịch âm|giá vàng|tỷ giá|giá xăng|chứng khoán|bitcoin|kết quả|xổ số|internet|google|mạng|trực tuyến)(?=[\s.,?!;:]|$)/i.test(pad)) {
    return 'lookup';
  }
  return 'chat';
}

// --- Gemini Live API (WebSocket) Manager for natural voice chat ---
let liveWs = null;
let liveSetupDone = false;
let liveIdleTimer = null;
let liveNeedsReconnect = false;
let liveResumptionHandle = null;

function closeLiveSocket(reason = 'Client idle') {
  clearTimeout(liveIdleTimer);
  if (liveWs) {
    try {
      if (liveWs.readyState === WebSocket.OPEN || liveWs.readyState === WebSocket.CONNECTING) {
        liveWs.close(1000, reason);
      }
    } catch (e) {}
  }
  liveWs = null;
  liveSetupDone = false;
  liveNeedsReconnect = false;
}

function resetLiveIdleTimer() {
  clearTimeout(liveIdleTimer);
  liveIdleTimer = setTimeout(() => {
    closeLiveSocket('Idle timeout guard');
  }, 90000);
}

function pcm24kChunksToWavBlob(base64Chunks) {
  const byteArrays = [];
  let totalPcmBytes = 0;
  for (const b64 of base64Chunks) {
    const bin = atob(b64);
    const len = bin.length;
    const arr = new Uint8Array(len);
    for (let i = 0; i < len; i++) arr[i] = bin.charCodeAt(i);
    byteArrays.push(arr);
    totalPcmBytes += len;
  }
  const wavBuffer = new ArrayBuffer(44 + totalPcmBytes);
  const view = new DataView(wavBuffer);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + totalPcmBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24000, true);
  view.setUint32(28, 48000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, totalPcmBytes, true);
  const out = new Uint8Array(wavBuffer, 44);
  let offset = 0;
  for (const arr of byteArrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return new Blob([wavBuffer], { type: 'audio/wav' });
}

async function playLiveWavFallback(base64Chunks, transcriptText) {
  if (!base64Chunks.length || typeof ttsAudio === 'undefined') return false;
  let wavUrl = null;
  try {
    if (typeof isIOS !== 'undefined' && isIOS && typeof lastRecPausedAt === 'number') {
      const elapsed = Date.now() - lastRecPausedAt;
      if (elapsed < 150) {
        await new Promise((r) => setTimeout(r, 150 - elapsed));
      }
    }
    if (typeof setAudioSessionMode === 'function') setAudioSessionMode('playback');
    const wavBlob = pcm24kChunksToWavBlob(base64Chunks);
    wavUrl = URL.createObjectURL(wavBlob);
    ttsAudio.pause();
    ttsAudio.src = wavUrl;
    isAiSpeaking = true;
    lastAiSpokeText = transcriptText || '';
    if (typeof pauseRecognitionForSpeech === 'function') pauseRecognitionForSpeech();
    setVisualMode('speaking');
    targetEnergy = 0.6;
    ttsAudio.onended = () => {
      URL.revokeObjectURL(wavUrl);
      isAiSpeaking = false;
      lastAiSpokeEndedAt = Date.now();
      targetEnergy = isMicActive ? 0.16 : 0.08;
      setVisualMode(isMicActive ? 'listening' : 'idle');
      if (typeof resumeRecognitionAfterSpeech === 'function') resumeRecognitionAfterSpeech(480);
    };
    ttsAudio.onerror = () => {
      URL.revokeObjectURL(wavUrl);
      isAiSpeaking = false;
      setVisualMode(isMicActive ? 'listening' : 'idle');
      if (typeof resumeRecognitionAfterSpeech === 'function') resumeRecognitionAfterSpeech(480);
    };
    await ttsAudio.play();
    return true;
  } catch (e) {
    if (wavUrl) {
      try { URL.revokeObjectURL(wavUrl); } catch (err) {}
    }
    isAiSpeaking = false;
    setVisualMode(isMicActive ? 'listening' : 'idle');
    if (typeof showToast === 'function' && e && e.name === 'NotAllowedError') {
      showToast('Chạm nhẹ màn hình một lần để bật tiếng trên trình duyệt.');
    }
    return false;
  }
}

function schedulePcm24kChunk(base64Pcm) {
  const ctx = ensureLiveAudioCtx();
  if (!ctx) return { remainingMs: 0, audible: false };
  if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
    ctx.resume().catch(() => {});
  }
  const audible = ctx.state === 'running';
  const bin = atob(base64Pcm);
  const byteLen = bin.length;
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) bytes[i] = bin.charCodeAt(i);
  const sampleCount = Math.floor(byteLen / 2);
  if (sampleCount <= 0) return { remainingMs: 0, audible: false };
  const floatData = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer);
  let sumSq = 0;
  for (let i = 0; i < sampleCount; i++) {
    const s = view.getInt16(i * 2, true) / 32768;
    floatData[i] = s;
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / sampleCount);
  targetEnergy = Math.min(1, Math.max(0.28, rms * 3.8));

  const audioBuf = ctx.createBuffer(1, sampleCount, 24000);
  audioBuf.getChannelData(0).set(floatData);
  const src = ctx.createBufferSource();
  src.buffer = audioBuf;
  src.connect(typeof getLiveOutputNode === 'function' ? getLiveOutputNode() : ctx.destination);

  const now = ctx.currentTime;
  if (liveNextPlayTime < now) liveNextPlayTime = now + 0.02;
  src.start(liveNextPlayTime);
  liveNextPlayTime += audioBuf.duration;
  liveActiveSources.push(src);
  src.onended = () => {
    liveActiveSources = liveActiveSources.filter((item) => item !== src);
  };
  return { remainingMs: Math.max(0, (liveNextPlayTime - now) * 1000), audible };
}

function ensureLiveConnection(key) {
  return new Promise((resolve, reject) => {
    if (liveWs && liveWs.readyState === WebSocket.OPEN && liveSetupDone && !liveNeedsReconnect) {
      resolve(liveWs);
      return;
    }
    closeLiveSocket('Reconnecting');
    const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(key)}`;
    let ws;
    try {
      ws = new WebSocket(wsUrl);
    } catch (err) {
      reject(err);
      return;
    }
    liveWs = ws;
    let settled = false;
    const connTimer = setTimeout(() => {
      if (!settled) {
        settled = true;
        closeLiveSocket('Connect timeout');
        reject(new Error('Live API timeout'));
      }
    }, 8000);

    ws.onopen = () => {
      const setupPayload = {
        setup: {
          model: 'models/gemini-4-live',
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Aoede' }
              }
            }
          },
          outputAudioTranscription: {},
          sessionResumption: liveResumptionHandle ? { handle: liveResumptionHandle } : {},
          systemInstruction: {
            parts: [{ text: buildSystemPrompt({ includeHistorySummary: true }) }]
          }
        }
      };
      ws.send(JSON.stringify(setupPayload));
    };

    ws.onerror = () => {
      if (!settled) {
        settled = true;
        clearTimeout(connTimer);
        closeLiveSocket('WS error');
        reject(new Error('Live WS error'));
      }
    };

    ws.onclose = (ev) => {
      liveSetupDone = false;
      if (!settled) {
        settled = true;
        clearTimeout(connTimer);
        reject(new Error(`Live WS closed (${ev.code})`));
      }
    };

    ws.addEventListener('message', async (ev) => {
      if (settled) return;
      try {
        const raw = typeof ev.data === 'string' ? ev.data : await ev.data.text();
        const msg = JSON.parse(raw);
        if (msg.setupComplete) {
          settled = true;
          clearTimeout(connTimer);
          liveSetupDone = true;
          resetLiveIdleTimer();
          resolve(ws);
        }
      } catch (e) {}
    });
  });
}

async function callGeminiLiveChat(userText, onTranscriptDelta) {
  const key = (state.geminiApiKey || '').trim();
  if (!key) return { ok: false, fallbackReason: 'no-key' };

  try {
    const ws = await ensureLiveConnection(key);
    if (typeof waitForPlaybackAudioReady === 'function') {
      await waitForPlaybackAudioReady();
    } else {
      const liveCtx = ensureLiveAudioCtx();
      if (liveCtx && (liveCtx.state === 'suspended' || liveCtx.state === 'interrupted')) {
        try { await liveCtx.resume(); } catch (e) {}
      }
    }
    resetLiveIdleTimer();
    stopLiveAudioQueue();

    return await new Promise((resolve) => {
      let transcript = '';
      let gotAudio = false;
      let remainingMs = 0;
      let finished = false;
      const bufferedPcmChunks = [];

      const finishTurn = async (ok, reason) => {
        if (finished) return;
        finished = true;
        clearTimeout(turnTimeout);
        ws.removeEventListener('message', onMsg);
        ws.removeEventListener('close', onClose);
        ws.removeEventListener('error', onErr);
        resetLiveIdleTimer();
        if (!gotAudio && bufferedPcmChunks.length > 0) {
          const playedWav = await playLiveWavFallback(bufferedPcmChunks, transcript.trim());
          if (playedWav) {
            gotAudio = true;
            remainingMs = 0;
          }
        }
        resolve({ ok, text: transcript.trim(), gotAudio, remainingMs, fallbackReason: reason || null });
      };

      const turnTimeout = setTimeout(() => {
        if (gotAudio || transcript.trim()) {
          finishTurn(true);
        } else {
          closeLiveSocket('Turn timeout');
          finishTurn(false, 'turn-timeout');
        }
      }, 18000);

      const onClose = (ev) => {
        if (gotAudio || transcript.trim()) {
          finishTurn(true);
        } else {
          finishTurn(false, `ws-close-${ev.code}`);
        }
      };

      const onErr = () => {
        if (!gotAudio && !transcript.trim()) {
          finishTurn(false, 'ws-error');
        }
      };

      const onMsg = async (ev) => {
        try {
          const raw = typeof ev.data === 'string' ? ev.data : await ev.data.text();
          const msg = JSON.parse(raw);
          if (msg.sessionResumptionUpdate && msg.sessionResumptionUpdate.newHandle) {
            liveResumptionHandle = msg.sessionResumptionUpdate.newHandle;
          }
          if (msg.goAway) {
            liveNeedsReconnect = true;
          }
          const sc = msg.serverContent;
          if (sc) {
            if (sc.modelTurn && Array.isArray(sc.modelTurn.parts)) {
              for (const part of sc.modelTurn.parts) {
                if (part.inlineData && part.inlineData.data) {
                  bufferedPcmChunks.push(part.inlineData.data);
                  const sched = schedulePcm24kChunk(part.inlineData.data);
                  if (sched.audible) {
                    if (!gotAudio) {
                      gotAudio = true;
                      isAiSpeaking = true;
                      if (typeof pauseRecognitionForSpeech === 'function') pauseRecognitionForSpeech();
                      setVisualMode('speaking');
                    }
                    remainingMs = sched.remainingMs;
                  }
                }
              }
            }
            if (sc.outputTranscription && sc.outputTranscription.text) {
              transcript += sc.outputTranscription.text;
              if (typeof onTranscriptDelta === 'function') {
                onTranscriptDelta(transcript);
              }
            }
            if (sc.turnComplete) {
              finishTurn(true);
            }
          }
        } catch (e) {}
      };

      ws.addEventListener('message', onMsg);
      ws.addEventListener('close', onClose);
      ws.addEventListener('error', onErr);
      ws.send(JSON.stringify({ realtimeInput: { text: userText } }));
    });
  } catch (err) {
    return { ok: false, fallbackReason: err.message || 'live-connect-failed' };
  }
}

async function callGeminiApi(userText, opts = {}) {
  const key = (state.geminiApiKey || '').trim();
  if (!key) return { hasKey: false, text: null, error: null };

  const primaryModel = state.geminiModel || 'gemini-3.8-flash';
  const systemPrompt = buildSystemPrompt();

  const historyContents = state.messages.slice(-10).map((m) => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.text }]
  }));
  if (historyContents.length === 0 || historyContents[historyContents.length - 1].parts[0].text !== userText) {
    historyContents.push({ role: 'user', parts: [{ text: userText }] });
  }
  if (opts.imageAttachment && opts.imageAttachment.base64Data) {
    const lastTurn = historyContents[historyContents.length - 1];
    lastTurn.parts = [
      { text: userText },
      {
        inline_data: {
          mime_type: opts.imageAttachment.mimeType || 'image/jpeg',
          data: opts.imageAttachment.base64Data
        }
      }
    ];
  }

  const candidatesModels = [primaryModel, 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest']
    .filter((m, idx, arr) => m && arr.indexOf(m) === idx);

  let lastStatus = null;
  let lastDetail = '';
  for (const model of candidatesModels) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
      const payload = {
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: historyContents
      };
      if (opts.useSearchGrounding) {
        payload.tools = [{ google_search: {} }];
      }
      let res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.status === 400 && opts.useSearchGrounding) {
        delete payload.tools;
        res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      }
      if (res.status === 404) {
        lastStatus = 404;
        continue;
      }
      if (!res.ok) {
        lastStatus = res.status;
        try {
          const errJson = await res.json();
          lastDetail = errJson && errJson.error && errJson.error.message ? ` (${errJson.error.message})` : '';
        } catch (e) {}
        return { hasKey: true, text: null, error: `Gemini API báo lỗi mã ${res.status}${lastDetail}.` };
      }
      const data = await res.json();
      const parts = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
      const text = parts ? parts.map((p) => p.text || '').join('').trim() : '';
      if (model !== state.geminiModel) {
        state.geminiModel = model;
        saveState();
      }
      return { hasKey: true, text: text || null, error: text ? null : 'Gemini chưa trả về nội dung.' };
    } catch (e) {
      return { hasKey: true, text: null, error: 'Không kết nối được với Gemini API lúc này.' };
    }
  }
  // Dynamic fallback: query available models for this exact API Key
  try {
    const listRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
    if (listRes.ok) {
      const listData = await listRes.json();
      const available = (listData.models || [])
        .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
        .map((m) => String(m.name || '').replace(/^models\//, ''))
        .filter((n) => n.includes('gemini') && !n.includes('image') && !n.includes('tts') && !n.includes('audio'));
      const picked = available.find((n) => n.includes('flash')) || available[0];
      if (picked) {
        const retryRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(picked)}:generateContent?key=${encodeURIComponent(key)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ system_instruction: { parts: [{ text: systemPrompt }] }, contents: historyContents })
        });
        if (retryRes.ok) {
          const retryData = await retryRes.json();
          const parts = retryData.candidates && retryData.candidates[0] && retryData.candidates[0].content && retryData.candidates[0].content.parts;
          const text = parts ? parts.map((p) => p.text || '').join('').trim() : '';
          if (text) {
            state.geminiModel = picked;
            saveState();
            return { hasKey: true, text, error: null };
          }
        }
      }
    }
  } catch (e) {}

  return { hasKey: true, text: null, error: `Gemini API báo lỗi mã ${lastStatus || 404}${lastDetail}. Bạn kiểm tra lại API Key tại Google AI Studio nhé.` };
}

async function speakResultWithLiveVoice(textToRead) {
  const clean = (textToRead || '').trim();
  if (!clean) return { spokenAlready: false, remainingMs: 0 };
  const prompt = `Hãy đọc lại tự nhiên bằng tiếng Việt nội dung sau cho người dùng, giữ nguyên thông tin chính và không thêm thắt:\n\n${clean}`;
  const liveRes = await callGeminiLiveChat(prompt);
  if (liveRes.ok && liveRes.gotAudio) {
    return { spokenAlready: true, remainingMs: liveRes.remainingMs || 0 };
  }
  return { spokenAlready: false, remainingMs: 0 };
}

async function researchAndLearnTopic(topicText) {
  const cleanTopic = (topicText || '').trim();
  if (cleanTopic.length < 3) {
    return { ok: false, error: 'Chủ đề cần học hơi ngắn, bạn nói rõ hơn một chút nhé.' };
  }
  const key = (state.geminiApiKey || '').trim();
  if (!key) {
    return { ok: false, error: 'Bạn hãy nhập Gemini API Key trong Cài đặt để AI tự tìm kiếm và học nhé.' };
  }

  const prompt =
    `Người dùng yêu cầu bạn tìm hiểu và học chủ đề sau: "${cleanTopic}".\n` +
    `Hãy tìm kiếm thông tin chính xác trên mạng bằng Google Search, rồi trả về DUY NHẤT một JSON thuần (không markdown) theo mẫu:\n` +
    `{"title":"tiêu đề ngắn tối đa 8 từ","speakingStyle":"mẹo thực hành hoặc cách diễn đạt nổi bật (1 câu, có thể để trống)","keyTakeaways":"kiến thức cốt lõi và các bước chính đáng nhớ (2-3 câu súc tích)","spokenSummary":"câu trả lời tự nhiên bằng tiếng Việt tóm tắt ngắn gọn những gì vừa học được để đọc cho người dùng nghe (2-3 câu)"}`;

  const gem = await callGeminiApi(prompt, { useSearchGrounding: true });
  if (!gem.text) {
    return { ok: false, error: gem.error || 'Chưa tìm được thông tin để học chủ đề này.' };
  }

  let title = cleanTopic.slice(0, 42) + (cleanTopic.length > 42 ? '...' : '');
  let speakingStyle = '';
  let keyTakeaways = gem.text;
  let spokenSummary = gem.text;

  try {
    const match = gem.text.replace(/```json|```/gi, '').trim().match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      if (parsed.title) title = String(parsed.title).trim();
      if (parsed.speakingStyle) speakingStyle = String(parsed.speakingStyle).trim();
      if (parsed.keyTakeaways) keyTakeaways = String(parsed.keyTakeaways).trim();
      if (parsed.spokenSummary) spokenSummary = String(parsed.spokenSummary).trim();
    }
  } catch (e) {}

  state.learnings = state.learnings || [];
  state.learnings.unshift({
    id: 'lr_' + Date.now(),
    title,
    source: 'Tự tìm kiếm',
    speakingStyle,
    keyTakeaways,
    learnedAt: new Date().toISOString()
  });
  if (state.learnings.length > 25) state.learnings = state.learnings.slice(0, 25);
  saveState();
  if (typeof renderLearnings === 'function') renderLearnings();
  if (typeof showToast === 'function') showToast(`✨ Đã tìm hiểu & học: ${title}`);
  return { ok: true, title, spokenSummary };
}

function extractYouTubeVideoId(urlOrId) {
  const str = String(urlOrId || '').trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(str)) return str;
  const m = str.match(/(?:[?&]v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}

async function searchYouTubeViaPublicApi(cleanQuery) {
  const endpoints = [
    {
      url: `https://pipedapi.kavin.rocks/search?q=${encodeURIComponent(cleanQuery)}&filter=music_videos`,
      parse: (data) => {
        const items = Array.isArray(data && data.items) ? data.items : [];
        const first = items.find((it) => it && (it.url || it.id));
        if (!first) return null;
        const videoId = extractYouTubeVideoId(first.url || first.id);
        if (!videoId) return null;
        return {
          ok: true,
          videoId,
          title: first.title || cleanQuery,
          channel: first.uploaderName || 'YouTube',
          thumb: first.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          url: `https://www.youtube.com/watch?v=${videoId}`
        };
      }
    },
    {
      url: `https://invidious.fdn.fr/api/v1/search?q=${encodeURIComponent(cleanQuery)}&type=video`,
      parse: (data) => {
        const items = Array.isArray(data) ? data : [];
        const first = items.find((it) => it && it.videoId);
        if (!first) return null;
        const videoId = extractYouTubeVideoId(first.videoId);
        if (!videoId) return null;
        return {
          ok: true,
          videoId,
          title: decodeHtmlEntities(first.title || cleanQuery),
          channel: decodeHtmlEntities(first.author || 'YouTube'),
          thumb: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          url: `https://www.youtube.com/watch?v=${videoId}`
        };
      }
    }
  ];

  for (const ep of endpoints) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 3000) : null;
    try {
      const res = await fetch(ep.url, ctrl ? { signal: ctrl.signal } : undefined);
      if (timer) clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      const parsed = ep.parse(data);
      if (parsed && parsed.ok) return parsed;
    } catch (e) {
      if (timer) clearTimeout(timer);
    }
  }
  return null;
}


function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n) || 32));
}

function cleanMusicQuery(userText) {
  const aiName = String((state && state.aiName) || 'An').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let q = String(userText || '').trim();
  q = q.replace(new RegExp(`^(?:${aiName}|cam|an)\\s*(?:ơi|à|nhé|nha)?[,\\s]*`, 'i'), '');
  q = q.replace(/^(?:hãy\s+|làm\s+ơn\s+|thử\s+|có\s+thể\s+)?(?:gợi\s+ý|đề\s+xuất|mở|phát|nghe|cho\s+nghe|bật|tìm|hát|chọn)\s+/i, '');
  q = q.replace(/^(?:giúp|hộ|cho)\s+(?:mình|tôi|anh|em|bạn|ta)\s+(?:nghe\s+|tìm\s+|mở\s+)?/i, '');
  q = q.replace(/^(?:mình|tôi|anh|em|bạn|ta)\s+(?:muốn\s+|cần\s+)?(?:nghe\s+|tìm\s+|mở\s+)?/i, '');
  q = q.replace(/^(?:một|1|vài|ít)\s+/i, '');
  q = q.replace(/^(?:bài\s+hát|bài\s+nhạc|ca\s+khúc|bản\s+nhạc|bài|mv)\s+(?:nào|gì)?\s*/i, '');
  if (!/^nhạc\s+(?:tết|xuân|trẻ|bolero|vàng|đỏ|buồn|vui|chill|ngủ|dễ\s+ngủ|lofi|acoustic|rap|rock|pop|ballad|thiền|không\s+lời|thiếu\s+nhi|giáng\s+sinh|noel|đám\s+cưới|tập\s+trung|học\s+bài|làm\s+việc|thư\s+giãn|sôi\s+động|remix|hoa|hàn|âu\s+mỹ|us\s*uk|edm|jazz|piano|guitar)(?:\s|$)/i.test(q)) {
    q = q.replace(/^nhạc\s+(?:nào|gì)?\s*/i, '');
  }
  q = q.replace(/^(?:của\s+)/i, '');
  q = q.replace(/\s+(?:trên|qua|ở)\s+(?:youtube\s*music|youtube|ytb|mạng)$/i, '');
  q = q.replace(/\s+(?:đi\s+bạn|đi\s+nhé|đi\s+nha|nhé|nha|với|đi|luôn|ngay|giúp\s+mình|giúp\s+tôi|cho\s+mình|cho\s+tôi|hộ\s+mình|hộ\s+tôi|xem\s+nào)[.!?]*$/i, '');
  q = q.replace(/[.!?]+$/g, '').replace(/\s+/g, ' ').trim();
  return q || String(userText || '').trim();
}

function isVagueMusicSuggestion(userText, cleanQuery) {
  const low = String(userText || '').toLowerCase();
  const qLow = String(cleanQuery || '').toLowerCase().trim();
  if (/gợi\s*ý|đề\s*xuất|bài\s*nào\s*hay|nhạc\s*gì|bài\s*gì|nghe\s*gì|tâm\s*trạng|chọn\s*bài/i.test(low)) return true;
  if (/^(nhạc\s+)?(buồn|vui|chill|ngủ|dễ\s*ngủ|tập\s*trung|học\s*bài|làm\s*việc|thư\s*giãn|sôi\s*động|tình\s*yêu|yêu\s*đời|mưa|đêm|nhẹ\s*nhàng|ballad|rap|lofi|acoustic)$/i.test(qLow)) return true;
  return false;
}

const FALLBACK_MOOD_SONGS = [
  { rx: /tết|xuân|năm\s*mới/i, picks: ['Đi Về Nhà Đen JustaTee', 'Tết Đong Đầy Kay Trần', 'Chuyện Cũ Bỏ Qua Bích Phương', 'Ngày Xuân Long Phụng Sum Vầy'] },
  { rx: /buồn|thất\s*tình|tâm\s*trạng|cô\s*đơn|mưa/i, picks: ['Chờ Đợi Có Đáng Sợ Andiez', 'Nàng Thơ Hoàng Dũng', 'Có Chàng Trai Viết Lên Cây Phan Mạnh Quỳnh'] },
  { rx: /ngủ|dễ\s*ngủ|đêm|êm\s*dịu/i, picks: ['Lối Nhỏ Đen Vâu', 'Ánh Nắng Của Anh Đức Phúc', 'lofi hip hop radio beats to sleep chill'] },
  { rx: /tập\s*trung|học\s*bài|làm\s*việc|lofi/i, picks: ['lofi hip hop radio beats to relax study to', 'nhạc không lời piano thư giãn tập trung'] },
  { rx: /sôi\s*động|vui|quẩy|yêu\s*đời|năng\s*lượng/i, picks: ['Hãy Trao Cho Anh Sơn Tùng M-TP', 'Để Mị Nói Cho Mà Nghe Hoàng Thùy Linh', 'Đi Về Nhà Đen JustaTee'] },
  { rx: /chill|thư\s*giãn|nhẹ\s*nhàng|acoustic/i, picks: ['Mang Tiền Về Cho Mẹ Đen Vâu', 'Sài Gòn Đau Lòng Quá Hứa Kim Tuyền', 'Có Em Đời Bỗng Vui Chillies'] }
];

function buildMusicContextHint() {
  const parts = [];
  const now = new Date();
  const h = now.getHours();
  if (h >= 5 && h < 11) parts.push('buổi sáng (ưu tiên năng lượng tích cực, dễ chịu)');
  else if (h >= 11 && h < 17) parts.push('buổi trưa/chiều (tươi mới, tập trung)');
  else if (h >= 17 && h < 22) parts.push('buổi tối (thư giãn, chill)');
  else parts.push('đêm khuya (nhẹ nhàng, êm dịu, dễ ngủ)');

  const month = now.getMonth() + 1;
  if (month === 1 || month === 2 || month === 12) {
    parts.push('gần dịp cuối năm/Tết (hợp không khí ấm áp hoặc nhạc xuân nếu người dùng hỏi chung)');
  }

  if (typeof currentWeather !== 'undefined' && currentWeather && !currentWeather.error) {
    const wid = Number(currentWeather.weatherId) || 800;
    const temp = Number(currentWeather.temp);
    if (wid >= 200 && wid < 600) parts.push('trời đang mưa (hợp ballad/acoustic/lofi)');
    else if (!Number.isNaN(temp) && temp <= 17) parts.push(`trời lạnh ${Math.round(temp)}°C (hợp nhạc ấm áp)`);
    else if (!Number.isNaN(temp) && temp >= 31) parts.push(`trời nóng ${Math.round(temp)}°C (hợp nhạc thoáng mát, nhẹ)`);
  }

  const mt = state && state.musicTaste;
  if (mt && typeof mt === 'object') {
    if (Array.isArray(mt.likedArtists) && mt.likedArtists.length) {
      parts.push(`ca sĩ yêu thích: ${mt.likedArtists.slice(0, 5).join(', ')}`);
    }
    if (Array.isArray(mt.likedSongs) && mt.likedSongs.length) {
      parts.push(`bài đã thích: ${mt.likedSongs.slice(0, 5).join(', ')}`);
    }
    if (Array.isArray(mt.dislikedSongs) && mt.dislikedSongs.length) {
      parts.push(`tránh gợi ý: ${mt.dislikedSongs.slice(0, 8).join(', ')}`);
    }
  }
  return parts.join('; ');
}

async function suggestRelatedSongTitles(primaryTrack, count = 4) {
  const title = (primaryTrack && primaryTrack.title) || '';
  const channel = (primaryTrack && primaryTrack.channel) || '';
  if (!title) return [];
  const mt = state && state.musicTaste;
  const disliked = (mt && Array.isArray(mt.dislikedSongs)) ? mt.dislikedSongs.slice(0, 8) : [];
  const prompt = `Người dùng đang nghe "${title}" (${channel}). Hãy gợi ý ${count} bài hát KHÁC tên nhưng cùng tâm trạng/thể loại/ca sĩ tương tự để tạo playlist Radio tự động.${disliked.length ? ` KHÔNG chọn: ${disliked.join(', ')}.` : ''} Chỉ trả về JSON mảng thuần gồm chuỗi "Tên bài - Ca sĩ", không giải thích.`;
  const parseList = (txt) => {
    const m = String(txt || '').match(/\[\s*[\s\S]*?\]/);
    if (!m) return [];
    try {
      const arr = JSON.parse(m[0]);
      return Array.isArray(arr) ? arr.map((s) => String(s || '').trim()).filter((s) => s.length >= 3 && s.length <= 70).slice(0, count) : [];
    } catch (e) {
      return [];
    }
  };
  const groqKey = ((state && state.groqApiKey) || '').trim();
  if (groqKey) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${groqKey}` },
        body: JSON.stringify({
          model: (state && state.groqModel) || 'llama-3.3-70b-versatile',
          temperature: 0.7,
          max_tokens: 180,
          messages: [{ role: 'user', content: prompt }]
        })
      });
      if (res.ok) {
        const data = await res.json();
        const txt = (((data.choices || [])[0] || {}).message || {}).content || '';
        const list = parseList(txt);
        if (list.length) return list;
      }
    } catch (e) {}
  }
  const gemKey = ((state && state.geminiApiKey) || '').trim();
  if (gemKey) {
    try {
      const model = (state && state.geminiModel) || 'gemini-3.8-flash';
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(gemKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.7, maxOutputTokens: 180 }
        })
      });
      if (res.ok) {
        const data = await res.json();
        const txt = (((((data.candidates || [])[0] || {}).content || {}).parts || [])[0] || {}).text || '';
        const list = parseList(txt);
        if (list.length) return list;
      }
    } catch (e) {}
  }
  return [];
}

async function suggestSongForMood(userText, excludeList = []) {
  const mt = state && state.musicTaste;
  const persistentDislikes = (mt && Array.isArray(mt.dislikedSongs)) ? mt.dislikedSongs : [];
  const excluded = [...new Set([...(Array.isArray(excludeList) ? excludeList : []), ...persistentDislikes].filter(Boolean))].slice(-14);
  const exNorm = new Set(excluded.map((s) => stripViTones(String(s)).trim()));
  const excludeNote = excluded.length ? ` KHÔNG chọn lại các bài sau: ${excluded.join(', ')}.` : '';
  const ctxHint = buildMusicContextHint();
  const groqKey = ((state && state.groqApiKey) || '').trim();
  const prompt = `Người dùng nói về nhạc: "${userText}". Ngữ cảnh: ${ctxHint}. Hãy gợi ý ĐÚNG 1 bài hát cụ thể nổi tiếng (ưu tiên V-Pop hoặc quốc tế hợp gu & tâm trạng) để tìm trên YouTube.${excludeNote} Chỉ trả về đúng tên bài hát và ca sĩ trên 1 dòng ngắn gọn, KHÔNG giải thích, KHÔNG dấu ngoặc kép.`;
  if (groqKey) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${groqKey}` },
        body: JSON.stringify({
          model: (state && state.groqModel) || 'llama-3.3-70b-versatile',
          temperature: 0.7,
          max_tokens: 40,
          messages: [{ role: 'user', content: prompt }]
        })
      });
      if (res.ok) {
        const data = await res.json();
        const txt = (((data.choices || [])[0] || {}).message || {}).content || '';
        const line = String(txt).split('\n')[0].replace(/["'*`#]/g, '').trim();
        if (line && line.length >= 4 && line.length <= 70) return line;
      }
    } catch (e) {}
  }
  const gemKey = ((state && state.geminiApiKey) || '').trim();
  if (gemKey) {
    try {
      const model = (state && state.geminiModel) || 'gemini-3.8-flash';
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(gemKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.7, maxOutputTokens: 40 }
        })
      });
      if (res.ok) {
        const data = await res.json();
        const txt = (((((data.candidates || [])[0] || {}).content || {}).parts || [])[0] || {}).text || '';
        const line = String(txt).split('\n')[0].replace(/["'*`#]/g, '').trim();
        if (line && line.length >= 4 && line.length <= 70) return line;
      }
    } catch (e) {}
  }
  const isExcluded = (name) => exNorm.has(stripViTones(name).trim());
  for (const m of FALLBACK_MOOD_SONGS) {
    if (m.rx.test(userText)) {
      const avail = m.picks.filter((p) => !isExcluded(p));
      if (avail.length) return avail[Math.floor(Math.random() * avail.length)];
      return m.picks[Math.floor(Math.random() * m.picks.length)];
    }
  }
  const defaults = [
    'Nơi Này Có Anh Sơn Tùng M-TP',
    'Đi Về Nhà Đen JustaTee',
    'Nàng Thơ Hoàng Dũng',
    'Có Em Đời Bỗng Vui Chillies',
    'Hãy Trao Cho Anh Sơn Tùng M-TP',
    'Mang Tiền Về Cho Mẹ Đen Vâu'
  ];
  const availDef = defaults.filter((p) => !isExcluded(p));
  return (availDef.length ? availDef : defaults)[Math.floor(Math.random() * (availDef.length || defaults.length))];
}

function scoreYouTubeCandidate(item, cleanQuery) {
  const snip = (item && item.snippet) || {};
  const title = String(snip.title || '');
  const channel = String(snip.channelTitle || '');
  const tPlain = stripViTones(`${title} ${channel}`);
  const qPlain = stripViTones(cleanQuery);
  const titlePlain = stripViTones(title);
  const tokens = qPlain.split(/\s+/).filter((w) => w.length >= 2);
  let score = 0;

  if (titlePlain.includes(qPlain)) score += 60;
  let matched = 0;
  for (const tk of tokens) {
    if (titlePlain.includes(tk)) { score += 14; matched++; }
    else if (tPlain.includes(tk)) { score += 6; matched++; }
  }
  if (tokens.length > 0 && matched === tokens.length) score += 24;

  // Prefer official audio/MV/lyric versions
  if (/official\s*(mv|music\s*video|audio|lyric)/i.test(title)) score += 18;
  else if (/\b(lyric|lyrics|audio|mv|music\s*video|topic)\b/i.test(`${title} ${channel}`)) score += 8;

  // Penalize non-song clutter unless user explicitly asked for it
  const penalties = [
    ['karaoke', /karaoke|beat|instrumental|nhạc\s*nền/i],
    ['reaction', /reaction|phản\s*ứng|review/i],
    ['hướng dẫn', /hướng\s*dẫn|tutorial|hợp\s*âm|guitar\s*lesson|cover\s*hướng/i],
    ['remix', /\bremix\b|\bslowed\b|\bsped\s*up\b|\bnightcore\b/i],
    ['shorts', /\bshorts?\b|tiktok|biên\s*tập|tổng\s*hợp/i]
  ];
  for (const [kw, rx] of penalties) {
    if (rx.test(title) && !rx.test(cleanQuery) && !qPlain.includes(stripViTones(kw))) {
      score -= 32;
    }
  }
  return score;
}

async function searchYouTubeMusic(userText) {
  let cleanQuery = cleanMusicQuery(userText);
  let suggestedReason = '';
  if (isVagueMusicSuggestion(userText, cleanQuery)) {
    const suggested = await suggestSongForMood(userText);
    if (suggested) {
      suggestedReason = cleanQuery;
      cleanQuery = suggested;
    }
  }

  // 1. Direct YouTube Data API v3 with embeddable filter & multi-candidate scoring (0 Gemini quota)
  const ytKey = (state.youtubeApiKey || '').trim();
  if (ytKey) {
    const primaryQ = /bài|nhạc|mv|audio|lyric|remix|cover|acoustic|live|karaoke|lofi|radio|playlist|tết|xuân|bolero/i.test(cleanQuery)
      ? cleanQuery
      : `${cleanQuery} official audio`;
    const queryAttempts = primaryQ === cleanQuery ? [primaryQ] : [primaryQ, cleanQuery];
    for (const qTry of queryAttempts) {
      try {
        const apiUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&regionCode=VN&maxResults=10&relevanceLanguage=vi&q=${encodeURIComponent(qTry)}&key=${encodeURIComponent(ytKey)}`;
        const res = await fetch(apiUrl);
        if (res.ok) {
          const data = await res.json();
          const items = (data && Array.isArray(data.items) ? data.items : []).filter((it) => it && it.id && it.id.videoId);
        if (items.length > 0) {
          items.sort((a, b) => scoreYouTubeCandidate(b, cleanQuery) - scoreYouTubeCandidate(a, cleanQuery));
          const seenIds = new Set();
          const queue = [];
          for (const it of items) {
            const vid = it.id.videoId;
            if (seenIds.has(vid)) continue;
            seenIds.add(vid);
            const sn = it.snippet || {};
            const th = (sn.thumbnails && (sn.thumbnails.high || sn.thumbnails.medium || sn.thumbnails.default) || {}).url
              || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
            queue.push({
              ok: true,
              videoId: vid,
              title: decodeHtmlEntities(sn.title || cleanQuery),
              channel: decodeHtmlEntities(sn.channelTitle || 'YouTube'),
              thumb: th,
              url: `https://www.youtube.com/watch?v=${vid}`
            });
            if (queue.length >= 6) break;
          }
            if (queue.length > 0) {
              return { ...queue[0], queue, suggestedReason };
            }
          }
        }
      } catch (e) {}
    }
  }

  // 2. Public YouTube search fallback (0 Gemini quota)
  const pubTrack = await searchYouTubeViaPublicApi(cleanQuery);
  if (pubTrack && pubTrack.ok) return pubTrack;

  // 3. Lightweight isolated Gemini + Google Search fallback (no chat history, low token budget)
  const gemKey = (state.geminiApiKey || '').trim();
  if (gemKey) {
    const model = state.geminiModel || 'gemini-3.8-flash';
    const prompt =
      `Tìm 1 video nhạc chính xác trên YouTube cho: "${cleanQuery}". ` +
      `Chỉ trả về JSON thuần: {"url":"https://www.youtube.com/watch?v=VIDEO_ID","title":"Tên bài","channel":"Nghệ sĩ"}`;
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(gemKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          tools: [{ google_search: {} }],
          generationConfig: { maxOutputTokens: 180, temperature: 0.1 }
        })
      });
      if (res.ok) {
        const data = await res.json();
        const cand = data.candidates && data.candidates[0];
        const parts = cand && cand.content && cand.content.parts;
        const text = parts ? parts.map((p) => p.text || '').join(' ').trim() : '';

        // Check groundingMetadata chunks first for real YouTube URLs
        const chunks = cand && cand.groundingMetadata && Array.isArray(cand.groundingMetadata.groundingChunks)
          ? cand.groundingMetadata.groundingChunks
          : [];
        for (const ch of chunks) {
          const uri = ch && ch.web && ch.web.uri;
          const gId = extractYouTubeVideoId(uri);
          if (gId) {
            return {
              ok: true,
              videoId: gId,
              title: (ch.web && ch.web.title) || cleanQuery,
              channel: 'YouTube',
              thumb: `https://i.ytimg.com/vi/${gId}/hqdefault.jpg`,
              url: `https://www.youtube.com/watch?v=${gId}`
            };
          }
        }

        if (text) {
          try {
            const match = text.replace(/```json|```/gi, '').trim().match(/\{[\s\S]*\}/);
            if (match) {
              const parsed = JSON.parse(match[0]);
              const videoId = extractYouTubeVideoId(parsed.url || parsed.videoId);
              if (videoId) {
                return {
                  ok: true,
                  videoId,
                  title: parsed.title || cleanQuery,
                  channel: parsed.channel || 'YouTube',
                  thumb: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
                  url: `https://www.youtube.com/watch?v=${videoId}`
                };
              }
            }
          } catch (e) {}
          const directId = extractYouTubeVideoId(text);
          if (directId) {
            return {
              ok: true,
              videoId: directId,
              title: cleanQuery,
              channel: 'YouTube',
              thumb: `https://i.ytimg.com/vi/${directId}/hqdefault.jpg`,
              url: `https://www.youtube.com/watch?v=${directId}`
            };
          }
        }
      }
    } catch (e) {}
  }

  return { ok: false, error: 'Chưa tìm thấy bài hát phù hợp. Bạn thử nói rõ tên bài hoặc thêm YouTube API Key trong Cài đặt nhé.' };
}


async function buildMorningBrief() {
  const user = state.userName || 'Bạn';
  const now = new Date();
  const timeStr = now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const dateStr = now.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
  const hasGem = Boolean((state.geminiApiKey || '').trim());

  const [w, newsRes] = await Promise.all([
    requestGeoAndWeather().catch(() => null),
    hasGem
      ? callGeminiApi('Tóm tắt thật ngắn gọn 3 tin nổi bật mới nhất tại Việt Nam và thế giới hôm nay (mỗi tin 1 câu ngắn, viết liền tự nhiên bằng tiếng Việt, không dùng markdown hay ký tự đặc biệt).', { useSearchGrounding: true }).catch(() => ({ text: null }))
      : Promise.resolve({ text: null })
  ]);

  const sections = [`Chào buổi sáng ${user}! Bây giờ là ${timeStr}, ${dateStr}.`];

  if (w && !w.error && w.temp !== null) {
    if (typeof openWeatherMode === 'function') openWeatherMode(w);
    let wLine = `Thời tiết tại ${w.city} hiện khoảng ${Math.round(w.temp)} độ C, trời ${w.description}`;
    if (Array.isArray(w.forecast) && w.forecast[0] && w.forecast[0].tempMin !== null && w.forecast[0].tempMax !== null) {
      wLine += `, hôm nay dao động từ ${w.forecast[0].tempMin} đến ${w.forecast[0].tempMax} độ, khả năng mưa ${w.forecast[0].rainProb ?? 0} phần trăm`;
    }
    sections.push(wLine + '.');
  }

  const reminders = (state.habits || []).filter((h) => h && h.content).slice(0, 2);
  if (reminders.length > 0) {
    sections.push(`Ghi chú về bạn: ${reminders.map((h) => h.content).join('; ')}.`);
  }

  if (newsRes && newsRes.text) {
    const cleanNews = newsRes.text.replace(/[*#`]+/g, '').trim();
    sections.push(`Điểm tin mới nhất: ${cleanNews}`);
  } else if (!hasGem) {
    sections.push('Bạn thêm Gemini API Key nếu muốn nghe thêm điểm tin mới nhất mỗi sáng nhé.');
  }

  sections.push('Chúc bạn một ngày nhiều năng lượng và thật vui!');
  return {
    text: sections.join(' '),
    routeTag: 'Bản tin sáng',
    voiceContext: 'main',
    weatherData: w && !w.error ? w : null,
    openWeatherStage: Boolean(w && !w.error && w.temp !== null)
  };
}

function parseBargainJson(rawText) {
  const txt = String(rawText || '').trim();
  const m = txt.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      const obj = JSON.parse(m[0]);
      if (obj && (obj.openOffer || obj.maxPrice || obj.sampleQuote)) {
        return {
          ok: true,
          itemName: String(obj.itemName || '').trim(),
          marketRange: String(obj.marketRange || 'Đang ước lượng').trim(),
          openOffer: String(obj.openOffer || '--').trim(),
          maxPrice: String(obj.maxPrice || '--').trim(),
          advice: String(obj.advice || '').trim(),
          sampleQuote: String(obj.sampleQuote || '').trim()
        };
      }
    } catch (e) {}
  }
  return {
    ok: Boolean(txt),
    itemName: '',
    marketRange: 'Xem đánh giá bên dưới',
    openOffer: 'Đề xuất trong lời khuyên',
    maxPrice: '--',
    advice: txt.slice(0, 220),
    sampleQuote: txt
  };
}

async function callBargainStructured({ itemName = '', askingPrice = '', counterNote = '', imageAttachment = null } = {}) {
  const styleMap = {
    polite: 'nhẹ nhàng, lịch sự, tôn trọng người bán',
    friendly: 'vui vẻ, thân thiện, khéo léo tạo thiện cảm để dễ bớt giá',
    firm: 'thực tế, dứt khoát, sẵn sàng rời đi nếu giá quá cao'
  };
  const styleKey = (state && state.bargainStyle) || 'friendly';
  const styleDesc = styleMap[styleKey] || styleMap.friendly;
  const ctxLines = (Array.isArray(bargainContext) ? bargainContext.slice(-4) : [])
    .map((x) => `${x.role === 'user' ? 'Người mua' : 'Tư vấn'}: ${x.text}`)
    .join('\n');
  const hasImg = Boolean(imageAttachment && imageAttachment.base64Data);
  const userSummary = counterNote
    ? `Phản hồi mới của người bán: ${counterNote}`
    : `Món đồ: ${itemName || (hasImg ? 'nhận diện từ ảnh' : 'chưa rõ')}. Giá người bán hét: ${askingPrice || (hasImg ? 'đọc từ ảnh hoặc ước lượng' : 'chưa rõ')}.`;

  const prompt = [
    'Bạn là chuyên gia mặc cả mua sắm tại Việt Nam.',
    `Phong cách: ${styleDesc}.`,
    hasImg ? 'Quan sát kỹ ảnh để nhận diện đúng món đồ và đọc giá trên tem (nếu có).' : '',
    ctxLines ? `Ngữ cảnh trước:\n${ctxLines}` : '',
    userSummary,
    'CHỈ trả về JSON thuần đúng cấu trúc sau (tiếng Việt tự nhiên, không markdown):',
    '{"itemName":"Tên món ngắn","marketRange":"vd: 280k–340k","openOffer":"vd: 260.000đ","maxPrice":"vd: 330.000đ","advice":"Đánh giá 1 câu ngắn","sampleQuote":"1-2 câu nói mặc cả tự nhiên để đọc lại hoặc gửi shop"}'
  ].filter(Boolean).join('\n');

  let raw = '';
  if (hasImg) {
    if (!(state.geminiApiKey || '').trim()) {
      return { ok: false, error: 'Hãy nhập Gemini API Key trong Cài đặt để chụp ảnh & phân tích giá nhé.' };
    }
    const gem = await callGeminiApi(prompt, { imageAttachment });
    raw = gem.text || '';
    if (!raw && gem.error) return { ok: false, error: gem.error };
  } else {
    const groqKey = ((state && state.groqApiKey) || '').trim();
    if (groqKey) {
      try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${groqKey}` },
          body: JSON.stringify({
            model: (state && state.groqModel) || 'llama-3.3-70b-versatile',
            temperature: 0.45,
            max_tokens: 340,
            messages: [{ role: 'user', content: prompt }]
          })
        });
        if (res.ok) {
          const data = await res.json();
          raw = ((((data.choices || [])[0] || {}).message || {}).content || '').trim();
        }
      } catch (e) {}
    }
    if (!raw && (state.geminiApiKey || '').trim()) {
      const gem = await callGeminiApi(prompt);
      raw = gem.text || '';
    }
  }
  if (!raw) {
    return { ok: false, error: 'Chưa kết nối được AI. Kiểm tra Groq/Gemini API Key trong Cài đặt nhé.' };
  }
  const parsed = parseBargainJson(raw);
  if (!Array.isArray(bargainContext)) bargainContext = [];
  bargainContext.push({ role: 'user', text: userSummary });
  bargainContext.push({ role: 'assistant', text: `${parsed.itemName || itemName} | Mở màn ${parsed.openOffer} | Tối đa ${parsed.maxPrice} | ${parsed.sampleQuote}` });
  if (bargainContext.length > 8) bargainContext = bargainContext.slice(-8);
  return parsed;
}

function buildBargainPrompt(userText, hasImage = false) {
  const styleMap = {
    polite: 'nhẹ nhàng, lịch sự, tôn trọng người bán',
    friendly: 'vui vẻ, thân thiện, khéo léo tạo thiện cảm để dễ bớt giá',
    firm: 'thực tế, dứt khoát, ngắn gọn, sẵn sàng rời đi nếu giá quá cao'
  };
  const styleKey = (state && state.bargainStyle) || 'friendly';
  const styleDesc = styleMap[styleKey] || styleMap.friendly;
  const ctxLines = (Array.isArray(bargainContext) ? bargainContext.slice(-4) : [])
    .map((x) => `${x.role === 'user' ? 'Người mua' : 'Tư vấn'}: ${x.text}`)
    .join('\n');
  return [
    'Bạn là trợ lý chuyên mặc cả giá mua sắm tại Việt Nam.',
    `Phong cách mặc cả: ${styleDesc}.`,
    hasImage ? 'Hãy quan sát ảnh: nhận diện món đồ, đọc giá trên tem/bảng giá (nếu có) và ước lượng khoảng giá thị trường hợp lý tại Việt Nam.' : '',
    ctxLines ? `Ngữ cảnh mặc cả trước đó:\n${ctxLines}` : '',
    `Thông tin mới từ người dùng: "${userText || (hasImage ? 'Món đồ trong ảnh này nên mặc cả bao nhiêu?' : '')}"`,
    'Trả lời ngắn gọn bằng tiếng Việt (không dùng markdown rườm rà, dễ đọc thành tiếng), đúng 4 ý:',
    '1) Đánh giá giá nhanh (1 câu)',
    '2) Giá mở màn nên trả (con số cụ thể)',
    '3) Giá chốt tối đa nên mua (con số cụ thể)',
    '4) Câu nói mặc cả mẫu (1 câu tự nhiên để nói lại hoặc gửi shop).'
  ].filter(Boolean).join('\n');
}

async function callBargainReply(userText, imageAttachment = null) {
  const prompt = buildBargainPrompt(userText, Boolean(imageAttachment && imageAttachment.base64Data));
  let answer = '';
  if (intent === 'bargain_on') {
    if (typeof setBargainMode === 'function') setBargainMode(true);
    else isBargainMode = true;
    return { text: 'Đã bật chế độ mặc cả! Bạn chụp ảnh món đồ/tem giá hoặc đọc tên món kèm giá người bán hét để mình tính giá trả ngay nhé.', routeTag: 'Mặc cả' };
  }
  if (intent === 'bargain_off') {
    if (typeof setBargainMode === 'function') setBargainMode(false);
    else isBargainMode = false;
    return { text: 'Đã tắt chế độ mặc cả, quay lại trò chuyện bình thường nhé.', routeTag: 'Mặc cả' };
  }
  if (typeof isBargainMode !== 'undefined' && isBargainMode) {
    return await callBargainReply(userText, imageAttachment);
  }

  if (imageAttachment && imageAttachment.base64Data) {
    if ((state.geminiApiKey || '').trim()) {
      const gem = await callGeminiApi(prompt, { imageAttachment });
      answer = gem.text || '';
      if (!answer && gem.error) return { text: gem.error, routeTag: 'Mặc cả · Camera', isError: true };
    } else {
      return { text: 'Bạn hãy nhập Gemini API Key trong Cài đặt để chụp ảnh và mặc cả giá nhé.', routeTag: 'Mặc cả · Camera' };
    }
  } else {
    const groqKey = ((state && state.groqApiKey) || '').trim();
    if (groqKey) {
      try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${groqKey}` },
          body: JSON.stringify({
            model: (state && state.groqModel) || 'llama-3.3-70b-versatile',
            temperature: 0.5,
            max_tokens: 320,
            messages: [{ role: 'user', content: prompt }]
          })
        });
        if (res.ok) {
          const data = await res.json();
          answer = ((((data.choices || [])[0] || {}).message || {}).content || '').trim();
        }
      } catch (e) {}
    }
    if (!answer && (state.geminiApiKey || '').trim()) {
      const gem = await callGeminiApi(prompt);
      answer = gem.text || '';
    }
  }
  if (!answer) {
    return { text: 'Chưa kết nối được AI để tính giá mặc cả. Bạn kiểm tra Groq/Gemini API Key trong Cài đặt nhé.', routeTag: 'Mặc cả', isError: true };
  }
  if (!Array.isArray(bargainContext)) bargainContext = [];
  bargainContext.push({ role: 'user', text: userText || '[Ảnh món đồ]' });
  bargainContext.push({ role: 'assistant', text: answer.slice(0, 260) });
  if (bargainContext.length > 8) bargainContext = bargainContext.slice(-8);
  return { text: answer, routeTag: imageAttachment ? 'Mặc cả · Camera' : 'Mặc cả' };
}

async function buildReply(userText, calledName, imageAttachment = null) {
  const lower = userText.toLowerCase();
  const ai = state.aiName;
  const user = state.userName;
  const intent = classifyInputIntent(userText);

  const hasGroqKey = Boolean((state.groqApiKey || '').trim());
  const hasKey = Boolean((state.geminiApiKey || '').trim());
  const maybeReadWithLive = async (resObj) => {
    if (hasKey && state.liveReadLookup !== false && resObj && resObj.text && !resObj.isError) {
      const liveVoice = await speakResultWithLiveVoice(resObj.text);
      if (liveVoice.spokenAlready) {
        return {
          ...resObj,
          spokenAlready: true,
          remainingMs: liveVoice.remainingMs,
          routeTag: resObj.routeTag ? `${resObj.routeTag} · Live` : 'Live Voice'
        };
      }
    }
    return resObj;
  };

  if (imageAttachment && imageAttachment.base64Data) {
    if (!hasKey) {
      return { text: 'Bạn hãy nhập Gemini API Key trong phần Cài đặt để An xem và phân tích hình ảnh nhé.', routeTag: 'Thị giác' };
    }
    const gemVision = await callGeminiApi(userText, { imageAttachment });
    if (gemVision.text) {
      return await maybeReadWithLive({ text: gemVision.text, routeTag: 'Thị giác' });
    }
    return { text: gemVision.error || 'An chưa phân tích được ảnh này, bạn thử lại nhé.', routeTag: 'Thị giác', isError: true };
  }

  if (intent === 'music_stop') {
    if (typeof stopYouTubeMusicMode === 'function') stopYouTubeMusicMode();
    return { text: 'Đã tắt nhạc và quay lại giao diện chính rồi nhé.', routeTag: 'YouTube Music' };
  }

  if (intent === 'music_suggest') {
    let song = await suggestSongForMood(userText, rejectedMusicSuggestions);
    let verified = await searchYouTubeMusic(song);
    if ((!verified || !verified.ok) && song) {
      rejectedMusicSuggestions.push(song);
      song = await suggestSongForMood(userText, rejectedMusicSuggestions);
      verified = await searchYouTubeMusic(song);
    }
    const displayName = (verified && verified.ok) ? verified.title : song;
    pendingMusicSuggestion = {
      moodText: userText,
      suggestedTitle: displayName,
      track: (verified && verified.ok) ? verified : null
    };
    return {
      text: `Mình gợi ý bài "${displayName}" nhé! Bạn đồng ý thì bảo mình bật, còn chưa hợp thì cứ nói "bài khác" để mình chọn lại.`,
      routeTag: 'Gợi ý nhạc'
    };
  }
  if (intent === 'music') {
    pendingMusicSuggestion = null;
    const track = await searchYouTubeMusic(userText);
    if (track.ok) {
      return {
        text: `Đang mở bài ${track.title} trên YouTube.`,
        musicTrack: track,
        spokenAlready: true,
        remainingMs: 0,
        routeTag: 'YouTube Music'
      };
    }
    return { text: track.error, routeTag: 'YouTube Music', isError: true };
  }

  if (intent === 'morning_brief') {
    return await buildMorningBrief();
  }

  if (intent === 'story') {
    const isBedtime = /đi\s*ngủ|ru\s*ngủ|trước\s*khi\s*ngủ|dễ\s*ngủ|khó\s*ngủ/i.test(lower);
    const sfxPrompt = /ma|kinh\s*dị|rùng\s*rợn|ám\s*ảnh/i.test(lower)
      ? 'eerie wind howling softly at night, distant creaking wooden door, subtle suspenseful horror ambience'
      : (isBedtime || /mưa|buồn/i.test(lower)
          ? 'gentle rain falling on window, soft distant thunder, calm night ambience'
          : 'warm cozy fireplace crackling softly, gentle night crickets ambience');
    const sfxVolume = isBedtime ? 0.2 : 0.28;
    const storyPrompt = isBedtime
      ? `Hãy kể một câu chuyện ru ngủ dài và êm dịu bằng tiếng Việt (16-22 câu, chia 3 phần tự nhiên: mở đầu thư giãn, diễn biến bình yên, kết thúc nhẹ nhàng đưa người nghe vào giấc ngủ). Giọng văn chậm rãi, ấm áp, tuyệt đối không dùng ký tự markdown hay tiêu đề. Yêu cầu: "${userText}"`
      : `Hãy kể một câu chuyện dài và lôi cuốn bằng tiếng Việt (12-18 câu, có mở đầu, cao trào, kết thúc giàu cảm xúc, nhịp ngắt tự nhiên khi đọc thành tiếng, không dùng ký tự markdown hay tiêu đề) theo yêu cầu: "${userText}"`;
    const routeBase = isBedtime ? 'Chuyện ngủ' : 'Kể chuyện';
    if (hasGroqKey) {
      const groqStory = await callGroqChat(storyPrompt, { skipHistory: true, temperature: isBedtime ? 0.78 : 0.85, maxTokens: 1800 });
      if (groqStory.text) {
        return { text: groqStory.text, routeTag: `${routeBase} · Groq`, expressive: true, voiceContext: 'story', sfxPrompt, sfxVolume };
      }
    }
    if (hasKey) {
      const gemStory = await callGeminiApi(storyPrompt, { useSearchGrounding: false });
      if (gemStory.text) {
        return { text: gemStory.text, routeTag: routeBase, expressive: true, voiceContext: 'story', sfxPrompt, sfxVolume };
      }
    }
    const s = STORIES[state.storyIndex++ % STORIES.length];
    saveState();
    return { text: s, routeTag: routeBase, expressive: true, voiceContext: 'story', sfxPrompt, sfxVolume };
  }

  if (intent === 'learn') {
    const learned = await researchAndLearnTopic(userText);
    if (learned.ok) {
      return await maybeReadWithLive({ text: learned.spokenSummary, routeTag: 'Tự học' });
    }
    return { text: learned.error, routeTag: 'Tự học', isError: true };
  }

  if (intent === 'location') {
    const loc = await getCurrentAddress();
    if (loc.address) return await maybeReadWithLive({ text: `Hiện tại bạn đang ở khu vực ${loc.address}.`, routeTag: 'Định vị' });
    return { text: loc.error, routeTag: 'Định vị', isError: true };
  }

  if (intent === 'weather_stop') {
    if (typeof stopWeatherMode === 'function') stopWeatherMode();
    return { text: 'Đã đóng giao diện thời tiết và tắt định vị rồi nhé.', routeTag: 'Thời tiết' };
  }

  if (intent === 'weather') {
    const w = await requestGeoAndWeather();
    if (w && !w.error && w.temp !== null) {
      if (typeof openWeatherMode === 'function') openWeatherMode(w);
      let spokenWeather = `Hiện tại ở ${w.city} đang khoảng ${Math.round(w.temp)} độ C, trời ${w.description}, độ ẩm ${w.humidity} phần trăm.`;
      if (Array.isArray(w.forecast) && w.forecast.length > 1) {
        if (/ngày\s*kia|mốt/i.test(lower) && w.forecast[2]) {
          const f = w.forecast[2];
          spokenWeather = `Dự báo ngày kia ở ${w.city}: trời ${f.description}, từ ${f.tempMin} đến ${f.tempMax} độ C, khả năng mưa ${f.rainProb ?? 0} phần trăm.`;
        } else if (/ngày\s*mai|\bmai\b/i.test(lower) && w.forecast[1]) {
          const f = w.forecast[1];
          spokenWeather = `Dự báo ngày mai ở ${w.city}: trời ${f.description}, từ ${f.tempMin} đến ${f.tempMax} độ C, khả năng mưa ${f.rainProb ?? 0} phần trăm.`;
        } else if (/tuần|7\s*ngày|dự\s*báo/i.test(lower)) {
          const brief = w.forecast.slice(0, 7).map((f) => `${f.dayLabel} ${f.tempMin}–${f.tempMax}°C (${f.description})`).join(', ');
          spokenWeather = `Dự báo 7 ngày tới ở ${w.city}: ${brief}.`;
        }
      }
      const replyObj = await maybeReadWithLive({
        text: spokenWeather,
        routeTag: 'Thời tiết'
      });
      replyObj.weatherData = w;
      replyObj.openWeatherStage = true;
      return replyObj;
    }
    if (w && w.error) return { text: w.error, routeTag: 'Thời tiết', isError: true };
    if (!(state.weatherApiKey || '').trim()) {
      return { text: 'Bạn hãy mở Cài đặt và nhập API Key của OpenWeatherMap để mình xem thời tiết cho bạn nhé.', routeTag: 'Thời tiết' };
    }
  }

  if (intent === 'chat' && hasGroqKey) {
    const groqRes = await callGroqChat(userText);
    if (groqRes.text) {
      const voiceContext = /buồn|mệt|áp\s*lực|căng\s*thẳng|tâm\s*sự|cô\s*đơn|khóc|vui|cười|hạnh\s*phúc/i.test(lower) ? 'comfort' : 'main';
      return { text: groqRes.text, routeTag: 'Groq', voiceContext };
    }
    if (!hasKey && groqRes.error) {
      return { text: groqRes.error, routeTag: 'Groq', isError: true };
    }
  }

  if (intent === 'chat' && hasKey) {
    const liveRes = await callGeminiLiveChat(userText);
    if (liveRes.ok && (liveRes.gotAudio || liveRes.text)) {
      return {
        text: liveRes.text || 'An vừa trả lời bằng giọng nói trực tiếp.',
        spokenAlready: liveRes.gotAudio,
        remainingMs: liveRes.remainingMs,
        routeTag: 'Live Voice'
      };
    }
  }

  if (hasKey) {
    const gem = await callGeminiApi(userText, { useSearchGrounding: intent === 'lookup' });
    if (gem.text) {
      return await maybeReadWithLive({ text: gem.text, routeTag: intent === 'lookup' ? 'Tra cứu' : 'REST' });
    }
    if (gem.hasKey && gem.error) return { text: gem.error, routeTag: null, isError: true };
  }

  if (calledName) {
    const w = currentWeather && currentWeather.temp !== null ? ` Ở ${currentWeather.city} đang ${Math.round(currentWeather.temp)} độ.` : '';
    return { text: `${getTimeGreeting()} ${user}! ${ai} đang nghe đây.${w} Bạn muốn hỏi kiến thức, xem thời tiết hay tâm sự gì nào?`, routeTag: null };
  }
  if (lower.includes('kể chuyện')) {
    const s = STORIES[state.storyIndex++ % STORIES.length];
    saveState();
    return { text: s, routeTag: null };
  }
  if (lower.includes('vui') || lower.includes('chuyện cười')) {
    const j = JOKES[state.jokeIndex++ % JOKES.length];
    saveState();
    return { text: j, routeTag: null };
  }
  if (lower.includes('buồn') || lower.includes('mệt') || lower.includes('tâm sự')) {
    return { text: `Nghe ${user} nói vậy ${ai} thương quá. Cứ kể hết ra đây, ${ai} đang ngồi lắng nghe bạn đây.`, routeTag: null };
  }
  return { text: `${ai} đã nghe rõ rồi ${user}. Bạn hãy nhập Groq hoặc Gemini API Key trong phần Cài đặt để mình trò chuyện thông minh và nhớ ngữ cảnh sâu hơn nhé.`, routeTag: null };
}


async function analyzeAndLearnContent(sourceLabel, rawText) {
  const clean = (rawText || '').trim().slice(0, 8000);
  if (clean.length < 4) {
    showToast('Nội dung quá ngắn để AI học.');
    return false;
  }
  if (sourceLabel !== 'Link' && clean.length < 100 && !/^https?:\/\//i.test(clean) && (state.geminiApiKey || '').trim()) {
    const res = await researchAndLearnTopic(clean);
    return res.ok;
  }
  if (clean.length < 15) {
    showToast('Nội dung quá ngắn để AI học.');
    return false;
  }

  let title = sourceLabel === 'Link' ? 'Bài viết chia sẻ' : (clean.slice(0, 40) + (clean.length > 40 ? '...' : ''));
  let speakingStyle = '';
  let keyTakeaways = clean.slice(0, 140) + (clean.length > 140 ? '...' : '');

  if ((state.geminiApiKey || '').trim()) {
    const prompt =
      `Đọc kỹ nội dung sau và rút ra bài học để AI giao tiếp tự nhiên, gần gũi, không bị cứng nhắc câu từ.\n` +
      `Nội dung:\n${clean}\n\n` +
      `Chỉ trả về JSON thuần (không markdown) theo mẫu:\n` +
      `{"title":"tiêu đề ngắn tối đa 8 từ","speakingStyle":"cách xưng hô, từ ngữ, nhịp câu, sắc thái tự nhiên rút ra (1-2 câu)","keyTakeaways":"kiến thức hoặc quan điểm cốt lõi đáng nhớ (1-2 câu)"}`;
    const raw = await callGeminiSimplePrompt(prompt);
    if (raw) {
      try {
        const match = raw.replace(/```json|```/gi, '').trim().match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]);
          if (parsed.title) title = parsed.title.trim();
          if (parsed.speakingStyle) speakingStyle = parsed.speakingStyle.trim();
          if (parsed.keyTakeaways) keyTakeaways = parsed.keyTakeaways.trim();
        }
      } catch (e) {}
    }
  } else {
    showToast('Chưa có Gemini Key — tạm lưu nội dung thô.');
  }

  state.learnings = state.learnings || [];
  state.learnings.unshift({
    id: 'lr_' + Date.now(),
    title,
    source: sourceLabel,
    speakingStyle,
    keyTakeaways,
    learnedAt: new Date().toISOString()
  });
  if (state.learnings.length > 25) state.learnings = state.learnings.slice(0, 25);
  saveState();
  renderLearnings();
  return true;
}

// Premium Three.js 3D Sci-Fi Core + Voice-Reactive Waveform Engine (with 2D fallback)
