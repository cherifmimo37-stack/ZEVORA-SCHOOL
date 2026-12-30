const test = require('node:test');
const assert = require('node:assert/strict');
const { validEmail, validPassword, validHttpsUrl, VALID_GRADES } = require('../server');

test('email validation accepts a normal address', () => assert.equal(validEmail('student@example.com'), true));
test('email validation rejects malformed addresses', () => assert.equal(validEmail('not-an-email'), false));
test('password policy requires at least 10 characters', () => {
  assert.equal(validPassword('short'), false);
  assert.equal(validPassword('a-strong-pass'), true);
});
test('only HTTPS external resources are accepted', () => {
  assert.equal(validHttpsUrl('https://example.com/class'), true);
  assert.equal(validHttpsUrl('http://example.com/class'), false);
  assert.equal(validHttpsUrl('javascript:alert(1)'), false);
  assert.equal(validHttpsUrl(''), true);
});
test('school grade catalogue covers primary, middle and secondary levels', () => {
  assert.equal(VALID_GRADES.length, 12);
  assert.ok(VALID_GRADES.includes('الأولى ابتدائي'));
  assert.ok(VALID_GRADES.includes('الثالثة ثانوي'));
});
