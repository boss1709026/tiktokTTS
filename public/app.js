import { DEFAULT_SETTINGS, SpeechQueue, buildSpeech, rememberGift } from './speech.js';

const $ = (id) => document.getElementById(id);
const FEED_LIMIT = 100;
const SETTINGS_KEY = 'tiktok-tts.settings';
const GIFTS_KEY = 'tiktok-tts.gifts';
const USERNAME_KEY = 'tiktok-tts.username';
const LABELS = { comment: 'Bình luận', gift: 'Tặng quà', follow: 'Theo dõi', share: 'Chia sẻ', test: 'Nghe thử' };

// ---------- Cài đặt ----------
const form = $('settings');

function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY)) ?? {}; } catch { /* dữ liệu hỏng thì dùng mặc định */ }
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    templates: { ...DEFAULT_SETTINGS.templates, ...saved.templates },
    replacements: (Array.isArray(saved.replacements) ? saved.replacements : DEFAULT_SETTINGS.replacements).map((entry) => ({ ...entry })),
  };
}
let settings = loadSettings();
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

function showSettings() {
  for (const field of form.elements) {
    if (!field.name) continue;
    const [group, key] = field.name.split('.');
    const value = key ? settings[group][key] : settings[group];
    if (field.type === 'checkbox') field.checked = value;
    else field.value = value;
  }
  $('replacements').replaceChildren(...settings.replacements.map(replacementRow));
  showOutputs();
}

function replacementRow(entry) {
  const row = el('li');
  const field = (key, label, placeholder) => {
    const input = Object.assign(el('input'), { value: entry[key], placeholder, maxLength: 60, autocomplete: 'off' });
    input.setAttribute('aria-label', label);
    input.addEventListener('input', () => { entry[key] = input.value; saveSettings(); });
    return input;
  };
  const arrow = el('span', 'muted', '→');
  arrow.setAttribute('aria-hidden', 'true');
  const remove = Object.assign(el('button', '', 'Xoá'), { type: 'button' });
  remove.addEventListener('click', () => {
    settings.replacements.splice(settings.replacements.indexOf(entry), 1);
    row.remove();
    saveSettings();
    $('add-replacement').focus();
  });
  row.append(field('from', 'Từ hoặc ký tự gốc', 'ko'), arrow, field('to', 'Đọc thành', 'không'), remove);
  return row;
}

$('add-replacement').addEventListener('click', () => {
  const entry = { from: '', to: '' };
  settings.replacements.push(entry);
  const row = replacementRow(entry);
  $('replacements').append(row);
  row.querySelector('input').focus();
});

function showOutputs() {
  form.rate.parentElement.querySelector('output').value = `${settings.rate}x`;
  form.volume.parentElement.querySelector('output').value = `${Math.round(settings.volume * 100)}%`;
}

form.addEventListener('submit', (event) => event.preventDefault());
form.addEventListener('input', ({ target }) => {
  if (!target.name) return;
  const [group, key] = target.name.split('.');
  if (key) settings.templates[key] = target.value;
  else if (target.type === 'checkbox') settings[group] = target.checked;
  else if (target.type === 'number') settings[group] = Math.min(50, Math.max(1, Math.round(target.valueAsNumber) || DEFAULT_SETTINGS[group]));
  else if (target.type === 'range') settings[group] = target.valueAsNumber;
  else settings[group] = target.value;
  saveSettings();
  showOutputs();
  audio.volume = settings.volume;
  audio.playbackRate = settings.rate;
});
$('reset').addEventListener('click', () => {
  localStorage.removeItem(SETTINGS_KEY);
  settings = loadSettings();
  showSettings();
});

