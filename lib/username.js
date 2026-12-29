const USERNAME_RE = /^[\p{L}\p{N}._]{2,30}$/u;

function fromProfileUrl(url) {
  return /^\/@([^/]+)/.exec(decodeURIComponent(url.pathname))?.[1] ?? null;
}

function toTikTokUrl(text) {
  if (!/tiktok\.com\//i.test(text)) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    const isTikTok = /(^|\.)tiktok\.com$/i.test(url.hostname);
    return isTikTok ? url : null;
  } catch {
    return null;
  }
}

/** Nhận "@ten", "ten", link hồ sơ/live hoặc link rút gọn vt.tiktok.com và trả về username. */
export async function resolveUsername(input, fetchImpl = fetch) {
  const text = String(input ?? '').trim();
  const url = toTikTokUrl(text);
  let name = url ? fromProfileUrl(url) : text.replace(/^@/, '');

  if (url && !name) {
    url.protocol = 'https:';
    const res = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(10_000) }).catch(() => null);
    const finalUrl = res?.url ? toTikTokUrl(res.url) : null;
    name = finalUrl ? fromProfileUrl(finalUrl) : null;
  }
  if (!name || !USERNAME_RE.test(name)) {
    throw new Error('Username không hợp lệ. Hãy nhập dạng @tenkenh hoặc dán link kênh TikTok.');
  }
  return name.toLowerCase();
}
