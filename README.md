# Learning Assistant Platform

通用学习内容采集与笔记平台。系统包含 Chrome 插件、Python FastAPI 服务、PostgreSQL / MySQL 数据库和 React 控制台。

## 合规边界

本项目只做学习资料采集、字幕整理、笔记、提醒、高亮和导出。不自动刷课，不伪造学习记录，不自动保存平台学习进度，不绕过视频播放或平台检测。

## 本地开发

推荐按传统 PHP Web 项目的安装体验来跑：先准备运行环境，启动服务，进入控制台安装器，由安装器检测数据库并写入 `.env`。

1. 安装 Python 3.11+、Node.js、pnpm、Docker Desktop。
2. 在 `apps/api` 创建虚拟环境并安装依赖：
   - Windows: `python -m venv .venv`，然后 `.\.venv\Scripts\python -m pip install -e .[dev]`
   - macOS / Linux: `python3 -m venv .venv`，然后 `./.venv/bin/python -m pip install -e '.[dev]'`
3. 在项目根目录运行 `pnpm install`。
4. 启动一个本地数据库：
   - Windows: `scripts\db-docker.ps1 postgresql`，或 `scripts\db-docker.ps1 mysql`
   - macOS / Linux: `./scripts/db-docker.sh postgresql`，或 `./scripts/db-docker.sh mysql`
5. 启动 API 和控制台：
   - Windows: `scripts\dev.cmd`（推荐，双击也行）或 `scripts\dev.ps1`
   - macOS / Linux: `./scripts/dev.sh`
6. 打开控制台 `http://127.0.0.1:17891`，未安装时会进入“系统安装向导”。
7. 在安装器里测试数据库连接，填写组织、管理员、License Key，然后初始化。
8. 在 Chrome 扩展管理页加载 `apps/extension` 构建结果。

如果你已有远端 PostgreSQL、MySQL 或 MariaDB，第 4 步可以跳过，直接在安装器里填写远端数据库地址。

> **Windows 执行策略报错**：直接跑 `scripts\dev.ps1` 可能提示 `cannot be loaded. The file ... is not digitally signed`，这是因为当前终端的执行策略（如 AllSigned）不接受未签名脚本。用 `scripts\dev.cmd` 启动即可——它只对本进程加 `-ExecutionPolicy Bypass`，不改系统设置。等价的单次命令是：
>
> ```powershell
> powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1
> ```
>
> 只想单独重启 API 时，可以完全绕开脚本：`cd apps\api` 后执行 `.\.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 17890`（注意 uvicorn 没开 `--reload`，改完后端代码要手动重启）。

## Docker 部署（单机）

本地开发仍然用上面的 `scripts\dev.cmd` / `./scripts/dev.sh`，**部署是另一条路径**，两者互不影响。

```bash
cp .env.production.example .env.production     # 改掉 POSTGRES_PASSWORD 与 API_TOKEN_PEPPER
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
```

打开 `http://<主机>:8080`（`WEB_PORT` 可改）。组成三个容器：

| 容器 | 作用 |
|---|---|
| `web` | nginx 托管控制台静态文件，并把 `/api/*` 反代到 `api:17890`（同源，无跨域） |
| `api` | uvicorn；入口先 `alembic upgrade head` 再启动；`healthcheck` 打 `/api/v1/health` |
| `postgres` | 数据卷 `pgdata`；导出与截图分别挂 `exports` / `screenshots` / `note_images` 卷 |

要点：

- **必须改 `API_TOKEN_PEPPER`**：`APP_ENV=production` 时用默认值会直接拒绝启动（有测试覆盖）。
- `POSTGRES_PASSWORD` 不要含 `@ : /`，compose 会把它拼进 `DATABASE_URL`。
- 升级：`docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build`，迁移随容器启动自动执行；**单副本**部署才安全，多副本要改成独立迁移 job。
- 备份：`pg_dump -Fc` + 打包三个媒体卷；恢复前先确认目标库为空。
- 控制台构建时注入 `VITE_API_BASE_URL=/api/v1`；本地开发不设这个变量，仍默认打 `http://127.0.0.1:17890/api/v1`。
- 没装 Docker 的机器无法验证镜像构建，首次部署请先在本机 `docker compose ... build` 跑通再上线。

