pub mod commands;
pub mod models;
#[cfg(target_os = "windows")]
mod single_instance;
#[cfg(target_os = "windows")]
pub mod win_frame;
pub mod window_state;

use commands::{
    aria2::{
        aria2_add_uri, aria2_control, aria2_get_overview, aria2_open_file,
        aria2_reveal_in_folder, aria2_set_global_options, fetch_global_stat, pause_all_aria2,
        spawn_aria2_ws_loop,
    },
    attachments::{herdr_stage_attachment, herdr_read_attachment, herdr_save_attachment, herdr_put_attachment},
    herdr::{
        herdr_agent_catalog, herdr_agent_create, herdr_agent_delete, herdr_agent_list,
        herdr_list_agents, herdr_set_agent_enabled, herdr_add_custom_agent, herdr_remove_custom_agent,
        herdr_agent_rename, herdr_agent_send, herdr_agent_slash_commands, herdr_create_project, herdr_ensure_temp_chat_dir,
        herdr_agent_history_delete,
        herdr_agent_fork,
        herdr_activity_scan, herdr_continue_agent_session, herdr_get_agent_session, herdr_get_chat_transcript, herdr_get_conversation,
        herdr_get_transcript, herdr_interrupt, herdr_kill, herdr_list_agent_sessions, herdr_list_terminals,
        herdr_message_pages,
        herdr_open_agent_native, herdr_open_native, herdr_run_agent, herdr_rpc,
        herdr_send_prompt, herdr_status, herdr_subscribe_stream, herdr_unsubscribe_stream,
        hub_pick_folder,
    },
    approvals::{herdr_approval_resolve, herdr_approvals_pending},
    hub_copy_text, hub_load_config, hub_save_config,
    magpie::{fetch_lowest_quota_pct, magpie_get_history, magpie_get_quotas, magpie_list_models},
    muse::hive::{hive_start, hive_message},
    muse::{
        muse_add_memory, muse_ask_brain, muse_cancel_plan, muse_clear_chat,
        muse_delete_memory, muse_delete_schedule, muse_dispatch_plan, muse_load_state, muse_read_docs,
        muse_run_schedule_now, muse_set_brain, muse_toggle_memory_pin, muse_toggle_schedule,
        muse_update_profile, muse_upsert_schedule, muse_write_doc, swarm_add_member,
        swarm_clear_room, swarm_create_room, swarm_delete_room, swarm_post_message,
        swarm_proactive_ping, swarm_remove_member, swarm_set_goal, swarm_set_member_model,
        swarm_set_member_reasoning, swarm_set_project_dir, swarm_toggle_relay,
    },
};
use models::{AppState, HubConfig, WindowStatePayload};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent,
};
use tokio::sync::RwLock;

fn load_persisted_config(path: &PathBuf) -> HubConfig {
    if let Ok(content) = std::fs::read_to_string(path) {
        if let Ok(cfg) = serde_json::from_str::<HubConfig>(&content) {
            return cfg;
        }
    }
    HubConfig::default()
}

fn format_speed(bytes_per_sec: u64) -> String {
    if bytes_per_sec >= 1024 * 1024 {
        format!("{:.1} MB/s", bytes_per_sec as f64 / (1024.0 * 1024.0))
    } else if bytes_per_sec >= 1024 {
        format!("{:.1} KB/s", bytes_per_sec as f64 / 1024.0)
    } else {
        format!("{bytes_per_sec} B/s")
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let visible = window.is_visible().unwrap_or(false);
        if visible {
            let _ = window.hide();
            let _ = app.emit("hub-window-visibility", false);
        } else {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
            let _ = app.emit("hub-window-visibility", true);
        }
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        let _ = app.emit("hub-window-visibility", true);
    }
}

fn apply_window_theme_vibrancy(window: &tauri::WebviewWindow, dark: bool) -> bool {
    #[cfg(target_os = "windows")]
    {
        win_frame::set_immersive_dark_mode(window, dark);
        let acrylic_color = if dark {
            Some((13, 19, 32, 215))
        } else {
            Some((244, 248, 255, 180))
        };
        if window_vibrancy::apply_acrylic(window, acrylic_color).is_ok() {
            return true;
        }
        return window_vibrancy::apply_mica(window, Some(dark)).is_ok();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (window, dark);
        false
    }
}

#[tauri::command]
fn hub_focus_window(app: AppHandle) {
    show_main_window(&app);
}

#[tauri::command]
fn hub_get_window_state(window: tauri::WebviewWindow) -> WindowStatePayload {
    WindowStatePayload {
        maximized: window.is_maximized().unwrap_or(false),
        focused: window.is_focused().unwrap_or(true),
    }
}

