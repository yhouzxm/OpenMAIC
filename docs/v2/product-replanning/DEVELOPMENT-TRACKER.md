# 交付进度与下一次验收

**2026-12-28 · [师生工作台求助面板](evidence/r72-integration.md)**　已修复自动刷新收起与跨页状态丢失。PG18 隔离师生定时刷新、切班、返回及退选复验通过。已备份升级 3489，真实师生只读复验通过。

**2026-12-28 · [3489 场景求助升级](evidence/r72-integration.md)**　已备份、演练恢复并切换 learner 0011。候选隔离旅程、历史数据与局域网校验通过。师生两班只读复验通过，含无任务班空状态与 12 月 2 日提交回读。求助面板偶发收起待定位，暂未确认自愿参与者。

**2026-12-28 · [全课程热力图与场景求助](evidence/r72-integration.md)**　候选按授权教学班分页取数，已用合成师生逐项完成讲义、交互课件与课堂的自评、确认求助、教师矩阵处理、学生反馈及人工复核。PG16、PG18 与桌面手机浏览器验证通过。learner 0011 尚未应用到 3489，正式采样和干预效果待自愿试点。

**2026-12-28 · [3489 师生复验](evidence/r72-integration.md)**　教师两班支持矩阵、动态热力图与跟进，学生个人热力图、自评说明与私人求助入口均完成只读检查。师生核对到同一天的首次提交 1 次。学生工作台按任务列班，未覆盖无任务班。讲义、交互课件与课堂的实际采样触发仍仅有隔离证据。

**2026-12-27 · [3489 合并升级](evidence/r72-integration.md)**　R7.1 learner 0010 与 R7.2 已切换。实际冷备迁移、原版恢复和切换后 334 表 5348 行核对通过。原库与备份均保留，局域网服务已恢复。

**2026-12-27 · [R7.2 学习支持优先级与精准干预](evidence/r72-integration.md)**　普通课程二维矩阵、班级时序、个人轨迹、教师指导与修订复核已通过 PG16、PG18 与桌面手机隔离验收。私人自评不参与分级，研究汇总独立。未升级 3489，交付仍需先验证 R7.1 learner 0010 迁移，未评价教学成效。

**2026-12-27 · [讲义、交互课件与课堂 EMA](evidence/r71-integration.md)**　个人热力图按场景筛选，教师侧仅新增课堂任务进入次数。PG16、PG18、手机和桌面隔离验收通过。未升级 3489，后续交付需先备份并在恢复副本验证 learner 0010 迁移。

**2026-12-27 · [普通课程热力图与教师跟进](evidence/r71-integration.md)**　个人自评与教学事件分视图，教师可跟进、编辑建议、复核。PG16、PG18、手机及桌面隔离验证通过，调整求助刷新顺序后未复现 CSRF 503。3489 已备份升级，无新迁移，教师两个班及学生文字作业入口只读复验通过。测验和干预写入仅在隔离环境验证。

**2026-12-27 · [普通课程即时自评](evidence/r71-integration.md)**　文字作业、在线测验已通过隔离 PG16、PG18 和浏览器验收。仅本人回看，未接入研究。一次 CSRF 503 待观察。3489 已完成冷备、learner 0009 迁移及宿主和静态文件核验，真实文字作业师生入口只读复验通过，当前课程未见在线测验，测验仍为隔离验收。

**2026-12-27 · [R7.1 项目即时自评与精准支持](evidence/r71-integration.md)**　五阶段可跳过自评、个人与班级两类热力图、教师复核、研究单条授权和撤回。项目版已在 3489 备份升级并完成师生入口只读复验，真实班级近 30 天无支持事件。正式量表、风险阈值和真实成效仍待独立验证。

**2026-12-25 · 3489 评分返回修正**　已备份升级。教师首页与独立待批页分别返回原处，真实教师只读及平台管理复验通过。学生账号已只读复核。修复工作台重新挂载时顶栏菜单累加，3489 已备份切换。

**R7 子页与 3489 · 2026-12-24**　[原稿与实拍](../ui-ux/r7-implementation/subpages.html) · [核验记录](../ui-ux/r7-implementation/subpages-checks.txt)。已切换界面包，未变更数据库结构。PG18 隔离验证师生流程，局域网核验登录和平台管理。旧版本交付记录保留。

**R7 首页对照修正**　[原设计与新版实拍](../ui-ux/r7-implementation/compare.html)。按学员和教师角色恢复主次栏与手机阅读顺序，首页检查首个学习入口，独立课程列表检查首门课程。未切换 3489。

**R7 全面实施 · 2026-12-24**　已确认江南青统一品牌，教师与管理工作区采用 B 的密度，讲义采用 C 的排版。[业务页面实拍](../ui-ux/r7-implementation/index.html) · [实现与验证边界](../ui-ux/r7-implementation/README.md) · [原设计评审](../ui-ux/r7-review/start.html)。本轮为隔离交付，未切换 3489。四角色 13 个场景 × 5 档宽度，教师 34 个视图 × 4 档宽度。[定向验收记录](../ui-ux/r7-implementation/checks.txt)。

**2026-12-23 · [R6.3 最终复审](evidence/r63-final.md)**　P6 同版 GLM-5.3 七路通过。131/135 项按已验技术范围冻结，[4 项外部条件](evidence/r63-external.md)单列。进入 [R7.1 信息架构](R7-IA.md)，全站实施待高保真确认。未部署。

**2026-12-23 · [R6.1 最终复验、R6.2 四条业务闭环与 R6.3 冻结核对](evidence/r623-closeout.md)**　真实 GLM-5.3 教师起草与两角色接续通过。四条新增衔接在两个视口通过。135 项中 130 项限定范围候选冻结，P6、F07、L9、F62、F65 未冻结。R7 暂缓，未部署。

**2026-12-23 · [R6.1 教学融合增量](evidence/r61-integration.md)**　R7 暂缓。已复验固定课件引用、同页进入课堂、计量练习与原版评价、离线文字和材料 PPTX、运行步骤与问答额度。仅隔离验证，未切换 3489。真实模型、语音与白板跨端联验待补。

**2026-12-22 · [R4.1 课程项目隔离验收](evidence/r41-integration.md)**　四阶段小组项目、教师起草、导师指导、传感器练习及学习恢复已接入。PG16/18 及 GLM-5.3 VERIFY 通过。P6 七路、远程沙箱仍独立跟踪。未部署，R7 限评审准备。

**基座维护 · OpenMAIC v1.7.0**　[增量升级与验收](../zhiban-v2-openmaic-170-upgrade.md)。保留 R1–R6 与 P1–P7 业务主线，3489 已完成[实际备份迁移与交付](../evidence/openmaic-170/3489-delivery.md)，安装指纹 b79e1b16。三角色在恢复副本验收，正式入口原管理员与匿名门禁通过。

**v1.7.0 定向复验**　[课程、模型与沙箱](../evidence/openmaic-170/course-model-sandbox.md)：PG18 恢复副本的学生知识答疑、教师备课知识引用及学习管家共 3 次真实 GLM-5.3 传输通过，非本课访问 403，退出 0。责任教师实际浏览器已核对两门课、发布讲义、按章备课检索与返回、原作业入口，桌面与手机阅读无横向溢出。沙箱未配置且课程代理尚未接入；学生已核对目录 v2、讲义 v1、返回原章及作业入口，实际 PPT 与长正文缺少样本。本轮未改 3489 应用、真实教学数据或密钥。

**2026-12-18 · [R1–R6 遗留复核](evidence/r16-closure.md)**　135 项中 130 项满足登记技术范围，P6 部分通过，F07、L9、F62、F65 仍受限。同版 GLM-5.3 仅 VERIFY、QUALITY 两路完整通过。HELP 单独复验通过，SUPPORT 2300 ms、PROJECT 2268 ms，各一次 GLM-5.3 传输，固定来源一致，接续从缺项求助转到核查时间和仪表编号。退出 0。 R7 仅建议启动信息架构和学习反馈旅程设计，未改版或部署。

**2026-12-18 · [R6 逐项验收](evidence/r6-integration.md)**　15 项按原技术条件有隔离与历史证据。新增逐题错因检索、考前清单、推荐排除、私人笔记下载、历史作品翻页、分版反馈、复习轮次和教师复核的无声字幕短片。G5、G6、G7、G8、N2 保留制度边界。[执行记录](evidence/r6-integration.txt)。未部署，R7 暂缓。

**2026-12-18 · [R5 逐项验收](evidence/r5-integration.md)**　16 项具备技术证据。F62 统计分列已验证，学校授权、量表及真实样本仍缺。新增分轮对照、调策、旧作品拒绝和晚交分列。[执行记录](evidence/r5-integration.txt)。未部署。下一包 R6，R4 真实模型遗留单列。

