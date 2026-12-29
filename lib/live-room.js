import { EventEmitter } from 'node:events';
import {
  ConnectCancelledError, SignatureRateLimitError, TikTokLiveConnection, UserOfflineError,
} from 'tiktok-live-connector';
import { GiftStreaks } from './gift-streak.js';
import { proxyAgent } from './proxy.js';

const RETRY_DELAYS_MS = [3_000, 6_000, 12_000, 30_000, 60_000];
const SEEN_LIMIT = 2_000;

function createConnection(username) {
  return new TikTokLiveConnection(username, {
    apiKey: process.env.EULER_API_KEY || undefined,
    // Bỏ lô tin nhắn cũ TikTok gửi khi vừa vào phòng, để không đọc lại bình luận trước đó.
    processInitialData: false,
    fetchRoomInfoOnConnect: false,
    ...(proxyAgent && { webClientOptions: { agent: { https: proxyAgent } }, wsClientOptions: { agent: proxyAgent } }),
  });
}

function imageUrl(image) {
  return image?.urlList?.find((url) => url.startsWith('https://')) ?? '';
}

export function toUser(user) {
  return {
    id: user?.id || user?.displayId || '',
    username: user?.displayId || '',
    name: user?.nickname || user?.displayId || '',
    avatar: imageUrl(user?.avatarThumb),
  };
}

export function toGift(data) {
  const user = toUser(data.user);
  const giftId = String(data.giftId || data.gift?.id || '');
  return {
    key: `${user.id}|${giftId}|${data.groupId || ''}`,
    count: Math.max(1, Number(data.repeatCount) || 1),
    combo: data.gift?.combo === true || data.gift?.type === 1,
    ended: Boolean(data.repeatEnd),
    gift: {
      type: 'gift',
      id: data.common?.msgId,
      user,
      giftId,
      giftName: data.gift?.name || '',
      giftImage: imageUrl(data.gift?.image),
      diamonds: Number(data.gift?.diamondCount) || 0,
    },
  };
}

export function describeError(err) {
  if (err instanceof UserOfflineError) return 'Kênh này hiện không phát live.';
  if (err instanceof SignatureRateLimitError) {
    return 'Máy chủ ký kết nối đang giới hạn lượt miễn phí. Hãy đợi ít phút, hoặc thêm EULER_API_KEY (xem README).';
  }
  const detail = String(err?.message ?? err).split('\n')[0].slice(0, 200);
  return `Không kết nối được phòng live. Kiểm tra lại username và chắc chắn kênh đang phát. (${detail})`;
}

/**
 * Một phòng live, dùng chung cho mọi trang đang mở cùng username.
 * Phát ra "status" ({ state, message? }) và "event" ({ type, user, ... }).
 */
export class LiveRoom extends EventEmitter {
  constructor(username, { connect = createConnection, retryDelays = RETRY_DELAYS_MS } = {}) {
    super();
    this.username = username;
    this.createConnection = connect;
    this.retryDelays = retryDelays;
    this.status = { state: 'connecting' };
    this.viewers = 0;
    this.attempt = 0;
    this.closed = false;
    this.seen = new Set();
    this.streaks = new GiftStreaks((gift) => this.emit('event', gift));
  }

  start() {
    return this.#connect();
  }

  close() {
    this.closed = true;
    clearTimeout(this.retryTimer);
    this.streaks.clear();
    this.removeAllListeners();
    this.connection?.disconnect().catch(() => {});
  }

  #setStatus(state, message) {
    this.status = { state, message };
    if (!this.closed) this.emit('status', this.status);
  }

  async #connect() {
    let connection;
    try {
      connection = this.createConnection(this.username);
      this.connection = connection;
      this.#listen(connection);
      const isLive = await connection.fetchIsLive().catch(() => null);
      if (this.closed) return;
      if (isLive === false) throw new UserOfflineError('offline');
      await connection.connect();
      if (this.closed) return void connection.disconnect().catch(() => {});
      this.attempt = 0;
      this.#setStatus('live');
    } catch (err) {
      if (this.closed || err instanceof ConnectCancelledError) return;
      console.warn(`[@${this.username}]`, err?.message ?? err);
      // Chỉ tự thử lại khi đang live mà rớt mạng; lỗi ngay lần đầu thì báo để người dùng sửa.
      const wasLive = this.attempt > 0;
      if (wasLive && !(err instanceof UserOfflineError)) this.#retry();
      else this.#setStatus(err instanceof UserOfflineError ? 'offline' : 'error', describeError(err));
    }
  }

  #retry() {
    if (this.attempt >= this.retryDelays.length) {
      this.#setStatus('error', 'Mất kết nối với phòng live. Bấm Kết nối để thử lại.');
      return;
    }
    this.#setStatus('reconnecting');
    this.retryTimer = setTimeout(() => this.#connect(), this.retryDelays[this.attempt]);
    this.attempt += 1;
  }

  #isNew(data) {
    const id = data.common?.msgId;
    if (!id || id === '0') return true;
    if (this.seen.has(id)) return false;
    this.seen.add(id);
    if (this.seen.size > SEEN_LIMIT) this.seen.delete(this.seen.values().next().value);
    return true;
  }

  #listen(connection) {
    let ended = false;
    const on = (name, handler) => connection.on(name, (data) => {
      if (!this.closed && this.connection === connection) handler(data);
    });
    const onSocial = (type) => on(type, (data) => {
      if (this.#isNew(data)) this.emit('event', { type, id: data.common?.msgId, user: toUser(data.user) });
    });

    on('chat', (data) => {
      if (this.#isNew(data) && data.content) {
        this.emit('event', { type: 'comment', id: data.common?.msgId, user: toUser(data.user), text: data.content });
      }
    });
    on('gift', (data) => { if (this.#isNew(data)) this.streaks.push(toGift(data)); });
    onSocial('follow');
    onSocial('share');
    on('roomUser', (data) => {
      this.viewers = Number(data.total) || 0;
      this.emit('viewers', this.viewers);
    });
    on('streamEnd', () => {
      ended = true;
      this.#setStatus('offline', 'Phiên live đã kết thúc.');
    });
    on('disconnected', () => { if (!ended) this.#retry(); });
    on('error', ({ info, exception }) => console.warn(`[@${this.username}]`, info, exception?.message ?? ''));
  }
}