// ---------- Quà đã lưu ----------
function loadGifts() {
  try {
    const saved = JSON.parse(localStorage.getItem(GIFTS_KEY));
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}
let gifts = loadGifts();

/** Đọc lại bộ nhớ trước khi sửa, để hai tab mở cùng lúc không ghi đè quà của nhau. */
function updateGifts(change) {
  gifts = loadGifts();
  if (change(gifts) === false) return false;
  localStorage.setItem(GIFTS_KEY, JSON.stringify(gifts));
  showGiftCount();
  return true;
}

function giftRow({ key, name, image, diamonds, say }) {
  const row = el('li');
  row.dataset.key = key;
  const placeholder = () => el('span', 'no-image');
  const picture = image ? Object.assign(el('img'), { alt: '', referrerPolicy: 'no-referrer', src: image }) : placeholder();
  picture.addEventListener('error', () => picture.replaceWith(placeholder()));
  const title = el('span', 'gift-name', name || 'Chưa rõ tên');
  title.append(' ', el('span', 'muted', [`ID ${key}`, diamonds && `${diamonds} xu`].filter(Boolean).join(', ')));
  const input = Object.assign(el('input'), { value: say, placeholder: name || 'món quà', maxLength: 60, autocomplete: 'off' });
  input.setAttribute('aria-label', `Đọc quà ${name || key} thành`);
  input.addEventListener('input', () => updateGifts((list) => {
    const gift = list.find((item) => item.key === key);
    if (!gift) return false;
    gift.say = input.value;
  }));
  const remove = Object.assign(el('button', '', 'Xoá'), { type: 'button' });
  remove.addEventListener('click', () => {
    updateGifts((list) => { list.splice(0, list.length, ...list.filter((item) => item.key !== key)); });
    row.remove();
  });
  row.append(picture, title, input, remove);
  return row;
}

function showGifts() {
  $('gifts').replaceChildren(...gifts.map(giftRow));
  showGiftCount();
}

function showGiftCount() {
  $('gift-count').textContent = gifts.length;
  $('gifts-empty').hidden = gifts.length > 0;
}

function saveGift(event) {
  if (!updateGifts((list) => rememberGift(list, event))) return;
  // Chỉ thêm hoặc đổi đúng một dòng, để không làm mất con trỏ khi bạn đang nhập ở dòng khác.
  const rows = [...$('gifts').children];
  for (const gift of gifts) {
    const row = rows.find(({ dataset }) => dataset.key === gift.key);
    if (!row) $('gifts').prepend(giftRow(gift));
    else if (gift.name && row.querySelector('.gift-name').textContent.startsWith('Chưa rõ tên')) row.replaceWith(giftRow(gift));
  }
}

window.addEventListener('storage', ({ key }) => {
  if (key !== GIFTS_KEY) return;
  gifts = loadGifts();
  showGifts();
});

// ---------- Đọc ----------
const queue = new SpeechQueue();
const audio = new Audio();
audio.preservesPitch = true;
let current = null;
let paused = false;
let locked = false;

function fetchAudio(item) {
  const query = new URLSearchParams({ text: item.text, voice: settings.voice });
  item.audio ??= fetch(`/api/tts?${query}`, { signal: AbortSignal.timeout(25_000) }).then((res) => {
    if (!res.ok) throw new Error(`TTS ${res.status}`);
    return res.blob();
  });
  item.audio.catch(() => {});
  return item.audio;
}

function playBlob(blob, signal) {
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => { audio.pause(); resolve(); }, { once: true });
    audio.onended = resolve;
    audio.onerror = () => reject(new Error('Không phát được âm thanh'));
    audio.src = url;
    audio.volume = settings.volume;
    audio.playbackRate = settings.rate;
    audio.play().catch(reject);
  }).finally(() => URL.revokeObjectURL(url));
}

