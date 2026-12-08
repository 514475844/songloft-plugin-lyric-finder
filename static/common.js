/* Songloft 插件页面公共工具（鉴权 / API / DOM）— 无外部依赖 */
(function (root) {
  'use strict';

  function token() {
    var q = new URLSearchParams(location.search).get('access_token');
    if (q) return q;
    var direct = root.SongloftPlugin && root.SongloftPlugin.getAuthToken && root.SongloftPlugin.getAuthToken();
    if (direct) return direct;
    try { return JSON.parse(localStorage.getItem('songloft-auth') || '{}').accessToken || ''; } catch (e) { return ''; }
  }

  function api(path, method, body) {
    var h = {};
    var t = token();
    if (t) h.Authorization = 'Bearer ' + t;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    return fetch(path, {
      method: method || 'GET',
      headers: h,
      body: body !== undefined ? JSON.stringify(body) : undefined
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (txt) {
        var msg = 'API ' + r.status;
        try { var j = JSON.parse(txt); msg = j.error || j.detail || msg; } catch (e) {}
        throw new Error(msg);
      });
      return r.text().then(function (x) { return x ? JSON.parse(x) : {}; });
    });
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // 拉全库歌曲（分页拉取，避免单次 limit 上限截断）
  function loadAllSongs(onProgress) {
    var all = [], limit = 1000, offset = 0;
    function page() {
      return api('/api/v1/songs?limit=' + limit + '&offset=' + offset + '&sort=title&order=asc')
        .then(function (d) {
          var songs = d.songs || [];
          all = all.concat(songs);
          offset += songs.length;
          if (onProgress) onProgress(all.length, d.total || 0);
          if (songs.length === limit && all.length < (d.total || 0)) return page();
          return all;
        });
    }
    return page();
  }

  function fmtDuration(sec) {
    sec = Math.round(sec || 0);
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function playURL(id) {
    var t = token();
    return '/api/v1/songs/' + id + '/play' + (t ? '?access_token=' + encodeURIComponent(t) : '');
  }

  root.WbCommon = {
    token: token, api: api, escapeHtml: escapeHtml,
    loadAllSongs: loadAllSongs, fmtDuration: fmtDuration, playURL: playURL
  };
})(typeof self !== 'undefined' ? self : this);
