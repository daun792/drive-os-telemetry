import test from 'node:test';
import assert from 'node:assert/strict';
import { signupIssues, passwordIssues, validEmail } from '../src/services/accountForms.js';

const valid = { nickname: '민지', email: 'minji@example.com', password: 'secure123', confirmation: 'secure123' };
test('signup rejects blank nickname and malformed email', () => {
  assert.ok(signupIssues({ ...valid, nickname: '   ' }).nickname);
  assert.ok(signupIssues({ ...valid, email: 'not-an-email' }).email);
  assert.equal(validEmail(' minji@example.com '), true);
});
test('signup blocks duplicate, pending checks and mismatched or short passwords', () => {
  assert.ok(signupIssues(valid, 'taken').email);
  assert.ok(signupIssues(valid, 'checking').email);
  assert.ok(signupIssues({ ...valid, password: 'abc', confirmation: 'abc' }).password);
  assert.ok(signupIssues({ ...valid, confirmation: 'different' }).confirmation);
});
test('signup permits available emails and checks unavailable at the service', () => {
  assert.deepEqual(signupIssues(valid, 'available'), {});
  assert.deepEqual(signupIssues(valid, 'unknown'), {});
  assert.ok(signupIssues({ ...valid, nickname: 'a'.repeat(17) }, 'available').nickname);
});
test('password change requires the current password and a distinct confirmed new password', () => {
  assert.ok(passwordIssues('', 'secure123', 'secure123'));
  assert.ok(passwordIssues('secure123', 'secure123', 'secure123'));
  assert.ok(passwordIssues('oldpass', 'newpass', 'different'));
  assert.equal(passwordIssues('oldpass', 'newpass', 'newpass'), '');
});
