"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  calendarActivityRange, calendarNoteName, notesUpdatedByDay, readCalendarAgenda,
  type CalendarGitStatus, type CalendarNote,
} from "../../../packages/git-client/calendar-activity";
import type { PathActivity } from "../../../packages/git-client/path-history";
import {
  formatDate,
  buildCalendarMonth,
  generateMonthGrid,
  getWeekdayHeaders,
  extractTasks,
  extractFrontmatterDue,
  type CalendarDay,
  type TaskItem,
} from "@/lib/calendar-utils";

interface CalendarViewProps {
  vaultPath: string;
  onFileSelect: (filePath: string) => void;
  onCreateDailyNote: (date: string) => void;
  onClose: () => void;
}

export default function CalendarView({ vaultPath, onFileSelect, onCreateDailyNote, onClose }: CalendarViewProps) {
  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth());
  const [selectedDate, setSelectedDate] = useState<string>(formatDate(today));
  const [files, setFiles] = useState<CalendarNote[]>([]);
  const [gitStatus, setGitStatus] = useState<CalendarGitStatus | null>();
  const [history, setHistory] = useState<PathActivity[]>([]);
  const [agenda, setAgenda] = useState(() => ({
    daily: new Map<string, string>(),
    tasks: new Map<string, TaskItem[]>(),
    notes: new Map<string, Map<string, CalendarNote>>(),
    dueCounts: new Map<string, number>(),
  }));

  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    let live = true;
    void api.gitNative<CalendarGitStatus>({ action: "status", dir: vaultPath })
      .then(status => { if (live) setGitStatus(status); })
      .catch(() => { if (live) setGitStatus(null); });
    async function scan() {
      const notesInVault = await api.getFileStats(vaultPath);
      if (!live) return;
      const data = await readCalendarAgenda(notesInVault, api.readFile, extractTasks, extractFrontmatterDue, true, () => live);
      if (live) {
        setFiles(notesInVault);
        setAgenda(data);
      }
    }
    void scan().catch(() => {});
    return () => { live = false; };
  }, [vaultPath]);

  const visibleDays = useMemo(() => generateMonthGrid(year, month), [year, month]);
  useEffect(() => {
    if (!gitStatus?.isRepo || !window.electronAPI) return;
    let live = true;
    void window.electronAPI.gitNative<PathActivity[]>({
      action: "pathActivity", dir: vaultPath, ...calendarActivityRange(visibleDays),
    }).then(activity => { if (live) setHistory(activity); })
      .catch(() => { if (live) setHistory([]); });
    return () => { live = false; };
  }, [vaultPath, visibleDays, gitStatus]);

  const updated = useMemo(
    () => gitStatus === undefined ? new Map<string, CalendarNote[]>() : notesUpdatedByDay(files, history, gitStatus, visibleDays),
    [files, history, gitStatus, visibleDays],
  );
  const calendarData = useMemo(
    () => buildCalendarMonth(year, month, agenda.daily, agenda.dueCounts, new Map()),
    [year, month, agenda],
  );
  const dayTasks = agenda.tasks.get(selectedDate) ?? [];
  const dayNotes = agenda.notes.get(selectedDate);
  const dayUpdates = (updated.get(selectedDate) ?? []).filter(note => !dayNotes?.has(note.filePath));

  const weekdays = useMemo(() => getWeekdayHeaders(), []);

  const handlePrevMonth = useCallback(() => {
    const previous = new Date(year, month - 1, 1);
    setYear(previous.getFullYear());
    setMonth(previous.getMonth());
    setSelectedDate(formatDate(previous));
  }, [year, month]);

  const handleNextMonth = useCallback(() => {
    const next = new Date(year, month + 1, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth());
    setSelectedDate(formatDate(next));
  }, [year, month]);

  const handleToday = useCallback(() => {
    const now = new Date();
    setYear(now.getFullYear());
    setMonth(now.getMonth());
    setSelectedDate(formatDate(now));
  }, []);

  const handleDayClick = useCallback((day: CalendarDay) => {
    setSelectedDate(formatDate(day.date));
  }, []);

  const handleDayDoubleClick = useCallback((day: CalendarDay) => {
    if (day.dailyNotePath) {
      onFileSelect(day.dailyNotePath);
      onClose();
    } else {
      onCreateDailyNote(formatDate(day.date));
      onClose();
    }
  }, [onFileSelect, onCreateDailyNote, onClose]);

  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  return (
    <div style={{
      position: "fixed",
      inset: 0,
      zIndex: 90,
      background: "rgba(0,0,0,0.6)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
    }} onClick={onClose}>
      <div style={{
        background: "#1e1e2e",
        borderRadius: 12,
        border: "1px solid #313244",
        width: 720,
        maxHeight: "80vh",
        display: "flex",
        overflow: "hidden",
      }} onClick={(e) => e.stopPropagation()}>
        {/* Calendar grid */}
        <div style={{ flex: 1, padding: 20 }}>
          {/* Header */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
            <button onClick={handlePrevMonth} style={navBtnStyle}>&lt;</button>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ color: "#cdd6f4", fontSize: 18, fontWeight: 600 }}>
                {monthNames[month]} {year}
              </span>
              <button onClick={handleToday} style={{
                padding: "2px 8px", borderRadius: 4, border: "1px solid #45475a",
                background: "transparent", color: "#89b4fa", fontSize: 11, cursor: "pointer",
              }}>Today</button>
            </div>
            <button onClick={handleNextMonth} style={navBtnStyle}>&gt;</button>
          </div>

          {/* Weekday headers */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 2, marginBottom: 4 }}>
            {weekdays.map((d) => (
              <div key={d} style={{ textAlign: "center", fontSize: 11, color: "#a6adc8", padding: 4, fontWeight: 600 }}>{d}</div>
            ))}
          </div>

          {/* Day grid */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 2 }}>
            {calendarData.days.map((day, i) => {
              const dateStr = formatDate(day.date);
              const isSelected = dateStr === selectedDate;
              const placed = agenda.notes.get(dateStr);
              const updates = (updated.get(dateStr) ?? []).filter(note => !placed?.has(note.filePath));
              return (
                <button
                  key={i}
                  aria-label={`${dateStr}${updates.length ? `, ${updates.length} updated notes` : ""}`}
                  onClick={() => handleDayClick(day)}
                  onDoubleClick={() => handleDayDoubleClick(day)}
                  style={{
                    aspectRatio: "1",
                    border: "none",
                    borderRadius: 6,
                    background: isSelected ? "#45475a" : day.isToday ? "#313244" : "transparent",
                    color: !day.isCurrentMonth ? "#585b70" : day.isToday ? "#89b4fa" : "#cdd6f4",
                    fontSize: 13,
                    fontWeight: day.isToday ? 700 : 400,
                    cursor: "pointer",
                    position: "relative",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 2,
                    outline: isSelected ? "2px solid #89b4fa" : "none",
                    outlineOffset: -2,
                  }}
                >
                  {day.dayOfMonth}
                  <div style={{ display: "flex", gap: 2 }}>
                    {day.hasDailyNote && <span style={{ width: 4, height: 4, borderRadius: "50%", background: "#89b4fa" }} />}
                    {day.taskCount > 0 && <span style={{ width: 4, height: 4, borderRadius: "50%", background: "#a6e3a1" }} />}
                  </div>
                  {updates.length > 0 && (
                    <span style={{ display: "flex", gap: 2, maxWidth: "100%", color: "#a6adc8", fontSize: 9 }}>
                      <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {calendarNoteName(updates[0].relativePath)}
                      </span>
                      {updates.length > 1 && <span>+{updates.length - 1}</span>}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Legend */}
          <div style={{ display: "flex", gap: 16, marginTop: 12, fontSize: 11, color: "#a6adc8" }}>
            <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#89b4fa" }} /> Daily note
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#a6e3a1" }} /> Due tasks
            </span>
          </div>
        </div>

        {/* Day detail sidebar */}
        <div style={{
          width: 240,
          borderLeft: "1px solid #313244",
          padding: 16,
          overflowY: "auto",
          background: "#181825",
        }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: "#cdd6f4", marginBottom: 12 }}>
            {selectedDate}
          </div>

          {dayNotes && dayNotes.size > 0 && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 11, color: "#a6adc8", marginBottom: 6, fontWeight: 600 }}>Notes</div>
              {[...dayNotes.values()].map((note) => (
                <button
                  key={note.filePath}
                  onClick={() => { onFileSelect(note.filePath); onClose(); }}
                  style={{
                    display: "block",
                    width: "100%",
                    textAlign: "left",
                    padding: "4px 8px",
                    border: "none",
                    borderRadius: 4,
                    background: "transparent",
                    color: "#89b4fa",
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  {calendarNoteName(note.relativePath)}
                </button>
              ))}
            </div>
          )}

          {dayTasks.length > 0 && (
            <div>
              <div style={{ fontSize: 11, color: "#a6adc8", marginBottom: 6, fontWeight: 600 }}>Tasks Due</div>
              {dayTasks.map((t, i) => (
                <div key={i} style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 6,
                  padding: "4px 0",
                  fontSize: 12,
                  color: t.completed ? "#585b70" : "#cdd6f4",
                  textDecoration: t.completed ? "line-through" : "none",
                }}>
                  <span style={{ color: t.completed ? "#a6e3a1" : "#f9e2af" }}>
                    {t.completed ? "\u2713" : "\u25CB"}
                  </span>
                  <span>{t.text}</span>
                </div>
              ))}
            </div>
          )}

          {dayUpdates.length > 0 && (
            <section aria-label="Updated notes" style={{ marginTop: 12, color: "#a6adc8" }}>
              <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 4 }}>Updated notes</div>
              {dayUpdates.map(note => (
                <button
                  key={note.filePath}
                  title={note.relativePath}
                  onClick={() => { onFileSelect(note.filePath); onClose(); }}
                  style={{ display: "block", textAlign: "left", width: "100%", padding: "4px 8px",
                    border: 0, background: "transparent", color: "inherit", fontSize: 11,
                    cursor: "pointer", overflowWrap: "anywhere" }}
                >
                  {calendarNoteName(note.relativePath)}
                </button>
              ))}
            </section>
          )}

          {!agenda.daily.has(selectedDate) && (
            <div style={{ fontSize: 12, color: "#585b70", marginTop: 8 }}>
              {!dayNotes?.size && !dayTasks.length && !dayUpdates.length && "No notes or tasks for this day."}
              <button
                onClick={() => { onCreateDailyNote(selectedDate); onClose(); }}
                style={{
                  display: "block",
                  marginTop: 8,
                  padding: "4px 0",
                  border: "none",
                  background: "transparent",
                  color: "#89b4fa",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                Create daily note
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const navBtnStyle: React.CSSProperties = {
  width: 32,
  height: 32,
  border: "1px solid #45475a",
  borderRadius: 6,
  background: "transparent",
  color: "#cdd6f4",
  fontSize: 14,
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};
