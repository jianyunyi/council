use serde_json::Value;
use std::{
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::Mutex,
};
use tauri::{Emitter, Manager};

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
            let _ = app.emit("engine-delta", serde_json::json!({ "text": delta }));
            continue;
        }
        return Ok(event);
    }
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = match std::env::var_os("COUNCIL_TEST_DATA_DIR").map(PathBuf::from) {
                Some(path) if path.is_absolute() => path,
                Some(_) => return Err("COUNCIL_TEST_DATA_DIR requires an absolute path".into()),
                None => app.path().app_data_dir()?,
            };
            let home = data_dir.join("engine");
            std::fs::create_dir_all(&home)?;
            let mut command = engine_command(app.handle(), &home)?;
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
        .invoke_handler(tauri::generate_handler![engine_request])
        .run(tauri::generate_context!())
        .expect("Council 启动失败");
}
