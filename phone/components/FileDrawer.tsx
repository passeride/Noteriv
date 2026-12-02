import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, View, Image, type ScrollViewInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Paths } from 'expo-file-system';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import type { FileDrawerMotion } from '@/components/useFileDrawerMotion';
import type { FileDrawerTool } from '@/lib/use-file-panel-actions';
import { useTheme } from '@/context/ThemeContext';
import { useApp } from '@/context/AppContext';
import { readDecorations } from '@/lib/file-decoration';
import { vaultFileUri, vaultRelativePath } from '@/lib/sync-state';
import { directoryExists, readDir, readFile, writeFile } from '@/lib/file-system';
import { hasGitHistory } from '@/lib/git-history';
import { native, nativeDir } from '@/lib/provider-sync';
import type { FileDrawerOpening, FileDrawerSort, FileEntry } from '@/types';
import { orderFileEntries, parseFileOrder } from '../../packages/git-client/path-history';
import NotesList from '@/components/NotesList';
import VaultSwitcher from '@/components/VaultSwitcher';
import CreateModal from '@/components/CreateModal';
import SyncToast from '@/components/SyncToast';
import { GitSyncProgress } from '@/components/GitSyncProgress';
import { useGitSyncActivity } from '@/lib/git-sync-progress';
import type { EditorCommand } from '@/components/QuickLauncher';

type FolderEntries = Map<string, FileEntry[]>;
// The source listing changes on refresh or sync. Keep only the last drawer
// snapshot for each live listing, so a slow reopen can paint familiar rows.
const drawerFolders = new WeakMap<FileEntry[], { key: string; folders: FolderEntries }>();
const fileLocations = new Map<string, { folder: string; expanded: Set<string> }>();
const directoryUri = (path: string) => path.endsWith('/') ? path : path + '/';

function existingFolder(root: string, path: string) {
  if (!path.startsWith(root)) return root;
  while (path !== root && !directoryExists(path)) {
    path = path.slice(0, path.lastIndexOf('/', path.length - 2) + 1);
  }
  return path;
}

export type FileDrawerHandle = { back: () => void };

interface FileDrawerProps {
  ref?: React.Ref<FileDrawerHandle>;
  open: boolean;
  motion: FileDrawerMotion;
  tools: FileDrawerTool[];
  vaultPath: string;
  vaultName: string;
  notePath: string;
  editIconPath?: string;
  fileCommands: EditorCommand[];
  onVaultChange: () => void;
  onRefresh: () => void;
  onPullToRefresh: () => Promise<void>;
  navigateIntoFolders: boolean;
  opening: FileDrawerOpening;
  syncMessage?: string;
  onClose: () => void;
  onOpenNote: (path: string) => void;
  startCreating?: boolean;
}

