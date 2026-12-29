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
  replacements: [
    { from: 'ko', to: 'không' },
    { from: 'đc', to: 'được' },
    { from: 'dc', to: 'được' },
    { from: 'mn', to: 'mọi người' },
  ],
  maxComments: 8,
};

const NAME_LIMIT = 30;
const COMMENT_LIMIT = 150;
const UNKNOWN_NAME = 'một bạn';

// Bỏ ký tự chọn kiểu emoji (U+FE0F) để "❤" và "❤️" được coi là một.
const normalize = (text) => String(text ?? '').normalize('NFKC').replace(/\uFE0F/g, '');

/**
 * Đổi từ hoặc ký tự theo bảng của người dùng. Mục toàn chữ và số chỉ khớp nguyên từ ("ko" không đụng
 * tới "kon"); mục có ký hiệu hoặc emoji khớp ở mọi chỗ, và một chuỗi lặp liền nhau chỉ đọc một lần.
 */
export function replaceWords(text, replacements = []) {
  const entries = replacements
    .map(({ from, to }) => ({ from: normalize(from).trim(), to: normalize(to).trim() }))
    .filter(({ from }) => from)
    .sort((a, b) => b.from.length - a.from.length);
  const source = normalize(text).replace(/https?:\/\/\S+/gi, ' ');
  if (!entries.length) return source;
  const isWord = (from) => /^[\p{L}\p{M}\p{N}\s]+$/u.test(from);
  const pattern = entries.map(({ from }) => {
    const escaped = from.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&').replace(/\s+/g, '\\s+');
    return isWord(from) ? `(?<![\\p{L}\\p{M}\\p{N}])(${escaped})(?![\\p{L}\\p{M}\\p{N}])` : `(${escaped})(?:\\s*${escaped})*`;
  }).join('|');
  return source.replace(new RegExp(pattern, 'giu'), (match, ...groups) => {
    const { from, to } = entries[groups.slice(0, entries.length).findIndex((group) => group !== undefined)];
    return isWord(from) ? to : ` ${to} `;
  });
}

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

export function cleanName(user, blockedWords = '', replacements = []) {
  for (const candidate of [user?.name, user?.username]) {
    const name = cut(tidy(replaceWords(candidate, replacements)).replace(/[.:/\-]+/g, ' ').replace(/\s+/g, ' ').trim(), NAME_LIMIT);
    if (hasContent(name) && !hasBlockedWord(name, blockedWords)) return name;
  }
  return UNKNOWN_NAME;
}

/** Khoá nhận diện một loại quà: ID của TikTok, hoặc tên nếu thiếu ID. Rỗng nếu thiếu cả hai. */
export const giftKey = ({ giftId, giftName }) => (giftId && giftId !== '0' ? String(giftId) : giftName || '');

/** Thêm quà vào danh sách nếu chưa có. Trả về true khi có thay đổi cần lưu. */
export function rememberGift(gifts, event) {
  const key = giftKey(event);
  if (!key) return false;
  const known = gifts.find((gift) => gift.key === key);
  if (!known) {
    gifts.unshift({ key, name: event.giftName, image: event.giftImage, diamonds: event.diamonds, say: '' });
    return true;
  }
  // Lần đầu TikTok không gửi tên thì bổ sung khi có.
  if (known.name || !event.giftName) return false;
  known.name = event.giftName;
  return true;
}

/** Trả về câu cần đọc, hoặc null nếu sự kiện này không nên đọc. */
export function buildSpeech(event, settings, gifts = []) {
  if (!settings[event.type]) return null;
  const values = { ten: cleanName(event.user, settings.blockedWords, settings.replacements) };

  if (event.type === 'comment') {
    // Thay từ trước rồi mới lọc, để từ cấm đã được thay bằng từ khác vẫn đọc được.
    const text = replaceWords(event.text, settings.replacements);
    if (hasBlockedWord(text, settings.blockedWords)) return null;
    values.noidung = cut(tidy(text), COMMENT_LIMIT);
    if (!hasContent(values.noidung)) return null;
  }
  if (event.type === 'gift') {
    values.soluong = String(event.count);
    const say = gifts.find((gift) => gift.key === giftKey(event))?.say;
    values.qua = tidy(say) || tidy(replaceWords(event.giftName, settings.replacements)) || 'món quà';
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