**2026-12-17 · [R4 P6 复验](evidence/r4-cooperation.md#dec17)**　VERIFY、TEAM 已完成真实接续。CONCEPT 通过。HELP 未通过。HELP 补充授权原文后首步通过，第二步未验。同版七路集成尚未通过，暂不结项，不进入 R5。

**2026-12-16 · R4 Closeout 暂不结项**　[逐项判定](evidence/r4-cooperation.md#closeout) · [执行记录](evidence/r4-closeout.txt)。课程 GLM-5.3 双角色 4/7，VERIFY、TEAM、HELP 未完成接续。TEAM 补验未通过。当前 PG18 已重跑报告与复核。20 分钟渲染未取得合格成片，容量待复验。暂不进入 R5。

**2026-12-16 · R4 · 异步项目与个人贡献**　[22 项逐项验收](evidence/r4-cooperation.md)。21 项有集成证据，含原有专项。F63 为原生本地兼容与限权验证。未部署，未评估教学效果。初验曾列 R5 为下一阶段，以本页最新结项复验为准。

**2026-12-15 · R3 · 辅导与独立迁移**　[18 项核对与限制](evidence/r3-tutoring.md)。16 项含集成证据，F28、F34 按本地边界验证。未部署，未评估教学成效。下一阶段为 R4。

**2026-12-15 · R2 → R3**　[班级支持验收](evidence/r2-teaching.md)补 T2、T3。F65 按原 P7 约束归 R8，原 R2 36 项中技术范围 35 项。正式访问仍关闭。R3 A5、A6 已接入目标练习，[浏览器夹具](evidence/r3-hints-browser.sh)覆盖提示、冲突回退及临时思路清空。

第一轮 A–H 只反映历史证据。这里的范围是相对原资产的产品差额，验证是列出的子项。未开始的差额不因历史代码存在而记为实施中。NOT_STARTED 尚未启动，PARTIAL 局部实现，MVP_COMPLETE 已满足所列最小用例，FULL_COMPLETE 须覆盖完整定义，BLOCKED 和 DEFERRED 分别为受阻和延后。验证依次区分 NOT_TESTED、CODE_VERIFIED、LOCAL_VERIFIED、INTEGRATION_VERIFIED、LIVE_VERIFIED、PILOT_VERIFIED。T3 的本地验证只指政策模型。

**升级前历史维度**　全部新增差额均为 NOT_DEPLOYED、NOT_EVALUATED。没有变更 3489、真实成绩或研究状态。没有用功能验收估算教学成效或总体完成率。每项历史交付状态保留在 JSON previousState。R8 是各包进入实际运行的独立门槛。

**当前增量**　[本班知识与教师审定](evidence/course-knowledge.md)完成文字范围 MVP 隔离验收。保留[教学资产复用](evidence/teaching-assets.md)和[求助与反馈](evidence/activity-support.md)的历史证据。

**2026-12-12 · R8**　[3489 阶段交付](evidence/3489-stable-20261212.md)已切换 4fcf9317。部署与验证独立记录。已部署本次冻结范围，管理员、责任教师及学生关键只读入口复验完成，写入闭环沿用隔离证据，未评价教学成效。原隔离证据不改写。

**恢复开发 · F24**　[课程生产隔离验收](evidence/course-production.md)。课程摘录与教学条件生成可编辑方案，目标变更提示、单项改写、原生讲义与文字实践作业、教师审核和章节跨班复用。仅隔离验收，3489 保持阶段稳定版。A7 已接入目标自检与补学，限当时的自检范围，续见下方 R3 记录。

**R3 · 目标练习**　[目标练习验收](evidence/goal-practice.md)。A7 限定范围 MVP，A9、A10、A11 部分接入。已完成 P7/R8 隔离检查点，3489 未变，教学效果待验证。初始修订展示证据保留。

**2026-12-13 · R4 → R5**　[项目协作验收](evidence/project-cooperation.md)。模拟传感器诊断已走通设计、两人交接、真实 GLM 双角色、评价重交与个人迁移。范围为隔离 MVP，尚未部署或评估教学效果。R5 已接通本人同阶段任务与自报关联，下一步核对策略选择、行动及支持后证据。

**2026-12-13 · R5**　[恢复与研究验收](evidence/recovery.md)。传感器合成项目完成受限 MVP 隔离验收。本人选择支架、真实模型指导、作品修订与人工复核均可追溯。研究按轮授权，可拒绝、撤回和排除。部署与教学成效未验证。阶段交付风险见验收记录，下一包为R6 英语专项与错因复习。

**2026-12-13 · R6 起步**　[本课复习](evidence/review.md)已通过手机浏览器夹具。原练习的隔离验证与新增前端的本地验证分开记录。下一包为英语阅读自测、错因复练及异步补学。

**2026-12-13 · R6-A 至 E**　[R6 分项验收](evidence/collection.md)。15 项已有增量，9 项限定 MVP、6 项部分实现。仅在合成课程验收，未改 3489，未冻结 R6 或启动 R7。下一步为R6 余项：逐题错因复核、结课档案和授权离线材料。

**2026-12-13 · R6 技术冻结候选**　[R6 六项联验](evidence/r6-final.md)补充前次 9 项，15 项达到表内限定技术范围。授权下载、合成英语和成果核验均有边界。本次未部署、未验证教学成效。R7 先整理导航和核心样稿，待确认后推广。

**R1 专项 · 2026-12-13**　[27 项逐条验收](evidence/r1-continuity.md)。补跨课日程、阅读定位、首次指引及反馈。正式短信与个例审批未放行。原完成度复核作为历史快照保留，R7 暂缓。本轮没有升级 3489。

**R2 专项 · 2026-12-14**　[36 项逐条验收](evidence/r2-teaching.md)。33 项达到原技术验收条件，含复用历史证据。T2、T3、F65 受外部授权限制。未启用新的正式首评，未改 3489。

## 可复验入口

- [PG18 隔离运行](evidence/learning-hub-pg18.txt) · [PG16 缩减结构抽样](evidence/plan-pg16.txt) · [隔离场景](../../../scripts/zhiban-local/verify-learning-hub.ts) · [超时、配额与拒绝路径](../../../tests/zhiban/workspace/planning.test.ts)
- [手机建议](evidence/suggestion.png) · [手机保存](evidence/hub-375.png) · [电脑改排](evidence/plan-1366.png) · [电脑回读](evidence/hub-1366.png) · [教师待办](evidence/hub-1440.png) · [逐份批改](evidence/teacher-reviews.png)
- 使用 PG18_V1 对应的 ZHIBAN_LOCAL_PG_PROFILE 及 ZHIBAN_PG18_BIN。运行 `node scripts/zhiban-deploy/run-production-tool.cjs verify-install --side-by-side --learning-hub`。该旅程在临时三库、独立 3492/56554 端口和合成教学班运行。真实请求需另外设置 ZHIBAN_STUDY_MODEL_CONFIG 指向 0600 的受限 OpenMAIC 服务配置。未提供时不计真实模型通过。既有安装需要另走 P7 升级与恢复。

|编号|阶段|范围|验收|原有|增量|依赖|证据|边界|外部条件|下一步|
|---|---|---|---|---|---|---|---|---|---|---|
|F01 登录与空间|P1→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|只验访客及历史师生登录，不代登|原登录与空间重试保留当前路由|`/api/zhiban/identity`<br>`lib/zhiban/infrastructure/identity/http/adapter.ts`<br>`business.zhiban_identity.sessions`|[R1 核对](evidence/r1-continuity.md) · 宿主登录，工作台断连重试|弱网重试须核对路径，禁止跳到其他学号|无新增外部阻塞|保留现有合同，按变更定向回归|
|F02 机构隔离与任教范围|P3→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|关系与有效授权须同时成立|课程任教、选课、租户隔离沿原校验，新日程读取再次核权|`/api/zhiban/management`<br>`lib/zhiban/infrastructure/teaching/postgres/relationships.ts`<br>`business.zhiban_identity.role_grants`|[R1 核对](evidence/r1-continuity.md) · 宿主跨机构、撤权与退选|不授予额外班主任权限|无新增外部阻塞|保留现有合同，按变更定向回归|
|F03 机构与开户委派|P3→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|有交付记录，逐机构撤权未复验|沿用受托开户，历史双机构、撤权后拒绝和重放验证|`/api/zhiban/platform`<br>`lib/zhiban/infrastructure/account-opening/service.ts`<br>`business.zhiban_account_opening.delegations`|[R1 核对](evidence/r1-continuity.md) · 历史双机构与授权并发|本次不变更机构授权|无新增外部阻塞|保留现有合同，按变更定向回归|
|F04 普通开户及首次设密|P3→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|初密提醒与首设分流，历史批次证据|沿用开户批次防重和初密不回显|`/api/zhiban/onboarding`<br>`lib/zhiban/infrastructure/onboarding/postgres/transaction.ts`<br>`business.zhiban_onboarding.requests`|[R1 核对](evidence/r1-continuity.md) · 历史重复导入、初密和登录，凭据单测|不重设既有账号|无新增外部阻塞|保留现有合同，按变更定向回归|
|F05 成员目录与个人资料|P3→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|合并资料入口，管理与本人字段分开|复用成员目录与个人资料白名单，反馈不返回姓名、作答及私聊|`/api/zhiban/profile`<br>`lib/zhiban/infrastructure/profile/postgres/transaction.ts`<br>`business.zhiban_profile.profiles`|[R1 核对](evidence/r1-continuity.md) · 历史资料旅程，资料合同单测|身份资料仅走原授权接口|无新增外部阻塞|保留现有合同，按变更定向回归|
|F06 同人多学号及撤销|P3→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|有绑定与注销结构，未在当前会话实切|学号切换保留只读租约，每个学号独立读取课程与成绩|`/api/zhiban/profile`<br>`lib/zhiban/infrastructure/profile/postgres/transaction.ts`<br>`business.zhiban_profile.student_link_members`|[R1 核对](evidence/r1-continuity.md) · 宿主关联学号、租约越权与撤销|不允许使用关联身份代交作业|无新增外部阻塞|保留现有合同，按变更定向回归|
|F07 手机号验证与密码找回|P3→R1|BLOCKED|INTEGRATION_VERIFIED|依赖真实短信和有效绑定，联系号码不等于验证|过期验证码拒绝，重置后旧会话失效|`/api/zhiban/sms-recovery`<br>`lib/zhiban/infrastructure/identity/http/adapter.ts`<br>`business.zhiban_account_opening.sms_challenges`|[R1 核对](evidence/r1-continuity.md) · PG16 测试短信，过期码与会话撤销|测试发送器，正式短信通道与实名手机号需运营配置|测试发送器，正式短信通道与实名手机号需运营配置|取得测试手机和获批通道后核对短信送达|
|F08 成员角色及管理交接|P3→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|受邀和普通开户来源不同|沿用成员邀请、角色、最后管理员保护|`/api/zhiban/identity`<br>`lib/zhiban/infrastructure/identity/http/adapter.ts`<br>`business.zhiban_identity.memberships`|[R1 核对](evidence/r1-continuity.md) · 历史旅程与成员安全单测|未改变交接授权|无新增外部阻塞|保留现有合同，按变更定向回归|
|F09 学期、课程、教学班与任教|P3→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|教学主数据归机构，页面证据非全部写入|保留主数据关联约束。停用学期或行政班拒绝新增开班，核对停用并发锁和原开班数。|`/api/zhiban/management`<br>`lib/zhiban/infrastructure/management/postgres/transaction.ts`<br>`business.zhiban_academic.offerings`|[R2 核对](evidence/r2-teaching.md) · 本轮|本轮为表结构切片，引用课程拒删与历史作品沿用管理和转班证据。|无新增外部阻塞|保留原合同，按变更定向回归|
|F10 行政班与班主任关系|P3→R2|FULL_COMPLETE|LOCAL_VERIFIED|导入已测，关系不产生跨课读取权|复用课程注册的教师解析，两个同名教师以 001、002 分开，错误姓名和缺工号拒绝，其他机构同号不参与。|`/api/zhiban/management`<br>`lib/zhiban/infrastructure/management/postgres/transaction.ts`<br>`business.zhiban_academic.classes`|[R2 核对](evidence/r2-teaching.md) · 本轮|历史姓名不唯一须人工选择，班主任关系不增加读取权。|无新增外部阻塞|保留原合同，按变更定向回归|
|F11 三表导入与历史|P3→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|固定映射已复用，仍需显式核对日期|复用三表预览、班级映射、工号及学号校对和重复注册跳过。|`/api/zhiban/imports`<br>`lib/zhiban/infrastructure/imports/postgres/transaction.ts`<br>`business.zhiban_imports.registration_class_mappings`|[R2 核对](evidence/r2-teaching.md) · 历史|学期实际日期仍须提供，未在真实名册重放。|无新增外部阻塞|保留原合同，按变更定向回归|
|F12 学生名单与转班|P3→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|分清当前在籍和历史窗口|复用转班、退选和历史窗口，核对旧课程直达拒绝，另验提醒预览与发送。|`/api/zhiban/roster`<br>`lib/zhiban/infrastructure/academic/http.ts`<br>`business.zhiban_academic.enrollments`|[R2 核对](evidence/r2-teaching.md) · 历史|退选不删除曾交作品。|无新增外部阻塞|保留原合同，按变更定向回归|
|F13 课程卡与继续作答|P1→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|真实列表读取，仅页内有效文字稿|任务读取与课程卡独立翻页，合并作业与测验|`/api/zhiban/workspace`<br>`lib/zhiban/infrastructure/workspace/postgres/transaction.ts`<br>`business.zhiban_learning.attempts`|[R1 核对](evidence/r1-continuity.md) · 宿主跨页、退选重选后无历史草稿|非作答类日程不计入正式待交数|无新增外部阻塞|保留现有合同，按变更定向回归|
|F14 章节安排与讲义阅读|P2→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|双阅读入口已共用正文，不再报 JSON 旧缺陷|沿用长讲义及原章导航，增设本人阅读位置|`/api/zhiban/learning`<br>`lib/zhiban/infrastructure/curriculum/postgres/transaction.ts`<br>`business.zhiban_curriculum.outlines`|[R1 核对](evidence/r1-continuity.md) · 师生阅读和长文末页返回课程|讲义页级，原生播放器独立|无新增外部阻塞|保留现有合同，按变更定向回归|
|F15 草稿、续写与版本回执|P2→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|真实回执已读，跨设备写在隔离班|复用草稿并发保护、回执和重交历史|`/api/zhiban/learning`<br>`lib/zhiban/infrastructure/learning/postgres/transaction.ts`<br>`business.zhiban_learning.submissions`|[R1 核对](evidence/r1-continuity.md) · 手机存稿，电脑恢复、重交与旧反馈隔离|未改正式版本语义|无新增外部阻塞|保留现有合同，按变更定向回归|
|F16 附件扫描与受控下载|P3→R1|FULL_COMPLETE|LOCAL_VERIFIED|依赖扫描器，附件和教材分域|复用附件隔离扫描、提交和下载门禁|`/api/zhiban/learning`<br>`lib/zhiban/infrastructure/learning-files/postgres`<br>`business.zhiban_learning_files.files`|[R1 核对](evidence/r1-continuity.md) · 附件与扫描单测，历史文件旅程|真实扫描器仍按宿主配置|无新增外部阻塞|保留现有合同，按变更定向回归|
|F17 先修、进度与完成证据|P2→R1|FULL_COMPLETE|LOCAL_VERIFIED|当前选课窗口和绑定版本，练习不算完成|先修检查沿用当前发布版本及正式完成证据|`/api/zhiban/progress`<br>`lib/zhiban/infrastructure/progress/postgres/transaction.ts`<br>`business.zhiban_learning.events`|[R1 核对](evidence/r1-continuity.md) · 规则与汇总单测，历史先修验收|个人步骤无权抵扣|无新增外部阻塞|保留现有合同，按变更定向回归|
|F18 讨论与异步回复|P3→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|公开讨论不接收私人求助|学生读取时屏蔽已隐藏正文、作者与父帖关联，隐藏后不能新增引用。|`/api/zhiban/learning`<br>`lib/zhiban/infrastructure/discussion/postgres/transaction.ts`<br>`business.zhiban_discussion.posts`|[R4 证据](evidence/r4-cooperation.md#f18)|仅指授权后的再次读取，不控制已下载内容。|无技术阻塞|R8 运行复验|
|F19 章节草稿、预览与发布|P2→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|实课讲义与目录两种版号已核|保留草稿、学生预览和独立发布。跨学期复用后目标学生只能读已发布内容。|`/api/zhiban/learning`<br>`lib/zhiban/infrastructure/curriculum/postgres/transaction.ts`<br>`business.zhiban_curriculum.outlines`|[R2 核对](evidence/r2-teaching.md) · 本轮|不复制运行配置与名单。|无新增外部阻塞|保留原合同，按变更定向回归|
|F20 替换单元与恢复目录|P2→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|受控恢复到草稿，不回滚学员状态|替换和恢复写入目录草稿，重新发布前保持学生原版，失效引用拒绝恢复。|`/api/zhiban/learning`<br>`lib/zhiban/infrastructure/curriculum/postgres/transaction.ts`<br>`business.zhiban_curriculum.outlines`|[R2 核对](evidence/r2-teaching.md) · 历史|目录恢复不回滚提交、评分和资源字节。|无新增外部阻塞|保留原合同，按变更定向回归|
|F21 图文、PPTX与单场景采用|P2→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|多格式路径已有，当前复杂素材未逐种验|复用正文、原生课件和按场景裁剪素材。历史师生混合课件单场景与本轮带图原生模板互补。|`/api/zhiban/content`<br>`lib/zhiban/infrastructure/content/service.ts`<br>`business.zhiban_content.resources`|[R2 核对](evidence/r2-teaching.md) · 历史|未重放每种编码及复杂 PPTX 媒体。|无新增外部阻塞|保留原合同，按变更定向回归|
|F22 教学资料解析与版本|P3→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|普通格式已验证，外部能力另列|保留正式资料版本与下载范围，核对解析失败回退及目标班附件引用。|`/api/zhiban/materials`<br>`lib/zhiban/infrastructure/material/postgres/transaction.ts`<br>`business.zhiban_material.versions`|[R2 核对](evidence/r2-teaching.md) · 历史|文本、PDF 与已扫描附件有证据，其他供应商见 F23。|无新增外部阻塞|保留原合同，按变更定向回归|
|F23 旧 Office、OCR 与音视频解析|P3→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|历史真调用，当前转换、扫描与供应商未重验|复用旧 Office 转换、原文摘要校验和教师审阅，历史真实转换与解析可追溯。|`/api/zhiban/authoring`<br>`lib/zhiban/infrastructure/authoring/http.ts`<br>`authoring.public.owner_material`|[R2 核对](evidence/r2-teaching.md) · 历史|现有转换器及 OCR、ASR 依赖供应商配置，历史采样不代表当前可用性。|无新增外部阻塞|服务配置变更后定向复验|
|F24 章节 AI 起草到采用|P6→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|实课师生核读新版，其他模型不外推|复用单字段候选、手编与独立审核发布，教师确认后保留来源，模板不复制私人生成过程。|`/api/zhiban/content`<br>`lib/zhiban/infrastructure/lesson/service.ts`<br>`authoring.public.zhiban_lesson_runs`|[R2 核对](evidence/r2-teaching.md) · 历史|真实 GLM 沿用既有记录，本轮未调用模型。|无新增外部阻塞|保留原合同，按变更定向回归|
|F25 原生备课编辑和资产|P6→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|工作区所有权不等于课程访问权|跨班课件采用检查双侧责任资格。已发布目标仍独立，撤权后预览、复用和重试被拒。|`/api/zhiban/authoring`<br>`lib/zhiban/infrastructure/authoring/http.ts`<br>`authoring.public.zhiban_authoring_snapshots`|[R2 核对](evidence/r2-teaching.md) · 本轮|原生备课所有权不授予其他班访问权。|无新增外部阻塞|保留原合同，按变更定向回归|
|F26 课件归档与恢复|P3→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|MAIC 设计与静态副本保真度不同|复用内容归档与当前所有者恢复，核对拒绝授权、媒体及失败回退。|`/api/zhiban/authoring`<br>`lib/zhiban/infrastructure/authoring/http.ts`<br>`authoring.public.document_stages`<br>`content.public.document_stages`|[R2 核对](evidence/r2-teaching.md) · 历史|静态导出不恢复交互状态或授权。|无新增外部阻塞|保留原合同，按变更定向回归|
|F27 个人模型与机构服务|P6→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|个人备课与统一服务分域，未测当前全部提供商|复核个人模型设置读写脱敏与机构策略，保留密钥替换语义。|`/api/zhiban/service-center`<br>`lib/zhiban/infrastructure/service-center/service.ts`<br>`authoring.public.zhiban_service_events`|[R3 证据](evidence/r3-tutoring.md#f27)|未轮换正式密钥。|无技术阻塞|R8 按需运行复验|
|F28 图像、视频生成及语音|P6→R3|FULL_COMPLETE|LOCAL_VERIFIED|TTS、Seedance 等有历史真实证据，费用另核|新增满 100 个任务时拒绝调用的测试，复核结果不明禁止付费重试、成功重放不重生成。|`/api/zhiban/authoring`<br>`lib/zhiban/infrastructure/authoring/http.ts`<br>`authoring.public.asset_entries`<br>`content.public.asset_entries`|[R3 证据](evidence/r3-tutoring.md#f28)|验证调用边界，未核对厂商账单。|外部账单另核|R8 按需运行复验|
|F29 课程 AI 策略与教师提示|P6→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|3489 已读，保存回读仅隔离，教务字段仍受限|课程设置改验责任教师修改提示、刷新回读、旧修订与学生和辅导教师写入拒绝。|`/api/zhiban/tutor`<br>`lib/zhiban/infrastructure/tutor/postgres/transaction.ts`<br>`business.zhiban_tutor.policies`|[R2 核对](evidence/r2-teaching.md) · 本轮|仅合成教学班，不改变任何正式策略。|无新增外部阻塞|保留原合同，按变更定向回归|
|F30 跨课工具及选课导航|P1→R2|FULL_COMPLETE|LOCAL_VERIFIED|只能选课，缺跨课事项排序|保留全局工具原路由与筛选。跨班待办沿用按待批量排序，重返时从本次授权列表还原课程或班名。|`/api/zhiban/workspace`<br>`lib/zhiban/infrastructure/workspace/postgres/transaction.ts`<br>`business.zhiban_academic.offerings`|[R2 核对](evidence/r2-teaching.md) · 本轮|只恢复准确匹配的名称，不缓存自由搜索文本。|无新增外部阻塞|保留原合同，按变更定向回归|
|F31 课堂排期、派发与跟随|P4→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|有改期和历史，同步不能成为唯一途径|复用排期、命令去重、并发派发及重入时沿用首次作答。|`/api/zhiban/learning`<br>`lib/zhiban/infrastructure/classroom/postgres/transaction.ts`<br>`business.zhiban_classroom.dispatches`|[R4 证据](evidence/r4-cooperation.md#f31)|未复测真实弱网丢包。|无技术阻塞|R8 运行复验|
|F32 固定课件播放与交互网页|P4→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|页面消息不等同完成|核对交互脚本沙箱、固定发布版本和伪造完成事件拒绝。|`/api/zhiban/content`<br>`lib/zhiban/infrastructure/content/service.ts`<br>`business.zhiban_content.publications`|[R4 证据](evidence/r4-cooperation.md#f32)|仅限受支持的交互内容。|无技术阻塞|R8 运行复验|
|F33 AI 课堂、白板和角色讨论|P4→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|真实模型历史，受课程开关约束|复核课堂开关与角色绑定，关闭后阻断新的模型调用。|`/api/zhiban/classroom-ai`<br>`lib/zhiban/infrastructure/classroom-ai/service.ts`<br>`authoring.public.zhiban_classroom_ai_policy`|[R3 证据](evidence/r3-tutoring.md#f33)|已发送的外部请求不能保证撤销计费。|无技术阻塞|R8 按需运行复验|
|F34 课堂语音及视觉|P4→R3|FULL_COMPLETE|LOCAL_VERIFIED|浏览器授权、带宽与模型依赖|新增拒绝麦克风后继续文字发送验证，复核录音锁和视觉输入边界。|`/api/zhiban/classroom-ai`<br>`lib/zhiban/infrastructure/classroom-ai/service.ts`<br>`authoring.public.zhiban_live_events`|[R3 证据](evidence/r3-tutoring.md#f34)|模拟拒绝权限，无真实麦克风采集。|无技术阻塞|R8 按需运行复验|
|F35 教师控制共享与视频导出|P4→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|共享公开状态，长课容量未证|复用教师共享控制、私有载荷拒绝、导出授权与视频下载证据。|`/api/zhiban/classroom-ai`<br>`lib/zhiban/infrastructure/classroom-live/service.ts`<br>`authoring.public.zhiban_live_classroom`|[R4 证据](evidence/r4-cooperation.md#f35)|未重测长课渲染容量。|无技术阻塞|R8 运行复验|
|F36 教案、实验与报告|P4→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|手填记录明确来源|复用原始报告定位、来源标识及教师回看。|`/api/zhiban/flow`<br>`lib/zhiban/infrastructure/flow/postgres/transaction.ts`<br>`business.zhiban_flow.reports`|[R4 证据](evidence/r4-cooperation.md#f36)|手填数据保持手填来源。|无技术阻塞|R8 运行复验|
|F37 固定模型仿真|P4→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|只有受限模型，不宣称仪器事实|复核固定模型输入边界、服务端重算和结果来源。|`/api/zhiban/flow`<br>`lib/zhiban/infrastructure/flow/postgres/transaction.ts`<br>`business.zhiban_flow.simulation_runs`|[R4 证据](evidence/r4-cooperation.md#f37)|不代表实物设备验证。|无技术阻塞|R8 运行复验|
|F38 课堂成果、共享小结|P4→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|教师选择共享，结果与正式评价分离|复核服务端完成事件、客观题重算、撤回与改稿后成绩可见范围。|`/api/zhiban/course-results`<br>`lib/zhiban/infrastructure/course-results/service.ts`<br>`authoring.public.zhiban_course_result_proofs`|[R4 证据](evidence/r4-cooperation.md#f38)|不改变正式评价口径。|无技术阻塞|R8 运行复验|
|F39 测验、练习及复用|P3→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|测验复制已有，不代表跨班同步|在原练习模板基础上验证计分测验复制。目标题号重建，学生投影无答案，独立提交。|`/api/zhiban/learning`<br>`lib/zhiban/infrastructure/quiz/postgres/transaction.ts`<br>`business.zhiban_learning.quiz_versions`|[R2 核对](evidence/r2-teaching.md) · 本轮|独立题库运营与双向同步不由测验复制提供。|无新增外部阻塞|保留原合同，按变更定向回归|
|F40 待批、人工评分和反馈重交|P3→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|实班队列已读，写反馈与重交为隔离验证|复用最新作答队列、教师反馈、二次提交和原作对照。新提交不会继承旧成绩。|`/api/zhiban/assessment`<br>`lib/zhiban/infrastructure/assessment/postgres/transaction.ts`<br>`business.zhiban_assessment.publications`|[R2 核对](evidence/r2-teaching.md) · 历史|原作反馈只作对照，不变成新作评分。|无新增外部阻塞|保留原合同，按变更定向回归|
|F41 成绩簿与明细导出|P3→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|A 限成绩簿读取，导出另有隔离证据|复用全筛选快照、当页导出和超限拒绝逻辑。历史验证全量 144 格，筛选 12 格，当页 5 格。|`/api/zhiban/assessment`<br>`lib/zhiban/infrastructure/assessment/postgres/transaction.ts`<br>`business.zhiban_assessment.grades`|[R2 核对](evidence/r2-teaching.md) · 历史|导出不含答案或评语，超限需缩小范围。|无新增外部阻塞|保留原合同，按变更定向回归|
|F42 总评、申诉与更正|P3→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|总评独立于单项和本地计划|复用已发布总评快照、旧依据冲突、更正版本和不可覆盖的申诉答复。|`/api/zhiban/assessment`<br>`lib/zhiban/infrastructure/finalgrade/postgres/transaction.ts`<br>`business.zhiban_finalgrade.publications`|[R2 核对](evidence/r2-teaching.md) · 历史|不改成绩口径。|无新增外部阻塞|保留原合同，按变更定向回归|
|F43 简答 AI 评分建议|P6→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|教师决定是否采用|保留教师采用、拒绝及草稿发布分离，另验仅追加评语。|`/api/zhiban/assessment`<br>`lib/zhiban/infrastructure/quiz/postgres/transaction.ts`<br>`business.zhiban_learning.quiz_submission_answers`|[R2 核对](evidence/r2-teaching.md) · 历史|真实模型拒绝后无分数沿用历史证据。|无新增外部阻塞|保留原合同，按变更定向回归|
|F44 受限 AI 正式首评|P3→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|能写正式结果，须独立审查运行政策和申诉|复用受限首评委托、版本及既有发布检查，保留撤权与过期拒绝。|`/api/zhiban/autograde`<br>`lib/zhiban/infrastructure/autograde/postgres/transaction.ts`<br>`business.zhiban_autograde.jobs`|[R2 核对](evidence/r2-teaching.md) · 历史|已有隔离验证，校方未批准本次正式首评启用。|正式启用须另获校方批准|维持正式业务审批条件|
|F45 校内证书与跨班学分|P3→R6|MVP_COMPLETE|INTEGRATION_VERIFIED|已有内部等价认定，不等于外部资历|个人档案按需查校内记录，区分有效、撤销和依据需复核，沿原 attainment 办理和导出|`/api/zhiban/attainment`<br>`lib/zhiban/infrastructure/attainment/postgres/transaction.ts`<br>`business.zhiban_attainment.credits`|[R6 分项验收](evidence/collection.md) · 隔离宿主（签发、学分与核验）、规则单测|本轮合成班验签发、学分并发和撤销，跨两班防重沿用历史证据，正式规则未变|常规范围复核。已有内部等价认定，不等于外部资历|R7 信息架构与双端样稿，保留原授权和正式业务限制|
|F46 课程分析与目标复盘|P5→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|A 限真实入口和空态，未证补讲效果|复盘补充无配对人数和配对未完成双侧评分人数，显示在班与完整评分分母。|`/api/zhiban/analytics`<br>`lib/zhiban/infrastructure/analytics/postgres/transaction.ts`<br>`business.zhiban_learning.submissions`|[R2 核对](evidence/r2-teaching.md) · 本轮|得分率变化只作复核线索。|无新增外部阻塞|保留原合同，按变更定向回归|
|F47 待跟进名单与人工结案|P5→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|班内已有，研究资料与案件分开|跟进与结案保持独立事件。提醒时重新校验提交和选课，结案不回写成绩。|`/api/zhiban/analytics`<br>`lib/zhiban/infrastructure/followup/postgres`<br>`business.zhiban_followup.cases`|[R2 核对](evidence/r2-teaching.md) · 历史|结案不表示已完成课程。|无新增外部阻塞|保留原合同，按变更定向回归|
|F48 站内提醒与确认|P5→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|单条非批量，确认不等于完成|原站内提醒保留发送校验和本人确认|`/api/zhiban/reminders`<br>`lib/zhiban/infrastructure/reminder/postgres/transaction.ts`<br>`business.zhiban_reminder.deliveries`|[R1 核对](evidence/r1-continuity.md) · 原发送前重查、收件确认与去重|未改发送权限|无新增外部阻塞|保留现有合同，按变更定向回归|
|F49 巩固任务与补救效果回看|P5→R5|NOT_STARTED|NOT_TESTED|不覆盖原截止或次数|本轮未新增实现|`/api/zhiban/remediation`<br>`lib/zhiban/infrastructure/remediation/postgres/transaction.ts`<br>`business.zhiban_remediation.plans`|基线 B，增量未验|自报不能直接补正式分|无新增外部阻塞|复用并核对 自报不能直接补正式分|
|F50 可解释规则与私有审阅|P5→R5|NOT_STARTED|NOT_TESTED|规则有来源，不能推断心理状态|本轮未新增实现|`/api/zhiban/risk`<br>`lib/zhiban/infrastructure/risk/postgres/transaction.ts`<br>`business.zhiban_risk.reviews`|基线 B，增量未验|规则停用不推动新预警|无新增外部阻塞|复用并核对 规则停用不推动新预警|
|F51 概念错误与解释修订|P5→R5|NOT_STARTED|NOT_TESTED|教师判断非全自动错题库|本轮未新增实现|`/api/zhiban/concept`<br>`lib/zhiban/infrastructure/concept/postgres/transaction.ts`<br>`business.zhiban_concept.corrections`|基线 B，增量未验|本人能回应，修订可追溯|无新增外部阻塞|复用并核对 本人能回应，修订可追溯|
|F52 学习观察及本人纠错|P5→R5|NOT_STARTED|NOT_TESTED|保留受限证据，避免多套画像|本轮未新增实现|`/api/zhiban/learner`<br>`lib/zhiban/infrastructure/learner/postgres/transaction.ts`<br>`business.zhiban_learner.observations`|基线 B，增量未验|撤回和纠错同步到学生视图|无新增外部阻塞|复用并核对 撤回和纠错同步到学生视图|
|F53 六维描述与 EMA 复核|P5→R5|NOT_STARTED|NOT_TESTED|与观察共用来源，不产生能力分|本轮未新增实现|`/api/zhiban/ema`<br>`lib/zhiban/infrastructure/ema/postgres/transaction.ts`<br>`business.zhiban_ema.reviews`|基线 B，增量未验|未采用草稿不能对外显示|无新增外部阻塞|复用并核对 未采用草稿不能对外显示|
|F54 课程导师与来源工具|P6→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|只读、检索与看图工具已有，未证稳定分层|核查固定版本、原文位置、退选及任教终止后拒绝来源与历史集合。|`/api/zhiban/tutor`<br>`lib/zhiban/infrastructure/tutor/postgres/transaction.ts`<br>`business.zhiban_tutor.turns`|[R3 证据](evidence/r3-tutoring.md#f54)|不承诺复杂图表推理。|无技术阻塞|R8 按需运行复验|
|F55 私人 AI 学习伙伴|P6→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|与导师共入口，保持会话隔离|复用私人学习伙伴、关闭检查及私聊隔离。|`/api/zhiban/tutor`<br>`lib/zhiban/infrastructure/tutor/postgres/transaction.ts`<br>`business.zhiban_tutor.sessions`|[R3 证据](evidence/r3-tutoring.md#f55)|未在本轮重新调用私人伙伴模型。|无技术阻塞|R8 按需运行复验|
|F56 原生自主项目与情境演练|P6→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|历史课程桥 v2，区别于 v3 整体接入|复用原生自主项目与情境演练，隔离客户端评价和正式总评。|`/api/zhiban/classroom-ai`<br>`lib/zhiban/infrastructure/classroom-ai/service.ts`<br>`authoring.public.zhiban_published_pbl_state`|[R4 证据](evidence/r4-cooperation.md#f56)|本次真实模型只调用课程小组指导。|无技术阻塞|R8 运行复验|
|F57 小组项目、固定版与分组|P6→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|实课只证开通和分组|核对固定版本、同班小组与跨班独立草稿，研究拒绝不影响交接。|`/api/zhiban/pbl`<br>`lib/zhiban/infrastructure/pbl/postgres/transaction.ts`<br>`business.zhiban_pbl.groups`|[R4 证据](evidence/r4-cooperation.md#f57)|复用班需重设资料、调用上限、期限和重交策略。|无技术阻塞|R8 运行复验|
|F58 共同编辑、确认及公开评价|P6→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|全员确认存在等待风险|复核共同编辑、双人确认、改稿重交、教师评价与修订对照。|`/api/zhiban/pbl`<br>`lib/zhiban/infrastructure/pbl/postgres/transaction.ts`<br>`business.zhiban_pbl.confirmations`|[R4 证据](evidence/r4-cooperation.md#f58)|工作分配不替代任何一人的确认。|无技术阻塞|R8 运行复验|
|F59 个人困难自报与教师回应|P5→R5|MVP_COMPLETE|INTEGRATION_VERIFIED|组员不可见，支持可跳过|自报绑定里程碑、任务与名单，组员不可查，教师建议与本人纠正分开|`/api/zhiban/pbl`<br>`lib/zhiban/infrastructure/pbl/postgres/transaction.ts`<br>`business.zhiban_pbl.events`|[恢复与研究验收](evidence/recovery.md)|只沿用合法学号与任教范围|无新增外部阻塞|R6 英语专项与错因复习|
|F60 变化时间线及三级支持|P5→R5|MVP_COMPLETE|INTEGRATION_VERIFIED|默认关闭，证据含准备问题非自动回答|沿用分级建议与人工转介，增加版本支架、接受或暂停、再启动和后续作品复核|`/api/zhiban/pbl`<br>`lib/zhiban/infrastructure/pbl/postgres/transaction.ts`<br>`business.zhiban_pbl.events`|[恢复与研究验收](evidence/recovery.md)|不自动干预，不推断个人强弱|无新增外部阻塞|R6 英语专项与错因复习|
|F61 自愿研究、前后测及撤回|P5→R5|MVP_COMPLETE|INTEGRATION_VERIFIED|计算为合成数据，实际仅邀请有证据|逐轮同意、拒绝与撤回，方案限定观察列，研究负责人复核后去标识导出|`/api/zhiban/pbl`<br>`lib/zhiban/infrastructure/pbl/postgres/transaction.ts`<br>`business.zhiban_pbl.events`|[恢复与研究验收](evidence/recovery.md)|仅合成样本。审批、保存期执行与小样本披露风险须另行管理|身份与目的限制。计算为合成数据，实际仅邀请有证据|R6 英语专项与错因复习|
|F62 真实研究效果与量表适用性|P5→R5|BLOCKED|NOT_TESTED|未见有效性或真实配对结果|本轮未新增实现|`/api/zhiban/pbl`<br>`lib/zhiban/infrastructure/pbl/postgres/transaction.ts`<br>`business.zhiban_pbl.events`|基线 H，增量未验|缺测和退出分列，禁止因果表述|需研究授权、量表依据及可用样本|技术隔离和退出验证|
|F63 PBL v3 导师讲解板与恢复|P6→R4|FULL_COMPLETE|LOCAL_VERIFIED|原生有，课程桥仍见 v2 路径|隔离验证旧项目读取、v2 持久化、v3 包导入、讲解板工具开关及所有权。|`/api/zhiban/classroom-ai`<br>`lib/zhiban/infrastructure/classroom-ai/service.ts`<br>`authoring.public.pbl_v3_studies`|[R4 证据](evidence/r4-cooperation.md#f63)|原生与课程分域，不把旧项目自动转换成 v3，也不向课程放开自主工具。|无技术阻塞|R8 运行复验|
|F64 安装、三库备份与恢复|P7→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|A 限本地切换，恢复在副本，非云签收|复用三库备份、隔离恢复及管理员、教师、学生核验。|`运维命令`<br>`lib/zhiban/infrastructure/production/http.ts`<br>`authoring.public.openmaic_schema_migrations`<br>`content.public.openmaic_schema_migrations`|[R2 核对](evidence/r2-teaching.md) · 历史|恢复沿用既有记录。本轮仅隔离安装，未操作 3489。|无新增外部阻塞|保留原合同，按变更定向回归|
|F65 云端部署与校方外部接入|P7→R8|BLOCKED|NOT_TESTED|工具文档已有，未见目标机验收|原属 R2，交付责任转至 R8，保留 P7 的恢复和租户隔离要求。|`运维命令`<br>`lib/zhiban/infrastructure/production/http.ts`<br>`business.zhiban_identity.tenants`|[R2 核对](evidence/r2-teaching.md) · 部署说明|未获得校方目标环境与外部接入授权，未做远端操作。|缺校方批准的目标环境和外部接入授权，未执行远端操作。|取得授权后在 R8 验证|
|F66 重复的全局选课中转页|P1→R7|NOT_STARTED|NOT_TESTED|仅评估冗余跳转，不废除成绩或直接链接|本轮未新增实现|`/api/zhiban/workspace`<br>`lib/zhiban/infrastructure/workspace/postgres/transaction.ts`<br>`business.zhiban_academic.offerings`|基线 C，增量未验|映射全 URL、返回状态和使用量后才考虑退场|无新增外部阻塞|仅评估冗余跳转，不废除成绩或直接链接|
|F67 管理重置与全局状态|P3→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|机构与系统作用域不同，当前未复测|复用密码重置权限、全局状态、凭证版本与旧会话失效。|`/api/zhiban/admin-password`<br>`lib/zhiban/infrastructure/identity/http/adapter.ts`<br>`business.zhiban_identity.credential_slots`|[R2 核对](evidence/r2-teaching.md) · 历史|不重置真实用户，不授予管理员间互相重置权。|无新增外部阻塞|保留原合同，按变更定向回归|
|F68 操作审计与变更回查|P3→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|教务与服务日志不同来源|复用操作历史范围、时间筛选、事件游标和受限投影；历史记录覆盖时间戳并列与跨页。|`/api/zhiban/management`<br>`lib/zhiban/infrastructure/management/postgres/transaction.ts`<br>`business.zhiban_academic.audit_events`|[R2 核对](evidence/r2-teaching.md) · 历史|服务变更记录与教务历史分别按原范围读取。|无新增外部阻塞|保留原合同，按变更定向回归|
|F69 多空间身份和登录标识|P3→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|兼容入口，不能据手机号合并履历|成员授权独立于登录名，支持多空间切换|`/api/zhiban/login-identifiers`<br>`lib/zhiban/infrastructure/login-identifiers/service.ts`<br>`business.zhiban_login_identifiers.names`|[R1 核对](evidence/r1-continuity.md) · 历史登录标识隔离与当前合同单测|不以同手机号合并账户|无新增外部阻塞|保留现有合同，按变更定向回归|
|F70 微课下载与离线材料|P3→R6|MVP_COMPLETE|INTEGRATION_VERIFIED|不能离线确认提交，非全平台离线|短单元显式允许后下载来源版本文字，回原单元按原权限导出。富文本讲义解码后导出 PPTX 和断网可读 HTML|`/api/zhiban/content`<br>`lib/zhiban/infrastructure/content/service.ts`<br>`business.zhiban_content.publications`|[R6 六项联验](evidence/r6-final.md) · 宿主授权与拒绝、PPTX 解包、断网 HTML|仅限可解析且获授权的资料，文字上限 96000 字符。附件沿原合同。下载后不能远程收回，AI、提交和同步须在线，不承诺复杂媒体离线|无新增外部阻塞|R7 信息架构与双端样稿，保留原授权和正式业务限制|
|L1 跨课程统一学习任务|P2→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|仅按当前页找草稿；同学号全量合并到期、草稿、反馈|合并各班讲义、课堂、实验、项目、巩固与作业测验个人日程|`F13`<br>`F15`<br>`F17`<br>`F30`<br>`F48`|[R1 核对](evidence/r1-continuity.md) · 跨页任务、讲义、项目与课堂时限，实验和巩固原文回链|按各来源可见范围聚合，部分来源失败显式提示，步骤不计正式完成|无新增外部阻塞|保留现有合同，按变更定向回归|
|L2 今日学习计划|P2→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|上一轮只支持当前标签页的今日选择|按当日可用分钟选择，保留无匹配时的准备建议|`F13`<br>`F14`<br>`F17`|[R1 核对](evidence/r1-continuity.md) · 十分钟无匹配，十五分钟筛选|时长沿用章级说明，未估算个人速度|无新增外部阻塞|保留现有合同，按变更定向回归|
|L3 个性化每周学习计划|P2→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|上一轮只支持当前标签页的今日选择|当前范围按北京时间合计本周已排分钟，输入个人预算可比对差额|`F14`<br>`F17`<br>`F49`|[R1 核对](evidence/r1-continuity.md) · 预算差额与两端安排回读|预算仅本次比较，已确认的个人安排跨端保存|无新增外部阻塞|保留现有合同，按变更定向回归|
|L4 学习计划动态调整|P2→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|上一轮只支持当前标签页的今日选择|保留安排冲突、自主改排与取消，其他内容可清空时间|`F15`<br>`F17`<br>`F49`|[R1 核对](evidence/r1-continuity.md) · 过期、重排、取消、旧版本冲突|正式截止不变|无新增外部阻塞|保留现有合同，按变更定向回归|
|L5 跨设备断点续学|P2→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|文字续写已验；缺跨页讲义锚点与版本回退|本人可按发布版本保存讲义页，换端继续，换版提示重新定位|`F13`<br>`F14`<br>`F15`|[R1 核对](evidence/r1-continuity.md) · 手机第 2 页，电脑续读，换版界面另验|不恢复原生播放器时间或历史版正文|无新增外部阻塞|保留现有合同，按变更定向回归|
|L6 碎片化学习|P2→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|已有时长产出，缺可暂停步骤模板|准备、看要求、阅读、尝试、核对五个自记阶段，恢复时说明下一步|`F14`<br>`F15`<br>`F19`|[R1 核对](evidence/r1-continuity.md) · 讲义自记步骤、重读与原内容回链|不代表学习完成或掌握程度|无新增外部阻塞|保留现有合同，按变更定向回归|
|L7 低带宽学习|P2→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|已有材料与离线输出，先提供轻正文，延后离线写|发布版文字模式跳过完整课件包，复用离线讲义，断网不冒报已提交|`F14`<br>`F22`<br>`F70`|[R1 核对](evidence/r1-continuity.md) · 限速文字模式、断网待确认并重试|离线不允许正式提交|无新增外部阻塞|保留现有合同，按变更定向回归|
|L8 学习中断恢复|P2→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|有稿与补救，缺中断后版本和下一步解释|接着写、原回执、版本提示、学习求助与跨端个人步骤|`F13`<br>`F15`<br>`F17`<br>`F49`|[R1 核对](evidence/r1-continuity.md) · PG16 第八天续读及过期，PG18 换版|重交和期限按原规则|无新增外部阻塞|保留现有合同，按变更定向回归|
|L9 个别延期、补学及替代任务|P3→R1|BLOCKED|INTEGRATION_VERIFIED|有巩固任务，未见个别豁免合同；先走人工制度|个人按班提出延期、补学、替代任务办理咨询，教师可告知办理路径，保留事件|`F17`<br>`F42`<br>`F49`|[R1 核对](evidence/r1-continuity.md) · PG16 仅允许转介，正式审批拒绝|仅转介。未取得学校批准，不能实际改变个人期限或替代正式任务|仅转介。未取得学校批准，不能实际改变个人期限或替代正式任务|等待学校明确审批人与正式期限、替代及抵扣规则|
|A1 AI 个人学习管家|P6→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|跨课管家无独立合同；并入任务排序和可选解释|学习管家建议直达课程导师和人工求助，保留自然语言筛选、原任务和授权依据。|`F13`<br>`F54`<br>`F55`|[R3 证据](evidence/r3-tutoring.md#a1)|模型只从有限候选选取，未承诺覆盖每种自然语言表达。|无技术阻塞|R8 按需运行复验|
|A2 AI 学习规划|P6→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|尚无经验证的自动排程收益|核对时段建议、自主调整和拒绝路径，未确认不写计划。|`F14`<br>`F54`|[R3 证据](evidence/r3-tutoring.md#a2)|不读取私人日历，不代改正式期限。|无技术阻塞|R8 按需运行复验|
|A3 AI 专业辅导|P6→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|现有固定材料问答可用，优先核对引用|复验多资料答疑、来源位置、无依据与模型不可用退路。|`F29`<br>`F54`|[R3 证据](evidence/r3-tutoring.md#a3)|专业准确性待教师抽查。|无技术阻塞|R8 按需运行复验|
|A4 AI 分层讲解|P6→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|已有对话，缺自行切换例子与进阶说明|强化岗位类比、进阶迁移与反例引导，可收起解释继续作答。|`F54`|[R3 证据](evidence/r3-tutoring.md#a4)|未逐模式评定真实讲解质量。|无技术阻塞|R8 按需运行复验|
|A5 AI 苏格拉底式引导|P6→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|可追问，缺可检验的逐步提示协议|先自述依据，再选线索与原文，真实辅导后收起并换题，迁移阶段拒绝请求练习提示。|`F54`<br>`F56`|[R3 证据](evidence/r3-tutoring.md#a5)|独立仅指本次练习未给提示，不能排除站外帮助。|无技术阻塞|R8 按需运行复验|
|A6 AI 阶段性提示|P6→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|项目有阶段和转介，缺通用活动提示梯度|目标练习和普通文字作业、测验可选追问、线索、情境或自检，收起后不转发。|`F56`<br>`F60`|[R3 证据](evidence/r3-tutoring.md#a6)|普通活动四模式使用合成响应，真实调用验证目标练习。|无技术阻塞|R8 按需运行复验|
|A7 学前知识诊断|P2→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|练习可复用，缺自测到复习材料链接|复用非计分自测、跳过入口及原文回看，核对正式活动不受影响。|`F39`<br>`F51`|[R3 证据](evidence/r3-tutoring.md#a7)|合规练习需教师提供四道不同单选题，等价性由教师判断。|无技术阻塞|R8 按需运行复验|
|A8 个性化学习路径|P2→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|先修为硬规则，个体自适应分流待证|按当前自测、巩固、迁移和延迟结果推荐下一步，只读建议不锁定必修。|`F17`<br>`F49`<br>`F51`|[R3 证据](evidence/r3-tutoring.md#a8)|不改正式先修和完成条件。|无技术阻塞|R8 按需运行复验|
|A9 知识薄弱点识别|P5→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|已有教师标注概念证据，不扩成自动能力判断|更改初测错因后清除旧支架选择，按最近作答调整建议，保留历史错题。|`F46`<br>`F51`<br>`F52`|[R3 证据](evidence/r3-tutoring.md#a9)|不推断长期能力。|无技术阻塞|R8 按需运行复验|
|A10 智能错题|P5→R6|MVP_COMPLETE|INTEGRATION_VERIFIED|有纠错与解释，缺本人可复习队列|从跨课错题回到单次自测，核对原选择、修正错因。本人按条分享给教师，接收建议后可撤回和再分类|`F39`<br>`F51`|[R6 六项联验](evidence/r6-final.md) · PG16/18、手机分享与撤回、宿主纠错|限本人当前关联的目标练习，换版需重建关联。正式未公开答卷与私人笔记不进入教师视图|无新增外部阻塞|R7 信息架构与双端样稿，保留原授权和正式业务限制|
|A11 间隔复习|P5→R6|MVP_COMPLETE|INTEGRATION_VERIFIED|尚无个人复习节奏，先选两次自测|沿用个人学习中心和管家，延迟题后可再预约、改期、暂停、取消。保留首次独立迁移，按结果建议下一次时间|`F39`<br>`F51`|[R6 分项验收](evidence/collection.md) · PG16/18、八轮单测|四道审核题循环，后续轮次仅作复练。每轮确认，不自动改计划|无新增外部阻塞|R7 信息架构与双端样稿，保留原授权和正式业务限制|
|A12 自我调节学习支持|P5→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|目标与回看分散；让学生选下一步并自检|学习策略及迁移后复盘可选保存与清空，教师和计划摘要不可见。|`F14`<br>`F49`<br>`F60`|[R3 证据](evidence/r3-tutoring.md#a12)|个人自述，未向模型开放。|无技术阻塞|R8 按需运行复验|
|A13 AI 向教师转介|P5→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|项目已有接管；普通课程缺最小求助单|复核教师求助摘要需本人确认，支持跳过 AI 和故障后直接求助。|`F54`<br>`F59`<br>`F60`|[R3 证据](evidence/r3-tutoring.md#a13)|接收范围为当前任教团队。|无技术阻塞|R8 按需运行复验|
|P1 工作情境项目|P6→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|实课已有表格核对；扩展脱敏岗位案例|复用模拟传感器记录与仓储案例，无需提供企业资料。|`F37`<br>`F57`|[R4 证据](evidence/r4-cooperation.md#p1)|未验证真实岗位能力。|无技术阻塞|R8 运行复验|
|P2 个性化项目选择|P6→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|能发布多个项目，缺等价选题说明|基础、挑战、自拟情境共享目标和评价依据。|`F56`<br>`F57`|[R4 证据](evidence/r4-cooperation.md#p2)|实际等价性由教师判断。|无技术阻塞|R8 运行复验|
|P3 项目难度分层|P6→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|已有里程碑，缺渐退示例和挑战分支|示例、分步、轻提示与独立尝试自由切换。|`F56`<br>`F57`|[R4 证据](evidence/r4-cooperation.md#p3)|不持久化能力分层。|无技术阻塞|R8 运行复验|
|P4 异步小组协作|P6→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|已有异步共同编辑，全员确认可能阻塞轮班者|新增接班时间与替代安排，教师说明原因后释放当前认领，成员自愿接替。|`F57`<br>`F58`|[R4 证据](evidence/r4-cooperation.md#p4)|文字描述时段，不自动排班或代签。|无技术阻塞|R8 运行复验|
|P5 个人贡献证据|P6→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|有修订事件，缺个人贡献自述和纠错|本人贡献更正关联原事件和作品版本，教师按成员筛选，学生可筛本人。|`F58`|[R4 证据](evidence/r4-cooperation.md#p5)|筛选限已加载记录，贡献自述需人工核实。|无技术阻塞|R8 运行复验|
|P6 多智能体协同指导|P6→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|已有课堂角色和项目导师，v3 跨阶段指导缺课程验收|展示指导顺序，核对七种路径、上下文限制、调用预算、取消和双角色接续。|`F33`<br>`F56`<br>`F63`|[R4 证据](evidence/r4-cooperation.md#p6)|七条路径用受控响应验证，真实模型只验证专业导师与实践教练。|无技术阻塞|R8 运行复验|
|P7 项目困难自主报告|P5→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|已有自报，不再新建问卷|复核困难自报可跳过、个人求助组员不可见、教师可回应。|`F59`|[R4 证据](evidence/r4-cooperation.md#p7)|不把私聊内容转入求助。|无技术阻塞|R8 运行复验|
|P8 学习支架动态调整|P5→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|已有分级，缺按本人反馈撤除支架|复核拒绝、采用、暂停、恢复后旧建议失效和再次主动求助。|`F49`<br>`F60`|[R4 证据](evidence/r4-cooperation.md#p8)|未评估支架教学效果。|无技术阻塞|R8 运行复验|
|P9 过程性评价|P3→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|有共同作品评价和版本回看，实行简短量规|复核原任务标准、工作修订、贡献更正与教师反馈分离。|`F40`<br>`F46`<br>`F58`|[R4 证据](evidence/r4-cooperation.md#p9)|无自动贡献分或权重变动。|无技术阻塞|R8 运行复验|
|P10 知识迁移与工作应用|P6→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|有情境，缺延迟换题与迁移反思|教师评价后换情境解释，满 24 小时可改变数据和顺序再次解释，绑定原提交。|`F37`<br>`F57`|[R4 证据](evidence/r4-cooperation.md#p10)|明确记录支架自述，不能据此认证独立性。|无技术阻塞|R8 运行复验|
|S1 多来源学习过程证据|P5→R5|PARTIAL|INTEGRATION_VERIFIED|按时间线连接作品与自报，缺失不推断|任务、交接、本人反馈、模型回执、共同稿变化与迁移分列|`F15`<br>`F46`<br>`F59`<br>`F60`|[恢复与研究验收](evidence/recovery.md)|仅项目内可追溯事实，未拼接跨课行为|无新增外部阻塞|R6 英语专项与错因复习|
|S2 学习困难识别|P5→R5|PARTIAL|INTEGRATION_VERIFIED|自报与规则并存，需人工核实|八类可跳过的困难自报，AI 按本人选择给提示，不做心理推断。项目中本人可更正分类并拒绝建议，保留更正前后记录|`F47`<br>`F50`<br>`F59`|[隔离旅程](evidence/activity-support.md) · [恢复与研究验收](evidence/recovery.md)|不自动诊断，未知需人工澄清|无新增外部阻塞|R6 英语专项与错因复习|
|S3 学习状态动态表征|P5→R5|MVP_COMPLETE|INTEGRATION_VERIFIED|有事件轨迹，限制在可核事实|按求助记录展示中断、下一步、尝试、修订与复核时间线|`F52`<br>`F60`|[恢复与研究验收](evidence/recovery.md)|不推断未报告中断或自动评分|无新增外部阻塞|R6 英语专项与错因复习|
|S4 可解释的风险预警|P5→R5|NOT_STARTED|NOT_TESTED|规则审阅已有，避免全校扩散|本轮未新增实现|`F50`|基线 B，增量未验|规则审阅已有，避免全校扩散。教师能复查来源并驳回|无新增外部阻塞|复用并核对 教师能复查来源并驳回|
|S5 分级支持策略|P5→R5|MVP_COMPLETE|INTEGRATION_VERIFIED|有默认关闭策略，不强制转介|记录回应策略、版本、角色、困难、行动、反馈、复核依据。项目中十二种策略可调强度、教师接手及停止重启|`F60`|[隔离旅程](evidence/activity-support.md) · [恢复与研究验收](evidence/recovery.md)|固定策略版本，未提供任意规则编辑|无新增外部阻塞|R6 英语专项与错因复习|
|S6 学生自主求助|P5→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|普通作业缺与项目等价的私密入口|沿用作业草稿旁私密求助，预览后可修改或放弃|`F18`<br>`F59`<br>`F60`|[R1 核对](evidence/r1-continuity.md) · 手机预览并放弃未发摘要|已发记录与未发送草稿不同|无新增外部阻塞|保留现有合同，按变更定向回归|
|S7 教师跟进|P5→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|已有个案，减少多页核对和重复联系|首次打开跟进详情显示最近站内联系、确认状态与下一步。|`F47`<br>`F48`<br>`F49`|[R2 核对](evidence/r2-teaching.md) · 本轮|联系只指站内提醒，不推断线下沟通。|无新增外部阻塞|保留原合同，按变更定向回归|
|S8 学习恢复计划|P5→R5|MVP_COMPLETE|INTEGRATION_VERIFIED|教师补救已做，个人重启承诺仍缺|返回原任务，按原规则修订并提交，教师建议下一步。项目中本人说明中断、登记恢复安排、回到任务并记录尝试|`F49`<br>`F60`|[隔离旅程](evidence/activity-support.md) · [恢复与研究验收](evidence/recovery.md)|不回写个人日历，不改变期限|无新增外部阻塞|R6 英语专项与错因复习|
|S9 支持效果评估|P5→R5|PARTIAL|INTEGRATION_VERIFIED|计算路径已测，教学效果未知|按回应前后同版本尝试和提交核对后续行动，单列收到、采用、解决、人工复核。对照采取行动后的提交与评价，分开记录本人迁移与教师复核|`F49`<br>`F61`<br>`F62`|[隔离旅程](evidence/activity-support.md) · [恢复与研究验收](evidence/recovery.md)|合成过程记录不构成干预效果证据|无新增外部阻塞|R6 英语专项与错因复习|
|S10 学习策略动态优化|P5→R5|DEFERRED|NOT_TESTED|人工调策可行，自动选择策略证据不足|本轮未新增实现|`F46`<br>`F60`<br>`F61`|基线 D，增量未验|人工调策可行，自动选择策略证据不足。新策略需人工核准并保留对照|无新增外部阻塞|据后续作品调整一次|
|G1 个人学习档案|P5→R6|MVP_COMPLETE|INTEGRATION_VERIFIED|有分课记录，缺本人跨课索引|按学号聚合在读与仍有选课权限的已结课班级，展示章节目标、自测、提交版本、已发布反馈与本人作品，沿用原项目和证书入口|`F45`<br>`F52`|[R6 六项联验](evidence/r6-final.md) · PG16/18、双端夹具、宿主结课回读|每组十班。退选后不沿旧链接读档，不跨学号。目录不返回原答卷，非所有类型活动的完整历史镜像|无新增外部阻塞|R7 信息架构与双端样稿，保留原授权和正式业务限制|
|G2 能力证据档案|P5→R6|MVP_COMPLETE|INTEGRATION_VERIFIED|有来源引用，无个人策展|本人文字提交关联目标、任务版本、教师标准及贡献说明，分享前后可撤回修改、再次送核|`F51`<br>`F52`<br>`F53`|[R6 分项验收](evidence/collection.md) · PG16/18、隔离宿主、双端夹具|限个人文字证据，暂不读取同组成果或认定独立职业能力，未接外部材料申诉|无新增外部阻塞|R7 信息架构与双端样稿，保留原授权和正式业务限制|
|G3 学习成果作品集|P5→R6|MVP_COMPLETE|INTEGRATION_VERIFIED|缺本人选取、说明和撤回|选择本人提交，撰写分类和反思、排序及预览，向本班教师分享说明或撤回|`F15`<br>`F45`<br>`F58`|[R6 分项验收](evidence/collection.md) · PG16/18、隔离宿主、双端夹具|当前版最近百次文字提交，共同成果禁止选入，不生成公开链接，跨课排序只用于本次导出|无新增外部阻塞|R7 信息架构与双端样稿，保留原授权和正式业务限制|
|G4 个人成长记录|P5→R6|MVP_COMPLETE|INTEGRATION_VERIFIED|已有变化历程，不另建能力雷达|同任务两次提交与已公开反馈对照，选后一版写反思，保留自测与独立迁移事实|`F52`<br>`F60`|[R6 分项验收](evidence/collection.md) · PG16/18、隔离宿主、双端夹具|分别展示，尚未串联跨项目修订时间线，无能力总分|无新增外部阻塞|R7 信息架构与双端样稿，保留原授权和正式业务限制|
|G5 岗位能力与课程知识关联|P6→R6|MVP_COMPLETE|INTEGRATION_VERIFIED|缺经行业确认的映射标准|教师审核岗位情境、能力要求与同章目标任务，个人作品可选择对应标准版本|`F46`<br>`F57`|[R6 分项验收](evidence/collection.md) · PG16/18、隔离宿主（发布）|限课程实践示例，未进行行业标准或设备资质认定|无新增外部阻塞|R7 信息架构与双端样稿，保留原授权和正式业务限制|
|G6 微证书|P3→R6|MVP_COMPLETE|INTEGRATION_VERIFIED|校内证书已具备，外部互认未证|本人按作品查模拟核验，关联模板、标准、主体与作品版本，区分模拟有效、需复核、已撤销并可回看签核事件|`F45`|[R6 六项联验](evidence/r6-final.md) · PG16/18、宿主模拟核验与撤销|仅为演练，展示最近二十条签核事件。校内证书仍走原 attainment，微证书正式规则和签发主体待审批|制度或授权审查。校内证书已具备，外部互认未证|R7 信息架构与双端样稿，保留原授权和正式业务限制|
|G7 先前学习成果认定支持|P3→R6|MVP_COMPLETE|INTEGRATION_VERIFIED|有内部等价规则，外部证据受制度限制|合成证明摘要、主动送审、任课教师建议、独立机构管理员模拟批准或退回，学生查询|`F45`|[R6 分项验收](evidence/collection.md) · PG16/18、隔离宿主|只收模拟摘要，不含外部证明核真。学校需确认审批权限与转换规则，无抵课写入|需校方判定认定流程和效力|R7 信息架构与双端样稿，保留原授权和正式业务限制|
|G8 终身学习成果积累|P7→R6|MVP_COMPLETE|INTEGRATION_VERIFIED|多个学号分立，跨期携带无统一约定|本人选择多课作品并排序导出，凭当前学号重新核对班级、作品、标准和版本，拦截改写内容与失效授权，沿原合同查询证书学分|`F06`<br>`F45`<br>`F52`|[R6 六项联验](evidence/r6-final.md) · PG16/18、双课文件篡改拒绝、宿主结课导出|仅本人学号内，核对内容而非签名鉴真。跨学号需本人发起、教务核验双端身份及逐端授权、用途、期限、撤权检查。未启用身份汇集|制度或授权审查。多个学号分立，跨期携带无统一约定|R7 信息架构与双端样稿，保留原授权和正式业务限制|
|T1 跨课程教学待办|P3→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|现为按班进队列，缺统一授权优先视图|逐份批改返回时按原页重新获取游标，保留授权内班级筛选，失去范围后清空旧列表。|`F30`<br>`F40`<br>`F47`|[R2 核对](evidence/r2-teaching.md) · 本轮|每次返回重新读取，已完成作品从队列移除。原宿主去重见 R1。|无新增外部阻塞|保留原合同，按变更定向回归|
|T2 跨课程学生学情汇总|P5→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|班内分析已有，跨课个人汇总涉及新用途|行政班和本人选课逐条核权，按生跨课汇总必修进度、提交状态、已公布成绩及授权内支持状态。|`F46`<br>`F47`|[定向证据](evidence/r2-teaching.md)|身份、岗位、班级、班员和选课须同时有效。未部署，正式范围待校方逐项批准。|校方授权仅限制正式启用|R8 核对审批范围后复验|
|T3 班主任学习支持工作台|P5→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|班主任关系不等于教学授权|工作台提供班级预警、个人明细、批量站内提醒、联系及跟进标记、恢复建议、学生回执与受限 AI 策略选择。|`F10`<br>`F47`|[定向证据](evidence/r2-teaching.md)|仅结构化联系，不传私人内容。模型分支为合同测试，未验证真实模型或支持成效。|校方授权仅限制正式启用|R8 核对审批范围后复验|
|T4 精准跟进名单|P5→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|班内已有，置入教学待办避免两次筛选|从跨班待办进入本班，逐项列示截止、尝试、提交、最近处理和数据核对时间。|`F47`<br>`F50`|[R2 核对](evidence/r2-teaching.md) · 本轮|按真实待办显示，不生成心理标签。|无新增外部阻塞|保留原合同，按变更定向回归|
|T5 批量提醒与人工审核|P5→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|已有单发；批前预览、去重、逐人重验待补|本页选择进行中记录，预览时按人去重，人工确认后逐项重验，批次和记录组成命令键，不确定结果原键重试。|`F48`|[R2 核对](evidence/r2-teaching.md) · 本轮|仅站内逾期未交，每案至多一条未确认提醒。不自动新建案件。|无新增外部阻塞|保留原合同，按变更定向回归|
|T6 AI 辅助教学反馈|P6→R2|FULL_COMPLETE|LOCAL_VERIFIED|简答建议已有，优先可编辑下一步提示|简答反馈可只追加到已有评语再编辑，不带入建议分数，不自动调用保存。|`F40`<br>`F43`<br>`F44`|[R2 核对](evidence/r2-teaching.md) · 本轮|本轮为手机组件夹具，实际模型和正式发布权限沿用 F43。|无新增外部阻塞|保留原合同，按变更定向回归|
|T7 跨班资源复用|P3→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|已有归档、采用与同班复制，缺受控跨班成稿|复用固定资源、章节和跨学期目录到独立草稿，验证去重、事务回退、撤权、修改后发布、源成绩保护。|`F21`<br>`F25`<br>`F26`<br>`F39`|[R2 核对](evidence/r2-teaching.md) · 本轮|不包含机构市场、独立量规、题库、PBL 与实验运行态克隆。|无新增外部阻塞|保留原合同，按变更定向回归|
|T8 教学质量分析|P5→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|已有目标复盘，缺替代解释与负担对照|按目标给出缺测人数、配对分母、重复练习与评分变化等替代解释，并提供同量工时对照。|`F46`<br>`F61`|[R2 核对](evidence/r2-teaching.md) · 本轮|不排名，不由对照推断效果。|无新增外部阻塞|保留原合同，按变更定向回归|
|T9 教师工作负担评估|P5→R2|FULL_COMPLETE|INTEGRATION_VERIFIED|先用匿名工时抽样，暂不做后台监控|同件数前后批次自愿填报，汇总两组中位分钟数和额外联系总次数，可移除样本。|`F40`<br>`F47`|[R2 核对](evidence/r2-teaching.md) · 本轮|仅当前页内存，不留个人轨迹，刷新清空。|无新增外部阻塞|保留原合同，按变更定向回归|
|N1 新生学习适应助手|P2→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|能打开课程，缺首次真实任务引导|本人可跳过和重入四步指引，跳到真实任务、草稿、回执和反馈|`F13`<br>`F14`<br>`F15`|[R1 核对](evidence/r1-continuity.md) · 跳过、刷新、继续第二步|指引进度只存本浏览器的身份作用域和步骤号|无新增外部阻塞|保留现有合同，按变更定向回归|
|N2 学位英语学习支持|P2→R6|MVP_COMPLETE|INTEGRATION_VERIFIED|通用测验和辅导可用，缺校方确认的专项题型|六组可编辑的通用英语自测共 24 题，配合写作与翻译草稿，沿用八类学习入口、目标练习、迁移、间隔复习及教师反馈|`F39`<br>`F54`<br>`F49`|[R6 六项联验](evidence/r6-final.md) · PG16/18、八入口夹具、宿主六组练习与写译入口|只提供合成练习。教师逐班核对并发布，写译人工评阅。正式范围、题型、时间及评分待校方确认，未给出通过率预测|专项范围需校方核准。通用测验和辅导可用，缺校方确认的专项题型|R7 信息架构与双端样稿，保留原授权和正式业务限制|
|N3 课程智能知识库|P6→R3|FULL_COMPLETE|INTEGRATION_VERIFIED|有来源工具，缺教师审核的共用答疑与版次失效|复核审定优先、私稿隔离、来源更换待审和撤回答疑。|`F22`<br>`F54`<br>`F29`|[R3 证据](evidence/r3-tutoring.md#n3)|仅覆盖授权可解析材料，未新增语义检索。|无技术阻塞|R8 按需运行复验|
|N4 学习笔记与收藏|P5→R6|MVP_COMPLETE|INTEGRATION_VERIFIED|讲义可定位，未见个人笔记读写|在资料或辅导来源记录页码、分类、位置和本人文字，回链原文，搜索、修改、删除，工作台读标题|`F14`<br>`F15`|[R6 分项验收](evidence/collection.md) · PG16/18、隔离宿主|留空正文可只收藏位置。限可定位资料，原生课件只能回到发布版。无全量对话读取|无新增外部阻塞|R7 信息架构与双端样稿，保留原授权和正式业务限制|
|N5 AI 微课与异步补学|P2→R6|MVP_COMPLETE|INTEGRATION_VERIFIED|有媒体和练习，缺缺席后短路径|教师选择依据起草或手写说明，独立审核发布，目标班重选任务，学生接原活动、求助和反馈|`F35`<br>`F70`<br>`F39`|[R6 分项验收](evidence/collection.md) · PG16/18、隔离宿主|只复用短文。互动、图文、提交沿用原活动。已验英文交接短文与反馈重交，无自动音视频生成或出勤替代|无新增外部阻塞|R7 信息架构与双端样稿，保留原授权和正式业务限制|
|N6 同伴经验分享与互助|P6→R4|FULL_COMPLETE|INTEGRATION_VERIFIED|有讨论，缺自愿脱敏的案例比较|新增组内脱敏案例、适用条件比较、互评、教师精选及撤回。撤回后关联回复和精选停止展示。|`F18`<br>`F57`<br>`F58`|[R4 证据](evidence/r4-cooperation.md#n6)|按固定名单授权，保留审计事件。脱敏由分享者确认。|无技术阻塞|R8 运行复验|
|N7 平台首次使用与反馈|P5→R1|FULL_COMPLETE|INTEGRATION_VERIFIED|有教学跟进，缺独立使用障碍回路|自愿选择操作障碍，按班教师回应，学生回访、关闭、撤回或重开|`F13`<br>`F19`<br>`F47`|[R1 核对](evidence/r1-continuity.md) · 自愿报告、同伴不可读、教师并发回复、本人关闭|固定选项，不收集自由文本及私聊，不接入研究|无新增外部阻塞|保留现有合同，按变更定向回归|
