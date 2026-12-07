/* Shared browser/Functions parser. Parsing quality is separate from severity. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LogParser = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const SCHEMA_VERSION = 3;
  const aliases = {WARNING: 'WARNING', WARN: 'WARNING', INFO: 'INFO', CRITICAL: 'CRITICAL', ERROR: 'CRITICAL'};
  const timestampPattern = /\d{4}[-/]\d{2}[-/]\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:[.,]\d{1,9})?)?(?:\s*(?:Z|[+-]\d{2}:?\d{2}))?/i;
  function parseTime(value) {
    if (typeof value === 'number') {
      const ms = value < 1e12 ? value * 1000 : value;
      return Number.isFinite(ms) && Math.abs(ms) <= 8640000000000000 ? ms : NaN;
    }
    if (typeof value !== 'string') return NaN;
    let s = value.trim();
    if (/^\d{10}(\d{3})?$/.test(s)) return parseTime(Number(s));
    s = s.replace(/\//g, '-').replace(/^(\d{4}-\d\d-\d\d)\s+/, '$1T').replace(',', '.');
    s = s.replace(/(\.\d{3})\d+/, '$1').replace(/\s+(Z|[+-]\d{2}:?\d{2})$/i, '$1').replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
    s = s.replace(/^(\d{4}-\d\d-\d\dT\d\d:\d\d)(?=Z?$|[+-]\d\d:\d\d$)/i, '$1:00');
    if (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?$/.test(s)) s += '+09:00';
    const m = s.match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.\d{1,3})?(Z|[+-]\d\d:\d\d)$/i);
    if (!m) return NaN;
    const [y, mo, d, h, mi, se] = m.slice(1, 7).map(Number);
    if (mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate() || h > 23 || mi > 59 || se > 59) return NaN;
    return Date.parse(s);
  }
  function normalizeLevel(value) {
    const name = String(value ?? '').trim().replace(/^[\[(]\s*|\s*[\])]$/g, '').toUpperCase();
    return aliases[name] || null;
  }
  function textFields(line) {
    // Supplied vehicle format: [time | user | LEVEL | message
    // A closing bracket is optional. Empty sensor values belong to the message.
    const parts = line.split('|');
    if (parts.length >= 4 && normalizeLevel(parts[2])) {
      return {timestamp: parts[0].trim().replace(/^\[\s*/, '').replace(/\]$/, '').trim(), user: parts[1].trim(), level: parts[2].trim(), message: parts.slice(3).join('|').trim()};
    }
    let rest = line;
    const out = {};
    const t = timestampPattern.exec(rest);
    if (t) {
      out.timestamp = t[0];
      // Remove timestamp wrappers without consuming user/message brackets.
      let start = t.index, end = t.index + t[0].length;
      const before = /[\[(]\s*$/.exec(rest.slice(0,start)), after = /^\s*[\])]/.exec(rest.slice(end));
      if (before && after) { start = before.index; end += after[0].length; }
      rest = rest.slice(0, start) + ' ' + rest.slice(end);
    }
    // Metadata prefixes only: do not infer a severity from a word inside a message.
    const levelPattern = /^\s*(?:[|,;:\-]\s*)*(?:\[\s*|\(\s*)?(?:(?:level|severity|log_level)\s*[:=]\s*)?(INFO|WARNING|CRITICAL|WARN|ERROR)\b\s*(?:\]|\))?/i;
    const lv = levelPattern.exec(rest);
    if (lv) { out.level = lv[1]; rest = rest.slice(lv[0].length); }
    // Some exported displays repeat a severity badge before and after the time.
    const repeated = levelPattern.exec(rest);
    if (repeated && normalizeLevel(repeated[1]) === normalizeLevel(out.level)) rest = rest.slice(repeated[0].length);
    const userPattern = /^\s*(?:[|,;:\-]\s*)*(?:\[\s*|\(\s*)?(?:user(?:[_\s-]?id)?|uid)\s*[:=]\s*([^\]\)\s|,;]+)\s*(?:\]|\))?/i;
    const user = userPattern.exec(rest);
    if (user) { out.user = user[1]; rest = rest.slice(user[0].length); }
    else if (out.level) {
      const positional = /^\s*[|,;]\s*([^|,;\s]+)\s*[|,;]\s*/.exec(rest);
      const bracket = /^\s*\[\s*([^\]\s]+)\s*\]\s*/.exec(rest);
      if (positional) { out.user = positional[1]; rest = rest.slice(positional[0].length); }
      else if (bracket) { out.user = bracket[1]; rest = rest.slice(bracket[0].length); }
    }
    // Named metadata may place the severity after the user.
    if (!out.level) { const afterUser = levelPattern.exec(rest); if (afterUser) {out.level = afterUser[1]; rest = rest.slice(afterUser[0].length);} }
    rest = rest.replace(/^\s*(?:[|,;:]\s*|[-–—]\s+)+/, '').trim();
    if (rest) out.message = rest;
    return out;
  }
  function parseLine(raw, context = {}) {
    const warnings = [];
    const original = String(raw).replace(/^\uFEFF/, '');
    const line = original.trim();
    let value = {}, derived = {};
    if (line.startsWith('{')) {
      try {
        const json = JSON.parse(line);
        if (!json || typeof json !== 'object' || Array.isArray(json)) throw Error();
        value = {...json, ...(json.log && typeof json.log === 'object' ? json.log : {}), ...(json.jsonPayload && typeof json.jsonPayload === 'object' ? json.jsonPayload : {})};
        const embedded = typeof json.log === 'string' ? json.log : (typeof value.message === 'string' ? value.message : value.textPayload);
        if (typeof embedded === 'string') derived = textFields(embedded);
      } catch (_) { warnings.push('JSON 형식 오류'); }
    } else {
      value = textFields(line);
    }
    let timestamp = parseTime(value.timestamp ?? value.time ?? value.datetime ?? value.date ?? value['@timestamp'] ?? derived.timestamp);
    if (!Number.isFinite(timestamp)) { timestamp = Number.isFinite(context.receivedAt) ? context.receivedAt : Date.now(); warnings.push('시간 누락 또는 오류: 수집 시각 사용'); }
    const originalLevel = String(value.level ?? value.severity ?? value.logLevel ?? value.log_level ?? derived.level ?? '').trim();
    const level = normalizeLevel(originalLevel);
    if (!level) throw new Error('로그 등급은 INFO, WARNING, CRITICAL 중 하나여야 합니다. 원본 행의 등급을 확인하세요.');
    const user = String(value.user ?? value.userId ?? value.user_id ?? value.uid ?? derived.user ?? '').trim();
    if (!user) warnings.push('사용자 ID 누락');
    let message = value.message ?? value.msg ?? value.textPayload ?? derived.message;
    if (typeof message !== 'string' || !message.trim()) { message = line; warnings.push('메시지 누락 또는 오류: 원문 사용'); }
    return {schemaVersion: SCHEMA_VERSION, timestamp, user: user || 'unknown', level, originalLevel, message, raw: original, parseStatus: warnings.length ? 'warning' : 'ok', warnings, sourceFile: context.sourceFile || '', lineNumber: context.lineNumber || 0, uploadId: context.uploadId || '', receivedAt: context.receivedAt ?? Date.now()};
  }
  function matches(log, filters) {
    const start = filters.start ? Date.parse(filters.start + 'T00:00:00+09:00') : -Infinity;
    const end = filters.end ? Date.parse(filters.end + 'T23:59:59.999+09:00') : Infinity;
    return log.timestamp >= start && log.timestamp <= end && (!filters.level || log.level === filters.level) && (!filters.user || log.user === filters.user.trim()) && (!filters.keyword || log.message.toLocaleLowerCase().includes(filters.keyword.trim().toLocaleLowerCase()));
  }
  return {SCHEMA_VERSION, parseLine, parseTime, normalizeLevel, matches};
});
