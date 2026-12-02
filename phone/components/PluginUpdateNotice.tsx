import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePathname } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { pluginEvents } from '@/lib/plugin-events';
import {
  COMMUNITY_SOURCE, fetchPluginCatalogs, findCatalogUpdates, getInstalledPlugins,
  installCommunityPlugin, loadPluginSources,
  type CatalogPlugin, type PluginCatalogs, type PluginManifest,
} from '@/lib/plugins';

type UpdateCommands = { label: string; run: () => void }[];
const PluginUpdateCommands = createContext<UpdateCommands>([]);
export const usePluginUpdateCommands = () => useContext(PluginUpdateCommands);

export function PluginUpdateProvider({ children }: { children: ReactNode }) {
  const path = useApp().vault?.path;
  const { colors, metrics } = useTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const [snapshot, setSnapshot] = useState<{ path: string; installed: PluginManifest[]; catalog?: PluginCatalogs }>();
  const [dismissedPath, setDismissedPath] = useState<string>();
  const [busyPath, setBusyPath] = useState<string>();
  const [failure, setFailure] = useState<{ path: string; message: string }>();
  const busy = !!path && busyPath === path;
  const error = failure?.path === path ? failure?.message : undefined;

  useEffect(() => {
    if (!path) return;
    const abort = new AbortController();
    let generation = 0;
    const refreshInstalled = async () => {
      const request = ++generation;
      const manifests = await getInstalledPlugins(path);
      if (!abort.signal.aborted && request === generation) {
        setSnapshot(previous => ({ path, installed: manifests, catalog: previous?.path === path ? previous.catalog : undefined }));
      }
      return manifests;
    };
    const subscription = pluginEvents.addListener('config', changed => {
      if (changed === path) void refreshInstalled().catch(() => {});
    });
    const timer = setTimeout(() => {
      void (async () => {
        const manifests = await refreshInstalled();
        if (!manifests.length || abort.signal.aborted) return;
        const sources = await loadPluginSources(path);
        if (abort.signal.aborted) return;
        const result = await fetchPluginCatalogs([COMMUNITY_SOURCE, ...sources], abort.signal);
        if (!abort.signal.aborted) {
          setSnapshot(previous => previous?.path === path ? { ...previous, catalog: result } : previous);
        }
      })().catch(() => {});
    }, 1200);
    return () => {
      clearTimeout(timer);
      abort.abort();
      subscription.remove();
    };
  }, [path]);

  const upgrade = useCallback(async (entry: CatalogPlugin) => {
    if (!path || busy) return;
    setBusyPath(path);
    setFailure(undefined);
    try {
      await installCommunityPlugin(path, entry, true);
    } catch (reason) {
      setFailure({ path, message: reason instanceof Error ? reason.message : String(reason) });
      setDismissedPath(previous => previous === path ? undefined : previous);
    } finally {
      setBusyPath(previous => previous === path ? undefined : previous);
    }
  }, [busy, path]);

  const updates = useMemo(() => snapshot?.path === path && snapshot?.catalog
    ? [...findCatalogUpdates(snapshot.installed, snapshot.catalog).values()] : [], [path, snapshot]);
  const next = updates[0];
  const commands = useMemo(() => busy ? [] : updates.map(entry => ({
    label: `Update extension · ${entry.name}`,
    run: () => void upgrade(entry),
  })), [busy, updates, upgrade]);

  return (
    <PluginUpdateCommands.Provider value={commands}>
      {children}
      {next && dismissedPath !== path && pathname !== '/plugins' && pathname !== '/setup' && (
        <View pointerEvents="box-none" style={[styles.position, { bottom: insets.bottom + 48 }]}>
          <View style={[styles.notice, {
            backgroundColor: colors.bgTertiary, borderColor: colors.border, borderRadius: metrics.panelRadius,
          }]}>
            <Text accessibilityLiveRegion="polite" style={[styles.message, { color: colors.textPrimary }]}>
              {next.name} v{next.version} available{updates.length > 1 ? ` · ${updates.length - 1} more` : ''}
              {error ? `\n${error}` : ''}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel={`Update ${next.name}`}
              disabled={busy} onPress={() => void upgrade(next)} style={styles.action}>
              <Text style={{ color: busy ? colors.textMuted : colors.accent }}>{busy ? 'Updating…' : 'Update'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Dismiss extension updates"
              onPress={() => setDismissedPath(path)} style={styles.action}>
              <Ionicons name="close" size={18} color={colors.textMuted} />
            </Pressable>
          </View>
        </View>
      )}
    </PluginUpdateCommands.Provider>
  );
}

const styles = StyleSheet.create({
  position: { position: 'absolute', left: 14, right: 14, alignItems: 'center', zIndex: 60 },
  notice: { width: '100%', maxWidth: 440, flexDirection: 'row', alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, paddingLeft: 12 },
  message: { flex: 1, paddingVertical: 8, fontSize: 13 },
  action: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
});
