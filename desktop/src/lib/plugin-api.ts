import {
  COMMUNITY_SOURCE, PLUGIN_SOURCES_PATH, fetchPluginCatalogs, installVaultCatalogPlugin, findCatalogUpdates, catalogPluginKey, pluginSourceLabel,
  parsePluginSource, parseStoredPluginSources, samePluginSource, sourceKey,
  type CatalogPlugin, type PluginSource, type PluginCatalogs,
} from "../../../packages/plugin-catalog/catalog";
import { relativePathFromVault } from "@/lib/knowledge/path-safety";
import { readHandwriting } from "../../../packages/document-ocr/vision";
import type { PathActivity } from "../../../packages/git-client/path-history";
// ─── Plugin System for Noteriv ───
// Plugins live in {vaultPath}/.noteriv/plugins/{plugin-id}/
// Each plugin has a manifest.json and a main.js entry file.
// Plugin config (enabled/disabled) stored in {vaultPath}/.noteriv/plugin-config.json

import {
  registerCodeBlockProcessor,
  unregisterCodeBlockProcessor,
  unregisterAllCodeBlockProcessorsForPlugin,
  type CodeBlockProcessor,
  type CodeBlockProcessorContext,
} from "./markdown-code-block-registry";
export type { CodeBlockProcessor, CodeBlockProcessorContext };

// ─── Types ───

export interface PluginManifest {
  id: string;           // unique plugin id (e.g., "daily-stats")
  name: string;         // display name
  version: string;      // semver
  description: string;  // what the plugin does
  author: string;
  minAppVersion?: string;
  catalogSource?: PluginSource;
  main: string;         // entry JS file relative to plugin dir
  // Fenced code-block languages this plugin renders (e.g. ["chessboard"]).
  // Optional hint used on mobile before the plugin registers its renderers.
  codeBlockLanguages?: string[];
}

export interface PluginInstance {
  manifest: PluginManifest;
  enabled: boolean;
  loaded: boolean;
  error?: string;
  onLoad?: () => void | Promise<void>;
  onUnload?: () => void | Promise<void>;
}

export interface PluginAPI {
  assets: { readText: (name: string) => Promise<string | null> };
  ocr: { readHandwriting: typeof readHandwriting };
  vault: {
    createBinary: (path: string, base64: string) => Promise<boolean>;
    readBinary: (path: string) => Promise<Uint8Array | null>;
    gitHistory: (folder?: string) => Promise<PathActivity[]>;
    read: (path: string) => Promise<string | null>;
    write: (path: string, content: string) => Promise<boolean>;
    list: (dir?: string) => Promise<{ path: string; name: string; isDir: boolean }[]>;
    exists: (path: string) => Promise<boolean>;
    delete: (path: string) => Promise<boolean>;
  };
  ui: {
    addCommand: (cmd: PluginCommand) => void;
    removeCommand: (id: string) => void;
    addStatusBarItem: (item: StatusBarItem) => void;
    removeStatusBarItem: (id: string) => void;
    addSidebarPanel: (panel: SidebarPanel) => void;
    removeSidebarPanel: (id: string) => void;
    addSettingsTab: (tab: SettingsTab) => void;
    removeSettingsTab: (id: string) => void;
    showNotice: (message: string, duration?: number) => void;
  };
  events: {
    on: (event: PluginEvent, handler: (...args: any[]) => void) => void;
    off: (event: PluginEvent, handler: (...args: any[]) => void) => void;
    emit: (event: PluginEvent, ...args: any[]) => void;
  };
  editor: {
    getContent: () => string | null;
    setContent: (content: string) => void;
    insertAtCursor: (text: string) => void;
    getSelection: () => string;
    replaceSelection: (text: string) => void;
    getCursorPosition: () => { line: number; ch: number };
  };
  markdown: {
    registerCodeBlockProcessor: (language: string, processor: CodeBlockProcessor) => void;
    unregisterCodeBlockProcessor: (language: string) => void;
  };
  app: {
    version: string;
    vaultPath: string | null;
    currentFile: string | null;
  };
}

