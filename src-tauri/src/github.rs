use serde_json::{json, Value};
use std::{io::ErrorKind, process::Stdio, time::Duration};
use tauri::Emitter;
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::Command,
    time::timeout,
};

fn gh() -> Command {
    let mut command = Command::new(if cfg!(windows) { "gh.exe" } else { "gh" });
    command
        // Each command pins --hostname. GH_HOST can make gh consult a different
        // keyring entry even when the selected configuration has no account.
        .env_remove("GH_HOST")
        .env("GH_PROMPT_DISABLED", "1")
        .env("GH_NO_UPDATE_NOTIFIER", "1")
        .env("GH_NO_EXTENSION_UPDATE_NOTIFIER", "1")
        .env("NO_COLOR", "1")
        .env_remove("GH_DEBUG")
        .env_remove("GH_FORCE_TTY")
        .stdin(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000);
    command
}

fn spawn_error(error: std::io::Error) -> String {
    if error.kind() == ErrorKind::NotFound {
        "未找到 GitHub CLI（gh）。请安装 gh 后重启 Council。".into()
    } else {
        "无法启动 GitHub CLI（gh）。".into()
    }
}

const LOGIN_EXPIRED: &str = "GitHub 登录已失效，请在 PR 评审页重新登录。";

fn api_error(stderr: &[u8]) -> String {
    let detail = String::from_utf8_lossy(stderr).to_ascii_lowercase();
    if detail.contains("rate limit") || detail.contains("http 429") {
        "GitHub 请求达到频率限制，请稍后刷新。"
    } else if detail.contains("http 401") || detail.contains("bad credentials") {
        LOGIN_EXPIRED
    } else if detail.contains("auth login") {
        "请先登录 GitHub 账号。"
    } else if detail.contains("http 403") || detail.contains("resource not accessible") {
        "当前 GitHub 账号无权读取这些数据，请检查仓库权限或组织授权。"
    } else if detail.contains("http 404") || detail.contains("could not resolve to a repository") {
        "找不到 GitHub 仓库或 PR，请检查仓库名称及账号权限。"
    } else if detail.contains("http 5") {
        "GitHub 服务暂时不可用，请稍后刷新。"
    } else if ["dial tcp", "timeout", "no such host", "proxyconnect", "tls", "connection", "network", "lookup "]
        .iter().any(|part| detail.contains(part))
    {
        "无法连接 GitHub，请检查网络或代理后刷新。"
    } else {
        "GitHub 请求失败，请检查 gh 登录状态及仓库权限后刷新。"
    }
    .into()
}

async fn api(args: &[&str]) -> Result<Value, String> {
    let output = timeout(
        Duration::from_secs(15),
        gh().args(["api", "--hostname", "github.com"]).args(args).output(),
    )
    .await
    .map_err(|_| "GitHub 请求超时，请检查网络后刷新。".to_string())?
    .map_err(spawn_error)?;
    if !output.status.success() {
        // gh uses exit code 4 when the selected configuration has no account.
        if output.status.code() == Some(4) {
            return Ok(Value::Null);
        }
        return Err(api_error(&output.stderr));
    }
    serde_json::from_slice(&output.stdout).map_err(|_| "GitHub 返回的数据格式无效。".into())
}

fn split_repo(repo: &str) -> Result<(&str, &str), String> {
    repo.split_once('/')
        .filter(|(owner, name)| {
            !owner.is_empty()
                && owner.len() <= 39
                && owner.as_bytes()[0].is_ascii_alphanumeric()
                && owner.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
                && !name.is_empty()
                && name.len() <= 100
                && !matches!(*name, "." | "..")
                && name.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        })
        .ok_or_else(|| "仓库格式无效，请输入 owner/repo。".into())
}

#[tauri::command]
pub async fn github_account() -> Result<Value, String> {
    // auth status can misreport connectivity failures as invalid credentials.
    // The authenticated viewer query checks login and loads the profile in one request.
    api(&[
        "graphql", "-f",
        "query={viewer{login name repositories(first:20,orderBy:{field:PUSHED_AT,direction:DESC},affiliations:[OWNER,COLLABORATOR,ORGANIZATION_MEMBER]){nodes{nameWithOwner}}}}",
        "--jq", ".data.viewer | {login,name,repositories:[.repositories.nodes[].nameWithOwner]}",
    ]).await
}

