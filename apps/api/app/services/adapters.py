"""站点适配器：控制台维护 → 插件下发。

控制台把每个学习平台配置成一条适配器记录(sites 表)，插件据此在对应站点采集。
一条可下发的适配器由三部分组成：

- ``host_patterns.hosts``:域名规则(``example.com`` 同时匹配其子域名,
  ``*.example.com`` 只匹配子域名)。
- ``base``:复用插件里哪个**内置实现**(通用视频页/通用课程页/文才学堂)。
  插件只能执行自己打包进去的代码,拿不到实现的适配器一律不下发。
- ``selectors``:可选的 CSS 选择器,覆盖内置实现的默认规则;
  留空的部分继续沿用内置实现。

这里集中放校验与规范化逻辑,控制台写入口和插件读取出口共用一份规则,
避免两边对"什么算一条可用适配器"的理解漂移。
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.models.entities import Site

#: 插件内置实现清单。控制台下拉框和插件下发的 base 都以此为准。
BUILTIN_IMPLEMENTATIONS: tuple[dict[str, str], ...] = (
    {"id": "generic-video", "name": "通用视频页"},
    {"id": "generic-dom-course", "name": "通用课程页"},
    {"id": "wencai-school", "name": "文才学堂专用"},
)

DEFAULT_IMPLEMENTATION = "generic-dom-course"

#: 选择器字段上限,和插件端一致,防止把整页 HTML 塞进配置。
MAX_SELECTOR_LENGTH = 200
MAX_HOSTS = 50


def implementation_options() -> list[dict[str, str]]:
    """给控制台下拉框用的内置实现清单。"""
    return [dict(item) for item in BUILTIN_IMPLEMENTATIONS]


def _clean_selector(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    return value.strip()[:MAX_SELECTOR_LENGTH]


def normalize_adapter_config(raw: Any) -> dict[str, Any] | None:
    """规范化适配器配置。

    返回 ``None`` 表示"这条记录还没被配置成可下发的适配器"(比如采集时
    自动建出来的站点记录),这类记录不会下发给插件。
    """
    if not isinstance(raw, dict) or not raw:
        return None

    base = raw.get("base")
    if not isinstance(base, str) or base not in {item["id"] for item in BUILTIN_IMPLEMENTATIONS}:
        # 指向未知实现 = 插件跑不起来,宁可不下发也不要下发一个坏适配器
        return None

    selectors_raw = raw.get("selectors")
    selectors: dict[str, str] = {}
    if isinstance(selectors_raw, dict):
        for key in ("course", "chapter", "chapter_id_attribute", "current_chapter", "transcript", "video"):
            value = _clean_selector(selectors_raw.get(key))
            if value:
                selectors[key] = value

    return {"base": base, "selectors": selectors}


def resolve_adapter_config(raw: Any) -> dict[str, Any] | None:
    """把配置解析成可下发的形式,没指定实现时用默认实现兜底。

    控制台里先建站点、后补实现是常见路径:只填了域名的记录也应该能下发,
    否则用户会看到"配了却不同步"。默认用通用课程页实现——它既能取到章节,
    也能定位视频,覆盖面比纯视频页更广。
    """
    config = normalize_adapter_config(raw)
    if config is not None:
        return config
    if isinstance(raw, dict) and raw.get("base") not in (None, ""):
        # 明确指定了一个不存在的实现:这是配错了,不能悄悄换个实现糊弄过去
        return None
    return {"base": DEFAULT_IMPLEMENTATION, "selectors": {}}


def normalize_hosts(raw: Any) -> list[str]:
    """取出域名规则列表,去重并保持原有顺序。"""
    if not isinstance(raw, list):
        return []
    hosts: list[str] = []
    for item in raw:
        if not isinstance(item, str):
            continue
        value = item.strip()[:200]
        if value and value not in hosts:
            hosts.append(value)
        if len(hosts) >= MAX_HOSTS:
            break
    return hosts


def list_publishable_adapters(db: Session) -> list[dict[str, Any]]:
    """列出可以下发给插件的适配器。

    三个条件缺一不可:状态启用、有可执行实现、有域名规则。
    缺任何一项都意味着插件用不了这个适配器,下发过去只会误导用户。
    """
    sites = db.query(Site).order_by(Site.name.asc()).all()
    items: list[dict[str, Any]] = []
    for site in sites:
        if site.status != "enabled":
            continue
        config = resolve_adapter_config(site.adapter_config)
        if config is None:
            continue
        hosts = normalize_hosts((site.host_patterns or {}).get("hosts"))
        if not hosts:
            continue
        items.append(
            {
                "id": site.adapter_id,
                "name": site.name,
                "hosts": hosts,
                "base": config["base"],
                "selectors": config["selectors"],
            }
        )
    return items
