import { Ionicons } from '@expo/vector-icons';
import { File } from 'expo-file-system';
import { getContentUriAsync } from 'expo-file-system/legacy';
import { Image } from 'expo-image';
import { startActivityAsync } from 'expo-intent-launcher';
import { useFocusEffect, useRouter } from 'expo-router';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { useCallback, useRef, useState } from 'react';
import { Alert, BackHandler, Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GestureDetector, useCompetingGestures, useExclusiveGestures, useSimultaneousGestures } from 'react-native-gesture-handler';
import Animated, { useSharedValue } from 'react-native-reanimated';
import FileDrawer, { type FileDrawerHandle } from '@/components/FileDrawer';
import { useFileDrawerMotion } from '@/components/useFileDrawerMotion';
import SyncToast from '@/components/SyncToast';
import SyncStatusSheet from '@/components/SyncStatusSheet';
import QuickLauncher, { type LauncherMode } from '@/components/QuickLauncher';
import { useCommandPull } from '@/components/CommandPull';
import { useFileSwipes } from '@/components/useFileSwipes';
import { useImageZoom } from '@/components/useImageZoom';
import { AudioPreview, VideoPreview } from '@/components/MediaPreview';
import { MobilePluginBlock, usePluginRenderers } from '@/components/MobilePluginHost';
import PdfPreview from '@/components/PdfPreview';
import GitFileHistory from '@/components/GitFileHistory';
import { hasGitHistory } from '@/lib/git-history';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import type { FilePreviewKind } from '@/lib/file-preview';
import { readDir } from '@/lib/file-system';
import { useFileNavigation } from '@/lib/use-file-navigation';
import { useFilePanelActions } from '@/lib/use-file-panel-actions';
import { vaultFileUri, vaultRelativePath } from '@/lib/sync-state';

