import { useEffect, useState } from "react";
import {
  deleteAdapter,
  fetchAdapters,
  saveAdapter,
  type AdapterImplementation,
  type AdapterItem,
} from "../api/client";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Modal } from "../components/Modal";
import { toast } from "../components/toast";

function hostPatternsOf(item: AdapterItem): string[] {
  const hosts = (item.host_patterns as { hosts?: unknown }).hosts;
  return Array.isArray(hosts) ? hosts.filter((host): host is string => typeof host === "string") : [];
}

/** 读取适配器的可执行定义；老数据没有这一列时按"通用视频页"兜底。 */
function adapterConfigOf(item: AdapterItem): { base: string; selectors: Record<string, string> } {
  const raw = item.adapter_config ?? {};
  const base = typeof raw.base === "string" && raw.base ? raw.base : "generic-video";
  const selectors = raw.selectors && typeof raw.selectors === "object" ? (raw.selectors as Record<string, string>) : {};
  return { base, selectors };
}

const SELECTOR_FIELDS = [
  { key: "course", label: "课程标题选择器", placeholder: "h1.course-title" },
  { key: "chapter", label: "章节列表选择器", placeholder: ".chapter-list li" },
  { key: "chapter_id_attribute", label: "章节 ID 属性", placeholder: "data-id" },
  { key: "current_chapter", label: "当前章节选择器", placeholder: ".chapter-list li.active" },
  { key: "transcript", label: "字幕选择器", placeholder: ".subtitle" },
  { key: "video", label: "视频选择器", placeholder: "video" },
] as const;

