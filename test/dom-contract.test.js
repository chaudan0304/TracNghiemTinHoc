import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { access } from 'node:fs/promises';
import { VN_ACCENT_FROM, VN_ACCENT_TO, normalizeVnSearch } from '../lib/vn-search.js';

function collectIds(html) {
  const ids = new Set();
  for (const match of html.matchAll(/\bid=["']([^"']+)["']/g)) {
    ids.add(match[1]);
  }
  return ids;
}

function collectGetElementByIdCalls(source) {
  const ids = new Set();
  for (const match of source.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    ids.add(match[1]);
  }
  for (const match of source.matchAll(/byId\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    ids.add(match[1]);
  }
  return ids;
}

test('VN search character translation table stays balanced and strips accents accurately', () => {
  assert.equal(VN_ACCENT_FROM.length, VN_ACCENT_TO.length);
  assert.equal(normalizeVnSearch('  Nguyễn Minh Khôi · Đỗ '), 'nguyen minh khoi · do');
});

test('vercel.json blocks internal directories and leaves public bundles accessible', async () => {
  const vercel = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const sources = vercel.rewrites.map(rule => rule.source);
  for (const required of ['/lib/:path*', '/ui/:path*', '/scripts/:path*', '/lessons/:path*', '/test/:path*']) {
    assert.ok(sources.includes(required), `Missing rewrite for ${required}`);
  }
});

test('HTML pages contain every DOM element ID required by UI modules and existing built assets', async () => {
  const pageMappings = [
    { html: 'index.html', scripts: ['ui/index.js'] },
    { html: 'quiz.html', scripts: ['ui/quiz.js'] },
    { html: 'teacher.html', scripts: ['ui/teacher.js', 'ui/lesson-editor.js', 'ui/schools.js', 'ui/student-history.js', 'ui/teacher-access.js'] }
  ];

  for (const entry of pageMappings) {
    const htmlContent = await readFile(new URL(`../${entry.html}`, import.meta.url), 'utf8');
    const htmlIds = collectIds(htmlContent);

    for (const refMatch of htmlContent.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g)) {
      const assetPath = new URL(`..${refMatch[1]}`, import.meta.url);
      await access(assetPath);
    }

    for (const scriptPath of entry.scripts) {
      const scriptContent = await readFile(new URL(`../${scriptPath}`, import.meta.url), 'utf8');
      for (const referencedId of collectGetElementByIdCalls(scriptContent)) {
        assert.ok(htmlIds.has(referencedId), `${scriptPath} references missing ID #${referencedId} in ${entry.html}`);
      }
    }
  }
});
