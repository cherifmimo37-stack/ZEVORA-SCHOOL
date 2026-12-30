const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

for (const file of ['public/index.html','public/login.html','public/workspace.html','public/setup-admin.html']) {
  test(file + ' inline JavaScript parses', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    const scripts = [...html.matchAll(/<script(?:\\s[^>]*)?>([\\s\\S]*?)<\\/script>/gi)];
    assert.ok(scripts.length > 0, 'expected at least one script block');
    scripts.forEach((match, index) => {
      assert.doesNotThrow(() => new vm.Script(match[1], { filename: file + '#' + index }));
    });
  });
}
