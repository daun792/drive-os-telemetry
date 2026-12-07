import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { normalizeLog, filterLogs, summarize, chartSeries } from '../src/services/telemetry.js';
import * as parser from '../src/services/parser.js';

const make = (changes = {}) => normalizeLog({ id: 'one', timestamp: '2026-10-15 12:00:00', user: 'driver-a', level: 'INFO', message: 'Speed=0 km/h Accel=0 m/s²', ...changes });

test('normalization retains raw and original severity while displaying canonical aliases', () => {
  const raw = '[2026-10-15 12:00:00 | driver-a | CRITICAL | Speed=123 km/h Accel=-3.5 m/s² EngineTemp=112 °C FuelEconomy=14.2 km/L';
  const log = normalizeLog({ raw }, 'cloud-id');
  assert.equal(log.id, 'cloud-id');
  assert.equal(log.timestamp, 1792033200000);
  assert.equal(log.level, 'ERROR');
  assert.equal(log.originalLevel, 'CRITICAL');
  assert.equal(log.raw, raw);
  assert.equal(log.speed, 123);
  assert.equal(log.acceleration, -3.5);
  assert.equal(log.temperature, 112);
  assert.equal(log.fuelEconomy, 14.2);
  for (const [source, display] of [['INFO', 'INFO'], ['WARNING', 'WARN'], ['WARN', 'WARN'], ['CRITICAL', 'ERROR'], ['ERROR', 'ERROR']]) {
    const row = make({ level: source });
    assert.equal(row.level, display);
    assert.equal(row.originalLevel, source);
  }
});

test('timestamps normalize epoch units, Firebase values, ISO and naive KST', () => {
  for (const timestamp of [1792033200000, 1792033200, '2026-10-15T03:00:00Z', '2026-10-15 12:00:00', { toMillis: () => 1792033200000 }, { seconds: 1792033200, nanoseconds: 0 }]) {
    assert.equal(make({ timestamp }).timestamp, 1792033200000);
  }
  assert.equal(make({ timestamp: { seconds: 1792033200, nanoseconds: 123000000 } }).timestamp, 1792033200123);
  assert.equal(make({ timestamp: '2026-02-30 12:00:00' }), null);
  assert.equal(make({ level: 'DEBUG' }), null);
  assert.equal(normalizeLog(null), null);
});

test('parser collection-time fallbacks are excluded from analysis after an upload round trip', () => {
  const raw = '[2026-02-30 12:00:00 | driver | INFO | Speed=200 km/h';
  const collected = parser.parseLine(raw, { receivedAt: 1792033200000 });
  assert.equal(collected.raw, raw);
  assert.equal(collected.timestamp, 1792033200000);
  assert.equal(normalizeLog({ raw }), null);
  assert.equal(normalizeLog(collected), null);
  assert.equal(normalizeLog({ ...collected, warnings: [] }), null);
  assert.equal(normalizeLog({ ...collected, raw: '' }), null);
  const valid = make({ speed: 50 });
  const accepted = [normalizeLog(collected), valid].filter(Boolean);
  assert.equal(summarize(accepted).count, 1);
  assert.equal(summarize(accepted).maxSpeed, 50);
});

test('missing source time is excluded without rejecting ordinary parser quality warnings', () => {
  const missingTime = parser.parseLine('[ | driver | INFO | Speed=200 km/h', { receivedAt: 1792033200000 });
  assert.equal(normalizeLog(missingTime), null);
  const missingUser = parser.parseLine('[2026-10-15 12:00:00 | | INFO | Speed=50 km/h', { receivedAt: 1792033200000 });
  assert.equal(normalizeLog(missingUser).speed, 50);
});

test('empty sensor values never borrow later digits and zero remains measured', () => {
  const log = make({ message: 'Speed= km/h Accel=-2.7 m/s² EngineTemp= °C FuelEconomy= km/L Other=77' });
  assert.equal(log.speed, null);
  assert.equal(log.acceleration, -2.7);
  assert.equal(log.temperature, null);
  assert.equal(log.fuelEconomy, null);
  const structured = make({ metrics: { Speed: '', EngineTemperature: 0, Accel: 0, FuelEfficiency: '0' }, speed: '' });
  assert.equal(structured.speed, null);
  assert.equal(structured.temperature, 0);
  assert.equal(structured.acceleration, 0);
  assert.equal(structured.fuelEconomy, 0);
});

test('structured sensor aliases and nested metrics are normalized without invented values', () => {
  for (const key of ['EngineTemp', 'EngineTemperature', 'Temp', 'Temperature', 'CoolantTemp']) assert.equal(make({ metrics: { [key]: '108.5 °C' } }).temperature, 108.5);
  for (const key of ['FuelEconomy', 'FuelEfficiency', 'Mileage']) assert.equal(make({ metrics: { [key]: 12.3 } }).fuelEconomy, 12.3);
  assert.equal(make({ message: 'no sensors recorded' }).speed, null);
  assert.equal(make({ metrics: { Speed: 'bad42' } }).speed, null);
  assert.equal(make({ metrics: { Speed: Infinity } }).speed, null);
});

