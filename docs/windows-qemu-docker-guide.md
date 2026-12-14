# Windows 下 QEMU Docker 日常使用指南

更新日期：2026-12-04。适用于本机 `D:\self\nest_project` 项目及现有 QEMU Docker 环境。

## 1. 环境与访问关系

| 项目 | 当前配置 |
| --- | --- |
| 项目目录 | `D:\self\nest_project` |
| Docker context | `qemu-docker` |
| Docker 连接 | `ssh://docker@127.0.0.1:2222` |
| 服务名称 | `nestjs`、`postgres`、`nginx` |
| 数据库 | PostgreSQL 18，数据库 `nest-test`，角色 `postgres` |
| 容器环境配置 | `.env.docker` |
| 浏览器入口 | <http://127.0.0.1:8080> |
| Windows 数据库入口 | `127.0.0.1:15433` |
| 后台转发任务 | `NestProject-SSH-Tunnel` |

访问路径：Windows 浏览器 → Windows `127.0.0.1:8080` → SSH 转发 → QEMU 虚拟机 `127.0.0.1:80` → Nginx → `nestjs:3000` → `postgres:5432`。

`docker compose ps` 显示的 `80`、`3000`、`5433` 是 **Docker 所在虚拟机**的发布端口，不等于 Windows 本机端口。当前自动转发覆盖 HTTP 和 PostgreSQL，不包含 HTTPS。

## 2. 每天启动

### 2.1 启动 QEMU 并检查 Docker

先使用本机已有的启动方式开启 QEMU 虚拟机，等待其中的 Docker 服务就绪。本指南没有确认 QEMU 启动器路径，不提供猜测的启动命令。SSH 转发任务不会启动虚拟机。

打开 **Windows CMD**：

```cmd
cd /d D:\self\nest_project
docker context show
docker version
```

context 应为 `qemu-docker`，`docker version` 应能显示 Server 信息。如果当前 context 不正确：

```cmd
docker context use qemu-docker
```

### 2.2 启动已有镜像

```cmd
docker compose up -d
docker compose ps
```

预期三个服务运行，`postgres` 显示 `healthy`。日常启动已有镜像无需每次 `--build`。

首次构建，或修改源码、依赖、Dockerfile、Nginx 配置后：

```cmd
docker compose up --build -d
```

本机 QEMU 构建曾耗时约 11 分钟，依赖复制和镜像导出占比较大；`exporting layers`、`unpacking` 长时间无新输出不一定代表失败。以最后退出结果为准。

PostgreSQL 和 NestJS 已在 Compose 中配置 `env_file: .env.docker`，当前项目日常命令无需附加 `--env-file`。这不代表 `.env.docker` 会自动成为以后新增 `${变量}` 的 Compose 插值来源；当前健康检查使用 `$$` 读取容器内变量。

修改 `.env.docker` 后执行 `docker compose up -d` 使容器配置生效；单独 `restart` 不会重新载入环境配置。不要把密码写进文档或提交到仓库。

### 2.3 修改应用代码后的分步重建

适用于仅修改 NestJS 代码、依赖或应用 Dockerfile，例如修复 `published` 查询过滤。先确认 QEMU、Docker 和 PostgreSQL 容器已正常运行。以下命令在 **Windows CMD** 中逐步执行。

**第一步：构建应用镜像。** 此时旧应用容器继续运行；构建成功不代表运行中的容器已经更新。

```cmd
cd /d D:\self\nest_project
docker compose build nestjs
```

等待构建成功后再执行下一步。如果构建失败，先处理错误，不要继续替换容器。

**第二步：使用新镜像替换应用容器，并刷新 Nginx 上游连接。**

```cmd
docker compose up -d --no-deps --no-build nestjs
docker compose restart nginx
docker compose ps
```

`--no-deps` 表示不启动或重建依赖服务，因此 PostgreSQL 必须已运行；`--no-build` 表示使用第一步生成的镜像。应用替换和 Nginx 重启期间会有短暂访问中断。单独执行 `docker compose restart nestjs` 不会应用新镜像。

**第三步：检查启动日志与接口。**

