# R1–R6 完成度复核 · 2026-12-13

**未全部完成。** R6 的 15 项达到各自限定技术 MVP。依据原始范围，不能据此认定六阶段全功能、正式运行或教学成效均已完成。建议先核定影响导航、任务和教师待办的缺口，再决定 R7 冻结范围。

根据[架构](06-PRODUCT-ARCHITECTURE.md)、[原始清单](07-FUNCTIONAL-BACKLOG.md)、[路线图](10-ROADMAP.md)、[进度](DEVELOPMENT-TRACKER.md)和[资产](feature-inventory.json)核对。共 136 项，F66 属 R7，不计入本表。对 135 项逐行核对编号、阶段、增量范围、验证状态、所列源码路径和验收文件引用。抽查关键业务逻辑，不把文件存在视为功能通过。保留原分级，未改原账。

|阶段|共计|限定 MVP|部分|未启增量|阻塞|暂缓|
|---|---:|---:|---:|---:|---:|---:|
|R1|27|4|8|13|0|2|
|R2|36|5|6|20|3|2|
|R3|18|4|5|6|1|2|
|R4|22|4|8|9|0|1|
|R5|17|6|3|6|1|1|
|R6|15|15|0|0|0|0|
|合计|135|38|30|54|5|8|

**计数解释**　54 项未启增量中，原基线 A 5 项、B 33 项、C 5 项、D 9 项、F 2 项。不能据此计算“缺 54 项”或全站完成率。30 项部分实现中 29 项有子项集成验收，N1 未验。原状态以 [A–H 定义](01-CURRENT-STATE-AUDIT.md) 为准。表中“集成”只覆盖已列的子项。

**部署证据**　增量字段统一写未部署，与 [12 月 12 日交付记录](evidence/3489-stable-20261212.md)的部分已发布范围不一致。历史版本 4fcf9317 包含学习中心、计划、管家、私密支持、模板和文字知识问答等限定能力。本轮没有连接 3489，不能推定当前版本，也不能将之后的代码计为已部署。

## 需要优先判断的差额

