# P7 统一持久化交付

> 2026-12-09 原P5／P6／P7：[三包3489统一交付](zhiban-v2-pbl-three-package-3489.md)已完成实际停写备份、独立源码参考与签名凭据更新、实际备份PG18恢复副本三角色及三包旅程、3489重启与LAN HTTP登录核对。314张历史表／4,897条历史记录保留，无结构迁移；研究参与和教学验收写入限定恢复副本。当前入口为 http://192.168.0.103:3489/zhiban 。

2026-11-06 · OpenMAIC 1.3.0。原 P2/P7 本次合并课程目录的单元替换、发布历史和受控恢复。Git 基线为 `01e19cc543388b96d64661341c858ac51c9f3923`，本地候选以源码包的逐文件 manifest 为准。版本号、源码摘要与归档校验结果见 [本次交接结果](evidence/p7-handoff/outline-20261106/final-closeout.json)。

## 本次试用与核对

[打开 3461 工作台](https://127.0.0.1:3461/zhiban)。用周老师打开试用课程的「章节」，按下列路径操作。陈同学可从同一课程的「查看已有作答与提交」回看旧活动。

| 任务 | 操作和发布边界 |
| --- | --- |
| 替换已发布单元 | 编辑课程结构 → 替换已发布内容 → 选同教学班的同类内容 → 保存替换草稿 → 发布本章。发布后原单元位置和学习地址指向新内容，旧作答、提交和成绩继续绑定原活动版本。 |
| 恢复旧目录 | 发布历史 → 查看版本与草稿差异 → 填写恢复原因 → 恢复为目录草稿 → 核对并重新发布。恢复替换已保存草稿，学生在重新发布前继续使用当前版。重新发布产生新版本号。 |

若原活动仍用于完成或先修规则，请先核对并保存规则调整。恢复要求历史引用当前可用，撤回内容或已失效的规则绑定会阻止恢复。目录恢复涵盖结构、引用和规则，课件、资料正文及总评由各自的版本流程管理。

实际替换和恢复的写入证据来自此前 PG16 隔离副本。本次交接核对现有 3461 的教师入口、历史快照和学生历史入口，并校验源码归档。数据和安装制品沿用各自已有的签收范围。见 [操作指南](zhiban-v2-trial-guide.md)、[功能与验证记录](zhiban-v2-chapter-authoring-plan.md)和[证据索引](zhiban-v2-p7-delivery-index.json)。

## 本地交接命令

```sh
pnpm trial:zhiban:info
node scripts/zhiban-handoff.cjs verify /绝对路径/source.tar.gz
```

已运行的 3461 可直接试用。停止后由 `pnpm trial:zhiban` 接续本机持久数据和账号。完整合成账户只从 info 指向的本机受限账户文件读取。源码归档供已有可信 checkout 交接，主机私有配置、账号、运行数据库和密钥另行受控保管。

## 历史交接及证据边界

[2026-10-27 Ubuntu／PG18 本机交付与恢复验收](zhiban-v2-ubuntu-pg18-local.md)及其[制品与结论](evidence/p7-handoff/pg18-20261027/closeout.json)保留原来源。其数据恢复、Identity 探针和当时全量应用门禁按原记录解释。后续生产安装以[当前生产安装计划](zhiban-v2-production-installation-plan.md)为准。以下为 2026-10-26 持久化整包的原交接范围。

2026-10-26，沿原 P1–P7 一次合并近期原生备课、完整文档／资产、AI 课堂、自主 PBL、归档恢复、多模态服务、管理员运行中心及可信结果。OpenMAIC 1.2.1，官方 pin `e19d0d4f45d81b8f7ab599b33ab03b0b8b68d5c0`，Git 基线 `093b4a69af96626010d9104c50d680d9b9dc1928`；既有 dirty 候选全部保留，HEAD 不能代替源码 manifest。

### 当时的入口、账号与保存

[3461 工作台](https://127.0.0.1:3461/zhiban)，沿用王管理员／周老师／陈同学三角色合成账号。完整 ID／密码只读取 `info` 指向的本机 0600 `accounts.json`。不在源码包、聊天或公共文件交付账户、数据库、TLS 私钥或实例密钥。

```sh
pnpm trial:zhiban:info
pnpm trial:zhiban                 # 未运行时恢复原三库与账号；正常启动不重跑验收
pnpm trial:zhiban:backup
pnpm trial:zhiban:backup:verify
pnpm trial:zhiban:stop             # 正常保存成功后才清理 owned root
```

[操作指南](zhiban-v2-trial-guide.md)、[本机恢复](zhiban-v2-persistent-local.md)、[独立安装／恢复命令](zhiban-v2-portable-install-local.md)。不与当前实例并行启动同端口 disposable／恢复实例。

### 当时纳入的范围

| 完整能力 | 当前交付与证据边界 |
| --- | --- |
| 原 P1–P7 教学业务 | 既有教务、三角色、导入、课程、测验、成绩／总评申诉、进度先修、讨论、分析支持、六维／EMA、校内成果和受限服务评分保留原各包证据 |
| 原生备课／编辑／资产 | 原生 Workspace／SDK／Agent、完整课件与固定资产采用发布；真实生成首轮异常及来源恢复如实保留 |
| 原生 AI 课堂／自主 PBL | 固定发布播放、问答／白板／圆桌、Instructor／Simulator／Evaluator、本人历史与报告；私人状态不等于全班共享或正式分数 |
| 六格式归档／恢复 | MAIC、PPTX、互动 ZIP、离线 HTML、Markdown／DOCX；MAIC 完整／PPTX 静态副本恢复，学生历史不导入；实验视频未启用 |
| 资料与多模态服务 | 已接课程服务状态、解析／生成／语音适配、素材采用发布；无外部配置的实际调用继续待验 |
| 管理员服务与运行中心 | 原生配置、状态、连接检查、空间用量、审计；默认部署 lock=all／allowUserKeys=false 未解锁 |
| 完整课堂与可信结果 | 固定 Quiz／PBL／反思 → 原 Attempt／显式正式提交 → 原教师评分／原完成规则；教师显式共享／撤回小结，Tutor 受限读取／检索；AI 练习分不自动变正式分 |
| 实验与持久化 | 既有 LEARNER_REPORTED 报告和 DC／RC SERVER_CALCULATED_SIMULATION 保留来源；新 Native 任务／凭据、归档资产、服务配置／审计及实例密钥均纳入三库与私有文件恢复 |

[当时的证据索引](evidence/p7-handoff/outline-20261106/prior-delivery-index.json)固定各原 receipt 的 hash、原适用范围和集中待办。当前源码与各历史 receipt 的共享文件差额见包外 `evidence/p7-handoff/recent-native-20261026/evidence-applicability.json`。本轮只做交付、隔离恢复及相关只读入口核对，不重跑课堂／模型／解析／整套 PG 或 GitHub CI。

### 当时的两类制品

源码包：`node scripts/zhiban-handoff.cjs pack`；独立校验 `node scripts/zhiban-handoff.cjs verify /绝对路径/source.tar.gz`。包含 `HANDOFF.json`、逐文件 SHA256、源码 archive 和校验结果，适用已有可信 checkout。独立安装包：`node scripts/zhiban-portable.cjs pack /新的私有目录/install-kit`，额外携带两棵 shallow Git anchors 和 bootstrap，可在全新源码目录 frozen install。两者不含 node_modules、运行数据库或主机模型配置。

实际 versionId／sourceDigest、安装 pin、私有恢复包 pin、目录、隔离恢复和最终状态统一在包外 [本轮 closeout](evidence/p7-handoff/recent-native-20261026/final-closeout.json)，不把归档 hash 写回归档内部制造自引用。结果以 closeout 为准，旧包不覆盖。

私有恢复包含合成数据库／账户／授权材料、开发 TLS 私钥、Native 文档／资产／资料／用量、管理员审计与实例密钥。**数据库内如保存了加密服务提供者凭据，它们也在快照中；实例密钥与数据库一起交付即具有解密能力，必须同等私密保管。** 源码包不含这些。主机 `.env.local`／`openmaic.yml`、扫描／解析 profile 与 pin 仍独立受控配置，不自动复制。使用外部 `OPENMAIC_SECRET_KEY` 的主机必须另行保管并在目标提供同一密钥，不能指望文件快照替代环境密钥。

物理恢复仍限定 Linux x64 LE／PG16 同版本字符串、相同内部 `/tmp/zhiban-trial-content-*` 根与私有 socket 56517、HTTPS 3461。允许源码／状态安装目录不同；拒绝覆盖、链接、错 pin 和部分成功 receipt。当前不是 PG18 迁移工具，阿里云 PG18 需另做逻辑迁移／适配验收，不能直接导入 PG16 数据目录。

### 当时的剩余边界

- 旧 Native 维护 control／独立 pgpass／公钥 pin／同代签名未齐，CREATE／APPEND／COMPLETE 与 UNKNOWN／RESERVED 保持隔离；真实仪器未配置，不称实测。
- Office／OCR／音视频解析、图像／视频生成、TTS／ASR 和视觉模型的真实服务验收待输入；不阻塞已交付无依赖能力。
- 历史真实 GitHub Ubuntu VM run **40096542805 PASS** 保留其旧冻结包范围；本轮 LOCAL 包不冒充同 SHA／同 source 远端签收，也没有新运输授权或 CI。
- 长期主机、PG18／生产部署、真实账户／首密渠道与数据、无人值守 EMA／分布式评分容量、物理断电及延期的原生关闭／刷新验收集中保留。PLC 专用站点仍排除。

本轮不提交、不推送、不运行 CI、不部署生产。下一阶段按目标主机与真实服务输入做部署／依赖验收，不再重做已完成移植或逐入口 P7；常规配置交付建议 GPT-6.1 Sol / medium，PG18／跨 Identity 授权及新恢复并发用 high。