test('raw JSON preserves sensor measurements including nested metrics', () => {
  const raw = JSON.stringify({ timestamp: '2026-10-15 12:00:00', user: 'json-driver', level: 'INFO', message: 'drive update', metrics: { engine: { EngineTemp: 112 }, Speed: 35, FuelEconomy: 11.2 } });
  const log = normalizeLog({ raw });
  assert.equal(log.speed, 35);
  assert.equal(log.temperature, 112);
  assert.equal(log.fuelEconomy, 11.2);
  assert.equal(log.acceleration, null);
});

test('ISO timestamps with minute precision are interpreted in their specified timezone', () => {
  assert.equal(make({ timestamp: '2026-10-15T03:00Z' }).timestamp, 1792033200000);
  assert.equal(make({ timestamp: '2026-10-15T12:00' }).timestamp, 1792033200000);
});

test('minute-precision timestamps remain valid with preserved raw and through the upload parser', () => {
  for (const timestamp of ['2026-10-15T03:00Z', '2026-10-15T12:00', '2026-10-15 12:00', '2026-10-15T12:00+09:00', '2026-10-15T12:00+0900']) {
    const document = { timestamp, user: 'a', level: 'INFO', message: 'Speed=42 km/h' };
    const raw = JSON.stringify(document);
    assert.equal(normalizeLog({ ...document, raw })?.timestamp, 1792033200000);
    const uploaded = parser.parseLine(raw, { receivedAt: 1792033260000 });
    assert.equal(uploaded.timestamp, 1792033200000);
    assert.equal(uploaded.parseStatus, 'ok');
    assert.equal(normalizeLog(uploaded)?.timestamp, 1792033200000);
    assert.equal(normalizeLog(uploaded)?.speed, 42);
    assert.equal(uploaded.raw, raw);
  }
  const invalid = parser.parseLine(JSON.stringify({ timestamp: '2026-02-30T03:00Z', user: 'a', level: 'INFO', message: 'Speed=200 km/h' }), { receivedAt: 1792033260000 });
  assert.equal(normalizeLog(invalid), null);
});

test('filters include a complete KST day, combine exact user and case-insensitive search, and sort', () => {
  const logs = [make({ id: 'last', timestamp: '2026-10-15 23:59:59.999', level: 'WARNING', message: 'Event=Collision', user: 'a' }), make({ id: 'outside', timestamp: '2026-10-16 00:00:00', user: 'a' }), make({ id: 'first', timestamp: '2026-10-15 00:00:00', level: 'WARN', message: 'event=collision', user: 'a' }), make({ id: 'other', user: 'aa', level: 'WARN', message: 'Collision' })];
  assert.deepEqual(filterLogs(logs, { start: '2026-10-15', end: '2026-10-15', user: 'a', level: 'WARN', keyword: 'COLLISION' }).map(row => row.id), ['first', 'last']);
  assert.equal(filterLogs(logs, { start: '2026-10-16', end: '2026-10-15' }).length, 0);
  assert.equal(filterLogs(logs, { start: '2026-02-30' }).length, 0);
  assert.equal(logs[0].id, 'last');
});

test('statistics use every measured value and report missing metrics as null', () => {
  const rows = [make({ id: 'a', speed: 0, temperature: 0, acceleration: -4, fuelEconomy: 10 }), make({ id: 'b', user: 'driver-b', level: 'WARN', speed: 120, temperature: 112, acceleration: 4, fuelEconomy: 14 }), make({ id: 'c', level: 'ERROR', message: '', speed: null, acceleration: null, temperature: null, fuelEconomy: null })];
  const stats = summarize(rows);
  assert.equal(stats.count, 3);
  assert.equal(stats.users, 2);
  assert.equal(stats.maxSpeed, 120);
  assert.equal(stats.avgSpeed, 60);
  assert.equal(stats.maxTemperature, 112);
  assert.equal(stats.avgTemperature, 56);
  assert.equal(stats.avgAcceleration, 0);
  assert.equal(stats.avgFuelEconomy, 12);
  assert.deepEqual(stats.levels, { INFO: 1, WARN: 1, ERROR: 1 });
  assert.deepEqual(stats.missing, { speed: 1, temperature: 1, acceleration: 1, fuelEconomy: 1 });
  const absent = summarize([make({ message: 'no metrics' })]);
  for (const key of ['maxSpeed', 'avgSpeed', 'maxTemperature', 'avgTemperature', 'avgAcceleration', 'avgFuelEconomy']) assert.equal(absent[key], null);
  assert.equal(summarize([]).count, 0);
});

