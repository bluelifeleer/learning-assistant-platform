export interface ApiStatus {
  status: string;
  service: string;
  version: string;
}

export interface SetupStatus {
  installed: boolean;
  env_exists?: boolean;
  database_configured?: boolean;
  database_connected?: boolean;
  schema_initialized?: boolean;
  database_type?: string | null;
  next_step: string;
  error?: string | null;
}

export type DatabaseType = "postgresql" | "mysql";

export interface DatabaseConfigPayload {
  database_type: DatabaseType;
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
}

export interface DatabaseTestResult {
  ok: boolean;
  database_url: string;
  error?: string | null;
}

export interface SetupInitializePayload {
  organization_name: string;
  admin_email: string;
  admin_password: string;
  license_key?: string;
  database: DatabaseConfigPayload;
  initialize_schema: boolean;
}

export interface PluginClientStatus {
  id: string;
  name: string;
  online: boolean;
  extension_version?: string | null;
  current_url?: string | null;
  adapter_id?: string | null;
  adapter_name?: string | null;
  enabled_adapters: string[];
  last_seen_at?: string | null;
}

export interface PluginTokenResponse {
  token: string;
  client: PluginClientStatus;
}

export interface PluginStatusResponse {
  clients: PluginClientStatus[];
}

export interface UserProfile {
  id: string;
  username?: string | null;
  email: string;
  display_name: string;
}

export interface AuthResponse {
  token: string;
  user: UserProfile;
}

export interface RegisterPayload {
  email: string;
  password: string;
  display_name: string;
}

export interface LoginPayload {
  account: string;
  password: string;
}

export interface UserUpdatePayload {
  username?: string | null;
  display_name?: string | null;
}

export interface CourseItem {
  id: string;
  title: string;
  term?: string | null;
  site_name: string;
  adapter_id: string;
  chapter_count: number;
  transcript_count: number;
  note_count: number;
  updated_at?: string | null;
  archived_at?: string | null;
}

export interface TranscriptItem {
  id: string;
  course_id: string;
  course_title: string;
  chapter_id: string;
  chapter_title: string;
  start_seconds?: number | null;
  end_seconds?: number | null;
  text: string;
  source: string;
  created_at?: string | null;
}

export interface VideoEventItem {
  id: string;
  session_id: string;
  event_type: string;
  video_time_seconds?: number | null;
  course_url?: string | null;
  external_course_id?: string | null;
  external_chapter_id?: string | null;
  video_source: Record<string, unknown>;
  payload: Record<string, unknown>;
  created_at?: string | null;
}

export interface VideoEventQuery {
  eventType?: string;
  sessionId?: string;
}

export interface NoteItem {
  id: string;
  course_id: string;
  course_title: string;
  chapter_id?: string | null;
  chapter_title?: string | null;
  video_time_seconds?: number | null;
  content: string;
  corrected_content?: string | null;
  tags?: string[];
  created_at?: string | null;
}

export interface NoteCreatePayload {
  course_id: string;
  chapter_id?: string | null;
  video_time_seconds?: number | null;
  content: string;
  tags?: string[];
}

export interface AdapterImplementation {
  id: string;
  name: string;
}

export interface AdapterItem {
  id: string;
  adapter_id: string;
  name: string;
  status: string;
  host_patterns: Record<string, unknown>;
  /** 可执行定义：{base: 复用哪个内置实现, selectors: 选择器覆盖} */
  adapter_config: Record<string, unknown>;
}

export interface AdapterSavePayload {
  adapter_id: string;
  name: string;
  status: string;
  host_patterns: Record<string, unknown>;
  /** 可执行定义：{base: 复用哪个内置实现, selectors: 选择器覆盖} */
  adapter_config?: Record<string, unknown>;
}

export interface ExportItem {
  id: string;
  course_id?: string | null;
  course_title?: string | null;
  format: string;
  status: string;
  file_path?: string | null;
  progress?: number;
  error?: string | null;
  size_bytes?: number | null;
  scope_counts?: Record<string, unknown> | null;
  created_at?: string | null;
}

export type ExportFormat = "markdown" | "json" | "anki" | "report_pdf" | "package";

export interface ExportCreatePayload {
  course_id?: string | null;
  /** 仅 .lapkg 包支持多门课程；为空表示全部课程 */
  course_ids?: string[] | null;
  export_format: ExportFormat;
  /** 包格式是否打包截图与笔记图片，默认 true */
  include_media?: boolean;
}

export interface WorkspaceSettings {
  organization_name: string;
  plan: string;
  license_key?: string | null;
  license_status: string;
  api_base_url: string;
  database_type?: string | null;
  export_dir: string;
  weekly_goal_minutes?: number;
}

