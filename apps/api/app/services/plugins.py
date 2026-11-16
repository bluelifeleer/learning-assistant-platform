from datetime import UTC, datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe

from fastapi import HTTPException, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.entities import ApiToken, Organization, PluginClient
from app.schemas.plugins import (
    PluginClientOut,
    PluginHeartbeatIn,
    PluginHeartbeatOut,
    PluginStatusOut,
    PluginTokenCreateOut,
)
from app.services.adapters import list_publishable_adapters

ONLINE_WINDOW = timedelta(minutes=2)


def hash_plugin_token(token: str) -> str:
    pepper = get_settings().api_token_pepper
    return sha256(f"{pepper}:{token}".encode()).hexdigest()


def ensure_default_organization(db: Session) -> Organization:
    # 多组织时取最早创建的组织作为"默认",保证确定性
    organization = db.query(Organization).order_by(Organization.created_at.asc()).first()
    if organization:
        return organization
    organization = Organization(name=get_settings().default_org_name, plan="local", license_status="inactive")
    db.add(organization)
    db.flush()
    return organization


def client_out(client: PluginClient, now: datetime | None = None) -> PluginClientOut:
    current_time = now or datetime.now(UTC)
    last_seen = client.last_seen_at
    if last_seen and last_seen.tzinfo is None:
        last_seen = last_seen.replace(tzinfo=UTC)
    online = bool(last_seen and current_time - last_seen <= ONLINE_WINDOW)
    return PluginClientOut(
        id=client.id,
        name=client.name,
        online=online,
        extension_version=client.extension_version,
        current_url=client.current_url,
        adapter_id=client.adapter_id,
        adapter_name=client.adapter_name,
        enabled_adapters=client.enabled_adapters or [],
        last_seen_at=client.last_seen_at,
    )


class PluginService:
    def __init__(self, db: Session):
        self.db = db

    def create_token(self, name: str) -> PluginTokenCreateOut:
        organization = ensure_default_organization(self.db)
        plain_token = f"lap_{token_urlsafe(32)}"
        token = ApiToken(
            organization_id=organization.id,
            user_id=None,
            token_hash=hash_plugin_token(plain_token),
            name=name,
        )
        self.db.add(token)
        self.db.flush()
        client = PluginClient(
            organization_id=organization.id,
            token_id=token.id,
            name=name,
            enabled_adapters=["wencai-school", "generic-video"],
        )
        self.db.add(client)
        self.db.commit()
        self.db.refresh(client)
        return PluginTokenCreateOut(token=plain_token, token_id=token.id, client=client_out(client))

    def revoke_token(self, token_id: str) -> None:
        token = self.db.query(ApiToken).filter(ApiToken.id == token_id, ApiToken.user_id.is_(None)).first()
        if not token:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plugin token not found")
        token.revoked_at = datetime.now(UTC)
        self.db.commit()

    def authenticate(self, bearer_token: str) -> ApiToken:
        """校验插件 Token,返回对应的 ApiToken。

        插件 Token 用的是 sha256(pepper:token)，和控制台会话 Token 的
        hmac 校验不是一回事，所以这里独立走一套，不能复用 require_current_user。
        """
        token_hash = hash_plugin_token(bearer_token)
        now = datetime.now(UTC)
        token = (
            self.db.query(ApiToken)
            .filter(
                ApiToken.token_hash == token_hash,
                ApiToken.revoked_at.is_(None),
                or_(ApiToken.expires_at.is_(None), ApiToken.expires_at > now),
            )
            .first()
        )
        if not token:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid plugin token")
        return token

    def list_adapters(self) -> list[dict[str, object]]:
        """列出可以下发给插件的站点适配器。

        适配器是按域名匹配到具体站点的，这里返回"可执行"的定义：
        复用哪个内置实现 + 选择器覆盖。插件拿不到采集逻辑本身——
        那是 base 指向的内置实现负责的事。
        """
        return list_publishable_adapters(self.db)

    def heartbeat(self, bearer_token: str, payload: PluginHeartbeatIn) -> PluginHeartbeatOut:
        token = self.authenticate(bearer_token)
        client = self.db.query(PluginClient).filter(PluginClient.token_id == token.id).first()
        if not client:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Plugin client not found")
        now = datetime.now(UTC)
        token.last_used_at = now
        client.extension_version = payload.extension_version
        client.current_url = payload.current_url
        client.adapter_id = payload.adapter_id
        client.adapter_name = payload.adapter_name
        client.enabled_adapters = payload.enabled_adapters
        client.last_seen_at = now
        self.db.commit()
        self.db.refresh(client)
        return PluginHeartbeatOut(status="online", client=client_out(client, now=now))

    def status(self) -> PluginStatusOut:
        clients = self.db.query(PluginClient).order_by(PluginClient.created_at.desc()).all()
        return PluginStatusOut(clients=[client_out(client) for client in clients])
