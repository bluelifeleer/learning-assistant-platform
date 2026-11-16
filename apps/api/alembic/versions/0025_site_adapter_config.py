"""站点适配器下发配置

给 sites 表补一列 adapter_config，记录"这个站点该用哪个内置实现采集、
选择器要不要覆盖"。此前 sites 只有 id/name/host_patterns/status，
插件拿到的只是名字和域名，没有可执行的定义，无法真正采集。

Revision ID: 0025_site_adapter_config
Revises: 0024_import_target_course
Create Date: 2026-11-16

"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0025_site_adapter_config"
down_revision: str | None = "0024_import_target_course"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 已有行没有可执行定义，补一个空对象；插件会跳过这类记录
    op.add_column(
        "sites",
        sa.Column("adapter_config", sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
    )


def downgrade() -> None:
    op.drop_column("sites", "adapter_config")
