import fs from "node:fs";
import path from "node:path";
import { expect, test } from "./fixtures";

const SITE = "http://127.0.0.1:17893/learn/course.html";

const seed = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".tmp", "seed.json"), "utf-8"),
) as { plugin_token: string };

/**
 * 控制台建的站点适配器要能同步到插件并真正生效。
 *
 * 这条链路曾经整条断掉：控制台只往服务端 sites 表写记录，
 * 插件的适配器列表却是编译期写死的三个内置实现，两边从不通信——
 * 表现为"控制台配了适配器，浏览器插件里完全看不到"。
 */
test("控制台的站点适配器会同步到插件并生效", async ({ context, extensionId }) => {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.locator("#apiBaseUrl").fill("http://127.0.0.1:17899/api/v1");
  await options.locator("#apiToken").fill(seed.plugin_token);
  await options.getByRole("button", { name: "保存配置" }).click();
  await expect(options.locator("#status")).toHaveText(/配置已保存/);

  // 点「立即同步」，把控制台的适配器拉到本地
  await options.getByRole("button", { name: "立即同步" }).click();
  await expect(options.locator("#syncStatus")).toContainText("已同步");
  await expect(options.locator("#serverAdapterList")).toContainText("E2E 控制台适配器");

  // 同步下来的适配器要在页面上真正被选中，而不是退回内置实现
  const page = await context.newPage();
  await page.goto(SITE);
  const overlay = page.locator("#learning-assistant-overlay");
  await expect(overlay).toBeVisible({ timeout: 20_000 });
  await expect(overlay).toContainText("适配器: E2E 控制台适配器");
});
