# 01　现有功能全面审计

2026-12-12 · 本地 HEAD 55e764f6 加未提交候选 · [决策页](12-EXECUTIVE-SUMMARY.md) · [结构化资产](feature-inventory.json)

**智伴已能支持课程生产、授课、作答、反馈和受控研究。下一步价值集中在几个断点。** 学生要自己跨班辨认优先事项。教师要逐班查找工作。项目共同确认对轮班者有阻塞风险。研究与真实受益的证据还不等量。现有系统适合补充本校练习、反馈与实践，暂不能替代校方权威平台。

## 取证方法和边界

- 按 [AGENTS](../../../AGENTS.md)、[主线及第 6 节](../zhiban-v2-migration-completion-plan.md)、[旧 36 项](../zhiban-v2-feature-gap-matrix.md)、[成人教学计划](../zhiban-v2-adult-learning-teacher-plan.md) 对照当前分支。以 [UX 初审](../zhiban-ux-audit-2026-12-12.md)、[学生后续](../zhiban-student-experience-implementation-2026-12-12.md)、[教师后续](../zhiban-teacher-workspace-2026-12-12.md) 的后验材料修正旧观察。以 [原生复用审计](../zhiban-v2-native-teaching-reuse-audit.md)、[1.6.0 交接](../zhiban-v2-openmaic-160-upgrade.md) 和当前源码区分版本。
- 本轮用无登录态 Playwright 打开局域网 3489，HTTP 200，出现账号、密码与登录按钮。环回入口 302 到局域网。逐字节比对已提供的 admin-shell、workspace、curriculum、grading、learning、course-administration、pbl、pbl-study、tutor、global-support、global-grades、analytics、imports、management 共 14 个 JS 文件与本地一致。服务进程 active。只验证交付版本与访客入口，未登录、未做业务写入或供应商请求。
- PG18.6 设置 default_transaction_read_only=on，确认 transaction_read_only=on。只查 pg_database 和 pg_tables，三库非系统表数为业务 223、备课 76、内容 16，含版本与支撑表。未从业务表读取学生行、成绩、同意状态或会话。表存在只说明有存储基础。结构化清单含全部表名及功能主来源。
- [运行宿主](../../../lib/zhiban/infrastructure/production/http.ts) 抽取 48 条页面映射（含条件页和别名）、35 个 API 前缀。枚举不表示全部已启用。细查 [宿主装配](../../../lib/zhiban/infrastructure/production/application.ts)、[任教](../../../lib/zhiban/infrastructure/teaching/postgres/relationships.ts)、[课程查询](../../../lib/zhiban/infrastructure/workspace/postgres/transaction.ts)、[学习页](../../../app/zhiban/local/learning.js)、[项目支持](../../../lib/zhiban/infrastructure/pbl/postgres/support.ts)、[研究](../../../lib/zhiban/infrastructure/pbl/postgres/study.ts) 等。每一行以代表路径和主数据源为准，操作按钮和别名不重复计数。原生路由、教师角色深链和条件 API 不能按前缀数推算功能覆盖率。
- 验收采用最近具体证据，保留历史版本和隔离范围。A 是实际运行中有记录的限定动作，含历史 3489 证据。B 是隔离或受控 LOCAL 教学样本已验证、未证实真实班同一动作。C 为有实现、当前验收不足，D 为部分，E 仅规划或入口，F 为本次未定位等价实现，G 为原生已有但课程桥未充分验证，H 为外部或试点门槛。多条件取限制最明显者。无 E 条目也不安排凑数。教育效果一律另评。状态不代表版本通测、可用率或教学有效率。

## 改写旧判断的证据

