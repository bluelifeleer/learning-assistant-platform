"""控制台站点适配器 → 插件下发。

覆盖这条链路上的关键约束：
- 控制台保存的 adapter_config 能原样持久化；
- 插件用插件 Token 能拉到适配器（控制台会话 Token 不行，那是另一套鉴权）；
- 只有"启用 + 有域名规则 + 实现可执行"的适配器才会下发。
"""

from __future__ import annotations

from app.models.entities import Site


def create_plugin_token(client, headers) -> str:
    response = client.post("/api/v1/plugin-tokens", json={"name": "Edge local"}, headers=headers)
    assert response.status_code == 200
    return response.json()["token"]


def test_adapter_config_is_persisted(client, auth_headers):
    create_response = client.post(
        "/api/v1/adapters",
        headers=auth_headers,
        json={
            "adapter_id": "huawei-development-video",
            "name": "华为开发学习视频",
            "status": "enabled",
            "host_patterns": {"hosts": ["developer.huawei.com"]},
            "adapter_config": {
                "base": "generic-video",
                "selectors": {"course": "h1.title", "chapter": ".lesson-list li"},
            },
        },
    )
    assert create_response.status_code == 200
    assert create_response.json()["adapter_config"]["base"] == "generic-video"

    listed = client.get("/api/v1/adapters", headers=auth_headers).json()["items"]
    item = next(entry for entry in listed if entry["adapter_id"] == "huawei-development-video")
    assert item["adapter_config"]["selectors"]["course"] == "h1.title"


def test_adapter_list_exposes_available_implementations(client, auth_headers):
    response = client.get("/api/v1/adapters", headers=auth_headers)

    assert response.status_code == 200
    implementations = {entry["id"] for entry in response.json()["implementations"]}
    assert {"generic-video", "generic-dom-course", "wencai-school"} <= implementations


def test_plugin_can_pull_adapters_with_its_own_token(client, auth_headers):
    client.post(
        "/api/v1/adapters",
        headers=auth_headers,
        json={
            "adapter_id": "huawei-development-video",
            "name": "华为开发学习视频",
            "status": "enabled",
            "host_patterns": {"hosts": ["developer.huawei.com"]},
            "adapter_config": {"base": "generic-video", "selectors": {}},
        },
    )
    token = create_plugin_token(client, auth_headers)

    response = client.get("/api/v1/plugin/adapters", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    items = response.json()["items"]
    item = next(entry for entry in items if entry["id"] == "huawei-development-video")
    assert item["name"] == "华为开发学习视频"
    assert item["hosts"] == ["developer.huawei.com"]
    assert item["base"] == "generic-video"


def test_plugin_adapters_require_a_valid_plugin_token(client, auth_headers):
    response = client.get("/api/v1/plugin/adapters", headers=auth_headers)

    # 控制台会话 Token 不是插件 Token，不能用来拉适配器
    assert response.status_code == 401


def test_plugin_adapters_reject_unknown_token(client):
    response = client.get("/api/v1/plugin/adapters", headers={"Authorization": "Bearer lap_not_a_real_token"})

    assert response.status_code == 401


def test_disabled_adapter_is_not_published(client, auth_headers):
    client.post(
        "/api/v1/adapters",
        headers=auth_headers,
        json={
            "adapter_id": "disabled-adapter",
            "name": "停用的适配器",
            "status": "disabled",
            "host_patterns": {"hosts": ["disabled.example.com"]},
            "adapter_config": {"base": "generic-video", "selectors": {}},
        },
    )
    token = create_plugin_token(client, auth_headers)

    response = client.get("/api/v1/plugin/adapters", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    assert all(entry["id"] != "disabled-adapter" for entry in response.json()["items"])


def test_adapter_without_host_rules_is_not_published(client, auth_headers):
    client.post(
        "/api/v1/adapters",
        headers=auth_headers,
        json={
            "adapter_id": "no-host-adapter",
            "name": "没有域名的适配器",
            "status": "enabled",
            "host_patterns": {},
            "adapter_config": {"base": "generic-video", "selectors": {}},
        },
    )
    token = create_plugin_token(client, auth_headers)

    response = client.get("/api/v1/plugin/adapters", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    assert all(entry["id"] != "no-host-adapter" for entry in response.json()["items"])


def test_adapter_pointing_at_unknown_implementation_is_not_published(client, auth_headers):
    client.post(
        "/api/v1/adapters",
        headers=auth_headers,
        json={
            "adapter_id": "bad-base-adapter",
            "name": "实现不存在的适配器",
            "status": "enabled",
            "host_patterns": {"hosts": ["bad.example.com"]},
            "adapter_config": {"base": "not-a-real-implementation", "selectors": {}},
        },
    )
    token = create_plugin_token(client, auth_headers)

    response = client.get("/api/v1/plugin/adapters", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    assert all(entry["id"] != "bad-base-adapter" for entry in response.json()["items"])


def test_adapter_without_explicit_implementation_uses_the_default(client, auth_headers, session_factory):
    """只填了域名的适配器也要能用：默认复用通用课程页实现。"""
    client.post(
        "/api/v1/adapters",
        headers=auth_headers,
        json={
            "adapter_id": "default-base-adapter",
            "name": "只填了域名的适配器",
            "status": "enabled",
            "host_patterns": {"hosts": ["default.example.com"]},
        },
    )
    token = create_plugin_token(client, auth_headers)

    response = client.get("/api/v1/plugin/adapters", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    item = next(entry for entry in response.json()["items"] if entry["id"] == "default-base-adapter")
    assert item["base"] == "generic-dom-course"


def test_sites_created_by_capture_are_not_published(client, auth_headers, session_factory):
    """采集时自动建的站点记录没有域名规则，不该被当成适配器下发。"""
    db = session_factory()
    try:
        db.add(Site(adapter_id="captured-site", name="captured-site", host_patterns={"last_seen_url": "https://x.test/"}, status="enabled"))
        db.commit()
    finally:
        db.close()
    token = create_plugin_token(client, auth_headers)

    response = client.get("/api/v1/plugin/adapters", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    assert all(entry["id"] != "captured-site" for entry in response.json()["items"])


def test_updating_adapter_config_keeps_its_hosts(client, auth_headers):
    client.post(
        "/api/v1/adapters",
        headers=auth_headers,
        json={
            "adapter_id": "huawei-development-video",
            "name": "华为开发学习视频",
            "status": "enabled",
            "host_patterns": {"hosts": ["developer.huawei.com"]},
            "adapter_config": {"base": "generic-video", "selectors": {}},
        },
    )

    update_response = client.put(
        "/api/v1/adapters/huawei-development-video",
        headers=auth_headers,
        json={"adapter_config": {"base": "generic-dom-course", "selectors": {"chapter": ".lesson-list li"}}},
    )

    assert update_response.status_code == 200
    assert update_response.json()["adapter_config"]["base"] == "generic-dom-course"
    assert update_response.json()["host_patterns"]["hosts"] == ["developer.huawei.com"]