/** Dự phòng khi máy chủ không tạo được giọng: dùng giọng tiếng Việt có sẵn trong trình duyệt. */
function speakInBrowser(text, signal) {
  const voice = window.speechSynthesis?.getVoices().find(({ lang }) => lang.toLowerCase().startsWith('vi'));
  if (!voice) return Promise.reject(new Error('Trình duyệt không có giọng tiếng Việt'));
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    Object.assign(utterance, { voice, lang: 'vi-VN', rate: settings.rate, volume: settings.volume, onend: resolve, onerror: resolve });
    signal.addEventListener('abort', () => { speechSynthesis.cancel(); resolve(); }, { once: true });
    speechSynthesis.speak(utterance);
  });
}

async function speak(item) {
  const { signal } = item.abort;
  let blob;
  try {
    blob = await Promise.race([
      fetchAudio(item),
      new Promise((resolve) => signal.addEventListener('abort', () => resolve(null), { once: true })),
    ]);
  } catch {
    if (!signal.aborted) await speakInBrowser(item.text, signal);
    return;
  }
  if (blob && !signal.aborted) await playBlob(blob, signal);
}

async function pump() {
  if (current || paused || locked) return;
  const item = current = queue.next() ?? null;
  render();
  if (!item) return;
  if (queue.peek()) fetchAudio(queue.peek());
  item.abort = new AbortController();
  let failure = '';
  try {
    await speak(item);
  } catch (err) {
    if (err.name === 'NotAllowedError') {
      // Trình duyệt chặn tự phát tiếng cho tới khi người dùng bấm vào trang.
      locked = true;
      queue.items.unshift(item);
    } else {
      console.error(err);
      failure = 'Không tạo được giọng đọc. Kiểm tra mạng của máy chạy server.';
    }
  }
  current = null;
  render(failure);
  // Khi giọng đọc đang lỗi thì chờ một chút, tránh gọi máy chủ dồn dập.
  if (failure) setTimeout(pump, 2_000);
  else pump();
}

function enqueue(item) {
  queue.add(item, settings.maxComments);
  if (current && queue.peek() === item) fetchAudio(item);
  render();
  pump();
}

function render(failure = '') {
  const stage = document.querySelector('.stage');
  if (current) {
    stage.dataset.type = current.type;
    $('now-label').textContent = LABELS[current.type];
    $('now-text').textContent = current.text;
  } else if (failure) {
    delete stage.dataset.type;
    $('now-label').textContent = failure;
  } else if (locked) {
    $('now-label').textContent = 'Trình duyệt đang chặn tiếng. Bấm Bật tiếng để bắt đầu đọc.';
  } else if (paused) {
    $('now-label').textContent = 'Đang tạm dừng';
  } else if (stage.dataset.type) {
    $('now-label').textContent = 'Vừa đọc';
  }
  $('unlock').hidden = !locked;
  $('skip').disabled = !current;
  $('clear').disabled = queue.length === 0;
  $('pause').textContent = paused ? 'Đọc tiếp' : 'Tạm dừng';
  $('pause').setAttribute('aria-pressed', paused);
  $('queue-count').textContent = queue.length ? `${queue.length} câu đang chờ` : '';
}

$('unlock').addEventListener('click', () => { locked = false; render(); pump(); });
$('skip').addEventListener('click', () => current?.abort.abort());
$('clear').addEventListener('click', () => { queue.clear(); render(); });
$('pause').addEventListener('click', () => {
  paused = !paused;
  if (paused && current) {
    // Đọc lại câu đang dở khi bấm Đọc tiếp.
    const { type, text, audio: ready } = current;
    queue.items.unshift({ type, text, audio: ready });
    current.abort.abort();
  }
  render();
  pump();
});
$('test').addEventListener('click', () => {
  locked = false;
  const text = buildSpeech(
    { type: 'gift', user: { name: 'Minh Anh' }, giftName: 'Hoa hồng', count: 5 },
    { ...settings, gift: true },
  );
  queue.items.unshift({ type: 'test', text });
  render();
  pump();
});

