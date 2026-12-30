const test = require('node:test');
const assert = require('node:assert/strict');
function validEmail(value) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim()); }
function validPassword(value) { return typeof value === 'string' && value.length >= 10; }
test('email validation accepts a normal address', () => assert.equal(validEmail('student@example.com'), true));
test('email validation rejects malformed addresses', () => assert.equal(validEmail('not-an-email'), false));
test('password policy requires at least 10 characters', () => {
  assert.equal(validPassword('short'), false);
  assert.equal(validPassword('a-strong-pass'), true);
});
