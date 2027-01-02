#![cfg_attr(windows, windows_subsystem = "windows")]

#[cfg(debug_assertions)]
use std::path::PathBuf;
#[cfg(windows)]
use std::os::windows::{io::AsRawHandle, process::CommandExt};
use std::{
    ffi::c_void,
    io::{BufRead, BufReader},
    process::{Child, Command, Stdio},
    sync::{Arc, Condvar, Mutex},
    time::Duration,
};
use tauri::Manager;

#[cfg(windows)]
mod win_job {
    use super::c_void;

    #[repr(C)]
    #[derive(Default)]
    struct BasicLimitInfo {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }

    #[repr(C)]
    #[derive(Default)]
    struct IoCounters {
        read_op: u64,
        write_op: u64,
        other_op: u64,
        read_bytes: u64,
        write_bytes: u64,
        other_bytes: u64,
    }

    #[repr(C)]
    #[derive(Default)]
    struct ExtendedLimitInfo {
        basic_limit_information: BasicLimitInfo,
        io_info: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }

    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION: i32 = 9;
    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x2000;

    extern "system" {
        fn CreateJobObjectW(lp_job_attributes: *mut c_void, lp_name: *const u16) -> *mut c_void;
        fn SetInformationJobObject(
            h_job: *mut c_void,
            info_class: i32,
            info: *const c_void,
            info_len: u32,
        ) -> i32;
        fn AssignProcessToJobObject(h_job: *mut c_void, h_process: *mut c_void) -> i32;
    }

    pub struct JobHandle(pub *mut c_void);
    unsafe impl Send for JobHandle {}
    unsafe impl Sync for JobHandle {}

    pub fn bind_kill_on_close(process_handle: *mut c_void) -> Option<JobHandle> {
        unsafe {
            let job = CreateJobObjectW(std::ptr::null_mut(), std::ptr::null());
            if job.is_null() {
                return None;
            }
            let mut info = ExtendedLimitInfo::default();
            info.basic_limit_information.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let ok_set = SetInformationJobObject(
                job,
                JOB_OBJECT_EXTENDED_LIMIT_INFORMATION,
                &info as *const _ as *const c_void,
                std::mem::size_of::<ExtendedLimitInfo>() as u32,
            );
            if ok_set == 0 {
                return None;
            }
            let _ = AssignProcessToJobObject(job, process_handle);
            Some(JobHandle(job))
        }
    }
}

struct DaemonChild {
    child: Mutex<Option<Child>>,
    #[cfg(windows)]
    _job: Option<win_job::JobHandle>,
}

struct BackendUrlState {
    inner: Arc<(Mutex<Option<Result<String, String>>>, Condvar)>,
}

struct ManagedDaemon {
    child: Arc<Mutex<Option<DaemonChild>>>,
}

#[cfg(windows)]
fn spawn_sociald(app: &tauri::AppHandle) -> Result<(Child, String, Option<win_job::JobHandle>), Box<dyn std::error::Error>> {
    let (child, resolved) = spawn_sociald_inner(app)?;
    let job = win_job::bind_kill_on_close(child.as_raw_handle() as *mut c_void);
    Ok((child, resolved, job))
}

#[cfg(not(windows))]
fn spawn_sociald(app: &tauri::AppHandle) -> Result<(Child, String), Box<dyn std::error::Error>> {
    spawn_sociald_inner(app)
}

