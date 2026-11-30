import { parseInline } from './markdown-inline';

export function localMarkdownImage(text: string, note: string) {
  const trimmed = text.trim();
  if (!trimmed.startsWith('![') || trimmed.includes('\n')) return null;
  const nodes = parseInline(trimmed);
  const image = nodes[0];
  if (nodes.length !== 1 || image?.type !== 'image') return null;

  const raw = image.url.trim();
  if (!raw || /^(?:\/\/|[a-z][a-z0-9+.-]*:)/i.test(raw)) return null;
  const source = raw.startsWith('<') && raw.endsWith('>') ? raw.slice(1, -1) : raw;
  const parts = source.startsWith('./') || source.startsWith('../') ? note.split('/').slice(0, -1) : [];
  for (const segment of source.replace(/^\//, '').split('/')) {
    let part: string;
    try { part = decodeURIComponent(segment); } catch { return null; }
    if (!part || /[\/\\:\x00-\x1f\x7f]/.test(part)) return null;
    if (part === '.') continue;
    if (part === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else {
      if (part.startsWith('.')) return null;
      parts.push(part);
    }
  }
  if (!/\.(?:png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i.test(parts.at(-1) ?? '')) return null;
  return { path: parts.join('/'), alt: image.alt, width: image.width, height: image.height };
}