export interface PluginCommand {
  id: string;
  name: string;
  icon?: string;
  hotkey?: string;
  callback: () => void | Promise<void>;
}

export interface StatusBarItem {
  id: string;
  text: string;
  title?: string;
  onClick?: () => void;
}

export interface SidebarPanel {
  id: string;
  title: string;
  icon: string;
  render: (container: HTMLElement) => void | (() => void);
}

export interface SettingsTab {
  id: string;
  name: string;
  render: (container: HTMLElement) => void | (() => void);
}

export type PluginEvent =
  | "file-open"
  | "file-save"
  | "file-create"
  | "file-delete"
  | "editor-change"
  | "vault-change"
  | "layout-change"
  | "plugin-loaded"
  | "plugin-unloaded";

export interface EditorState {
  content: string | null;
  currentFile: string | null;
  insertAtCursor: (text: string) => void;
  getSelection: () => string;
  replaceSelection: (text: string) => void;
  getCursorPosition: () => { line: number; ch: number };
  setContent: (content: string) => void;
}

// ─── Plugin Config ───

interface PluginConfig {
  enabled: string[];
}

const APP_VERSION = "1.3.0";
const PLUGINS_DIR = ".noteriv/plugins";
const CONFIG_FILE = ".noteriv/plugin-config.json";

// ─── Plugin Manager ───

export class PluginManager {
  private plugins: Map<string, PluginInstance> = new Map();
  private commands: Map<string, PluginCommand> = new Map();
  private statusBarItems: Map<string, StatusBarItem> = new Map();
  private sidebarPanels: Map<string, SidebarPanel> = new Map();
  private settingsTabs: Map<string, SettingsTab> = new Map();
  private eventHandlers: Map<string, Set<(...args: any[]) => void>> = new Map();
  private noticeHandler: ((msg: string, dur?: number) => void) | null = null;
  private uiChangeHandler: (() => void) | null = null;

  constructor(
    readonly vaultPath: string,
    private getEditorState: () => EditorState | null
  ) {}

  setUIChangeHandler(handler: () => void): void {
    this.uiChangeHandler = handler;
  }

  private notifyUIChange(): void {
    if (this.uiChangeHandler) this.uiChangeHandler();
  }

  // ── Installed plugins ──

  async getInstalledPlugins(): Promise<PluginManifest[]> {
    if (!window.electronAPI) return [];
    const pluginsDir = `${this.vaultPath}/${PLUGINS_DIR}`;

    try {
      const entries = await window.electronAPI.readDir(pluginsDir);
      const manifests: PluginManifest[] = [];

      for (const entry of entries) {
        if (!entry.isDirectory) continue;
        try {
          const manifestPath = `${pluginsDir}/${entry.name}/manifest.json`;
          const raw = await window.electronAPI.readFile(manifestPath);
          if (raw) {
            const manifest: PluginManifest = JSON.parse(raw);
            // Ensure the ID matches the folder name for consistency
            manifest.id = entry.name;
            manifests.push(manifest);
          }
        } catch {
          // Skip plugins with invalid manifests
        }
      }

      return manifests;
    } catch {
      // plugins directory doesn't exist yet
      return [];
    }
  }

  // ── Enabled plugin IDs ──

  async getEnabledPluginIds(): Promise<string[]> {
    if (!window.electronAPI) return [];
    try {
      const configPath = `${this.vaultPath}/${CONFIG_FILE}`;
      const raw = await window.electronAPI.readFile(configPath);
      if (!raw) return [];
      const config: PluginConfig = JSON.parse(raw);
      return config.enabled || [];
    } catch {
      return [];
    }
  }