#[tauri::command]
fn hub_set_theme(app: AppHandle, dark: bool) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = apply_window_theme_vibrancy(&window, dark);
    }
}

fn spawn_tray_tooltip_loop(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut tick: u64 = 0;
        let mut last_quota_text = "Magpie: --".to_string();

        loop {
            let state = app.state::<AppState>();
            let cfg = state.config.read().await.clone();

            let aria2_text = match fetch_global_stat(&state.http, &cfg.aria2_rpc_url, &cfg.aria2_secret).await {
                Ok(stat) => format!(
                    "aria2: ↓{} | 活跃 {}",
                    format_speed(stat.download_speed),
                    stat.num_active
                ),
                Err(_) => "aria2: 离线".to_string(),
            };

            if tick % 6 == 0 {
                last_quota_text = match fetch_lowest_quota_pct(
                    &state.http,
                    &cfg.magpie_url,
                    Some(&cfg.magpie_token),
                )
                .await
                {
                    Ok(Some(pct)) => format!("Magpie 最低额度: {pct:.0}%"),
                    Ok(None) => "Magpie: 无数据".to_string(),
                    Err(_) => "Magpie: 离线".to_string(),
                };
            }

            if let Some(tray) = app.tray_by_id("hub-tray") {
                let tooltip = format!("Hub Panel\n{aria2_text}\n{last_quota_text}");
                let _ = tray.set_tooltip(Some(tooltip));
            }

            tick = tick.wrapping_add(1);
            tokio::time::sleep(Duration::from_secs(5)).await;
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "windows")]
    let Some(instance) = single_instance::claim().expect("无法初始化单实例事件") else {
        return;
    };
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .expect("failed to build reqwest client");

    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(move |app| {
            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            let config_path = config_dir.join("config.json");
            let window_state_path = config_dir.join("window-state.json");
            let muse_state_path = config_dir.join("muse_state.json");
            let agent_sessions_path = config_dir.join("agent_sessions.json");
            let herdr_dir = config_dir.join("herdr");
            let subagent_ext_path = herdr_dir.join("herdr-subagent.ts");
            let _ = std::fs::create_dir_all(&herdr_dir);
            let _ = commands::herdr::ensure_subagent_extension(&subagent_ext_path);
            let initial_cfg = load_persisted_config(&config_path);
            let initial_muse = commands::muse::load_persisted_muse_state(&muse_state_path);
            let saved_win = window_state::load(&window_state_path);
            let initial_max = saved_win.is_some_and(|s| s.maximized);
            let initial_dark = initial_cfg.theme == "dark";

            app.manage(AppState {
                http,
                config: RwLock::new(initial_cfg),
                config_path,
                window_state_path,
                last_maximized: AtomicBool::new(initial_max),
                herdr: commands::herdr::HerdClient::default(),
                agent_sessions_path: agent_sessions_path.clone(),
                agent_sessions: RwLock::new(commands::herdr::load_agent_sessions(&agent_sessions_path)),
                subagent_ext_path: subagent_ext_path.clone(),
                muse_state_path,
                muse_state: RwLock::new(initial_muse),
            });

            if let Some(window) = app.get_webview_window("main") {
                let monitor = window.current_monitor().ok().flatten();
                let _ = window_state::place(&window, monitor.as_ref(), saved_win);
                let vib_ok = apply_window_theme_vibrancy(&window, initial_dark);
                #[cfg(target_os = "windows")]
                {
                    let _ = win_frame::install(&window, !vib_ok);
                }
            }

            let show_item = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
            let pause_aria2_item =
                MenuItem::with_id(app, "pause_aria2", "暂停全部 aria2 任务", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "彻底退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &pause_aria2_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("hub-tray")
                .menu(&menu)
                .tooltip("Hub Panel")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "pause_aria2" => {
                        let app_handle = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let state = app_handle.state::<AppState>();
                            let cfg = state.config.read().await.clone();
                            let _ = pause_all_aria2(
                                &state.http,
                                &cfg.aria2_rpc_url,
                                &cfg.aria2_secret,
                            )
                            .await;
                        });
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        toggle_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            tray_builder.build(app)?;
            #[cfg(target_os = "windows")]
            single_instance::listen(instance, app.handle().clone())?;

            spawn_tray_tooltip_loop(app.handle().clone());
            spawn_aria2_ws_loop(app.handle().clone());
            commands::magpie::spawn_agy_quota_refresh(Some(app.handle().clone()));
            commands::muse::spawn_muse_scheduler_loop(app.handle().clone());
            tauri::async_runtime::spawn(commands::herdr::activity_notify_loop(
                app.handle().clone(),
            ));
            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                app_handle
                    .state::<AppState>()
                    .herdr
                    .ensure_events_loop(app_handle.clone())
                    .await;
            });
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::Focused(focused) => {
                let maximized = window.is_maximized().unwrap_or(false);
                let _ = window.app_handle().emit(
                    "hub-window-state",
                    WindowStatePayload {
                        maximized,
                        focused: *focused,
                    },
                );
                #[cfg(target_os = "windows")]
                if *focused {
                    if let Some(wv) = window.app_handle().get_webview_window(window.label()) {
                        win_frame::ensure_owner_focus(&wv);
                    }
                }
            }
            WindowEvent::Resized(_) => {
                if !window.is_minimized().unwrap_or(false) {
                    let maximized = window.is_maximized().unwrap_or(false);
                    let focused = window.is_focused().unwrap_or(true);
                    let state = window.app_handle().state::<AppState>();
                    state.last_maximized.store(maximized, Ordering::Release);
                    let _ = window.app_handle().emit(
                        "hub-window-state",
                        WindowStatePayload { maximized, focused },
                    );
                    if let Some(wv) = window.app_handle().get_webview_window(window.label()) {
                        if let Ok(saved) = window_state::capture(&wv, maximized) {
                            let _ = window_state::save(&state.window_state_path, saved);
                        }
                    }
                }
            }
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let state = window.app_handle().state::<AppState>();
                let last_max = state.last_maximized.load(Ordering::Acquire);
                if let Some(wv) = window.app_handle().get_webview_window(window.label()) {
                    if let Ok(saved) = window_state::capture(&wv, last_max) {
                        let _ = window_state::save(&state.window_state_path, saved);
                    }
                }
                let _ = window.hide();
                let _ = window.app_handle().emit("hub-window-visibility", false);
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            hub_load_config,
            hub_save_config,
            herdr_approvals_pending,
            herdr_approval_resolve,
            hub_copy_text,
            hub_focus_window,
            hub_get_window_state,
            commands::project_files::project_files_pick,
            commands::project_files::project_files_list,
            commands::project_files::project_files_preview,
            commands::project_files::project_files_revoke,
            hub_set_theme,
            magpie_get_quotas,
            magpie_get_history,
            magpie_list_models,
            aria2_get_overview,
            aria2_add_uri,
            aria2_set_global_options,
            aria2_open_file,
            aria2_reveal_in_folder,
            aria2_control,
            herdr_agent_list,
            herdr_list_agents,
            herdr_set_agent_enabled,
            herdr_add_custom_agent,
            herdr_remove_custom_agent,
            herdr_agent_create,
            herdr_agent_delete,
            herdr_agent_rename,
            herdr_agent_send,
            herdr_stage_attachment,
            herdr_read_attachment,
            herdr_save_attachment,
            herdr_put_attachment,
            herdr_agent_catalog,
            herdr_agent_slash_commands,
            herdr_open_agent_native,
            herdr_status,
            herdr_list_terminals,
            herdr_get_conversation,
            herdr_get_transcript,
            herdr_get_agent_session,
            herdr_agent_history_delete,
            herdr_agent_fork,
            herdr_get_chat_transcript,
            herdr_continue_agent_session,
            herdr_activity_scan,
            herdr_list_agent_sessions,
            herdr_message_pages,
            herdr_rpc,
            herdr_send_prompt,
            herdr_run_agent,
            commands::run_control::herdr_running_turns,
            commands::run_control::herdr_cancel_turn,
            commands::run_control::herdr_steer_turn,
            herdr_interrupt,
            herdr_kill,
            herdr_subscribe_stream,
            herdr_unsubscribe_stream,
            herdr_open_native,
            herdr_create_project,
            herdr_ensure_temp_chat_dir,
            hub_pick_folder,
            muse_load_state,
            muse_set_brain,
            muse_clear_chat,
            muse_ask_brain,
            muse_dispatch_plan,
            muse_cancel_plan,
            muse_add_memory,
            muse_delete_memory,
            muse_toggle_memory_pin,
            muse_upsert_schedule,
            muse_delete_schedule,
            muse_toggle_schedule,
            muse_run_schedule_now,
            muse_update_profile,
            muse_read_docs,
            muse_write_doc,
            hive_start,
            hive_message,
            swarm_create_room,
            swarm_delete_room,
            swarm_add_member,
            swarm_remove_member,
            swarm_set_member_model,
            swarm_set_member_reasoning,
            swarm_set_project_dir,
            swarm_set_goal,
            swarm_toggle_relay,
            swarm_clear_room,
            swarm_post_message,
            swarm_proactive_ping
        ])
        .run(tauri::generate_context!())
        .expect("error while running Hub Panel");
}