// ---------- Danh sách sự kiện ----------
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function describe(event) {
  if (event.type === 'comment') return event.text;
  if (event.type === 'gift') {
    const coins = event.diamonds ? ` (${event.diamonds * event.count} xu)` : '';
    return `đã tặng ${event.count} ${event.giftName || 'món quà'}${coins}`;
  }
  return event.type === 'follow' ? 'đã theo dõi kênh' : 'đã chia sẻ phiên live';
}

function addToFeed(event) {
  const row = el('li');
  row.dataset.type = event.type;
  const avatar = el(event.user.avatar ? 'img' : 'span', 'avatar');
  if (event.user.avatar) Object.assign(avatar, { referrerPolicy: 'no-referrer', alt: '', src: event.user.avatar });
  const body = el('div');
  body.append(el('div', 'who', event.user.name || event.user.username || 'Ẩn danh'), el('div', 'what', describe(event)));
  const time = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  row.append(avatar, body, el('time', 'muted', time));
  $('feed').prepend(row);
  while ($('feed').children.length > FEED_LIMIT) $('feed').lastChild.remove();
  $('feed-empty').hidden = true;
}

// ---------- Kết nối ----------
let socket = null;
let wanted = null; // username đang muốn nghe; null là đã ngắt
let channel = '';
let viewers = 0;
let retryDelay = 1_000;
let spare = null; // kết nối mới đang chuẩn bị thay cho socket
let rotateTimer = 0;
let wasLive = false;
let failures = 0;
const MAX_FAILURES = 5;
const SEEN_LIMIT = 2_000;
const seen = new Set();

/** Lúc đổi kết nối, cả hai kết nối cùng nhận một sự kiện nên phải lọc trùng theo id. */
function isRepeat({ id }) {
  if (!id || id === '0') return false;
  if (seen.has(id)) return true;
  seen.add(id);
  if (seen.size > SEEN_LIMIT) seen.delete(seen.values().next().value);
  return false;
}

function setStatus(state, message) {
  const text = {
    idle: 'Chưa kết nối',
    connecting: 'Đang kết nối...',
    reconnecting: 'Mất kết nối, đang thử lại...',
    live: `Đang nghe @${channel}${viewers ? `, ${viewers.toLocaleString('vi-VN')} người xem` : ''}`,
  }[state];
  $('status').dataset.state = state;
  $('status-text').textContent = message || text;
  const active = ['connecting', 'reconnecting', 'live'].includes(state);
  $('connect').textContent = active ? 'Ngắt' : 'Kết nối';
  $('connect').classList.toggle('primary', !active);
  $('username').readOnly = active;
}

const handlers = {
  status({ state, message, username }) {
    if (username) channel = username;
    if (state === 'live') {
      wasLive = true;
      failures = 0;
      retryDelay = 1_000;
    }
    // Đang live mà lỗi thì tự nối lại vài lần, ví dụ khi máy chủ ký kết nối đang bận.
    if (state === 'error' && wasLive && failures < MAX_FAILURES) {
      failures += 1;
      socket?.close();
      return;
    }
    // Lỗi hoặc hết live: không tự nối lại nữa, chờ người dùng bấm.
    if (state === 'error' || state === 'offline') {
      wanted = null;
      dropSpare();
    }
    setStatus(state, message);
  },
  viewers({ count }) {
    viewers = count;
    if ($('status').dataset.state === 'live') setStatus('live');
  },
  event({ event }) {
    if (isRepeat(event)) return;
    addToFeed(event);
    if (event.type === 'gift') saveGift(event);
    const text = buildSpeech(event, settings, gifts);
    if (text) enqueue({ type: event.type, text });
  },
};

function createSocket() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => ws.send(JSON.stringify({ type: 'connect', username: wanted }));
  ws.onmessage = ({ data }) => {
    if (wanted === null || (ws !== socket && ws !== spare)) return;
    const message = JSON.parse(data);
    if (message.type === 'rotate') {
      ws.rotateMs = message.afterMs;
      if (ws === socket) scheduleRotation(ws.rotateMs);
    }
    else if (ws === spare && message.type === 'status') spareStatus(message);
    else handlers[message.type]?.(message);
  };
  ws.onclose = () => {
    if (ws === spare) retrySpare();
    else if (ws === socket) reopen();
  };
  return ws;
}

