import { afterEach, describe, expect, it, vi } from "vitest";
import { genericVideoAdapter } from "../adapters/genericVideo";
import { createRemoteAdapter, matchesHostPattern, normalizeRemoteAdapters, type RemoteAdapter } from "../adapters/remoteAdapter";
import { isAllowedByServerDomainFilter, pickAdapter, resolveListeningAdapter } from "../adapters/registry";

const remote: RemoteAdapter = {
  id: "huawei-development-video",
  name: "华为开发学习视频",
  hosts: ["developer.huawei.com"],
  base: "generic-video",
  selectors: {},
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("host pattern matching", () => {
  it("matches the domain itself and its subdomains", () => {
    expect(matchesHostPattern(new URL("https://developer.huawei.com/course/1"), "developer.huawei.com")).toBe(true);
    expect(matchesHostPattern(new URL("https://learn.developer.huawei.com/course/1"), "developer.huawei.com")).toBe(true);
    expect(matchesHostPattern(new URL("https://huawei.com/course/1"), "developer.huawei.com")).toBe(false);
  });

  it("treats a leading wildcard as subdomains only", () => {
    expect(matchesHostPattern(new URL("https://learn.example.com/"), "*.example.com")).toBe(true);
    expect(matchesHostPattern(new URL("https://example.com/"), "*.example.com")).toBe(false);
  });

  it("ignores case and surrounding whitespace", () => {
    expect(matchesHostPattern(new URL("https://Developer.Huawei.com/"), "  developer.huawei.com ")).toBe(true);
  });
});

describe("remote adapter", () => {
  it("matches only the configured hosts", () => {
    const adapter = createRemoteAdapter(remote, genericVideoAdapter);

    expect(adapter.matches(new URL("https://developer.huawei.com/course/1"))).toBe(true);
    expect(adapter.matches(new URL("https://other.example.com/course/1"))).toBe(false);
  });

  it("reuses the built-in implementation when no selector is given", () => {
    vi.stubGlobal("location", new URL("https://developer.huawei.com/course/1"));
    const adapter = createRemoteAdapter(remote, genericVideoAdapter);
    const document_ = {
      title: "华为课程",
      querySelector: (selector: string) => (selector === "h1" ? { textContent: "华为开发学习视频" } : null),
      querySelectorAll: () => [],
    } as unknown as Document;

    const course = adapter.extractCourse(document_);

    expect(course?.title).toBe("华为开发学习视频");
    expect(course?.externalCourseId).toBe("https://developer.huawei.com/course/1");
  });

  it("lets selectors override the built-in extraction", () => {
    vi.stubGlobal("location", new URL("https://developer.huawei.com/course/1"));
    const adapter = createRemoteAdapter(
      {
        ...remote,
        selectors: { course: "h1.custom-title", chapter: ".lesson-list li", chapterIdAttribute: "data-lesson" },
      },
      genericVideoAdapter,
    );
    const chapters = [
      { textContent: "第一章", getAttribute: (name: string) => (name === "data-lesson" ? "l1" : null), id: "" },
      { textContent: "第二章", getAttribute: (name: string) => (name === "data-lesson" ? "l2" : null), id: "" },
    ];
    const document_ = {
      title: "页面标题",
      querySelector: (selector: string) => (selector === "h1.custom-title" ? { textContent: "自定义标题" } : null),
      querySelectorAll: (selector: string) => (selector === ".lesson-list li" ? chapters : []),
    } as unknown as Document;

    const course = adapter.extractCourse(document_);

    expect(course?.title).toBe("自定义标题");
    expect(course?.chapters.map((chapter) => chapter.externalChapterId)).toEqual(["l1", "l2"]);
  });

  it("reports the server side adapter id so courses land on the right site", () => {
    const adapter = createRemoteAdapter(remote, genericVideoAdapter);
    expect(adapter.id).toBe("huawei-development-video");
    expect(adapter.name).toBe("华为开发学习视频");
  });
});

describe("normalizeRemoteAdapters", () => {
  it("keeps valid entries and drops broken ones", () => {
    const result = normalizeRemoteAdapters([
      remote,
      { id: "", name: "没有 id", hosts: ["a.com"], base: "generic-video" },
      { id: "no-hosts", name: "没有域名", hosts: [], base: "generic-video" },
      { id: "unknown-base", name: "未知实现", hosts: ["a.com"], base: "not-a-real-adapter" },
      { id: "ok", name: "正常", hosts: ["a.com"], base: "generic-dom-course", selectors: { course: "h1" } },
    ]);

    expect(result.map((item) => item.id)).toEqual(["huawei-development-video", "ok"]);
    expect(result[1].selectors).toEqual({ course: "h1" });
  });

  it("returns an empty list for a non-list payload", () => {
    expect(normalizeRemoteAdapters(undefined)).toEqual([]);
    expect(normalizeRemoteAdapters({ items: [] })).toEqual([]);
  });
});

describe("adapter selection with server adapters", () => {
  it("prefers a server adapter over the generic built-in on the same site", () => {
    const adapter = pickAdapter(new URL("https://developer.huawei.com/course/1"), ["generic-video"], [], [remote]);
    expect(adapter?.id).toBe("huawei-development-video");
  });

  it("keeps local custom sites ahead of server adapters", () => {
    const localCustom = {
      id: "custom-local",
      name: "本地站点",
      domain: "developer.huawei.com",
      courseSelector: "h1",
      chapterSelector: "li",
    };
    const adapter = pickAdapter(new URL("https://developer.huawei.com/course/1"), ["generic-video"], [localCustom], [remote]);
    expect(adapter?.id).toBe("custom-local");
  });

  it("does not let built-in adapters listen outside the server domain list", () => {
    const enabled = ["generic-video", "generic-dom-course", "wencai-school"];
    expect(pickAdapter(new URL("https://training.example.com/lesson/1"), enabled, [], [remote])).toBeNull();
    expect(pickAdapter(new URL("https://learning.wencaischool.net/openlearning/console/"), enabled, [], [remote])).toBeNull();
    expect(pickAdapter(new URL("https://developer.huawei.com/course/1"), enabled, [], [remote])?.id).toBe("huawei-development-video");
  });

  it("still uses built-in adapters when the server has not configured any domain", () => {
    const adapter = pickAdapter(new URL("https://training.example.com/lesson/1"), ["generic-video"], [], []);
    expect(adapter?.id).toBe("generic-video");
  });

  it("keeps a local custom site even when it is outside the server domain list", () => {
    const localCustom = {
      id: "custom-local",
      name: "本地站点",
      domain: "school.example.com",
      courseSelector: "h1",
      chapterSelector: "li",
    };
    const adapter = pickAdapter(
      new URL("https://school.example.com/lesson/1"),
      ["generic-video"],
      [localCustom],
      [remote],
    );
    expect(adapter?.id).toBe("custom-local");
  });

  it("does not use article capture on sites outside the server domain list", () => {
    const outside = resolveListeningAdapter(
      new URL("https://docs.example.com/guide"),
      ["generic-video"],
      [],
      [remote],
      true,
    );
    const inside = resolveListeningAdapter(
      new URL("https://developer.huawei.com/docs/guide"),
      [],
      [],
      [remote],
      true,
    );
    const withoutServerDomains = resolveListeningAdapter(
      new URL("https://docs.example.com/guide"),
      [],
      [],
      [],
      true,
    );
    expect(outside).toBeNull();
    expect(inside?.id).toBe("huawei-development-video");
    expect(withoutServerDomains?.id).toBe("generic-article");
    expect(isAllowedByServerDomainFilter(new URL("https://news.example.com/"), [])).toBe(true);
    expect(isAllowedByServerDomainFilter(new URL("https://news.example.com/"), [remote])).toBe(false);
  });

  it("ignores server adapters pointing at an unknown implementation", () => {
    // 用一个内置 generic-video 本来就能匹配的 URL，才能验证"退回到内置实现"
    const adapter = pickAdapter(
      new URL("https://developer.huawei.com/training/course/1"),
      ["generic-video"],
      [],
      [{ ...remote, base: "not-a-real-adapter" as never }],
    );
    expect(adapter?.id).toBe("generic-video");
  });
});
