/**
 * TikTok gửi một chuỗi quà combo thành nhiều sự kiện với số lượng cộng dồn (1, 2, 3, ...).
 * Bộ gom này chỉ báo một lần với tổng số khi combo kết thúc, hoặc khi combo im lặng quá lâu
 * (sự kiện kết thúc bị mất). Nếu sau đó combo chạy tiếp thì chỉ báo phần tăng thêm.
 */
export class GiftStreaks {
  constructor(onGift, { quietMs = 8_000, forgetMs = 60_000 } = {}) {
    this.onGift = onGift;
    this.quietMs = quietMs;
    this.forgetMs = forgetMs;
    this.streaks = new Map();
  }

  push({ key, count, combo, ended, gift }) {
    if (!combo) {
      this.onGift({ ...gift, count });
      return;
    }
    let streak = this.streaks.get(key);
    if (!streak) {
      streak = { count: 0, announced: 0, timer: null };
      this.streaks.set(key, streak);
    }
    streak.count = Math.max(streak.count, count);
    streak.gift = gift;
    clearTimeout(streak.timer);
    if (ended) this.#announce(key, streak);
    else streak.timer = setTimeout(() => this.#announce(key, streak), this.quietMs);
  }

  #announce(key, streak) {
    const added = streak.count - streak.announced;
    streak.announced = streak.count;
    // Giữ lại một lúc để sự kiện kết thúc gửi lặp không bị đọc lần nữa.
    streak.timer = setTimeout(() => this.streaks.delete(key), this.forgetMs);
    streak.timer.unref?.();
    if (added > 0) {
      // id dựa trên số cộng dồn, nên hai kết nối cùng nghe một combo sẽ báo cùng một id.
      this.onGift({ ...streak.gift, id: `${key}|${streak.count}`, count: added });
    }
  }

  clear() {
    for (const { timer } of this.streaks.values()) clearTimeout(timer);
    this.streaks.clear();
  }
}
