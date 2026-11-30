---
title: Creating Plugins
order: 2
---

# Creating Plugins

This guide walks you through creating a Noteriv plugin from scratch, covering the plugin structure, manifest format, API methods, event handling, and a complete example.

## Plugin Structure

A plugin is a folder inside `.noteriv/plugins/` containing at minimum two files:

```
.noteriv/plugins/my-plugin/
  manifest.json
  main.js
```

You can include additional files (utility modules, assets, etc.), but Noteriv only loads the entry file specified in the manifest.

## Manifest Format

The `manifest.json` file describes your plugin to Noteriv:

```json
{
  "id": "my-plugin",
  "name": "My Plugin",
  "version": "1.0.0",
  "description": "A brief description of what this plugin does.",
  "author": "Your Name",
  "minAppVersion": "1.0.0",
  "main": "main.js"
}
```

### Manifest Fields

| Field | Type | Required | Description |
|---|---|---|---|
| `id` | string | Yes | Unique plugin identifier. Should match the folder name. Use lowercase with hyphens. |
| `name` | string | Yes | Human-readable display name shown in Settings. |
| `version` | string | Yes | Semantic version of your plugin (e.g., `1.0.0`). |
| `description` | string | Yes | Short description of what the plugin does. |
| `author` | string | Yes | Your name or handle. |
| `minAppVersion` | string | No | Minimum Noteriv version required. If set, the plugin will not load on older versions. |
| `main` | string | Yes | Path to the entry JavaScript file, relative to the plugin folder. |

## Entry File

The entry file (`main.js`) must export two functions using CommonJS `module.exports`:

```javascript
module.exports.onLoad = function(api) {
  // Called when the plugin is enabled.
  // Use the api object to register commands, read files, etc.
};

module.exports.onUnload = function() {
  // Called when the plugin is disabled.
  // Clean up any resources, intervals, or event listeners.
};
```

The `onLoad` function receives the Plugin API object as its only argument. The `onUnload` function receives no arguments and should clean up anything the plugin created.

Both functions can be synchronous or return a Promise (async).

## Plugin API Reference

The API object passed to `onLoad` provides `assets`, `vault`, `ocr`, `ui`, `events`, `editor`, `markdown`, and `app`.

### api.assets

Use `await api.assets.readText(name)` to read a UTF-8 asset of up to 128 KiB from the installed plugin folder. It returns `null` when the asset is missing. Use a plain filename beginning with an ASCII letter or digit. Local folder installation copies top-level assets alongside the entry file. Keep the entry file small and load large resources in chunks only when needed.

### api.vault

File operations within the vault.

| Method | Signature | Description |
|---|---|---|
| `read` | `(path: string) => Promise<string \| null>` | Read a file's content by relative path. Returns `null` if not found. |
| `write` | `(path: string, content: string) => Promise<boolean>` | Write content to a file. Creates parent directories. Returns `true` on success. |
| `createBinary` | `(path: string, base64: string) => Promise<boolean>` | Create a binary attachment inside the vault. Takes raw base64 (without the data URL prefix) of up to 1,950,000 characters. Returns `false` if the file already exists. |
| `list` | `(dir?: string) => Promise<Array<{path, name, isDir}>>` | List entries in a directory. Omit `dir` to list vault root. |
| `exists` | `(path: string) => Promise<boolean>` | Check if a file exists. |
| `delete` | `(path: string) => Promise<boolean>` | Delete a file. Returns `true` on success. |

**Example -- read a file**:
```javascript
const content = await api.vault.read("Projects/roadmap.md");
if (content) {
  console.log("Roadmap has", content.split("\n").length, "lines");
}
```

### api.ocr

`readHandwriting(base64Image, projectId, apiKey, language?)` returns the recognized
document text. It calls Google Cloud Vision in the EU using the user's project
and API key. It accepts raw base64 up to 1,950,000 characters. The optional
language hint is `"auto"`, `"no"` for Norwegian Bokmål, or `"en"` for English.
Call it only after the user explicitly chooses to send their image. On mobile
it is available to the main plugin runtime (commands and panels).