1. [备课记录](../evidence/chapter-preparation/3489-delivery.md) 后半段已完成真实学员核读讲义 v1、目录 v2。不能沿用前半段模型未配置的判断。手机读讲义原始 JSON 已有修复证据。跨设备**写入**与反馈重交只采用[隔离记录](../evidence/teacher-grade-review/journey.log)。
2. 课程工作台先分页，再对本页开放教学班按学号找未过期文字尝试，且按班只取一份合适草稿。成绩与支持聚合入口分别仍查 courses。不能把继续按钮当全量跨课清单。教师拒绝页一次返回未跳转是[遗留观察](../evidence/teacher-workspace-2026-12-12/live-3489/README.md)，需复现后再报现行缺陷。
3. [课程设置](../../../app/zhiban/local/course-administration.js) 已有 SET_POLICY、并发版本和责任教师门禁。真实读取与隔离保存分列，名称、任教和学期仍属机构维护。教师只读页不再作为全局缺陷。学生学号切换不意味着合并成绩。
4. [服务商历史真调用](../evidence/service-provider-final/closeout.json) 和旧 Office 转换存在。当前可用性需查部署服务，不能重建相同解析器。仿真已支持直流、RC；手填、服务端模拟和仪器测量证据不同。
5. [三包隔离回放](../evidence/pbl-three-package-3489/result.json) 已含自报、分级和自愿研究。教学班实开只认[启动快照](../evidence/real-course-research-pilot/launch.json)。已有 [正式首评策略](../zhiban-v2-attainment-autograde-local.md) 与简答建议须分开治理。没有检查真实启用班级，不能推测正在自动评分。

## 资产索引

A 9 · B 45 · C 8 · D 1 · E 0 · F 0 · G 1 · H 6。以下状态以“范围”列为限。入口以 /zhiban 为根，API 省略 /api/zhiban/，数据列为主表。JSON 另列前端文件、服务、依赖、复用判断和验收条件。证据路径含原工作区未跟踪材料，只供本地复核，不随对外材料打包。

### 教务与身份

|项与状态|服务对象与场景|入口 · API · 主表|范围及证据|
|---|---|---|---|
|F01 A 登录与空间|全员 · 换岗后进入正确空间，访客见登录表单|/zhiban · identity · sessions|只验访客及历史师生登录，不代登 本次 Playwright 访客 HTTP 200 与历史师生记录|
|F02 B 机构隔离与任教范围|系统、责任、辅导 · 区分课程责任关系与班级任教|/zhiban/relationships · management · role_grants|关系与有效授权须同时成立 [依据](../../../docs/v2/evidence/course-teacher-responsibility-local.json)|
|F03 C 机构与开户委派|系统、机构 · 建立机构、限制开户范围|/zhiban/platform · platform · delegations|有交付记录，逐机构撤权未复验 [依据](../../../docs/v2/evidence/zhiban-account-opening-3489-local.json)|
|F04 B 普通开户及首次设密|机构、成员 · 单户和批量入学，按来源交付|/zhiban/admin/onboarding · onboarding · requests|初密提醒与首设分流，历史批次证据 [依据](../../../docs/v2/evidence/zhiban-onboarding-batch-local.json)|
|F05 B 成员目录与个人资料|机构、学生 · 核对学号、联系信息和头像|/zhiban/profile · profile · profiles|合并资料入口，管理与本人字段分开 [依据](../../../docs/v2/evidence/zhiban-profile-journey-local.json)|
|F06 C 同人多学号及撤销|学生、机构 · 专科、本科或短训切换|/zhiban · profile · student_link_members|有绑定与注销结构，未在当前会话实切 仅代码和模式核对|
|F07 H 手机号验证与密码找回|师生 · 遗忘密码自助恢复|/zhiban · sms-recovery · sms_challenges|依赖真实短信和有效绑定，联系号码不等于验证 [依据](../../../docs/v2/zhiban-v2-sms-recovery.md)|
|F08 B 成员角色及管理交接|机构 · 邀请、接受、激活与职责转交|/zhiban/admin/members · identity · memberships|受邀和普通开户来源不同 [依据](../../../docs/v2/evidence/zhiban-membership-journey-local.json)|
|F09 C 学期、课程、教学班与任教|机构 · 开课、编班、改编号、指定教师|/zhiban/management · management · offerings|教学主数据归机构，页面证据非全部写入 [依据](../../../docs/v2/evidence/course-management-actions-local.json)|
|F10 B 行政班与班主任关系|机构、班主任 · 按工号维护同名教师关系|/zhiban/management · management · classes|导入已测，关系不产生跨课读取权 [依据](../../../docs/v2/evidence/admin-import-chain-local.json)|
|F11 B 三表导入与历史|机构 · 用户、行政班、课程注册依次导入|/zhiban/admin/import · imports · registration_class_mappings|固定映射已复用，仍需显式核对日期 [依据](../../../docs/v2/evidence/admin-import-chain-local.json)|
|F12 B 学生名单与转班|机构 · 增退选、转班和历史追溯|/zhiban/roster · roster · enrollments|分清当前在籍和历史窗口 [依据](../../../docs/v2/evidence/zhiban-trial-roster-uat-local.json)|
|F67 C 管理重置与全局状态|机构、系统 · 受限重置普通成员密码|/zhiban/directory · admin-password · credential_slots|机构与系统作用域不同，当前未复测 [依据](../../../docs/v2/zhiban-v2-tenant-password-reset-local.md)|
|F68 C 操作审计与变更回查|机构、系统 · 追查导入、教务或服务变动|/zhiban/management · management · audit_events|教务与服务日志不同来源 仅代码和模式核对|
|F69 B 多空间身份和登录标识|成员 · 区分成员身份与登录方式|/zhiban/login-identifiers · login-identifiers · names|兼容入口，不能据手机号合并履历 [依据](../../../docs/v2/evidence/zhiban-login-identifiers-local.json)|

