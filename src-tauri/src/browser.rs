use serde_json::{json, Value};
use std::{
    collections::hash_map::RandomState,
    hash::{BuildHasher, Hasher},
    io::{Read, Write},
    net::TcpListener,
    sync::{atomic::{AtomicBool, Ordering}, mpsc, Arc, Condvar, Mutex},
    time::{Duration, Instant},
};
use tauri::{
    webview::{NewWindowResponse, PageLoadEvent, PermissionResponse, WebviewBuilder},
    AppHandle, Emitter, EventTarget, LogicalPosition, LogicalSize, Manager, PhysicalPosition,
    PhysicalSize, Position, Rect, Size, Url, Webview, WebviewUrl,
};

pub struct BrowserBridgeState {
    user_control: AtomicBool,
    pub active_label: Mutex<Option<String>>,
    pub page_ready: Arc<(Mutex<u64>, Condvar)>,
}

impl BrowserBridgeState {
    pub fn new() -> Self {
        Self {
            user_control: AtomicBool::new(false),
            active_label: Mutex::new(None),
            page_ready: Arc::new((Mutex::new(0), Condvar::new())),
        }
    }
}

fn random_token() -> String {
    let mut out = String::with_capacity(64);
    for _ in 0..4 {
        let mut h = RandomState::new().build_hasher();
        h.write_usize(out.len());
        out.push_str(&format!("{:016x}", h.finish()));
    }
    out
}

fn allowed(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url.username().is_empty()
        && url.password().is_none()
        && url.host_str().is_some_and(|host| {
            !matches!(
                host.trim_end_matches('.'),
                "tauri.localhost" | "ipc.localhost" | "asset.localhost"
            )
        })
}

fn allowed_navigation(url: &Url) -> bool {
    url.as_str() == "about:blank" || allowed(url)
}

fn address(url: Option<String>) -> Result<Url, String> {
    url.and_then(|url| Url::parse(&url).ok())
        .filter(allowed)
        .ok_or_else(|| "内置浏览器仅支持不含凭据的网页地址".into())
}

fn rectangle(bounds: Option<[f64; 4]>, physical: bool) -> Result<(Position, Size), String> {
    let [x, y, width, height] = bounds.ok_or("缺少浏览区域坐标")?;
    if [x, y, width, height]
        .into_iter()
        .any(|v| !(0.0..=32_768.0).contains(&v))
        || width < 1.0
        || height < 1.0
    {
        return Err("浏览区域坐标无效".into());
    }
    if physical {
        Ok((
            Position::Physical(PhysicalPosition::new(x.round() as i32, y.round() as i32)),
            Size::Physical(PhysicalSize::new(width.round() as u32, height.round() as u32)),
        ))
    } else {
        Ok((
            Position::Logical(LogicalPosition::new(x, y)),
            Size::Logical(LogicalSize::new(width, height)),
        ))
    }
}

fn build_child_webview(
    app: &AppHandle,
    label: &str,
    url: Url,
    page_ready: Arc<(Mutex<u64>, Condvar)>,
) -> WebviewBuilder<tauri::Wry> {
    let popup_app = app.clone();
    let popup_label = label.to_string();
    WebviewBuilder::new(label, WebviewUrl::External(url))
        .incognito(true)
        .disable_drag_drop_handler()
        .on_navigation(allowed_navigation)
        .on_permission_request(|_, _| PermissionResponse::Deny)
        .on_download(|_, _| false)
        .on_new_window(move |url, _| {
            if allowed(&url) {
                let _ = popup_app.emit_to(
                    EventTarget::webview("main"),
                    "browser-page",
                    json!({ "label": popup_label, "kind": "popup", "url": url.as_str() }),
                );
            }
            NewWindowResponse::Deny
        })
        .on_page_load(move |page, payload| {
            if allowed(payload.url()) {
                let kind = match payload.event() {
                    PageLoadEvent::Started => "started",
                    PageLoadEvent::Finished => {
                        let (lock, cvar) = &*page_ready;
                        if let Ok(mut seq) = lock.lock() {
                            *seq += 1;
                            cvar.notify_all();
                        }
                        "finished"
                    }
                };
                let _ = page.emit_to(
                    EventTarget::webview("main"),
                    "browser-page",
                    json!({ "label": page.label(), "kind": kind, "url": payload.url().as_str() }),
                );
            }
        })
        .on_document_title_changed(|page, title| {
            let _ = page.emit_to(
                EventTarget::webview("main"),
                "browser-page",
                json!({ "label": page.label(), "kind": "title", "title": title.chars().take(300).collect::<String>() }),
            );
        })
}