### api.ui

Register UI elements and show notifications.

| Method | Signature | Description |
|---|---|---|
| `addCommand` | `(cmd: PluginCommand) => void` | Register a command in the command palette. |
| `removeCommand` | `(id: string) => void` | Remove a previously registered command. |
| `addStatusBarItem` | `(item: StatusBarItem) => void` | Add an item to the status bar. |
| `removeStatusBarItem` | `(id: string) => void` | Remove a status bar item. |
| `addSidebarPanel` | `(panel: SidebarPanel) => void` | Add a panel to the sidebar. |
| `removeSidebarPanel` | `(id: string) => void` | Remove a sidebar panel. |
| `addSettingsTab` | `(tab: SettingsTab) => void` | Add a tab to the settings modal. |
| `removeSettingsTab` | `(id: string) => void` | Remove a settings tab. |
| `showNotice` | `(message: string, duration?: number) => void` | Show a toast notification. Duration is in milliseconds (default: 4000). |

**PluginCommand object**:
```javascript
{
  id: "my-command",        // Unique within the plugin
  name: "Do Something",    // Shown in the command palette
  icon: "star",            // Optional Ionicons icon name
  hotkey: "Ctrl+Shift+X",  // Optional keyboard shortcut
  callback: () => { /* ... */ }
}
```

**StatusBarItem object**:
```javascript
{
  id: "my-status",
  text: "Ready",
  title: "Plugin status",    // Tooltip
  onClick: () => { /* ... */ }
}
```

**SidebarPanel object**:
```javascript
{
  id: "my-panel",
  title: "My Panel",
  icon: "list",
  render: (container) => {
    container.innerHTML = "<p>Panel content here.</p>";
    // Return a cleanup function (optional)
    return () => { container.innerHTML = ""; };
  }
}
```

**SettingsTab object**:
```javascript
{
  id: "my-settings",
  name: "My Plugin",
  render: (container) => {
    container.innerHTML = "<label>Setting: <input type='text' /></label>";
  }
}
```

### api.events

Subscribe to application events.

| Method | Signature | Description |
|---|---|---|
| `on` | `(event: string, handler: Function) => void` | Register an event listener. |
| `off` | `(event: string, handler: Function) => void` | Remove an event listener. |
| `emit` | `(event: string, ...args: any[]) => void` | Emit an event (for inter-plugin communication). |

**Available events**: `file-open`, `file-save`, `file-create`, `file-delete`, `editor-change`, `vault-change`, `layout-change`, `plugin-loaded`, `plugin-unloaded`.

**Example**:
```javascript
function onFileSave(filePath) {
  api.ui.showNotice(`Saved: ${filePath}`);
}
api.events.on("file-save", onFileSave);
```

### api.editor

Interact with the active editor.

| Method | Signature | Description |
|---|---|---|
| `getContent` | `() => string \| null` | Get the full content of the active editor. Returns `null` if no file is open. |
| `setContent` | `(content: string) => void` | Replace the entire editor content. |
| `insertAtCursor` | `(text: string) => void` | Insert text at the current cursor position. |
| `getSelection` | `() => string` | Get the currently selected text. Returns empty string if nothing is selected. |
| `replaceSelection` | `(text: string) => void` | Replace the current selection with new text. |
| `getCursorPosition` | `() => {line: number, ch: number}` | Get the cursor position (line starts at 1, character starts at 0). |

**Example -- insert a timestamp**:
```javascript
api.ui.addCommand({
  id: "insert-timestamp",
  name: "Insert Timestamp",
  callback: () => {
    const now = new Date().toISOString();
    api.editor.insertAtCursor(now);
  }
});
```

### api.markdown

