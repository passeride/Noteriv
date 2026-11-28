import { useEffect, useState } from 'react';
import { Alert, FlatList, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { getDeletedFiles, recoverDeletedFile } from '@/lib/git-history';
import type { DeletedGitFile, DeletedGitFiles } from '../../packages/git-client/path-history';

export default function GitRecovery({ vaultPath, onClose, onRestored }: {
  vaultPath: string; onClose: () => void; onRestored: () => void;
}) {
  const { colors } = useTheme();
  const [result, setResult] = useState<DeletedGitFiles>();
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    let live = true;
    setResult(undefined);
    setError('');
    void getDeletedFiles(vaultPath)
      .then(value => { if (live) setResult(value); })
      .catch(e => { if (live) setError(String(e)); });
    return () => { live = false; };
  }, [vaultPath, generation]);

  function recover(item: DeletedGitFile) {
    Alert.alert('Recover file?', item.path + ' will be restored at its original path. Existing files are never overwritten.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Recover', onPress: () => {
        setBusy(true);
        setError('');
        void recoverDeletedFile(vaultPath, item.path, item.revision)
          .then(() => {
            setResult(previous => previous && { ...previous, files: previous.files.filter(file => file.path !== item.path) });
            onRestored();
          })
          .catch(e => setError(String(e)))
          .finally(() => setBusy(false));
      } },
    ]);
  }

  return <Modal visible animationType="slide" onRequestClose={onClose}>
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bgPrimary, paddingHorizontal: 16 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 12 }}>
        <Pressable accessibilityRole="button" onPress={onClose}><Text style={{ color: colors.accent }}>Close</Text></Pressable>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => setGeneration(n => n + 1)}><Text style={{ color: colors.accent }}>Refresh</Text></Pressable>
      </View>
      <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: 20, fontWeight: '600' }}>Recover deleted files</Text>
      <TextInput accessibilityLabel="Search deleted files" value={query} onChangeText={setQuery} placeholder="Search deleted files…" placeholderTextColor={colors.textMuted}
        style={{ color: colors.textPrimary, borderColor: colors.border, borderWidth: 1, borderRadius: 8, padding: 10, marginVertical: 12 }} />
      {!!error && <Text accessibilityRole="alert" style={{ color: colors.red }}>{error}</Text>}
      {result?.truncated && <Text style={{ color: colors.textSecondary }}>History scan limit reached; results may be incomplete.</Text>}
      <FlatList data={result?.files.filter(item => item.path.toLowerCase().includes(query.toLowerCase())) ?? []}
        keyExtractor={item => item.path}
        ListEmptyComponent={<Text style={{ color: colors.textSecondary, paddingVertical: 12 }}>{!result && !error ? 'Scanning local Git history…' : result ? 'No matching recoverable files.' : ''}</Text>}
        renderItem={({ item }) => <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 12, borderBottomColor: colors.border, borderBottomWidth: 1 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>{item.path}</Text>
            <Text style={{ color: colors.textSecondary }}>{item.deletedAt ? new Date(Number(item.deletedAt) * 1000).toLocaleString() : 'Missing locally'} · {item.revision.slice(0, 8)} · {Math.ceil(item.size / 1024)} KiB</Text>
            <Text style={{ color: colors.textSecondary }}>{item.message}</Text>
          </View>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => recover(item)} style={{ padding: 8, opacity: busy ? .5 : 1 }}>
            <Text style={{ color: colors.accent, fontWeight: '600' }}>Recover</Text>
          </Pressable>
        </View>} />
      <Text style={{ color: colors.textSecondary, paddingVertical: 8 }}>Local Git history · original file bytes · no automatic commit or overwrite</Text>
    </SafeAreaView>
  </Modal>;
}