#[tauri::command]
pub async fn browser_view(
    webview: Webview,
    label: String,
    action: String,
    url: Option<String>,
    bounds: Option<[f64; 4]>,
    physical: Option<bool>,
) -> Result<(), String> {
    if webview.label() != "main"
        || !label.strip_prefix("browser-").is_some_and(|id| {
            !id.is_empty()
                && id.len() <= 64
                && id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
        })
    {
        return Err("浏览视图标识无效".into());
    }
    let app = webview.app_handle();
    let state = app.state::<BrowserBridgeState>();
    let is_physical = physical.unwrap_or(false);
    if action == "open" {
        let target_url = address(url)?;
        let (position, size) = rectangle(bounds, is_physical)?;
        if let Some(existing) = app.get_webview(&label) {
            existing
                .set_bounds(Rect { position, size })
                .and_then(|_| existing.show())
                .map_err(|e| e.to_string())?;
            if existing
                .url()
                .map(|u| u.as_str() != target_url.as_str())
                .unwrap_or(false)
            {
                existing.navigate(target_url).map_err(|e| e.to_string())?;
            }
            if let Ok(mut active) = state.active_label.lock() {
                *active = Some(label);
            }
            return Ok(());
        }
        let builder = build_child_webview(app, &label, target_url, state.page_ready.clone());
        webview
            .window()
            .add_child(builder, position, size)
            .map_err(|e| e.to_string())?;
        if let Ok(mut active) = state.active_label.lock() {
            *active = Some(label);
        }
        return Ok(());
    }
    let Some(page) = app.get_webview(&label) else {
        return match action.as_str() {
            "close" | "hide" => Ok(()),
            _ => Err("网页视图已关闭".into()),
        };
    };
    match action.as_str() {
        "close" => {
            if let Ok(mut active) = state.active_label.lock() {
                if active.as_deref() == Some(label.as_str()) {
                    *active = None;
                }
            }
            page.close()
        }
        "hide" => page.hide(),
        "bounds" => {
            let (position, size) = rectangle(bounds, is_physical)?;
            if let Ok(mut active) = state.active_label.lock() {
                *active = Some(label);
            }
            page.set_bounds(Rect { position, size })
                .and_then(|_| page.show())
        }
        "navigate" => {
            if let Ok(mut active) = state.active_label.lock() {
                *active = Some(label);
            }
            page.navigate(address(url)?)
        }
        "reload" => page.reload(),
        _ => return Err("未知浏览视图操作".into()),
    }
    .map_err(|e| e.to_string())
}

