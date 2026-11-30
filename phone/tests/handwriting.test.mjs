import { test } from 'node:test';
import assert from 'node:assert/strict';
import { insertHandwriting } from '@/lib/handwriting';

test('inserts at the caret or replaces the selected Markdown text', () => {
  assert.deepEqual(insertHandwriting('**en bil**', 'båt', { start: 5, end: 8 }), {
    content: '**en båt**',
    caret: 8,
  });
  assert.deepEqual(insertHandwriting('Ø🙂l', ' ', { start: 3, end: 3 }), {
    content: 'Ø🙂 l',
    caret: 4,
  });
});

test('appends a paragraph if the editor has no text selection', () => {
  for (const note of ['# Note', '# Note\n', '# Note\n\n']) {
    assert.deepEqual(insertHandwriting(note, 'Håndskrift'), { content: '# Note\n\nHåndskrift', caret: 18 });
  }
  assert.deepEqual(insertHandwriting('', 'ÆØÅ'), { content: 'ÆØÅ', caret: 3 });
});

test('preserves CRLF line endings and the user-edited result', () => {
  const result = insertHandwriting('# Note\r\n', '  I dag\n  I morgon');
  assert.equal(result.content, '# Note\r\n\r\n  I dag\r\n  I morgon');
  assert.equal(result.caret, result.content.length);
});
