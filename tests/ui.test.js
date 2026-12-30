const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

for (const file of ['public/index.html','public/login.html','public/workspace.html','public/setup-admin.html']) {
  test(file + ' inline JavaScript parses', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
    assert.ok(scripts.length > 0, 'expected at least one script block');
    scripts.forEach((match, index) => {
      assert.doesNotThrow(() => new vm.Script(match[1], { filename: file + '#' + index }));
    });
  });
}

test('student onboarding is controlled by the legal guardian', () => {
  const login = fs.readFileSync(path.join(__dirname, '..', 'public/login.html'), 'utf8');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const workspace = fs.readFileSync(path.join(__dirname, '..', 'public/workspace.html'), 'utf8');
  assert.doesNotMatch(login, /<option value="student"/);
  assert.match(server, /req\.body\.guardianConsent!==true/);
  assert.match(server, /guardian_consents/);
  assert.match(workspace, /guardianConsent/);
});

test('classroom membership is enforced in student learning queries', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /e\.student_id=\$2/);
  assert.match(server, /e\.student_id=\$1/);
  assert.match(server, /app\.post\('\/api\/admin\/classrooms\/:classroomId\/enrollments'/);
});
