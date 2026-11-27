# OpenMAIC v1.4.1 源码升级候选

2026-11-06 · 从官方 v1.3.0 基线 `c0f296aa36096ec3d1e1e2b94a7a48e20075e0a1` 合入 [v1.4.1](https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.4.1) 的固定提交 `5c3531cef7f8c8e61a0cacf261a410b3e1f44f3b`。智伴工作分支保留原 Git 基线与已有本地改动。合入原生 PBL v3、工作台背景同步、编辑、互动生成、导出及存储增量，原有 GitHub workflow 保留智伴配置。

升级使用官方版本间差异与当前工作区做三方合并。保留智伴 Agent 的课程授权、已安装 schema 校验、既有 PPTX 共享生成器、语音输入约束和 Next 的 Node／Edge 启动分层。账号、课程目录及已发布单元恢复代码继续沿用原功能。私有配置与已应用的智伴 migration 保留原字节。PBL v3 复用原生沙箱配置，实际服务授权与试用单独验收。

智伴课堂的已授权服务端绑定继续限制每个请求至多 3 次子 Agent 轮次、每轮至多 6 次子工具执行，覆盖 Native 与 Legacy 路径。原生独立入口沿用 v1.4.1 的默认行为。

## 本地验证

- 冻结锁文件安装、SDK 重建和定向 ESLint 通过。
- 应用源码 TypeScript 检查通过。全仓 TypeScript 检查达到 Node 堆内存上限后退出。
- 工作台同步、PBL v2 学习记录、PPTX 导出、课程目录、Agent 和语音定向用例通过。
- 使用空的模型配置运行课堂套件，562 项通过，包含轮次与动作超限拒绝。迁移清单校验和、连接池及白板回调的补充检查通过。
- 源码集成阶段的持久化启动预检在连接旧库前拒绝，两条体验入口当时继续由旧宿主服务。

## 数据与运行边界

v1.4.0 引入单向的存储升级，v1.4.1 沿用该条件。从 1.3.x 切换前应停止旧版写入，先在备份副本执行迁移和恢复。旧版恢复使用迁移前备份。旧 provider tuple、catalog、ACL 和已签发 receipt 保持原适用范围。参见 [v1.4.0 升级条件](https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.4.0)。

## PG16／PG18 隔离演练

2026-11-06 · LOCAL。分别从 PG16.15 的 3461 体验库、PG18.6 的 3489 体验库取得业务、内容、Authoring 数据库的逻辑备份。角色结构保留，角色密码排除。恢复目标使用仅接受本地 Unix socket 的新 cluster。源服务继续运行，因此初始备份是逐库快照。实际切换仍需先停止写入，再制作跨库及文件的一致备份。

在四个存储库以原对象所有者应用 asset v3 和 v4，核验旧账本 checksum、已有表数据及数据库字节摘要。受限 runtime 可以创建、续期和消费资产暂存记录，只有 owner 可以更新关联的内容 hash。恢复库中用受限运行角色写入 `retained` 引用并读回同一资产字节，探针事务最后回滚。

将迁移后六个数据库和原生文件重新备份，恢复至第二套 PG16／PG18 隔离 cluster。恢复库的表摘要和 catalog 指纹与迁移副本一致。文件归档按 owner-only 权限恢复并与归档核对。

两套恢复库均通过真实 Identity、工作台及教务 HTTP handler 验证。三类体验账号登录返回 200，教师和学生能读取试用课程，管理员能读取教务课程，师生访问教务接口返回 403。验证在进程内直接调用 handler，范围为账号与课程 API。

迁移探针为 `scripts/zhiban-deploy/migrate-openmaic-141-copy.mts`，三角色探针为 `scripts/zhiban-deploy/verify-openmaic-141-copy-roles.mts`。按项目的 esbuild Node ESM 方式打包，保持第三方依赖 external。迁移探针使用 owner-only 的 `/tmp/zhiban-141-rehearsal-*/pg16` 或 `pg18` 目录、对应端口 56756 或 56758、仅 socket 的恢复库。参数为目录、PG 主版本和 `migrate` 或 `verify`。三角色探针使用同一根目录、PG 主版本及受限配置和账号文件路径。

## 本地宿主切换

2026-11-06 · LOCAL。PG16 和 PG18 的参考均从独立空库按固定源码构建。新增 Identity migration `0016` 接受 v1.4.1 的精确 Bridge tuple，保留旧登记和历史内容版本。Native 暂存资产表的受限运行角色只能更新过期时间。

- PG18 局域网入口先在旁路验证了恢复数据。逻辑还原会重排部分约束的表达式，无法通过旧版精确 catalog 比对。最终在停写窗口制作物理备份，使用 `pg_verifybackup` 和文件摘要验证，恢复副本通过新版参考后签发独立 Ed25519 receipt。Nginx 切换至新回环宿主，浏览器继续使用原局域网 HTTP 地址。
- PG16 在 3477 验证实际旧快照升级。随后 3461 原宿主正常停写并保存最终快照。升级器从该快照复制、登记新版 provider、签发新版 LOCAL receipt 并保存新快照，再以原 3461 HTTPS 和原证书启动。
- 3489 和 3461 的最终入口均使用原管理员、教师和学生账号完成 Chromium 登录、管理页或课程工作区验证，两端均返回 200。验收范围是本地现有账号与课程入口。备份副本、旧版回退快照和本地运行日志存放于本机受限目录。

公开摘要记录 provider pin、最终快照／备份 pin 和 receipt SHA256。 [本地切换证据](../evidence/openmaic-141-local-cutover.json)
