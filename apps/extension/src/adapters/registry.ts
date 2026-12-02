import type { CustomAdapterConfig } from "../config";
import { createCustomAdapter } from "./customAdapter";
import { genericArticleAdapter } from "./genericArticle";
import { genericDomCourseAdapter } from "./genericDomCourse";
import { genericVideoAdapter } from "./genericVideo";
import { createRemoteAdapter, matchesAnyHost, type RemoteAdapter } from "./remoteAdapter";
import type { LearningAdapter } from "./types";
import { wencaiSchoolAdapter } from "./wencaiSchool";

export const adapters: LearningAdapter[] = [
  wencaiSchoolAdapter,
  genericDomCourseAdapter,
  genericVideoAdapter,
];

const builtinById = new Map(adapters.map((adapter) => [adapter.id, adapter]));

/**
 * 服务端已经下发域名规则时，这些域名就是允许监听的范围。
 * 没配过域名时不限制，方便还没接入控制台时在本地使用内置规则。
 */
export function isAllowedByServerDomainFilter(url: URL, remoteAdapters: RemoteAdapter[]): boolean {
  const hosts: string[] = [];
  for (const adapter of remoteAdapters) {
    if (!builtinById.has(adapter.base)) continue;
    for (const host of adapter.hosts) {
      const rule = host.trim();
      if (rule && !hosts.includes(rule)) hosts.push(rule);
    }
  }
  if (hosts.length === 0) return true;
  return matchesAnyHost(url, hosts);
}

/**
 * 选适配器。优先级从高到低：
 *
 * 1. 本地自定义站点——个人机器上的配置，最具体，优先级最高
 * 2. 服务端适配器——控制台统一维护，按域名规则匹配
 * 3. 内置 adapter——只在服务端域名范围内兜底；没有服务端域名时才按 URL 启发式匹配
 *
 * 服务端一旦配了域名，内置规则就不能再去监听名单以外的网站。
 * 本机自定义站点是用户明确写下的域名，仍然单独生效。
 */
export function pickAdapter(
  url: URL,
  enabledAdapterIds?: string[],
  customAdapters: CustomAdapterConfig[] = [],
  remoteAdapters: RemoteAdapter[] = [],
): LearningAdapter | null {
  const custom = customAdapters
    .filter((adapter) => adapter.enabled !== false)
    .map(createCustomAdapter);
  const remote = remoteAdapters
    .map((adapter) => {
      const base = builtinById.get(adapter.base);
      return base ? createRemoteAdapter(adapter, base) : null;
    })
    .filter((adapter): adapter is LearningAdapter => adapter !== null);
  const enabled = enabledAdapterIds?.length ? new Set(enabledAdapterIds) : null;
  const builtIn = enabled ? adapters.filter((adapter) => enabled.has(adapter.id)) : adapters;
  const builtInOnThisHost = isAllowedByServerDomainFilter(url, remoteAdapters) ? builtIn : [];
  return [...custom, ...remote, ...builtInOnThisHost].find((adapter) => adapter.matches(url)) ?? null;
}

/**
 * 当前页面最终要不要监听。
 * 文章笔记是显式开关，但服务端域名范围同样约束它，不能借这个开关听其它网站。
 */
export function resolveListeningAdapter(
  url: URL,
  enabledAdapterIds: string[] | undefined,
  customAdapters: CustomAdapterConfig[],
  remoteAdapters: RemoteAdapter[],
  articleCapture: boolean,
): LearningAdapter | null {
  const picked = pickAdapter(url, enabledAdapterIds, customAdapters, remoteAdapters);
  if (picked) return picked;
  if (!articleCapture || !isAllowedByServerDomainFilter(url, remoteAdapters)) return null;
  return genericArticleAdapter;
}
