import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('el sitio separa cada versión y el service worker guarda todos sus archivos', () => {
  const out = mkdtempSync(join(tmpdir(), 'botellas-'));
  try {
    execFileSync('scripts/build-site.sh', [out, 'abc123']);
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    for (const [, url] of html.matchAll(/(?:href|src)="([^"]+)"/g)) assert.ok(existsSync(join(out, url)), url);
    const sw = readFileSync(join(out, 'sw.js'), 'utf8');
    const files = new Function('self', `${sw}; return FILES;`)({ addEventListener() {} });
    for (const file of files) assert.ok(existsSync(join(out, file)), file);
    for (const file of readdirSync('js')) assert.ok(files.includes(`v-abc123/js/${file}`), file);
  } finally {
    rmSync(out, { recursive: true });
  }
});
