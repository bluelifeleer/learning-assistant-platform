import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Adapters } from "./Adapters";

describe("站点适配器页", () => {
  it("说明这些适配器会被插件同步使用", () => {
    const html = renderToString(<Adapters />);

    expect(html).toContain("站点适配器");
    expect(html).toContain("插件会定期同步这里的配置");
    expect(html).toContain("新增适配器");
  });

  it("列出适配器及其域名规则和复用的实现", () => {
    const html = renderToString(<Adapters />);

    expect(html).toContain("适配器列表");
    expect(html).toContain("域名");
    // 表头里的"实现"列对应复用的内置采集实现
    expect(html).toContain("实现");
  });

  it("数据未加载时给出读取中的提示", () => {
    const html = renderToString(<Adapters />);

    expect(html).toContain("正在读取适配器");
  });
});
