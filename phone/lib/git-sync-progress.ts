import { useSyncExternalStore } from 'react';

export type NativeGitProgress = {
  phase: 'preparing' | 'saving' | 'fetching' | 'history' | 'retrying' | 'applying' | 'pushing';
  receivedBytes: number;
  completed: number;
  total: number;
};

export type GitSyncActivity = {
  id: string;
  vaultPath: string;
  manual: boolean;
  startedAt: number;
  progress?: NativeGitProgress;
  message?: string;
};

let activity: GitSyncActivity | undefined;
let sequence = 0;
let dismissTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function publish(value: GitSyncActivity | undefined) {
  activity = value;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function snapshot() { return activity; }

export function useGitSyncActivity() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function startGitSyncActivity(vaultPath: string, manual: boolean) {
  clearTimeout(dismissTimer);
  const startedAt = Date.now();
  const id = `${startedAt}-${++sequence}`;
  publish({ id, vaultPath, manual, startedAt });
  return id;
}

export function makeGitSyncVisible(path: string) {
  if (activity?.vaultPath === path && !activity.message && !activity.manual) {
    publish({ ...activity, manual: true });
  }
}

export function showGitSyncProgress(id: string, progress: NativeGitProgress) {
  if (activity?.id !== id || activity.message) return;
  const previous = activity.progress;
  if (previous?.phase === progress.phase && previous.receivedBytes === progress.receivedBytes &&
      previous.completed === progress.completed && previous.total === progress.total) return;
  publish({ ...activity, progress });
}

export function finishGitSyncActivity(id: string, message: string) {
  if (activity?.id !== id) return;
  if (!activity.manual) {
    publish(undefined);
    return;
  }
  publish({ ...activity, message });
  dismissTimer = setTimeout(() => { if (activity?.id === id) publish(undefined); }, 6500);
}

const phaseText: Record<NativeGitProgress['phase'], string> = {
  preparing: 'Connecting to Git…',
  saving: 'Saving local changes…',
  fetching: 'Downloading Git changes…',
  history: 'Downloading Git history…',
  retrying: 'Connection dropped. Retrying…',
  applying: 'Applying changes to the vault…',
  pushing: 'Uploading local changes…',
};

export function gitProgressText(progress?: NativeGitProgress) {
  const title = phaseText[progress?.phase ?? 'preparing'];
  if (!progress) return title;
  const { phase, receivedBytes, completed, total } = progress;
  const counts = total > 0 ? `${completed} / ${total} ${phase === 'applying' ? 'files' : 'objects'}` : '';
  const bytes = receivedBytes > 0
    ? receivedBytes < 1024 * 1024 ? `${Math.floor(receivedBytes / 1024)} KiB` : `${(receivedBytes / 1024 ** 2).toFixed(1)} MiB`
    : '';
  const details = [counts, bytes].filter(Boolean).join(' · ');
  return details ? `${title} ${details}` : title;
}
