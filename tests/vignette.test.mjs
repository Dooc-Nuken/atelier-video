// Vignettes Immich (issue #16) : seule une image en data:image/…;base64 peut devenir la source d'une <img>.
// Lancer : node --test "tests/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('../ui/vignette.js', import.meta.url), 'utf8');
const srcVignette = vm.runInNewContext(code + ';srcVignette');

test('une vignette PNG ou JPEG en base64 est gardée telle quelle', () => {
  assert.equal(srcVignette('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(srcVignette('data:image/jpeg;base64,/9j/4AAQ+Sk='), 'data:image/jpeg;base64,/9j/4AAQ+Sk=');
});

test('des caractères HTML spéciaux ne passent jamais dans la source', () => {
  for (const v of [
    'data:image/png;base64,x" onerror="alert(1)',
    'data:image/png;base64,x"><script>alert(1)</script>',
    "data:image/png;base64,x' onload='alert(1)",
    'data:image/png;base64,x&quot; onerror=&quot;alert(1)',
    'data:image/png;base64,abc\n" onerror="alert(1)',
  ]) {
    const s = srcVignette(v);
    assert.doesNotMatch(s, /[<>"'&\s]/, v);
  }
});

test("ce qui n'est pas une image n'est pas inséré comme source", () => {
  for (const v of [
    'data:text/html;base64,PHNjcmlwdD4=',
    'data:application/json;base64,e30=',
    'data:null;base64,',
    'data:image/svg+xml,<svg onload="alert(1)">',
    'javascript:alert(1)',
    'http://exemple.fr/image.png',
    '',
    undefined,
    null,
    42,
  ]) assert.equal(srcVignette(v), '', String(v));
});
