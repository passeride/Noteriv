export const HANDWRITING_LANGUAGES = [
  { label: 'Norwegian', value: 'no' },
  { label: 'Nynorsk', value: 'nn-NO' },
  { label: 'English', value: 'en-US' },
] as const;

export type HandwritingLanguage = typeof HANDWRITING_LANGUAGES[number]['value'];
export type InkSelection = { start: number; end: number };

export function insertHandwriting(note: string, handwriting: string, selection?: InkSelection) {
  const eol = note.includes('\r\n') ? '\r\n' : '\n';
  const text = handwriting.replace(/\r\n|\r|\n/g, eol);
  if (selection) {
    const start = Math.max(0, Math.min(selection.start, note.length));
    const end = Math.max(start, Math.min(selection.end, note.length));
    return { content: note.slice(0, start) + text + note.slice(end), caret: start + text.length };
  }

  const separator = !note || note.endsWith(eol.repeat(2)) ? '' : note.endsWith(eol) ? eol : eol.repeat(2);
  const content = note + separator + text;
  return { content, caret: content.length };
}