#[cfg(windows)]
fn eval_in_webview(app: &AppHandle, label: &str, script: &str) -> Result<Value, String> {
    use webview2_com::ExecuteScriptCompletedHandler;
    use windows_core::{HSTRING, PCWSTR};

    let (tx, rx) = mpsc::channel::<Result<Value, String>>();
    let app_handle = app.clone();
    let target_label = label.to_string();
    let js = script.to_string();

    app.run_on_main_thread(move || {
        let Some(page) = app_handle.get_webview(&target_label) else {
            let _ = tx.send(Err("内置浏览器标签页未打开".into()));
            return;
        };
        let tx_outer = tx.clone();
        if let Err(err) = page.with_webview(move |wv| {
            let tx_done = tx_outer.clone();
            let core = match unsafe { wv.controller().CoreWebView2() } {
                Ok(c) => c,
                Err(e) => {
                    let _ = tx_outer.send(Err(format!("WebView2 控制器不可用: {e}")));
                    return;
                }
            };
            let hscript = HSTRING::from(js);
            let handler = ExecuteScriptCompletedHandler::create(Box::new(move |hr, json_str| {
                if let Err(e) = hr {
                    let _ = tx_done.send(Err(format!("页面脚本执行失败: {e}")));
                    return Ok(());
                }
                let parsed = match serde_json::from_str::<String>(&json_str) {
                    Ok(inner) => serde_json::from_str::<Value>(&inner).unwrap_or(Value::String(inner)),
                    Err(_) => serde_json::from_str::<Value>(&json_str).unwrap_or(Value::String(json_str)),
                };
                let _ = tx_done.send(Ok(parsed));
                Ok(())
            }));
            if let Err(e) = unsafe { core.ExecuteScript(PCWSTR(hscript.as_ptr()), &handler) } {
                let _ = tx_outer.send(Err(format!("ExecuteScript 调用失败: {e}")));
            }
        }) {
            let _ = tx.send(Err(err.to_string()));
        }
    })
    .map_err(|e| e.to_string())?;

    rx.recv_timeout(Duration::from_secs(10))
        .map_err(|_| "内置浏览器操作超时".to_string())?
}

#[cfg(not(windows))]
fn eval_in_webview(_app: &AppHandle, _label: &str, _script: &str) -> Result<Value, String> {
    Err("当前平台暂不支持内置浏览器脚本检查".into())
}

const SNAPSHOT_SCRIPT: &str = r#"(() => {
  const isVisible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const s = getComputedStyle(el);
    return s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity) > 0.01;
  };
  document.querySelectorAll('[data-council-ref]').forEach((el) => el.removeAttribute('data-council-ref'));
  const selector = 'a[href],button,input,textarea,select,[role="button"],[role="link"],[role="tab"],[contenteditable="true"]';
  const candidates = Array.from(document.querySelectorAll(selector)).filter(isVisible).slice(0, 60);
  const elements = candidates.map((el, idx) => {
    const ref = 'e' + (idx + 1);
    el.setAttribute('data-council-ref', ref);
    const label = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const item = { ref, tag: el.tagName.toLowerCase(), label };
    if (el.type) item.type = String(el.type);
    if (el.getAttribute('href')) item.href = String(el.getAttribute('href')).slice(0, 160);
    if (el.disabled) item.disabled = true;
    return item;
  });
  const text = (document.body?.innerText || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 10000);
  return JSON.stringify({
    url: location.href,
    title: document.title || '',
    readyState: document.readyState,
    scrollY: Math.round(window.scrollY),
    scrollHeight: Math.round(document.documentElement.scrollHeight),
    innerHeight: Math.round(window.innerHeight),
    text,
    elements
  });
})()"#;

fn ensure_ai_webview(app: &AppHandle, navigate_url: Option<Url>) -> Result<String, String> {
    let (tx, rx) = mpsc::channel::<Result<String, String>>();
    let app_handle = app.clone();

    app.run_on_main_thread(move || {
        let state = app_handle.state::<BrowserBridgeState>();
        let preferred = state
            .active_label
            .lock()
            .ok()
            .and_then(|g| g.clone())
            .filter(|l| app_handle.get_webview(l).is_some());

        if let Some(label) = preferred {
            if let Some(url) = navigate_url {
                if let Some(page) = app_handle.get_webview(&label) {
                    if let Err(e) = page.navigate(url) {
                        let _ = tx.send(Err(e.to_string()));
                        return;
                    }
                }
            }
            let _ = tx.send(Ok(label));
            return;
        }

        let ai_label = "browser-ai".to_string();
        if let Some(existing) = app_handle.get_webview(&ai_label) {
            if let Some(url) = navigate_url {
                if let Err(e) = existing.navigate(url) {
                    let _ = tx.send(Err(e.to_string()));
                    return;
                }
            }
            let _ = tx.send(Ok(ai_label));
            return;
        }

        let Some(url) = navigate_url else {
            let _ = tx.send(Err("内置浏览器尚未打开网页，请先调用 browser_navigate 打开 URL".into()));
            return;
        };
        let Some(main_webview) = app_handle.get_webview("main") else {
            let _ = tx.send(Err("主窗口不可用".into()));
            return;
        };
        let builder = build_child_webview(&app_handle, &ai_label, url, state.page_ready.clone());
        match main_webview.window().add_child(
            builder,
            LogicalPosition::new(0.0, 0.0),
            LogicalSize::new(1280.0, 800.0),
        ) {
            Ok(child) => {
                let _ = child.hide();
                let _ = tx.send(Ok(ai_label));
            }
            Err(e) => {
                let _ = tx.send(Err(e.to_string()));
            }
        }
    })
    .map_err(|e| e.to_string())?;

    rx.recv_timeout(Duration::from_secs(10))
        .map_err(|_| "内置浏览器初始化超时".to_string())?
}