### 学习与提交

|项与状态|服务对象与场景|入口 · API · 主表|范围及证据|
|---|---|---|---|
|F13 A 课程卡与继续作答|学生、教师 · 找课后进入未完文字稿或待批列表|/zhiban · workspace · attempts|真实列表读取，仅页内有效文字稿 [依据](../../../docs/v2/zhiban-student-experience-implementation-2026-12-12.md)|
|F14 A 章节安排与讲义阅读|学生 · 看到目标、产出、时长并逐节阅读|/zhiban · learning · outlines|双阅读入口已共用正文，不再报 JSON 旧缺陷 [依据](../../../docs/v2/zhiban-student-experience-implementation-2026-12-12.md)|
|F15 B 草稿、续写与版本回执|学生 · 手机保存，另一个会话继续提交|/zhiban · learning · submissions|真实回执已读，跨设备写在隔离班 [依据](../../../docs/v2/evidence/student-experience-2026-12-12/verification.txt)|
|F16 B 附件扫描与受控下载|师生 · 提交附证，教师核阅|/zhiban · learning · files|依赖扫描器，附件和教材分域 [依据](../../../docs/v2/evidence/zhiban-trusted-files-validation-local.json)|
|F17 B 先修、进度与完成证据|师生 · 判断能否进入及还缺什么|/zhiban/progress · progress · events|当前选课窗口和绑定版本，练习不算完成 [依据](../../../docs/v2/evidence/learning-rules/final-closeout.json)|
|F18 B 讨论与异步回复|师生 · 错峰提问、答复和治理|/zhiban · learning · posts|公开讨论不接收私人求助 [依据](../../../docs/v2/evidence/zhiban-discussion-journey-local.json)|
|F30 D 跨课工具及选课导航|师生 · 经全局成绩、支持等入口选班|/zhiban/global-support · workspace · offerings|只能选课，缺跨课事项排序 仅代码和模式核对|
|F66 C 重复的全局选课中转页|师生 · 从成绩或工具页再找同一门课|/zhiban/global-grades · workspace · offerings|仅评估冗余跳转，不废除成绩或直接链接 仅代码和模式核对|
|F70 B 微课下载与离线材料|学生、教师 · 下载允许的教材或导出静态版本|/zhiban/content · content · publications|不能离线确认提交，非全平台离线 [依据](../../../docs/v2/evidence/zhiban-published-export-local.json)|

### 课程生产

