// @version v2026.12.20-story-studio | @updated 2026-12-20 15:23+07
// Vercel Serverless Function: Tải và bóc tách văn bản truyện sạch từ URL người dùng gán

function isBlockedHostname(hostname) {
  const h = String(hostname || '').toLowerCase().trim();
  if (!h) return true;
  if (h === 'localhost' || h === '::1' || h === '0.0.0.0' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return true;
  const m172 = h.match(/^172\.(\d{1,3})\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function decodeHtml(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&hellip;/gi, '...')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

function stripTags(html) {
  return decodeHtml(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractTitle(html) {
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (h1) {
    const t = stripTags(h1[1]);
    if (t.length >= 2 && t.length <= 160) return t;
  }
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  if (og) {
    const t = decodeHtml(og[1]).trim();
    if (t.length >= 2) return t;
  }
  const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleTag) {
    return stripTags(titleTag[1]).split(/\s*[|\-–]\s*/)[0].trim();
  }
  return 'Truyện từ liên kết';
}

function extractNextChapterUrl(html, baseUrl) {
  const relNext = html.match(/<a[^>]+rel=["'][^"']*next[^"']*["'][^>]+href=["']([^"']+)["']/i)
    || html.match(/<link[^>]+rel=["']next["'][^>]+href=["']([^"']+)["']/i);
  if (relNext && relNext[1]) {
    try {
      const resolved = new URL(decodeHtml(relNext[1]), baseUrl);
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') return resolved.href;
    } catch (e) {}
  }
  const anchorRx = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = anchorRx.exec(html)) !== null) {
    const label = stripTags(m[2]).toLowerCase();
    if (/^(?:chương\s*(?:sau|tiếp|kế(?:\s*tiếp)?)|tập\s*(?:sau|tiếp)|trang\s*sau|next\s*chapter|next)$/i.test(label)) {
      try {
        const resolved = new URL(decodeHtml(m[1]), baseUrl);
        if ((resolved.protocol === 'http:' || resolved.protocol === 'https:') && resolved.href !== baseUrl) {
          return resolved.href;
        }
      } catch (e) {}
    }
  }
  return '';
}

function extractMainStoryText(html) {
  let cleaned = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe|form|nav|header|footer|aside)[^>]*>[\s\S]*?<\/\1>/gi, ' ');

  // Prefer <article> or common chapter containers when present and substantial
  let container = '';
  const articleMatch = cleaned.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
  if (articleMatch && stripTags(articleMatch[1]).length > 350) {
    container = articleMatch[1];
  } else {
    const chapterMatch = cleaned.match(/<div[^>]+(?:id|class)=["'][^"']*(?:chapter-c|chapter-content|story-content|entry-content|post-content|box-chap|reading-content|noi-dung|noidung)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    if (chapterMatch && stripTags(chapterMatch[1]).length > 300) {
      container = chapterMatch[1];
    }
  }
  const target = container || cleaned;

  const blocks = [];
  const pRx = /<(?:p|div|li|blockquote)[^>]*>([\s\S]*?)<\/(?:p|div|li|blockquote)>/gi;
  let m;
  while ((m = pRx.exec(target)) !== null) {
    const inner = m[1].replace(/<br\s*\/?>/gi, '\n');
    const txt = stripTags(inner);
    if (txt.length >= 25 && !/^(?:quảng cáo|bình luận|đăng nhập|chia sẻ|theo dõi|copyright|©)/i.test(txt)) {
      blocks.push(txt);
    }
  }

  let result = blocks.length >= 2
    ? blocks.join('\n\n')
    : stripTags(target.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n'));

  // Remove excessive whitespace and duplicate short noise lines
  result = result
    .split(/\n{2,}/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length >= 15)
    .join('\n\n');

  return result.slice(0, 60000);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  const rawUrl = String((req.query && req.query.url) || '').trim();
  if (!rawUrl) {
    return res.status(400).json({ ok: false, error: 'Thiếu đường dẫn URL truyện.' });
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch (e) {
    return res.status(400).json({ ok: false, error: 'Đường dẫn URL không hợp lệ.' });
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || isBlockedHostname(parsed.hostname)) {
    return res.status(400).json({ ok: false, error: 'Chỉ hỗ trợ đường dẫn http/https công khai.' });
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const upstream = await fetch(parsed.href, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        'Accept': 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
        'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.7'
      }
    });
    clearTimeout(timer);

    if (!upstream.ok) {
      const msg = (upstream.status === 403 || upstream.status === 401 || upstream.status === 503)
        ? `Trang web chặn tải tự động (${upstream.status}). Bạn hãy mở link, copy đoạn chữ và dán vào ô thủ công nhé.`
        : `Không tải được trang web (mã lỗi ${upstream.status}).`;
      return res.status(502).json({ ok: false, error: msg });
    }

    const ctype = String(upstream.headers.get('content-type') || '').toLowerCase();
    if (!ctype.includes('text/html') && !ctype.includes('text/plain') && !ctype.includes('xhtml')) {
      return res.status(415).json({ ok: false, error: 'Liên kết này không phải trang văn bản/HTML.' });
    }

    const rawBody = (await upstream.text()).slice(0, 1800000);
    if (ctype.includes('text/plain')) {
      const plain = rawBody.trim().slice(0, 60000);
      return res.status(200).json({
        ok: true,
        url: parsed.href,
        title: parsed.pathname.split('/').pop() || 'Văn bản từ link',
        text: plain,
        nextUrl: '',
        charCount: plain.length
      });
    }

    const title = extractTitle(rawBody);
    const text = extractMainStoryText(rawBody);
    const nextUrl = extractNextChapterUrl(rawBody, parsed.href);

    if (!text || text.length < 80) {
      return res.status(422).json({
        ok: false,
        error: 'Không tách được nội dung truyện từ trang này (có thể trang tải bằng JavaScript hoặc chặn bot). Bạn copy chữ dán tay nhé.'
      });
    }

    return res.status(200).json({
      ok: true,
      url: parsed.href,
      title,
      text,
      nextUrl,
      charCount: text.length
    });
  } catch (err) {
    clearTimeout(timer);
    return res.status(504).json({
      ok: false,
      error: 'Quá thời gian kết nối hoặc trang web từ chối truy cập. Bạn thử dán chữ thủ công nhé.'
    });
  }
}
