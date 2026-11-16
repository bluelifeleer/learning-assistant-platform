import type { ChapterNode, CourseSnapshot, LearningAdapter, PageType, TranscriptSnapshot } from "./types";
import { extractHtmlTextTrackTranscript } from "./textTrackTranscript";
import { extractHtmlVideoSource } from "./videoSource";

/**
 * 服务端下发的站点适配器。
 *
 * 控制台里新增的适配器只有 id 和域名是不够的——插件只能执行自己打包进去的代码，
 * 服务端下发不了新的采集逻辑。所以这里下发的定义是"用哪个内置实现 + 选择器怎么覆盖"：
 *
 * - `base`：复用哪个内置实现（generic-video / generic-dom-course / wencai-school）。
 * - `selectors`：可选的 CSS 选择器覆盖；留空的部分继续沿用内置实现的默认规则。
 *
 * 与本地"自定义站点"的关系：服务端适配器由控制台统一维护、团队共享；
 * 本地自定义站点是这台机器上的个人配置，优先级更高。
 */

/** 内置实现 id → 构造函数。插件端自己知道有哪些内置实现，服务端只引用 id。 */
export const BUILTIN_ADAPTER_IDS = ["generic-video", "generic-dom-course", "wencai-school"] as const;

export type BuiltinAdapterId = (typeof BUILTIN_ADAPTER_IDS)[number];

export interface RemoteAdapterSelectors {
  /** 课程标题选择器 */
  course?: string;
  /** 章节列表选择器 */
  chapter?: string;
  /** 章节 id 所在属性 */
  chapterIdAttribute?: string;
  /** 当前章节选择器 */
  currentChapter?: string;
  /** 字幕选择器 */
  transcript?: string;
  /** 视频选择器 */
  video?: string;
}

export interface RemoteAdapter {
  /** 与服务端 adapter_id 一致；上报采集事件时用它，课程才会归到同一个站点下 */
  id: string;
  name: string;
  /** 域名规则 */
  hosts: string[];
  /** 复用哪个内置实现 */
  base: BuiltinAdapterId;
  /** 选择器覆盖 */
  selectors: RemoteAdapterSelectors;
}

function clean(value: string | null | undefined): string {
  return value?.replace(/\s+/g, " ").trim() ?? "";
}

function safeQuery(document: Document, selector: string): Element | null {
  if (!selector) return null;
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
}

function safeQueryAll(document: Document, selector: string): Element[] {
  if (!selector) return [];
  try {
    return Array.from(document.querySelectorAll(selector));
  } catch {
    return [];
  }
}

/**
 * 域名规则匹配。
 *
 * - `example.com`：匹配 example.com 及其子域名
 * - `*.example.com`：只匹配子域名，不含 example.com 本身
 */
export function matchesHostPattern(url: URL, pattern: string): boolean {
  const host = url.hostname.toLowerCase();
  const rule = pattern.trim().toLowerCase();
  if (!rule) return false;
  if (rule.startsWith("*.")) {
    const suffix = rule.slice(2);
    return host.endsWith(`.${suffix}`) && host.length > suffix.length + 1;
  }
  return host === rule || host.endsWith(`.${rule}`);
}

export function matchesAnyHost(url: URL, hosts: string[]): boolean {
  return hosts.some((pattern) => matchesHostPattern(url, pattern));
}

function chapterFromElement(element: Element, index: number, idAttribute: string): ChapterNode {
  const explicitId = element.getAttribute(idAttribute) || element.getAttribute("data-id") || element.id;
  return {
    externalChapterId: explicitId || `remote-chapter-${index + 1}`,
    title: clean(element.textContent),
    sortOrder: index + 1,
    children: [],
  };
}

/**
 * 用服务端下发的定义组装出一个可执行的适配器。
 *
 * `base` 决定用哪个内置实现；`selectors` 里给了哪一项，就用选择器覆盖哪一项，
 * 没给的沿用内置实现的默认行为。这样"新站点"和"已有站点微调"两种诉求都能覆盖，
 * 又不用服务端下发代码。
 */