export function Adapters() {
  const [items, setItems] = useState<AdapterItem[]>([]);
  const [implementations, setImplementations] = useState<AdapterImplementation[]>([]);
  const [adapterId, setAdapterId] = useState("generic-video");
  const [name, setName] = useState("Generic Video");
  const [status, setStatus] = useState("enabled");
  const [hosts, setHosts] = useState("*.example.com");
  const [base, setBase] = useState("generic-video");
  const [selectors, setSelectors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("正在读取适配器...");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<"create" | "edit">("create");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [pendingDelete, setPendingDelete] = useState<AdapterItem | null>(null);
  const [deleteError, setDeleteError] = useState("");

  function loadAdapters() {
    return fetchAdapters()
      .then((result) => {
        setItems(result.items);
        setImplementations(result.implementations ?? []);
        setMessage(result.items.length ? "" : "暂无站点适配器记录，采集课程后会自动创建。");
      })
      .catch((error: unknown) => setMessage(error instanceof Error ? error.message : "适配器读取失败"));
  }

  useEffect(() => {
    void loadAdapters();
  }, []);

  function resetForm() {
    setAdapterId("generic-video");
    setName("Generic Video");
    setStatus("enabled");
    setHosts("*.example.com");
    setBase("generic-video");
    setSelectors({});
  }

  function openCreate() {
    resetForm();
    setEditorMode("create");
    setFormError("");
    setEditorOpen(true);
  }

  function openEdit(item: AdapterItem) {
    const hostList = hostPatternsOf(item);
    const config = adapterConfigOf(item);
    setAdapterId(item.adapter_id);
    setName(item.name);
    setStatus(item.status);
    setHosts(hostList.length ? hostList.join("\n") : JSON.stringify(item.host_patterns));
    setBase(config.base);
    setSelectors(config.selectors);
    setEditorMode("edit");
    setFormError("");
    setEditorOpen(true);
  }

  function closeEditor() {
    setEditorOpen(false);
    setFormError("");
  }

  async function handleSave() {
    setSaving(true);
    setFormError("");
    try {
      const hostList = hosts.split(/[\n,]/).map((host) => host.trim()).filter(Boolean);
      const cleanedSelectors = Object.fromEntries(
        SELECTOR_FIELDS
          .map((field) => [field.key, (selectors[field.key] ?? "").trim()] as const)
          .filter(([, value]) => value.length > 0),
      );
      await saveAdapter({
        adapter_id: adapterId,
        name,
        status,
        host_patterns: { hosts: hostList },
        adapter_config: { base, selectors: cleanedSelectors },
      });
      closeEditor();
      setMessage("适配器已保存");
      await loadAdapters();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "适配器保存失败");
    } finally {
      setSaving(false);
    }
  }

  function askDelete(item: AdapterItem) {
    setDeleteError("");
    setPendingDelete(item);
  }

  function closeDeleteDialog() {
    if (deletingId) return;
    setPendingDelete(null);
    setDeleteError("");
  }

  async function confirmDelete() {
    const item = pendingDelete;
    if (!item || deletingId) return;
    setDeletingId(item.id);
    setDeleteError("");
    try {
      await deleteAdapter(item.adapter_id);
      setPendingDelete(null);
      toast.success("适配器已删除");
      await loadAdapters();
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "适配器删除失败");
    } finally {
      setDeletingId("");
    }
  }

  return (
    <section className="stacked-page">
      <article className="panel">
        <div className="panel-header">
          <h2>站点适配器</h2>
          <button type="button" className="primary-button" onClick={openCreate}>新增适配器</button>
        </div>
        <p>维护可被插件启用的公共 adapter。这里的域名是插件允许监听的范围：同步后只采集这些域名，其它网站不再被内置规则监听。插件会定期同步这里的配置。</p>
        {message ? <p>{message}</p> : null}
      </article>
      <article className="panel">
        <h2>适配器列表</h2>
        <div className="data-table adapter-table">
          <div><strong>名称</strong><strong>Adapter</strong><strong>状态</strong><strong>域名</strong><strong>实现</strong><strong>操作</strong></div>
          {items.map((item) => {
            const hostList = hostPatternsOf(item);
            const config = adapterConfigOf(item);
            return (
              <div key={item.id}>
                <span>{item.name}</span>
                <span className="mono-dim">{item.adapter_id}</span>
                <span>
                  <span className="pill" data-tone={item.status === "enabled" ? "ok" : "muted"}>
                    {item.status === "enabled" ? "启用" : "停用"}
                  </span>
                </span>
                <span className="cell-dim" title={JSON.stringify(item.host_patterns)}>
                  {hostList.length ? hostList.join(", ") : "-"}
                </span>
                <span className="cell-dim adapter-implementation" title={JSON.stringify(config.selectors)}>
                  {config.base}
                </span>
                <span className="adapter-actions">
                  <button type="button" className="text-button text-button-sm" onClick={() => openEdit(item)}>编辑</button>
                  <button
                    type="button"
                    className="text-button text-button-sm danger-text"
                    disabled={deletingId === item.id}
                    onClick={() => askDelete(item)}
                  >
                    {deletingId === item.id ? "删除中..." : "删除"}
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </article>
      {editorOpen ? (
        <Modal
          title={editorMode === "create" ? "新增适配器" : "编辑适配器"}
          onClose={closeEditor}
          footer={(
            <>
              {formError ? <span className="form-error">{formError}</span> : null}
              <button type="button" className="btn btn-secondary" onClick={closeEditor}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleSave()}>
                {saving ? "保存中..." : "保存适配器"}
              </button>
            </>
          )}
        >
          <label className="modal-field">
            <span>Adapter ID</span>
            <input value={adapterId} onChange={(event) => setAdapterId(event.target.value)} placeholder="例如 generic-video" />
          </label>
          <label className="modal-field">
            <span>适配器名称</span>
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="例如 Generic Video" />
          </label>
          <label className="modal-field">
            <span>状态</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="enabled">启用</option>
              <option value="disabled">停用</option>
            </select>
          </label>
          <label className="modal-field">
            <span>域名规则</span>
            <textarea value={hosts} onChange={(event) => setHosts(event.target.value)} placeholder="每行一个，例如 *.example.com" rows={4} />
          </label>
          <label className="modal-field">
            <span>复用实现</span>
            <select value={base} onChange={(event) => setBase(event.target.value)}>
              {implementations.map((implementation) => (
                <option key={implementation.id} value={implementation.id}>{implementation.name} ({implementation.id})</option>
              ))}
            </select>
          </label>
          <p className="hint">
            插件只会执行自己内置的采集逻辑，这里选一个内置实现来复用。下面的选择器可以覆盖它的默认规则，留空则沿用内置实现。
          </p>
          {!selectors.chapter ? (
            <p className="form-error">
              未填写「章节列表选择器」：插件会退回内置实现的通用启发式去猜测章节，在门户站上可能把导航栏、页脚链接等整站元素当成章节。建议至少填写章节列表选择器。
            </p>
          ) : null}
          {SELECTOR_FIELDS.map((field) => (
            <label className="modal-field" key={field.key}>
              <span>{field.label}（可选）</span>
              <input
                value={selectors[field.key] ?? ""}
                onChange={(event) => setSelectors((current) => ({ ...current, [field.key]: event.target.value }))}
                placeholder={field.placeholder}
              />
            </label>
          ))}
        </Modal>
      ) : null}
      {pendingDelete ? (
        <ConfirmDialog
          title="删除适配器？"
          confirmLabel="删除适配器"
          busyLabel="删除中..."
          busy={Boolean(deletingId)}
          error={deleteError}
          onCancel={closeDeleteDialog}
          onConfirm={() => void confirmDelete()}
        >
          <p className="confirm-text">
            确定删除适配器「<strong>{pendingDelete.name}</strong>」？
          </p>
          <p className="confirm-warning">
            删除后插件不再自动匹配该站点。如果它下面还有课程，服务端会拒绝删除，并提示剩余课程数量。
          </p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