### 备份与恢复

备份内容是「数据库 dump + 三个媒体目录」，产物是一个带校验和与清单的目录：

```powershell
.\scripts\backup.ps1                                  # 写到 .\backups\learn-assistant-<时间戳>\
.\scripts\backup.ps1 -Out D:\backups -Keep 7          # 指定目录，只留最近 7 份
```

```bash
./scripts/backup.sh --out /var/backups --keep 7
```

产物：`db.dump`（`pg_dump -Fc`）、`media.tar.gz`、`checksums.sha256`、`manifest.json`（时间、库名、alembic 版本、媒体文件数）。

恢复会**覆盖当前数据库**，需要显式确认：

```powershell
.\scripts\restore.ps1 .\backups\learn-assistant-20261029-200000
```

```bash
./scripts/restore.sh backups/learn-assistant-20261029-200000
```

流程固定：校验 `checksums.sha256` → 停 `api` / `web` → 重建 `public` schema → `pg_restore` → 用一次性容器把媒体解回 `/data` → 重新拉起（入口自动 `alembic upgrade head`）。

注意：

- 脚本通过 `docker compose` 操作容器，备份机要能跑 compose；dump 用自定义格式，跨 PostgreSQL 小版本可恢复。
- **校验和不通过会直接中止**，不会半途覆盖数据库。
- 恢复前先跑一次备份，留一条退路；恢复后打开控制台抽查课程与截图。
- 非 Docker 环境没有脚本可用：`pg_dump -Fc` + 直接拷 `exports` / `screenshots` / `note_images` 三个目录即可。
- 定时备份：Windows 用「任务计划程序」调 `backup.ps1`，Linux 用 cron 调 `backup.sh`；建议配 `-Keep` / `--keep`。

## AI 配置

AI 摘要和自动出题使用 **OpenAI 兼容端点**，在控制台"设置 → AI 设置"中填写：

- **Base URL**：API 地址(不含 `/chat/completions`)
- **API Key**：密钥只保存在服务端,界面上只显示掩码
- **模型名**：从下拉预设里选,或选"自定义模型…"手填,如 `deepseek-chat`、`kimi-k3`、`qwen2.5:7b`
- **视觉模型**(可选):截图 OCR 使用,需多模态模型,如 `kimi-k3`、`qwen-vl-max`;留空则与对话模型共用
- **新章节自动生成**：开关默认关闭;开启后章节字幕满 20 段会自动生成章节摘要

常见服务示例：

| 服务 | Base URL | 说明 |
|---|---|---|
| DeepSeek | `https://api.deepseek.com/v1` | 模型 `deepseek-chat` |
| Kimi(月之暗面) | `https://api.moonshot.cn/v1` | 模型 `kimi-k3`、`kimi-k2.6`、`kimi-k2.7-code` 等 |
| Ollama(本地) | `http://127.0.0.1:11434/v1` | 任意已拉取模型,API Key 可填任意非空值 |

填写后点"测试连接"验证可用性。未配置时 AI 相关按钮会提示先完成配置。课程问答同样使用这里的配置。

> **测试连接报 `SSL: CERTIFICATE_VERIFY_FAILED` / `self-signed certificate in certificate chain`**
>
> 这是本机的抓包代理（Charles、mitmproxy、Fiddler 等）用自建根证书重签了 TLS，而 Python 只信任 `certifi` 里的证书（浏览器走 Windows 证书库，所以网页正常）。在 `.env` 里二选一：
>
> ```ini
> # 1) 大模型请求直连，不走系统代理（代理只为调试其他流量时推荐）
> LLM_DISABLE_PROXY=true
>
> # 2) 仍然走代理，但额外信任一个 CA bundle（代理根证书拼进 certifi 的 cacert.pem）
> LLM_CA_BUNDLE=C:\path\to\ca-bundle.pem
> ```
>
> 改完要重启 API。也可以直接关掉代理软件或在代理里把 `api.moonshot.cn` 设为直连。

## 邮箱配置

邮件推送(发送笔记、AI 学习总结)使用 **SMTP 授权码**,在控制台"设置 → 邮箱设置"中填写:

