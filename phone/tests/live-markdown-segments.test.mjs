import { test } from 'node:test';
import assert from 'node:assert/strict';
import { segmentLiveMarkdown } from '@/lib/markdown';

test('live segments retain UTF-16 offsets through CRLF, multiline blocks and a trailing blank line', () => {
  const note = '😀 heading\r\n```js\r\nlet a = 1;\r\n```\r\n';
  const segments = segmentLiveMarkdown(note);
  const start = note.indexOf('```js');
  assert.deepEqual(segments.map(({ kind, startLine, endLine, startOffset, endOffset, rawText }) =>
    [kind, startLine, endLine, startOffset, endOffset, rawText]), [
    ['simple_line', 0, 0, 0, start - 1, '😀 heading\r'],
    ['raw_block', 1, 3, start, note.length - 1, '```js\r\nlet a = 1;\r\n```\r'],
    ['simple_line', 4, 4, note.length, note.length, ''],
  ]);
});