function openSocket() {
  socket = createSocket();
}

function reopen() {
  socket = null;
  dropSpare();
  if (wanted === null) return;
  setStatus('reconnecting', 'Mất kết nối với máy chủ, đang thử lại...');
  setTimeout(() => { if (wanted !== null && !socket) openSocket(); }, retryDelay);
  retryDelay = Math.min(retryDelay * 2, 15_000);
}

// Đổi kết nối: mở kết nối mới song song, khi nó vào được phòng thì mới bỏ kết nối cũ.
function scheduleRotation(afterMs) {
  clearTimeout(rotateTimer);
  rotateTimer = afterMs ? setTimeout(() => { spare = createSocket(); }, afterMs) : 0;
}

function spareStatus({ state }) {
  if (state === 'live') {
    const old = socket;
    socket = spare;
    spare = null;
    old?.close();
    scheduleRotation(socket.rotateMs);
    handlers.status({ state, username: channel });
  } else if (state === 'error' || state === 'offline') retrySpare();
}

/** Kết nối mới chưa vào được phòng thì thử lại sau; kết nối cũ vẫn đang dùng. */
function retrySpare() {
  dropSpare();
  if (wanted !== null) scheduleRotation(8_000);
}

function dropSpare() {
  clearTimeout(rotateTimer);
  rotateTimer = 0;
  const old = spare;
  spare = null;
  old?.close();
}

function connect(username) {
  wanted = username;
  viewers = 0;
  wasLive = false;
  failures = 0;
  retryDelay = 1_000;
  dropSpare();
  localStorage.setItem(USERNAME_KEY, username);
  setStatus('connecting');
  const old = socket;
  socket = null;
  old?.close();
  openSocket();
}

function disconnect() {
  wanted = null;
  dropSpare();
  const old = socket;
  socket = null;
  old?.close();
  queue.clear();
  current?.abort.abort();
  render();
  setStatus('idle');
}

$('connect-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (wanted !== null) return disconnect();
  const username = $('username').value.trim();
  if (!username) {
    setStatus('error', 'Hãy nhập username TikTok trước.');
    $('username').focus();
    return;
  }
  locked = false;
  render();
  connect(username);
});

// ---------- Tab ----------
// Mỗi tab có đường dẫn riêng (#/qua, ...). Dùng hash để đổi tab mà không tải lại trang, nên không mất kết nối.
const DEFAULT_ROUTE = 'live';

function showRoute() {
  const pages = [...document.querySelectorAll('.page')];
  const wantedRoute = location.hash.replace(/^#\//, '');
  const route = pages.some((page) => page.dataset.route === wantedRoute) ? wantedRoute : DEFAULT_ROUTE;
  for (const page of pages) page.hidden = page.dataset.route !== route;
  for (const link of $('tabs').children) {
    if (link.hash === `#/${route}`) {
      link.setAttribute('aria-current', 'page');
      link.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      document.title = `${link.firstChild.textContent.trim()} | Đọc TikTok Live`;
    } else link.removeAttribute('aria-current');
  }
}
window.addEventListener('hashchange', showRoute);

// ---------- Khởi động ----------
showRoute();
const voices = await fetch('/api/voices').then((res) => res.json()).catch(() => []);
form.voice.append(...voices.map(({ id, label }) => new Option(label, id)));
if (!voices.some(({ id }) => id === settings.voice)) settings.voice = DEFAULT_SETTINGS.voice;
showSettings();
showGifts();

const fromUrl = new URLSearchParams(location.search).get('user');
$('username').value = fromUrl || localStorage.getItem(USERNAME_KEY) || '';
if (fromUrl) connect(fromUrl);
