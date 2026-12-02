import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { gitProgressText, useGitSyncActivity, type GitSyncActivity } from '@/lib/git-sync-progress';
import SyncToast from './SyncToast';

export function GitSyncProgress({ activity }: { activity: GitSyncActivity }) {
  const { colors } = useTheme();
  const progress = activity.progress;
  const percentage = progress?.total
    ? Math.max(0, Math.min(100, Math.round(100 * progress.completed / progress.total)))
    : undefined;
  if (activity.message) {
    return <Text accessibilityLiveRegion="polite" style={{ color: colors.textPrimary }}>{activity.message}</Text>;
  }
  return (
    <View style={styles.progress}>
      <View style={styles.label}>
        {percentage === undefined && <ActivityIndicator size="small" color={colors.accent} />}
        <Text style={{ color: colors.textPrimary, flex: 1 }} numberOfLines={2}>{gitProgressText(progress)}</Text>
      </View>
      <View accessibilityRole="progressbar" accessibilityLabel={gitProgressText(progress)}
        accessibilityValue={percentage === undefined ? undefined : { min: 0, max: 100, now: percentage }}
        style={[styles.track, { backgroundColor: colors.border }]}>
        {percentage !== undefined && <View style={{ width: `${percentage}%`, height: '100%', backgroundColor: colors.accent }} />}
      </View>
    </View>
  );
}

function KeepScreenActive({ id }: { id: string }) {
  useKeepAwake(`noteriv-git-${id}`, { suppressDeactivateWarnings: true });
  return null;
}

export function GitSyncOverlay() {
  const { vault } = useApp();
  const { colors } = useTheme();
  const { top } = useSafeAreaInsets();
  const route = usePathname();
  const activity = useGitSyncActivity();
  if (!activity || activity.vaultPath !== vault?.path) return null;
  const shownInSettings = route === '/settings';
  return <>
    {activity.manual && !activity.message && <KeepScreenActive id={activity.id} />}
    {!shownInSettings && (activity.message
      ? <SyncToast message={activity.message} />
      : <View pointerEvents="none" style={[styles.overlay, { top, backgroundColor: colors.bgPrimary, borderColor: colors.border }]}>
          <GitSyncProgress activity={activity} />
        </View>)}
  </>;
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', zIndex: 120, left: 0, right: 0, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  progress: { gap: 6 },
  label: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  track: { height: 3, borderRadius: 2, overflow: 'hidden' },
});