```cmd
docker compose logs --timestamps --tail 50 nestjs
curl.exe --noproxy "*" -i "http://127.0.0.1:8080/post/list?published=true"
curl.exe --noproxy "*" -i "http://127.0.0.1:8080/post/list?published=false"
curl.exe --noproxy "*" -i "http://127.0.0.1:8080/post/list"
```

也可以在 Postman 使用上述 URL 发送 GET 请求。`true` 应只返回已发布文章，`false` 应只返回未发布文章，不传参数则查询全部；没有匹配记录时空列表是正常结果。传 `published=0`、`published=1` 或空值应返回 400。

仅修改查询逻辑无需执行数据库迁移，不需要删除容器数据卷。若有新的数据库迁移文件，另按第 5 节处理。此分步流程不重建 Nginx 镜像；修改 `nginx/nginx.conf` 后，应使用 `docker compose up --build -d nginx` 使配置进入新镜像。

## 3. 浏览器访问

| 地址 | 用途 |
| --- | --- |
| <http://127.0.0.1:8080/> | NestJS 首页 |
| <http://127.0.0.1:8080/user/list> | 用户列表接口 |
| <http://127.0.0.1:8080/nginx-health> | Nginx 健康检查，正常返回 `Nginx is running` |

使用 **HTTP + 8080**。当前没有配置 HTTPS；Compose 中发布 `443` 不代表已启用 TLS。只访问 `http://localhost/user/list` 会尝试 Windows 的 80 端口，可能被拒绝。

## 4. 自动 SSH 转发

### 4.1 当前行为

- Windows 当前用户登录后，计划任务 `NestProject-SSH-Tunnel` 后台运行，无需保留终端窗口。
- 转发规则：Windows `127.0.0.1:8080` → 虚拟机 `127.0.0.1:80`；Windows `127.0.0.1:15433` → 虚拟机 `127.0.0.1:5433`。两条转发共用一个 SSH 连接，SSH 使用 `2222` 端口。
- SSH 退出后约 15 秒重试；活动连接通过心跳检测断线，因此恢复可能需要更长时间。
- 如果 8080 或 15433 已有监听，脚本每 10 秒等待重查，不会抢占端口。任一端口被其他程序占用都会阻止整个转发任务建立连接，需要先核对占用进程。
- 使用已有 SSH 免密认证；认证失败不会弹出密码窗口，需要查看日志。
- 任务不会启动 QEMU、Docker 服务或项目容器。

本机文件：

```text
C:\Users\User\AppData\Local\NestProject\Start-Tunnel.ps1
C:\Users\User\AppData\Local\NestProject\tunnel.log
```

日志超过 1 MiB 后会在下一次启动 SSH 前轮换为 `tunnel.log.old`。这些文件和计划任务位于本机，不随 Git 仓库复制；换电脑后需要另行配置。

### 4.2 检查与启动任务

以下在 **PowerShell** 中执行：

```powershell
Get-ScheduledTask -TaskName 'NestProject-SSH-Tunnel'
Get-ScheduledTaskInfo -TaskName 'NestProject-SSH-Tunnel'
Start-ScheduledTask -TaskName 'NestProject-SSH-Tunnel'
Get-Content "$env:LOCALAPPDATA\NestProject\tunnel.log" -Tail 30
Get-NetTCPConnection -State Listen -LocalPort 8080,15433
```

`Running` 表示后台脚本正在运行，不保证 SSH 已连通；需要同时检查监听端口和 HTTP 请求。日志文件尚不存在时，查看日志命令可能报文件不存在。

任务也可以在 Windows“任务计划程序”中查看、禁用或启用。停止任务后如果端口仍被 SSH 占用，先根据 `OwningProcess` 核对对应进程再停止，避免终止 Docker 自己的 SSH 连接。

### 4.3 手动备用方式

自动转发未工作且 8080、15433 均未被占用时，在 **CMD** 中执行：

```cmd
ssh -N -o ExitOnForwardFailure=yes -p 2222 -L 127.0.0.1:8080:127.0.0.1:80 -L 127.0.0.1:15433:127.0.0.1:5433 docker@127.0.0.1
```

`-N` 表示只转发、不打开远程终端，因此正常连接后通常没有输出。保持窗口打开，再访问浏览器；按 `Ctrl+C` 结束。不要在自动转发已占用 8080 时重复启动。

