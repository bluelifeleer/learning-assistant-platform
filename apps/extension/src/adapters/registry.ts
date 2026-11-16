import type { CustomAdapterConfig } from "../config";
import { createCustomAdapter } from "./customAdapter";
import { genericDomCourseAdapter } from "./genericDomCourse";
import { genericVideoAdapter } from "./genericVideo";
import { createRemoteAdapter, type RemoteAdapter } from "./remoteAdapter";
import type { LearningAdapter } from "./types";
import { wencaiSchoolAdapter } from "./wencaiSchool";

export const adapters: LearningAdapter[] = [
  wencaiSchoolAdapter,
  genericDomCourseAdapter,
  genericVideoAdapter,
];

const builtinById = new Map(adapters.map((adapter) => [adapter.id, adapter]));

/**
 * 选适配器。优先级从高到低：
 *
 * 1. 本地自定义站点——个人机器上的配置，最具体，优先级最高
 * 2. 服务端适配器——控制台统一维护，按域名规则匹配
 * 3. 内置 adapter——兜底的通用启发式
 *
 * 服务端适配器排在本地自定义之后内置之前：它比内置的通用规则更精确，
 * 但用户在本地明确配过的站点应该优先。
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
  return [...custom, ...remote, ...builtIn].find((adapter) => adapter.matches(url)) ?? null;
}
