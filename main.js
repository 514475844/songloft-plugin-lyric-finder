/* 搜歌词找歌 — 插件后端：本地兜底 + 公网歌词反查
 * 公网只返回「歌名 + 歌手 + 来源」，不播放、不下载、不跳转。
 * 合约：GET /search?q=<歌词片段> -> {ok:true, results:[{title,artist,source}]}
 */
(function (root) {
  'use strict';

  function log(msg) {
    try { if (root.songloft && root.songloft.log) root.songloft.log.info(msg); } catch (e) {}
  }

  // ---------- 解析：网易云 ----------
  // https://music.163.com/api/search/get/web?s=<kw>&type=1006&limit=N
  // result.songs[] = {name, artists:[{name}], album:{name}}
  function parseNetease(json) {
    var out = [];
    try {
      var songs = (json && json.result && json.result.songs) || [];
      for (var i = 0; i < songs.length; i++) {
        var s = songs[i] || {};
        var artist = (s.artists && s.artists[0] && s.artists[0].name) || '';
        if (!s.name) continue;
        out.push({ title: String(s.name), artist: String(artist), source: '网易云' });
      }
    } catch (e) {}
    return out;
  }

  // ---------- 解析：QQ音乐 ----------
  // https://c.y.qq.com/soso/fcgi-bin/client_search_cp?w=<kw>&format=json&n=N
  // data.song.list[] = {songname, singer:[{name}], albumname}
  function parseQQ(json) {
    var out = [];
    try {
      var list = (json && json.data && json.data.song && json.data.song.list) || [];
      for (var i = 0; i < list.length; i++) {
        var s = list[i] || {};
        var artist = (s.singer && s.singer[0] && s.singer[0].name) || '';
        var title = s.songname || s.name;
        if (!title) continue;
        out.push({ title: String(title), artist: String(artist), source: 'QQ音乐' });
      }
    } catch (e) {}
    return out;
  }

  // ---------- 取一个源，失败不影响另一个 ----------
  function fetchSource(url, parser, timeoutMs) {
    // 服务端插件 JS 环境没有 AbortController，超时用宿主支持的内部控制头
    // X-Fetch-Timeout-Ms（100-30000，不转发给上游），不靠 signal。
    var t = Math.max(100, Math.min(30000, timeoutMs || 12000));
    var isNetease = url.indexOf('music.163.com') >= 0;
    var headers = {
      'User-Agent': 'Mozilla/5.0',
      'X-Fetch-Timeout-Ms': String(t)
    };
    if (isNetease) headers['Referer'] = 'https://music.163.com/';
    return fetch(url, { method: 'GET', headers: headers })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        if (r.json) return r.json();
        return r.text().then(function (s) { return JSON.parse(s || '{}'); });
      })
      .then(function (j) { return parser(j); })
      .catch(function () { return []; }); // 单个源失败不影响另一个
  }

  // ---------- 公网搜索主逻辑 ----------
  function searchOnline(keyword) {
    var q = String(keyword || '').trim();
    if (!q) return Promise.resolve({ ok: false, error: 'empty query', results: [] });
    if (q.length > 80) q = q.slice(0, 80);
    var eq = encodeURIComponent(q);
    var limit = 20;
    var u1 = 'https://music.163.com/api/search/get/web?s=' + eq + '&type=1006&offset=0&limit=' + limit;
    var u2 = 'https://c.y.qq.com/soso/fcgi-bin/client_search_cp?w=' + eq + '&format=json&n=' + limit;
    return Promise.all([
      fetchSource(u1, parseNetease, 12000),
      fetchSource(u2, parseQQ, 12000)
    ]).then(function (pairs) {
      var results = (pairs[0] || []).concat(pairs[1] || []);
      return { ok: true, results: results };
    }).catch(function (e) {
      return { ok: false, error: String(e && e.message || e), results: [] };
    });
  }

  // ---------- HTTP 路由 ----------
  function jsonBody(obj, status) {
    return {
      statusCode: status || 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(obj)
    };
  }

  function parseQuery(req) {
    var raw = (req && (req.query || req.rawQuery)) || '';
    if (!raw && req && req.url) {
      var i = req.url.indexOf('?');
      raw = i >= 0 ? req.url.slice(i + 1) : '';
    }
    var m = /(?:^|&)q=([^&]*)/.exec(raw || '');
    if (!m) return '';
    try { return decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (e) { return m[1] || ''; }
  }

  function onHTTPRequest(req) {
    try {
      var method = ((req && req.method) || 'GET').toUpperCase();
      var path = (req && req.path) || '';
      if (method !== 'GET') return jsonBody({ ok: false, error: 'method not allowed' }, 405);
      if (path === '/search' || path === '/search/' || /\/search\/?$/.test(path)) {
        var q = parseQuery(req);
        return searchOnline(q).then(function (r) { return jsonBody(r); });
      }
      return jsonBody({ ok: false, error: 'not found' }, 404);
    } catch (e) {
      return jsonBody({ ok: false, error: String(e && e.message || e) }, 500);
    }
  }

  function onInit() {
    log('lyric-finder initialized (local + online)');
  }
  function onDeinit() {}

  // 暴露给测试 / 运行时
  root.LyricFinderBackend = {
    parseNetease: parseNetease,
    parseQQ: parseQQ,
    searchOnline: searchOnline,
    onHTTPRequest: onHTTPRequest
  };
  globalThis.onInit = onInit;
  globalThis.onDeinit = onDeinit;
  globalThis.onHTTPRequest = onHTTPRequest;
})(typeof globalThis !== 'undefined' ? globalThis : this);
