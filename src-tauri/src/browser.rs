use serde_json::json;
use tauri::{
    webview::{NewWindowResponse, PageLoadEvent, PermissionResponse, WebviewBuilder},
    Emitter, EventTarget, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize,
    Position, Rect, Size, Url, Webview, WebviewUrl,
};

fn allowed(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url.username().is_empty()
        && url.password().is_none()
        && url.host_str().is_some_and(|host| {
            !matches!(host.trim_end_matches('.'), "tauri.localhost" | "ipc.localhost" | "asset.localhost")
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
    if [x, y, width, height].into_iter().any(|v| !(0.0..=32_768.0).contains(&v))
        || width < 1.0 || height < 1.0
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

#[tauri::command]
pub async fn browser_view(
    webview: Webview,
    label: String,
    action: String,
    url: Option<String>,
    bounds: Option<[f64; 4]>,
    physical: Option<bool>,
) -> Result<(), String> {
    if webview.label() != "main" || !label.strip_prefix("browser-").is_some_and(|id| {
        !id.is_empty() && id.len() <= 64 && id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
    }) {
        return Err("浏览视图标识无效".into());
    }
    let app = webview.app_handle();
    let is_physical = physical.unwrap_or(false);
    if action == "open" {
        let url = address(url)?;
        let (position, size) = rectangle(bounds, is_physical)?;
        let popup_app = app.clone();
        let popup_label = label.clone();
        let builder = WebviewBuilder::new(&label, WebviewUrl::External(url))
            .incognito(true)
            .disable_drag_drop_handler()
            .on_navigation(allowed_navigation)
            .on_permission_request(|_, _| PermissionResponse::Deny)
            .on_download(|_, _| false)
            .on_new_window(move |url, _| {
                if allowed(&url) {
                    let _ = popup_app.emit_to(EventTarget::webview("main"), "browser-page",
                        json!({ "label": popup_label, "kind": "popup", "url": url.as_str() }));
                }
                NewWindowResponse::Deny
            })
            .on_page_load(|page, payload| {
                if allowed(payload.url()) {
                    let kind = match payload.event() {
                        PageLoadEvent::Started => "started",
                        PageLoadEvent::Finished => "finished",
                    };
                    let _ = page.emit_to(EventTarget::webview("main"), "browser-page",
                        json!({ "label": page.label(), "kind": kind, "url": payload.url().as_str() }));
                }
            })
            .on_document_title_changed(|page, title| {
                let _ = page.emit_to(EventTarget::webview("main"), "browser-page",
                    json!({ "label": page.label(), "kind": "title", "title": title.chars().take(300).collect::<String>() }));
            });
        webview.window().add_child(builder, position, size).map_err(|e| e.to_string())?;
        return Ok(());
    }
    let Some(page) = app.get_webview(&label) else {
        return match action.as_str() {
            "close" | "hide" => Ok(()),
            _ => Err("网页视图已关闭".into()),
        };
    };
    match action.as_str() {
        "close" => page.close(),
        "hide" => page.hide(),
        "bounds" => {
            let (position, size) = rectangle(bounds, is_physical)?;
            page.set_bounds(Rect { position, size }).and_then(|_| page.show())
        }
        "navigate" => page.navigate(address(url)?),
        "reload" => page.reload(),
        _ => return Err("未知浏览视图操作".into()),
    }.map_err(|e| e.to_string())
}