- **SMTP 主机 / 端口**:如 `smtp.qq.com:465`(465 端口走 SSL,其他端口自动使用 STARTTLS)
- **SMTP 账号 / 授权码**:QQ、163 等邮箱需在邮箱设置里单独开启 SMTP 并生成"授权码",不是邮箱登录密码;授权码只保存在服务端,界面上只显示掩码
- **发件地址**:可留空,默认使用 SMTP 账号
- **收件地址**:笔记和学习总结都发到这个地址
- **自动发送学习总结**:开关默认关闭;可选"每天 / 每周"和发送整点(0-23,服务器本地时间)。每天 = 每天该整点后发送当天首封;每周 = 每周一该整点后发送。API 每 15 分钟检查一次是否到期

常见邮箱示例:

| 邮箱 | SMTP 主机 | 端口 | 说明 |
|---|---|---|---|
| QQ 邮箱 | `smtp.qq.com` | 465 | 设置 → 账户 → 开启 SMTP 服务,生成授权码 |
| 163 邮箱 | `smtp.163.com` | 465 | 设置 → POP3/SMTP/IMAP → 开启 SMTP,获取授权码 |
| Gmail | `smtp.gmail.com` | 587 | 需开启两步验证后创建"应用专用密码"(App Password) |

填写后点"发送测试邮件"验证可用性。未配置时,发送笔记和学习总结会提示先完成配置;学习总结内容若已配置 AI,会由 AI 生成"学习重点总结"段落,否则使用统计数据模板。

## 一键数据库

本地开发默认账号保持和安装器一致：

```powershell
# PostgreSQL: 127.0.0.1:5432
scripts\db-docker.ps1 postgresql

# MySQL: 127.0.0.1:3306
scripts\db-docker.ps1 mysql

# 同时启动两种数据库
scripts\db-docker.ps1 all
```

macOS / Linux:

```bash
# PostgreSQL: 127.0.0.1:5432
./scripts/db-docker.sh postgresql

# MySQL: 127.0.0.1:3306
./scripts/db-docker.sh mysql

# 同时启动两种数据库
./scripts/db-docker.sh all
```

默认连接参数：

```text
host=127.0.0.1
database=learn_assistant
username=learn_assistant
password=learn_assistant
```

## 默认端口

- API: `http://127.0.0.1:17890`
- 控制台: `http://127.0.0.1:17891`

## 主要模块

- `apps/api`: FastAPI 服务、PostgreSQL / MySQL 数据模型、Alembic 迁移、导出器。
- `apps/extension`: Manifest V3 Chrome 插件、站点 adapter、采集浮层、安全护栏。
- `apps/console`: React 管理控制台和系统安装器。
- `docs/superpowers`: 设计文档和实施计划。

## 功能特性