|项与状态|服务对象与场景|入口 · API · 主表|范围及证据|
|---|---|---|---|
|F19 A 章节草稿、预览与发布|责任教师 · 预览学生将看到的版本|/zhiban · learning · outlines|实课讲义与目录两种版号已核 [依据](../../../docs/v2/evidence/chapter-preparation/live-3489/result.json)|
|F20 B 替换单元与恢复目录|责任教师 · 修订后保留原作品依据|/zhiban · learning · outlines|受控恢复到草稿，不回滚学员状态 [依据](../../../docs/v2/zhiban-v2-p7-handoff.md)|
|F21 C 图文、PPTX与单场景采用|责任教师 · 混合课件选取场景进入原章|/zhiban/content · content · resources|多格式路径已有，当前复杂素材未逐种验 [依据](../../../docs/v2/zhiban-v2-chapter-authoring-plan.md)|
|F22 B 教学资料解析与版本|师生 · 上传教材、核对抽取、下载原件|/zhiban/content · materials · versions|普通格式已验证，外部能力另列 [依据](../../../docs/v2/evidence/zhiban-material-journey-local.json)|
|F23 H 旧 Office、OCR 与音视频解析|责任教师 · 导入遗留教材经转换和人工校对|/zhiban/native-services · authoring · owner_material|历史真调用，当前转换、扫描与供应商未重验 [依据](../../../docs/v2/evidence/legacy-office/closeout.json)|
|F24 A 章节 AI 起草到采用|责任教师 · 原章备课、核对、发布并返回|/zhiban/content · content · zhiban_lesson_runs|实课师生核读新版，其他模型不外推 [依据](../../../docs/v2/evidence/chapter-preparation/3489-delivery.md)|
|F25 B 原生备课编辑和资产|责任教师 · 编辑文档、上传素材、采用快照|/zhiban/native-workbench · authoring · zhiban_authoring_snapshots|工作区所有权不等于课程访问权 [依据](../../../docs/v2/evidence/zhiban-native-authoring-closeout.json)|
|F26 B 课件归档与恢复|责任教师 · 离线备份课件，恢复为独立副本|/zhiban/native-archive · authoring · document_stages|MAIC 设计与静态副本保真度不同 [依据](../../../docs/v2/evidence/zhiban-native-archive-closeout.json)|
|F27 C 个人模型与机构服务|教师、机构 · 配置、连接检查、用量和变更记录|/zhiban/admin/services · service-center · zhiban_service_events|个人备课与统一服务分域，未测当前全部提供商 [依据](../../../docs/v2/evidence/personal-model-services-local.json)|
|F28 H 图像、视频生成及语音|责任教师 · 生成辅助素材再人工采用|/zhiban/native-services · authoring · asset_entries|TTS、Seedance 等有历史真实证据，费用另核 [依据](../../../docs/v2/evidence/service-provider-final/closeout.json)|
|F29 B 课程 AI 策略与教师提示|责任教师、学生 · 设置导师、伙伴开关及师生提示|/zhiban/course-administration · tutor · policies|3489 已读，保存回读仅隔离，教务字段仍受限 本机 3489 教学设置验收记录 2026-12-12，未复制私有文件|

### 课堂实践