  private async saveEnabledPluginIds(ids: string[]): Promise<void> {
    if (!window.electronAPI) return;
    const configPath = `${this.vaultPath}/${CONFIG_FILE}`;
    const config: PluginConfig = { enabled: ids };
    // Ensure .noteriv directory exists
    await window.electronAPI.createDir(`${this.vaultPath}/.noteriv`);
    await window.electronAPI.writeFile(configPath, JSON.stringify(config, null, 2));
  }

  // ── Enable / Disable ──

  async setPluginEnabled(id: string, enabled: boolean): Promise<void> {
    const enabledIds = await this.getEnabledPluginIds();
    const idx = enabledIds.indexOf(id);

    if (enabled && idx === -1) {
      enabledIds.push(id);
    } else if (!enabled && idx !== -1) {
      enabledIds.splice(idx, 1);
    }

    await this.saveEnabledPluginIds(enabledIds);

    const plugin = this.plugins.get(id);
    if (plugin) {
      plugin.enabled = enabled;
    }

    if (enabled) {
      await this.loadPlugin(id);
    } else {
      await this.unloadPlugin(id);
    }
  }

  // ── Load plugin ──

  async loadPlugin(id: string): Promise<void> {
    if (!window.electronAPI) return;
    const pluginDir = `${this.vaultPath}/${PLUGINS_DIR}/${id}`;

    try {
      // Read manifest
      const manifestRaw = await window.electronAPI.readFile(`${pluginDir}/manifest.json`);
      if (!manifestRaw) {
        throw new Error(`Manifest not found for plugin "${id}"`);
      }
      const manifest: PluginManifest = JSON.parse(manifestRaw);
      manifest.id = id;

      // Read main JS file
      const mainPath = `${pluginDir}/${manifest.main}`;
      const mainCode = await window.electronAPI.readFile(mainPath);
      if (!mainCode) {
        throw new Error(`Main file "${manifest.main}" not found for plugin "${id}"`);
      }

      // Create the API for this plugin
      const api = this.createAPI(id);

      // Execute in sandboxed context using Function constructor.
      // The plugin code should assign onLoad and onUnload to module.exports or exports.
      const wrappedCode = [
        '"use strict";',
        "var module = { exports: {} };",
        "var exports = module.exports;",
        mainCode,
        "return module.exports;",
      ].join("\n");

      let pluginExports: any;
      try {
        const factory = new Function(wrappedCode);
        pluginExports = factory();
      } catch (execError: any) {
        throw new Error(`Failed to execute plugin "${id}": ${execError.message}`);
      }

      // Build plugin instance
      const instance: PluginInstance = {
        manifest,
        enabled: true,
        loaded: true,
        onLoad: pluginExports.onLoad ? () => pluginExports.onLoad(api) : undefined,
        onUnload: pluginExports.onUnload ? () => pluginExports.onUnload() : undefined,
      };

      this.plugins.set(id, instance);

      // Call onLoad
      if (instance.onLoad) {
        await instance.onLoad();
      }

      this.emit("plugin-loaded", id);
    } catch (err: any) {
      // Store a failed instance with the error
      const existing = this.plugins.get(id);
      const manifest = existing?.manifest || {
        id,
        name: id,
        version: "0.0.0",
        description: "",
        author: "",
        main: "main.js",
      };
      this.plugins.set(id, {
        manifest,
        enabled: true,
        loaded: false,
        error: err.message || "Unknown error loading plugin",
      });
    }
  }

  // ── Unload plugin ──

