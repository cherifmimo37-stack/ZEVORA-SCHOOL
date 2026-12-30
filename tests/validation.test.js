const test = require('node:test');
const assert = require('node:assert/strict');
const { validEmail, validPassword } = require('../server');

test('email validation accepts a normal address', () => assert.equal(validEmail('student@example.com'), true));
test('email validation rejects malformed addresses', () => assert.equal(validEmail('not-an-email'), false));
test('password policy requires at least 10 characters', () => {
  assert.equal(validPassword('short'), false);
  assert.equal(validPassword('a-strong-pass'), true);
});
