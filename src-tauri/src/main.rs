#![cfg_attr(windows, windows_subsystem = "windows")]

mod browser;
mod github;

use serde_json::Value;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::{
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::Mutex,
};
use tauri::{Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

struct Engine(Mutex<Process>);

struct Process {
    _child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
}

fn engine_command(app: &tauri::AppHandle, home: &PathBuf) -> Result<Command, Box<dyn std::error::Error>> {
    #[cfg(debug_assertions)]
    {
        let _ = app;
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("engine");
        let executable = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("bin").join("council-engine.exe");
        if executable.exists() {
            let mut command = Command::new(executable);
            command.arg(home).current_dir(root);
            return Ok(command);
        }
        let mut command = Command::new("go");
        command.args(["run", ".", home.to_string_lossy().as_ref()]).current_dir(root);
        Ok(command)
    }

    #[cfg(not(debug_assertions))]
    {
        let executable = app.path().resolve("council-engine.exe", tauri::path::BaseDirectory::Resource)?;
        let resources = app.path().resource_dir()?;
        let mut command = Command::new(executable);
        command.arg(home);
        let old_path = std::env::var_os("PATH").unwrap_or_default();
        let mut paths = vec![resources];
        paths.extend(std::env::split_paths(&old_path));
        command.env("PATH", std::env::join_paths(paths)?);
        Ok(command)
    }
}

#[tauri::command]
async fn pick_workspace_folder(window: tauri::WebviewWindow, title: String) -> Result<Option<PathBuf>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        window.dialog().file().set_parent(&window).set_title(title).blocking_pick_folder()
            .map(|folder| folder.into_path().map_err(|err| err.to_string()))
            .transpose()
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
async fn pick_skill_file(window: tauri::WebviewWindow) -> Result<Option<PathBuf>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        window.dialog().file().set_parent(&window).set_title("选择本地 SKILL.md")
            .add_filter("Markdown", &["md"]).blocking_pick_file()
            .map(|file| file.into_path().map_err(|err| err.to_string()))
            .transpose()
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
async fn engine_request(app: tauri::AppHandle, request: Value) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || request_sync(app, request))
        .await
        .map_err(|err| err.to_string())?
}

fn request_sync(app: tauri::AppHandle, request: Value) -> Result<Value, String> {
    let engine = app.state::<Engine>();
    let mut process = engine.0.lock().map_err(|_| "引擎状态锁不可用".to_string())?;
    let request = serde_json::to_string(&request).map_err(|error| error.to_string())?;
    writeln!(process.input, "{request}").map_err(|error| format!("Go 请求写入失败：{error}"))?;
    process.input.flush().map_err(|error| format!("Go 请求刷新失败：{error}"))?;

    loop {
        let mut line = String::new();
        if process.output.read_line(&mut line).map_err(|error| format!("Go 响应读取失败：{error}"))? == 0 {
            return Err("Go 引擎已关闭输出流".into());
        }
        let event: Value = serde_json::from_str(&line).map_err(|error| format!("Go JSONL 无效：{error}"))?;
        if let Some(delta) = event.get("Delta") {
            let _ = app.emit_to(tauri::EventTarget::webview("main"), "engine-delta", serde_json::json!({ "text": delta }));
            continue;
        }
        if let Some(tool_call) = event.get("ToolCall") {
            let _ = app.emit_to(tauri::EventTarget::webview("main"), "engine-tool", tool_call);
            continue;
        }
        return Ok(event);
    }
}

fn main() {
    let commands: fn(tauri::ipc::Invoke) -> bool =
        tauri::generate_handler![
            engine_request, pick_workspace_folder, pick_skill_file, browser::browser_view, browser::browser_user_control,
            github::github_account, github::github_login, github::github_pulls,
            github::github_pr_files, github::github_open_device,
        ];
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = match std::env::var_os("COUNCIL_TEST_DATA_DIR").map(PathBuf::from) {
                Some(path) if path.is_absolute() => path,
                Some(_) => return Err("COUNCIL_TEST_DATA_DIR requires an absolute path".into()),
                None => app.path().app_data_dir()?,
            };
            let home = data_dir.join("engine");
            std::fs::create_dir_all(&home)?;
            app.manage(browser::BrowserBridgeState::new());
            let (browser_url, browser_token) = browser::start_browser_bridge(app.handle().clone())
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            let mut command = engine_command(app.handle(), &home)?;
            command.env("COUNCIL_BROWSER_BRIDGE_URL", browser_url);
            command.env("COUNCIL_BROWSER_BRIDGE_TOKEN", browser_token);
            #[cfg(windows)]
            {
                const CREATE_NO_WINDOW: u32 = 0x0800_0000;
                command.creation_flags(CREATE_NO_WINDOW);
            }
            let mut child = command
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()?;
            let input = child.stdin.take().ok_or("无法打开 Go 引擎输入流")?;
            let output = BufReader::new(child.stdout.take().ok_or("无法打开 Go 引擎输出流")?);
            app.manage(Engine(Mutex::new(Process { _child: child, input, output })));
            Ok(())
        })
        .invoke_handler(move |invoke: tauri::ipc::Invoke| {
            if invoke.message.webview_ref().label() != "main" {
                invoke.resolver.reject("此网页无权访问 Council 桌面命令");
                return true;
            }
            commands(invoke)
        })
        .run(tauri::generate_context!())
        .expect("Council 启动失败");
}
