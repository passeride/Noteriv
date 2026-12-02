import type { PathActivity } from "./path-history";

export interface CalendarNote {
  filePath: string;
  relativePath: string;
  mtimeMs?: number;
}

export interface CalendarGitStatus {
  isRepo: boolean;
  changedFiles: string[];
}

export function calendarDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function calendarActivityRange(days: readonly Date[]) {
  const first = days[0];
  const last = days[days.length - 1];
  const next = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
  return { fromSeconds: first.getTime() / 1000, untilSeconds: next.getTime() / 1000 };
}

export function calendarNoteName(path: string): string {
  return path.split(/[\\/]/).at(-1)!.replace(/\.(md|markdown)$/i, "");
}

export function notesUpdatedByDay(
  notes: readonly CalendarNote[],
  commits: readonly PathActivity[],
  status: CalendarGitStatus | null,
  days: readonly Date[],
): Map<string, CalendarNote[]> {
  const byDay = new Map<string, Map<string, CalendarNote>>();
  const dates = new Set(days.map(calendarDateKey));
  const normalize = (path: string) => path.replace(/\\/g, "/");
  const byPath = new Map(notes.map(note => [normalize(note.relativePath), note]));
  const add = (timestamp: number, path: string) => {
    if (!Number.isFinite(timestamp) || timestamp <= 0) return;
    const date = calendarDateKey(new Date(timestamp));
    if (!dates.has(date)) return;
    const key = normalize(path);
    const note = byPath.get(key);
    if (!note) return;
    const entries = byDay.get(date) ?? new Map();
    entries.set(key, note);
    byDay.set(date, entries);
  };

  for (const commit of commits) {
    for (const path of commit.paths) add(Number(commit.date) * 1000, path);
  }
  // Checking out a whole vault changes file timestamps. In Git vaults,
  // use those timestamps only for pending local changes.
  const changed = status?.isRepo ? new Set(status.changedFiles.map(normalize)) : null;
  for (const note of notes) {
    if (!changed || changed.has(normalize(note.relativePath))) {
      add(note.mtimeMs ?? 0, note.relativePath);
    }
  }

  return new Map([...byDay].map(([date, entries]) => [
    date, [...entries.values()].sort((a, b) => a.relativePath.localeCompare(b.relativePath)),
  ]));
}

interface DatedTask {
  dueDate: string | null;
  completed: boolean;
}

export async function readCalendarAgenda<Task extends DatedTask>(
  files: CalendarNote[],
  readFile: (path: string) => Promise<string | null>,
  extractTasks: (content: string, path: string) => Task[],
  extractDue: (content: string) => string | null,
  includeCompleted: boolean,
  isLive: () => boolean,
) {
  const daily = new Map<string, string>();
  const notes = new Map<string, Map<string, CalendarNote>>();
  const tasks = new Map<string, Task[]>();
  const dueCounts = new Map<string, number>();
  const addDue = (date: string) => dueCounts.set(date, (dueCounts.get(date) ?? 0) + 1);
  const addNote = (date: string, file: CalendarNote) => {
    const paths = notes.get(date) ?? new Map<string, CalendarNote>();
    paths.set(file.filePath, file);
    notes.set(date, paths);
  };
  // Read in small batches to keep native bridge latency down without
  // holding the entire vault's contents in memory.
  for (let offset = 0; offset < files.length && isLive(); offset += 16) {
    const batch = files.slice(offset, offset + 16);
    const contents = await Promise.all(batch.map(file => readFile(file.filePath).catch(() => null)));
    if (!isLive()) break;
    for (const [index, file] of batch.entries()) {
      const content = contents[index];
      const name = calendarNoteName(file.relativePath);
      const date = name.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
      if (date) {
        addNote(date, file);
        if (date === name) daily.set(date, file.filePath);
      }
      if (!content) continue;
      for (const task of extractTasks(content, file.filePath)) {
        if (!task.dueDate || (!includeCompleted && task.completed)) continue;
        const dueTasks = tasks.get(task.dueDate) ?? [];
        dueTasks.push(task);
        tasks.set(task.dueDate, dueTasks);
        addDue(task.dueDate);
      }
      const due = extractDue(content);
      if (due) { addNote(due, file); addDue(due); }
    }
  }
  return { daily, notes, tasks, dueCounts };
}
