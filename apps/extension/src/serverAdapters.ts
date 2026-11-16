import { normalizeRemoteAdapters, type RemoteAdapter } from "./adapters/remoteAdapter";
import { isValidApiBaseUrl, loadExtensionConfig, type ExtensionConfig } from "./config";

const DEFAULT_TIMEOUT_MS = 15_000;

export interface AdapterSyncResult {
  /** 本次同步后本地持有的适配器数量 */
  count: number;
  /** 同步是否真的请求了服务端（没配 Token 时为 false） */
  attempted: boolean;
}

/**
 * 从服务端拉取站点适配器并写入本地存储。
 *
 * 控制台里新增的适配器只有到了插件本地才真正生效——这一步就是那条通道。
 * 拉不到（没配 Token / 服务端没起 / 网络断）时保留上一次的结果，
 * 不能因为一次失败就把用户已有的适配器清空。
 */
export async function syncServerAdapters(
  config: ExtensionConfig,
  deps: {
    fetch?: (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
    loadConfig?: () => Promise<ExtensionConfig>;
    saveConfig?: (config: ExtensionConfig) => Promise<void>;
  } = {},
): Promise<AdapterSyncResult> {
  const loadConfig = deps.loadConfig ?? loadExtensionConfig;
  const current = await loadConfig();
  const token = current.apiToken.trim();
  if (!token || !isValidApiBaseUrl(current.apiBaseUrl)) {
    return { count: current.serverAdapters?.length ?? 0, attempted: false };
  }

  const send = deps.fetch ?? fetch;
  const response = await send(`${current.apiBaseUrl.replace(/\/$/, "")}/plugin/adapters`, {
    method: "GET",
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`拉取站点适配器失败: HTTP ${response.status}`);
  }
  const payload = (await response.json()) as { items?: unknown };
  const adapters = normalizeRemoteAdapters(Array.isArray(payload?.items) ? payload.items : payload);

  const saveConfig = deps.saveConfig ?? saveServerAdaptersToStorage;
  await saveConfig({ ...current, serverAdapters: adapters });
  return { count: adapters.length, attempted: true };
}

/** 只更新存储里的服务端适配器，不动用户的其它配置。 */
export async function saveServerAdaptersToStorage(config: ExtensionConfig): Promise<void> {
  await chrome.storage.local.set({ serverAdapters: config.serverAdapters ?? [] });
}

/** 读取本地已同步的适配器。 */
export async function loadServerAdapters(): Promise<RemoteAdapter[]> {
  const config = await loadExtensionConfig();
  return config.serverAdapters ?? [];
}