- **课程采集**:插件自动上报课程结构(章/节两级章节树)、字幕文本(页面字幕 / track 字幕文件)和播放事件;支持"外壳页面 + 播放器 iframe"结构的学习平台,章节树动态渲染后自动补报。
- **时间点笔记**:学习页浮层点击"添加笔记",保存时自动带上视频当前时间点;控制台笔记页提供 Markdown 编辑器(工具栏、实时预览、图片粘贴/上传),课程详情页按章节查看字幕、笔记和截图。
- **浮层学习辅助**:浮层显示当前字幕与时间点，点字幕即可记笔记；支持"标记疑问"、保存后直接加入复习、划词记笔记与 Alt 快捷键；浮层可拖动、记忆位置、切换透明度、Alt+H 收起。
- **截图存证**:浮层"截图存证"截取当前画面，先在内置编辑器里裁剪、马赛克打码、添加文字标注再上传；关联课程/章节/视频时间点。控制台课程详情页缩略图网格展示，弹层查看器支持左右按钮和 ←/→ 键切换、Esc 关闭。适合 PPT 课件类无字幕轨的视频。
- **浮层 AI / 双语字幕 / 学习小结**:浮层内可对当前字幕提问；开启"双语"后并排显示原文和译文（按字幕语言自动选中/英）；每次学习结束点浮层里的"本次 X 分钟"查看笔记/疑问/截图/复习卡小结并复制。
- **继续上次 / 到期提醒**:浮层显示"继续上次 12:34"，点击只定位不自动播放；可在选项页设置每天的提醒时间，后台按时检查到期复习卡，同一天最多发一次浏览器通知。
- **自定义站点与文章页**:选项页可用 CSS selector 配置任意学习站点；还能开启"文章/文档页笔记",在普通网页上划词记笔记。Chrome 原生 PDF 查看器无法注入脚本,PDF 文字层暂不支持。
- **控制台站点适配器**:控制台"站点适配器"页维护的公共适配器按域名规则匹配学习平台,插件每分钟随心跳自动同步,也可在选项页点"立即同步"立即生效。适配器复用插件内置的采集实现,必要时可用 CSS selector 覆盖;采集到的课程会归到对应适配器下。
- **复习记忆**:笔记可一键生成复习卡片(正面为笔记,背面为该时间点附近字幕),控制台"复习"页按简化 SM-2 间隔重复算法抽认;"导出"页支持 Anki TSV 格式,可直接导入 Anki。
- **AI 摘要**:基于章节字幕一键生成章节摘要(摘要、大纲、知识点清单),课程级摘要由章节摘要自动聚合;字幕超长章节自动分块处理。支持手动触发生成,也可在设置中开启"新章节自动生成"。
- **AI 出题**:基于章节字幕自动生成问答闪卡(直接进入复习到期队列)和选择题/判断题(控制台"测验"页作答判分);同一章节的重复生成请求会自动去重。
- **掌握度统计**:测验作答后自动记录答题明细,"掌握度"按章节聚合答题总数、正确率和最近作答时间,支持按课程过滤,直观定位薄弱章节。
- **学习档案 PDF 导出**:导出格式新增"学习档案 PDF"(report_pdf),按课程汇总章节学习时长、笔记数、截图数、测验正确率和 AI 摘要提取的学习重点;可导出单门课程或全部课程总档案,中文排版无需额外字体文件。
- **邮件推送**:配置 SMTP(QQ / 163 / Gmail 授权码)后可一键把带字幕上下文的笔记发送到邮箱;AI 学习总结统计近期笔记、学习时长、复习、测验与到期卡片,支持手动立即发送和按"每天 / 每周"定时自动发送。
- **课程问答**:在课程详情页对课程内容直接提问,系统检索相关字幕后由 AI 生成中文回答,引用处带 [mm:ss] 时间点并列出出处章节与字幕摘录;支持多轮对话上下文,可限定单章范围。
- **学习进度追踪**:章节按播放会话/笔记/截图自动标记"学过","总览"页展示连续学习天数、本周学习时长(目标分钟数可在设置调整)、"继续学习"一键回到上次章节和每门课的进度条。
- **全局笔记页**:控制台"笔记"页按课程分组展示全部笔记,支持按课程和学习标签(考点/高频/简答/疑问)筛选;字幕列表每行可一键"转笔记"。
- **章节状态徽标**:课程详情页章节树显示每章状态(已学习/有字幕/有笔记/已摘要/已出题),一眼看出每章的加工进度。
- **截图 OCR**:配置视觉模型后,可将章节截图批量识别为字幕段(无字幕章节也能用 AI 摘要/出题/问答),也可在截图查看器单张识别文字;识别结果缓存复用,重复执行不重复生成。
- **全文搜索**:控制台"搜索"页同时检索笔记和字幕内容,结果带课程/章节/时间点。
- **题目管理**:控制台"测验"页可展开"题目管理",按课程/章节列出题目,支持改题干/答案/解析、单题删除与"清空当前范围";选择题的答案必须在选项内,判断题固定为正确/错误。
- **课程维护**:课程页支持批量归档/恢复(作用于当前筛选结果);owner 可永久删除课程,连带章节、字幕、笔记、截图(含磁盘文件)、复习卡、题目与学习会话一起清理,导出记录只解除课程引用。
- **课程合并**:重复采集产生的同名课程可合并——把来源课程的章节、字幕、笔记、截图、复习卡、题目与学习会话全部搬到目标课程,同外部 id 的章节并成一章(章节摘要保留目标那份,手写备忘两端拼接),重复的卡片与题目按内容去重,然后删除来源课程;导出记录只解除引用。
- **学习统计**:控制台"总览"页展示课程、笔记、字幕、播放事件总量和近 7 天每日活动。
- **导出**:Markdown / JSON / Anki / 学习档案 PDF 四种格式,外加 **完整包 `.lapkg`**(zip,含章节、字幕、笔记、截图、复习卡、测验题与 AI 摘要,媒体可含可省),导出在后台生成并显示进度,完成后在控制台直接下载;导出记录展示文件名、体积与对象统计,超过保留份数/天数会被自动清理。
- **导入 / 跨设备迁移**:控制台"导入导出"页可批量选课程导出完整包,在另一台设备上传导入;也支持导入 Anki 纯文本导出(`.tsv`/`.txt`)与 CSV 笔记/卡片。导入前先 dry-run 预览会新增多少对象,策略可选合并/新建副本/覆盖,重复导入不产生副本,支持取消、进度与 JSON 报告下载。
- **离线队列与隐私**:笔记/截图网络失败时进入本地队列，恢复后自动补传（单条超过 3MB 的截图不入队）；可暂停指定域名或开启隐私模式禁用截图。
- **在线状态自愈**:插件后台每分钟周期心跳(chrome.alarms),API 重启后插件自动恢复在线,无需手动重连。
- **安全**:全部业务接口 Bearer 鉴权、安装向导安装后锁定、注册开关默认关闭、token 可吊销、pepper 随机生成。

