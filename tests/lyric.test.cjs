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

// ---------- 公网搜索后端 ----------
function loadBackend(fetchImpl) {
  const sandbox = {
    console,
    setTimeout, clearTimeout,
    encodeURIComponent, decodeURIComponent,
    Promise, JSON, String, Error, URL,
    AbortController: class { constructor(){ this.signal = {}; } abort(){} },
    fetch: fetchImpl || (async () => { throw new Error('no fetch'); }),
    songloft: { log: { info(){} } }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'main.js'), 'utf8'), sandbox);
  return sandbox.LyricFinderBackend;
}

test('网易云响应解析：歌名+歌手+来源', () => {
  const B = loadBackend();
  const r = B.parseNetease({
    result: { songs: [
      { name: '青花瓷', artists: [{ name: '刘芳' }] },
      { name: '青花瓷 (Live)', artists: [{ name: '李文豹' }] },
      { name: '', artists: [{ name: 'x' }] }
    ] }
  });
  assert.equal(r.length, 2);
  assert.equal(JSON.stringify(r[0]), JSON.stringify({ title: '青花瓷', artist: '刘芳', source: '网易云' }));
  assert.equal(r[1].title, '青花瓷 (Live)');
});

test('QQ音乐响应解析：歌名+歌手+来源', () => {
  const B = loadBackend();
  const r = B.parseQQ({
    data: { song: { list: [
      { songname: '青花瓷', singer: [{ name: '周杰伦' }] },
      { songname: '青花瓷', singer: [] }
    ] } }
  });
  assert.equal(r.length, 2);
  assert.equal(JSON.stringify(r[0]), JSON.stringify({ title: '青花瓷', artist: '周杰伦', source: 'QQ音乐' }));
  assert.equal(r[1].artist, '');
});

test('解析畸形/空响应不抛错', () => {
  const B = loadBackend();
  assert.equal(JSON.stringify(B.parseNetease(null)), '[]');
  assert.equal(JSON.stringify(B.parseQQ({})), '[]');
  assert.equal(JSON.stringify(B.parseNetease({ result: { songs: 'bad' } })), '[]');
});

test('公网搜索合并两个源，一个挂了不影响另一个', async () => {
  const fakeFetch = async (url) => {
    if (String(url).indexOf('music.163.com') >= 0) {
      return { ok: true, json: async () => ({ result: { songs: [{ name: '青花瓷', artists: [{ name: '刘芳' }] }] } }) };
    }
    throw new Error('network down');
  };
  const B = loadBackend(fakeFetch);
  const r = await B.searchOnline('天青色等烟雨');
  assert.equal(r.ok, true);
  assert.equal(r.results.length, 1);
  assert.equal(r.results[0].title, '青花瓷');
  assert.equal(r.results[0].source, '网易云');
});

test('公网搜索：两源都挂返回 ok 但空列表', async () => {
  const B = loadBackend(async () => { throw new Error('down'); });
  const r = await B.searchOnline('随便');
  assert.equal(r.ok, true);
  assert.equal(JSON.stringify(r.results), '[]');
});

test('公网搜索：空查询直接拒绝', async () => {
  const B = loadBackend();
  const r = await B.searchOnline('   ');
  assert.equal(r.ok, false);
});

test('onHTTPRequest 路由 /search?q= 解码中文', async () => {
  let captured = '';
  const fakeFetch = async (url) => {
    captured = decodeURIComponent(String(url));
    return { ok: true, json: async () => ({ result: { songs: [] }, data: { song: { list: [] } } }) };
  };
  const B = loadBackend(fakeFetch);
  const resp = await B.onHTTPRequest({ method: 'GET', path: '/search', query: 'q=' + encodeURIComponent('故事的小黄花') });
  assert.equal(resp.statusCode, 200);
  const body = JSON.parse(resp.body);
  assert.equal(body.ok, true);
  assert.ok(captured.indexOf('故事的小黄花') >= 0);
});

test('onHTTPRequest 非 GET / 未知路径返回错误', () => {
  const B = loadBackend();
  const p = B.onHTTPRequest({ method: 'POST', path: '/search' });
  assert.equal(p.statusCode, 405);
  const n = B.onHTTPRequest({ method: 'GET', path: '/other' });
  assert.equal(n.statusCode, 404);
});
