import { parseLine, parseTime, normalizeLevel } from './parser.js';

const DISPLAY_LEVELS = { INFO: 'INFO', WARNING: 'WARN', CRITICAL: 'ERROR' };
const METRICS = {
  speed: ['speed'],
  temperature: ['temperature', 'enginetemperature', 'enginetemp', 'temp', 'coolanttemp'],
  acceleration: ['acceleration', 'accel'],
  fuelEconomy: ['fueleconomy', 'fuelefficiency', 'mileage'],
};
const DEFAULT_THRESHOLDS = { speed: 100, temperature: 110, acceleration: 3, braking: -3.5 };
const COLORS = ['#37b4e6', '#e5ac44', '#b395f2', '#52c7a5', '#f278a1', '#88aefb', '#da9872'];
const normalizeKey = key => key.toLowerCase().replace(/[_\s-]/g, '');

function timestampMillis(value) {
  if (value && typeof value === 'object') {
    if (typeof value.toMillis === 'function') {
      try { const ms = value.toMillis(); return Number.isFinite(ms) ? ms : NaN; } catch { return NaN; }
    }
    if (Number.isFinite(value.seconds)) {
      return value.seconds * 1000 + (Number.isFinite(value.nanoseconds) ? value.nanoseconds / 1e6 : 0);
    }
    if (value instanceof Date) return value.getTime();
  }
  if (typeof value === 'string') value = value.trim().replace(/^(\d{4}[-/]\d{2}[-/]\d{2}[ T]\d{2}:\d{2})(?=Z?$|[+-]\d{2}:?\d{2}$)/i, '$1:00');
  return parseTime(value);
}

function metricNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || !value.trim()) return null;
  // A value must start with a number; do not borrow digits from a later key.
  const match = /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(?=\s|$|[^\w.])/i.exec(value);
  if (!match) return null;
  const number = Number(match[1]);
  return Number.isFinite(number) ? number : null;
}

function findStructuredMetric(object, aliases, depth = 0) {
  if (!object || typeof object !== 'object' || depth > 5) return { found: false };
  for (const [key, value] of Object.entries(object)) {
    if (aliases.includes(normalizeKey(key))) return { found: true, value: metricNumber(value) };
  }
  if (depth > 0) {
    for (const value of Object.values(object)) {
      if (value && typeof value === 'object') {
        const result = findStructuredMetric(value, aliases, depth + 1);
        if (result.found) return result;
      }
    }
  }
  return { found: false };
}

function extractMetric(document, message, key, rawDocument) {
  const aliases = METRICS[key];
  const direct = findStructuredMetric(document, aliases);
  if (direct.found) return direct.value;
  const nested = findStructuredMetric(document.metrics, aliases, 1);
  if (nested.found) return nested.value;
  const rawDirect = findStructuredMetric(rawDocument, aliases);
  if (rawDirect.found) return rawDirect.value;
  const rawNested = findStructuredMetric(rawDocument?.metrics, aliases, 1);
  if (rawNested.found) return rawNested.value;
  const names = aliases.join('|');
  const match = new RegExp(`(?:^|[^\\w])(?:${names})\\s*[:=]\\s*([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?)(?=\\s|$|[^\\w.])`, 'i').exec(message);
  return match ? metricNumber(match[1]) : null;
}

function stableId(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return `log-${(hash >>> 0).toString(16)}`;
}

/** Convert supported raw or Firestore records to the shared dashboard contract. */
export function normalizeLog(document, id) {
  if (!document || typeof document !== 'object' || Array.isArray(document)) return null;
  const raw = typeof document.raw === 'string' ? document.raw : '';
  let parsed;
  let rawDocument;
  if (raw) {
    try { parsed = parseLine(raw, { receivedAt: 0 }); } catch { parsed = undefined; }
    // The shared parser preserves text and metadata; retain JSON sensor fields too.
    if (raw.trim().startsWith('{')) {
      try {
        const value = JSON.parse(raw);
        rawDocument = { ...value, ...(typeof value.log === 'object' ? value.log : {}), ...(typeof value.jsonPayload === 'object' ? value.jsonPayload : {}) };
      } catch { /* Invalid raw JSON has no sensor fields to retain. */ }
    }
  }
  const warnings = [...(Array.isArray(document.warnings) ? document.warnings : []), ...(parsed?.warnings ?? [])];
  // Keep the stored record intact, but collection time is not a measured drive time.
  if (warnings.some(warning => typeof warning === 'string' && warning.startsWith('시간 누락 또는 오류:'))) return null;
  const timeValue = document.timestamp ?? document.time ?? document.datetime ?? document.date ?? document['@timestamp'];
  const timestamp = timeValue != null ? timestampMillis(timeValue) : parsed && !parsed.warnings.some(item => item.startsWith('시간')) ? parsed.timestamp : NaN;
  if (!Number.isFinite(timestamp) || Math.abs(timestamp) > 8640000000000000) return null;
  const sourceLevel = document.originalLevel ?? document.level ?? document.severity ?? document.logLevel ?? document.log_level ?? parsed?.originalLevel;
  const level = DISPLAY_LEVELS[normalizeLevel(document.level ?? sourceLevel)];
  if (!level) return null;
  const originalLevel = String(sourceLevel ?? '').trim();
  const user = String(document.user ?? document.userId ?? document.user_id ?? document.uid ?? parsed?.user ?? 'unknown').trim() || 'unknown';
  const messageValue = document.message ?? document.msg ?? document.textPayload ?? parsed?.message ?? '';
  const message = typeof messageValue === 'string' ? messageValue : String(messageValue);
  const result = {
    id: String(id ?? document.id ?? stableId(`${timestamp}|${user}|${originalLevel}|${raw || message}`)),
    timestamp, user, level, originalLevel, message, raw,
    ...Object.fromEntries(Object.keys(METRICS).map(key => [key, extractMetric(document, message, key, rawDocument)])),
  };
  const issues = [...new Set(warnings)];
  if (issues.length) result.issues = issues;
  return result;
}

