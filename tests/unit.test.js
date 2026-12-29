import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test, mock } from 'node:test';
import { GiftStreaks } from '../lib/gift-streak.js';
import { LiveRoom, toGift } from '../lib/live-room.js';
import { createSynthesizer, escapeXml, splitText } from '../lib/tts.js';
import { resolveUsername } from '../lib/username.js';
import { DEFAULT_SETTINGS, SpeechQueue, buildSpeech, cleanName, hasBlockedWord, rememberGift, replaceWords } from '../public/speech.js';

const user = { name: 'Lan Anh', username: 'lananh' };

test('username: nhận @, link hồ sơ và link rút gọn', async () => {
  assert.equal(await resolveUsername(' @Ten.Kenh_1 '), 'ten.kenh_1');
  assert.equal(await resolveUsername('https://www.tiktok.com/@abc/live?x=1'), 'abc');
  const redirect = async () => ({ url: 'https://www.tiktok.com/@xyz/live' });
  assert.equal(await resolveUsername('vt.tiktok.com/ZS123/', redirect), 'xyz');
});

test('username: từ chối đầu vào sai và không gọi tới máy chủ ngoài TikTok', async () => {
  const fail = () => assert.fail('không được gọi mạng');
  for (const input of ['', '@', 'a b', 'http://localhost/tiktok.com/', 'https://eviltiktok.com/x', null]) {
    await assert.rejects(resolveUsername(input, fail), /không hợp lệ/);
  }
});

test('combo quà chỉ báo một lần với tổng số', () => {
  const got = [];
  const streaks = new GiftStreaks((gift) => got.push(gift.count));
  for (const [count, ended] of [[1], [2], [5], [5, true], [5, true]]) {
    streaks.push({ key: 'a', count, combo: true, ended, gift: {} });
  }
  streaks.push({ key: 'b', count: 1, combo: false, gift: {} });
  streaks.push({ key: 'b', count: 1, combo: false, gift: {} });
  assert.deepEqual(got, [5, 1, 1]);
  streaks.clear();
});

test('combo mất sự kiện kết thúc vẫn được báo, sau đó chỉ báo phần thêm', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const got = [];
  const streaks = new GiftStreaks((gift) => got.push(gift.count));
  streaks.push({ key: 'a', count: 3, combo: true, gift: {} });
  mock.timers.tick(8_000);
  streaks.push({ key: 'a', count: 7, combo: true, ended: true, gift: {} });
  assert.deepEqual(got, [3, 4]);
  mock.timers.reset();
});

test('câu đọc cho từng loại sự kiện', () => {
  const say = (event) => buildSpeech({ user, ...event }, DEFAULT_SETTINGS);
  assert.equal(say({ type: 'comment', text: 'Xin chào 😀😀 [cười] https://a.b/c' }), 'Lan Anh nói: Xin chào');
  assert.equal(say({ type: 'gift', giftName: 'Rose', count: 5 }), 'Cảm ơn Lan Anh đã tặng 5 Rose');
  assert.equal(say({ type: 'follow' }), 'Cảm ơn Lan Anh đã theo dõi kênh');
  assert.equal(say({ type: 'share' }), 'Cảm ơn Lan Anh đã chia sẻ phiên live');
});

test('bỏ qua bình luận rỗng, chứa từ cấm hoặc loại đã tắt', () => {
  const say = (text, extra) => buildSpeech({ type: 'comment', user, text }, { ...DEFAULT_SETTINGS, ...extra });
  assert.equal(say('😀🔥'), null);
  assert.equal(say('...'), null);
  assert.equal(say('ĐM, dở quá'), null);
  assert.equal(say('xin chào', { comment: false }), null);
  assert.equal(say('giá 1000000 đẹpppppp'), 'Lan Anh nói: giá 1000000 đẹpp');
});

test('từ cấm khớp nguyên từ', () => {
  assert.equal(hasBlockedWord('admin ơi', 'đm, dm'), false);
  assert.equal(hasBlockedWord('chó  điên!', 'chó điên'), true);
  assert.equal(hasBlockedWord('bất kỳ', ' , '), false);
});

