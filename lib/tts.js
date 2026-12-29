import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { proxyAgent } from './proxy.js';

export const VOICES = {
  hoaimy: { label: 'Hoài My (nữ)', edge: 'vi-VN-HoaiMyNeural' },
  namminh: { label: 'Nam Minh (nam)', edge: 'vi-VN-NamMinhNeural' },
  google: { label: 'Chị Google (nữ)' },
};
export const DEFAULT_VOICE = 'hoaimy';
export const MAX_TEXT = 300;

const TIMEOUT_MS = 10_000;
const CACHE_LIMIT = 200;
const XML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

export const escapeXml = (text) => text.replace(/[&<>"']/g, (c) => XML_ESCAPES[c]);

const EDGE_ATTEMPTS = 3;
const edgeClients = new Map();

function openEdge(voice) {
  const tts = new MsEdgeTTS({ agent: proxyAgent, connectionTimeoutMs: TIMEOUT_MS, synthesisTimeoutMs: TIMEOUT_MS });
  const client = { tts, ready: tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3) };
  client.ready.catch(() => {});
  edgeClients.set(voice, client);
  return client;
}

/** Dùng lại kết nối cho nhanh. Edge hay ngắt giữa chừng nên thử lại vài lần bằng kết nối mới. */
async function edgeSpeech(text, voice) {
  for (let attempt = 1; ; attempt += 1) {
    const client = edgeClients.get(voice) ?? openEdge(voice);
    try {
      await client.ready;
      const chunks = [];
      for await (const chunk of client.tts.toStream(escapeXml(text)).audioStream) chunks.push(chunk);
      if (!chunks.length) throw new Error('âm thanh rỗng');
      return Buffer.concat(chunks);
    } catch (err) {
      // Yêu cầu khác có thể đã thay kết nối này rồi, khi đó giữ kết nối mới.
      if (edgeClients.get(voice) === client) edgeClients.delete(voice);
      client.tts.close();
      if (attempt >= EDGE_ATTEMPTS) throw err;
    }
  }
}

/** Google chỉ nhận khoảng 200 ký tự mỗi lần nên câu dài được cắt theo từ. */
export function splitText(text, max = 180) {
  const parts = [];
  let rest = text.trim();
  while (rest.length > max) {
    const space = rest.lastIndexOf(' ', max);
    const cut = space > 0 ? space : max;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

async function googleSpeech(text) {
  const buffers = [];
  for (const part of splitText(text)) {
    const query = new URLSearchParams({ ie: 'UTF-8', client: 'tw-ob', tl: 'vi', q: part });
    const res = await fetch(`https://translate.google.com/translate_tts?${query}`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Google TTS trả về ${res.status}`);
    buffers.push(Buffer.from(await res.arrayBuffer()));
  }
  return Buffer.concat(buffers);
}

/** Tạo giọng đọc MP3: dùng Microsoft Edge, tự chuyển sang Google nếu lỗi. Có bộ nhớ đệm. */
export function createSynthesizer({ edge = edgeSpeech, google = googleSpeech } = {}) {
  const cache = new Map();

  async function generate(text, voiceId) {
    const { edge: edgeVoice } = VOICES[voiceId];
    if (edgeVoice) {
      try {
        const audio = await edge(text, edgeVoice);
        if (audio.length) return audio;
        console.warn('[TTS] Edge trả về âm thanh rỗng, chuyển sang Google');
      } catch (err) {
        console.warn('[TTS] Edge lỗi, chuyển sang Google:', err?.message ?? err);
      }
    }
    const audio = await google(text);
    if (!audio.length) throw new Error('Không tạo được âm thanh');
    return audio;
  }

  return function synthesize(text, voiceId = DEFAULT_VOICE) {
    const key = `${voiceId}|${text}`;
    let audio = cache.get(key);
    if (audio) {
      cache.delete(key);
    } else {
      audio = generate(text, voiceId);
      audio.catch(() => cache.delete(key));
    }
    cache.set(key, audio);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
    return audio;
  };
}