export function createRemoteAdapter(
  remote: RemoteAdapter,
  base: LearningAdapter,
): LearningAdapter {
  const selectors = remote.selectors;
  const chapterIdAttribute = selectors.chapterIdAttribute || "data-id";

  const extractChapters = (document: Document): ChapterNode[] => {
    if (!selectors.chapter) return base.extractChapters(document);
    return safeQueryAll(document, selectors.chapter)
      .map((element, index) => chapterFromElement(element, index, chapterIdAttribute))
      .filter((chapter) => chapter.title.length > 0);
  };

  const findVideo = (document: Document): HTMLVideoElement | null => {
    if (!selectors.video) return base.findVideo(document);
    return safeQuery(document, selectors.video) as HTMLVideoElement | null;
  };

  return {
    id: remote.id,
    name: remote.name,
    matches: (url: URL) => matchesAnyHost(url, remote.hosts),
    detectPageType: (document: Document, pageLocation: Location): PageType =>
      base.detectPageType(document, pageLocation),
    extractCourse: (document: Document): CourseSnapshot | null => {
      const title = selectors.course
        ? clean(safeQuery(document, selectors.course)?.textContent)
        : "";
      const fallback = base.extractCourse(document);
      const resolvedTitle = title || fallback?.title || clean(document.title);
      if (!resolvedTitle) return null;
      return {
        externalCourseId: fallback?.externalCourseId ?? `remote:${remote.id}:${location.origin}${location.pathname}`,
        title: resolvedTitle,
        chapters: extractChapters(document),
      };
    },
    extractChapters,
    findVideo,
    extractVideoSource: (document: Document) => extractHtmlVideoSource(document),
    extractTranscript: (document: Document): TranscriptSnapshot | null => {
      if (!selectors.transcript) return base.extractTranscript(document);
      const value = clean(safeQuery(document, selectors.transcript)?.textContent);
      return value ? { text: value, source: "dom-visible-text" } : null;
    },
    extractCurrentChapter: (document: Document): ChapterNode | null => {
      if (!selectors.currentChapter) return base.extractCurrentChapter(document);
      const current = safeQuery(document, selectors.currentChapter);
      if (!current) return extractChapters(document)[0] ?? null;
      const explicitId = current.getAttribute(chapterIdAttribute) || current.getAttribute("data-id") || current.id;
      const title = clean(current.textContent);
      return title ? { externalChapterId: explicitId || "remote-current", title, sortOrder: 0, children: [] } : null;
    },
    getNextChapterHint: (document: Document): Element | null => base.getNextChapterHint(document),
  };
}

/** 解析服务端下发的适配器列表，丢弃不合法或指向未知实现的记录。 */
export function normalizeRemoteAdapters(value: unknown): RemoteAdapter[] {
  if (!Array.isArray(value)) return [];
  const result: RemoteAdapter[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Partial<RemoteAdapter> & { selectors?: Partial<RemoteAdapterSelectors> };
    const id = typeof raw.id === "string" ? raw.id.trim().slice(0, 120) : "";
    const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 200) : "";
    if (!id || !name) continue;
    const hosts = Array.isArray(raw.hosts)
      ? raw.hosts.filter((host): host is string => typeof host === "string").map((host) => host.trim()).filter(Boolean)
      : [];
    if (!hosts.length) continue;
    const base = raw.base;
    if (!base || !BUILTIN_ADAPTER_IDS.includes(base)) continue;
    const rawSelectors = raw.selectors && typeof raw.selectors === "object" ? raw.selectors : {};
    const selectors: RemoteAdapterSelectors = {};
    for (const key of ["course", "chapter", "chapterIdAttribute", "currentChapter", "transcript", "video"] as const) {
      const selector = rawSelectors[key];
      if (typeof selector === "string" && selector.trim()) {
        selectors[key] = selector.trim().slice(0, 200);
      }
    }
    result.push({ id, name, hosts, base, selectors });
  }
  return result;
}
