import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Capture the native Text press props without requiring an Android runtime.
const presses = [];
const key = Symbol.for('noteriv.test.live-preview-links');
globalThis[key] = presses;
const shim = `
  import { createElement } from ${JSON.stringify(import.meta.resolve('react'))};
  export const Platform = { OS: 'android' };
  export const Image = () => null;
  export const View = ({ children }) => createElement('div', null, children);
  export function Text({ children, accessibilityRole, onPress }) {
    if (accessibilityRole === 'link') globalThis[Symbol.for('noteriv.test.live-preview-links')].push(onPress);
    return createElement('span', null, children);
  }
`;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'react-native') {
      return { url: `data:text/javascript,${encodeURIComponent(shim)}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
const { default: InlineMarkdown } = await import('../components/InlineMarkdown.tsx');
hooks.deregister();

test('rendered Markdown and wiki links open on a tap without also activating the row editor', () => {
  const opened = [];
  renderToStaticMarkup(createElement(InlineMarkdown, {
    text: 'See **[Local note](notes/Local%20note.md#Heading)** and [[Other note#Section]].',
    fontSize: 16,
    colors: { textPrimary: '#111', blue: '#00f' },
    onLinkPress: url => opened.push(['markdown', url]),
    onWikiLinkPress: target => opened.push(['wiki', target]),
  }));
  assert.equal(presses.length, 2);
  for (const press of presses) {
    let stopped = false;
    press({ stopPropagation: () => { stopped = true; } });
    assert.ok(stopped);
  }
  assert.deepEqual(opened, [
    ['markdown', 'notes/Local%20note.md#Heading'],
    ['wiki', 'Other note#Section'],
  ]);
});
