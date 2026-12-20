// @version v2026.12.20-story-studio | @updated 2026-12-20 15:23+07
// Vercel Serverless Function: Proxy miễn phí Microsoft Edge Neural TTS (Hoài My / Nam Minh)
// Đã đi kèm package.json cài sẵn `msedge-tts` (^2.1.1) — đẩy cả thư mục lên Vercel là tự chạy.
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const text = String(body.text || '').trim().slice(0, 4000);
    const voice = String(body.voice || 'vi-VN-HoaiMyNeural').trim();
    if (!text) return res.status(400).json({ error: 'Missing text' });

    const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts');
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(text);

    const chunks = [];
    await new Promise((resolve, reject) => {
      audioStream.on('data', (c) => chunks.push(c));
      audioStream.on('end', resolve);
      audioStream.on('error', reject);
    });
    const audioBuf = Buffer.concat(chunks);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(audioBuf);
  } catch (err) {
    return res.status(502).json({
      error: 'Edge TTS proxy lỗi khi tổng hợp giọng nói.',
      detail: err && err.message ? err.message : String(err)
    });
  }
}
