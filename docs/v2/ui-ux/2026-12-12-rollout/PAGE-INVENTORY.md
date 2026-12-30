# 页面与组件映射

[14 组对照](index.html) · [首批样板](../2026-12-12-v1/PAGE-INVENTORY.md) · [验收样本](measurements.json)

## 浏览器检查范围

下表列的是已登录的页面状态。一个 HTML 可对应多个角色和路由，同一角色也可从多个入口进入同一组件。独立对照图是这些状态的子集。

|角色|进入位置|现场检查内容|本轮重点|
|---|---|---|---|
|学生|课程内和个人设置|学习活动、学习成绩、学习中心、AI 辅导、站内提醒、课程资源、PBL、讨论、个人设置，共 9 项|查询与刷新、教师反馈、任务行、资料与安全分区|
|教师|课程内、全局备课和个人设置|章节、资源、AI 备课、课堂与互动、分析、设置、选课学生、课程教师、PBL、课堂成果、讨论、风险、个人资料、全局备课，共 14 项|编辑与发布版区分、任务队列、指标与进度、任教范围、章节返回|
|机构|教务和成员工作区|成员账户、服务中心、开户、批量导入、课程、学期、行政班、操作历史、个人资料，共 9 项|筛选、操作层级、紧凑数据行、表单和分页|
|平台|平台管理片段链接|机构、用户、开户、个人账户，共 4 项|桌面折叠与手机收起、同名机构、危险操作、当前页焦点|

## HTML 接入清单

下表由源码引用统计生成。设计资源接入表示页面具备共用样式，具体工作区按现有角色和已挂载节点增强。只接基础样式的页面没有增加无业务支撑的导航。未逐项操作所有深层表单。

|文件|原页面用途|接入方式|
|---|---|---|
|account-setup.html|首次登录，设置密码|基础样式|
|admin-entry.html|管理员入口|基础样式|
|admin-services.html|服务与运行中心|设计资源与工作区识别|
|analytics.html|教师统计|设计资源与工作区识别|
|attainment.html|校内证书与学分|设计资源与工作区识别|
|auto-grading.html|受限 AI 正式评分|设计资源与工作区识别|
|concepts.html|概念证据与纠错|设计资源与工作区识别|
|content.html|教学内容|设计资源与工作区识别|
|course-administration.html|课程设置与任教名单|设计资源与工作区识别|
|course-results.html|课堂成果|React 成果根与基础样式|
|directory.html|学生目录|基础样式|
|ema.html|六维证据与 EMA|设计资源与工作区识别|
|flow.html|教案与实验|设计资源与工作区识别|
|global-authoring.html|AI 备课|设计资源与工作区识别|
|global-grades.html|课程成绩|设计资源与工作区识别|
|global-support.html|学习支持|设计资源与工作区识别|
|global-tools.html|AI 学习辅导|设计资源与工作区识别|
|grading.html|教师待评分|设计资源与工作区识别|
|imports.html|教务批量导入|设计资源与工作区识别|
|index.html|工作台|设计资源与工作区识别|
|learning-profile.html|学习证据画像|设计资源与工作区识别|
|login-identifiers.html|本人登录标识|设计资源与工作区识别|
|management.html|教务管理|设计资源与工作区识别|
|membership.html|空间成员管理|基础样式|
|native-archive.html|课件归档与恢复|保持原生界面|
|native-classroom.html|原生 AI 课堂|保持原生界面|
|native-published.html|完整课件播放|保持原生界面|
|native-review.html|原生课件审核发布|基础样式|
|native-services.html|资料与多模态服务|保持原生界面|
|native-workbench.html|原生备课工作台|保持原生界面|
|onboarding.html|普通账户开通|设计资源与工作区识别|
|pbl-entry.html|PBL 小组项目入口|设计资源与工作区识别|
|pbl.html|PBL小组项目|设计资源与工作区识别|
|platform.html|平台管理|设计资源与工作区识别|
|profile.html|个人资料与成员账户|设计资源与工作区识别|
|progress.html|我的学习概览|设计资源与工作区识别|
|relationships.html|任教与班级成员|设计资源与工作区识别|
|remediation.html|补救计划与任务|设计资源与工作区识别|
|reminders.html|我的站内提醒|设计资源与工作区识别|
|research.html|研究参与管理|基础样式|
|risk.html|规则命中与教师审阅|设计资源与工作区识别|
|roster.html|名册批量导入|设计资源与工作区识别|
|support-hub.html|学习证据与支持入口|设计资源与工作区识别|
|trial-content-closed.html|教学内容|基础样式|
|tutor.html|AI 学习辅导|设计资源与工作区识别|
