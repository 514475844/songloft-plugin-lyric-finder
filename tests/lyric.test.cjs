'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
function load() {
  const sandbox = { console }; sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'static', 'lyric.js'), 'utf8'), sandbox);
  return sandbox.LyricUtil;
}

test('去除 LRC 时间戳', () => {
  const U = load();
  assert.equal(U.stripTimestamps('[00:12.34]故事的小黄花'), '故事的小黄花');
  assert.equal(U.stripTimestamps('[ar:周杰伦]\n[ti:晴天]\n[00:01.00]故事的小黄花'), '故事的小黄花');
});

test('支持 hh:mm:ss 时间戳', () => {
  const U = load();
  assert.equal(U.stripTimestamps('[01:02:03.500]歌词'), '歌词');
});

test('从响应抽取主歌词与翻译歌词', () => {
  const U = load();
  const payload = {
    data: {
      lyric: '[00:01.00]故事的小黄花\n[00:05.00]从出生那年就飘着',
      tlyric: '[00:01.00]Story of little yellow flower'
    }
  };
  const text = U.extractText(payload);
  assert.ok(text.includes('故事的小黄花'));
  assert.ok(text.includes('little yellow flower'));
  assert.ok(!text.includes('[00:'));
});

test('直接 LyricPayload（无 data 包裹）也能抽取', () => {
  const U = load();
  const text = U.extractText({ lyric: '[00:00.00]你好' });
  assert.equal(text, '你好');
});

test('空歌词返回空串', () => {
  const U = load();
  assert.equal(U.extractText(null), '');
  assert.equal(U.extractText({}), '');
  assert.equal(U.extractText({ data: { lyric: '' } }), '');
});

test('搜歌词匹配：片段命中并返回上下文', () => {
  const U = load();
  const index = [
    { id: 1, title: '晴天', artist: '周杰伦', lyric: U.stripTimestamps('[00:01.00]故事的小黄花 从出生那年就飘着') },
    { id: 2, title: '江南', artist: '林俊杰', lyric: U.stripTimestamps('[00:01.00]风到这里就是粘') },
  ];
  function search(q) {
    q = (q || '').trim();
    if (!q) return [];
    return index.filter((x) => x.lyric.toLowerCase().includes(q.toLowerCase()));
  }
  assert.equal(search('小黄花').length, 1);
  assert.equal(search('小黄花')[0].title, '晴天');
  assert.equal(search('风到这里').length, 1);
  assert.equal(search('不存在的歌词').length, 0);
});

test('并发批次函数正确处理空数组与分批', async () => {
  // 与 index.html 中 fetchWithLimit 同构
  async function fetchWithLimit(items, limit, onEach) {
    let done = 0;
    async function batch(pos) {
      if (pos >= items.length) return;
      const slice = items.slice(pos, pos + limit);
      await Promise.all(slice.map(async (item) => { await onEach(item); done++; }));
      return batch(pos + limit);
    }
    await batch(0);
    return done;
  }
  const seen = [];
  assert.equal(await fetchWithLimit([], 3, async (x) => seen.push(x)), 0);
  const n = await fetchWithLimit([1,2,3,4,5,6,7], 3, async (x) => { seen.push(x); });
  assert.equal(n, 7);
  assert.deepEqual(seen.sort((a,b)=>a-b), [1,2,3,4,5,6,7]);
});

test('plugin.json 关键字段齐全', () => {
  const m = JSON.parse(fs.readFileSync(path.join(root, 'plugin.json'), 'utf8'));
  assert.equal(m.entryPath, 'lyric-finder');
  assert.ok(m.permissions.includes('songs.read'));
});