  async unloadPlugin(id: string): Promise<void> {
    const plugin = this.plugins.get(id);
    if (!plugin) return;

    try {
      if (plugin.loaded && plugin.onUnload) {
        await plugin.onUnload();
      }
    } catch {
      // Ignore errors during unload
    }

    // Remove all registrations from this plugin (prefixed with pluginId)
    const prefix = `${id}:`;
    for (const [cmdId] of this.commands) {
      if (cmdId.startsWith(prefix)) this.commands.delete(cmdId);
    }
    for (const [itemId] of this.statusBarItems) {
      if (itemId.startsWith(prefix)) this.statusBarItems.delete(itemId);
    }
    for (const [panelId] of this.sidebarPanels) {
      if (panelId.startsWith(prefix)) this.sidebarPanels.delete(panelId);
    }
    for (const [tabId] of this.settingsTabs) {
      if (tabId.startsWith(prefix)) this.settingsTabs.delete(tabId);
    }

    // Remove markdown code-block processors registered by this plugin
    unregisterAllCodeBlockProcessorsForPlugin(id);

    // Remove event handlers registered by this plugin (tracked under prefixed keys)
    for (const [eventKey, handlers] of this.eventHandlers) {
      if (eventKey.startsWith(prefix)) {
        // Also remove these handlers from the unprefixed event set
        const eventName = eventKey.slice(prefix.length);
        const mainSet = this.eventHandlers.get(eventName);
        if (mainSet) {
          for (const h of handlers) {
            mainSet.delete(h);
          }
        }
        this.eventHandlers.delete(eventKey);
      }
    }

    plugin.loaded = false;
    plugin.onLoad = undefined;
    plugin.onUnload = undefined;
    plugin.error = undefined;

    this.notifyUIChange();
    this.emit("plugin-unloaded", id);
  }

  // ── Install plugin ──

  async installPlugin(sourcePath: string): Promise<PluginManifest> {
    if (!window.electronAPI) {
      throw new Error("Electron API not available");
    }

    // Read manifest from source
    const manifestRaw = await window.electronAPI.readFile(`${sourcePath}/manifest.json`);
    if (!manifestRaw) {
      throw new Error("No manifest.json found in the selected folder");
    }
    const manifest: PluginManifest = JSON.parse(manifestRaw);
    if (!manifest.id || !manifest.name || !manifest.main) {
      throw new Error("Invalid manifest: missing required fields (id, name, main)");
    }

    const destDir = `${this.vaultPath}/${PLUGINS_DIR}/${manifest.id}`;

    // Ensure directories exist
    await window.electronAPI.createDir(`${this.vaultPath}/.noteriv`);
    await window.electronAPI.createDir(`${this.vaultPath}/${PLUGINS_DIR}`);
    await window.electronAPI.createDir(destDir);

    // Copy all files from source to dest
    const entries = await window.electronAPI.readDir(sourcePath);
    for (const entry of entries) {
      if (entry.isDirectory) continue; // Only copy top-level files
      const content = await window.electronAPI.readFile(`${sourcePath}/${entry.name}`);
      if (content !== null) {
        await window.electronAPI.writeFile(`${destDir}/${entry.name}`, content);
      }
    }

    return manifest;
  }

  async installFromCatalog(entry: CatalogPlugin, update: boolean): Promise<void> {
    await installCommunityPlugin(this.vaultPath, entry, update);
    if (update) await this.unloadPlugin(entry.id);
    else await this.setPluginEnabled(entry.id, true);
    await this.loadAllEnabled();
  }

  // ── Uninstall plugin ──

  async uninstallPlugin(id: string): Promise<void> {
    // Unload first
    await this.unloadPlugin(id);

    // Remove from enabled list
    const enabledIds = await this.getEnabledPluginIds();
    const filtered = enabledIds.filter((eid) => eid !== id);
    await this.saveEnabledPluginIds(filtered);

    // Remove plugin directory
    if (window.electronAPI) {
      const pluginDir = `${this.vaultPath}/${PLUGINS_DIR}/${id}`;
      await window.electronAPI.deleteDir(pluginDir);
    }

    this.plugins.delete(id);
  }

  // ── Create Plugin API ──

