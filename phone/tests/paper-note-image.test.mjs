import assert from 'node:assert/strict';
import test from 'node:test';
import { localMarkdownImage } from '../lib/markdown-image.ts';

test('locates note-relative and vault-relative picture attachments', () => {
  assert.deepEqual(localMarkdownImage('![Scan](./page.jpg)', 'Papirnotater/Note.md'), {
    path: 'Papirnotater/page.jpg', alt: 'Scan', width: undefined, height: undefined,
  });
  assert.equal(localMarkdownImage('![Scan|320](assets/Page%201.png)', 'Notes/Note.md').path, 'assets/Page 1.png');
  assert.equal(localMarkdownImage('![Scan](../assets/page.jpg)', 'Notes/Note.md').path, 'assets/page.jpg');
});

test('leaves remote images and text to the regular renderer and rejects escapes', () => {
  for (const input of [
    '![Remote](https://example.com/page.jpg)', '![Remote](//example.com/page.jpg)',
    '![Scan](../../page.jpg)', '![Scan](../%2e%2e/page.jpg)',
    '![Scan](./.noteriv/page.jpg)', '![Scan](./foo%2fpage.jpg)',
    '![Scan](./page.jpg) caption',
  ]) assert.equal(localMarkdownImage(input, 'Notes/Note.md'), null, input);
});