1. R1 任务查询只合并[文字和测验](../../../lib/zhiban/infrastructure/workspace/postgres/transaction.ts#L355)。先明确讲义、项目、实验的到期和回跳规则，再处理跨设备阅读位置、首次使用与问题反馈。低带宽文字已有 F70。
2. R2 [模板复用](evidence/teaching-assets.md)与跨班待评已有。优先核验提醒预览、去重、重交后取消、跟进返回。T2、T3 保持现有授权。复杂媒体、题库和量规不能按文字模板推定完成。
3. R3 [目标诊断](evidence/goal-practice.md)为限定练习，需核对长期薄弱点证据、跨活动分层提示和学习规划的联动。不自动生成个人能力结论。
4. R4 [协作证据](evidence/project-cooperation.md)主要来自模拟项目。核对第二门课程的错时协作、换题与贡献证据，保留本人确认。
5. R5 [分级恢复](evidence/recovery.md)可复用。未证明真实干预效果，研究授权、样本及正式量表不能用开发测试代替。
6. R6 [前九项与基线](evidence/collection.md)及[六项联验](evidence/r6-final.md)已覆盖技术 MVP。正式英语口径、签发及抵扣审批、跨学号访问、复杂媒体不在通过范围内。

**本次复验**　当前工作区运行 `node_modules/.bin/vitest run tests/zhiban/{workspace,tutor,pbl} --maxWorkers=2 --reporter=dot`，13 个文件、60 项通过。PG、浏览器、模型与部署均沿用历史证据，未重放 135 条端到端旅程。建议先补影响主流程的能力与缺证旅程，暂缓或受制度约束的项目单独管理。

## 逐项对照

每项列首个映射页面、服务及可用的验收引用。路径可能指向复用基础，脚本链接仅说明可复验。末列优先采用较新交叉证据，其余沿用原有边界或基线。

### R1

|编号与功能|原 MVP 目标|基线|增量与验证|定位|边界或核查意见|
|---|---|---|---|---|---|
|F01 登录与空间|只验访客及历史师生登录，不代登|A|未启增量 · 未验|[端](../../../app/zhiban/local/client.js) [服务](../../../lib/zhiban/infrastructure/identity/http/adapter.ts)|只验访客及历史师生登录，不代登|
|F02 机构隔离与任教范围|关系与有效授权须同时成立|B|未启增量 · 未验|[端](../../../app/zhiban/local/relationships.js) [服务](../../../lib/zhiban/infrastructure/teaching/postgres/relationships.ts)|关系与有效授权须同时成立|
|F03 机构与开户委派|有交付记录，逐机构撤权未复验|C|未启增量 · 未验|[端](../../../app/zhiban/local/platform.js) [服务](../../../lib/zhiban/infrastructure/account-opening/service.ts)|有交付记录，逐机构撤权未复验|
|F04 普通开户及首次设密|初密提醒与首设分流，历史批次证据|B|未启增量 · 未验|[端](../../../app/zhiban/local/onboarding.js) [服务](../../../lib/zhiban/infrastructure/onboarding/postgres/transaction.ts)|初密提醒与首设分流，历史批次证据|
|F05 成员目录与个人资料|合并资料入口，管理与本人字段分开|B|未启增量 · 未验|[端](../../../app/zhiban/local/profile.js) [服务](../../../lib/zhiban/infrastructure/profile/postgres/transaction.ts)|合并资料入口，管理与本人字段分开|
|F06 同人多学号及撤销|有绑定与注销结构，未在当前会话实切|C|部分 · 集成|[端](../../../app/zhiban/local/client.js) [服务](../../../lib/zhiban/infrastructure/profile/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|关联视图只读，不能代另一学号作答|
|F07 手机号验证与密码找回|依赖真实短信和有效绑定，联系号码不等于验证|H|暂缓 · 未验|[端](../../../app/zhiban/local/sms-recovery.js) [服务](../../../lib/zhiban/infrastructure/identity/http/adapter.ts)|外部服务或适配。依赖真实短信和有效绑定，联系号码不等于验证|
|F08 成员角色及管理交接|受邀和普通开户来源不同|B|未启增量 · 未验|[端](../../../app/zhiban/local/membership.js) [服务](../../../lib/zhiban/infrastructure/identity/http/adapter.ts)|受邀和普通开户来源不同|
|F13 课程卡与继续作答|真实列表读取，仅页内有效文字稿|A|部分 · 集成|[端](../../../app/zhiban/local/workspace.js) [服务](../../../lib/zhiban/infrastructure/workspace/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|旧行的“未合并测验”已过时。L1 已含在线测验。讲义、项目和实验仍按课进入。|
|F14 章节安排与讲义阅读|双阅读入口已共用正文，不再报 JSON 旧缺陷|A|未启增量 · 未验|[端](../../../app/zhiban/local/curriculum.js) [服务](../../../lib/zhiban/infrastructure/curriculum/postgres/transaction.ts)|双阅读入口已共用正文，不再报 JSON 旧缺陷|
|F15 草稿、续写与版本回执|真实回执已读，跨设备写在隔离班|B|部分 · 集成|[端](../../../app/zhiban/local/learning.js) [服务](../../../lib/zhiban/infrastructure/learning/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|无全活动播放和阅读定位，旧作与新要求仍须人工核对|
|F16 附件扫描与受控下载|依赖扫描器，附件和教材分域|B|未启增量 · 未验|[端](../../../app/zhiban/local/learning.js) [服务](../../../lib/zhiban/infrastructure/learning-files/postgres)|依赖扫描器，附件和教材分域|
|F17 先修、进度与完成证据|当前选课窗口和绑定版本，练习不算完成|B|未启增量 · 未验|[端](../../../app/zhiban/local/progress.js) [服务](../../../lib/zhiban/infrastructure/progress/postgres/transaction.ts)|当前选课窗口和绑定版本，练习不算完成|
|F48 站内提醒与确认|单条非批量，确认不等于完成|B|未启增量 · 未验|[端](../../../app/zhiban/local/reminders.js) [服务](../../../lib/zhiban/infrastructure/reminder/postgres/transaction.ts)|单条非批量，确认不等于完成|
|F69 多空间身份和登录标识|兼容入口，不能据手机号合并履历|B|未启增量 · 未验|[端](../../../app/zhiban/local/login-identifiers.js) [服务](../../../lib/zhiban/infrastructure/login-identifiers/service.ts)|兼容入口，不能据手机号合并履历|
|L1 跨课程统一学习任务|汇总有效班当前版本任务|D|部分 · 集成|[端](../../../app/zhiban/local/workspace.js) [服务](../../../lib/zhiban/infrastructure/workspace/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|讲义与课件、项目、课堂、实验记录、巩固为按课查阅，未参与跨课排序和排程；未覆盖的来源需逐域复验。|
|L2 今日学习计划|本人选择今天要做的事|D|限定 MVP · 集成|[端](../../../app/zhiban/local/workspace.js) [服务](../../../lib/zhiban/infrastructure/workspace/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|无跨任务时间占用日历，未做真实使用观察|
|L3 个性化每周学习计划|自选空闲时段排一周|F|限定 MVP · 集成|[端](../../../app/zhiban/local/curriculum.js) [服务](../../../lib/zhiban/infrastructure/curriculum/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|没有循环班次与周总预算上限|
|L4 学习计划动态调整|未完成项确认后再排|F|限定 MVP · 集成|[端](../../../app/zhiban/local/learning.js) [服务](../../../lib/zhiban/infrastructure/learning/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|不自动顺延，正式到期或受限不能续写|
|L5 跨设备断点续学|恢复固定版文字作答|D|部分 · 集成|[端](../../../app/zhiban/local/workspace.js) [服务](../../../lib/zhiban/infrastructure/workspace/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|无全活动播放和阅读定位，旧作与新要求仍须人工核对|
|L6 碎片化学习|按可用时长筛章节|D|部分 · 集成|[端](../../../app/zhiban/local/curriculum.js) [服务](../../../lib/zhiban/infrastructure/curriculum/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|N5 已提供短单元，尚无全部活动的可信时长估算。|
|L7 低带宽学习|文字替代大文件|D|未启增量 · 未验|[端](../../../app/zhiban/local/curriculum.js) [服务](../../../lib/zhiban/infrastructure/curriculum/postgres/transaction.ts)|F70 已补授权文字、静态离线阅读，不含断网写入。|
|L8 学习中断恢复|找回可继续的未交稿|D|部分 · 集成|[端](../../../app/zhiban/local/workspace.js) [服务](../../../lib/zhiban/infrastructure/workspace/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|文字作答已验；播放器时间、阅读锚点与其他活动续学另验|
|L9 个别延期、补学及替代任务|教师确认一次例外|D|暂缓 · 未验|[端](../../../app/zhiban/local/progress.js) [服务](../../../lib/zhiban/infrastructure/progress/postgres/transaction.ts)|制度或授权审查。有巩固任务，未见个别豁免合同；先走人工制度|
|S6 学生自主求助|只交给有权教师|D|限定 MVP · 集成|[端](../../../app/zhiban/local/discussion.js) [服务](../../../lib/zhiban/infrastructure/discussion/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-activity-support.ts)|仅任教团队可见，尚未指定单个教师，未开放已发撤回|
|N1 新生学习适应助手|走一次选任务、存稿、查回执|D|部分 · 未验|[端](../../../app/zhiban/local/workspace.js) [服务](../../../lib/zhiban/infrastructure/workspace/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|未做分步引导、使用者观察与再次进入提示|
|N7 平台首次使用与反馈|自愿反馈卡在哪一步并人工归类|F|未启增量 · 未验|[端](../../../app/zhiban/local/workspace.js) [服务](../../../lib/zhiban/infrastructure/workspace/postgres/transaction.ts)|未找到使用障碍反馈、归类、处理回访的专门闭环。|

### R2

|编号与功能|原 MVP 目标|基线|增量与验证|定位|边界或核查意见|
|---|---|---|---|---|---|
|F09 学期、课程、教学班与任教|教学主数据归机构，页面证据非全部写入|C|未启增量 · 未验|[端](../../../app/zhiban/local/management.js) [服务](../../../lib/zhiban/infrastructure/management/postgres/transaction.ts)|教学主数据归机构，页面证据非全部写入|
|F10 行政班与班主任关系|导入已测，关系不产生跨课读取权|B|未启增量 · 未验|[端](../../../app/zhiban/local/management.js) [服务](../../../lib/zhiban/infrastructure/management/postgres/transaction.ts)|导入已测，关系不产生跨课读取权|
|F11 三表导入与历史|固定映射已复用，仍需显式核对日期|B|未启增量 · 未验|[端](../../../app/zhiban/local/imports.js) [服务](../../../lib/zhiban/infrastructure/imports/postgres/transaction.ts)|固定映射已复用，仍需显式核对日期|
|F12 学生名单与转班|分清当前在籍和历史窗口|B|未启增量 · 未验|[端](../../../app/zhiban/local/roster.js) [服务](../../../lib/zhiban/infrastructure/academic/http.ts)|分清当前在籍和历史窗口|
|F19 章节草稿、预览与发布|实课讲义与目录两种版号已核|A|限定 MVP · 集成|[端](../../../app/zhiban/local/curriculum.js) [服务](../../../lib/zhiban/infrastructure/curriculum/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-asset-templates.ts)|跨学期全目录验收到草稿，不包含整课运行配置|
|F20 替换单元与恢复目录|受控恢复到草稿，不回滚学员状态|B|未启增量 · 未验|[端](../../../app/zhiban/local/curriculum.js) [服务](../../../lib/zhiban/infrastructure/curriculum/postgres/transaction.ts)|受控恢复到草稿，不回滚学员状态|
|F21 图文、PPTX与单场景采用|多格式路径已有，当前复杂素材未逐种验|C|部分 · 集成|[端](../../../app/zhiban/local/content-client.tsx) [服务](../../../lib/zhiban/infrastructure/content/service.ts) [证据](../../../scripts/zhiban-local/verify-asset-templates.ts)|未逐项覆盖复杂 PPTX 媒体、互动网页或单场景重选|
|F22 教学资料解析与版本|普通格式已验证，外部能力另列|B|限定 MVP · 集成|[端](../../../app/zhiban/local/material-client.tsx) [服务](../../../lib/zhiban/infrastructure/material/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-asset-templates.ts)|实测 Markdown，未逐格式验收|
|F23 旧 Office、OCR 与音视频解析|历史真调用，当前转换、扫描与供应商未重验|H|阻塞 · 未验|[端](../../../app/zhiban/local/native-services.tsx) [服务](../../../lib/zhiban/infrastructure/authoring/http.ts)|外部服务或适配。历史真调用，当前转换、扫描与供应商未重验|
|F24 章节 AI 起草到采用|实课师生核读新版，其他模型不外推|A|限定 MVP · 集成|[端](../../../app/zhiban/local/lesson.js) [服务](../../../lib/zhiban/infrastructure/lesson/service.ts) [证据](../../../scripts/zhiban-local/verify-asset-templates.ts)|设计候选短时保留，确认方案随原生任务保存。未验证复杂媒体生成、自动化 PBL 与实验、教学成效。|
|F25 原生备课编辑和资产|工作区所有权不等于课程访问权|B|未启增量 · 未验|[端](../../../app/zhiban/local/native-workbench.tsx) [服务](../../../lib/zhiban/infrastructure/authoring/http.ts)|工作区所有权不等于课程访问权|
|F26 课件归档与恢复|MAIC 设计与静态副本保真度不同|B|未启增量 · 未验|[端](../../../app/zhiban/local/native-archive.tsx) [服务](../../../lib/zhiban/infrastructure/authoring/http.ts)|MAIC 设计与静态副本保真度不同|
|F29 课程 AI 策略与教师提示|3489 已读，保存回读仅隔离，教务字段仍受限|B|未启增量 · 未验|[端](../../../app/zhiban/local/course-administration.js) [服务](../../../lib/zhiban/infrastructure/tutor/postgres/transaction.ts)|3489 已读，保存回读仅隔离，教务字段仍受限|
|F30 跨课工具及选课导航|只能选课，缺跨课事项排序|D|未启增量 · 未验|[端](../../../app/zhiban/local/global-support.js) [服务](../../../lib/zhiban/infrastructure/workspace/postgres/transaction.ts)|跨课事项已由 L1、T1 部分承接，原工具导航保留。|
|F39 测验、练习及复用|测验复制已有，不代表跨班同步|B|部分 · 集成|[端](../../../app/zhiban/local/quiz-client.tsx) [服务](../../../lib/zhiban/infrastructure/quiz/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-asset-templates.ts)|未验证计分测验及整套题库复用|
|F40 待批、人工评分和反馈重交|实班队列已读，写反馈与重交为隔离验证|B|部分 · 集成|[端](../../../app/zhiban/local/grading.js) [服务](../../../lib/zhiban/infrastructure/assessment/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|待评与重交已有，模板复用参见 T7。跨课个人学情仍需独立授权。|
|F41 成绩簿与明细导出|A 限成绩簿读取，导出另有隔离证据|A|未启增量 · 未验|[端](../../../app/zhiban/local/gradebook.js) [服务](../../../lib/zhiban/infrastructure/assessment/postgres/transaction.ts)|A 限成绩簿读取，导出另有隔离证据|
|F42 总评、申诉与更正|总评独立于单项和本地计划|B|未启增量 · 未验|[端](../../../app/zhiban/local/final-grades.js) [服务](../../../lib/zhiban/infrastructure/finalgrade/postgres/transaction.ts)|总评独立于单项和本地计划|
|F43 简答 AI 评分建议|教师决定是否采用|B|未启增量 · 未验|[端](../../../app/zhiban/local/quiz-client.tsx) [服务](../../../lib/zhiban/infrastructure/quiz/postgres/transaction.ts)|教师决定是否采用|
|F44 受限 AI 正式首评|能写正式结果，须独立审查运行政策和申诉|B|暂缓 · 未验|[端](../../../app/zhiban/local/auto-grading.js) [服务](../../../lib/zhiban/infrastructure/autograde/postgres/transaction.ts)|制度或授权审查。能写正式结果，须独立审查运行政策和申诉|
|F46 课程分析与目标复盘|A 限真实入口和空态，未证补讲效果|A|未启增量 · 未验|[端](../../../app/zhiban/local/analytics.js) [服务](../../../lib/zhiban/infrastructure/analytics/postgres/transaction.ts)|A 限真实入口和空态，未证补讲效果|
|F47 待跟进名单与人工结案|班内已有，研究资料与案件分开|B|部分 · 集成|[端](../../../app/zhiban/local/analytics.js) [服务](../../../lib/zhiban/infrastructure/followup/postgres) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|没有跨班个体跟进汇总，提醒与结案仍走班内原流程|
|F64 安装、三库备份与恢复|A 限本地切换，恢复在副本，非云签收|A|未启增量 · 未验|[服务](../../../lib/zhiban/infrastructure/production/http.ts)|A 限本地切换，恢复在副本，非云签收|
|F65 云端部署与校方外部接入|工具文档已有，未见目标机验收|H|暂缓 · 未验|[服务](../../../lib/zhiban/infrastructure/production/http.ts)|制度或授权审查。工具文档已有，未见目标机验收|
|F67 管理重置与全局状态|机构与系统作用域不同，当前未复测|C|未启增量 · 未验|[端](../../../app/zhiban/local/profile.js) [服务](../../../lib/zhiban/infrastructure/identity/http/adapter.ts)|机构与系统作用域不同，当前未复测|
|F68 操作审计与变更回查|教务与服务日志不同来源|C|未启增量 · 未验|[端](../../../app/zhiban/local/management.js) [服务](../../../lib/zhiban/infrastructure/management/postgres/transaction.ts)|教务与服务日志不同来源|
|S7 教师跟进|记录一次人工跟进|B|限定 MVP · 集成|[端](../../../app/zhiban/local/analytics.js) [服务](../../../lib/zhiban/infrastructure/followup/postgres) [证据](../../../scripts/zhiban-local/verify-activity-support.ts)|保留原跟进和补学入口，未自动创建提醒或风险案件|
|T1 跨课程教学待办|按班聚合需批数量|D|部分 · 集成|[端](../../../app/zhiban/local/global-support.js) [服务](../../../lib/zhiban/infrastructure/workspace/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-activity-support.ts)|仅限有权教学班，未提供班主任视图|
|T2 跨课程学生学情汇总|先看单门任教范围|D|阻塞 · 未验|[端](../../../app/zhiban/local/analytics.js) [服务](../../../lib/zhiban/infrastructure/analytics/postgres/transaction.ts)|跨课个体汇总需明确授权主体和字段清单|
|T3 班主任学习支持工作台|仅已授权的联系事项|F|阻塞 · 本地|[端](../../../app/zhiban/local/management.js) [服务](../../../lib/zhiban/infrastructure/management/postgres/transaction.ts) [证据](../../../tests/zhiban/workspace/planning.test.ts)|仅有权限方案，未开放班主任跨课程读权，不能当作普通开发漏项。|
|T4 精准跟进名单|显示已确认的待跟进事项|B|部分 · 集成|[端](../../../app/zhiban/local/analytics.js) [服务](../../../lib/zhiban/infrastructure/followup/postgres) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|没有跨班个体跟进汇总，提醒与结案仍走班内原流程|
|T5 批量提醒与人工审核|先预览再逐条确认|D|未启增量 · 未验|[端](../../../app/zhiban/local/reminders.js) [服务](../../../lib/zhiban/infrastructure/reminder/postgres/transaction.ts)|已有单发，未核实批前预览、去重、发送前逐人复核的全流程。|
|T6 AI 辅助教学反馈|一份反馈供教师修改|D|未启增量 · 未验|[端](../../../app/zhiban/local/grading.js) [服务](../../../lib/zhiban/infrastructure/assessment/postgres/transaction.ts)|简答建议已有，优先可编辑下一步提示|
|T7 跨班资源复用|授权复制到目标草稿|D|限定 MVP · 集成|[端](../../../app/zhiban/local/content-client.tsx) [服务](../../../lib/zhiban/infrastructure/content/service.ts) [证据](../../../scripts/zhiban-local/verify-asset-templates.ts)|无机构级分享授权，未覆盖目录外项目、实验、题库和独立量规|
|T8 教学质量分析|按目标核查一轮补讲|D|未启增量 · 未验|[端](../../../app/zhiban/local/analytics.js) [服务](../../../lib/zhiban/infrastructure/analytics/postgres/transaction.ts)|已有目标复盘，缺替代解释与负担对照|
|T9 教师工作负担评估|手工记录同类任务耗时|F|未启增量 · 未验|[端](../../../app/zhiban/local/grading.js) [服务](../../../lib/zhiban/infrastructure/assessment/postgres/transaction.ts)|未找到独立工时评估闭环。可在试点中匿名抽样。|

### R3

|编号与功能|原 MVP 目标|基线|增量与验证|定位|边界或核查意见|
|---|---|---|---|---|---|
|F27 个人模型与机构服务|个人备课与统一服务分域，未测当前全部提供商|C|未启增量 · 未验|[端](../../../app/zhiban/local/admin-services.tsx) [服务](../../../lib/zhiban/infrastructure/service-center/service.ts)|个人备课与统一服务分域，未测当前全部提供商|
|F28 图像、视频生成及语音|TTS、Seedance 等有历史真实证据，费用另核|H|阻塞 · 未验|[端](../../../app/zhiban/local/native-services.tsx) [服务](../../../lib/zhiban/infrastructure/authoring/http.ts)|外部服务或适配。TTS、Seedance 等有历史真实证据，费用另核|
|F33 AI 课堂、白板和角色讨论|真实模型历史，受课程开关约束|B|未启增量 · 未验|[端](../../../app/zhiban/local/native-classroom.tsx) [服务](../../../lib/zhiban/infrastructure/classroom-ai/service.ts)|真实模型历史，受课程开关约束|
|F34 课堂语音及视觉|浏览器授权、带宽与模型依赖|H|暂缓 · 未验|[端](../../../app/zhiban/local/native-classroom.tsx) [服务](../../../lib/zhiban/infrastructure/classroom-ai/service.ts)|外部服务或适配。浏览器授权、带宽与模型依赖|
|F54 课程导师与来源工具|只读、检索与看图工具已有，未证稳定分层|B|部分 · 集成|[端](../../../app/zhiban/local/tutor.js) [服务](../../../lib/zhiban/infrastructure/tutor/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-knowledge.ts)|不支持图表推理，未逐类验证所有讲解方式|
|F55 私人 AI 学习伙伴|与导师共入口，保持会话隔离|B|未启增量 · 未验|[端](../../../app/zhiban/local/tutor.js) [服务](../../../lib/zhiban/infrastructure/tutor/postgres/transaction.ts)|与导师共入口，保持会话隔离|
|A1 AI 个人学习管家|查询事实并解释首选|F|部分 · 集成|[端](../../../app/zhiban/local/workspace.js) [服务](../../../lib/zhiban/infrastructure/workspace/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|只查询已接入任务的有限候选，不读取答案或代操作，尚无完整知识辅导接力|
|A2 AI 学习规划|按空闲时间给一份可拒绝建议|F|部分 · 集成|[端](../../../app/zhiban/local/curriculum.js) [服务](../../../lib/zhiban/infrastructure/curriculum/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-learning-hub.ts)|不读私人日程给模型，不自动生成整周课表，尚无长期自适应安排|
|A3 AI 专业辅导|先回到本课导师|B|限定 MVP · 集成|[端](../../../app/zhiban/local/course-administration.js) [服务](../../../lib/zhiban/infrastructure/tutor/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-activity-support.ts)|没有验证跨专业答疑质量|
|A4 AI 分层讲解|用一个自选岗位例子解释|D|部分 · 集成|[端](../../../app/zhiban/local/tutor.js) [服务](../../../lib/zhiban/infrastructure/tutor/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-knowledge.ts)|未验证不同难度、工作情境下的讲解效果，不推断学生水平|
|A5 AI 苏格拉底式引导|先问一步再给提示|D|未启增量 · 未验|[端](../../../app/zhiban/local/tutor.js) [服务](../../../lib/zhiban/infrastructure/tutor/postgres/transaction.ts)|可追问，缺可检验的逐步提示协议|
|A6 AI 阶段性提示|卡住时可选下一条线索|D|未启增量 · 未验|[端](../../../app/zhiban/local/native-classroom.tsx) [服务](../../../lib/zhiban/infrastructure/classroom-ai/service.ts)|目标练习已有分层提示，未见通用跨活动渐退协议。|
|A7 学前知识诊断|不计分自测|D|限定 MVP · 集成|[端](../../../app/zhiban/local/quiz-client.tsx) [服务](../../../lib/zhiban/infrastructure/quiz/postgres/transaction.ts) [证据](evidence/goal-practice.md)|限无截止、无先修的练习测验前四道不同单选题，题目等价性由教师把关|
|A8 个性化学习路径|本人选择一条补学支线|D|暂缓 · 未验|[端](../../../app/zhiban/local/progress.js) [服务](../../../lib/zhiban/infrastructure/progress/postgres/transaction.ts)|无新增外部阻塞|
|A9 知识薄弱点识别|按公开错因回顾|B|部分 · 集成|[端](../../../app/zhiban/local/analytics.js) [服务](../../../lib/zhiban/infrastructure/analytics/postgres/transaction.ts) [证据](evidence/goal-practice.md)|不推断长期薄弱点，不向模型发送错因和作答|
|A12 自我调节学习支持|写下策略与一次复盘|D|未启增量 · 未验|[端](../../../app/zhiban/local/curriculum.js) [服务](../../../lib/zhiban/infrastructure/curriculum/postgres/transaction.ts)|计划、错题、反思和恢复已分域提供，尚未连成跨课自检旅程。|
|A13 AI 向教师转介|学员确认后转交一条摘要|D|限定 MVP · 集成|[端](../../../app/zhiban/local/tutor.js) [服务](../../../lib/zhiban/infrastructure/tutor/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-activity-support.ts)|按当前任教团队接收，未做教师个人分派|
|N3 课程智能知识库|从已授权讲义回答并回链|D|限定 MVP · 集成|[端](../../../app/zhiban/local/material-client.tsx) [服务](../../../lib/zhiban/infrastructure/material/postgres/transaction.ts) [证据](../../../scripts/zhiban-local/verify-knowledge.ts)|仅覆盖有限发布资料、词项匹配与同单位数值差异提示，未验证复杂图表或跨班共享|

### R4

|编号与功能|原 MVP 目标|基线|增量与验证|定位|边界或核查意见|
|---|---|---|---|---|---|
|F18 讨论与异步回复|公开讨论不接收私人求助|B|未启增量 · 未验|[端](../../../app/zhiban/local/discussion.js) [服务](../../../lib/zhiban/infrastructure/discussion/postgres/transaction.ts)|公开讨论不接收私人求助|
|F31 课堂排期、派发与跟随|有改期和历史，同步不能成为唯一途径|B|未启增量 · 未验|[端](../../../app/zhiban/local/classrooms.js) [服务](../../../lib/zhiban/infrastructure/classroom/postgres/transaction.ts)|有改期和历史，同步不能成为唯一途径|
|F32 固定课件播放与交互网页|页面消息不等同完成|B|未启增量 · 未验|[端](../../../app/zhiban/local/native-published.tsx) [服务](../../../lib/zhiban/infrastructure/content/service.ts)|页面消息不等同完成|
|F35 教师控制共享与视频导出|共享公开状态，长课容量未证|B|未启增量 · 未验|[端](../../../app/zhiban/local/classroom-sharing.tsx) [服务](../../../lib/zhiban/infrastructure/classroom-live/service.ts)|共享公开状态，长课容量未证|
|F36 教案、实验与报告|手填记录明确来源|B|未启增量 · 未验|[端](../../../app/zhiban/local/flow.js) [服务](../../../lib/zhiban/infrastructure/flow/postgres/transaction.ts)|手填记录明确来源|
|F37 固定模型仿真|只有受限模型，不宣称仪器事实|B|未启增量 · 未验|[端](../../../app/zhiban/local/flow.js) [服务](../../../lib/zhiban/infrastructure/flow/postgres/transaction.ts)|只有受限模型，不宣称仪器事实|
|F38 课堂成果、共享小结|教师选择共享，结果与正式评价分离|B|未启增量 · 未验|[端](../../../app/zhiban/local/course-results.tsx) [服务](../../../lib/zhiban/infrastructure/course-results/service.ts)|教师选择共享，结果与正式评价分离|
|F56 原生自主项目与情境演练|历史课程桥 v2，区别于 v3 整体接入|B|未启增量 · 未验|[端](../../../app/zhiban/local/native-classroom.tsx) [服务](../../../lib/zhiban/infrastructure/classroom-ai/service.ts)|历史课程桥 v2，区别于 v3 整体接入|
|F57 小组项目、固定版与分组|实课只证开通和分组|A|部分 · 集成|[端](../../../app/zhiban/local/pbl.js) [服务](../../../lib/zhiban/infrastructure/pbl/postgres/transaction.ts) [证据](evidence/project-cooperation.md)|原生协作项目已接入，复用后需重新配置资料、模型限制和提交条件。|
|F58 共同编辑、确认及公开评价|全员确认存在等待风险|B|部分 · 集成|[端](../../../app/zhiban/local/pbl.js) [服务](../../../lib/zhiban/infrastructure/pbl/postgres/transaction.ts) [证据](evidence/project-cooperation.md)|异步交接与共同确认分离，未解决全部缺席场景，不能代签。|
|F63 PBL v3 导师讲解板与恢复|原生有，课程桥仍见 v2 路径|G|暂缓 · 未验|[端](../../../app/zhiban/local/native-classroom.tsx) [服务](../../../lib/zhiban/infrastructure/classroom-ai/service.ts)|无新增外部阻塞|
|P1 工作情境项目|给一个可替换的工作案例|A|部分 · 集成|[端](../../../app/zhiban/local/flow.js) [服务](../../../lib/zhiban/infrastructure/flow/postgres/transaction.ts) [证据](evidence/project-cooperation.md)|仅模拟资料，未做真实设备评定|
|P2 个性化项目选择|从等价情境二选一|D|部分 · 集成|[端](../../../app/zhiban/local/native-classroom.tsx) [服务](../../../lib/zhiban/infrastructure/classroom-ai/service.ts) [证据](evidence/project-cooperation.md)|仅课堂内选择，未做等价性自动核定|
|P3 项目难度分层|基础和挑战任选|D|部分 · 集成|[端](../../../app/zhiban/local/native-classroom.tsx) [服务](../../../lib/zhiban/infrastructure/classroom-ai/service.ts) [证据](evidence/project-cooperation.md)|不按表现自动分配难度|
|P4 异步小组协作|异步交接一份固定稿|B|限定 MVP · 集成|[端](../../../app/zhiban/local/pbl.js) [服务](../../../lib/zhiban/infrastructure/pbl/postgres/transaction.ts) [证据](evidence/project-cooperation.md)|缺席不代签，仍需本人确认或原规则下调整名单|
|P5 个人贡献证据|作者说明与同组确认|D|部分 · 集成|[端](../../../app/zhiban/local/pbl.js) [服务](../../../lib/zhiban/infrastructure/pbl/postgres/transaction.ts) [证据](evidence/project-cooperation.md)|自述不自动证明个人掌握|
|P6 多智能体协同指导|导师提问、教练核查一次|G|限定 MVP · 集成|[端](../../../app/zhiban/local/native-classroom.tsx) [服务](../../../lib/zhiban/infrastructure/classroom-ai/service.ts) [证据](evidence/project-cooperation.md)|仅两步受控调用，不覆盖原生 v3 自主编排|
|P7 项目困难自主报告|私人报告一个障碍|B|限定 MVP · 集成|[端](../../../app/zhiban/local/pbl.js) [服务](../../../lib/zhiban/infrastructure/pbl/postgres/transaction.ts) [证据](evidence/project-cooperation.md)|无自动转发模型对话|
|P8 学习支架动态调整|按困难自选一级提示|D|部分 · 集成|[端](../../../app/zhiban/local/remediation.js) [服务](../../../lib/zhiban/infrastructure/remediation/postgres/transaction.ts) [证据](evidence/project-cooperation.md)|未验证支架渐退的教学效果|
|P9 过程性评价|教师审阅阶段成果|B|限定 MVP · 集成|[端](../../../app/zhiban/local/grading.js) [服务](../../../lib/zhiban/infrastructure/assessment/postgres/transaction.ts) [证据](evidence/project-cooperation.md)|不形成个人自动分数|
|P10 知识迁移与工作应用|换岗位再做一次|D|部分 · 集成|[端](../../../app/zhiban/local/flow.js) [服务](../../../lib/zhiban/infrastructure/flow/postgres/transaction.ts) [证据](evidence/project-cooperation.md)|无独立性认证、延迟跟测及职业能力认定|
|N6 同伴经验分享与互助|异步展示已获同意的工作案例|D|未启增量 · 未验|[端](../../../app/zhiban/local/discussion.js) [服务](../../../lib/zhiban/infrastructure/discussion/postgres/transaction.ts)|有讨论，缺自愿脱敏的案例比较|

### R5

|编号与功能|原 MVP 目标|基线|增量与验证|定位|边界或核查意见|
|---|---|---|---|---|---|
|F49 巩固任务与补救效果回看|不覆盖原截止或次数|B|未启增量 · 未验|[端](../../../app/zhiban/local/remediation.js) [服务](../../../lib/zhiban/infrastructure/remediation/postgres/transaction.ts)|不覆盖原截止或次数|
|F50 可解释规则与私有审阅|规则有来源，不能推断心理状态|B|未启增量 · 未验|[端](../../../app/zhiban/local/risk.js) [服务](../../../lib/zhiban/infrastructure/risk/postgres/transaction.ts)|规则有来源，不能推断心理状态|
|F51 概念错误与解释修订|教师判断非全自动错题库|B|未启增量 · 未验|[端](../../../app/zhiban/local/concepts.js) [服务](../../../lib/zhiban/infrastructure/concept/postgres/transaction.ts)|教师判断非全自动错题库|
|F52 学习观察及本人纠错|保留受限证据，避免多套画像|B|未启增量 · 未验|[端](../../../app/zhiban/local/learning-profile.js) [服务](../../../lib/zhiban/infrastructure/learner/postgres/transaction.ts)|保留受限证据，避免多套画像|
|F53 六维描述与 EMA 复核|与观察共用来源，不产生能力分|B|未启增量 · 未验|[端](../../../app/zhiban/local/ema.js) [服务](../../../lib/zhiban/infrastructure/ema/postgres/transaction.ts)|与观察共用来源，不产生能力分|
|F59 个人困难自报与教师回应|组员不可见，支持可跳过|B|限定 MVP · 集成|[端](../../../app/zhiban/local/pbl.js) [服务](../../../lib/zhiban/infrastructure/pbl/postgres/transaction.ts) [证据](evidence/recovery.md)|只沿用合法学号与任教范围|
|F60 变化时间线及三级支持|默认关闭，证据含准备问题非自动回答|B|限定 MVP · 集成|[端](../../../app/zhiban/local/pbl.js) [服务](../../../lib/zhiban/infrastructure/pbl/postgres/transaction.ts) [证据](evidence/recovery.md)|不自动干预，不推断个人强弱|
|F61 自愿研究、前后测及撤回|计算为合成数据，实际仅邀请有证据|B|限定 MVP · 集成|[端](../../../app/zhiban/local/research.js) [服务](../../../lib/zhiban/infrastructure/pbl/postgres/transaction.ts) [证据](evidence/recovery.md)|仅合成样本。审批、保存期执行与小样本披露风险须另行管理|
|F62 真实研究效果与量表适用性|未见有效性或真实配对结果|H|阻塞 · 未验|[端](../../../app/zhiban/local/pbl-study.js) [服务](../../../lib/zhiban/infrastructure/pbl/postgres/transaction.ts)|需研究授权、量表依据及可用样本|
|S1 多来源学习过程证据|合并同一任务的事实|B|部分 · 集成|[端](../../../app/zhiban/local/learning.js) [服务](../../../lib/zhiban/infrastructure/learning/postgres/transaction.ts) [证据](evidence/recovery.md)|仅项目内可追溯事实，未拼接跨课行为|
|S2 学习困难识别|本人说明困难|B|部分 · 集成|[端](../../../app/zhiban/local/analytics.js) [服务](../../../lib/zhiban/infrastructure/followup/postgres) [证据](evidence/recovery.md)|不自动诊断，未知需人工澄清|
|S3 学习状态动态表征|按时间列可核事件|B|限定 MVP · 集成|[端](../../../app/zhiban/local/learning-profile.js) [服务](../../../lib/zhiban/infrastructure/learner/postgres/transaction.ts) [证据](evidence/recovery.md)|不推断未报告中断或自动评分|
|S4 可解释的风险预警|展示规则和纠错|B|未启增量 · 未验|[端](../../../app/zhiban/local/risk.js) [服务](../../../lib/zhiban/infrastructure/risk/postgres/transaction.ts)|规则审阅已有，避免全校扩散|
|S5 分级支持策略|按障碍匹配一种可拒绝策略|B|限定 MVP · 集成|[端](../../../app/zhiban/local/pbl.js) [服务](../../../lib/zhiban/infrastructure/pbl/postgres/transaction.ts) [证据](evidence/recovery.md)|固定策略版本，未提供任意规则编辑|
|S8 学习恢复计划|约定一次重启行动|D|限定 MVP · 集成|[端](../../../app/zhiban/local/remediation.js) [服务](../../../lib/zhiban/infrastructure/remediation/postgres/transaction.ts) [证据](evidence/recovery.md)|不回写个人日历，不改变期限|
|S9 支持效果评估|对照前后两版并复核|B|部分 · 集成|[端](../../../app/zhiban/local/remediation.js) [服务](../../../lib/zhiban/infrastructure/remediation/postgres/transaction.ts) [证据](evidence/recovery.md)|合成过程记录不构成干预效果证据|
|S10 学习策略动态优化|据后续作品调整一次|D|暂缓 · 未验|[端](../../../app/zhiban/local/analytics.js) [服务](../../../lib/zhiban/infrastructure/analytics/postgres/transaction.ts)|已有人工调策和自选支架，不等于自动调策已验证。|

### R6

|编号与功能|原 MVP 目标|基线|增量与验证|定位|边界或核查意见|
|---|---|---|---|---|---|
|F45 校内证书与跨班学分|已有内部等价认定，不等于外部资历|B|限定 MVP · 集成|[端](../../../app/zhiban/local/attainment.js) [服务](../../../lib/zhiban/infrastructure/attainment/postgres/transaction.ts) [证据](evidence/collection.md)|本轮合成班验签发、学分并发和撤销，跨两班防重沿用历史证据，正式规则未变|
|F70 微课下载与离线材料|不能离线确认提交，非全平台离线|B|限定 MVP · 集成|[端](../../../app/zhiban/local/published-export.tsx) [服务](../../../lib/zhiban/infrastructure/content/service.ts) [证据](evidence/r6-final.md)|仅限可解析且获授权的资料，文字上限 96000 字符。附件沿原合同。下载后不能远程收回，AI、提交和同步须在线，不承诺复杂媒体离线|
|A10 智能错题|从可见错题选一次重练|D|限定 MVP · 集成|[端](../../../app/zhiban/local/quiz-client.tsx) [服务](../../../lib/zhiban/infrastructure/quiz/postgres/transaction.ts) [证据](evidence/r6-final.md)|限本人当前关联的目标练习，换版需重建关联。正式未公开答卷与私人笔记不进入教师视图|
|A11 间隔复习|自愿设一次间隔自测|F|限定 MVP · 集成|[端](../../../app/zhiban/local/quiz-client.tsx) [服务](../../../lib/zhiban/infrastructure/quiz/postgres/transaction.ts) [证据](evidence/collection.md)|四道审核题循环，后续轮次仅作复练。每轮确认，不自动改计划|
|G1 个人学习档案|仅本人回顾记录|D|限定 MVP · 集成|[端](../../../app/zhiban/local/attainment.js) [服务](../../../lib/zhiban/infrastructure/attainment/postgres/transaction.ts) [证据](evidence/r6-final.md)|每组十班。退选后不沿旧链接读档，不跨学号。目录不返回原答卷，非所有类型活动的完整历史镜像|
|G2 能力证据档案|引用一项已核实成果|D|限定 MVP · 集成|[端](../../../app/zhiban/local/concepts.js) [服务](../../../lib/zhiban/infrastructure/concept/postgres/transaction.ts) [证据](evidence/collection.md)|限个人文字证据，暂不读取同组成果或认定独立职业能力，未接外部材料申诉|
|G3 学习成果作品集|选一份作品和说明|F|限定 MVP · 集成|[端](../../../app/zhiban/local/learning.js) [服务](../../../lib/zhiban/infrastructure/learning/postgres/transaction.ts) [证据](evidence/collection.md)|当前版最近百次文字提交，共同成果禁止选入，不生成公开链接，跨课排序只用于本次导出|
|G4 个人成长记录|以两版差异写成长说明|D|限定 MVP · 集成|[端](../../../app/zhiban/local/learning-profile.js) [服务](../../../lib/zhiban/infrastructure/learner/postgres/transaction.ts) [证据](evidence/collection.md)|分别展示，尚未串联跨项目修订时间线，无能力总分|
|G5 岗位能力与课程知识关联|说明一种岗位用途|F|限定 MVP · 集成|[端](../../../app/zhiban/local/analytics.js) [服务](../../../lib/zhiban/infrastructure/analytics/postgres/transaction.ts) [证据](evidence/collection.md)|限课程实践示例，未进行行业标准或设备资质认定|
|G6 微证书|查看校内凭证依据|D|限定 MVP · 集成|[端](../../../app/zhiban/local/attainment.js) [服务](../../../lib/zhiban/infrastructure/attainment/postgres/transaction.ts) [证据](evidence/r6-final.md)|仅为演练，展示最近二十条签核事件。校内证书仍走原 attainment，微证书正式规则和签发主体待审批|
|G7 先前学习成果认定支持|人工核对一份证明|D|限定 MVP · 集成|[端](../../../app/zhiban/local/attainment.js) [服务](../../../lib/zhiban/infrastructure/attainment/postgres/transaction.ts) [证据](evidence/collection.md)|只收模拟摘要，不含外部证明核真。学校需确认审批权限与转换规则，无抵课写入|
|G8 终身学习成果积累|本人导出有来源成果|D|限定 MVP · 集成|[端](../../../app/zhiban/local/client.js) [服务](../../../lib/zhiban/infrastructure/profile/postgres/transaction.ts) [证据](evidence/r6-final.md)|仅本人学号内，核对内容而非签名鉴真。跨学号需本人发起、教务核验双端身份及逐端授权、用途、期限、撤权检查。未启用身份汇集|
|N2 学位英语学习支持|英语阅读自测和错因提示|D|限定 MVP · 集成|[端](../../../app/zhiban/local/quiz-client.tsx) [服务](../../../lib/zhiban/infrastructure/quiz/postgres/transaction.ts) [证据](evidence/r6-final.md)|只提供合成练习。教师逐班核对并发布，写译人工评阅。正式范围、题型、时间及评分待校方确认，未给出通过率预测|
|N4 学习笔记与收藏|仅本人保存版本锚点与一句话|F|限定 MVP · 集成|[端](../../../app/zhiban/local/curriculum.js) [服务](../../../lib/zhiban/infrastructure/curriculum/postgres/transaction.ts) [证据](evidence/collection.md)|留空正文可只收藏位置。限可定位资料，原生课件只能回到发布版。无全量对话读取|
|N5 AI 微课与异步补学|一份已审文字摘要、一个短片和一道自测|D|限定 MVP · 集成|[端](../../../app/zhiban/local/classroom-sharing.tsx) [服务](../../../lib/zhiban/infrastructure/classroom-live/service.ts) [证据](evidence/collection.md)|只复用短文。互动、图文、提交沿用原活动。已验英文交接短文与反馈重交，无自动音视频生成或出勤替代|
