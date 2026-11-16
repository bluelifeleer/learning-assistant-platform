from datetime import datetime

from pydantic import BaseModel, Field


class PluginTokenCreateIn(BaseModel):
    name: str = Field(default="Chrome extension", min_length=1, max_length=120)


class PluginClientOut(BaseModel):
    id: str
    name: str
    online: bool
    extension_version: str | None = None
    current_url: str | None = None
    adapter_id: str | None = None
    adapter_name: str | None = None
    enabled_adapters: list[str] = []
    last_seen_at: datetime | None = None


class PluginTokenCreateOut(BaseModel):
    token: str
    token_id: str
    client: PluginClientOut


class PluginHeartbeatIn(BaseModel):
    extension_version: str | None = None
    current_url: str | None = None
    adapter_id: str | None = None
    adapter_name: str | None = None
    enabled_adapters: list[str] = []


class PluginHeartbeatOut(BaseModel):
    status: str
    client: PluginClientOut


class PluginAdapterItem(BaseModel):
    """下发给插件的站点适配器定义。

    只带"可执行"的信息：复用哪个内置实现、选择器怎么覆盖、匹配哪些域名。
    插件拿不到也不需要采集逻辑本身——那部分由 base 指向的内置实现提供。
    """

    id: str
    name: str
    hosts: list[str] = []
    base: str
    selectors: dict[str, str] = {}


class PluginAdapterListOut(BaseModel):
    items: list[PluginAdapterItem] = []


class PluginStatusOut(BaseModel):
    clients: list[PluginClientOut]