test('tên lạ được làm sạch, tên không đọc được thì dùng username', () => {
  assert.equal(cleanName({ name: '✨𝓛𝓪𝓷✨' }), 'Lan');
  assert.equal(cleanName({ name: '🌸🌸', username: 'hoa_99' }), 'hoa 99');
  assert.equal(cleanName({ name: '🌸' }), 'một bạn');
});

test('hàng đợi ưu tiên quà và bỏ bình luận cũ', () => {
  const queue = new SpeechQueue();
  for (const id of [1, 2, 3]) queue.add({ type: 'comment', id }, 2);
  queue.add({ type: 'follow', id: 4 }, 2);
  queue.add({ type: 'gift', id: 5 }, 2);
  queue.add({ type: 'gift', id: 6 }, 2);
  assert.deepEqual(queue.items.map(({ id }) => id), [5, 6, 4, 2, 3]);
});

test('TTS: chuyển sang Google khi Edge lỗi hoặc quá chậm, và không nhớ bản dự phòng', async () => {
  let mode = 'fail';
  const edge = () => (mode === 'fail' ? Promise.reject(new Error('mất mạng')) : mode === 'hang' ? new Promise(() => {}) : Promise.resolve('edge'));
  const synth = createSynthesizer({ edge, google: async () => 'google', edgeDeadlineMs: 20 });
  assert.deepEqual(await synth('a'), { audio: 'google', voice: 'google' });
  mode = 'hang';
  assert.equal((await synth('a')).voice, 'google');
  mode = 'ok';
  assert.deepEqual(await synth('a'), { audio: 'edge', voice: 'hoaimy' });
});

test('TTS: nhớ câu đã tạo, không nhớ lỗi', async () => {
  let calls = 0;
  let broken = true;
  const google = async () => { calls += 1; if (broken) throw new Error('x'); return 'ok'; };
  const synth = createSynthesizer({ google });
  await assert.rejects(synth('a', 'google'));
  broken = false;
  await synth('a', 'google');
  await synth('a', 'google');
  assert.equal(calls, 2);
});

test('TTS: Edge hỏng 3 lần liên tiếp thì tạm ngừng gọi, rồi tự thử lại', async () => {
  let calls = 0;
  const edge = async () => { calls += 1; throw new Error('quá tải'); };
  const synth = createSynthesizer({ edge, google: async () => 'google', edgePauseMs: 30 });
  for (const text of ['1', '2', '3', '4', '5']) await synth(text);
  assert.equal(calls, 3);
  await new Promise((resolve) => setTimeout(resolve, 40));
  await synth('6');
  assert.equal(calls, 4);
});

test('TTS: thoát ký tự XML và cắt câu dài', () => {
  assert.equal(escapeXml('a<b>&"'), 'a&lt;b&gt;&amp;&quot;');
  const text = 'xin chào '.repeat(40).trim();
  const parts = splitText(text);
  assert.ok(parts.every((part) => part.length <= 180));
  assert.equal(parts.join(' '), text);
});

function fakeConnection({ live = true } = {}) {
  const connection = new EventEmitter();
  connection.fetchIsLive = async () => live;
  connection.connect = async () => {};
  connection.disconnect = async () => {};
  return connection;
}

test('phòng live: chuẩn hoá sự kiện và bỏ tin trùng', async () => {
  const connection = fakeConnection();
  const room = new LiveRoom('abc', { connect: () => connection });
  const events = [];
  room.on('event', (event) => events.push(event));
  await room.start();
  assert.equal(room.status.state, 'live');
  const from = { id: '1', displayId: 'lan', nickname: 'Lan' };
  const chat = { common: { msgId: '9' }, user: from, content: 'hi' };
  connection.emit('chat', chat);
  connection.emit('chat', chat);
  connection.emit('follow', { common: { msgId: '10' }, user: from });
  connection.emit('gift', { common: { msgId: '11' }, user: from, giftId: '5655', repeatCount: 1, gift: { name: 'Rose', type: 2 } });
  assert.deepEqual(events.map(({ type }) => type), ['comment', 'follow', 'gift']);
  assert.equal(events[2].giftName, 'Rose');
  room.close();
});

