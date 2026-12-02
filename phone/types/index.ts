import type { HandwritingLanguage } from '@/lib/handwriting';

export interface Vault {
  id: string;
  name: string;
  path: string;
  gitRemote: string | null;
  // Needed for arbitrary self-hosted hosts where the URL alone cannot identify the forge.
  gitProvider?: GitProvider;
  gitBranch: string;
  homeFolder?: string;
  homeFile?: string;
  autoSync: boolean;
  lastOpened: number;
  /** The WebDAV folder this vault syncs with, if any. Its password is kept apart, in the app's storage. */
  webdav?: VaultWebDav | null;
}

export interface VaultWebDav {
  /** The server's WebDAV address. */
  url: string;
  username: string;
  /** The folder on the server, for example `/Noteriv`. */
  remotePath: string;
  /**
   * The name of the certificate in this phone's own store that is shown to the
   * server when it asks for one. Android only; most servers never ask.
   */
  clientCertificate?: string | null;
}

export type GitProvider = 'github' | 'gitlab' | 'gitea';

export type LivePreviewReplacement = 'off' | 'read' | 'both';
export type FileDrawerOpening = 'top' | 'remember' | 'current';

export interface AppSettings {
  handwritingLanguage: HandwritingLanguage;
  booxEink: boolean;
  booxPen: boolean;
  autoSaveInterval: number;
  spellCheck: boolean;
  hideReadingMetadata?: boolean;
  accentColor: string;
  fontSize: number;
  wordWrap: boolean;
  livePreviewReplacement: LivePreviewReplacement;
  fileDrawerBreadcrumbs: boolean;
  fileDrawerOpening: FileDrawerOpening;
  lineHeight: number;
  editorFont: string;
  tabSize: number;
  gitSyncInterval: number;
  syncOnSave: boolean;
  pullOnOpen: boolean;
  commitMessageFormat: string;
  theme: string;
  autoUpdate: boolean;
}

export interface WorkspaceState {
  openTabs: string[];
  activeTab: string | null;
  expandedFolders: string[];
  viewMode: 'edit' | 'live' | 'preview' | 'source';
  fileOrder?: Record<string, string[]>;
  bookmarks?: string[];
  fileIcons?: Record<string, { symbol: string; color: string }>;
  fileDrawerSort?: FileDrawerSort;
  fileDrawerPosition?: { folder: string; expanded: string[]; offset: number; sort: FileDrawerSort; breadcrumbs: boolean };
}

export type FileDrawerSort = 'name' | 'name-desc' | 'last-change' | 'manual';

export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  mtime?: number;
}

export interface HotkeyBinding {
  action: string;
  keys: string;
}
