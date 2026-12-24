//! Android entrypoint. Only the main-campus, student-facing command facade is registered.
#![allow(dead_code, unused_imports)]
mod client;
mod error;
mod model;
mod utils;
mod mobile;
mod sandbox_runtime;
mod mcp_client;
mod agent;
mod ai_transport;
mod ai_context;
mod model_capabilities;
mod learning_context;
#[cfg(target_os = "android")]
mod android_study_sync;

// Pure timeline processing is shared with the upstream client tests.
pub mod app { pub mod ppt; }

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(mobile::native_plugin())
        .manage(mobile::MobileState::default())
        .manage(sandbox_runtime::SandboxRuntimeState::default())
        .invoke_handler(tauri::generate_handler![
            mobile::configure_session,
            mobile::restore_session,
            mobile::clear_session,
            mobile::canvas_request,
            mobile::submit_work,
            mobile::ai_chat,
            mobile::ai_title,
            mobile::ai_compact,
            mobile::ai_followups,
            mobile::ai_agent_chat,
            mobile::agent_tool_result,
            mobile::agent_approval_reply,
            mobile::cancel_ai,
            mobile::read_course_file,
            mobile::read_prepared_file,
            mobile::list_models,
            mobile::model_capabilities,
            mobile::test_model,
            mobile::native_call,
            sandbox_runtime::sandbox_pyodide_status,
            sandbox_runtime::sandbox_pyodide_install,
            sandbox_runtime::sandbox_pyodide_install_pack,
            sandbox_runtime::sandbox_pyodide_remove_pack,
            sandbox_runtime::sandbox_pyodide_clear,
            mcp_client::mcp_test_server,
            mobile::start_qr_login,
            mobile::finish_qr_login,
            mobile::cancel_qr_login,
            #[cfg(target_os = "android")]
            android_study_sync::android_study_sync,
            #[cfg(target_os = "android")]
            android_study_sync::android_study_sync_key,
        ])
        .run(tauri::generate_context!())
        .expect("Unable to start Canvas mobile");
}