|项与状态|服务对象与场景|入口 · API · 主表|范围及证据|
|---|---|---|---|
|F31 B 课堂排期、派发与跟随|师生 · 限时参与或按发布版自主浏览|/zhiban · learning · dispatches|有改期和历史，同步不能成为唯一途径 [依据](../../../docs/v2/evidence/zhiban-classroom-schedule-journey-local.json)|
|F32 B 固定课件播放与交互网页|师生 · 运行幻灯、受限 HTML 练习|/zhiban/native-published · content · publications|页面消息不等同完成 [依据](../../../docs/v2/evidence/zhiban-interactive-local.json)|
|F33 B AI 课堂、白板和角色讨论|师生 · 固定教材内问答与讨论|/zhiban/native-classroom · classroom-ai · zhiban_classroom_ai_policy|真实模型历史，受课程开关约束 [依据](../../../docs/v2/evidence/zhiban-native-ai-classroom-closeout.json)|
|F34 H 课堂语音及视觉|师生 · 口述或看图解释|/zhiban/native-classroom · classroom-ai · zhiban_live_events|浏览器授权、带宽与模型依赖 [依据](../../../docs/v2/evidence/classroom-voice-vision/closeout.json)|
|F35 B 教师控制共享与视频导出|师生 · 共享位置、板书或课后回看|/zhiban/native-classroom · classroom-ai · zhiban_live_classroom|共享公开状态，长课容量未证 [依据](../../../docs/v2/zhiban-v2-course-video-sharing-local.md)|
|F36 B 教案、实验与报告|师生 · 无设备条件下记录过程与结论|/zhiban/flow · flow · reports|手填记录明确来源 [依据](../../../docs/v2/evidence/flow/closeout.json)|
|F37 B 固定模型仿真|师生 · 用直流或 RC 模型验证预测|/zhiban/flow · flow · simulation_runs|只有受限模型，不宣称仪器事实 [依据](../../../docs/v2/evidence/simulation/closeout.json)|
|F38 B 课堂成果、共享小结|师生 · Quiz 或 PBL 证据回到正式提交|/zhiban/course-results · course-results · zhiban_course_result_proofs|教师选择共享，结果与正式评价分离 [依据](../../../docs/v2/evidence/zhiban-course-results-closeout.json)|

### 评价与成果

|项与状态|服务对象与场景|入口 · API · 主表|范围及证据|
|---|---|---|---|
|F39 B 测验、练习及复用|师生 · 客观练习、简答与同班复制|/zhiban · learning · quiz_versions|测验复制已有，不代表跨班同步 [依据](../../../docs/v2/evidence/quiz-reuse/final-closeout.json)|
|F40 B 待批、人工评分和反馈重交|辅导、学生 · 对照提交版与反馈改进作品|/zhiban/grading · assessment · publications|实班队列已读，写反馈与重交为隔离验证 [依据](../../../docs/v2/evidence/teacher-grade-review/journey.log)|
|F41 A 成绩簿与明细导出|教师 · 核对提交及公开成绩|/zhiban/grading · assessment · grades|A 限成绩簿读取，导出另有隔离证据 [依据](../../../docs/v2/evidence/teacher-workspace-2026-12-12/live-3489/README.md)|
|F42 B 总评、申诉与更正|师生 · 按固定规则复核结果|/zhiban/grading · assessment · publications|总评独立于单项和本地计划 [依据](../../../docs/v2/evidence/final-grades/final-closeout.json)|
|F43 B 简答 AI 评分建议|教师 · 批改前按题审阅建议|/zhiban/grading · assessment · quiz_submission_answers|教师决定是否采用 [依据](../../../docs/v2/evidence/quiz-ai-advice/final-closeout.json)|
|F44 B 受限 AI 正式首评|教师、学生 · 活动策略触发独立 worker|/zhiban/auto-grading · autograde · jobs|能写正式结果，须独立审查运行政策和申诉 [依据](../../../docs/v2/evidence/attainment/closeout.json)|
|F45 B 校内证书与跨班学分|学生、机构、教师 · 签发、复核及撤销内部成果|/zhiban/attainment · attainment · credits|已有内部等价认定，不等于外部资历 [依据](../../../docs/v2/evidence/attainment/closeout.json)|

### 分析与支持