  private createAPI(pluginId: string): PluginAPI {
    const manager = this;
    const prefix = `${pluginId}:`;

    return {
      assets: {
        readText: async (name: string): Promise<string | null> => {
          if (!window.electronAPI) return null;
          const validName = /^[a-z0-9][a-z0-9._-]{0,100}$/i;
          if (typeof name !== "string" || !validName.test(name) || !validName.test(pluginId)) {
            throw new Error("Expected an asset name within the plugin folder.");
          }
          const text = await window.electronAPI.readFile(`${manager.vaultPath}/${PLUGINS_DIR}/${pluginId}/${name}`);
          if (text !== null && new TextEncoder().encode(text).byteLength > 131_072) {
            throw new Error("Plugin asset exceeds the size limit.");
          }
          return text;
        },
      },
      ocr: { readHandwriting },
      vault: {
        createBinary: async (path: string, content: string) => {
          if (!window.electronAPI) return false;
          const result = await window.electronAPI.gitNative<boolean>({
            action: "pluginVault", operation: "createBinary", dir: manager.vaultPath, path, content,
          });
          if (result) manager.emitFile("file-create", `${manager.vaultPath}/${path}`);
          return result;
        },
        readBinary: async (path: string) => {
          if (!window.electronAPI) return null;
          const base64 = await window.electronAPI.gitNative<string | null>({
            action: "pluginVault", operation: "readBinary", dir: manager.vaultPath, path,
          });
          return base64 === null ? null : Uint8Array.from(atob(base64), char => char.charCodeAt(0));
        },
        gitHistory: async (folder = "") => {
          if (!window.electronAPI) return [];
          return window.electronAPI.gitNative<PathActivity[]>({
            action: "pathActivity", dir: manager.vaultPath, path: folder,
          });
        },
        read: async (path: string): Promise<string | null> => {
          if (!window.electronAPI) return null;
          const fullPath = `${manager.vaultPath}/${path}`;
          return window.electronAPI.readFile(fullPath);
        },
        write: async (path: string, content: string): Promise<boolean> => {
          if (!window.electronAPI) return false;
          const fullPath = `${manager.vaultPath}/${path}`;
          const existed = (await window.electronAPI.readFile(fullPath)) !== null;
          const result = await window.electronAPI.writeFile(fullPath, content);
          if (result) manager.emitFile(existed ? "file-save" : "file-create", fullPath);
          return result;
        },
        list: async (dir?: string): Promise<{ path: string; name: string; isDir: boolean }[]> => {
          if (!window.electronAPI) return [];
          const fullPath = dir ? `${manager.vaultPath}/${dir}` : manager.vaultPath;
          try {
            const entries = await window.electronAPI.readDir(fullPath);
            return entries.map((e) => ({
              path: dir ? `${dir}/${e.name}` : e.name,
              name: e.name,
              isDir: e.isDirectory,
            }));
          } catch {
            return [];
          }
        },
        exists: async (path: string): Promise<boolean> => {
          if (!window.electronAPI) return false;
          const fullPath = `${manager.vaultPath}/${path}`;
          const content = await window.electronAPI.readFile(fullPath);
          return content !== null;
        },
        delete: async (path: string): Promise<boolean> => {
          if (!window.electronAPI) return false;
          const fullPath = `${manager.vaultPath}/${path}`;
          const result = await window.electronAPI.deleteFile(fullPath);
          if (result) manager.emitFile("file-delete", fullPath);
          return result;
        },
      },

      ui: {
        addCommand: (cmd: PluginCommand) => {
          const fullId = `${prefix}${cmd.id}`;
          manager.commands.set(fullId, { ...cmd, id: fullId });
          manager.notifyUIChange();
        },
        removeCommand: (id: string) => {
          manager.commands.delete(`${prefix}${id}`);
          manager.notifyUIChange();
        },
        addStatusBarItem: (item: StatusBarItem) => {
          const fullId = `${prefix}${item.id}`;
          manager.statusBarItems.set(fullId, { ...item, id: fullId });
          manager.notifyUIChange();
        },
        removeStatusBarItem: (id: string) => {
          manager.statusBarItems.delete(`${prefix}${id}`);
          manager.notifyUIChange();
        },
        addSidebarPanel: (panel: SidebarPanel) => {
          const fullId = `${prefix}${panel.id}`;
          manager.sidebarPanels.set(fullId, { ...panel, id: fullId });
          manager.notifyUIChange();
        },
        removeSidebarPanel: (id: string) => {
          manager.sidebarPanels.delete(`${prefix}${id}`);
          manager.notifyUIChange();
        },
        addSettingsTab: (tab: SettingsTab) => {
          const fullId = `${prefix}${tab.id}`;
          manager.settingsTabs.set(fullId, { ...tab, id: fullId });
          manager.notifyUIChange();
        },
        removeSettingsTab: (id: string) => {
          manager.settingsTabs.delete(`${prefix}${id}`);
          manager.notifyUIChange();
        },
        showNotice: (message: string, duration?: number) => {
          if (manager.noticeHandler) {
            manager.noticeHandler(message, duration);
          }
        },
      },

      events: {
        on: (event: PluginEvent, handler: (...args: any[]) => void) => {
          const key = `${prefix}${event}`;
          if (!manager.eventHandlers.has(event)) {
            manager.eventHandlers.set(event, new Set());
          }
          manager.eventHandlers.get(event)!.add(handler);
          // Also track under prefixed key for cleanup on unload
          if (!manager.eventHandlers.has(key)) {
            manager.eventHandlers.set(key, new Set());
          }
          manager.eventHandlers.get(key)!.add(handler);
        },
        off: (event: PluginEvent, handler: (...args: any[]) => void) => {
          const key = `${prefix}${event}`;
          manager.eventHandlers.get(event)?.delete(handler);
          manager.eventHandlers.get(key)?.delete(handler);
        },
        emit: (event: PluginEvent, ...args: any[]) => {
          manager.emit(event, ...args);
        },
      },

      editor: {
        getContent: (): string | null => {
          const state = manager.getEditorState();
          return state?.content ?? null;
        },
        setContent: (content: string) => {
          const state = manager.getEditorState();
          state?.setContent(content);
        },
        insertAtCursor: (text: string) => {
          const state = manager.getEditorState();
          state?.insertAtCursor(text);
        },
        getSelection: (): string => {
          const state = manager.getEditorState();
          return state?.getSelection() ?? "";
        },
        replaceSelection: (text: string) => {
          const state = manager.getEditorState();
          state?.replaceSelection(text);
        },
        getCursorPosition: (): { line: number; ch: number } => {
          const state = manager.getEditorState();
          return state?.getCursorPosition() ?? { line: 0, ch: 0 };
        },
      },

      markdown: {
        registerCodeBlockProcessor: (language: string, processor: CodeBlockProcessor) => {
          registerCodeBlockProcessor(pluginId, language, processor);
        },
        unregisterCodeBlockProcessor: (language: string) => {
          unregisterCodeBlockProcessor(pluginId, language);
        },
      },

      app: {
        version: APP_VERSION,
        vaultPath: manager.vaultPath,
        get currentFile() {
          const path = manager.getEditorState()?.currentFile;
          return path ? relativePathFromVault(manager.vaultPath, path) : null;
        },
      },
    };
  }