test('phòng live: báo offline, và tự nối lại khi rớt mạng', async () => {
  const offline = new LiveRoom('abc', { connect: () => fakeConnection({ live: false }) });
  await offline.start();
  assert.equal(offline.status.state, 'offline');

  const connections = [];
  const room = new LiveRoom('abc', { retryDelays: [1], connect: () => connections[connections.push(fakeConnection()) - 1] });
  await room.start();
  const back = new Promise((resolve) => room.on('status', ({ state }) => state === 'live' && resolve()));
  connections[0].emit('disconnected', {});
  assert.equal(room.status.state, 'reconnecting');
  await back;
  assert.equal(connections.length, 2);
  room.close();
});

test('nhận diện quà combo', () => {
  assert.equal(toGift({ gift: { type: 1 }, repeatCount: 3, repeatEnd: 1 }).combo, true);
  assert.equal(toGift({ gift: { combo: false, type: 2 } }).count, 1);
});

test('thay từ: nguyên từ, không phân biệt hoa thường, ký hiệu khớp mọi chỗ', () => {
  const list = [
    { from: 'ko', to: 'không' }, { from: 'ko sao', to: 'ổn mà' }, { from: '❤️', to: 'thả tim' },
    { from: '$', to: 'đô' }, { from: 'c++', to: 'xê cộng' }, { from: '', to: 'x' }, { from: 'haha', to: '' },
  ];
  const swap = (text) => replaceWords(text, list).replace(/\s+/g, ' ').trim();
  assert.equal(swap('KO biết, kon ko?'), 'không biết, kon không?');
  assert.equal(swap('ko  sao đâu'), 'ổn mà đâu');
  assert.equal(swap('đẹp❤❤️❤ quá'), 'đẹp thả tim quá');
  assert.equal(swap('5$ học C++ haha'), '5 đô học xê cộng');
  assert.equal(swap('a b'), 'a b');
  assert.equal(replaceWords('ko', [{ from: 'ko', to: '$& $1' }]), '$& $1');
});

test('thay từ áp dụng cho bình luận, tên quà và tên người; từ cấm đã thay thì vẫn đọc', () => {
  const settings = { ...DEFAULT_SETTINGS, replacements: [
    { from: 'rose', to: 'hoa hồng' }, { from: 'đm', to: 'trời ơi' }, { from: '★', to: 'sao' },
  ] };
  assert.equal(buildSpeech({ type: 'gift', user, giftName: 'Rose', count: 2 }, settings), 'Cảm ơn Lan Anh đã tặng 2 hoa hồng');
  assert.equal(buildSpeech({ type: 'comment', user, text: 'ĐM hay' }, settings), 'Lan Anh nói: trời ơi hay');
  assert.equal(buildSpeech({ type: 'follow', user: { name: '★Bin' } }, settings), 'Cảm ơn sao Bin đã theo dõi kênh');
});

test('mỗi quà chỉ lưu một lần và được đọc theo tên đã đặt', () => {
  const gifts = [];
  const rose = { type: 'gift', user, giftId: '5655', giftName: 'Rose', count: 3, diamonds: 1 };
  assert.equal(rememberGift(gifts, rose), true);
  assert.equal(rememberGift(gifts, rose), false);
  assert.equal(rememberGift(gifts, { giftId: '', giftName: '' }), false);
  assert.equal(gifts.length, 1);
  assert.equal(buildSpeech(rose, DEFAULT_SETTINGS, gifts), 'Cảm ơn Lan Anh đã tặng 3 Rose');
  gifts[0].say = 'bông hồng';
  assert.equal(buildSpeech(rose, DEFAULT_SETTINGS, gifts), 'Cảm ơn Lan Anh đã tặng 3 bông hồng');
});

test('quà lưu lúc thiếu tên được bổ sung tên sau, giữ nguyên tên đọc', () => {
  const gifts = [];
  rememberGift(gifts, { giftId: '7', giftName: '' });
  gifts[0].say = 'quà lạ';
  assert.equal(rememberGift(gifts, { giftId: '7', giftName: 'Cap' }), true);
  assert.deepEqual([gifts.length, gifts[0].name, gifts[0].say], [1, 'Cap', 'quà lạ']);
});
