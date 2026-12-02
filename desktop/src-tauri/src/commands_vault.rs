use crate::store::{self, AppConfig, CreateVaultInput, Vault};
use crate::watcher::WatcherState;
use crate::AppState;
use serde::Deserialize;
use serde_json::{Map, Value};
use std::path::{Component, Path};
use tauri::{AppHandle, Manager, State};

#[tauri::command]
pub async fn vault_get_config() -> AppConfig {
    store::get_config()
}

#[tauri::command]
pub async fn vault_is_setup_complete() -> bool {
    store::is_setup_complete()
}

#[tauri::command]
pub async fn vault_get_all() -> Vec<Vault> {
    store::get_vaults()
}

#[tauri::command]
pub async fn vault_get_active() -> Option<Vault> {
    store::get_active_vault()
}

#[tauri::command]
pub async fn vault_create(data: CreateVaultInput) -> Vault {
    store::create_vault(data)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloneVaultInput {
    name: String,
    parent: Option<String>,
    folder: String,
    remote: String,
    branch: Option<String>,
    username: String,
    token: String,
    auto_sync: bool,
}

#[tauri::command]
pub async fn vault_clone_github(
    state: State<'_, AppState>,
    data: CloneVaultInput,
) -> Result<ClonedVault, String> {
    let mut components = Path::new(&data.folder).components();
    if !matches!(components.next(), Some(Component::Normal(name)) if name == std::ffi::OsStr::new(&data.folder))
        || components.next().is_some()
        || data
            .folder
            .chars()
            .any(|ch| !ch.is_ascii_alphanumeric() && ch != '-' && ch != '_')
    {
        return Err("Enter a vault name that contains letters or numbers.".into());
    }
    let credentials = github_clone_credentials(&data.remote, data.username, data.token)?;
    let dir = match &data.parent {
        Some(parent) => {
            let dir = Path::new(parent).join(&data.folder);
            if !state.scope.is_allowed(&dir) {
                return Err("Choose the parent folder in the file dialog and try again.".into());
            }
            dir
        }
        None => crate::paths::home_dir()
            .ok_or("Cannot find your home folder. Choose a parent folder first.")?
            .join("Noteriv")
            .join(&data.folder),
    };
    let resolved = crate::scope::resolve(&dir);
    if !resolved.is_absolute() || crate::scope::in_user_data_dir(&resolved) {
        return Err("Choose a folder outside the Noteriv application data directory.".into());
    }
    // Resolve the parent once but leave the final component alone so the
    // Git engine can reject a symlink at that location.
    let parent = dir.parent().ok_or("Choose a parent folder first.")?;
    let dir = crate::scope::resolve(parent).join(&data.folder);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = crate::commands_fs::lock_file_mutations();
        let id = store::get_vaults()
            .into_iter()
            .find(|vault| {
                Path::new(&vault.path) == resolved
                    && vault.git_remote.as_deref() == Some(data.remote.as_str())
            })
            .map(|vault| vault.id)
            .unwrap_or_else(store::generate_id);
        noteriv_git::clone_branch(&data.remote, &dir, &credentials, data.branch.as_deref())
            .map_err(|error| {
                format!(
                    "Could not clone into {}: {}",
                    dir.display(),
                    error.message().replace(&credentials.token, "[redacted]")
                )
            })?;
        let status = noteriv_git::status(&dir).map_err(|e| e.to_string())?;
        let vault = Vault {
            id,
            name: data.name,
            path: resolved.to_string_lossy().into_owned(),
            git_remote: Some(data.remote),
            git_branch: status.branch.unwrap_or_else(|| "main".into()),
            auto_sync: data.auto_sync,
            last_opened: store::now_ms(),
        };
        store::register_cloned_vault(&vault)?;
        // The vault is usable even if the system credential store needs to
        // be unlocked. Settings can accept the token again in that case.
        let credential_warning = crate::auth::save_credentials(&vault.id, &credentials).err();
        Ok(ClonedVault {
            vault,
            credential_warning,
        })
    })
    .await
    .map_err(|_| "Git worker failed".to_owned())?
}

fn github_clone_credentials(
    remote: &str,
    username: String,
    token: String,
) -> Result<noteriv_git::Credentials, String> {
    let origin = noteriv_git::remote_origin(remote).map_err(|e| e.to_string())?;
    if origin != "https://github.com:443" || token.is_empty() {
        return Err("Connect GitHub and choose a GitHub repository first.".into());
    }
    Ok(noteriv_git::Credentials {
        origin: Some(origin),
        username,
        token,
        ..Default::default()
    })
}

#[tauri::command]
pub async fn vault_github_branches(
    remote: String,
    username: String,
    token: String,
) -> Result<noteriv_git::RemoteBranches, String> {
    let credentials = github_clone_credentials(&remote, username, token)?;
    tauri::async_runtime::spawn_blocking(move || {
        noteriv_git::list_remote_branches(&remote, &credentials)
            .map_err(|error| error.message().replace(&credentials.token, "[redacted]"))
    })
    .await
    .map_err(|_| "Git worker failed".to_owned())?
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClonedVault {
    vault: Vault,
    credential_warning: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateVaultInput {
    pub id: String,
    pub updates: Value,
}

#[tauri::command]
pub async fn vault_update(args: UpdateVaultInput) -> Option<Vault> {
    store::update_vault(&args.id, &args.updates)
}

#[tauri::command]
pub async fn vault_delete(app: AppHandle, id: String) -> Result<bool, String> {
    crate::auth::remove_token(&id)?;
    let ok = store::delete_vault(&id);
    // Also restart watcher so we don't leave it pointing at a deleted vault.
    let state: State<AppState> = app.state();
    let lock_result = state.watcher.lock();
    if let Ok(mut w) = lock_result {
        match store::get_active_vault() {
            Some(active) => {
                let _ = w.start(&active.path, app.clone());
            }
            None => w.stop(),
        }
    }
    Ok(ok)
}

#[tauri::command]
pub async fn vault_set_active(app: AppHandle, id: String) -> Option<Vault> {
    let v = store::set_active_vault(&id)?;
    let state: State<AppState> = app.state();
    let lock_result = state.watcher.lock();
    if let Ok(mut w) = lock_result {
        let _ = WatcherState::restart(&mut w, &v.path, app.clone());
    }
    Some(v)
}

#[tauri::command]
pub async fn settings_load() -> Map<String, Value> {
    store::load_settings()
}

#[tauri::command]
pub async fn settings_save(settings: Value) -> bool {
    store::save_settings(&settings)
}