|项与状态|服务对象与场景|入口 · API · 主表|范围及证据|
|---|---|---|---|
|F46 A 课程分析与目标复盘|教师 · 查看作品、比较补讲前后并回编排|/zhiban/analytics · analytics · submissions|A 限真实入口和空态，未证补讲效果 [依据](../../../docs/v2/evidence/teacher-workspace-2026-12-12/live-3489/README.md)|
|F47 B 待跟进名单与人工结案|辅导教师 · 核实具体事实后记录联系|/zhiban/analytics · analytics · cases|班内已有，研究资料与案件分开 [依据](../../../docs/v2/evidence/zhiban-followup-cases-local.json)|
|F48 B 站内提醒与确认|师生 · 教师逐人提醒，学生确认|/zhiban/reminders · reminders · deliveries|单条非批量，确认不等于完成 [依据](../../../docs/v2/evidence/teacher-grade-review/journey.log)|
|F49 B 巩固任务与补救效果回看|师生 · 约定下一步、学生回报和复核|/zhiban/remediation · remediation · plans|不覆盖原截止或次数 [依据](../../../docs/v2/evidence/zhiban-remediation-local.json)|
|F50 B 可解释规则与私有审阅|教师 · 核对信号后决定是否介入|/zhiban/risk · risk · reviews|规则有来源，不能推断心理状态 [依据](../../../docs/v2/evidence/zhiban-risk-local.json)|
|F51 B 概念错误与解释修订|师生 · 依据具体答题纠正理解|/zhiban/concepts · concept · corrections|教师判断非全自动错题库 [依据](../../../docs/v2/evidence/zhiban-concept-local.json)|
|F52 B 学习观察及本人纠错|师生 · 用可见事实说明学习变化|/zhiban/learning-profile · learner · observations|保留受限证据，避免多套画像 [依据](../../../docs/v2/evidence/zhiban-learner-local.json)|
|F53 B 六维描述与 EMA 复核|教师、学生 · 复核固定证据生成的描述|/zhiban/ema · ema · reviews|与观察共用来源，不产生能力分 [依据](../../../docs/v2/evidence/ema/closeout.json)|

### 智能辅导

|项与状态|服务对象与场景|入口 · API · 主表|范围及证据|
|---|---|---|---|
|F54 B 课程导师与来源工具|学生 · 带指定教材进行问答|/zhiban/tutor · tutor · turns|只读、检索与看图工具已有，未证稳定分层 [依据](../../../docs/v2/evidence/zhiban-tutor-local.json)|
|F55 B 私人 AI 学习伙伴|学生 · 低压力整理问题再询问|/zhiban/tutor · tutor · sessions|与导师共入口，保持会话隔离 [依据](../../../docs/v2/evidence/zhiban-peer-local.json)|

### 项目与研究

|项与状态|服务对象与场景|入口 · API · 主表|范围及证据|
|---|---|---|---|
|F56 B 原生自主项目与情境演练|学生 · 导师指导、模拟与任务评价|/zhiban/native-classroom · classroom-ai · zhiban_published_pbl_state|历史课程桥 v2，区别于 v3 整体接入 [依据](../../../docs/v2/evidence/zhiban-native-pbl-closeout.json)|
|F57 A 小组项目、固定版与分组|师生 · 发布真实工作情境项目并组队|/zhiban/pbl · pbl · groups|实课只证开通和分组 [依据](../../../docs/v2/evidence/real-course-research-pilot/launch.json)|
|F58 B 共同编辑、确认及公开评价|师生 · 错峰修订后共同提交|/zhiban/pbl · pbl · confirmations|全员确认存在等待风险 [依据](../../../docs/v2/evidence/pbl/closeout.json)|
|F59 B 个人困难自报与教师回应|师生 · 分组内单独求助和复核作品|/zhiban/pbl · pbl · events|组员不可见，支持可跳过 [依据](../../../docs/v2/evidence/pbl-learning-support/result.json)|
|F60 B 变化时间线及三级支持|师生 · 伙伴、导师、教师接管和退出|/zhiban/pbl · pbl · events|默认关闭，证据含准备问题非自动回答 [依据](../../../docs/v2/evidence/pbl-resilience-routing/result.json)|
|F61 B 自愿研究、前后测及撤回|参与者、教师 · 本人确认与退出，按轮次分析|/zhiban/research · pbl · events|计算为合成数据，实际仅邀请有证据 [依据](../../../docs/v2/evidence/pbl-study-evaluation/result.json)|
|F62 H 真实研究效果与量表适用性|研究参与者 · 小样本解释恢复与作品变化|/zhiban/pbl · pbl · events|未见有效性或真实配对结果 [依据](../../../docs/v2/zhiban-v2-real-course-research-pilot.md)|
|F63 G PBL v3 导师讲解板与恢复|学生、教师 · 跨里程碑继续练习|/zhiban/native-classroom · classroom-ai · pbl_v3_studies|原生有，课程桥仍见 v2 路径 [依据](../../../lib/pbl/v3/README.md)|

