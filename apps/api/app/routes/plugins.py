from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.deps import require_bearer_token, require_current_user, require_owner
from app.db.session import get_db
from app.models.entities import User
from app.schemas.plugins import (
    PluginAdapterItem,
    PluginAdapterListOut,
    PluginHeartbeatIn,
    PluginHeartbeatOut,
    PluginStatusOut,
    PluginTokenCreateIn,
    PluginTokenCreateOut,
)
from app.services.plugins import PluginService

router = APIRouter(tags=["plugins"])


def extension_root() -> Path:
    return Path(__file__).resolve().parents[3] / "extension"


def build_extension_zip(root: Path | None = None) -> bytes:
    source_root = root or extension_root()
    required_files = [
        source_root / "manifest.json",
        source_root / "options.html",
        source_root / "dist" / "content.js",
        source_root / "dist" / "background.js",
        source_root / "dist" / "options.js",
        source_root / "assets" / "icon-16.png",
        source_root / "assets" / "icon-32.png",
        source_root / "assets" / "icon-48.png",
        source_root / "assets" / "icon-128.png",
    ]
    missing = [str(path.relative_to(source_root)) for path in required_files if not path.exists()]
    if missing:
        raise FileNotFoundError(f"Extension build is missing: {', '.join(missing)}")

    buffer = BytesIO()
    with ZipFile(buffer, "w", ZIP_DEFLATED) as archive:
        for path in required_files:
            archive.write(path, path.relative_to(source_root).as_posix())
    return buffer.getvalue()


def get_plugin_service(db: Session = Depends(get_db)) -> PluginService:
    return PluginService(db)


@router.post("/plugin-tokens", response_model=PluginTokenCreateOut)
def create_plugin_token(
    payload: PluginTokenCreateIn,
    _: User = Depends(require_owner),
    service: PluginService = Depends(get_plugin_service),
) -> PluginTokenCreateOut:
    return service.create_token(payload.name)


@router.delete("/plugin-tokens/{token_id}", status_code=204)
def revoke_plugin_token(
    token_id: str,
    _: User = Depends(require_owner),
    service: PluginService = Depends(get_plugin_service),
) -> Response:
    service.revoke_token(token_id)
    return Response(status_code=204)


@router.get("/plugin-status", response_model=PluginStatusOut)
def plugin_status(_: User = Depends(require_current_user), service: PluginService = Depends(get_plugin_service)) -> PluginStatusOut:
    return service.status()


@router.get("/plugin-package")
def plugin_package(_: User = Depends(require_current_user)) -> Response:
    try:
        content = build_extension_zip()
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Extension package is not available") from None
    return Response(
        content=content,
        media_type="application/zip",
        headers={"content-disposition": 'attachment; filename="learning-assistant-extension.zip"'},
    )


@router.post("/plugin-heartbeat", response_model=PluginHeartbeatOut)
def plugin_heartbeat(
    payload: PluginHeartbeatIn,
    token: str = Depends(require_bearer_token),
    service: PluginService = Depends(get_plugin_service),
) -> PluginHeartbeatOut:
    return service.heartbeat(token, payload)


@router.get("/plugin/adapters", response_model=PluginAdapterListOut)
def plugin_adapters(
    token: str = Depends(require_bearer_token),
    service: PluginService = Depends(get_plugin_service),
) -> PluginAdapterListOut:
    """插件拉取可用的站点适配器。

    走插件 Token 鉴权（和控制台会话 Token 是两套体系，插件手上只有插件 Token）。
    适配器在这里被"编译"成插件能执行的形式：复用哪个内置实现 + 选择器覆盖。
    """
    service.authenticate(token)
    return PluginAdapterListOut(items=[PluginAdapterItem(**item) for item in service.list_adapters()])
