import { afterEach, describe, expect, it, vi } from "vitest";
import { genericDomCourseAdapter } from "../adapters/genericDomCourse";

/**
 * 门户站的真实结构（取自华为开发者学堂课程页）：
 * 顶部导航、页脚工具链接和课程目录都用列表结构，只有课程目录里的才是章节。
 *
 * fixture 用 parentElement 链模拟 DOM 祖先关系（护栏就是沿这条链向上找）。
 */
function listItem(textContent: string, id: string | null, ancestors: Array<{ tagName: string; className: string }>): unknown {
  let node: unknown = null;
  for (const ancestor of [...ancestors].reverse()) {
    node = {
      tagName: ancestor.tagName,
      getAttribute: (name: string) => (name === "class" ? ancestor.className : null),
      parentElement: node,
    };
  }
  return {
    textContent,
    tagName: "LI",
    getAttribute: (name: string) => (name === "data-id" ? id : null),
    parentElement: node,
  };
}

function documentOf(items: unknown[]): Document {
  return {
    title: "3DGS端侧重建-华为开发者学堂",
    querySelector: (selector: string) => (selector === "h1" ? { textContent: "3DGS端侧重建" } : null),
    querySelectorAll: (selector: string) => {
      if (selector !== "li, [role='treeitem'], .chapter, .section") return [];
      return items as never[];
    },
  } as unknown as Document;
}

describe("generic-dom-course 章节提取", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("不会把整站导航和页脚链接当成章节", () => {
    const document_ = documentOf([
      // 顶部导航：整站菜单，不是章节
      listItem("入门", null, [{ tagName: "DIV", className: "navItem flex ac" }, { tagName: "DIV", className: "header-menu" }]),
      listItem("设计", null, [{ tagName: "DIV", className: "navItem flex ac" }, { tagName: "DIV", className: "header-menu" }]),
      // 页脚工具链接：整站菜单，不是章节
      listItem("ArkTS", null, [{ tagName: "UL", className: "footer-tools" }, { tagName: "DIV", className: "footer" }]),
      // 课程目录：真正的章节
      listItem("重建三维场景（C/C++）", "l1", [{ tagName: "DIV", className: "level2 pl-28" }, { tagName: "DIV", className: "chapter-items" }]),
      listItem("光线追踪原理", "l2", [{ tagName: "DIV", className: "level2 pl-28" }, { tagName: "DIV", className: "chapter-items" }]),
    ]);

    const chapters = genericDomCourseAdapter.extractChapters(document_);

    expect(chapters.map((chapter) => chapter.title)).toEqual(["重建三维场景（C/C++）", "光线追踪原理"]);
  });

  it("排除位于导航语义标签内的列表项", () => {
    const document_ = documentOf([
      listItem("入门", null, [{ tagName: "NAV", className: "top-nav" }]),
    ]);

    expect(genericDomCourseAdapter.extractChapters(document_)).toEqual([]);
  });

  it("课程目录容器即使叫 menu 也不会被误当成导航排除", () => {
    // 华为开发者学堂的目录容器是 div.menu.navigation-bar-mooc，
    // 按"含 menu 就排除"一刀切会把真章节也丢掉
    const document_ = documentOf([
      listItem("重建三维场景（C/C++）", "l1", [
        { tagName: "DIV", className: "level2 pl-28 pointer" },
        { tagName: "DIV", className: "chapter-items" },
        { tagName: "DIV", className: "menu navigation-bar-mooc sticky" },
      ]),
    ]);

    expect(genericDomCourseAdapter.extractChapters(document_)).toHaveLength(1);
  });

  it("课程目录不在导航容器里时照常提取", () => {
    vi.stubGlobal("location", new URL("https://example.com/course/1"));
    const document_ = documentOf([
      listItem("第一章", "c1", [{ tagName: "UL", className: "course-list" }]),
      listItem("第二章", "c2", [{ tagName: "UL", className: "course-list" }]),
    ]);

    const course = genericDomCourseAdapter.extractCourse(document_);

    expect(course?.chapters.map((chapter) => chapter.externalChapterId)).toEqual(["c1", "c2"]);
  });
});
