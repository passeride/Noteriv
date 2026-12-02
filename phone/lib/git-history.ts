import { native, nativeDir } from '@/lib/provider-sync';
import { dirExists, fileExists } from '@/lib/file-system';
import { vaultFileUri, vaultRelativePath } from '@/lib/sync-state';
import type { GitCommit, PathActivity, DeletedGitFiles } from '../../packages/git-client/path-history';

export function hasGitHistory(vault: string): boolean {
  const git = vaultFileUri(vault, '.git');
  return dirExists(git) || fileExists(git);
}

export function getFileHistory(vault: string, file: string): Promise<GitCommit[]> {
  return native({ action: 'fileHistory', dir: nativeDir(vault), path: vaultRelativePath(vault, file) });
}

export function getPathActivity(vault: string, folder = ''): Promise<PathActivity[]> {
  return native({ action: 'pathActivity', dir: nativeDir(vault), path: folder });
}

export function getDeletedFiles(vault: string): Promise<DeletedGitFiles> {
  return native({ action: 'deletedFiles', dir: nativeDir(vault) });
}
export function recoverDeletedFile(vault: string, path: string, revision: string): Promise<boolean> {
  return native({ action: 'recoverFile', dir: nativeDir(vault), path, revision });
}
export function getHistoricalText(vault: string, file: string, commit: GitCommit): Promise<string> {
  return native({ action: 'show', dir: nativeDir(vault), path: commit.path ?? vaultRelativePath(vault, file), revision: commit.hash });
}