fn wait_for_page_settle(app: &AppHandle, prev_seq: u64, max_wait: Duration) {
    let page_ready = app.state::<BrowserBridgeState>().page_ready.clone();
    let (lock, cvar) = &*page_ready;
    let deadline = Instant::now() + max_wait;
    if let Ok(mut seq) = lock.lock() {
        while *seq == prev_seq {
            let now = Instant::now();
            if now >= deadline {
                break;
            }
            let wait_res = cvar.wait_timeout(seq, deadline - now);
            match wait_res {
                Ok((next, _)) => seq = next,
                Err(_) => break,
            }
        }
    };
}

fn current_page_seq(app: &AppHandle) -> u64 {
    let state = app.state::<BrowserBridgeState>();
    state.page_ready.0.lock().map(|g| *g).unwrap_or(0)
}

#[tauri::command]
pub fn browser_user_control(state: tauri::State<'_, BrowserBridgeState>, paused: Option<bool>) -> bool {
    if let Some(value) = paused {
        state.user_control.store(value, Ordering::SeqCst);
    }
    state.user_control.load(Ordering::SeqCst)
}

fn handle_ai_browser_request(app: &AppHandle, body: &Value) -> Result<Value, String> {
    if browser_user_control(app.state::<BrowserBridgeState>(), None) {
        return Err("用户已接管浏览器，恢复 AI 控制后才能继续操作".into());
    }
    let action = body
        .get("action")
        .and_then(|v| v.as_str())
        .ok_or("缺少浏览器操作类型")?;

    let label;
    let detail;

    match action {
        "navigate" => {
            let raw = body.get("url").and_then(|v| v.as_str()).map(|s| s.to_string());
            let target = address(raw)?;
            detail = target.to_string();
            let seq = current_page_seq(app);
            label = ensure_ai_webview(app, Some(target))?;
            wait_for_page_settle(app, seq, Duration::from_secs(6));
            std::thread::sleep(Duration::from_millis(250));
        }
        "snapshot" => {
            label = ensure_ai_webview(app, None)?;
            detail = "读取页面结构与可交互元素".into();
        }
        "click" => {
            label = ensure_ai_webview(app, None)?;
            let target_ref = body.get("ref").and_then(|v| v.as_str()).unwrap_or("");
            let sel = body.get("selector").and_then(|v| v.as_str()).unwrap_or("");
            let txt = body.get("text").and_then(|v| v.as_str()).unwrap_or("");
            if target_ref.is_empty() && sel.is_empty() && txt.is_empty() {
                return Err("请提供 ref、selector 或 text".into());
            }
            detail = if !target_ref.is_empty() {
                format!("点击 [{target_ref}]")
            } else if !txt.is_empty() {
                format!("点击 \"{txt}\"")
            } else {
                format!("点击 {sel}")
            };
            let seq = current_page_seq(app);
            let script = format!(
                r#"(() => {{
                  const ref = {ref_json};
                  const sel = {sel_json};
                  const txt = {txt_json};
                  let el = ref ? document.querySelector(`[data-council-ref="${{CSS.escape(ref)}}"]`) : null;
                  if (!el && sel) el = document.querySelector(sel);
                  if (!el && txt) {{
                    const q = txt.toLowerCase();
                    el = Array.from(document.querySelectorAll('a,button,[role="button"],[role="link"],[role="tab"],input[type="submit"],input[type="button"]'))
                      .find((n) => (n.innerText || n.value || n.getAttribute('aria-label') || '').toLowerCase().includes(q));
                  }}
                  if (!el) return JSON.stringify({{ ok: false, error: '未找到目标元素' }});
                  el.scrollIntoView({{ block: 'center', behavior: 'instant' }});
                  el.click();
                  return JSON.stringify({{ ok: true, tag: el.tagName.toLowerCase(), label: (el.innerText || el.value || '').trim().slice(0, 80) }});
                }})()"#,
                ref_json = serde_json::to_string(target_ref).unwrap_or_else(|_| "\"\"".into()),
                sel_json = serde_json::to_string(sel).unwrap_or_else(|_| "\"\"".into()),
                txt_json = serde_json::to_string(txt).unwrap_or_else(|_| "\"\"".into()),
            );
            let clicked = eval_in_webview(app, &label, &script)?;
            if clicked.get("ok") == Some(&Value::Bool(false)) {
                return Err(clicked
                    .get("error")
                    .and_then(|v| v.as_str())
                    .unwrap_or("点击失败")
                    .into());
            }
            wait_for_page_settle(app, seq, Duration::from_millis(600));
            std::thread::sleep(Duration::from_millis(250));
        }
        "type" => {
            label = ensure_ai_webview(app, None)?;
            let r#ref = body.get("ref").and_then(|v| v.as_str()).unwrap_or("");
            let sel = body.get("selector").and_then(|v| v.as_str()).unwrap_or("");
            let text = body.get("text").and_then(|v| v.as_str()).ok_or("缺少输入文本")?;
            let submit = body.get("submit").and_then(|v| v.as_bool()).unwrap_or(false);
            if r#ref.is_empty() && sel.is_empty() {
                return Err("请提供目标输入框的 ref 或 selector".into());
            }
            detail = format!("输入文本 ({} 字符){}", text.chars().count(), if submit { " 并提交" } else { "" });
            let seq = current_page_seq(app);
            let script = format!(
                r#"(() => {{
                  const ref = {ref_json};
                  const sel = {sel_json};
                  const text = {text_json};
                  const submit = {submit_bool};
                  let el = ref ? document.querySelector(`[data-council-ref="${{CSS.escape(ref)}}"]`) : null;
                  if (!el && sel) el = document.querySelector(sel);
                  if (!el) return JSON.stringify({{ ok: false, error: '未找到目标输入框' }});
                  el.scrollIntoView({{ block: 'center', behavior: 'instant' }});
                  el.focus();
                  if (el.isContentEditable) {{
                    el.textContent = text;
                  }} else {{
                    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
                    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
                    if (setter) setter.call(el, text);
                    else el.value = text;
                  }}
                  el.dispatchEvent(new Event('input', {{ bubbles: true }}));
                  el.dispatchEvent(new Event('change', {{ bubbles: true }}));
                  if (submit) {{
                    el.dispatchEvent(new KeyboardEvent('keydown', {{ key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }}));
                    el.dispatchEvent(new KeyboardEvent('keyup', {{ key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }}));
                    if (el.form && typeof el.form.requestSubmit === 'function') el.form.requestSubmit();
                    else if (el.form) el.form.submit();
                  }}
                  return JSON.stringify({{ ok: true }});
                }})()"#,
                ref_json = serde_json::to_string(r#ref).unwrap_or_else(|_| "\"\"".into()),
                sel_json = serde_json::to_string(sel).unwrap_or_else(|_| "\"\"".into()),
                text_json = serde_json::to_string(text).unwrap_or_else(|_| "\"\"".into()),
                submit_bool = if submit { "true" } else { "false" },
            );
            let typed = eval_in_webview(app, &label, &script)?;
            if typed.get("ok") == Some(&Value::Bool(false)) {
                return Err(typed
                    .get("error")
                    .and_then(|v| v.as_str())
                    .unwrap_or("输入失败")
                    .into());
            }
            if submit {
                wait_for_page_settle(app, seq, Duration::from_millis(1200));
            } else {
                std::thread::sleep(Duration::from_millis(150));
            }
        }
        "scroll" => {
            label = ensure_ai_webview(app, None)?;
            let dir = body.get("direction").and_then(|v| v.as_str()).unwrap_or("down");
            detail = format!("滚动页面 ({dir})");
            let script = format!(
                r#"(() => {{
                  const dir = {dir_json};
                  const step = Math.round(window.innerHeight * 0.8);
                  if (dir === 'top') window.scrollTo(0, 0);
                  else if (dir === 'bottom') window.scrollTo(0, document.documentElement.scrollHeight);
                  else if (dir === 'up') window.scrollBy(0, -step);
                  else window.scrollBy(0, step);
                  return JSON.stringify({{ ok: true, scrollY: Math.round(window.scrollY) }});
                }})()"#,
                dir_json = serde_json::to_string(dir).unwrap_or_else(|_| "\"down\"".into()),
            );
            let _ = eval_in_webview(app, &label, &script)?;
            std::thread::sleep(Duration::from_millis(150));
        }
        _ => return Err("未知的 AI 浏览器动作".into()),
    }

    let snap = eval_in_webview(app, &label, SNAPSHOT_SCRIPT)?;
    let _ = app.emit_to(
        EventTarget::webview("main"),
        "browser-ai-event",
        json!({
            "label": label,
            "action": action,
            "detail": detail,
            "url": snap.get("url").and_then(|v| v.as_str()).unwrap_or(""),
            "title": snap.get("title").and_then(|v| v.as_str()).unwrap_or(""),
        }),
    );
    Ok(snap)
}