export interface WorkspaceSettingsUpdatePayload {
  organization_name?: string;
  license_key?: string;
  weekly_goal_minutes?: number;
}

const DEFAULT_API_BASE_URL = "http://127.0.0.1:17890/api/v1";

export const API_BASE_URL: string =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) || DEFAULT_API_BASE_URL;

export class ApiError extends Error {
  status: number;
  /** 服务端返回的 detail(有的话),用于 toast 展示可读的原因 */
  detail?: string;

  constructor(path: string, status: number, detail?: string) {
    super(detail || `${path} failed: ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

let sessionToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setSessionToken(token: string | null): void {
  sessionToken = token;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

function resolveToken(explicitToken?: string): string | undefined {
  return explicitToken ?? sessionToken ?? undefined;
}

function authHeaders(token?: string): Record<string, string> {
  return token ? { authorization: `Bearer ${token}` } : {};
}

function checkResponse(response: Response, path: string): void {
  if (response.status === 401) unauthorizedHandler?.();
  if (!response.ok) throw new ApiError(path, response.status);
}

const DEFAULT_TIMEOUT_MS = 30000;

function requestSignal(signal?: AbortSignal): AbortSignal | undefined {
  // 调用方已提供 signal(轮询等自行管理超时/取消)时直接沿用;
  // 否则套一个默认超时,避免登录/搜索/下载等单次请求无限挂起导致 UI 卡死。
  if (signal) return signal;
  try {
    return AbortSignal.timeout(DEFAULT_TIMEOUT_MS);
  } catch {
    return undefined;
  }
}

async function postJson<T>(path: string, body: unknown, token?: string, method = "POST", signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    signal: requestSignal(signal),
    headers: { "content-type": "application/json", ...authHeaders(resolveToken(token)) },
    body: JSON.stringify(body),
  });
  checkResponse(response, path);
  return response.json() as Promise<T>;
}

async function deleteResource(path: string, token?: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "DELETE",
    signal: requestSignal(),
    headers: authHeaders(resolveToken(token)),
  });
  checkResponse(response, path);
}

/** 删除并返回响应体（例如删除课程要拿到清理了多少章节/文件）。 */
async function deleteJson<T>(path: string, token?: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "DELETE",
    signal: requestSignal(),
    headers: authHeaders(resolveToken(token)),
  });
  if (!response.ok) {
    if (response.status === 401) unauthorizedHandler?.();
    // 删除冲突(如适配器下还有课程)的 detail 是给人看的,带进 ApiError
    let detail: string | undefined;
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (typeof body.detail === "string") detail = body.detail;
    } catch {
      // 非 JSON 错误体,退回通用状态码文案
    }
    throw new ApiError(path, response.status, detail);
  }
  return (await response.json()) as T;
}

async function getJson<T>(path: string, token?: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    signal: requestSignal(signal),
    headers: authHeaders(resolveToken(token)),
  });
  checkResponse(response, path);
  return response.json() as Promise<T>;
}

async function getBlob(path: string, token?: string): Promise<Blob> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    signal: requestSignal(),
    headers: authHeaders(resolveToken(token)),
  });
  checkResponse(response, path);
  return response.blob();
}

export async function fetchApiStatus(): Promise<ApiStatus> {
  const response = await fetch(`${API_BASE_URL}/health`);
  if (!response.ok) throw new ApiError("/health", response.status);
  return response.json() as Promise<ApiStatus>;
}

export async function fetchSetupStatus(): Promise<SetupStatus> {
  const response = await fetch(`${API_BASE_URL}/setup/status`);
  if (!response.ok) throw new ApiError("/setup/status", response.status);
  return response.json() as Promise<SetupStatus>;
}

export async function testDatabaseConnection(payload: DatabaseConfigPayload): Promise<DatabaseTestResult> {
  return postJson<DatabaseTestResult>("/setup/test-database", payload);
}

export async function initializeSetup(payload: SetupInitializePayload): Promise<SetupStatus> {
  return postJson<SetupStatus>("/setup/initialize", payload);
}

export async function createPluginToken(name: string, token?: string): Promise<PluginTokenResponse> {
  return postJson<PluginTokenResponse>("/plugin-tokens", { name }, token);
}

export async function fetchPluginStatus(signal?: AbortSignal): Promise<PluginStatusResponse> {
  return getJson<PluginStatusResponse>("/plugin-status", undefined, signal);
}

export async function downloadExtensionPackage(token?: string): Promise<Blob> {
  return getBlob("/plugin-package", token);
}

export async function register(payload: RegisterPayload): Promise<AuthResponse> {
  return postJson<AuthResponse>("/auth/register", payload);
}

export async function login(payload: LoginPayload): Promise<AuthResponse> {
  return postJson<AuthResponse>("/auth/login", payload);
}

export async function changePassword(currentPassword: string, newPassword: string, token?: string): Promise<void> {
  await postJson("/auth/change-password", { current_password: currentPassword, new_password: newPassword }, token);
}

export async function fetchMe(token: string): Promise<UserProfile> {
  return getJson<UserProfile>("/auth/me", token);
}

export async function updateMe(payload: UserUpdatePayload, token: string): Promise<UserProfile> {
  return postJson<UserProfile>("/auth/me", payload, token, "PUT");
}

export async function fetchCourses(token?: string, includeArchived = false): Promise<{ items: CourseItem[] }> {
  // 控制台需要同时看到在读与已归档课程(本地切换状态),所以默认还是只取在读
  return getJson<{ items: CourseItem[] }>(includeArchived ? "/courses?include_archived=true" : "/courses", token);
}

export interface CourseChapterNote {
  id: string;
  video_time_seconds?: number | null;
  content: string;
  corrected_content?: string | null;
  tags?: string[];
  created_at?: string | null;
}

export interface CourseChapterTranscript {
  id: string;
  start_seconds?: number | null;
  end_seconds?: number | null;
  text: string;
  source: string;
}

export interface ChapterFlags {
  has_transcript: boolean;
  has_notes: boolean;
  has_summary: boolean;
  has_quiz: boolean;
  studied: boolean;
}

export interface CourseChapterNode {
  id: string;
  title: string;
  sort_order: number;
  duration_seconds?: number | null;
  children: CourseChapterNode[];
  transcripts: CourseChapterTranscript[];
  notes: CourseChapterNote[];
  flags?: ChapterFlags;
}

export interface CourseDetail {
  id: string;
  title: string;
  term?: string | null;
  chapters: CourseChapterNode[];
}

export async function updateScreenshotImage(screenshotId: string, imageBase64: string, token?: string): Promise<void> {
  return postJson(`/screenshots/${screenshotId}/image`, { image_base64: imageBase64 }, token, "PUT");
}

export async function deleteScreenshot(screenshotId: string, token?: string): Promise<void> {
  return deleteResource(`/screenshots/${screenshotId}`, token);
}

export interface BulkResult {
  affected: number;
}

export interface AuditLogItem {
  id: string;
  action: string;
  resource_type?: string | null;
  resource_id?: string | null;
  user_id?: string | null;
  user_email?: string | null;
  organization_id?: string | null;
  payload: Record<string, unknown>;
  created_at?: string | null;
}

/** 最近的审计记录(仅 owner 可见)。start / end 为 ISO 8601 时间点。 */
export async function fetchAuditLogs(
  params: { action?: string; start?: string; end?: string; limit?: number } = {},
  token?: string,
): Promise<{ items: AuditLogItem[] }> {
  const search = new URLSearchParams();
  if (params.action) search.set("action", params.action);
  if (params.start) search.set("start", params.start);
  if (params.end) search.set("end", params.end);
  search.set("limit", String(params.limit ?? 100));
  return getJson<{ items: AuditLogItem[] }>(`/audit-logs?${search.toString()}`, token);
}

/** 批量删除审计记录(仅 owner)。服务端会额外留一条 audit_logs_deleted 记录。 */
export async function bulkDeleteAuditLogs(ids: string[], token?: string): Promise<BulkResult> {
  return postJson<BulkResult>("/audit-logs/bulk-delete", { ids }, token);
}

/** 删除单条笔记(服务端会同时摘掉复习卡片对它的引用)。 */
export async function deleteNote(noteId: string, token?: string): Promise<void> {
  return deleteResource(`/notes/${noteId}`, token);
}

/** 批量删除笔记。 */
export async function bulkDeleteNotes(ids: string[], token?: string): Promise<BulkResult> {
  return postJson<BulkResult>("/notes/bulk-delete", { ids }, token);
}

/** 批量打标签:add 追加 / remove 去掉 / set 覆盖。 */
export async function bulkTagNotes(
  ids: string[],
  tags: string[],
  mode: "add" | "remove" | "set" = "add",
  token?: string,
): Promise<BulkResult> {
  return postJson<BulkResult>("/notes/bulk-tags", { ids, tags, mode }, token);
}

/** 课程改名 / 改学期 / 归档(archived=true)或取消归档(archived=false)。 */
export async function updateCourse(
  courseId: string,
  payload: { title?: string; term?: string | null; archived?: boolean },
  token?: string,
): Promise<CourseItem> {
  return postJson<CourseItem>(`/courses/${courseId}`, payload, token, "PATCH");
}

export interface CourseDeleteResult {
  deleted: number;
  chapters: number;
  files_removed: number;
}

/** 真正删除课程（仅 owner）。归档请用 updateCourse({ archived })，那是可逆的。 */
export async function deleteCourse(courseId: string, token?: string): Promise<CourseDeleteResult> {
  return deleteJson<CourseDeleteResult>(`/courses/${courseId}`, token);
}

/** 批量归档 / 取消归档，只影响本组织的课程。 */
export async function bulkArchiveCourses(
  ids: string[],
  archived: boolean,
  token?: string,
): Promise<{ updated: number; archived: boolean }> {
  return postJson<{ updated: number; archived: boolean }>("/courses/bulk-archive", { ids, archived }, token);
}

export interface CourseMergeResult {
  merged_into: string;
  deleted_course: string;
  chapters_moved: number;
  chapters_merged: number;
  summaries_dropped: number;
  memos_merged: number;
  cards_dropped: number;
  questions_dropped: number;
}

/** 把来源课程合并进目标课程并删除来源（仅 owner，不可撤销）。 */
export async function mergeCourses(
  sourceCourseId: string,
  targetCourseId: string,
  token?: string,
): Promise<CourseMergeResult> {
  return postJson<CourseMergeResult>(
    `/courses/${sourceCourseId}/merge`,
    { target_course_id: targetCourseId },
    token,
  );
}

/** 暂停 / 恢复复习卡片,或手动改到期时间。 */
export async function updateReviewCard(
  cardId: string,
  payload: { suspended?: boolean; due_at?: string },
  token?: string,
): Promise<ReviewCard> {
  return postJson<ReviewCard>(`/review/cards/${cardId}`, payload, token, "PATCH");
}

export async function deleteReviewCard(cardId: string, token?: string): Promise<void> {
  return deleteResource(`/review/cards/${cardId}`, token);
}

export async function fetchCourseDetail(id: string, token?: string): Promise<CourseDetail> {
  return getJson<CourseDetail>(`/courses/${id}/detail`, token);
}

export interface ChapterMemo {
  chapter_id: string;
  content_md: string;
  updated_at?: string | null;
}

export async function fetchChapterMemo(chapterId: string, token?: string): Promise<ChapterMemo> {
  return getJson<ChapterMemo>(`/courses/chapters/${chapterId}/memo`, token);
}

export async function saveChapterMemo(chapterId: string, contentMd: string, token?: string): Promise<ChapterMemo> {
  return postJson<ChapterMemo>(`/courses/chapters/${chapterId}/memo`, { content_md: contentMd }, token, "PUT");
}

export interface CourseVideoSourceItem {
  chapter_id?: string | null;
  chapter_title?: string | null;
  course_url?: string | null;
  video_source: {
    current_src?: string | null;
    source_urls: string[];
    poster_url?: string | null;
    is_blob: boolean;
    is_likely_signed: boolean;
    media_type: string;
  };
  captured_at?: string | null;
}

export async function fetchCourseVideoSources(courseId: string, token?: string): Promise<{ items: CourseVideoSourceItem[] }> {
  return getJson<{ items: CourseVideoSourceItem[] }>(`/courses/${courseId}/video-sources`, token);
}

export interface SearchNoteHit {
  id: string;
  course_id: string;
  course_title: string;
  chapter_id?: string | null;
  chapter_title?: string | null;
  video_time_seconds?: number | null;
  content: string;
  corrected_content?: string | null;
  tags?: string[];
  created_at?: string | null;
}

export interface SearchTranscriptHit {
  id: string;
  course_id: string;
  course_title: string;
  chapter_id: string;
  chapter_title: string;
  start_seconds?: number | null;
  end_seconds?: number | null;
  text: string;
  source: string;
}

export interface SearchResult {
  notes: SearchNoteHit[];
  transcripts: SearchTranscriptHit[];
}

export async function searchContent(query: string, token?: string): Promise<SearchResult> {
  return getJson<SearchResult>(`/search?q=${encodeURIComponent(query)}`, token);
}

export interface DailyActivity {
  date: string;
  notes: number;
  play_events: number;
}

export interface StatsSummary {
  courses: number;
  notes: number;
  transcripts: number;
  play_events: number;
  daily: DailyActivity[];
}

export async function fetchStatsSummary(token?: string): Promise<StatsSummary> {
  return getJson<StatsSummary>("/stats/summary", token);
}

export interface ReviewCard {
  id: string;
  note_id?: string | null;
  course_id?: string | null;
  chapter_id?: string | null;
  front: string;
  back: string;
  due_at?: string | null;
  review_count: number;
  suspended?: boolean;
  created_at?: string | null;
}

export type ReviewAnswerResult = "good" | "again";

export async function createReviewCard(noteId: string, token?: string): Promise<ReviewCard> {
  return postJson<ReviewCard>("/review/cards", { note_id: noteId }, token);
}

export async function fetchDueCards(token?: string): Promise<{ items: ReviewCard[] }> {
  return getJson<{ items: ReviewCard[] }>("/review/due", token);
}

export async function fetchReviewCards(token?: string): Promise<{ items: ReviewCard[] }> {
  return getJson<{ items: ReviewCard[] }>("/review/cards", token);
}

export async function answerReviewCard(id: string, result: ReviewAnswerResult, token?: string): Promise<ReviewCard> {
  return postJson<ReviewCard>(`/review/cards/${id}/answer`, { result }, token);
}

export async function fetchTranscripts(token?: string): Promise<{ items: TranscriptItem[] }> {
  return getJson<{ items: TranscriptItem[] }>("/transcripts", token);
}

export async function fetchVideoEvents(query: VideoEventQuery = {}, signal?: AbortSignal, token?: string): Promise<{ items: VideoEventItem[] }> {
  const params = new URLSearchParams();
  if (query.eventType) params.set("event_type", query.eventType);
  if (query.sessionId) params.set("session_id", query.sessionId);
  const suffix = params.toString();
  return getJson<{ items: VideoEventItem[] }>(`/video-events${suffix ? `?${suffix}` : ""}`, token, signal);
}

export async function fetchNotes(token?: string): Promise<{ items: NoteItem[] }> {
  return getJson<{ items: NoteItem[] }>("/notes", token);
}

export async function fetchAllNotes(courseId?: string, tag?: string, token?: string): Promise<{ items: NoteItem[] }> {
  const params = new URLSearchParams();
  if (courseId) params.set("course_id", courseId);
  if (tag) params.set("tag", tag);
  const suffix = params.toString();
  return getJson<{ items: NoteItem[] }>(`/notes${suffix ? `?${suffix}` : ""}`, token);
}

export async function createNote(payload: NoteCreatePayload, token?: string): Promise<NoteItem> {
  return postJson<NoteItem>("/notes", payload, token);
}

export async function updateNote(noteId: string, content: string, token?: string): Promise<NoteItem> {
  return postJson<NoteItem>(`/notes/${noteId}`, { content }, token, "PATCH");
}

export async function saveNoteCorrection(noteId: string, correctedContent: string | null, token?: string): Promise<NoteItem> {
  return postJson<NoteItem>(`/notes/${noteId}/correction`, { corrected_content: correctedContent }, token, "PATCH");
}

export async function saveNoteTags(noteId: string, tags: string[], token?: string): Promise<NoteItem> {
  return postJson<NoteItem>(`/notes/${noteId}/tags`, { tags }, token, "PATCH");
}

export async function createCourse(title: string, token?: string): Promise<CourseItem> {
  return postJson<CourseItem>("/courses", { title }, token);
}

export interface NoteImageUploadResponse {
  id: string;
}

export async function uploadNoteImage(imageBase64: string, token?: string): Promise<NoteImageUploadResponse> {
  return postJson<NoteImageUploadResponse>("/notes/images", { image_base64: imageBase64 }, token);
}

export async function fetchNoteImageUrl(id: string, token?: string): Promise<string> {
  const blob = await getBlob(`/notes/images/${id}/image`, token);
  return URL.createObjectURL(blob);
}

export async function fetchAdapters(token?: string): Promise<{ items: AdapterItem[]; implementations: AdapterImplementation[] }> {
  return getJson<{ items: AdapterItem[]; implementations: AdapterImplementation[] }>("/adapters", token);
}

export async function saveAdapter(payload: AdapterSavePayload, token?: string): Promise<AdapterItem> {
  return postJson<AdapterItem>("/adapters", payload, token);
}

/** 删除适配器;如果它下面还有课程,服务端会返回 409。 */
export async function deleteAdapter(adapterId: string, token?: string): Promise<{ deleted: number }> {
  return deleteJson<{ deleted: number }>(`/adapters/${encodeURIComponent(adapterId)}`, token);
}

export async function fetchSettings(token?: string): Promise<WorkspaceSettings> {
  return getJson<WorkspaceSettings>("/settings", token);
}

export async function updateSettings(payload: WorkspaceSettingsUpdatePayload, token?: string): Promise<WorkspaceSettings> {
  return postJson<WorkspaceSettings>("/settings", payload, token, "PUT");
}

export async function fetchExports(token?: string): Promise<{ items: ExportItem[] }> {
  return getJson<{ items: ExportItem[] }>("/exports", token);
}

export async function createExport(payload: ExportCreatePayload, token?: string): Promise<{ id: string; status: string; format: string }> {
  return postJson<{ id: string; status: string; format: string }>("/exports", payload, token);
}

export async function downloadExport(id: string, token?: string): Promise<Blob> {
  return getBlob(`/exports/${id}/download`, token);
}

export async function deleteExport(id: string, token?: string): Promise<void> {
  await deleteResource(`/exports/${id}`, token);
}

export interface ExportCleanupResult {
  deleted: number;
  files_removed: number;
  kept: number;
}

/** 手动清理历史导出（owner）。不传阈值时用服务端 .env 里的保留策略。 */
export async function cleanupExports(
  options: { keepDays?: number; keepCount?: number } = {},
  token?: string,
): Promise<ExportCleanupResult> {
  const params = new URLSearchParams();
  if (options.keepDays !== undefined) params.set("keep_days", String(options.keepDays));
  if (options.keepCount !== undefined) params.set("keep_count", String(options.keepCount));
  const suffix = params.toString();
  return postJson<ExportCleanupResult>(`/exports/cleanup${suffix ? `?${suffix}` : ""}`, {}, token);
}

export interface ImportJobItem {
  id: string;
  source_filename: string;
  size_bytes?: number;
  checksum?: string | null;
  strategy?: string;
  dry_run?: boolean;
  target_course_id?: string | null;
  status: string;
  progress?: number;
  stats?: Record<string, unknown> | null;
  error?: string | null;
  created_at?: string | null;
  finished_at?: string | null;
}

export interface ImportStartResponse {
  job_id: string;
  status: string;
  dry_run: boolean;
  /** 24 小时内导入过同一个包时，指向那次的任务 id */
  duplicate_of?: string | null;
}

/** 上传导入包（multipart）。包可能很大，单独给 5 分钟超时。 */
async function postForm<T>(path: string, form: FormData, token?: string): Promise<T> {
  let signal: AbortSignal | undefined;
  try {
    signal = AbortSignal.timeout(300000);
  } catch {
    signal = undefined;
  }
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    signal,
    // 不要手写 content-type，浏览器要自己带 boundary
    headers: authHeaders(resolveToken(token)),
    body: form,
  });
  checkResponse(response, path);
  return response.json() as Promise<T>;
}

export async function startImport(
  file: File,
  options: { dryRun?: boolean; strategy?: string; courseId?: string } = {},
  token?: string,
): Promise<ImportStartResponse> {
  const form = new FormData();
  form.append("file", file);
  form.append("strategy", options.strategy ?? "merge");
  form.append("dry_run", options.dryRun ? "true" : "false");
  // 只有 Anki TSV / CSV 用得上：把卡片/笔记挂到指定课程
  if (options.courseId) form.append("course_id", options.courseId);
  return postForm<ImportStartResponse>("/imports", form, token);
}

export async function fetchImports(token?: string): Promise<{ items: ImportJobItem[] }> {
  return getJson<{ items: ImportJobItem[] }>("/imports", token);
}

export async function fetchImport(id: string, token?: string): Promise<ImportJobItem> {
  return getJson<ImportJobItem>(`/imports/${id}`, token);
}

export async function cancelImport(id: string, token?: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/imports/${id}/cancel`, {
    method: "POST",
    signal: requestSignal(),
    headers: authHeaders(resolveToken(token)),
  });
  checkResponse(response, `/imports/${id}/cancel`);
}

export async function fetchImportReport(id: string, token?: string): Promise<Blob> {
  return getBlob(`/imports/${id}/report`, token);
}

export interface ScreenshotItem {
  id: string;
  course_id: string;
  course_title: string;
  chapter_id: string;
  chapter_title: string;
  video_time_seconds?: number | null;
  created_at?: string | null;
  ocr_text?: string | null;
}

export async function fetchScreenshots(courseId?: string, chapterId?: string, token?: string): Promise<{ items: ScreenshotItem[] }> {
  const params = new URLSearchParams();
  if (courseId) params.set("course_id", courseId);
  if (chapterId) params.set("chapter_id", chapterId);
  const suffix = params.toString();
  return getJson<{ items: ScreenshotItem[] }>(`/screenshots${suffix ? `?${suffix}` : ""}`, token);
}

export async function fetchScreenshotImageUrl(id: string, token?: string): Promise<string> {
  const blob = await getBlob(`/screenshots/${id}/image`, token);
  return URL.createObjectURL(blob);
}

export interface AISettings {
  llm_base_url: string | null;
  llm_model: string | null;
  llm_vision_model?: string | null;
  api_key_masked: string | null;
  configured: boolean;
  ai_auto_generate: boolean;
}

export interface AISettingsUpdatePayload {
  llm_base_url?: string;
  llm_model?: string;
  llm_vision_model?: string;
  llm_api_key?: string;
  ai_auto_generate?: boolean;
}

export interface AITestResult {
  ok: boolean;
  detail?: string | null;
}

export type AITaskType = "chapter_summary" | "course_summary" | "quiz" | "flashcards" | "email_digest" | "chapter_ocr";

export type AITaskStatus = "pending" | "running" | "done" | "failed";

export interface AITaskCreateResponse {
  task_id: string;
  status: "pending" | "running";
}

export interface AITask {
  id: string;
  task_type: AITaskType;
  status: AITaskStatus;
  result_count: number;
  error?: string | null;
}

export interface AISummaryOutlineItem {
  title: string;
  start_mmss: string;
}

export type AISummaryStatus = "none" | "pending" | "running" | "done" | "failed";

export interface AISummary {
  status: AISummaryStatus;
  summary_md?: string;
  outline?: AISummaryOutlineItem[];
  key_points?: string[];
  error?: string | null;
  updated_at?: string;
}

export interface QuizQuestion {
  id: string;
  course_id: string;
  chapter_id: string;
  question_type: "choice" | "truefalse";
  question: string;
  options: string[];
  answer: string;
  explanation?: string | null;
}

export interface QuizGeneratePayload {
  chapter_id: string;
  count?: number;
  types?: string[];
}

export interface FlashcardsGeneratePayload {
  chapter_id: string;
  count?: number;
}

export async function fetchAiSettings(token?: string): Promise<AISettings> {
  return getJson<AISettings>("/ai/settings", token);
}

export async function updateAiSettings(payload: AISettingsUpdatePayload, token?: string): Promise<AISettings> {
  return postJson<AISettings>("/ai/settings", payload, token, "PUT");
}

export async function testAiConnection(token?: string): Promise<AITestResult> {
  return postJson<AITestResult>("/ai/settings/test", {}, token);
}

export async function requestChapterSummary(chapterId: string, token?: string): Promise<AITaskCreateResponse> {
  return postJson<AITaskCreateResponse>(`/ai/summary/chapter/${chapterId}`, {}, token);
}

export async function requestChapterOcr(chapterId: string, token?: string): Promise<AITaskCreateResponse> {
  return postJson<AITaskCreateResponse>(`/ai/ocr/chapter/${chapterId}`, {}, token);
}

export interface ScreenshotOcrResult {
  ok: boolean;
  ocr_text: string;
  cached: boolean;
}

export async function requestScreenshotOcr(screenshotId: string, token?: string): Promise<ScreenshotOcrResult> {
  return postJson<ScreenshotOcrResult>(`/ai/ocr/screenshot/${screenshotId}`, {}, token);
}

export async function requestCourseSummary(courseId: string, token?: string): Promise<AITaskCreateResponse> {
  return postJson<AITaskCreateResponse>(`/ai/summary/course/${courseId}`, {}, token);
}

export async function fetchChapterSummary(chapterId: string, token?: string): Promise<AISummary> {
  return getJson<AISummary>(`/ai/summary/chapter/${chapterId}`, token);
}

export async function fetchCourseSummary(courseId: string, token?: string): Promise<AISummary> {
  return getJson<AISummary>(`/ai/summary/course/${courseId}`, token);
}

export async function requestQuiz(payload: QuizGeneratePayload, token?: string): Promise<AITaskCreateResponse> {
  return postJson<AITaskCreateResponse>("/ai/quiz", payload, token);
}

export async function fetchQuizQuestions(chapterId: string, token?: string): Promise<{ items: QuizQuestion[] }> {
  return getJson<{ items: QuizQuestion[] }>(`/ai/quiz?chapter_id=${encodeURIComponent(chapterId)}`, token);
}

export interface QuizQuestionUpdatePayload {
  question?: string;
  options?: string[];
  answer?: string;
  explanation?: string | null;
  question_type?: "choice" | "truefalse";
}

export async function updateQuizQuestion(
  questionId: string,
  payload: QuizQuestionUpdatePayload,
  token?: string,
): Promise<QuizQuestion> {
  return postJson<QuizQuestion>(`/ai/quiz/${questionId}`, payload, token, "PATCH");
}

export async function deleteQuizQuestion(questionId: string, token?: string): Promise<{ deleted: number }> {
  return deleteJson<{ deleted: number }>(`/ai/quiz/${questionId}`, token);
}

export async function bulkDeleteQuizQuestions(ids: string[], token?: string): Promise<{ deleted: number }> {
  return postJson<{ deleted: number }>("/ai/quiz/bulk-delete", { ids }, token);
}

export async function requestFlashcards(payload: FlashcardsGeneratePayload, token?: string): Promise<AITaskCreateResponse> {
  return postJson<AITaskCreateResponse>("/ai/flashcards", payload, token);
}

export async function fetchAiTask(taskId: string, token?: string): Promise<AITask> {
  return getJson<AITask>(`/ai/tasks/${taskId}`, token);
}

export interface AskCitation {
  chapter_id: string;
  chapter_title: string;
  start_seconds: number | null;
  excerpt: string;
}

export interface AskHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AskPayload {
  course_id: string;
  chapter_id: string | null;
  question: string;
  history?: AskHistoryMessage[];
}

export interface AskAnswer {
  answer_md: string;
  citations: AskCitation[];
}

export async function askCourseQuestion(payload: AskPayload, token?: string): Promise<AskAnswer> {
  return postJson<AskAnswer>("/ai/ask", payload, token);
}

export interface QuizAttemptItem {
  question_id: string;
  chosen: string;
}

export interface QuizAttemptsResponse {
  recorded: number;
}

export async function submitQuizAttempts(items: QuizAttemptItem[], token?: string): Promise<QuizAttemptsResponse> {
  return postJson<QuizAttemptsResponse>("/quiz/attempts", { items }, token);
}

export interface MasteryItem {
  course_id: string;
  course_title: string;
  chapter_id: string;
  chapter_title: string;
  total: number;
  correct: number;
  accuracy: number;
  last_attempt_at: string | null;
}

export async function fetchMastery(courseId?: string, token?: string): Promise<{ items: MasteryItem[] }> {
  const suffix = courseId ? `?course_id=${encodeURIComponent(courseId)}` : "";
  return getJson<{ items: MasteryItem[] }>(`/stats/mastery${suffix}`, token);
}

export interface ContinueLearningItem {
  course_id: string;
  course_title: string;
  chapter_id: string;
  chapter_title: string;
}

export interface CourseProgressItem {
  course_id: string;
  course_title: string;
  total_chapters: number;
  studied_chapters: number;
  progress_pct: number;
}

export interface LearningProgress {
  streak_days: number;
  week_minutes: number;
  weekly_goal_minutes: number;
  continue_learning: ContinueLearningItem | null;
  courses: CourseProgressItem[];
}

export async function fetchLearningProgress(token?: string): Promise<LearningProgress> {
  return getJson<LearningProgress>("/stats/learning-progress", token);
}

export type DigestFrequency = "daily" | "weekly";

export interface EmailSettings {
  smtp_host: string | null;
  smtp_port: number;
  smtp_username: string | null;
  password_masked: string | null;
  email_from: string | null;
  email_to: string | null;
  configured: boolean;
  digest_auto: boolean;
  digest_frequency: DigestFrequency;
  digest_hour: number;
  last_digest_at: string | null;
}

export interface EmailSettingsUpdatePayload {
  smtp_host?: string;
  smtp_port?: number;
  smtp_username?: string;
  smtp_password?: string;
  email_from?: string;
  email_to?: string;
  digest_auto?: boolean;
  digest_frequency?: DigestFrequency;
  digest_hour?: number;
}

export interface EmailSendResult {
  ok: boolean;
  detail: string | null;
}

export async function fetchEmailSettings(token?: string): Promise<EmailSettings> {
  return getJson<EmailSettings>("/email/settings", token);
}

export async function updateEmailSettings(payload: EmailSettingsUpdatePayload, token?: string): Promise<EmailSettings> {
  return postJson<EmailSettings>("/email/settings", payload, token, "PUT");
}

export async function testEmailSettings(token?: string): Promise<EmailSendResult> {
  return postJson<EmailSendResult>("/email/settings/test", {}, token);
}

export async function sendNoteEmail(noteId: string, token?: string): Promise<EmailSendResult> {
  return postJson<EmailSendResult>(`/email/notes/${encodeURIComponent(noteId)}/send`, {}, token);
}

export async function sendDigestEmail(token?: string): Promise<AITaskCreateResponse> {
  return postJson<AITaskCreateResponse>("/email/digest/send", {}, token);
}