## 5. 数据库迁移与连接

### 5.1 应用已有迁移

在项目目录的 **CMD** 中执行：

```cmd
docker compose exec nestjs npx prisma migrate deploy
docker compose exec nestjs npx prisma migrate status
```

容器已保留生产依赖 `prisma@7.10.1` 和配置需要的 `dotenv`；CLI 默认读取镜像中的 `prisma.config.ts`。宿主机文件名为 `prisma7.config.ts`，构建时复制为默认名称。

- `All migrations have been successfully applied.`：本次迁移成功。
- `No pending migrations to apply.`：没有待执行迁移，是正常结果。
- `Database schema is up to date!`：已有迁移状态为最新。

`migrate deploy` 只应用 `prisma/migrations` 中已有迁移，不会根据 schema 自动生成新迁移，也不会自动生成 Prisma Client。当前 Dockerfile 已在构建时生成客户端。

当前已应用的初始化迁移为 `20261119023901_init`，创建 `users`、`posts` 等结构。不要用 `migrate reset` 解决一般部署问题，它会清空数据库。

### 5.2 schema 或迁移文件有变更时

开发时先在独立开发数据库中生成并检查迁移 SQL；不要直接在当前部署数据库上试验破坏性变更。新迁移随项目代码进入镜像后，再执行：

```cmd
docker compose up --build -d
docker compose exec nestjs npx prisma migrate deploy
docker compose exec nestjs npx prisma migrate status
```

当前部署不会自动执行迁移。上述顺序适用于本地开发环境；如果新版本启动依赖新表或新字段，需要先安排迁移，再切换应用版本。

### 5.3 进入 PostgreSQL

当前数据库角色是 `postgres`，不是 `nestjs_user`：

```cmd
docker compose exec postgres psql -U postgres -d nest-test
```

出现 `nest-test=#` 后，以下命令在 **psql 数据库终端**中执行：

```text
\du
\dt
\q
```

依次表示查看角色、查看表、退出。退出是 `\q`，不是 `\qw`；退出 psql 不会停止数据库容器。

当前应存在 `_prisma_migrations`、`users`、`posts`。数据库数据位于命名卷 `postgres_data`，PostgreSQL 18 的挂载路径是 `/var/lib/postgresql`。

修改 `.env.docker` 中的 `POSTGRES_USER`、密码或数据库名不会自动修改已有数据卷里的角色、密码或数据库。不要通过删除数据卷来处理用户名不匹配。

### 5.4 Navicat / DBeaver 等 Windows 数据库客户端

后台任务已自动转发数据库端口，无需再开 SSH 终端。QEMU、PostgreSQL 容器和后台任务需正常运行。在客户端创建 PostgreSQL 连接：

| 配置项 | 填写值 |
| --- | --- |
| 主机 | `127.0.0.1` |
| 端口 | `15433` |
| 数据库 | `nest-test` |
| 用户名 | `postgres` |
| 密码 | 数据库实际密码；初始化后未修改时为 `.env.docker` 中的 `POSTGRES_PASSWORD` |
| 客户端 SSH 隧道 | 不必启用，后台任务已经转发 |

测试连接成功后，展开 `nest-test → Schemas → public → Tables`，查看 `users`、`posts` 和 `_prisma_migrations`。这是虚拟机容器数据库，与 Windows 单独安装的 PostgreSQL 相互独立。

数据库链路：Windows `15433` → SSH → 虚拟机 `5433` → PostgreSQL 容器 `5432`。自动转发只绑定 Windows 回环地址，不向局域网开放。应用容器中的 `DATABASE_URL` 仍使用 `postgres:5432`，不要改成 `127.0.0.1:15433`。

连接被拒绝时，用 PowerShell 检查 `Get-NetTCPConnection -State Listen -LocalPort 15433`，再检查后台任务、日志和 `docker compose ps`。提示密码错误或角色不存在时，检查实际数据库凭据；更改环境文件不会自动修改已有角色密码。

## 6. 日常查看与停止

以下在项目目录的 **CMD** 中执行：

```cmd
docker compose ps
docker compose logs --tail 100 nestjs
docker compose logs --tail 100 postgres
docker compose logs --tail 100 nginx
docker compose logs -f --tail 100
```

