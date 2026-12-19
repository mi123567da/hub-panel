pub mod approvals;
pub mod agents;
pub mod aria2;
pub mod attachments;
pub mod herdr;
pub mod magpie;
pub mod muse;
pub mod project_files;
pub mod run_control;
pub mod transcripts;

use crate::models::{AppState, HubConfig};
use tauri::State;

#[tauri::command]
pub async fn hub_load_config(state: State<'_, AppState>) -> Result<HubConfig, String> {
    let cfg = state.config.read().await;
    Ok(cfg.clone())
}

#[tauri::command]
pub async fn hub_save_config(
    state: State<'_, AppState>,
    config: HubConfig,
) -> Result<HubConfig, String> {
    if let Some(parent) = state.config_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("创建配置目录失败: {e}"))?;
    }
    let json = serde_json::to_string_pretty(&config)
        .map_err(|e| format!("序列化配置失败: {e}"))?;
    std::fs::write(&state.config_path, json)
        .map_err(|e| format!("写入配置文件失败: {e}"))?;

    let mut guard = state.config.write().await;
    *guard = config.clone();
    Ok(config)
}

/// Write text to the system clipboard (Tauri plugin, works without browser grants).
#[tauri::command]
pub fn hub_copy_text(app: tauri::AppHandle, text: String) -> Result<(), String> {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    app.clipboard()
        .write_text(text)
        .map_err(|e| format!("复制失败: {e}"))
}