  // ── Accessors for registered items ──

  getCommands(): PluginCommand[] {
    return Array.from(this.commands.values());
  }

  getStatusBarItems(): StatusBarItem[] {
    return Array.from(this.statusBarItems.values());
  }

  getSidebarPanels(): SidebarPanel[] {
    return Array.from(this.sidebarPanels.values());
  }

  getSettingsTabs(): SettingsTab[] {
    return Array.from(this.settingsTabs.values());
  }

  getPlugins(): PluginInstance[] {
    return Array.from(this.plugins.values());
  }

  getPlugin(id: string): PluginInstance | undefined {
    return this.plugins.get(id);
  }

  // ── Events ──

  emitFile(event: "file-open" | "file-save" | "file-create" | "file-delete", absolutePath: string): void {
    const path = relativePathFromVault(this.vaultPath, absolutePath);
    if (path && !path.split("/").some(part => part.startsWith("."))) this.emit(event, path);
  }

  emit(event: PluginEvent, ...args: any[]): void {
    const handlers = this.eventHandlers.get(event);
    if (!handlers) return;
    for (const handler of handlers) {
      try {
        handler(...args);
      } catch {
        // Don't let a plugin error crash the event bus
      }
    }
  }

  // ── Notice handler ──

  setNoticeHandler(handler: (msg: string, dur?: number) => void): void {
    this.noticeHandler = handler;
  }