test('threshold alerts preserve strict and inclusive boundaries and deterministic identities', () => {
  const rows = [make({ id: 'boundary', speed: 100, temperature: 110, acceleration: 3 }), make({ id: 'brake', speed: 101, temperature: 111, acceleration: -3.5 })];
  const alerts = summarize(rows).alerts;
  assert.deepEqual(alerts.map(item => item.type), ['acceleration', 'speed', 'temperature', 'braking']);
  assert.deepEqual(alerts.map(item => item.threshold), [3, 100, 110, -3.5]);
  assert.equal(new Set(alerts.map(item => item.id)).size, 4);
  assert.deepEqual(summarize(rows).alerts, alerts);
  assert.ok(alerts.every(item => item.message && item.logId && item.user && Number.isFinite(item.timestamp)));
  assert.equal(summarize(rows, { speed: 120, temperature: 120, acceleration: 4, braking: -4 }).alerts.length, 0);
});

test('chart series never connects users or fills missing measurements', () => {
  const rows = [make({ id: 'a1', user: 'a', timestamp: '2026-10-15 10:00:00', speed: 0 }), make({ id: 'b1', user: 'b', timestamp: '2026-10-15 10:01:00', speed: 50 }), make({ id: 'a2', user: 'a', timestamp: '2026-10-15 10:02:00', speed: null })];
  const data = chartSeries(rows, 'speed');
  assert.equal(data.timeSeries, true);
  assert.deepEqual(data.datasets.find(item => item.label === 'a').data, [{ x: 1792026000000, y: 0 }, { x: 1792026120000, y: null }]);
  assert.deepEqual(data.datasets.find(item => item.label === 'b').data, [{ x: 1792026060000, y: 50 }]);
  assert.ok(data.datasets.every(item => item.spanGaps === false));
  assert.deepEqual(chartSeries([], 'speed').datasets, []);
});

test('alternating users at equal timestamps produce independent continuous traces', () => {
  const rows = Array.from({ length: 144 }, (_, index) => make({ id: String(index), user: `driver-${index % 3}`, timestamp: 1792033200000 + Math.floor(index / 3) * 1000, speed: 40 + index % 3 }));
  const data = chartSeries(rows, 'speed');
  assert.equal(data.timeSeries, true);
  assert.equal(data.datasets.length, 3);
  for (const dataset of data.datasets) {
    assert.equal(dataset.data.length, 48);
    assert.equal(dataset.data.filter((point, index) => index > 0 && Number.isFinite(point.y) && Number.isFinite(dataset.data[index - 1].y)).length, 47);
    assert.ok(dataset.data.every((point, index) => Number.isFinite(point.x) && (!index || point.x > dataset.data[index - 1].x)));
  }
});

test('chart point reduction preserves endpoints and bounded render size while summaries stay complete', () => {
  const rows = Array.from({ length: 1000 }, (_, index) => make({ id: String(index), timestamp: 1792033200000 + index * 1000, speed: index === 501 ? 2000 : index }));
  const data = chartSeries(rows, 'speed', 40);
  assert.equal(data.datasets[0].data.length, 40);
  assert.equal(data.datasets[0].data[0].y, 0);
  assert.equal(data.datasets[0].data.at(-1).y, 999);
  assert.equal(summarize(rows).maxSpeed, 2000);
  assert.equal(summarize(rows).count, 1000);
});

test('chart reduction applies the point budget independently to each user', () => {
  const rows = Array.from({ length: 600 }, (_, index) => make({ id: String(index), user: index % 2 ? 'a' : 'b', timestamp: 1792033200000 + index * 1000, speed: index }));
  const data = chartSeries(rows, 'speed', 40);
  assert.deepEqual(data.datasets.map(dataset => dataset.data.length), [40, 40]);
  assert.deepEqual(data.datasets.map(dataset => dataset.data.at(-1).y), [598, 599]);
});

test('chart reduction retains a break when missing measurements fall between sampled points', () => {
  const rows = Array.from({ length: 9 }, (_, index) => make({ id: String(index), timestamp: 1792033200000 + index * 1000, speed: index === 3 ? null : index }));
  const data = chartSeries(rows, 'speed', 3);
  assert.deepEqual(data.datasets[0].data.map(point => point.y), [0, null, 8]);
  assert.equal(data.datasets[0].data[1].x, 1792033203000);
  assert.equal(summarize(rows).missing.speed, 1);
});

test('generated browser parser has the same behavior as the Functions single source', () => {
  const backend = createRequire(import.meta.url)('../logs/functions/parser.js');
  for (const level of ['INFO', 'WARNING', 'CRITICAL', 'WARN', 'ERROR']) {
    const raw = `[2026-10-15 12:00:00 | a | ${level} | Speed= km/h Accel=0 m/s²`;
    const context = { receivedAt: 1792033200000 };
    assert.deepEqual(parser.parseLine(raw, context), backend.parseLine(raw, context));
  }
  assert.equal(parser.SCHEMA_VERSION, backend.SCHEMA_VERSION);
});
