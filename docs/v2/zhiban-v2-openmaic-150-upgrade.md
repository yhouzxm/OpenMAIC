# OpenMAIC v1.5.0 源码升级

2026-11-27 · LOCAL

智伴以 OpenMAIC v1.4.1 提交 `5c3531cef7f8c8e61a0cacf261a410b3e1f44f3b` 为三方合并基线，合入 [v1.5.0](https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.5.0) 提交 `98a57ebedc3e311e669de17366adb1c20129b7cc`。工作区沿用智伴现有分支和 GitHub 配置。依赖锁文件使用 pnpm 10.28.0 的冻结安装验证。

课堂接线保留智伴的已发布内容宿主、PBL 边界、共享播放、题型扩展、PPTX 共用构建器和离线导入限制。Agent 的课程授权和执行上限沿用智伴约束，新版上下文压缩接入原生运行器。上游的空答案判分修复落在现有共用 Quiz DSL，沿用单一判分实现。新版独立工作台使用 `NEXT_PUBLIC_WORKBENCH_ENABLED`，上游默认关闭。

## 安装与持久化边界

上游升级了 Storage 至 0.39.4、Renderer 至 0.2.4、Editor 至 0.0.13、Generation 至 0.3.33。Agent Session 新增第 4 版迁移，写入 `open_question_seq` 并从历史事件回填待回答状态。

2026-11-27 已完成独立 PG16／PG18 参考、隔离副本迁移恢复和 3489 本地切换。新增 Identity migration `0017` 登记 v1.5.0 的精确 provider tuple，旧登记和历史单元继续保留。Authoring 显式应用 Agent Session 第 4 版迁移，运行宿主继续通过独立 source profile、角色 ACL 和签名 receipt 校验安装。

## 本轮验证

- 冻结锁文件安装、工作区 SDK 编译、应用 TypeScript 检查和独立播放器打包通过。
- 以 `next build --webpack` 完成整站生产构建和 standalone 打包。默认 Turbopack 构建因本机交换区耗尽中止。Webpack 报告 JSON 命名导入、PDF 动态依赖和 Next.js Edge API 警告。
- 在独立 PG16.16 检查 Agent Session 第 3 至第 4 版迁移，重复执行后仍保留已答和待答状态。上游真实 PG16 迁移与 Agent Session 并发契约通过。
- 定向覆盖课堂 Agent 调用、固定发布的播放权限、PPTX 导出与导入、资料提取、测验编辑与判分。资料提取使用空部署配置和测试提供方，真实外部服务不属于本轮证据。

## 隔离恢复与三角色验收

PG16 从原 v1.4.1 停写快照复制升级，核对历史迁移 checksum、独立参考和 Native 指纹，签发 `LOCAL_OFFLINE_OPENMAIC_150_V1` 本地安装记录。升级后重新保存带完整文件摘要的物理快照，再恢复启动。原管理员、教师和学生账号在 Chromium 中通过登录和课程工作区验证，师生访问教务 API 返回 403。

PG18 从 3489 的停机物理副本升级，先核对旧 Ed25519 receipt、私有输入闭包及旧数据库 catalog，再与空库独立构造的 v1.5.0 source profile 比较。迁移后的数据库和 Native 文件再次归档、恢复至另一目录，逐文件摘要与 owner-only 权限检查通过。恢复宿主使用副本内的合成管理员、教师和学生完成浏览器旅程，合成数据仅存在于隔离副本。

恢复副本与实际升级库均保留原库 302 张表的 4354 条历史行。比对排除会随启动、登录而变化的 `zhiban_identity.admission_gate` 运行状态。参考 pin 篡改、receipt 签名篡改和受限 authoring 角色执行 DDL 均被拒绝。

## 3489 切换结果

入口为 [局域网 HTTP 3489](http://192.168.0.103:3489/zhiban)，回环入口自动跳转至当前局域网地址。独立发布目录使用 v1.5.0 源码、重建的浏览器包和 SDK 依赖。实际旧实例经过停写备份、显式迁移、独立指纹核对及新 receipt 签发后启动。receipt 的签名正文包含 `evidenceOrigin=LOCAL` 和 `githubActions=false`。

切换中补齐了独立目录的包内依赖链接，通过既有 `resume` 协议核验并解除旧实例保留的 `RUNTIME_LOCK_LOST` 标记。Nginx reload 后以新连接复查入口。最终使用原系统管理员账号通过局域网 HTTP 登录、机构管理页面、机构选择器及回环跳转验证。

新版 source profile SHA256 为 `d3d1ae8555ee6c844bc484242eab268071d731b5b7fb7884a7babd940ff4bfff`，实际 receipt SHA256 为 `4a2ac43ef769ade40c7d5639c6f3cf09a125ab6abaa260b3c49009b9c6d68c7e`。回退归档、恢复副本及本地日志位于本机 owner-only 目录 `/home/zxm/.local/state/zhiban-150-cutover.ahzAQV`。 [切换证据](evidence/openmaic-150-local-cutover.json)

本次证据覆盖本机 PG16／PG18 和 3489。实际阿里云 ECS／RDS 及外部模型、解析服务的真实调用仍需在相应环境验收。