export default function AttachmentPreview({ path, kind }: { path: string; kind: FilePreviewKind }) {
  const router = useRouter();
  const { open, back, forward } = useFileNavigation();
  const { vault, settings, refreshFiles } = useApp();
  const { colors } = useTheme();
  const renderer = usePluginRenderers().cad;
  const [failed, setFailed] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [overlay, setOverlay] = useState<'drawer' | LauncherMode | null>(null);
  const openDrawer = useCallback(() => setOverlay('drawer'), []);
  const drawer = useFileDrawerMotion(overlay === 'drawer', openDrawer);
  const drawerRef = useRef<FileDrawerHandle>(null);
  const openCommands = () => setOverlay('commands');
  const openSearch = () => setOverlay('files');
  const openFile = (nextPath: string) => { if (nextPath !== path) open({ path: nextPath }); };
  const {
    commands: fileCommands, tools: drawerTools, syncVault, syncBusy, syncMessage, syncStatusVisible, closeSyncStatus, openSyncSettings,
  } = useFilePanelActions({ openFile, openSearch });
  const closeOverlay = useCallback(() => { Keyboard.dismiss(); setOverlay(null); }, []);
  const handleBack = useCallback(() => {
    if (drawerRef.current) { drawerRef.current.back(); return; }
    if (overlay) { closeOverlay(); return; }
    if (!back()) router.replace('/');
  }, [back, closeOverlay, overlay, router]);
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { handleBack(); return true; });
    return () => subscription.remove();
  }, [handleBack]));
  const onError = useCallback(() => setFailed(true), []);
  const vaultPath = vault?.path;
  const prefix = vaultPath?.endsWith('/') ? vaultPath : vaultPath && vaultPath + '/';
  const relativePath = vaultPath && prefix && path.startsWith(prefix) ? vaultRelativePath(vaultPath, path) : null;
  const parts = relativePath?.split('/');
  const inVault = !!parts && parts.every(part => part && part !== '.' && part !== '..' && !/[\\\x00-\x1f\x7f]/.test(part));
  const uri = inVault && vaultPath && relativePath ? vaultFileUri(vaultPath, relativePath) : null;
  const name = parts?.at(-1) || 'Attachment';
  const canShowHistory = !!uri && !!vaultPath && hasGitHistory(vaultPath);

  const next = () => {
    const siblings = readDir(path.slice(0, path.lastIndexOf('/') + 1)).filter(entry => !entry.isDirectory);
    const index = siblings.findIndex(entry => entry.path === path);
    forward(index >= 0 ? siblings[index + 1]?.path : undefined);
  };
  const enabled = !!vault && !overlay;
  const nativePdf = kind === 'pdf' && !!uri && !failed && Platform.OS !== 'web';
  const interactive = kind === 'cad' || kind === 'video';
  const bodySwipe = useFileSwipes(enabled && !nativePdf, drawer, openCommands, next, interactive);
  const headerSwipe = useFileSwipes(enabled, drawer, openCommands, next);
  const scroll = useSharedValue(0);
  const { gesture: headerPull } = useCommandPull(enabled ? openCommands : undefined, scroll);
  const { gesture: bodyPull } = useCommandPull(enabled && !interactive && !nativePdf ? openCommands : undefined, scroll);
  const headerGestures = useExclusiveGestures(headerSwipe, headerPull);
  const bodyGestures = useExclusiveGestures(bodySwipe, bodyPull);
  const imageZoom = useImageZoom(enabled && kind === 'image' && !!uri && !failed);
  const imageNavigation = useCompetingGestures(imageZoom.pan, bodyGestures);
  const imageGestures = useSimultaneousGestures(imageZoom.pinch, imageNavigation);

  async function openExternally() {
    if (!uri) return;
    try {
      const mimeType = new File(uri).type || undefined;
      if (Platform.OS === 'android') {
        // Grant the receiving app read access to this one vault file.
        try {
          const data = await getContentUriAsync(uri);
          await startActivityAsync('android.intent.action.VIEW', { data, type: mimeType ?? 'application/octet-stream', flags: 1 });
          return;
        } catch {
          // Offer the system share sheet if no app handles the MIME type.
        }
      }
      if (!await isAvailableAsync()) throw new Error('Unavailable');
      await shareAsync(uri, { mimeType, dialogTitle: 'Open with' });
    } catch {
      Alert.alert('Could not open this attachment', 'An app that supports this file type may be needed.');
    }
  }

  const message = (text: string) => <Text style={[styles.body, { color: colors.textSecondary }]}>{text}</Text>;
  let preview;
  if (!uri || !vaultPath || !relativePath) {
    preview = message('This attachment is outside the active vault.');
  } else if (failed) {
    preview = message('Could not preview this file. Try Open with.');
  } else {
    switch (kind) {
      case 'image':
        preview = (
          <Animated.View style={[styles.image, imageZoom.style]}>
            <Image accessibilityLabel={name} style={styles.image} source={{ uri }}
              contentFit="contain" autoplay onLoad={imageZoom.onLoad} onError={onError} />
          </Animated.View>
        );
        break;
      case 'pdf':
        preview = <PdfPreview uri={uri} onError={onError} />;
        break;
      case 'audio':
        preview = <AudioPreview uri={uri} onError={onError} />;
        break;
      case 'video':
        preview = <VideoPreview uri={uri} onError={onError} />;
        break;
      case 'cad':
        preview = renderer ? (
          <MobilePluginBlock renderer={renderer} vaultPath={vaultPath}
            block={{ code: relativePath, language: 'cad', sourcePath: null, color: colors.bgPrimary, layout: 'viewport' }} />
        ) : message('Install and enable CAD Viewer in Plugins to open this 3D model.');
        break;
      case 'external':
        preview = message('Use Open with to open this attachment in another app.');
        break;
    }
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bgPrimary }]}>
      <View style={styles.screen}>
        <View style={styles.screen} accessibilityElementsHidden={overlay === 'drawer'}
          importantForAccessibility={overlay === 'drawer' ? 'no-hide-descendants' : 'auto'}>
          {vaultPath && showHistory && <GitFileHistory vaultPath={vaultPath} filePath={path}
            onClose={() => setShowHistory(false)} />}
          <GestureDetector gesture={headerGestures}>
            <View style={[styles.header, { backgroundColor: colors.bgSecondary, borderBottomColor: colors.border }]}>
              <Pressable accessibilityRole="button" accessibilityLabel="Back" style={styles.iconButton}
                onPress={handleBack}>
                <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
              </Pressable>
              {vault && <Pressable accessibilityRole="button" accessibilityLabel="Browse files" style={styles.iconButton}
                onPress={openDrawer}>
                <Ionicons name="folder-outline" size={21} color={colors.textPrimary} />
              </Pressable>}
              <Text numberOfLines={1} style={[styles.title, { color: colors.textPrimary }]}>{name}</Text>
              {uri && <Pressable accessibilityRole="button" accessibilityLabel="Open with" style={styles.iconButton}
                onPress={() => void openExternally()}>
                <Ionicons name="open-outline" size={22} color={colors.textPrimary} />
              </Pressable>}
            </View>
          </GestureDetector>
          {nativePdf ? (
            // The native PDF view needs to own pinch and drag. File swipes remain available in the header.
            <View style={styles.screen}>{preview}</View>
          ) : (
            <GestureDetector gesture={kind === 'image' ? imageGestures : bodyGestures}>
              <View style={kind === 'image' ? styles.imageViewport : styles.screen}
                onLayout={kind === 'image' ? imageZoom.onLayout : undefined}>{preview}</View>
            </GestureDetector>
          )}
        </View>
        {vault && drawer.visible && <FileDrawer ref={overlay === 'drawer' ? drawerRef : undefined}
          open={overlay === 'drawer'} motion={drawer} tools={drawerTools} key={vault.id} vaultPath={vault.path} vaultName={vault.name} notePath={path}
          fileCommands={fileCommands} onVaultChange={() => router.dismissTo('/')} onRefresh={refreshFiles}
          onPullToRefresh={syncVault} syncMessage={syncMessage} navigateIntoFolders={settings.fileDrawerBreadcrumbs}
          opening={settings.fileDrawerOpening} onClose={closeOverlay}
          onOpenNote={openFile} />}
        {vault && (overlay === 'commands' || overlay === 'files') &&
          <QuickLauncher mode={overlay} onModeChange={setOverlay} vaultPath={vault.path}
            onClose={closeOverlay} onFileSelect={openFile}
            commands={[
              { label: 'Browse files', run: openDrawer },
              ...(uri ? [{ label: 'Open with', run: () => void openExternally() }] : []),
              ...(canShowHistory ? [{ label: 'Git: File history', run: () => setShowHistory(true) }] : []),
              ...fileCommands,
            ]} />}
        {!drawer.visible && !syncStatusVisible && <SyncToast message={syncMessage} />}
        {vault?.gitRemote && syncStatusVisible && (
          <SyncStatusSheet vaultPath={vault.path} busy={syncBusy} syncMessage={syncMessage} onSync={() => void syncVault()}
            onClose={closeSyncStatus} onSettings={openSyncSettings} />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { minHeight: 48, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  iconButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontWeight: '600', fontSize: 16, paddingRight: 12 },
  imageViewport: { flex: 1, overflow: 'hidden' },
  image: { flex: 1, width: '100%' },
  body: { padding: 16 },
});
