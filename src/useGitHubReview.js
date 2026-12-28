import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  DEFAULT_GITHUB_SYNC,
  GITHUB_SYNC_STORAGE_KEY,
  fetchGitHubPullRequests,
  validateRepoSlug,
} from "./utils/githubSync";

const errorMessage = (cause) => cause?.message || String(cause);

export function useGitHubReview(active) {
  const [config, setConfig] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(GITHUB_SYNC_STORAGE_KEY) || "{}");
      return {
        ...DEFAULT_GITHUB_SYNC,
        repo: validateRepoSlug(typeof stored?.repo === "string" ? stored.repo : "") || "",
        login: typeof stored?.login === "string" ? stored.login : "",
        autoSync: stored?.autoSync !== false,
      };
    } catch {
      return DEFAULT_GITHUB_SYNC;
    }
  });
  const [account, setAccount] = useState(null);
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountError, setAccountError] = useState("");
  const [deviceCode, setDeviceCode] = useState("");
  const [items, setItems] = useState([]);
  const [syncing, setSyncing] = useState(false);
  const [syncedAt, setSyncedAt] = useState(null);
  const [syncError, setSyncError] = useState("");
  const activeAccountRequest = useRef(false);
  const syncRequest = useRef(null);

  const resetSync = useCallback(() => {
    syncRequest.current = null;
    setItems([]);
    setSyncing(false);
    setSyncedAt(null);
    setSyncError("");
  }, []);

  useEffect(() => {
    localStorage.setItem(GITHUB_SYNC_STORAGE_KEY, JSON.stringify(config));
  }, [config]);

  const readAccount = useCallback(async (login = false) => {
    if (activeAccountRequest.current) return;
    if (!isTauri()) {
      setAccountError("请在 Council 桌面应用中连接本机 GitHub CLI。");
      return;
    }
    activeAccountRequest.current = true;
    resetSync();
    setAccount(null);
    setAccountError("");
    setAccountBusy(true);
    let unlisten;
    try {
      if (login) {
        unlisten = await listen("github-device-code", ({ payload }) => setDeviceCode(payload.code), {
          target: { kind: "Webview", label: "main" },
        });
        await invoke("github_login");
      }
      const profile = await invoke("github_account");
      setConfig((previous) => {
        if (!previous.repo || previous.login === profile?.login) return previous;
        // Bind a legacy repository preference to its first authenticated user.
        if (!previous.login && profile) return { ...previous, login: profile.login };
        return { ...previous, repo: "", login: "" };
      });
      setAccountError("");
      setAccount(profile);
    } catch (cause) {
      setAccountError(errorMessage(cause));
    } finally {
      unlisten?.();
      setDeviceCode("");
      setAccountBusy(false);
      activeAccountRequest.current = false;
    }
  }, [resetSync]);

  useEffect(() => {
    if (active) void readAccount();
    else resetSync();
  }, [active, readAccount, resetSync]);

  const sync = useCallback(async () => {
    if (!active || activeAccountRequest.current || !account || !config.repo || syncRequest.current) return;
    const request = Symbol();
    syncRequest.current = request;
    setSyncError("");
    setSyncing(true);
    try {
      const pulls = await fetchGitHubPullRequests(config.repo, account.login);
      if (syncRequest.current !== request) return;
      if (pulls === null) {
        // The active gh user changed or signed out between refreshes.
        void readAccount();
        return;
      }
      setItems(pulls);
      setSyncedAt(new Date().toLocaleTimeString("zh-CN", { hour12: false }));
    } catch (cause) {
      if (syncRequest.current !== request) return;
      setItems([]);
      setSyncedAt(null);
      setSyncError(errorMessage(cause));
    } finally {
      if (syncRequest.current === request) {
        syncRequest.current = null;
        setSyncing(false);
      }
    }
  }, [active, account, config.repo, readAccount]);

  useEffect(() => {
    void sync();
  }, [sync]);

  useEffect(() => {
    if (!active || !config.autoSync || !config.repo || !account) return;
    const timer = window.setInterval(sync, config.intervalSec * 1000);
    window.addEventListener("focus", sync);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", sync);
    };
  }, [active, account, config, sync]);

  function connect(input) {
    const repo = validateRepoSlug(input);
    if (!repo) {
      setSyncError("仓库格式无效，请输入 owner/repo。");
      return;
    }
    if (repo === config.repo) {
      void sync();
      return;
    }
    resetSync();
    setConfig((previous) => ({ ...previous, repo, login: account.login }));
  }

  function disconnect() {
    resetSync();
    setConfig((previous) => ({ ...previous, repo: "", login: "" }));
  }

  function setAutoSync(autoSync) {
    setConfig((previous) => ({ ...previous, autoSync }));
  }

  async function openAuthorizationPage() {
    try {
      await invoke("github_open_device");
    } catch (cause) {
      setAccountError(errorMessage(cause));
    }
  }

  return {
    config, account, accountBusy, accountError, deviceCode,
    items, syncing, syncedAt, syncError, connect, disconnect, setAutoSync, sync,
    refreshAccount: () => readAccount(),
    login: () => readAccount(true),
    openAuthorizationPage,
  };
}