查看实时日志时按 `Ctrl+C` 只退出日志查看，不会停止容器。

```cmd
docker compose stop
docker compose up -d
```

第一条停止服务，第二条再次启动。需要移除项目容器和网络但保留数据库卷时，可使用 `docker compose down`。**不要随意加 `-v`，它会删除项目命名数据卷。** 关闭虚拟机前先停止应用，再通过虚拟机正常关机流程退出。

## 7. 常见问题排查

### 浏览器报 ERR_CONNECTION_REFUSED

先确认访问的是 `http://127.0.0.1:8080`。依次检查：

1. `docker version` 能否连接 Server；失败时先检查 QEMU 和 SSH 2222 端口。
2. `docker compose ps` 中三个容器是否运行、数据库是否 healthy。
3. PowerShell 中查看 `NestProject-SSH-Tunnel` 和本机 8080 监听。
4. 用下面的容器内请求区分服务故障与转发故障。

```cmd
docker compose exec -T nginx wget -S -O /dev/null -T 10 http://127.0.0.1/user/list
curl.exe --noproxy "*" -I http://127.0.0.1:8080/user/list
```

容器内返回 200、Windows 无法连接，优先检查 SSH 转发。注意不要把包含用户数据的接口响应或含凭据的配置直接贴到公开渠道。

### Nginx 返回 502

说明请求已到 Nginx，但上游应用不可用。检查 NestJS 日志和状态；应用容器重建后，如果 Nginx 仍使用旧的上游地址，可执行 `docker compose restart nginx` 再验证。

### prisma: not found

先确认容器使用最新镜像，且 `package.json` 的 `dependencies` 中有 `prisma`：

```cmd
docker compose up --build -d nestjs
docker compose exec nestjs npx --no-install prisma --version
```

`pnpm prune --prod` 会裁剪开发依赖，因此 Prisma CLI 必须保留在生产依赖中。不要依赖容器临时下载安装最新版 CLI。

### role "nestjs_user" does not exist

使用本环境实际角色 `postgres`，进入 psql 后用 `\du` 核对。环境文件不是已有数据库角色的自动重命名工具。

### 表不存在或迁移没有进入镜像

先确认 `migrate status` 和 psql 的 `\dt`。如果本地新增了迁移但容器看不到，重新构建镜像再执行 `migrate deploy`，不要只重启旧容器。

### POSTGRES_* 变量缺失

确认项目根目录存在 `.env.docker`，包含 `POSTGRES_USER`、`POSTGRES_PASSWORD`、`POSTGRES_DB`、`DATABASE_URL`，并且两个服务都保留 `env_file` 配置。容器内连接数据库的主机名应为 `postgres`，端口为 `5432`，不是 Windows 的 localhost。

### 构建镜像下载失败或耗时长

`401 Unauthorized`、DNS 错误或下载超时属于镜像仓库/网络问题，可先检查网络、Docker 登录状态并重试 `docker pull node:20-alpine`。不要为下载问题删除数据库卷。

依赖安装使用 pnpm 锁文件；若出现 `ERR_PNPM_OUTDATED_LOCKFILE`，先在本地用 pnpm 同步依赖和锁文件，再构建。不要随意改回 `npm install`，项目曾因其 peer dependency 冲突而构建失败。

## 8. 本次整理的验证范围

数据库自动转发更新后，已确认同一后台 SSH 进程监听 Windows `8080` 和 `15433`；网页接口返回 HTTP 200；通过 Windows `127.0.0.1:15433` 实际认证连接到 `nest-test`，角色为 `postgres`，并确认 `users`、`posts` 表存在。验证仅执行只读查询。

已核对 Compose、Dockerfile、自动转发脚本与任务。整理时执行了 `docker compose config --quiet`、容器状态检查和 Windows `8080` 接口访问检查。此前已实际执行初始化迁移，并确认 `migrate status` 为最新、`/user/list` 返回 200。

本指南没有重新执行数据库迁移、重建容器、重启 Windows 或验证 QEMU 开机自启。后台转发已配置登录触发并验证当前运行；完整重启后的行为仍需实际重启验收。
