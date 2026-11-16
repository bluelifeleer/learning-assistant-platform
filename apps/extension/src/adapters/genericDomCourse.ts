import type { ChapterNode, CourseSnapshot, LearningAdapter, PageType, TranscriptSnapshot } from "./types";
import { extractHtmlTextTrackTranscript } from "./textTrackTranscript";
import { extractHtmlVideoSource } from "./videoSource";

function clean(value: string | null | undefined): string {
  return value?.replace(/\s+/g, " ").trim() ?? "";
}

/**
 * 导航/页脚等"整站菜单"里的列表项不是章节。
 *
 * 早期实现对页面上所有 li 一视同仁地当章节，于是门户站（华为开发者学堂、
 * 各类文档站）会采集出上百条"章节"——工具名、导航项、页脚链接全在里面。
 *
 * 判断依据有两层：
 * 1. 元素自身或最近祖先带导航语义（nav/menu/footer/header…）→ 排除；
 * 2. 但向上查找时一旦命中"课程目录"容器（chapter/catalog/lesson/course…）
 *    就停下——真实站点的目录容器经常也叫 menu（华为的
 *    `div.menu.navigation-bar-mooc`），一刀切会把真章节也误伤。
 */
const NAVIGATION_PATTERN = /nav|menu|footer|header|breadcrumb|sidebar|toolbar|topbar|banner|submenu|secmenu/i;
const CATALOG_PATTERN = /chapter|catalog|lesson|course|curriculum|sylabus|toc/i;

/** 这些标签本身就在导航/页脚语义里。 */
const NAVIGATION_TAGS = new Set(["nav", "header", "footer", "aside", "menu"]);

function hasNavigationMarker(element: Element): boolean {
  if (NAVIGATION_TAGS.has(element.tagName.toLowerCase())) return true;
  const marker = `${element.getAttribute("class") ?? ""} ${element.getAttribute("id") ?? ""}`;
  return NAVIGATION_PATTERN.test(marker);
}

/** 判断元素是否位于导航/页脚这类整站容器内。 */
function isInsideNavigation(element: Element): boolean {
  if (hasNavigationMarker(element)) return true;
  let node = element.parentElement;
  while (node) {
    const marker = `${node.getAttribute("class") ?? ""} ${node.getAttribute("id") ?? ""}`;
    // 先遇到课程目录就停：再往上的导航特征与章节无关
    if (CATALOG_PATTERN.test(marker)) return false;
    if (hasNavigationMarker(node)) return true;
    node = node.parentElement;
  }
  return false;
}

/**
 * 收集章节列表项。
 *
 * 只认"课程目录"里的条目：`li` / `[role='treeitem']` / `.chapter` / `.section`，
 * 但要排除导航容器里的列表项——否则门户站会采集出整站菜单。
 */
function collectListItems(document: Document): ChapterNode[] {
  return Array.from(document.querySelectorAll("li, [role='treeitem'], .chapter, .section"))
    .filter((element) => !isInsideNavigation(element))
    .map((element, index) => ({
      externalChapterId: element.getAttribute("data-id") || `${index + 1}`,
      title: clean(element.textContent),
      sortOrder: index + 1,
      children: [],
    }))
    .filter((item) => item.title.length > 0)
    .slice(0, 200);
}

export const genericDomCourseAdapter: LearningAdapter = {
  id: "generic-dom-course",
  name: "Generic DOM Course",
  matches: (url: URL) => /learn|study|lesson|courseware/i.test(url.href),
  detectPageType: (document: Document): PageType => {
    if (document.querySelector("video")) return "player";
    if (collectListItems(document).length > 0) return "courseware";
    return "course";
  },
  extractCourse: (document: Document): CourseSnapshot | null => {
    const title = clean(document.querySelector("h1, h2, title")?.textContent) || clean(document.title);
    if (!title) return null;
    return { externalCourseId: location.origin + location.pathname, title, chapters: collectListItems(document) };
  },
  extractChapters: collectListItems,
  findVideo: (document: Document): HTMLVideoElement | null => document.querySelector("video"),
  extractVideoSource: extractHtmlVideoSource,
  extractTranscript: (document: Document): TranscriptSnapshot | null => {
    const textTrack = extractHtmlTextTrackTranscript(document);
    if (textTrack) return textTrack;
    const value = clean(document.querySelector("[aria-live], .subtitle, .caption, .captions")?.textContent);
    return value ? { text: value, source: "dom-visible-text" } : null;
  },
  extractCurrentChapter: (document: Document): ChapterNode | null => collectListItems(document)[0] ?? null,
  getNextChapterHint: (document: Document): Element | null => document.querySelector("li:not(.active), [role='treeitem']:not([aria-selected='true'])"),
};