  // ── Initialize all enabled plugins ──

  async loadAllEnabled(): Promise<void> {
    const manifests = await this.getInstalledPlugins();
    const enabledIds = await this.getEnabledPluginIds();

    // Pre-populate the plugins map with all installed plugins
    for (const manifest of manifests) {
      if (this.plugins.get(manifest.id)?.loaded) continue;
      const isEnabled = enabledIds.includes(manifest.id);
      this.plugins.set(manifest.id, {
        manifest,
        enabled: isEnabled,
        loaded: false,
      });
    }

    // Load enabled plugins
    for (const id of enabledIds) {
      if (!this.plugins.get(id)?.loaded && manifests.some((m) => m.id === id)) {
        await this.loadPlugin(id);
      }
    }
  }

  // ── Unload all ──

  async unloadAll(): Promise<void> {
    for (const [id, plugin] of this.plugins) {
      if (plugin.loaded) {
        await this.unloadPlugin(id);
      }
    }
  }
}

// ── Community plugins ──

export { COMMUNITY_SOURCE, fetchPluginCatalogs, findCatalogUpdates, catalogPluginKey, pluginSourceLabel, parsePluginSource, samePluginSource, sourceKey };
export type { CatalogPlugin, PluginSource, PluginCatalogs };

export async function loadPluginSources(vaultPath: string): Promise<PluginSource[]> {
  const fs = window.electronAPI;
  return fs ? parseStoredPluginSources(await fs.readFile(`${vaultPath}/${PLUGIN_SOURCES_PATH}`)) : [];
}

export async function savePluginSources(vaultPath: string, sources: PluginSource[]): Promise<void> {
  const fs = window.electronAPI;
  if (!fs || !await fs.createDir(`${vaultPath}/.noteriv`) ||
      !await fs.writeFile(`${vaultPath}/${PLUGIN_SOURCES_PATH}`, JSON.stringify(sources, null, 2) + "\n")) {
    throw new Error("Unable to save plugin sources in the vault.");
  }
}

export async function installCommunityPlugin(vaultPath: string, entry: CatalogPlugin, update: boolean): Promise<void> {
  const fs = window.electronAPI;
  if (!fs) throw new Error("The vault file API is unavailable.");

  if (!samePluginSource(entry.source, COMMUNITY_SOURCE) &&
      !(await loadPluginSources(vaultPath)).some(source => samePluginSource(source, entry.source))) {
    throw new Error("This plugin source is no longer configured.");
  }

  const plugins = `${vaultPath}/${PLUGINS_DIR}`;
  const target = `${plugins}/${entry.id}`;
  const stage = `${vaultPath}/.noteriv/.plugin-install-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const backup = stage + "-previous";
  await installVaultCatalogPlugin(entry, {
    target, stage, backup,
    hasPlugin: async () => (await fs.readDir(plugins)).some(file => file.name.toLowerCase() === entry.id.toLowerCase()),
    createStage: async () => await fs.createDir(plugins) && await fs.createDir(stage),
    write: (name, content) => fs.writeFile(`${stage}/${name}`, content),
    readInstalledManifest: () => fs.readFile(target + "/manifest.json"),
    move: (from, to) => fs.rename(from, to),
    discardStage: () => fs.deleteDir(stage),
    discardBackup: () => fs.deleteDir(backup),
  }, update);
}