export default function FileDrawer({ vaultPath, vaultName, notePath, editIconPath, fileCommands, onVaultChange,
  onRefresh, onPullToRefresh, navigateIntoFolders, opening, syncMessage, onClose, onOpenNote,
  startCreating = false, ref, open, motion, tools }: FileDrawerProps) {
  const gitActivity = useGitSyncActivity();
  const { colors, metrics } = useTheme();
  const { workspace, updateWorkspace, files, currentDir } = useApp();
  const root = directoryUri(vaultPath);
  const saved = workspace.fileDrawerPosition;
  const remembered = opening === 'remember' && saved?.breadcrumbs === navigateIntoFolders &&
    existingFolder(root, saved.folder) === saved.folder ? saved : undefined;
  const sortMode = workspace.fileDrawerSort ?? saved?.sort ?? 'name';
  const setSortMode = (sort: FileDrawerSort) => updateWorkspace({ fileDrawerSort: sort });
  const latestOffset = useRef(remembered?.offset ?? 0);
  const [listStart, setListStart] = useState({ offset: remembered?.offset ?? 0, focus: opening === 'current' });
  const [location, setLocation] = useState(() => {
    const stored = fileLocations.get(vaultPath);
    const folder = opening === 'current'
      ? existingFolder(root, directoryUri(Paths.dirname(notePath)))
      : remembered?.folder ?? root;
    const expanded = new Set(remembered?.expanded ?? stored?.expanded);
    let next = root;
    for (const part of folder.slice(root.length).split('/').filter(Boolean)) {
      next += part + '/';
      expanded.add(next);
    }
    return { folder, expanded };
  });
  const { folder, expanded } = location;
  useEffect(() => {
    fileLocations.set(vaultPath, location);
  }, [vaultPath, location]);
  const [revision, setRevision] = useState(0);
  const breadcrumbScroll = useRef<ScrollViewInstance>(null);
  const breadcrumbs = useMemo(() => {
    const items = [{ name: vaultName, path: root }];
    let path = root;
    for (const part of folder.slice(root.length).split('/').filter(Boolean)) {
      const name = vaultRelativePath(path, path + part);
      path += part + '/';
      items.push({ name, path });
    }
    return items;
  }, [folder, root, vaultName]);

  useEffect(() => {
    if (navigateIntoFolders) breadcrumbScroll.current?.scrollToEnd({ animated: false });
  }, [folder, navigateIntoFolders]);
  const [mode, setMode] = useState<'files' | 'vaults' | 'actions'>('files');
  const [creating, setCreating] = useState(startCreating);
  const { width: drawerWidth, progress } = motion;
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateX: (progress.value - 1) * drawerWidth }],
  }));
  const shade = useAnimatedStyle(() => ({ opacity: progress.value }));

  const [canReadFolders, setCanReadFolders] = useState(false);
  useEffect(() => {
    // Let the drawer and its animation mount before crossing into the filesystem.
    let readFrame: number | undefined;
    const paintFrame = requestAnimationFrame(() => {
      readFrame = requestAnimationFrame(() => setCanReadFolders(true));
    });
    return () => {
      cancelAnimationFrame(paintFrame);
      if (readFrame !== undefined) cancelAnimationFrame(readFrame);
    };
  }, []);

  const listFolder = navigateIntoFolders ? folder : root;
  const withMtime = sortMode === 'last-change';
  const snapshotKey = JSON.stringify([listFolder, withMtime, navigateIntoFolders ? null : [...expanded]]);
  const { folders, hasListing } = useMemo(() => {
    const result: FolderEntries = new Map();
    if (!canReadFolders) {
      const snapshot = drawerFolders.get(files);
      if (snapshot?.key === snapshotKey) return { folders: snapshot.folders, hasListing: true };
      if (!withMtime && listFolder === directoryUri(currentDir) && files[0] &&
          listFolder === directoryUri(Paths.dirname(files[0].path.replace(/\/$/, ''))) &&
          (navigateIntoFolders || expanded.size === 0)) {
        result.set(listFolder, files);
      }
      return { folders: result, hasListing: result.size > 0 };
    }

    const collect = (dir: string) => {
      const entries = readDir(dir, withMtime);
      result.set(dir, entries);
      if (!navigateIntoFolders) {
        for (const entry of entries) {
          const path = directoryUri(entry.path);
          if (entry.isDirectory && expanded.has(path)) collect(path);
        }
      }
    };
    collect(listFolder);
    return { folders: result, hasListing: true };
  // Revision also invalidates metadata after drawer changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canReadFolders, navigateIntoFolders, listFolder, expanded, withMtime, revision, files, currentDir, snapshotKey]);

  useEffect(() => {
    if (canReadFolders) drawerFolders.set(files, { key: snapshotKey, folders });
  }, [canReadFolders, files, snapshotKey, folders]);
  const [manual, setManual] = useState<{ folders: typeof folders; orders: Map<string, string[]> }>();
  const [changes, setChanges] = useState<{ folders: typeof folders; dates: Record<string, number> }>();
  useEffect(() => {
    if (!canReadFolders) return;
    let cancelled = false;
    if (sortMode === 'manual') {
      void Promise.all([...folders.keys()].map(async dir =>
        [dir, parseFileOrder(await readFile(dir + '.order')) ?? []] as const))
        .then(pairs => { if (!cancelled) setManual({ folders, orders: new Map(pairs) }); });
    } else if (sortMode === 'last-change' && hasGitHistory(vaultPath)) {
      const paths = [...folders.values()].flat().map(entry =>
        vaultRelativePath(vaultPath, entry.path).replace(/\/$/, ''));
      void native<Record<string, number>>({ action: 'lastChanges', dir: nativeDir(vaultPath), paths })
        .then(dates => { if (!cancelled) setChanges({ folders, dates }); })
        .catch(() => undefined);
    }
    return () => { cancelled = true; };
  }, [canReadFolders, folders, sortMode, vaultPath]);
  const tree = useMemo(() => {
    const sortedFolder = (dir: string) => {
      const entries = folders.get(dir) ?? [];
      if (sortMode === 'manual') return orderFileEntries(entries, manual?.folders === folders ? manual.orders.get(dir) ?? [] : []);
      if (sortMode === 'name') return entries;
      const dates = changes?.folders === folders ? changes.dates : undefined;
      const date = (entry: FileEntry) => {
        const path = vaultRelativePath(vaultPath, entry.path).replace(/\/$/, '');
        return (dates && Object.hasOwn(dates, path) ? dates[path] : undefined) ?? entry.mtime ?? 0;
      };
      return [...entries].sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) ||
        (sortMode === 'last-change' ? date(b) - date(a) || a.name.localeCompare(b.name) : b.name.localeCompare(a.name)));
    };
    if (navigateIntoFolders) return { entries: sortedFolder(folder) };
    const entries: FileEntry[] = [];
    const indentation = new Map<string, number>();
    const walk = (path: string, depth: number) => {
      for (const entry of sortedFolder(path)) {
        entries.push(entry);
        indentation.set(entry.path, depth);
        if (entry.isDirectory && expanded.has(directoryUri(entry.path))) walk(entry.path, depth + 1);
      }
    };
    walk(root, 0);
    return { entries, indentation };
  }, [changes, expanded, folder, folders, manual, navigateIntoFolders, root, sortMode, vaultPath]);
  const reorder = async (entry: FileEntry, delta: number) => {
    const dir = directoryUri(Paths.dirname(entry.path.replace(/\/$/, '')));
    const orderFile = dir + '.order';
    const order = parseFileOrder(await readFile(orderFile)) ?? [];
    const names = orderFileEntries(readDir(dir), order).map(item => item.name);
    const from = names.indexOf(entry.name);
    const to = from + delta;
    if (from === -1 || to < 0 || to >= names.length) return;
    names.splice(from, 1);
    names.splice(to, 0, entry.name);
    if (writeFile(orderFile, names.join('\n') + '\n')) setRevision(value => value + 1);
    else Alert.alert('Manual order', 'Could not save .order.');
  };
  const goToFolder = (path: string, folders = expanded) => {
    if (navigateIntoFolders && path !== folder) {
      latestOffset.current = 0;
      setListStart({ offset: 0, focus: false });
    }
    setLocation({ folder: path, expanded: folders });
  };
  const chooseFolder = (entry: FileEntry) => {
    const path = directoryUri(entry.path);
    if (navigateIntoFolders) {
      goToFolder(path);
      return;
    }
    const next = new Set(expanded);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    goToFolder(path, next);
  };
  const banner = useMemo(() => canReadFolders
    ? readDecorations(vaultPath)[vaultRelativePath(vaultPath, folder).replace(/\/$/, '')]?.banner
    : undefined, [canReadFolders, vaultPath, folder, revision]);
  const refresh = () => {
    setLocation(current => {
      const path = existingFolder(root, current.folder);
      return path === current.folder ? current : { ...current, folder: path };
    });
    setRevision(value => value + 1);
    onRefresh();
  };
  const pullToRefresh = async () => {
    try {
      await onPullToRefresh();
    } finally {
      refresh();
    }
  };
  const rememberPosition = () => {
    updateWorkspace({ fileDrawerPosition: {
      folder, expanded: [...expanded], offset: latestOffset.current, sort: sortMode, breadcrumbs: navigateIntoFolders,
    } });
  };
  const dismiss = () => {
    rememberPosition();
    onClose();
  };
  const showMode = (next: typeof mode) => {
    setListStart({ offset: latestOffset.current, focus: false });
    setMode(next);
  };
  const close = () => {
    if (creating) setCreating(false);
    else if (mode !== 'files') showMode('files');
    else dismiss();
  };

  useImperativeHandle(ref, () => ({ back: close }));
  const actions = fileCommands.filter(command => !tools.some(tool => tool === command));
  const run = (item: EditorCommand) => {
    dismiss();
    requestAnimationFrame(item.run);
  };
  const toolbarButton = (label: string, icon: FileDrawerTool['icon'], onPress: () => void, selected?: boolean) => (
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }} onPress={onPress}
      style={[styles.iconButton, selected && { backgroundColor: colors.accent + '22', borderRadius: metrics.controlRadius }]}>
      <Ionicons name={icon} size={19} color={selected ? colors.accent : colors.textSecondary} />
    </Pressable>
  );

  return (
    <View style={styles.stage} pointerEvents={open ? 'auto' : 'none'} accessibilityElementsHidden={!open}
      importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.scrim, shade]} />
      <Pressable accessibilityLabel="Close file drawer" style={StyleSheet.absoluteFill} onPress={close} />
      <Animated.View accessibilityViewIsModal={open} style={[styles.drawer, {
        width: drawerWidth, backgroundColor: colors.bgSecondary, borderColor: colors.border,
        borderTopRightRadius: metrics.panelRadius, borderBottomRightRadius: metrics.panelRadius,
      }, slide]}>
        <View style={[styles.toolbar, { borderBottomColor: colors.border }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator
            style={styles.tools} contentContainerStyle={styles.toolStrip}>
            {toolbarButton('Files', 'folder-outline', () => showMode('files'), mode === 'files')}
            <Pressable accessibilityRole="button" accessibilityLabel={`Switch vault, ${vaultName}`}
              accessibilityState={{ expanded: mode === 'vaults' }}
              onPress={() => showMode(mode === 'vaults' ? 'files' : 'vaults')}
              style={[styles.vaultButton, { borderRadius: metrics.controlRadius,
                backgroundColor: mode === 'vaults' ? colors.accent + '22' : colors.bgTertiary }]}>
              <Text numberOfLines={1} style={[styles.vaultName, { color: colors.textPrimary }]}>{vaultName}</Text>
              <Ionicons name="chevron-down" size={12} color={colors.textMuted} />
            </Pressable>
            {tools.map(tool => toolbarButton(tool.label, tool.icon, () => run(tool)))}
          </ScrollView>
          {actions.length > 0 && toolbarButton('File actions', 'ellipsis-horizontal',
            () => showMode(mode === 'actions' ? 'files' : 'actions'), mode === 'actions')}
          {toolbarButton(mode === 'files' ? 'Close files' : 'Back to files',
            mode === 'files' ? 'close' : 'chevron-back', close)}
        </View>
        {gitActivity && directoryUri(gitActivity.vaultPath) === root && (
          <View style={{ paddingHorizontal: 12, paddingBottom: 7 }}><GitSyncProgress activity={gitActivity} /></View>
        )}
        {mode === 'vaults' ? <VaultSwitcher visible embedded onClose={() => showMode('files')}
          onVaultChange={() => { onClose(); onVaultChange(); }} />
          : mode === 'actions' ? <FlatList data={actions} keyExtractor={(item, index) => item.label + ':' + index}
            renderItem={({ item }) => <Pressable accessibilityRole="button" style={styles.action} onPress={() => run(item)}><Text style={{ color: colors.textPrimary }}>{item.label}</Text></Pressable>} />
          : <>
            {navigateIntoFolders && folder !== root && <ScrollView ref={breadcrumbScroll} horizontal showsHorizontalScrollIndicator={false}
              accessibilityLabel="Folder path" style={{ flexGrow: 0 }} contentContainerStyle={styles.breadcrumbs}
              onContentSizeChange={() => breadcrumbScroll.current?.scrollToEnd({ animated: false })}>
              {breadcrumbs.map(({ name, path }, index) => (
                <View key={path} style={styles.breadcrumb}>
                  {index > 0 && <Ionicons name="chevron-forward" size={12} color={colors.textMuted} />}
                  {path === folder ? <Text accessibilityRole="header" numberOfLines={1}
                    style={[styles.crumbLabel, { color: colors.textPrimary, fontWeight: '700' }]}>{name}</Text>
                    : <Pressable accessibilityRole="button" onPress={() => goToFolder(path)}>
                      <Text numberOfLines={1} style={[styles.crumbLabel, { color: colors.accent }]}>{name}</Text>
                    </Pressable>}
                </View>
              ))}
            </ScrollView>}
            {banner && <Image source={{ uri: vaultFileUri(vaultPath, banner) }} resizeMode="cover"
              style={{ width: '100%', height: 80 }} />}
            {hasListing ? <NotesList key={navigateIntoFolders ? folder : root} files={tree.entries} indentation={tree.indentation} expanded={navigateIntoFolders ? undefined : expanded}
              currentDir={folder} vaultPath={vaultPath} selectedPath={notePath} editIconPath={editIconPath}
              initialOffset={listStart.offset} focusSelected={listStart.focus} onScrollOffset={value => { latestOffset.current = value; }}
              sortMode={sortMode} onSortModeChange={setSortMode} onReorder={reorder}
              isAtRoot onNavigateUp={() => {}} onFolderPress={chooseFolder}
              onFilePress={entry => { dismiss(); onOpenNote(entry.path); }} onRefresh={refresh} onPullToRefresh={pullToRefresh} />
              : <View style={styles.loading}><ActivityIndicator color={colors.textMuted} accessibilityLabel="Loading files" /></View>}
          </>}
        {mode === 'files' && <Pressable accessibilityRole="button" accessibilityLabel="Create a note or folder in the selected folder"
          onPress={() => setCreating(true)} style={[styles.create, { borderColor: colors.border }]}>
          <Ionicons name="add" size={19} color={colors.accent} />
          <Text style={{ color: colors.accent, fontWeight: '600' }}>New</Text>
        </Pressable>}
      </Animated.View>
      {creating && <CreateModal visible inline currentDir={folder} onClose={() => setCreating(false)}
        onCreated={refresh} />}
      <SyncToast message={syncMessage} />
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { ...StyleSheet.absoluteFill, alignItems: 'flex-start', overflow: 'hidden' },
  scrim: { backgroundColor: 'rgba(17,24,20,0.38)' },
  drawer: { flex: 1, alignSelf: 'flex-start', borderRightWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  toolbar: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  tools: { flex: 1, minWidth: 0 },
  toolStrip: { alignItems: 'center', paddingLeft: 4 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  vaultButton: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 4, paddingHorizontal: 7, marginHorizontal: 2 },
  vaultName: { maxWidth: 44, fontSize: 13, fontWeight: '600' },
  breadcrumbs: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10 },
  breadcrumb: { flexDirection: 'row', alignItems: 'center' },
  crumbLabel: { paddingHorizontal: 6, paddingVertical: 10, maxWidth: 180 },
  action: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  create: { minHeight: 44, paddingHorizontal: 12, borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row', alignItems: 'center', gap: 5 },
});
