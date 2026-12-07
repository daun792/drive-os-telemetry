import test from 'node:test';
import assert from 'node:assert/strict';
import { createSnapshotController, queryConstraints, parseUpload } from '../src/services/logSource.js';

function fakeFirestore() {
  const callbacks = [];
  const stopped = [];
  const sdk = {
    collection: (_db, name) => ({ name }),
    query: (collection, ...constraints) => ({ collection, constraints }),
    where: (field, operator, value) => ({ field, operator, value }),
    orderBy: (field, direction) => ({ field, direction }),
    Timestamp: { fromMillis: (value) => ({ milliseconds: value }) },
    onSnapshot(query, options, next, error) {
      const index = callbacks.length;
      callbacks.push({ query, next, error });
      return () => stopped.push(index);
    },
  };
  return { sdk, callbacks, stopped };
}

test('replacing a real-time query ignores queued events from the old listener', () => {
  const { sdk, callbacks, stopped } = fakeFirestore();
  const controller = createSnapshotController();
  const received = [];
  const errors = [];
  controller.start(sdk, {}, {}, (snapshot) => received.push(snapshot), (error) => errors.push(error));
  callbacks[0].next('first');
  controller.start(sdk, {}, { user: 'user2' }, (snapshot) => received.push(snapshot), (error) => errors.push(error));
  callbacks[0].next('stale');
  callbacks[0].error('stale error');
  callbacks[1].next('second');
  assert.deepEqual(received, ['first', 'second']);
  assert.deepEqual(errors, []);
  assert.deepEqual(stopped, [0]);
  controller.stop();
  controller.stop();
  callbacks[1].next('after unmount');
  assert.deepEqual(received, ['first', 'second']);
  assert.deepEqual(stopped, [0, 1]);
});

test('Firestore date constraints cover the complete KST end date', () => {
  const { sdk } = fakeFirestore();
  const constraints = queryConstraints(sdk, { start: '2026-10-15', end: '2026-10-15', user: 'user2' });
  assert.deepEqual(constraints, [
    { field: 'user', operator: '==', value: 'user2' },
    { field: 'timestamp', operator: '>=', value: { milliseconds: 1791990000000 } },
    { field: 'timestamp', operator: '<=', value: { milliseconds: 1792076399999 } },
    { field: 'timestamp', direction: 'desc' },
  ]);
  assert.throws(() => queryConstraints(sdk, { start: '2026-10-16', end: '2026-10-15' }), /날짜/);
  assert.throws(() => queryConstraints(sdk, { start: '2026-02-30' }), /날짜/);
});

test('a malformed upload is rejected before any records are returned for saving', () => {
  const parser = (raw) => {
    if (raw === 'invalid') throw Error('로그 등급 오류');
    return { raw, level: 'INFO' };
  };
  assert.throws(() => parseUpload('valid\ninvalid\nvalid', 'bad.txt', parser), /2행/);
  const records = parseUpload('\uFEFFvalid\r\n\nvalid', 'good.txt', parser, 1000, 'upload1');
  assert.equal(records.length, 2);
  assert.deepEqual(records.map((r) => [r.id, r.lineNumber, r.raw]), [['upload1_1', 1, 'valid'], ['upload1_3', 3, 'valid']]);
});