Register a custom renderer for a fenced code-block language, so a block like ` ```my-lang ` renders as something other than plain code — a diagram, a chart, a chess board, etc.

| Method | Signature | Description |
|---|---|---|
| `registerCodeBlockProcessor` | `(language: string, processor: (source: string, el: HTMLElement, ctx) => void \| (() => void)) => void` | Render fenced code blocks of `language` by mutating `el`. Return a cleanup function if the processor sets up listeners or timers. |
| `unregisterCodeBlockProcessor` | `(language: string) => void` | Remove a processor your plugin registered. Also done automatically when the plugin is disabled. |

The `ctx` argument passed to the processor has `{ source, language, sourcePath }` — `source` duplicates the first argument (kept for symmetry with Obsidian's API), `language` is the fence language as registered (lowercased), and `sourcePath` is the vault-relative path of the note being rendered when known (may be `null`).

Notes:
- `dataview` and `mermaid` are reserved — Noteriv renders these natively and a plugin cannot override them.
- The processor can be called more than once for the same block (e.g. when it scrolls back into view or the block's content changes), so clean up and re-create any state each call rather than assuming it runs once.
- This only affects the editor's live-preview and reading-mode rendering. It does **not** run during export or publish (`markdown-to-html.ts` has its own, separate pipeline) — a code block rendered by your processor will export as plain `<pre><code>`.

**Example -- render block content uppercased**:
```javascript
api.markdown.registerCodeBlockProcessor("shout", (source, el) => {
  el.textContent = source.toUpperCase();
});
```

See the Chessboard plugin example (`desktop/examples/plugins/chessboard/` in this repository) for a complete example that parses FEN and draws an SVG chess diagram.

#### Android and iOS

Use the same `manifest.json` and `main.js` on desktop and mobile. In **Settings → Plugins**, install a community plugin or import the plugin's folder. Enable it for the active vault. The mobile host discovers code block processors registered by `onLoad`. An existing `codeBlockLanguages` manifest entry can still identify a renderer before its host finishes loading.

| API | Where it appears on mobile |
|---|---|
| Commands and shortcuts | The command palette lists plugin commands. A connected keyboard can run their declared shortcuts. |
| Sidebar panels | Open them from the command palette as a full-screen panel. |
| Settings tabs | Open them from **Settings → Plugin settings** or from the command palette. |
| Status bar | Plugin items appear below the note on a horizontal bar. Tap an item to run its callback. |
| Vault and editor | Plugins can work with text files and the active note, including the native selection and cursor. |
| File, editor and lifecycle events | The host publishes file opens, saves, creates and deletes, editor and layout changes, vault changes and plugin load/unload. Custom events can cross plugin runtimes in the same vault. |
| Markdown processors | Plugin blocks render inside an inline WebView with the source note passed in the processor context. |

The mobile vault API is limited to regular files inside the active vault and excludes hidden paths and symlinks. Plugin deletion moves a file to `Plugin Trash`. Each rendered code block has its own document and invokes the plugin's `onLoad` to create the renderer. Persist data that needs to be available to commands and renderers through the vault API.

### api.app

Read-only application state.

| Property | Type | Description |
|---|---|---|
| `version` | string | The current Noteriv app version. |
| `vaultPath` | string \| null | Absolute path to the active vault. |
| `currentFile` | string \| null | Relative path to the currently open file. |

## Complete Example: Word Count Plugin

Here is a full plugin that adds a word count to the status bar, updates it when the editor content changes, and adds a command to show a detailed word count notice.

**manifest.json**:
```json
{
  "id": "word-count",
  "name": "Word Count",
  "version": "1.0.0",
  "description": "Shows a live word count in the status bar.",
  "author": "Noteriv Community",
  "main": "main.js"
}
```

**main.js**:
```javascript
let api = null;
let changeHandler = null;

function countWords(text) {
  if (!text) return 0;
  return text.split(/\s+/).filter(Boolean).length;
}

function updateCount() {
  const content = api.editor.getContent();
  const words = countWords(content);
  api.ui.addStatusBarItem({
    id: "word-count",
    text: words === 1 ? "1 word" : words + " words",
    title: "Word count for current note",
    onClick: () => {
      const chars = (content || "").length;
      const lines = (content || "").split("\n").length;
      api.ui.showNotice(
        "Words: " + words + " | Characters: " + chars + " | Lines: " + lines,
        5000
      );
    }
  });
}