#[tauri::command]
pub async fn github_pulls(repo: String) -> Result<Value, String> {
    let (owner, name) = split_repo(&repo)?;
    let snapshot = api(&[
        "graphql", "-f",
        "query=query($owner:String!,$name:String!){viewer{login} repository(owner:$owner,name:$name){nameWithOwner pullRequests(first:8,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{number title body state isDraft url updatedAt mergedAt author{login} headRefName headRefOid baseRefName additions deletions changedFiles commits(last:1){nodes{commit{statusCheckRollup{contexts(first:30){totalCount pageInfo{hasNextPage} nodes{... on CheckRun{status conclusion} ... on StatusContext{state}}}}}}}}}}}",
        "-f", &format!("owner={owner}"), "-f", &format!("name={name}"),
        "--jq", ".data | {login:.viewer.login,repo:.repository.nameWithOwner,pulls:.repository.pullRequests.nodes}",
    ]).await;
    // As with an account switch, refresh the profile to display the login form.
    let snapshot = match snapshot {
        Err(message) if message == LOGIN_EXPIRED => return Ok(Value::Null),
        result => result?,
    };
    if !snapshot.is_null() && !snapshot["pulls"].is_array() {
        return Err("找不到 GitHub 仓库，请检查仓库名称及账号权限。".into());
    }
    Ok(snapshot)
}

#[tauri::command]
pub async fn github_pr_files(repo: String, number: u32) -> Result<Value, String> {
    split_repo(&repo)?;
    if number == 0 {
        return Err("PR 编号无效。".into());
    }
    let files = api(&[
        &format!("repos/{repo}/pulls/{number}/files?per_page=6"),
        "--jq", "map({filename,additions,deletions,patch:(.patch // \"\" | .[0:32000])})",
    ]).await?;
    if files.is_null() {
        return Err("请刷新账号并重新登录 GitHub。".into());
    }
    Ok(files)
}

fn device_code(line: &str) -> Option<&str> {
    let code = line.trim().strip_prefix("! First copy your one-time code: ")?.trim();
    (code.len() == 9 && code.bytes().enumerate().all(|(i, b)| {
        if i == 4 { b == b'-' } else { b.is_ascii_uppercase() || b.is_ascii_digit() }
    })).then_some(code)
}

#[tauri::command]
pub async fn github_login(app: tauri::AppHandle) -> Result<(), String> {
    let mut child = gh().args([
        "auth", "login", "--hostname", "github.com", "--web",
        "--git-protocol", "https", "--skip-ssh-key",
    ])
    .stdout(Stdio::null())
    .stderr(Stdio::piped())
    .spawn()
    .map_err(spawn_error)?;
    let stderr = child.stderr.take().ok_or("无法读取 GitHub 登录状态。")?;
    timeout(Duration::from_secs(600), async {
        let mut lines = BufReader::new(stderr).lines();
        let mut diagnostic = String::new();
        while let Some(line) = lines.next_line().await.map_err(|_| "无法读取 GitHub 登录状态。")? {
            if let Some(code) = device_code(&line) {
                let _ = app.emit_to(tauri::EventTarget::webview("main"), "github-device-code", json!({ "code": code }));
            }
            if diagnostic.len() < 2048 {
                diagnostic.push_str(&line);
                diagnostic.push('\n');
            }
        }
        if child.wait().await.map_err(|_| "无法读取 GitHub 登录结果。")?.success() {
            Ok(())
        } else {
            Err(api_error(diagnostic.as_bytes()))
        }
    }).await.map_err(|_| "GitHub 授权已超时，请重新登录。".to_string())?
}

#[tauri::command]
pub fn github_open_device() -> Result<(), String> {
    const URL: &str = "https://github.com/login/device";
    #[cfg(windows)]
    let result = std::process::Command::new("explorer.exe").arg(URL).spawn();
    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("open").arg(URL).spawn();
    #[cfg(all(not(windows), not(target_os = "macos")))]
    let result = std::process::Command::new("xdg-open").arg(URL).spawn();
    result.map(|_| ()).map_err(|_| "无法打开系统浏览器，请手动访问 github.com/login/device。".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn separates_login_network_and_permission_errors_without_forwarding_stderr() {
        for (input, expected) in [
            ("To get started with GitHub CLI, please run: gh auth login", "请先登录"),
            ("Bad credentials (HTTP 401)", "登录已失效"),
            ("proxyconnect tcp: dial tcp 127.0.0.1:1", "网络或代理"),
            ("Could not resolve to a Repository", "找不到"),
            ("Resource not accessible by integration (HTTP 403)", "无权读取"),
            ("API rate limit exceeded (HTTP 403)", "频率限制"),
            ("HTTP 503", "服务暂时不可用"),
        ] {
            let result = api_error(format!("{input} private-diagnostic").as_bytes());
            assert!(result.contains(expected), "{result}");
            assert!(!result.contains("private-diagnostic"));
        }
        assert!(spawn_error(std::io::Error::from(ErrorKind::NotFound)).contains("请安装 gh"));
    }

    #[test]
    fn accepts_only_repository_slugs_and_device_codes() {
        assert_eq!(split_repo("org-a/repo.v2"), Ok(("org-a", "repo.v2")));
        for repo in ["org/..", "org/a/b", "-x/a", "org/a?foo", "https://github.com/o/r"] {
            assert!(split_repo(repo).is_err(), "{repo}");
        }
        assert_eq!(device_code("! First copy your one-time code: AB21-CD34"), Some("AB21-CD34"));
        assert_eq!(device_code("! First copy your one-time code: ghp_secret"), None);
    }
}
