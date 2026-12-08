/* LRC 歌词文本处理 — 无外部依赖 */
(function (root) {
  'use strict';

  // 去掉 LRC 时间戳标记，例如 [00:12.34]故事的小黄花 → 故事的小黄花
  // 同时去掉元数据行 [ar:...] [ti:...] [al:...] [by:...] [offset:...] 等
  function stripTimestamps(lrc) {
    if (!lrc) return '';
    return String(lrc)
      .replace(/\[\d{1,3}:\d{2}(?::\d{2})?(?:\.\d{1,3})?\]/g, ' ')   // [mm:ss.xx] / [hh:mm:ss.xx]
      .replace(/\[(?:ar|ti|al|by|offset|length|re|ve|lang|tool|kana):[^\]]*\]/gi, ' ') // 元数据行
      .replace(/[\[\]【】]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // 从 /api/v1/songs/{id}/lyric 的响应里抽取全部歌词文本（主+翻译+罗马音+逐字）
  function extractText(payload) {
    if (!payload) return '';
    var parts = [];
    // 响应可能是 {data: LyricPayload} 或直接 LyricPayload
    var p = payload.data && typeof payload.data === 'object' ? payload.data : payload;
    ['lyric', 'tlyric', 'rlyric', 'lxlyric'].forEach(function (k) {
      if (p[k]) parts.push(stripTimestamps(p[k]));
    });
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  root.LyricUtil = { stripTimestamps: stripTimestamps, extractText: extractText };
})(typeof self !== 'undefined' ? self : this);