## 扩展已知限制

- **Chrome 原生 PDF 查看器**：它是受保护的扩展页面，content script 无法注入，因此无法读取 PDF 文字层。需要 PDF 笔记时可先用截图存证，或把 PDF 内容复制到普通文章页；独立 PDF.js 查看器不在当前范围内。
- **浏览器范围**：当前只支持 Chromium 系（Chrome / Edge）的 Manifest V3。Firefox 的后台模型和 `browser.*` API 不同，Safari 需要 Xcode App Extension 工程，均未移植。
- **站点权限**：为保证自动挂载，manifest 仍使用 `<all_urls>`；没有做可选 host 权限收窄。用"暂停站点"和隐私模式降低误采集，但首次授权范围仍然较大。
- **语音输入**：依赖浏览器的 `SpeechRecognition` 和麦克风授权，部分站点/iframe 会拒绝，失败时浮层会提示，不会静默上传音频。
- **AI 功能**：需要先在控制台配置 LLM。扩展侧已用本地 mock LLM 验证完整链路，真实模型效果取决于供应商。

## 跨设备迁移

把一台设备上的课程（含字幕、笔记、截图、AI 摘要、复习卡、测验）搬到另一台设备：

1. **设备 A**：控制台左侧「导入导出」→ 勾选课程（不勾 = 全部课程）→ 格式选「完整包（.lapkg）」→ 视需要勾上「包含截图与笔记图片」→ 点「创建导出」。任务在后台生成，完成后自动下载。
2. **传输**：把 `.lapkg` 拷到 U 盘 / 网盘 / 局域网共享。包就是普通 zip，可以先解开检查内容。
3. **设备 B**：登录后进入「导入导出」→「选择导入包」→ 先点「预览（不写入）」，确认新增的课程/章节/字幕/笔记/截图数量符合预期。
4. 选好策略后点「确认导入」：
   - **合并**（默认）：只补缺失内容，B 上已有对象按自然键匹配后跳过，不覆盖本地改动；重复导入不产生副本
   - **新建副本**：不匹配已有课程，直接新建一份带后缀的副本，本地数据完全不动
   - **覆盖**：复用同名课程与章节，但章节内的字幕/笔记/截图/摘要会先清空再写入（需连点两次确认）
5. 完成后可下载 JSON 报告。笔记里的图片按 id 保留，导入后不会裂图。

注意事项：

- **学习时长不迁移**：`video_sessions` 记录的是本机观看轨迹，导入的课程在 B 上显示「未学过」，总览页的连续天数与时长不会被 A 的历史污染。
- **卡片 / 笔记类文件**（Anki 导出 `.tsv`/`.txt`、CSV）可以导入，并能选择挂到已有课程上；完整包自带课程结构，不能指定目标课程。
- 同一个包 24 小时内重复导入会提示「已经导入过」；导入本身幂等，重复执行不会产生副本。
- 导入与导出都在后台执行，列表里能看到进度；服务重启会把中断的任务标记为失败，重新导入即可。
- 导出文件默认永久保留，可在 `.env` 里用 `EXPORT_RETENTION_COUNT` / `EXPORT_RETENTION_DAYS` 设置保留策略，或在「导入导出」页手动清理。

