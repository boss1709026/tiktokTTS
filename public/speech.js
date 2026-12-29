// Biến sự kiện TikTok thành câu đọc. Không phụ thuộc trình duyệt nên chạy được trong test.

export const DEFAULT_SETTINGS = {
  voice: 'hoaimy',
  rate: 1.1,
  volume: 1,
  comment: true, gift: true, follow: true, share: true,
  templates: {
    comment: '{ten} nói: {noidung}',
    gift: 'Cảm ơn {ten} đã tặng {soluong} {qua}',
    follow: 'Cảm ơn {ten} đã theo dõi kênh',
    share: 'Cảm ơn {ten} đã chia sẻ phiên live',
  },
  blockedWords: 'địt, lồn, cặc, đm, vcl, đụ',
  maxComments: 8,
};

const NAME_LIMIT = 30;
const COMMENT_LIMIT = 150;
const UNKNOWN_NAME = 'một bạn';

function tidy(text) {
  return String(text ?? '')
    .normalize('NFKC') // đổi chữ kiểu 𝓣𝓾𝓪̂𝓷 về chữ thường
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\[[^\]\s]{1,24}\]/g, ' ') // emote dạng [cười]
    .replace(/[^\p{L}\p{M}\p{N}\s.,!?:%+\-/]/gu, ' ')
    .replace(/([^\p{N}])\1{2,}/gu, '$1$1') // "đẹpppppp" thành "đẹpp"
    .replace(/([.,!?:])\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function cut(text, limit) {
  if (text.length <= limit) return text;
  const space = text.lastIndexOf(' ', limit);
  return text.slice(0, space > 0 ? space : limit);
}

const hasContent = (text) => /[\p{L}\p{N}]/u.test(text);
const words = (text) => ` ${text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()} `;

export function hasBlockedWord(text, blockedWords) {
  const haystack = words(String(text ?? ''));
  return blockedWords.split(/[,\n]/).map(words).some((word) => word.trim() && haystack.includes(word));
}

export function cleanName(user, blockedWords = '') {
  for (const candidate of [user?.name, user?.username]) {
    const name = cut(tidy(candidate).replace(/[.:/\-]+/g, ' ').replace(/\s+/g, ' ').trim(), NAME_LIMIT);
    if (hasContent(name) && !hasBlockedWord(name, blockedWords)) return name;
  }
  return UNKNOWN_NAME;
}

/** Trả về câu cần đọc, hoặc null nếu sự kiện này không nên đọc. */
export function buildSpeech(event, settings) {
  if (!settings[event.type]) return null;
  const values = { ten: cleanName(event.user, settings.blockedWords) };

  if (event.type === 'comment') {
    if (hasBlockedWord(event.text, settings.blockedWords)) return null;
    values.noidung = cut(tidy(event.text), COMMENT_LIMIT);
    if (!hasContent(values.noidung)) return null;
  }
  if (event.type === 'gift') {
    values.soluong = String(event.count);
    values.qua = tidy(event.giftName) || 'món quà';
  }
  const template = settings.templates[event.type] || DEFAULT_SETTINGS.templates[event.type];
  const sentence = template.replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match);
  return cut(sentence.trim(), 300) || null;
}

const PRIORITY = { gift: 0, follow: 1, share: 1, comment: 2 };

/** Hàng đợi đọc: quà trước, rồi theo dõi/chia sẻ, rồi bình luận. Bình luận cũ bị bỏ khi quá đông. */
export class SpeechQueue {
  items = [];

  add(item, maxComments) {
    const at = this.items.findIndex((other) => PRIORITY[other.type] > PRIORITY[item.type]);
    this.items.splice(at < 0 ? this.items.length : at, 0, item);
    const dropped = [];
    const comments = this.items.filter(({ type }) => type === 'comment');
    while (comments.length > maxComments) {
      const oldest = comments.shift();
      this.items.splice(this.items.indexOf(oldest), 1);
      dropped.push(oldest);
    }
    return dropped;
  }

  next() { return this.items.shift(); }
  peek() { return this.items[0]; }
  clear() { return this.items.splice(0); }
  get length() { return this.items.length; }
}
