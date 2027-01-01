#![cfg_attr(windows, windows_subsystem = "windows")]

#[cfg(debug_assertions)]
use std::path::PathBuf;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::{
    io::{BufRead, BufReader},
    process::{Child, Command, Stdio},
    sync::Mutex,
};
use tauri::Manager;

struct DaemonChild(Mutex<Option<Child>>);
struct BackendUrl(String);

fn spawn_sociald(app: &tauri::AppHandle) -> Result<(Child, String), Box<dyn std::error::Error>> {
    #[cfg(debug_assertions)]
    let mut cmd = {
        let _ = app;
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let bin = root.join("bin").join("sociald.exe");
        if bin.exists() {
            let mut c = Command::new(bin);
            c.args(["-port", "0"]);
            c
        } else {
            let mut c = Command::new("go");
            c.args(["run", "./cmd/sociald", "-port", "0"])
                .current_dir(root.join(".."));
            c
        }
    };

    #[cfg(not(debug_assertions))]
    let mut cmd = {
        let executable = app
            .path()
            .resolve("sociald.exe", tauri::path::BaseDirectory::Resource)?;
        let mut c = Command::new(executable);
        c.args(["-port", "0"]);
        c
    };

    #[cfg(windows)]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW

    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;

    let stdout = child
        .stdout
        .take()
        .ok_or("无法读取 sociald 标准输出")?;
    let mut reader = BufReader::new(stdout);
    let mut line = String::new();
    let mut resolved = String::from("http://127.0.0.1:4319");
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 {
            break;
        }
        let trimmed = line.trim();
        if let Some(url) = trimmed.strip_prefix("SOCIALD_URL=") {
            resolved = url.to_string();
            break;
        }
    }
    // Keep draining stdout in background so child never blocks on pipe buffer
    std::thread::spawn(move || {
        let mut discard = String::new();
        while let Ok(n) = reader.read_line(&mut discard) {
            if n == 0 {
                break;
            }
            discard.clear();
        }
    });

    Ok((child, resolved))
}

#[tauri::command]
fn api_base_url(state: tauri::State<BackendUrl>) -> String {
    state.0.clone()
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let (child, url) = spawn_sociald(app.handle())?;
            app.manage(DaemonChild(Mutex::new(Some(child))));
            app.manage(BackendUrl(url));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![api_base_url])
        .build(tauri::generate_context!())
        .expect("构建 Council Social 桌面窗口失败")
        .run(|app_handle, event| {
            if matches!(event, tauri::RunEvent::Exit | tauri::RunEvent::ExitRequested { .. }) {
                if let Some(state) = app_handle.try_state::<DaemonChild>() {
                    if let Ok(mut guard) = state.0.lock() {
                        if let Some(mut child) = guard.take() {
                            let _ = child.kill();
                            let _ = child.wait();
                        }
                    }
                }
            }
        });
}