### 运维

|项与状态|服务对象与场景|入口 · API · 主表|范围及证据|
|---|---|---|---|
|F64 A 安装、三库备份与恢复|运维 · 升级后可回滚、核对凭据|运维 CLI · 运维命令 · openmaic_schema_migrations|A 限本地切换，恢复在副本，非云签收 [依据](../../../docs/v2/evidence/openmaic-160-local-cutover.json)|
|F65 H 云端部署与校方外部接入|运维、机构 · 跨主机运行与恢复|运维 CLI · 运维命令 · tenants|工具文档已有，未见目标机验收 [依据](../../../docs/v2/zhiban-v2-aliyun-rds-deployment.md)|

## 旧矩阵映射与剩余盲区

编号沿用旧 36 项，右列以 F 开头。01–03 → F01–08、67、69。04–06 → F13、30、40、66、68。07–11 → F09–12。12–16 → F14、19–26、31–38、56–58、63。17–19 → F15–17、38–44。20–26 → F40–45、49–53。27–30 → F24、28、33–37、54–56。31–35 → F05、11、13、15–16、46–50。36 原机电竞赛专用站点不纳入通用内核，教学案例可用 F36–37。F59–62 单列近期研究能力。原 P7 环境与回退靠 F64–65。

未验证外部成绩对接、目标云机恢复、实际接短信、弱网丢包、多班峰值、真实教师净工时、研究参与进展与效果。外部平台日志和私聊未读取。为确认可用性，优先在隔离多班数据做撤权、跨页与过期验证，再征集自愿使用者，不应直接向真实班级发送通知。

## 代表入口之外的覆盖核对

[机器清单](feature-inventory.json) 的 pageCoverage 和 apiCoverage 给出全映射，含入口守卫与选择页。这是宿主注册视图，不是逐页运行证明。部分角色深链在路由适配后才进入同一个宿主页。前端入口仅代表起点，不能拿来绕过服务授权。

|入口|实际用途|资产|
|---|---|---|
|native-review|采用前审阅原生资源与课程版本|F24、F25|
|global-tools|选课后进入获准工具|F30、F66|
|global-authoring|从全局进入目标班的备课工作区|F24、F30|
|support-hub|选定课程后访问观察或支持|F30、F47、F52|
|admin-entry|管理入口与空间状态处理|F03、F09|
|join|成员接受邀请|F08|
|admin/import/classes|行政班档案导入|F10、F11|
|admin/import/students|学生与成员导入起点|F04、F11|
|admin/import/registrations|课程注册与固定映射|F11、F12|
|activate-account|首次设密兼容流程|F04|
|pbl-entry|选课进入项目|F30、F57|
|course-administration|任教名单、成员详情及设置，名单读 Workspace，策略写 Tutor|F29、F02、F09|
|directory|修改机构内成员资料及凭证入口|F67、F05、F06|
|platform|系统侧机构、账号与受限重置|F03、F67|

补充区分：机构管理表单访问 Management、Academic 与 Account Opening 等不同接口，不能把资料编辑权视为开户权。目录查询由 Directory 限制字段，任教名单按当前课程范围读取。原生视频任务另见 [authoring/video.ts](../../../lib/zhiban/infrastructure/authoring/video.ts) 和备课库 zhiban_course_video_jobs。原生教材抽取见 [media/service.ts](../../../lib/zhiban/infrastructure/authoring/media/service.ts)。成绩簿导出有[隔离证据](../evidence/zhiban-gradebook-export-local.json)，不等同正式成绩同步。

## 报告自检

离线总览通过 Playwright 打开，375、768、1366、1440、1920 宽度下入口和详情没有页面横向溢出。核对了旅程切换、翻页、状态筛选、名称定位、清空与键盘关闭。自检只涉及报告，不能替代产品端多角色写入验收。
