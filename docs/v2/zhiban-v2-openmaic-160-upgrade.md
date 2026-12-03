# OpenMAIC v1.6.0 源码升级

2026-12-03 · 3489 本地迁移与切换完成

以 [OpenMAIC v1.5.0](https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.5.0) 为基线，合入 [v1.6.0](https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.6.0) 的发布提交 `acdcf4e0094d4143687c0100ff52224b4c959274`。Storage、Renderer、Editor、Generation 分别升级到 `0.39.5`、`0.2.5`、`0.0.14`、`0.3.35`，DSL 保持 `0.13.0`。

智伴备课和已发布课堂使用新版生成能力接口，沿用课程授权、机构服务配置和固定版本播放。新版工作台及播放器沿用上游包内渲染，独立宿主构建也解析新版语音目录使用的 Lodash 子模块。

## 实例配置

- 上游已移除旧 Provider 环境变量和 `server-providers.yml` 的兼容读取。仍使用这些配置的实例，切换前须对照 [上游迁移说明](https://github.com/THU-MAIC/OpenMAIC/blob/v1.6.0/packages/docs/content/docs/configuration.mdx#migrating-from-the-legacy-configuration)，将受管服务配置迁到 `openmaic.yml`，或在对应工作区的模型设置中配置个人服务。
- 视频持久队列由上游 `RENDER_DURABLE_QUEUE` 显式启用。智伴课程内的正式任务、评分和发布沿用既有授权和证据链。

## 数据库与安装凭据

[Identity 0018](../../lib/zhiban/infrastructure/identity/postgres/migrations/0018_openmaic_160_versions.sql) 在注册约束中追加 v1.6.0 的版本元组并保留历史元组。独立构造的 [PG16、PG18 新库及 PG16 导入 PG18 参考](candidates/openmaic-160/) 各有 SHA256 pin。生产安装工具从新版源码构造 `ZHIBAN_OPENMAIC_160_SOURCE_PROFILE_V1`，旧版专用迁移工具要求在对应历史源码下运行。

三份数据库参考使用隔离构造库生成。已有实例通过独立源码参考和原安装签名核对后，应用增量迁移并重新签发安装凭据。升级工具补齐内容库的 Asset 第 5 版及其受限权限，以及备课库的新存储与权限。 [PG18 升级工具](../../scripts/zhiban-deploy/upgrade-openmaic-160-copy.mts)

## 本地验证

- 冻结锁文件安装、全项目 TypeScript 检查、工作区 SDK 编译、独立播放器与智伴浏览器包构建通过。
- PG18 独立宿主完成新安装和签名凭据校验。Chromium 中验证了教师打开备课工作台、保存并采用原生课件、审核发布，以及教师派发实验、学生提交和教师查看结果。
- 新版生成能力接口允许责任教师访问，并拒绝学生和外机构身份。隔离实例未配置模型服务，浏览器验证覆盖缺少服务时的界面和手工课件发布。
- 独立 PG16 上通过视频队列和 ChatGPT 个人计划的 PostgreSQL 契约测试。测试使用本地数据库以及替代外部服务的测试端点。
- CI 配置沿用智伴的手动验收入口，并接入 v1.6.0 的合并队列版本检查和互动网页浏览器检查。发布工作区候选后还需执行对应的 GitHub Actions 验收。

## 3489 实际备份恢复和切换

先停写备份原 PG18 三库、课件文件和安装私有材料，验证 SHA256 后恢复 v1.5.0 服务。隔离副本迁移到 v1.6.0，经第二次归档和恢复后重新校验独立指纹及 Ed25519 安装凭据。逐行对比 309 张表的 4,879 条历史记录，运行态 `zhiban_identity.admission_gate` 单独排除。

在恢复副本分别使用验收用机构管理员、教师和学生登录并进入各自工作区，复查学生访问平台管理返回 403。原系统管理员也在副本通过登录和机构查询。验收用身份只存在于副本。

最终切换前封闭 3489 写入并重新备份，从最新停写快照恢复实际升级目标。新宿主就绪后恢复局域网入口，复验原系统管理员登录、机构管理、回环入口跳转及新版静态资源摘要。最终升级前后的 309 张表和 4,879 条历史记录再次通过逐行对比。 [局域网 HTTP 3489](http://192.168.43.7:3489/zhiban)

最终停写备份和原 PG18 数据目录保存在本机受限交付目录 `/home/zxm/.local/state/zhiban-160-cutover.wSyKTp`。回退时使用同一停止点的旧数据、运行配置、签名凭据和旧发布目录。 [脱敏切换证据](evidence/openmaic-160-local-cutover.json)
