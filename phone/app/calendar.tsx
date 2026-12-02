import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { useApp } from '@/context/AppContext';
import {
  buildCalendarMonth,
  generateMonthGrid,
  getWeekdayHeaders,
  formatDate,
  extractTasks,
  extractFrontmatterDue,
  type TaskItem,
} from '@/lib/calendar-utils';
import { listAllMarkdownFiles, readFile, writeFile, fileExists } from '@/lib/file-system';
import { native, nativeDir } from '@/lib/provider-sync';
import {
  calendarActivityRange, calendarNoteName, notesUpdatedByDay, readCalendarAgenda,
  type CalendarGitStatus, type CalendarNote,
} from '../../packages/git-client/calendar-activity';
import type { PathActivity } from '../../packages/git-client/path-history';
import { Directory } from 'expo-file-system';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export default function CalendarScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { vault } = useApp();

  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth());
  const vaultPath = vault?.path;
  const [selectedDate, setSelectedDate] = useState(formatDate(today));
  const [files, setFiles] = useState<CalendarNote[]>([]);
  const [gitStatus, setGitStatus] = useState<CalendarGitStatus | null>();
  const [history, setHistory] = useState<PathActivity[]>([]);
  const [agenda, setAgenda] = useState(() => ({
    daily: new Map<string, string>(),
    notes: new Map<string, Map<string, CalendarNote>>(),
    tasks: new Map<string, TaskItem[]>(),
    dueCounts: new Map<string, number>(),
  }));
  const [loading, setLoading] = useState(true);

  useFocusEffect(useCallback(() => {
    if (!vaultPath) { setLoading(false); return; }
    let live = true;
    setLoading(true);
    setGitStatus(undefined);
    setHistory([]);
    async function load(path: string) {
      const files = await listAllMarkdownFiles(path, true);
      if (!live) return;
      const data = await readCalendarAgenda(files, readFile, extractTasks, extractFrontmatterDue, false, () => live);
      if (live) {
        setFiles(files);
        setAgenda(data);
      }
    }
    if (vaultPath.startsWith('file://')) {
      void native<CalendarGitStatus>({ action: 'status', dir: nativeDir(vaultPath) })
        .then(status => { if (live) setGitStatus(status); })
        .catch(() => { if (live) setGitStatus(null); });
    } else {
      setGitStatus(null);
    }
    void load(vaultPath).catch(() => {}).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [vaultPath]));

  const visibleDays = useMemo(() => generateMonthGrid(year, month), [year, month]);
  useEffect(() => {
    if (!gitStatus?.isRepo || !vaultPath) return;
    let live = true;
    void native<PathActivity[]>({
      action: 'pathActivity', dir: nativeDir(vaultPath), ...calendarActivityRange(visibleDays),
    }).then(activity => { if (live) setHistory(activity); })
      .catch(() => { if (live) setHistory([]); });
    return () => { live = false; };
  }, [vaultPath, visibleDays, gitStatus]);

  const updated = useMemo(() => gitStatus === undefined ? new Map<string, CalendarNote[]>() : notesUpdatedByDay(files, history, gitStatus, visibleDays),
    [files, history, gitStatus, visibleDays]);
  const calData = useMemo(() => buildCalendarMonth(year, month, agenda.daily, agenda.dueCounts, new Map()),
    [year, month, agenda]);
  const placedNotes = agenda.notes.get(selectedDate);
  const selectedTasks = agenda.tasks.get(selectedDate) ?? [];
  const selectedUpdates = (updated.get(selectedDate) ?? []).filter(note => !placedNotes?.has(note.filePath));

  const prevMonth = () => {
    const previous = new Date(year, month - 1, 1);
    setYear(previous.getFullYear());
    setMonth(previous.getMonth());
    setSelectedDate(formatDate(previous));
  };

  const nextMonth = () => {
    const next = new Date(year, month + 1, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth());
    setSelectedDate(formatDate(next));
  };

  const goToToday = () => {
    setYear(today.getFullYear());
    setMonth(today.getMonth());
    setSelectedDate(formatDate(today));
  };

  const openNote = (path: string) => router.push({ pathname: '/editor', params: { path } });
  const openDailyNote = () => {
    if (!vaultPath) return;
    const existing = agenda.daily.get(selectedDate);
    if (existing) { openNote(existing); return; }
    const base = vaultPath.replace(/\/$/, '');
    const dateStr = selectedDate;
    const fileName = `${dateStr}.md`;
    let notePath = `${base}/${fileName}`;
    const dailyDir = `${base}/DailyNotes`;
    try {
      const dir = new Directory(dailyDir);
      if (dir.exists) notePath = `${dailyDir}/${fileName}`;
    } catch {}
    const [y, m, d] = dateStr.split('-').map(Number);
    const title = new Date(y, m - 1, d).toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
    });
    if (fileExists(notePath) || writeFile(notePath, `# ${title}\n\n`)) openNote(notePath);
  };

  const headers = getWeekdayHeaders(false);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bgPrimary }]}>
      <View style={[styles.header, { backgroundColor: colors.bgSecondary, borderBottomColor: colors.border }]}>
        <TouchableOpacity style={styles.headerBtn} onPress={() => router.back()}>
          <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.monthNav}>
          <TouchableOpacity onPress={prevMonth} style={styles.navBtn}>
            <Ionicons name="chevron-back" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={[styles.monthTitle, { color: colors.textPrimary }]}>
            {MONTH_NAMES[month]} {year}
          </Text>
          <TouchableOpacity onPress={nextMonth} style={styles.navBtn}>
            <Ionicons name="chevron-forward" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>
        <TouchableOpacity style={styles.headerBtn} onPress={goToToday}>
          <Ionicons name="today-outline" size={22} color={colors.accent} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.calBody}>
          <View style={styles.weekdayRow}>
            {headers.map((h) => (
              <Text key={h} style={[styles.weekday, { color: colors.textMuted }]}>{h}</Text>
            ))}
          </View>
          <View style={styles.grid}>
            {calData.days.map((day) => {
              const date = formatDate(day.date);
              const placed = agenda.notes.get(date);
              const updates = (updated.get(date) ?? []).filter(note => !placed?.has(note.filePath));
              return (
                <TouchableOpacity
                  key={date}
                  accessibilityRole="button"
                  accessibilityLabel={`${date}${updates.length ? `, ${updates.length} updated notes` : ''}`}
                  accessibilityState={{ selected: date === selectedDate }}
                  style={[
                    styles.dayCell,
                    day.isToday && { backgroundColor: colors.accent + '20' },
                    !day.isCurrentMonth && styles.dayCellOtherMonth,
                    date === selectedDate && { borderColor: colors.accent, borderWidth: 1 },
                  ]}
                  onPress={() => setSelectedDate(date)}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.dayNum,
                      { color: day.isCurrentMonth ? colors.textPrimary : colors.textMuted },
                      day.isToday && { color: colors.accent, fontWeight: '700' },
                    ]}
                  >
                    {day.dayOfMonth}
                  </Text>
                  <View style={styles.dotRow}>
                    {day.hasDailyNote && (
                      <View style={[styles.dot, { backgroundColor: colors.accent }]} />
                    )}
                    {day.taskCount > 0 && (
                      <View style={[styles.dot, { backgroundColor: colors.yellow }]} />
                    )}
                  </View>
                  {!!updates.length && (
                    <View style={styles.dayUpdates}>
                      <Text numberOfLines={1} style={[styles.updatePreview, { color: colors.textMuted }]}>
                        {calendarNoteName(updates[0].relativePath)}
                      </Text>
                      {updates.length > 1 && <Text style={[styles.updateCount, { color: colors.textMuted }]}>+{updates.length - 1}</Text>}
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={[styles.legend, { borderTopColor: colors.border }]}>
            <View style={styles.legendItem}>
              <View style={[styles.dot, { backgroundColor: colors.accent }]} />
              <Text style={[styles.legendText, { color: colors.textSecondary }]}>Daily note</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.dot, { backgroundColor: colors.yellow }]} />
              <Text style={[styles.legendText, { color: colors.textSecondary }]}>Due tasks</Text>
            </View>
          </View>

          {vaultPath && (
            <View style={[styles.dayDetails, { borderTopColor: colors.border }]}>
              <View style={styles.detailHeader}>
                <Text style={[styles.detailTitle, { color: colors.textPrimary }]}>{selectedDate}</Text>
                <TouchableOpacity accessibilityRole="button" onPress={openDailyNote}>
                  <Text style={{ color: colors.accent }}>
                    {agenda.daily.has(selectedDate) ? 'Open daily note' : 'Create daily note'}
                  </Text>
                </TouchableOpacity>
              </View>
              {!!placedNotes?.size && [...placedNotes.values()].map(note => (
                <TouchableOpacity key={note.filePath} accessibilityRole="button" onPress={() => openNote(note.filePath)} style={styles.detailRow}>
                  <Text style={{ color: colors.accent }}>{calendarNoteName(note.relativePath)}</Text>
                </TouchableOpacity>
              ))}
              {selectedTasks.map(task => (
                <TouchableOpacity key={`${task.filePath}:${task.line}`} accessibilityRole="button" onPress={() => openNote(task.filePath)} style={styles.detailRow}>
                  <Text style={{ color: colors.textPrimary }}><Text style={{ color: colors.yellow }}>○  </Text>{task.text}</Text>
                </TouchableOpacity>
              ))}
              {!!selectedUpdates.length && (
                <View style={styles.updatedSection}>
                  <Text accessibilityRole="header" style={[styles.detailTitle, { color: colors.textMuted }]}>Updated notes</Text>
                  {selectedUpdates.map(note => (
                    <TouchableOpacity key={note.filePath} accessibilityRole="button" accessibilityLabel={note.relativePath}
                      onPress={() => openNote(note.filePath)} style={styles.detailRow}>
                      <Text style={{ color: colors.textMuted }}>{calendarNoteName(note.relativePath)}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  headerBtn: { padding: 8, borderRadius: 8 },
  monthNav: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  navBtn: { padding: 6 },
  monthTitle: { fontSize: 17, fontWeight: '600', minWidth: 160, textAlign: 'center' },
  loading: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  calBody: { paddingBottom: 32 },
  weekdayRow: {
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 4,
  },
  dayCell: {
    width: '14.28%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    paddingVertical: 4,
  },
  dayUpdates: { flexDirection: 'row', maxWidth: '100%', gap: 1, paddingHorizontal: 2 },
  updatePreview: { fontSize: 9, flexShrink: 1 },
  updateCount: { fontSize: 9 },
  dayDetails: { marginHorizontal: 12, paddingTop: 10, borderTopWidth: 1 },
  detailHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 },
  detailTitle: { fontSize: 13, fontWeight: '600' },
  detailRow: { paddingVertical: 6 },
  updatedSection: { marginTop: 8 },
  dayCellOtherMonth: { opacity: 0.35 },
  dayNum: { fontSize: 15 },
  dotRow: {
    flexDirection: 'row',
    gap: 3,
    marginTop: 2,
    height: 6,
    alignItems: 'center',
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  legend: {
    flexDirection: 'row',
    gap: 20,
    paddingHorizontal: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    marginTop: 8,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendText: { fontSize: 13 },
});