## 数据库迁移

安装器初始化会自动执行 Alembic 迁移。日常启动时,`scripts\dev.ps1`(Windows)和 `scripts/dev.sh`(macOS / Linux)都会在启动 API 前自动执行 `alembic upgrade head`;迁移失败会中止启动并提示检查数据库连接(`start-macos.command` / `start-linux.sh` 内部调用 `dev.sh`,行为一致)。

如需手动应用(例如只升级代码、暂不启动服务):

```powershell
Set-Location apps\api
.\.venv\Scripts\python -m alembic upgrade head
```

macOS / Linux:

```bash
cd apps/api
./.venv/bin/python -m alembic upgrade head
```

查看当前版本 / 回退一步:

```bash
cd apps/api
./.venv/bin/python -m alembic current
./.venv/bin/python -m alembic downgrade -1
```

## 开放注册

注册接口默认关闭(`ALLOW_REGISTRATION=false`),账号通过安装器创建的管理员登录。如需开放注册,在 API 环境中设置 `ALLOW_REGISTRATION=true` 后重启 API。

## 常用命令

```powershell
# 后端测试
Set-Location apps\api
.\.venv\Scripts\python -m pytest tests -q

# 插件测试和类型检查
Set-Location ..\..
pnpm --filter @learn-assistant/extension test
pnpm --filter @learn-assistant/extension build

# 控制台测试和构建
pnpm --filter @learn-assistant/console test
pnpm --filter @learn-assistant/console build

# lint（Python 用 ruff，前端用 eslint）
pnpm lint
Set-Location apps\api; .\.venv\Scripts\python -m ruff check app tests

# 端到端（Playwright，自动起独立 sqlite 库 + 控制台 + 假学习站点，不会碰真实数据库）
Set-Location ..\..
pnpm test:e2e            # 25 条：控制台 20 + 扩展 5
pnpm test:e2e:console    # 只跑控制台
pnpm test:e2e:extension  # 只跑扩展
```

## 忘记密码 / 重置密码

登录页没有"忘记密码"入口,密码忘记或登录不上时,在本机命令行重置(直接写数据库,不需要登录):

```powershell
Set-Location apps\api

# 随机生成一个 16 位强密码并写入,终端会打印出来
.\.venv\Scripts\python -m scripts.reset_password --account thebulelife@163.com --generate

# 或者指定新密码(6 位以上),不加 --password 则交互输入
.\.venv\Scripts\python -m scripts.reset_password --account thebulelife@163.com --password "你的新密码"

# 保留已登录的会话(默认会吊销该账号全部控制台会话)
.\.venv\Scripts\python -m scripts.reset_password --account thebulelife@163.com --generate --keep-sessions
```

macOS / Linux 用 `./.venv/bin/python -m scripts.reset_password ...`,`--account` 可填邮箱或用户名。重置成功后用新密码登录 `http://127.0.0.1:17891`,再在"系统设置 → 用户 → 修改密码"里换成自己记得住的密码。

登录失败排查顺序:先确认账号密码输入无误(中文输入法可能打出全角 `＠` 或多余空格),再注意登录接口限制"同一账号 + IP 5 分钟内最多 10 次",连续试错会先返回 429,等 5 分钟或重启 API 后重试。

## 安装器流程

控制台启动后会先请求 `GET /api/v1/setup/status`：

- 已存在 `.env`、数据库连接正常、核心数据表已初始化时，直接进入业务控制台。
- 未安装或数据库不可用时，进入“系统安装向导”。
- 安装向导支持远端 PostgreSQL、远端 MySQL / MariaDB，也可以填写 Docker 或本机数据库地址。
- 初始化会写入根目录 `.env`，创建核心业务表，并创建默认组织和管理员账号。

安装向导 API：

```text
GET  /api/v1/setup/status
POST /api/v1/setup/test-database
POST /api/v1/setup/initialize
```

数据库配置字段：

```json
{
  "database_type": "postgresql",
  "host": "127.0.0.1",
  "port": 5432,
  "database": "learn_assistant",
  "username": "learn_assistant",
  "password": "learn_assistant"
}
```