pub fn start_browser_bridge(app: AppHandle) -> Result<(String, String), String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let addr = listener.local_addr().map_err(|e| e.to_string())?;
    let token = random_token();
    let expected = format!("Bearer {token}");

    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { break };
            let app_clone = app.clone();
            let auth_expected = expected.clone();
            std::thread::spawn(move || {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let mut buf = Vec::with_capacity(4096);
                let mut chunk = [0u8; 4096];
                let mut header_end = None;
                let mut content_len = 0usize;
                loop {
                    let Ok(n) = stream.read(&mut chunk) else { return };
                    if n == 0 {
                        break;
                    }
                    buf.extend_from_slice(&chunk[..n]);
                    if header_end.is_none() {
                        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                            header_end = Some(pos + 4);
                            let headers = String::from_utf8_lossy(&buf[..pos]);
                            for line in headers.lines().skip(1) {
                                if let Some((k, v)) = line.split_once(':') {
                                    if k.eq_ignore_ascii_case("content-length") {
                                        content_len = v.trim().parse().unwrap_or(0);
                                    }
                                }
                            }
                        }
                    }
                    if let Some(end) = header_end {
                        if buf.len() >= end + content_len || buf.len() > 65536 {
                            break;
                        }
                    }
                }
                let Some(end) = header_end else { return };
                let head_str = String::from_utf8_lossy(&buf[..end]);
                let first_line = head_str.lines().next().unwrap_or("");
                let authorized = head_str.lines().any(|line| {
                    line.split_once(':')
                        .is_some_and(|(k, v)| k.eq_ignore_ascii_case("authorization") && v.trim() == auth_expected)
                });
                if !first_line.starts_with("POST / ") || !authorized {
                    let _ = stream.write_all(b"HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                    return;
                }
                let body_bytes = &buf[end..buf.len().min(end + content_len)];
                let resp_val = match serde_json::from_slice::<Value>(body_bytes) {
                    Ok(req_json) => match handle_ai_browser_request(&app_clone, &req_json) {
                        Ok(data) => data,
                        Err(err) => json!({ "error": err }),
                    },
                    Err(_) => json!({ "error": "浏览器请求 JSON 无效" }),
                };
                let payload = serde_json::to_vec(&resp_val).unwrap_or_else(|_| b"{\"error\":\"serialize\"}".to_vec());
                let header = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    payload.len()
                );
                let _ = stream.write_all(header.as_bytes());
                let _ = stream.write_all(&payload);
            });
        }
    });

    Ok((format!("http://{addr}/"), token))
}
