# 公共组件优化方案（待审核）

不新建框架、不装依赖；复用 admin-shell.js、course-page.js、components/ui 和原生工作台。以下是未来实现契约，不是本轮已写的组件。

| 组件契约 | 当前入口 | 统一后的表现／交互 | 必须保留 |
|---|---|---|---|
| PortalShell／CourseShell | admin-shell.js；workspace.js；course-page.js | 顶部身份／退出，统一标题、侧栏、内容宽度、手机嵌入菜单；主区域可跳转 | 路由与query、教学班语境、角色边界 |
| PageHeading／ActionBar | 各页header | 一个语义主标题，子页标题层级；主操作靠近内容；复杂操作分组 | 已确认直接展示的操作不藏进更多 |
| FilterBar | management.js、directory.js、grading.js | 可见标签、桌面均匀列、手机单列；查询突出、重置次要；字段错误就近 | 手动查询页不自动发全量查询；筛选后重置游标 |
| DataTable／RecordList | admin-shell.js table；analytics reportTable；各DOM列表 | 标识、状态、主操作清楚；空态／忙碌／失败占位；二维表局部滚动 | 学生／活动两轴成绩分页、排序和授权数据范围 |
| Pagination | admin-shell.js:1–134 | 保留页码、省略号、最后页数字在下一页左侧、每页数量和Go；校验跳转，操作结果播报 | 游标只能按服务端能力跳转，未知总页不造末页数字、不预扫全库 |
| FormField／ErrorSummary | zhibanAdminForms；原生reportValidity | 标签、必填说明、帮助、错误关联；提交失败聚焦摘要并链接字段；输入不清空 | 现有验证／脱敏、字段可编辑性、最小权限 |
| Dialog／SelectionDialog | 原生dialog.showModal；已有React对话框 | 同高取消／确认按钮（44px目标），标题／滚动正文／操作尾；二级选择器不越出视口 | 批量选择是方框checkbox；真正单选才用radio；不改变业务选择数量 |
| OperationFeedback | 页面notice／role=status | 读取／保存／提交／生成分开；关键回执持久展示；失败有原位重试 | 不重试未知结果写请求，不吞409／401／403 |
| StatusLabel | 各列表／作品 | 中性、成功、提醒、错误四类文字＋有限颜色 | 原状态枚举映射，不合并草稿与提交 |
| LearningArrangement | curriculum.js chapterPlan | 学习目标／提交要求／评价标准，16px正文；用时右侧；折叠；桌面不限制ch宽度 | 已有教师编辑字段、学生同版展示、历史版本 |
| TaskWorkspace／Receipt | learning.js、attempt runtime | 当前要求、作答、保存状态、提交按钮、回执与反馈清楚；中断可恢复 | 草稿版本、提交版本、教师更正、附件扫描和并发语义 |
| ResourceComposer | content-client、原生workbench | 章节内已有图文弹窗、原生互动编辑和PPT资产操作分别进入适当编辑器 | 选中场景采用、不可变发布、原生播放器 |
| AgentConversation | tutor.js；原生workbench chat | 来源语境、消息、生成状态、停止／重试、引用、可读空态；帮助渐进披露 | 原生Agent、服务配置权限、治理、成本和真实终态 |
| Metric／EvidenceSummary | analytics、risk、learning-profile | 定义、分母、时间、缺失值、证据直达；以行动排序 | REVIEW标记、人工审阅、本人纠错、零与未知的差别 |

## DOM／React 兼容策略

1. 一份token与状态命名规范，先对现有DOM class和React组件做映射表，不能直接替换全局class。
2. DOM侧扩展已有工厂和window命名空间，避免第三份全局脚本；React侧优先已有组件及CSS变量。保持当前打包／挂载路径。
3. 授权／请求／取消由原数据控制器负责。表现组件接受现有状态与动作，不自己发额外查询、不缓存新身份、不读取密钥。
4. 先迁一个模板的所有状态，再迁同族；原CSS对应块逐段退役，保留确有用途的响应式规则，不一次重排7890行。
5. 禁止仅靠CSS把权限按钮“显示出来”；禁用状态解释来自现有能力。跨角色测试遵循既有授权。

## 状态矩阵

每个模板至少核对：有数据、尚未查询、空结果、读取中、请求失败、字段错误、忙碌禁用、权限变化、版本冲突、长中文、键盘、手机。实际不适用项注明，不造fake成功状态。

对话框关前有未保存改动时沿用保护；打开时聚焦标题或首个合适字段，取消是稳定次要按钮，提交是主要按钮，关闭后回触发点。确认永久删除时保留现有不可逆语义与关联限制，不能用视觉简化绕过。
