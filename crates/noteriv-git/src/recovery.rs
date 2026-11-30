//! Local-only recovery of missing regular files. Never resets HEAD or writes the index.
use super::*;
use std::collections::BTreeSet;

const MAX_COMMITS: usize = 5000;
const MAX_FILES: usize = 1000;
const MAX_BLOB: usize = 64 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeletedGitFile {
    path: String,
    revision: String,
    deleted_at: Option<String>,
    message: String,
    size: usize,
}
#[derive(Debug, Serialize)]
pub struct DeletedGitFiles {
    files: Vec<DeletedGitFile>,
    truncated: bool,
}

fn recovery_path(repo: &Repository, rel: &str) -> Result<PathBuf> {
    if rel.contains('\\')
        || rel.chars().any(char::is_control)
        || rel.split('/').any(|p| p.is_empty() || p.starts_with('.'))
    {
        return Err(fail("Recovery only supports ordinary vault files"));
    }
    safe_path(repo, rel)
}

fn missing(repo: &Repository, rel: &str) -> bool {
    recovery_path(repo, rel).ok().is_some_and(|dest| {
        fs::symlink_metadata(dest)
            .err()
            .is_some_and(|e| e.kind() == std::io::ErrorKind::NotFound)
    })
}

fn regular(mode: i32) -> bool {
    mode == 0o100644 || mode == 0o100755
}

fn add_candidate(
    repo: &Repository,
    out: &mut DeletedGitFiles,
    seen: &mut BTreeSet<String>,
    rel: &str,
    version: &git2::Commit<'_>,
    deleted: Option<&git2::Commit<'_>>,
    oid: git2::Oid,
) {
    if !missing(repo, rel) || !seen.insert(rel.to_owned()) {
        return;
    }
    let Ok(blob) = repo.find_blob(oid) else {
        return;
    };
    if blob.size() > MAX_BLOB {
        return;
    }
    if out.files.len() >= MAX_FILES {
        out.truncated = true;
        return;
    }
    out.files.push(DeletedGitFile {
        path: rel.to_owned(),
        revision: version.id().to_string(),
        deleted_at: deleted.map(|c| c.time().seconds().to_string()),
        message: deleted
            .unwrap_or(version)
            .summary()
            .unwrap_or("")
            .to_owned(),
        size: blob.size(),
    });
}

/// Scan the current branch's first-parent history, newest first. Include tracked
/// working-tree deletions before committed deletions. Renames are not deletions.
pub fn deleted_files(path: &Path) -> Result<DeletedGitFiles> {
    let repo = Repository::open(path)?;
    let mut out = DeletedGitFiles {
        files: Vec::new(),
        truncated: false,
    };
    let Ok(head) = repo.head() else {
        return Ok(out);
    };
    let mut commit = head.peel_to_commit()?;
    let mut seen = BTreeSet::new();
    let tree = commit.tree()?;
    tree.walk(git2::TreeWalkMode::PreOrder, |root, entry| {
        if regular(entry.filemode()) {
            if let Some(name) = entry.name() {
                let rel = format!("{root}{name}");
                add_candidate(&repo, &mut out, &mut seen, &rel, &commit, None, entry.id());
            }
        }
        0
    })?;
    for _ in 0..MAX_COMMITS {
        if out.truncated || commit.parent_count() == 0 {
            return Ok(out);
        }
        let parent = commit.parent(0)?;
        let before = parent.tree()?;
        let after = commit.tree()?;
        let mut diff = repo.diff_tree_to_tree(Some(&before), Some(&after), None)?;
        diff.find_similar(None)?;
        for delta in diff.deltas() {
            if delta.status() != git2::Delta::Deleted {
                continue;
            }
            let old = delta.old_file();
            if let Some(rel) = old.path().and_then(Path::to_str) {
                if let Ok(entry) = before.get_path(Path::new(rel)) {
                    if regular(entry.filemode()) {
                        add_candidate(
                            &repo,
                            &mut out,
                            &mut seen,
                            rel,
                            &parent,
                            Some(&commit),
                            entry.id(),
                        );
                    }
                }
            }
        }
        commit = parent;
    }
    out.truncated = commit.parent_count() > 0;
    Ok(out)
}

/// Recover bytes as a new working-tree file, with the original relative path.
/// Refuse existing files (including symlinks), conflicts and non-regular blobs.
pub fn recover_file(path: &Path, revision: &str, rel: &str) -> Result<bool> {
    let repo = Repository::open(path)?;
    let _lock = lock(&repo)?;
    if repo.state() != RepositoryState::Clean || repo.index()?.has_conflicts() {
        return Err(fail(
            "Finish the current Git operation before recovering files",
        ));
    }
    let dest = recovery_path(&repo, rel)?;
    if !missing(&repo, rel) {
        return Err(fail("A file already exists at this path"));
    }
    let commit = repo.find_commit(git2::Oid::from_str(revision)?)?;
    let tree = commit.tree()?;
    let entry = tree.get_path(Path::new(rel))?;
    if !regular(entry.filemode()) {
        return Err(fail("Only regular files can be recovered"));
    }
    let blob = repo.find_blob(entry.id())?;
    if blob.size() > MAX_BLOB {
        return Err(fail("File exceeds the 64 MiB recovery limit"));
    }
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(io)?;
    }
    let dest = recovery_path(&repo, rel)?;
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&dest)
        .map_err(io)?;
    if let Err(error) =
        std::io::Write::write_all(&mut file, blob.content()).and_then(|_| file.sync_all())
    {
        drop(file);
        let _ = fs::remove_file(&dest);
        return Err(io(error));
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recovers_binary_and_never_overwrites() {
        let dir = tempfile::tempdir().unwrap();
        init(dir.path()).unwrap();
        set_identity(dir.path(), "Test", "test@example.com").unwrap();
        let repo = Repository::open(dir.path()).unwrap();
        let rel = "folder/image.png";
        fs::create_dir(dir.path().join("folder")).unwrap();
        fs::write(dir.path().join(rel), [0, 255, 12]).unwrap();
        commit_all(&repo, "add").unwrap();
        let version = repo.head().unwrap().target().unwrap().to_string();
        fs::remove_file(dir.path().join(rel)).unwrap();
        assert_eq!(
            deleted_files(dir.path()).unwrap().files[0].revision,
            version
        );
        commit_all(&repo, "delete").unwrap();
        let list = deleted_files(dir.path()).unwrap();
        assert_eq!(list.files.len(), 1);
        assert_eq!(list.files[0].path, rel);
        assert!(list.files[0].deleted_at.is_some());
        recover_file(dir.path(), &version, rel).unwrap();
        assert_eq!(fs::read(dir.path().join(rel)).unwrap(), [0, 255, 12]);
        assert!(recover_file(dir.path(), &version, rel).is_err());
        assert!(deleted_files(dir.path()).unwrap().files.is_empty());
        assert!(recover_file(dir.path(), &version, "../escape").is_err());
    }
}
