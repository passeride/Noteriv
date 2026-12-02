import { useEffect, useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { getFileHistory, getHistoricalText } from '@/lib/git-history';
import type { GitCommit } from '../../packages/git-client/path-history';

export default function GitFileHistory({ vaultPath, filePath, onClose }: {
  vaultPath: string; filePath: string; onClose: () => void;
}) {
  const { colors } = useTheme();
  const [state, setState] = useState<{ entries?: GitCommit[]; error?: string }>({});
  const [selected, setSelected] = useState<GitCommit>();
  const [preview, setPreview] = useState<{ text?: string; error?: string }>({});
  useEffect(() => {
    let active = true;
    setState({});
    setSelected(undefined);
    void getFileHistory(vaultPath, filePath).then(entries => {
      if (active) setState({ entries });
    }).catch(error => {
      if (active) setState({ error: String(error) });
    });
    return () => { active = false; };
  }, [vaultPath, filePath]);
  useEffect(() => {
    let active = true;
    setPreview({});
    if (selected) {
      if (selected.exists === false) setPreview({ error: 'This commit deleted the file.' });
      else void getHistoricalText(vaultPath, filePath, selected)
        .then(text => { if (active) setPreview({ text }); })
        .catch(error => { if (active) setPreview({ error: String(error) }); });
    }
    return () => { active = false; };
  }, [selected, vaultPath, filePath]);

  return (
    <Modal visible onRequestClose={selected ? () => setSelected(undefined) : onClose} animationType="slide">
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bgPrimary, paddingHorizontal: 16 }}>
        <Pressable accessibilityRole="button" onPress={selected ? () => setSelected(undefined) : onClose} style={{ paddingVertical: 12 }}>
          <Text style={{ color: colors.accent }}>{selected ? 'Back to commits' : 'Close Git history'}</Text>
        </Pressable>
        <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: 20, fontWeight: '600' }}>Git file history</Text>
        <Text style={{ color: colors.textSecondary, marginVertical: 8 }}>{selected?.path ?? filePath.split('/').pop()}</Text>
        {selected ? <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24 }}>
          <Text style={{ color: colors.textPrimary, fontWeight: '600', marginBottom: 8 }}>{selected.message}</Text>
          <Text style={{ color: colors.textSecondary, marginBottom: 16 }}>{selected.author} · {new Date(Number(selected.date) * 1000).toLocaleString()} · {selected.hash.slice(0, 8)}</Text>
          <Text selectable style={{ color: colors.textPrimary, fontFamily: 'monospace' }}>{preview.error ?? preview.text ?? 'Loading version…'}</Text>
        </ScrollView> : <FlatList data={state.entries ?? []} keyExtractor={entry => entry.hash}
          ListEmptyComponent={<Text style={{ color: colors.textSecondary, paddingVertical: 12 }}>
            {state.error ?? (state.entries ? 'No commits for this file.' : 'Loading commits…')}
          </Text>}
          renderItem={({ item }) => <Pressable accessibilityRole="button" onPress={() => setSelected(item)}
            style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ color: colors.textPrimary }}>{item.message || '(no message)'}</Text>
            <Text style={{ color: colors.textSecondary }}>
              {item.author} · {new Date(Number(item.date) * 1000).toLocaleString()} · {item.hash.slice(0, 8)}
            </Text>
            {item.exists === false && <Text style={{ color: colors.textSecondary }}>Deleted in this commit</Text>}
          </Pressable>} />}
      </SafeAreaView>
    </Modal>
  );
}
