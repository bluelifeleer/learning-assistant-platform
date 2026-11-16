import { describe, expect, it, vi } from "vitest";
import { syncServerAdapters } from "../serverAdapters";
import type { ExtensionConfig } from "../config";

const baseConfig: ExtensionConfig = {
  apiBaseUrl: "http://127.0.0.1:17890/api/v1",
  apiToken: "lap_token",
  enabledAdapters: ["generic-video"],
  customAdapters: [],
  serverAdapters: [],
};

const payload = {
  items: [
    {
      id: "huawei-development-video",
      name: "华为开发学习视频",
      hosts: ["developer.huawei.com"],
      base: "generic-video",
      selectors: {},
    },
  ],
};

describe("syncServerAdapters", () => {
  it("pulls adapters from the server and stores them", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => payload });
    const saveConfig = vi.fn().mockResolvedValue(undefined);

    const result = await syncServerAdapters(baseConfig, {
      fetch: fetchMock,
      loadConfig: async () => baseConfig,
      saveConfig,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:17890/api/v1/plugin/adapters",
      expect.objectContaining({
        method: "GET",
        headers: { authorization: "Bearer lap_token" },
      }),
    );
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        serverAdapters: [
          {
            id: "huawei-development-video",
            name: "华为开发学习视频",
            hosts: ["developer.huawei.com"],
            base: "generic-video",
            selectors: {},
          },
        ],
      }),
    );
    expect(result).toEqual({ count: 1, attempted: true });
  });

  it("skips the request when no token is configured", async () => {
    const fetchMock = vi.fn();
    const saveConfig = vi.fn();

    const result = await syncServerAdapters(
      { ...baseConfig, apiToken: "" },
      { fetch: fetchMock, loadConfig: async () => ({ ...baseConfig, apiToken: "" }), saveConfig },
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(saveConfig).not.toHaveBeenCalled();
    expect(result.attempted).toBe(false);
  });

  it("reports a server error instead of pretending the sync worked", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });

    await expect(
      syncServerAdapters(baseConfig, { fetch: fetchMock, loadConfig: async () => baseConfig }),
    ).rejects.toThrow("500");
  });

  it("keeps the previous adapters when the request fails", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("network down"));
    const saveConfig = vi.fn();

    await expect(
      syncServerAdapters(baseConfig, { fetch: fetchMock, loadConfig: async () => baseConfig, saveConfig }),
    ).rejects.toThrow("network down");
    // 拉不到就保留上一次的结果，不能把用户已有的适配器清空
    expect(saveConfig).not.toHaveBeenCalled();
  });
});
