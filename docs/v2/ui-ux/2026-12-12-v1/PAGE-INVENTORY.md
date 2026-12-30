# 页面与组件映射

[视觉对照](index.html) · [设计系统](DESIGN-SYSTEM.md) · [验收范围](VISUAL-QA.md)

## 第一阶段的六组页面

下表中的路由省略租户和教学班参数。生产访问继续走原动作生成的链接。点击场景可在报告中切换桌面与手机。

|页面 / 场景|现有入口与实现|改动及仍受保护的业务|
|---|---|---|
|01 [登录](index.html#login)|/zhiban · index.html、client.js|书页标记与插画，账号提示关联、密码显隐、错误焦点。手机号提示与短信找回入口仍依赖现有能力|
|02 [学生工作台及我的课程](index.html#student)|/zhiban、?space=… · client.js、workspace.js|先列课程与成绩，保留学习支持、AI 辅导、证书、账号和切换入口。按已有作答位置决定主动作，成绩与反馈直达当前班|
|03 [课程章节](index.html#chapter) / [讲义](index.html#reader)|/zhiban/student/courses/… · curriculum.js、原有阅读器|章节、活动、筛选、返回课程、知识点切换和上下项。大屏目录与正文双栏，小屏目录可关闭。显示讲义和目录各自的版本|
|04 [教师教学工作台](index.html#teacher)|/zhiban · client.js、workspace.js|教学管理与备课支持分区，课程卡进入教学或待批。责任教师的编辑入口继续判断 can_manage_content 与课程开放状态，辅导教师沿用待批路径|
|05 [待评分](index.html#queue) / [成绩簿](index.html#grades)|/zhiban/teacher/courses/…/grades、grading.html 与 #queue · grading.js、gradebook.js、final-grades.js|筛选按需展开、首屏打开评分、按学生与活动查询。桌面矩阵和手机行内标题共享同一份结果。总评、申诉、版本、双向分页、导出保留|
|06 [机构管理工作台](index.html#admin) / [教学班结果](index.html#classes)|/zhiban、/zhiban/management?tenant=…&section=offerings · management.html、management.js|查询前明确如何搜索，结果列显示学校既有字段，操作顺序为维护学生、安排教师、修改等现有操作、删除。移动端显示字段名。原弹窗、确认逻辑继续生效|

## 源码接口

源码相对 `app/zhiban/local/`。复用原生 DOM 的类和事件，新增展示层只读取实际页面状态。

|部件|定位|范围|
|---|---|---|
|品牌、工具栏与侧栏|design-system.js、admin-shell.js，.zb-tools、.zb-fold、.role-sidebar、.course-inner-nav|登录与四类工作区标记 catalog / chapter / grading / admin|
|登录表单|#userId、#password、#login-methods|原登录回调、错误与密码提示|
|搜索与课程行|#catalog-filters、.course-list-card、.course-card-actions、.zb-resume|课程主操作、任务与反馈、搜索及页大小|
|目录与阅读|.outline-chapter、.course-reading-directory、.lecture-reading、.course-reading-pagination|章节、长文、目录位置与切换|
|工作队列与成绩矩阵|.teacher-review-filters、.zb-book-tools、.gradebook-scroll、data-activity|标签、筛选、状态、行列及浮层触发器|
|查询与教学班|.admin-catalog[data-catalog=offerings]、.zb-empty、.offering-management-table、.offering-row-actions|教学班的业务状态及操作|
|公共状态、分页与弹窗|.notice、role=alert、aria-busy、.reference-pagination、dialog|沿用组件生命周期与回调|
|React 适配|.zb-ui 下的 CSS 变量映射|可选择接入，未将原生 OpenMAIC 的 components/ui 或 app/globals.css 全站改色|

## 留待审核的页面

系统管理员平台管理、机构授权、成员开户、其他教务目录、教师备课与课堂编辑器、学生作答编辑器和原生课件均没有作为独立页面重构。共享壳层会被同入口的子视图复用。系统端后续以机构上下文、账户身份与权限影响为先，保持跨机构拒绝与原高风险确认语义。正式推广前独立核对各页面类型及真实多机构切换。