module.exports.onLoad = function(pluginApi) {
  api = pluginApi;

  // Initial count
  updateCount();

  // Update on editor changes
  changeHandler = () => updateCount();
  api.events.on("editor-change", changeHandler);
  api.events.on("file-open", changeHandler);

  // Add a command for detailed stats
  api.ui.addCommand({
    id: "show-word-count",
    name: "Show Word Count",
    icon: "stats-chart",
    callback: () => {
      const content = api.editor.getContent() || "";
      const words = countWords(content);
      const chars = content.length;
      const lines = content.split("\n").length;
      const readTime = Math.ceil(words / 200);
      api.ui.showNotice(
        "Words: " + words +
        "\nCharacters: " + chars +
        "\nLines: " + lines +
        "\nReading time: ~" + readTime + " min",
        6000
      );
    }
  });
};

module.exports.onUnload = function() {
  if (changeHandler && api) {
    api.events.off("editor-change", changeHandler);
    api.events.off("file-open", changeHandler);
  }
  api = null;
  changeHandler = null;
};
```

## Plugin ID Namespacing

When you register commands, status bar items, sidebar panels, or settings tabs, Noteriv automatically prefixes their IDs with your plugin ID. For example, if your plugin ID is `word-count` and you register a command with ID `show-stats`, the internal ID becomes `word-count:show-stats`. This prevents conflicts between plugins.

You do not need to include the prefix yourself. Use short, descriptive IDs in your plugin code.

## Testing Your Plugin

1. Create your plugin folder in `.noteriv/plugins/`.
2. Write your `manifest.json` and `main.js`.
3. Open Settings > Plugins and toggle your plugin on.
4. Check the browser developer console (F12 on desktop) for errors.
5. Make changes to `main.js`, then disable and re-enable the plugin to reload.

## Publishing to the Community Repository

To share your plugin with the Noteriv community:

1. Fork the [NoterivPlugins](https://github.com/thejacedev/NoterivPlugins) repository.
2. Create a folder for your plugin with `manifest.json` and `main.js`.
3. Add an entry for your plugin in the repository's root `manifest.json`.
4. Submit a pull request.

After review and approval, your plugin will be available to all Noteriv users through the community plugin browser.

## GitHub plugin sources

Open **Plugins → Community** or run **GitHub plugin sources** from the command
palette. Enter a public GitHub repository as `owner/repo` or its HTTPS GitHub
URL, enter the branch, and choose **Add source**. Switch between sources in
Community. The vault stores the list in `.noteriv/plugin-sources.json`.

For a catalog repository, put a `manifest.json` with a `plugins` array at the
root. Each entry describes the plugin and gives its repository-relative folder.
List extra top-level text assets in `files`. Noteriv reads the plugin manifest
from its folder and uses its `main` field to find the entry script.

```json
{
  "plugins": [
    {
      "id": "example",
      "name": "Example",
      "version": "1.0.0",
      "description": "Example plugin",
      "author": "Example author",
      "dir": "plugins/example",
      "files": ["engine-index.json", "engine-0.txt"]
    }
  ]
}
```

A repository that holds one plugin can put the plugin's own `manifest.json`
and entry script at the root. In this case, put the optional `files` list
directly in that manifest. The entry script may be up to 500,000 bytes and an
asset up to 128 KiB. Noteriv reads each installation's files from the commit
that supplied the catalog, even if the branch moves during installation.

### Git folder history

`await api.vault.gitHistory("Prosjekt/Discyboi")` returns commits touching that vault-relative folder or any descendant. Call without an argument for the whole vault. Each record has `hash`, `author`, `date` (Unix seconds as a string), `message`, and `paths` (changed vault-relative paths within the folder). The API reads the local Git history on desktop and in the native mobile app.