function dateBoundary(value, end = false) {
  if (!value) return end ? Infinity : -Infinity;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return parseTime(`${value} ${end ? '23:59:59.999' : '00:00:00'}`);
  return timestampMillis(value);
}

/** KST calendar filters compose over the exact same rows used by analysis. */
export function filterLogs(logs, filters = {}) {
  const start = dateBoundary(filters.start), end = dateBoundary(filters.end, true);
  if (Number.isNaN(start) || Number.isNaN(end) || start > end) return [];
  const level = filters.level ? DISPLAY_LEVELS[normalizeLevel(filters.level)] : '';
  if (filters.level && !level) return [];
  const keyword = String(filters.keyword ?? '').trim().toLocaleLowerCase();
  return logs.filter(log => log && log.timestamp >= start && log.timestamp <= end && (!level || log.level === level) && (!filters.user || log.user === filters.user) && (!keyword || log.message.toLocaleLowerCase().includes(keyword)))
    .sort((a, b) => a.timestamp - b.timestamp);
}

/** Full-result statistics are independent of chart downsampling and table pages. */
export function summarize(logs, thresholds = {}) {
  const limits = { ...DEFAULT_THRESHOLDS };
  for (const key of Object.keys(limits)) if (Number.isFinite(thresholds[key])) limits[key] = thresholds[key];
  const values = Object.fromEntries(Object.keys(METRICS).map(key => [key, []]));
  const levels = { INFO: 0, WARN: 0, ERROR: 0 };
  const missing = Object.fromEntries(Object.keys(METRICS).map(key => [key, 0]));
  const users = new Set();
  const alerts = [];
  for (const log of logs) {
    users.add(log.user);
    if (log.level in levels) levels[log.level] += 1;
    for (const key of Object.keys(METRICS)) {
      if (Number.isFinite(log[key])) values[key].push(log[key]); else missing[key] += 1;
    }
    for (const [type, key, compare, title, unit] of [
      ['speed', 'speed', value => value > limits.speed, '과속', 'km/h'],
      ['temperature', 'temperature', value => value > limits.temperature, '고온', '°C'],
      ['acceleration', 'acceleration', value => value >= limits.acceleration, '급가속', 'm/s²'],
      ['braking', 'acceleration', value => value <= limits.braking, '급제동', 'm/s²'],
    ]) {
      if (Number.isFinite(log[key]) && compare(log[key])) alerts.push({ id: `${log.id}:${type}`, logId: log.id, timestamp: log.timestamp, user: log.user, type, message: `${title}: ${log[key]} ${unit}`, value: log[key], threshold: limits[type] });
    }
  }
  const average = key => values[key].length ? values[key].reduce((sum, value) => sum + value, 0) / values[key].length : null;
  const maximum = key => values[key].length ? values[key].reduce((max, value) => Math.max(max, value), -Infinity) : null;
  return { count: logs.length, users: users.size, maxSpeed: maximum('speed'), avgSpeed: average('speed'), maxTemperature: maximum('temperature'), avgTemperature: average('temperature'), avgAcceleration: average('acceleration'), avgFuelEconomy: average('fuelEconomy'), levels, alerts, missing };
}

/** Each driver's own x/y timeline preserves measured gaps and a per-user point budget. */
export function chartSeries(logs, metric, maxPoints = 250) {
  if (!(metric in METRICS)) return { timeSeries: true, labels: [], datasets: [] };
  const sorted = [...logs].sort((a, b) => a.timestamp - b.timestamp);
  const limit = Number.isFinite(maxPoints) ? Math.max(0, Math.floor(maxPoints)) : 250;
  const perUser = new Map();
  if (limit > 0) for (const log of sorted) {
    if (!perUser.has(log.user)) perUser.set(log.user, []);
    perUser.get(log.user).push(log);
  }
  return {
    timeSeries: true,
    labels: [],
    datasets: [...perUser.entries()].map(([user, rows], index) => {
      const indices = rows.length > limit
        ? Array.from({ length: limit }, (_, point) => limit === 1 ? 0 : Math.round(point * (rows.length - 1) / (limit - 1)))
        : rows.map((_, point) => point);
      const data = indices.map(point => ({ x: rows[point].timestamp, y: Number.isFinite(rows[point][metric]) ? rows[point][metric] : null }));
      const gaps = [];
      rows.forEach((log, point) => { if (!Number.isFinite(log[metric])) gaps.push(point); });
      let missingCursor = 0, showLine = true;
      for (let point = 1; point < data.length; point += 1) {
        while (missingCursor < gaps.length && gaps[missingCursor] <= indices[point - 1]) missingCursor += 1;
        if (data[point - 1].y !== null && data[point].y !== null && gaps[missingCursor] < indices[point]) {
          // Retain the actual missing sample's coordinate even when reduction skipped it.
          if (data.length === 2) showLine = false;
          else data[point === data.length - 1 ? point - 1 : point] = { x: rows[gaps[missingCursor]].timestamp, y: null };
        }
      }
      return { label: user, data, borderColor: COLORS[index % COLORS.length], backgroundColor: `${COLORS[index % COLORS.length]}33`, borderWidth: 2, pointRadius: data.length > 80 ? 0 : 2, pointHoverRadius: 5, tension: 0.15, spanGaps: false, showLine, fill: false };
    }),
  };
}