MySQL / MariaDB 使用：

```json
{
  "database_type": "mysql",
  "host": "127.0.0.1",
  "port": 3306,
  "database": "learn_assistant",
  "username": "learn_assistant",
  "password": "learn_assistant"
}
```

## 验证安装器

```powershell
# 1. 启动本地 PostgreSQL
scripts\db-docker.ps1 postgresql

# 2. 启动 API 和控制台
scripts\dev.ps1

# 3. 打开控制台安装器
# http://127.0.0.1:17891
```

macOS / Linux:

```bash
# 1. 首次使用时赋予执行权限
chmod +x scripts/*.sh scripts/*.command

# 2. 启动本地 PostgreSQL
./scripts/db-docker.sh postgresql

# 3. 启动 API 和控制台
./scripts/dev.sh

# 4. 打开控制台安装器
# http://127.0.0.1:17891
```

macOS 也可以双击 `scripts/start-macos.command` 启动；Linux 桌面环境可运行 `./scripts/start-linux.sh`。

安装器中点击“测试数据库连接”，成功后点击“初始化系统”。初始化完成后，刷新控制台会直接进入业务界面。

## 插件绑定流程

1. 启动 API 和控制台：Windows 使用 `scripts\dev.ps1`，macOS / Linux 使用 `./scripts/dev.sh`。
2. 打开控制台 `http://127.0.0.1:17891`，在“插件绑定”面板点击“生成插件 Token”。
3. 在浏览器扩展管理页找到 `Learning Assistant`，点击“详细信息”或“扩展选项”。
4. 在 Options 页面填写：
   - API 地址：`http://127.0.0.1:17890/api/v1`
   - 插件 Token：控制台刚生成的 `lap_...`
   - 启用的网站 adapter：按需勾选 `wencai-school`、`generic-dom-course`、`generic-video`（默认全部启用）
5. 点击“测试连接”，成功后点击“保存配置”。
6. 回到学习页面刷新，浮层会读取配置并向 `/api/v1/plugin-heartbeat` 上报在线状态。
7. 播放视频时点击浮层的“添加笔记”，可保存带当前视频时间点的笔记，稍后在控制台“课程 → 详情”中查看，并可生成复习卡片。

Token 明文只在生成时显示一次；如果丢失，重新生成一个新的 Token 并在扩展选项里覆盖即可。

## 配置站点适配器

插件内置三个通用 adapter（`wencai-school` / `generic-dom-course` / `generic-video`）。
要支持新的学习平台，在控制台 **系统设置 → 站点适配器** 新增一条：

- **Adapter ID**：唯一标识，采集到的课程会归到该站点下。
- **域名规则**：每行一个域名，如 `developer.huawei.com`（同时匹配子域名）或 `*.example.com`（只匹配子域名）。
- **复用实现**：选一个内置实现来复用采集逻辑。插件只能执行自己打包进去的代码，所以控制台下发的是"用哪个实现"而不是采集逻辑本身。
- **选择器覆盖**（可选）：课程标题、章节列表、当前章节、字幕、视频的 CSS 选择器。留空则沿用内置实现的默认规则。

保存后插件每分钟随心跳同步一次；也可以在扩展选项页的"控制台站点适配器"区点 **立即同步** 立刻生效。同步下来的适配器在选项页可见，并会按域名规则优先于内置实现匹配页面。

采集时"本地自定义站点"优先于服务端适配器：本地是在这台机器上专门配过的，更具体。

> **新站点建议填「章节列表选择器」**。不填的话插件会退回内置实现的通用启发式
> （"页面上所有列表项都当章节"），在门户站上会把顶部导航、页脚工具链接等
> 整站元素一起采集成章节。填了选择器就直接指定课程目录容器，不走启发式。
>
> 找选择器的方法：在课程页上右键章节目录 → 检查元素，看它所在的容器类名。
> 例如华为开发者学堂的目录是 `div.chapter-items > div.level2`，
> 选择器写 `.chapter-items .level2 .name`（注意它不是 `li`）。

改完选择器重新采集一次即可：服务端按快照语义会**清掉**本次快照里已不存在的旧章节，
之前抓错的那些会自动消失。
