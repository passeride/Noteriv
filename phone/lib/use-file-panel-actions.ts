import type { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EditorCommand } from '@/components/QuickLauncher';
import { useApp } from '@/context/AppContext';
import { getOrCreateDailyNote } from '@/lib/daily-note';
import { getRandomNote } from '@/lib/random-note';
import { describeOutcome } from '@/lib/webdav-sync';
import { useGitSyncActivity } from '@/lib/git-sync-progress';
import { hasGitHistory } from '@/lib/git-history';

export type FileDrawerTool = EditorCommand & { icon: ComponentProps<typeof Ionicons>['name'] };

export function useFilePanelActions({
  openFile, openSearch, root = false,
}: {
  openFile: (path: string) => void;
  openSearch: () => void;
  root?: boolean;
}) {
  const router = useRouter();
  const { vault, flushFile, syncCurrentVault, updateWorkspace } = useApp();
  const [syncStatusVisible, setSyncStatusVisible] = useState(false);
  const [localBusy, setSyncBusy] = useState(false);
  const gitActivity = useGitSyncActivity();
  const syncBusy = localBusy || !!(gitActivity && gitActivity.vaultPath === vault?.path && !gitActivity.message);
  const syncInFlight = useRef<Promise<void> | null>(null);
  const [syncNotice, setSyncNotice] = useState<{ vaultId: string; message: string }>();
  const syncMessage = syncNotice?.vaultId === vault?.id ? syncNotice?.message : undefined;
  const syncProvider = vault?.gitRemote ? 'Git' : vault?.webdav?.url ? 'WebDAV' : undefined;

  useEffect(() => {
    if (!syncNotice) return;
    const timeout = setTimeout(() => setSyncNotice(undefined), 4500);
    return () => clearTimeout(timeout);
  }, [syncNotice]);

  const syncVault = useCallback(async () => {
    if (!vault || !syncProvider) return;
    if (syncInFlight.current) return syncInFlight.current;
    setSyncBusy(true);
    setSyncNotice(undefined);
    const operation = (async () => {
      try {
        const result = await syncCurrentVault();
        if (!result) return;
        if (result.provider === 'webdav') {
          setSyncNotice({ vaultId: vault.id, message: describeOutcome(result.outcome) });
        }
      } catch (error) {
        setSyncNotice({ vaultId: vault.id, message: error instanceof Error ? error.message : String(error) });
      } finally {
        setSyncBusy(false);
      }
    })();
    syncInFlight.current = operation;
    try {
      await operation;
    } finally {
      syncInFlight.current = null;
    }
  }, [syncCurrentVault, syncProvider, vault]);

  function push(target: Href) {
    if (flushFile()) router.push(target);
  }

  async function openLibraryNote(kind: 'daily' | 'random') {
    if (!vault || !flushFile()) return;
    const path = await (kind === 'daily' ? getOrCreateDailyNote(vault.path) : getRandomNote(vault.path));
    if (path) openFile(path);
  }

  const openSyncStatus = () => setSyncStatusVisible(true);
  const closeSyncStatus = () => setSyncStatusVisible(false);
  const openSyncSettings = () => push({ pathname: '/settings', params: { section: 'vault' } });
  const tools: FileDrawerTool[] = [
    { label: 'Calendar', icon: 'calendar-outline', run: () => push('/calendar') },
    { label: 'Vault graph', icon: 'git-network-outline', run: () => push('/graph') },
    { label: 'Daily note', icon: 'today-outline', run: () => void openLibraryNote('daily') },
    { label: 'Flashcards', icon: 'albums-outline', run: () => push('/flashcards') },
    { label: 'Settings', icon: 'settings-outline', run: () => push('/settings') },
  ];
  const commands: EditorCommand[] = [
    ...(vault ? [
      { label: 'Sort files by last change', run: () => updateWorkspace({ fileDrawerSort: 'last-change' }) },
      { label: 'Sort files alphabetically', run: () => updateWorkspace({ fileDrawerSort: 'name' }) },
      { label: 'Sort files manually', run: () => updateWorkspace({ fileDrawerSort: 'manual' }) },
    ] : []),
    ...(vault?.gitRemote ? [{ label: 'Git: Sync status', run: openSyncStatus }] : []),
    ...(vault && hasGitHistory(vault.path) ? [{ label: 'Recover deleted files (Git)', run: () => push({ pathname: '/trash', params: { git: '1' } }) }] : []),
    ...(syncProvider && !syncBusy ? [{ label: `${syncProvider}: Sync now`, run: () => void syncVault() }] : []),
    ...tools,
    { label: 'Random note', run: () => void openLibraryNote('random') },
    { label: 'Quick open or search', run: openSearch },
    ...(vault?.homeFile && !root ? [{ label: 'Start note', run: () => { if (flushFile()) router.dismissTo('/'); } }] : []),
  ];

  return { commands, tools, syncVault, syncBusy, syncMessage, syncStatusVisible, openSyncStatus, closeSyncStatus, openSyncSettings };
}