fn spawn_sociald_inner(app: &tauri::AppHandle) -> Result<(Child, String), Box<dyn std::error::Error>> {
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
fn api_base_url(state: tauri::State<BackendUrlState>) -> Result<String, String> {
    let (lock, cvar) = &*state.inner;
    let guard = lock.lock().map_err(|_| String::from("读取后端地址锁失败"))?;
    let (guard, _) = cvar
        .wait_timeout_while(guard, Duration::from_secs(12), |val| val.is_none())
        .map_err(|_| String::from("等待本地后端就绪超时"))?;
    match &*guard {
        Some(res) => res.clone(),
        None => Err(String::from("本地后端启动超时")),
    }
}

#[tauri::command]
fn window_ready(window: tauri::WebviewWindow) {
    if !window.is_visible().unwrap_or(false) {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
fn window_minimize(window: tauri::WebviewWindow) {
    let _ = window.minimize();
}

#[tauri::command]
fn window_toggle_maximize(window: tauri::WebviewWindow) -> bool {
    let is_max = window.is_maximized().unwrap_or(false);
    if is_max {
        let _ = window.unmaximize();
    } else {
        let _ = window.maximize();
    }
    window.is_maximized().unwrap_or(!is_max)
}

#[tauri::command]
fn window_is_maximized(window: tauri::WebviewWindow) -> bool {
    window.is_maximized().unwrap_or(false)
}

#[tauri::command]
fn window_close(window: tauri::WebviewWindow) {
    let _ = window.close();
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let allowed = ["https://muse.ai", "https://chatgpt.com", "https://claude.ai"];
    if !allowed.iter().any(|prefix| url.starts_with(prefix)) {
        return Err(String::from("不支持打开该外部地址"));
    }
    #[cfg(windows)]
    {
        Command::new("cmd")
            .args(["/C", "start", "", &url])
            .creation_flags(0x08000000)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    {
        let _ = url;
    }
    Ok(())
}

fn main() {
    let backend_state = Arc::new((Mutex::new(None), Condvar::new()));
    let daemon_holder: Arc<Mutex<Option<DaemonChild>>> = Arc::new(Mutex::new(None));

    tauri::Builder::default()
        .setup({
            let backend_state = Arc::clone(&backend_state);
            let daemon_holder = Arc::clone(&daemon_holder);
            move |app| {
                let app_handle = app.handle().clone();
                let backend_bg = Arc::clone(&backend_state);
                let daemon_bg = Arc::clone(&daemon_holder);
                std::thread::spawn(move || {
                    #[cfg(windows)]
                    let res = spawn_sociald(&app_handle).map(|(child, url, job)| {
                        (
                            DaemonChild {
                                child: Mutex::new(Some(child)),
                                _job: job,
                            },
                            url,
                        )
                    });
                    #[cfg(not(windows))]
                    let res = spawn_sociald(&app_handle).map(|(child, url)| {
                        (
                            DaemonChild {
                                child: Mutex::new(Some(child)),
                            },
                            url,
                        )
                    });

                    let resolved = match res {
                        Ok((daemon, url)) => {
                            if let Ok(mut guard) = daemon_bg.lock() {
                                *guard = Some(daemon);
                            }
                            Ok(url)
                        }
                        Err(e) => Err(e.to_string()),
                    };

                    let (lock, cvar) = &*backend_bg;
                    if let Ok(mut guard) = lock.lock() {
                        *guard = Some(resolved);
                        cvar.notify_all();
                    }
                });

                // Safety fallback: never leave main window invisible if WebView script stalls
                let reveal_handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(1200));
                    if let Some(w) = reveal_handle.get_webview_window("main") {
                        if !w.is_visible().unwrap_or(true) {
                            let _ = w.show();
                        }
                    }
                });

                app.manage(ManagedDaemon {
                    child: Arc::clone(&daemon_holder),
                });
                app.manage(BackendUrlState {
                    inner: Arc::clone(&backend_state),
                });
                Ok(())
            }
        })
        .invoke_handler(tauri::generate_handler![
            api_base_url,
            window_ready,
            window_minimize,
            window_toggle_maximize,
            window_is_maximized,
            window_close,
            open_external_url
        ])
        .build(tauri::generate_context!())
        .expect("构建 Council Social 桌面窗口失败")
        .run(|app_handle, event| {
            if matches!(event, tauri::RunEvent::Exit | tauri::RunEvent::ExitRequested { .. }) {
                if let Some(state) = app_handle.try_state::<ManagedDaemon>() {
                    if let Ok(mut outer) = state.child.lock() {
                        if let Some(daemon) = outer.take() {
                            if let Ok(mut guard) = daemon.child.lock() {
                                if let Some(mut child) = guard.take() {
                                    let _ = child.kill();
                                    let _ = child.wait();
                                }
                            }
                        }
                    }
                }
            }
        });
}
