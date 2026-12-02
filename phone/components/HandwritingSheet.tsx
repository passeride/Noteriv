import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useTheme } from '@/context/ThemeContext';
import { AndroidInkPad, androidInk, type InkPadHandle, type PenMode } from '@/lib/android-ink';
import { HANDWRITING_LANGUAGES, type HandwritingLanguage } from '@/lib/handwriting';

type Props = {
  language: HandwritingLanguage;
  useBooxPen: boolean;
  precedingText: string;
  replacesSelection: boolean;
  onClose(): void;
  onInsert(text: string): boolean;
};

export default function HandwritingSheet({
  language, useBooxPen, precedingText, replacesSelection, onClose, onInsert,
}: Props) {
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const dockHeight = height < 600 ? "62%" : "50%";
  const pad = useRef<InkPadHandle>(null);
  const [count, setCount] = useState(0);
  const [useRawPen, setUseRawPen] = useState(useBooxPen);
  const [penMode, setPenMode] = useState<PenMode>(useBooxPen ? 'waiting' : 'android');
  const modeLabel = {
    waiting: 'BOOX pen · waiting for a stroke',
    boox: 'BOOX low-latency pen',
    fallback: 'Android pen · BOOX input unavailable',
    android: 'Android pen',
  }[penMode];
  const [busy, setBusy] = useState<'recognizing' | 'downloading'>();
  const [message, setMessage] = useState('');
  const [choices, setChoices] = useState<string[]>([]);
  const [result, setResult] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const label = HANDWRITING_LANGUAGES.find(item => item.value === language)?.label ?? language;

  const recognize = async () => {
    const canvas = pad.current;
    if (!canvas || !androidInk || busy) return;
    setMessage('');
    setBusy('recognizing');
    try {
      // A failed status lookup must not prevent ML Kit from trying the
      // idempotent download. This also checks the actual model on first use.
      const isReady = await androidInk.isModelDownloaded(language).catch(() => false);
      if (!isReady) {
        setBusy('downloading');
        await androidInk.downloadModel(language);
        setBusy('recognizing');
      }
      if (pad.current !== canvas) return;
      const candidates = await canvas.recognize(language, precedingText);
      if (pad.current !== canvas) return;
      if (candidates.length) {
        setChoices(candidates);
        setResult(candidates[0]);
        setReviewing(true);
      } else {
        setMessage('No text recognized. Try writing a word or a short line.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(undefined);
    }
  };

  const editInk = (action: 'clear' | 'undo') => {
    void pad.current?.[action]().catch(error => setMessage(String(error)));
    setMessage('');
  };

  if (!AndroidInkPad) return null;

  return (
    <View style={[styles.screen, { height: dockHeight, backgroundColor: colors.bgPrimary, borderColor: colors.border }]}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>Handwriting</Text>
        <InkButton title="Close" onPress={onClose} />
      </View>
      <View style={styles.status}>
        <Text numberOfLines={1} accessibilityLiveRegion="polite" style={[styles.mode, { color: colors.textSecondary }]}>
          {reviewing ? 'Review recognized text' : `${label} · ${modeLabel}`}
        </Text>
        {!reviewing && useBooxPen && <InkButton title={useRawPen ? 'Use Android pen' : 'Try BOOX pen'}
          disabled={!!busy} onPress={() => setUseRawPen(value => !value)} />}
      </View>
      <View style={[styles.body, { borderColor: colors.border }]}>
        <AndroidInkPad ref={pad} style={StyleSheet.absoluteFill} useBooxPen={useRawPen}
          onPenMode={({ nativeEvent }) => setPenMode(nativeEvent.mode)}
          accessibilityLabel="Handwriting area" importantForAccessibility={reviewing ? 'no-hide-descendants' : 'yes'}
          inputEnabled={!busy && !reviewing}
          onStrokeCount={({ nativeEvent }) => setCount(nativeEvent.count)} />
        {reviewing && (
          <View style={[StyleSheet.absoluteFill, styles.review, { backgroundColor: colors.bgSecondary }]}>
            {choices.length > 1 && (
              <ScrollView horizontal style={styles.suggestions} contentContainerStyle={styles.suggestionRow}
                keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false}>
                {choices.map((choice, index) => (
                  <Pressable key={choice} accessibilityRole="button" accessibilityLabel={`Suggestion ${index + 1}: ${choice}`}
                    accessibilityState={{ selected: result === choice }}
                    onPress={() => setResult(choice)}
                    style={[styles.button, styles.candidate, { borderColor: result === choice ? colors.accent : colors.border }]}>
                    <Text numberOfLines={1} style={{ color: colors.textPrimary }}>{choice}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
            <TextInput multiline value={result} onChangeText={setResult} accessibilityLabel="Recognized text"
              style={[styles.result, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.bgPrimary }]} />
          </View>
        )}
      </View>
      {busy && (
        <View style={styles.buttons} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.accent} />
          <Text style={{ color: colors.textSecondary }}>
            {busy === 'downloading' ? `Downloading the ${label} model…` : 'Recognizing handwriting…'}
          </Text>
        </View>
      )}
      {!!message && <Text numberOfLines={2} accessibilityLiveRegion="polite" style={{ color: colors.textPrimary }}>{message}</Text>}
      <View style={styles.buttons}>
        {reviewing ? <>
          <InkButton title="Back to ink" onPress={() => { setReviewing(false); setMessage(''); }} />
          <InkButton title={replacesSelection ? 'Replace selection' : 'Insert into note'} primary disabled={!result.trim()}
            onPress={() => {
              if (!onInsert(result)) setMessage('The note changed while you were writing. Copy the text above before closing.');
            }} />
        </> : <>
          <InkButton title="Undo stroke" onPress={() => editInk('undo')} disabled={!count || !!busy} />
          <InkButton title="Clear ink" onPress={() => editInk('clear')} disabled={!count || !!busy} />
          <InkButton title="Recognize" onPress={recognize} disabled={!count || !!busy} primary />
        </>}
      </View>
    </View>
  );
}

function InkButton({ title, onPress, disabled = false, primary = false }: {
  title: string;
  onPress(): void;
  disabled?: boolean;
  primary?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
      onPress={onPress} style={[styles.button, {
        borderColor: colors.border, backgroundColor: primary ? colors.accent : colors.bgSecondary,
        opacity: disabled ? 0.45 : 1,
      }]}>
      <Text style={{ color: primary ? colors.bgPrimary : colors.textPrimary }}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flexShrink: 0, gap: 4, paddingHorizontal: 10, paddingBottom: 6, borderTopWidth: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '600' },
  body: { flex: 1, minHeight: 44, borderWidth: 1, backgroundColor: 'white' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mode: { flex: 1, fontSize: 12 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  button: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderRadius: 8 },
  review: { padding: 10, gap: 8 },
  suggestions: { flexGrow: 0 },
  suggestionRow: { gap: 8, alignItems: 'center' },
  candidate: { maxWidth: 240 },
  result: { flex: 1, minHeight: 30, borderWidth: 1, padding: 10, textAlignVertical: 'top', fontSize: 18 },
});
