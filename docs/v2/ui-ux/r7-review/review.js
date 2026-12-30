const $ = (q) => document.querySelector(q),
  app = $('#app'),
  dialog = $('dialog');
const ico = (n) => icons[n] || '',
  esc = (s) =>
    String(s)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
const b = (t, cmd, i = '', cls = 'btn', label = '') =>
  `<button class="${cls}" data-do="${cmd}" ${label ? 'aria-label="' + label + '" title="' + label + '"' : ''}>${ico(i)}${t}</button>`;
const link = (t, id, i = '', cls = 'link') => `<a class="${cls}" href="#${id}">${ico(i)}${t}</a>`;
const go = (t, id) => link(t + ico('ChevronRight'), id, '', 'link');
const tag = (t, c = '') => `<span class="tag ${c}">${t}</span>`;
const badge = (i, c = '') => `<span class="badge ${c}">${ico(i)}</span>`;
const box = (t, body, action = '', cl = '') =>
  `<section class="box ${cl}"><div class="bar"><h2>${t}</h2>${action}</div>${body}</section>`;
const head = (t, d = '', a = '') =>
  `<div class="bar head"><div><h1>${t}</h1>${d ? '<p>' + d + '</p>' : ''}</div>${a}</div>`;
const row = (i, t, d, cmd, tail = '', cl = '') =>
  b(
    badge(i, cl) +
      '<span class="grow"><strong>' +
      t +
      '</strong><small>' +
      d +
      '</small></span>' +
      tail +
      ico('ChevronRight'),
    cmd,
    '',
    'row',
  );
const list = (...r) => '<div class="rows">' + r.join('') + '</div>';
const logo =
  '<span class="logo"><svg viewBox="0 0 40 40" width="38" aria-hidden="true"><circle cx="20" cy="8" r="5" fill="#eb9e39"/><path fill="currentColor" d="M2 12Q12 12 18.5 20V36Q12 29 2 28ZM38 12Q28 12 21.5 20V36Q28 29 38 28Z"/><path fill="none" stroke="white" stroke-width="1.5" d="M6 20q7 1 12 7m16-7q-7 1-12 7"/></svg>智伴·创学</span>';
const routes = {
  student: ['学习首页', 'House', 0],
  courses: ['我的课程', 'BookOpen', 0],
  plan: ['学习计划', 'CalendarDays', 0],
  feedback: ['教师反馈', 'MessageSquareText', 0],
  ai: ['AI 辅导', 'Sparkles', 0],
  project: ['项目实践', 'Layers3', 0],
  growth: ['学习档案', 'BookMarked', 0],
  chapter: ['课程章节', 'LibraryBig', 0],
  read: ['传感器信号与读数', 'FileText', 0],
  work: ['交接记录', 'FilePenLine', 0],
  teacher: ['教学工作台', 'House', 1],
  teachcourses: ['我的课程', 'BookOpen', 1],
  queue: ['待批作业', 'ClipboardCheck', 1],
  grade: ['作品反馈', 'PencilLine', 1],
  prep: ['章节备课', 'NotebookPen', 1],
  live: ['课堂与互动', 'Presentation', 1],
  analysis: ['学习分析', 'ChartNoAxesCombined', 1],
  assistant: ['辅导工作台', 'GraduationCap', 2],
  support: ['学生跟进', 'MessageSquareText', 2],
  classroom: ['班级支持', 'Users', 3],
  admin: ['教务管理', 'Building2', 4],
  platform: ['机构管理', 'ShieldCheck', 5],
  research: ['研究项目', 'FlaskConical', 6],
  login: ['登录', 'LockKeyhole', 7],
};
const roles = [
  '学生',
  '责任教师',
  '辅导教师',
  '班主任',
  '机构管理员',
  '系统管理员',
  '研究人员',
  '访客',
];
const names = ['林晓', '张老师', '周老师', '王老师', '刘老师', '陈老师', '研究员', '访客'];
const menus = [
  ['student', 'courses', 'plan', 'feedback', '学习工具', 'ai', 'project', 'growth'],
  ['teacher', 'teachcourses', 'queue', '教学工具', 'prep', 'live', 'analysis'],
  ['assistant', 'support'],
  ['classroom'],
  ['admin'],
  ['platform'],
  ['research'],
];
const course = '机电一体化系统',
  comp = '计算机应用基础';
const init = () => ({
  tab: 0,
  day: 2,
  lesson: 1,
  submitted: false,
  reviewed: false,
  replied: false,
  project: false,
  planned: false,
  prepared: false,
  published: false,
  live: false,
  draft: '08:20 读取仪表 A01，读数 18。08:30 读数升至 22，08:40 回到 18。',
  comment: '请在记录中注明三次读数各自的仪表编号，再判断能否直接比较。',
  filter: '全部教学班',
  checked: false,
  brief: '从设备交接记录中区分观察事实与推测。',
  text: '',
  source: 'student',
  assist: false,
});
const params = new URLSearchParams(location.search);
let s = init(),
  id,
  role,
  style = ['ink', 'tea'].includes(params.get('style')) ? params.get('style') : 'jade',
  wire = params.has('flow'),
  compact = false,
  timer;
const hash = () => location.hash.slice(1);
function page(p) {
  dialog.close();
  if (hash() === p) render();
  else location.hash = p;
}
function sidebar() {
  const on =
    {
      read: 'courses',
      chapter: 'courses',
      work: 'feedback',
      grade: role === 2 ? 'assistant' : 'queue',
    }[id] || id;
  return `<aside id="side"><div class="brand">${logo}</div><nav aria-label="主导航">${menus[role].map((k) => (routes[k] ? `<a href="#${k}" ${k === on ? 'aria-current="page"' : ''} title="${routes[k][0]}">${ico(routes[k][1])}<span>${routes[k][0]}</span>${k === 'feedback' && !s.submitted ? '<em>1</em>' : ''}</a>` : '<h4>' + k + '</h4>')).join('')}</nav><div class="spacer"></div>${b('<span class="avatar">' + names[role][0] + '</span><span class="grow">' + names[role] + '<small>' + roles[role] + '</small></span>' + ico('ChevronDown'), 'account', '', 'profile')}</aside>`;
}
function render(focus = true) {
  if (dialog.open) dialog.close();
  id = Object.hasOwn(routes, hash()) ? hash() : 'student';
  if (['assistant', 'support'].includes(id)) s.assist = true;
  if (['teacher', 'queue', 'teachcourses', 'prep', 'live', 'analysis'].includes(id))
    s.assist = false;
  role = id === 'grade' && s.assist ? 2 : routes[id][2];
  const home = menus[role]?.[0],
    back =
      {
        read: 'chapter',
        chapter: 'courses',
        grade: role === 2 ? 'assistant' : 'queue',
        work: 'feedback',
        ai: s.source,
      }[id] || home;
  document.body.className = style + (wire ? ' wire' : '') + (compact ? ' compact' : '');
  document.title = routes[id][0] + ' · 智伴创学设计评审';
  app.innerHTML =
    id === 'login'
      ? login()
      : sidebar() +
        `<div class="stage"><header>${b('', 'menu', innerWidth < 960 ? 'Menu' : 'PanelLeft', 'icon', '展开或收起导航')}<div class="crumb">${id === home ? '<span class="mini">' + logo + '</span><strong>' + (id === 'student' ? '学习首页' : roles[role] + '空间') + '</strong>' : link(routes[back][0], back) + ico('ChevronRight') + '<strong>' + routes[id][0] + '</strong>'}</div><div class="spacer"></div>${b(wire ? '低保真' : '设计评审', 'review', 'Palette', 'review')}${b('', 'inbox', 'Bell', 'icon', '通知')}</header><main id="main" tabindex="-1">${wire ? guide() : ''}${screens[id]()}</main></div>`;
  const menu = $('[data-do="menu"]');
  if (menu) {
    menu.setAttribute('aria-controls', 'side');
    menu.setAttribute('aria-expanded', innerWidth >= 960 && !compact);
  }
  document
    .querySelectorAll('.week button,.tabs button')
    .forEach((el) => el.setAttribute('aria-pressed', el.matches('.chosen,.active')));
  if (focus) {
    window.scrollTo(0, 0);
    $('#main')?.focus({ preventScroll: true });
  }
}
const week = ['一', '二', '三', '四', '五', '六', '日'];
const days = [
  '复习采样条件',
  '认识传感器',
  '传感器信号与读数',
  '交接记录修订',
  '表格数据整理',
  '小组异步交接',
  '回顾本周错题',
];
function calendar() {
  return box(
    '本周计划',
    `<div class="week">${week.map((w, j) => b('<span>' + w + '</span><strong>' + (21 + j) + '</strong>', 'day:' + j, '', s.day === j ? 'chosen' : '', '12月' + (21 + j) + '日' + (j === 2 ? ' 今天' : '') + (j === s.day ? ' 已选' : ''))).join('')}</div><div class="agenda"><small>${s.day === 2 ? '今天' : '12 月 ' + (21 + s.day) + ' 日'} · ${s.day === 2 && s.planned ? '2' : '1'} 项安排</small>${slot(days[s.day], s.day < 2 ? '已完成' : s.day === 2 ? '19:30' : '20:00', ['chapter', 'chapter', 'read', 'work', 'courses', 'project', 'growth'][s.day])}${s.planned && s.day === 2 ? slot('复习错题', '20:30', 'growth') : ''}</div>`,
    go('全部', 'plan'),
    'calendar',
  );
}
const slot = (t, d, to) => link('<span>' + d + '</span><strong>' + t + '</strong>', to, '', 'slot');
const response = () =>
  box(
    '最近反馈',
    `<div class="person"><span class="avatar warm">张</span><div>张老师<small>昨天 16:40 · 交接记录</small></div></div><p>${esc(s.comment)}</p>${go(s.submitted ? '查看修订版本' : '查看反馈并修改', 'work')}`,
    '',
    'response',
  );
function hero(t = course, sub = '第 1 章　传感器信号与读数', action = '继续学习', to = 'read') {
  return `<div class="hero"><small>${ico('BookOpen')}${id === 'teacher' ? '最近备课' : '上次学到'}</small><h2>${t}</h2><p>${sub}</p>${link(action + ico('ArrowRight'), to, '', 'primary')}</div>`;
}
function tasks() {
  const items = [
    row(
      'FilePenLine',
      '交接记录 · 修订作品',
      course,
      'work',
      tag(s.submitted ? '已重交' : '待修改', 'gold'),
      'gold',
    ),
    row(
      'ListChecks',
      '表格数据整理',
      comp + ' · 在线测验',
      'quiz',
      tag(s.checked ? '已练习' : '明天截止'),
      'blue',
    ),
    row(
      'Layers3',
      '核对异常读数',
      course + ' · 小组项目',
      'project',
      tag(s.project ? '已交接' : '周六前'),
      'lav',
    ),
  ];
  return box(
    '学习任务',
    '<div class="tabs">' +
      ['全部', '待完成', '已完成']
        .map((t, j) => b(t, 'tab:' + j, '', s.tab === j ? 'active' : ''))
        .join('') +
      '</div>' +
      (items
        .filter((_, j) => !s.tab || [s.submitted, s.checked, s.project][j] === (s.tab === 2))
        .join('') || '<p class="empty">这里暂时没有任务。切换到「全部」查看本周安排。</p>'),
    go('查看计划', 'plan'),
    'tasks',
  );
}
function student() {
  return (
    head('林晓，下午好', '今天是 12 月 23 日，星期三') +
    `<div class="grid"><div class="stack">${hero(course, '第 1 章　' + lessons[s.lesson])}${tasks()}</div><div class="stack">${calendar()}${response()}</div></div>`
  );
}
function courses(teacher = false) {
  return (
    head('我的课程', '2026 年秋季学期', b('查找课程', 'search', 'Search')) +
    '<div class="equal">' +
    [course, comp]
      .map(
        (t, j) =>
          `<section class="box course"><div class="cover ${j ? 'blue' : ''}">${ico(j ? 'Laptop' : 'Workflow')}</div><h2>${t}</h2><p>${teacher ? '责任教师 · 秋季 ' + (1 + j) + ' 班' : j ? '第 3 章　电子表格' : '第 1 章　传感器信号'}</p>${teacher ? go(j ? '查看待评' : '进入备课', j ? 'queue' : 'prep') : j ? b('进入练习', 'quiz', '', 'link') : go('课程目录', 'chapter')}</section>`,
      )
      .join('') +
    '</div>'
  );
}
const lessons = ['认识传感器', '传感器信号与读数', '交接记录示例'];
function chapter() {
  return (
    head(
      course,
      '2026 年秋季 · 01 班 · 章节 ' + (s.published ? 'v3' : 'v2'),
      link('继续学习', 'read', 'Play', 'primary'),
    ) +
    box(
      '课程章节',
      `<details open><summary>第 1 章　传感器信号</summary>${s.published ? '<p>' + esc(s.brief) + '</p>' : ''}${lessons.map((l, j) => row('FileText', l, '讲义', 'lesson:' + j, j === s.lesson ? tag('上次位置') : j === 0 ? tag('已读') : '')).join('')}${row('FilePenLine', '交接记录', '文字作业', 'work')}</details><details><summary>第 2 章　故障排查</summary>${row('Layers3', '核对异常读数', '小组项目', 'project')}</details>`,
    )
  );
}
function read() {
  const j = s.lesson;
  return `<div class="reader"><details class="toc" ${innerWidth >= 960 ? 'open' : ''}><summary>第 1 章　传感器信号</summary>${s.published ? '<p>' + esc(s.brief) + '</p>' : ''}${lessons.map((l, k) => b(l, 'lesson:' + k, 'FileText', j === k ? 'selected' : '')).join('')}${link('交接记录', 'work', 'FilePenLine')}</details><article><small>${course}　/　讲义 v2</small><h1>${lessons[j]}</h1><p>${['传感器把温度、位置等物理量转换成可记录的信号。交接时，请先确认你正在读取哪一台仪表。', '交接班时，你发现三次读数分别为 18、22、18。这能说明设备发生过故障吗？先看看这三条记录来自哪里。', '交接记录要让下一班能沿着相同的线索复核。请把观察到的事实和有待核实的推测分开。'][j]}</p>
 <figure><div class="samples">${['08:20', '08:30', '08:40'].map((t, k) => '<div><small>' + t + '</small><b>' + (k === 1 ? '22' : '18') + '</b>仪表 ' + (k === 1 ? 'B02' : 'A01') + '</div>').join('')}</div><figcaption>图 1　同一条生产线上的三次模拟采样</figcaption></figure>
 <h2>${['识别信号来源', '先判断读数能否比较', '写清下一步'][j]}</h2><p>${['核对仪表编号、量程和单位，再检查采集时间。编号不同的记录应分开存放。', '中间的读数来自另一台仪表。只凭数值变化无法直接判断传感器故障。请先核对时间和仪表编号，再比较同一编号的两次读数。', '记录两台仪表的编号和读数，标记无法核实的部分。请接班人优先查找同一编号的原始记录。'][j]}</p>
 <div class="actions">${b('问 AI 导师', 'ask', 'Sparkles')}${b('记笔记', 'note', 'NotebookPen')}</div><footer>${j ? b('上一节', 'lesson:' + (j - 1), 'ChevronLeft') : link('课程目录', 'chapter')}${b(j < 2 ? '下一节' : '去写作业', j < 2 ? 'lesson:' + (j + 1) : 'work', 'ArrowRight', 'primary')}</footer></article></div>`;
}
function work() {
  return (
    head('交接记录', course + '　/　第 1 章　传感器信号') +
    `<div class="grid"><section class="box"><div class="bar"><h2>${s.submitted ? '已提交版本 v2' : '修订草稿'}</h2>${tag(s.submitted ? '已重交' : '基于作品 v1')}</div><p>写出读数差异、判断依据和下一班需要复核的事项。</p><label>我的作品<textarea id="draft" ${s.submitted ? 'readonly' : ''}>${esc(s.draft)}</textarea></label><small id="saved">${s.submitted ? '已收到 v2，原提交记录保留' : '仅在本次设计预览内暂存'}</small><footer>${go('返回讲义', 'read')}${s.submitted ? go('回到首页', 'student') : b('确认重交', 'send', '', 'primary')}</footer></section><div>${box('教师反馈', '<small>张老师 · ' + (s.reviewed ? '最新反馈' : '作品 v1') + '</small><p>' + esc(s.comment) + '</p>' + b('请 AI 给出提示', 'ask', 'Sparkles'))}</div></div>`
  );
}
const classNames = ['机电一体化系统 · 01 班', '计算机应用基础 · 02 班'];
function pending() {
  return list(
    !s.reviewed
      ? row(
          'FilePenLine',
          '林晓 · 交接记录',
          classNames[0],
          'grade',
          tag(s.submitted ? '重交 v2' : '初交 v1', 'gold'),
          'gold',
        )
      : '',
    row(
      'MessageSquareText',
      '陈宁 · 如何核对编号？',
      classNames[0],
      'help',
      tag(s.replied ? '已回应' : '待答疑'),
      'blue',
    ),
  );
}
function teacher() {
  return (
    head(
      '教学工作台',
      '2026 年秋季学期　·　责任教师',
      link('进入备课', 'prep', 'NotebookPen', 'primary'),
    ) +
    `<div class="grid"><div class="stack">${box('需要我处理', pending(), go('待批作业', 'queue'))}${hero(course, '第 1 章　传感器信号 · ' + (s.published ? '已发布 v3' : '草稿 v3'), '查看章节', 'prep')}</div><div class="stack">${box('今日教学', '<small>12 月 23 日　星期三</small>' + slot('仪表读数研讨', '18:00', 'live') + slot('项目反馈', '20:00', 'analysis'))}${box('学生跟进', `<p>${s.replied ? '你已回复编号核对问题，等待学员反馈。' : '一名学生在交接环节主动求助，等待你核对缺项。'}</p>` + b(s.replied ? '查看回应' : '查看求助', 'help', '', 'link'))}</div></div>`
  );
}
function queue() {
  return (
    head('待批作业', '仅当前任教班级 · 未公布的评价仅教师可见') +
    box(
      '作品列表',
      list(
        ...classNames.map((n, j) =>
          s.filter === '全部教学班' || s.filter === n
            ? row(
                'FilePenLine',
                j ? '陈宁 · 表格数据整理' : '林晓 · 交接记录',
                n,
                j ? 'second' : 'grade',
                tag(
                  j
                    ? s.second
                      ? '已反馈'
                      : '初交 v1'
                    : s.reviewed
                      ? '已反馈'
                      : s.submitted
                        ? '重交 v2'
                        : '初交 v1',
                  j ? 'blue' : 'gold',
                ),
                j ? 'blue' : 'gold',
              )
            : '',
        ),
      ),
      `<select aria-label="筛选教学班" id="filter">${['全部教学班', ...classNames].map((x) => '<option ' + (x === s.filter ? 'selected' : '') + '>' + x + '</option>').join('')}</select>`,
    )
  );
}
const backGrade = () => (role === 2 ? 'assistant' : 'queue');
function grade() {
  return (
    head('交接记录', classNames[0] + '　·　林晓', go('返回列表', backGrade())) +
    `<div class="equal">${box('学生作品', '<p>' + esc(s.submitted ? s.draft : '08:20 读取仪表 A01，读数 18。08:30 读数升至 22，08:40 回到 18。') + '</p>' + (s.submitted ? '<details><summary>对照 v1</summary><p>08:20 读取仪表 A01，读数 18。08:30 读数升至 22，08:40 回到 18。</p></details>' : '') + '<h3>评价依据</h3><p>原始记录可核实，能区分观察与推测，说明交接建议。</p>', tag(s.submitted ? '重交 v2' : '初交 v1'))}${box('给学生的反馈', '<label>下一步建议<textarea id="comment">' + esc(s.commentDraft ?? s.comment) + '</textarea></label><small>仅向林晓反馈，正式成绩不变。</small><footer>' + b('返回列表', backGrade()) + b('预览反馈', 'reviewComment', '', 'primary') + '</footer>')}</div>`
  );
}
function prep() {
  return (
    head(
      '章节备课',
      classNames[0] + '　/　第 1 章　传感器信号',
      tag(s.published ? '学生可见 v3' : '学生可见 v2'),
    ) +
    `<div class="grid">${box('传感器信号与读数', '<label>学习目标<textarea id="brief" ' + (s.published ? 'readonly' : '') + '>' + esc(s.brief) + '</textarea></label>' + row('FileText', '仪表读数讲义', '引自讲义 v2 · 第 1 章', 'source') + (s.prepared ? '<p class="tip">练习草稿　先遮住仪表编号观察数值，再显示编号。你的判断发生了什么变化？</p>' : '') + '<footer>' + (s.published ? go('返回工作台', 'teacher') : b('生成练习草稿', 'generate', 'Sparkles') + b('审核发布', 'publish', '', 'primary')) + '</footer>', tag(s.published ? '已发布' : '草稿 v3', 'gold'))}<div>${box('发布范围', '<strong>机电一体化系统 · 01 班</strong><p>仅更新本章。已有作品和成绩保留，其他教学班不受影响。</p>' + go('课堂与互动', 'live'))}</div></div>`
  );
}
function simple(t, d, content, extra = '') {
  return head(t, d) + `<div class="equal">${content}${extra}</div>`;
}
function admin() {
  return (
    head(
      '教学班管理',
      '示例学院　/　2026 年秋季 · 本机构',
      b('新建教学班', 'create', 'Plus', 'primary'),
    ) +
    box(
      '查询教学班',
      '<form id="find"><label>班号或课程名称<input name="query" placeholder="输入班号或课程名称" value="' +
        esc(s.q || '') +
        '"></label><button class="primary">' +
        ico('Search') +
        '查询</button></form><div id="results">' +
        (s.q === undefined
          ? '<p class="empty">选择查询范围后，点击查询显示教学班。</p>'
          : results()) +
        '</div>',
    )
  );
}
function results() {
  const hits = classNames
    .map((n, j) => [n, '33008040002' + (3 + j) + '01', j ? '周老师' : '张老师', j ? 26 : 18])
    .filter((r) => r.slice(0, 2).join('').includes(s.q));
  return hits.length
    ? '<table><thead><tr><th>教学班</th><th>辅导教师</th><th>人数</th><th>操作</th></tr></thead><tbody>' +
        hits
          .map(
            (r) =>
              '<tr><td>' +
              r[0] +
              '<small>' +
              r[1] +
              '</small></td><td data-label="辅导教师">' +
              r[2] +
              '</td><td data-label="人数">' +
              r[3] +
              '</td><td>' +
              b('维护学生', 'students:' + r[1], '', 'link') +
              b('安排教师', 'staff:' + r[1], '', 'link') +
              b('修改', 'edit:' + r[1], '', 'link') +
              b('删除', 'del:' + r[1], '', 'link danger') +
              '</td></tr>',
          )
          .join('') +
        '</tbody></table>'
    : '<p class="empty">没有找到匹配的教学班，请核对学期或班号。</p>';
}
function login() {
  return (
    '<div class="login"><div>' +
    logo +
    '<h1>登录学习空间</h1><p>设计样例，无需输入真实账号或密码。</p><label>账号<input disabled value="演示学员"></label><label>密码<input disabled value="••••••••"></label>' +
    link('登录预览', 'student', '', 'primary') +
    b('其他身份', 'review', '', 'link') +
    '</div></div>'
  );
}
const screens = {
  student,
  chapter,
  read,
  work,
  teacher,
  queue,
  grade,
  prep,
  admin,
  login,
  courses: () => courses(),
  teachcourses: () => courses(true),
  plan: () =>
    simple(
      '学习计划',
      '12 月 21 日至 27 日',
      calendar(),
      box(
        '可加入计划',
        '<strong>回顾本周错题</strong><p>建议今晚 20:30 复练。调整个人计划不会改变课程期限。</p>' +
          b(s.planned ? '移出今天' : '安排到今天', 'planToggle', 'CalendarPlus', 'primary'),
      ),
    ),
  feedback: () =>
    head('教师反馈', '从反馈返回原作品，保留每次提交。') +
    box(
      '机电一体化系统',
      row(
        'MessageSquareText',
        '交接记录',
        esc(s.comment),
        'work',
        tag(s.submitted ? '已重交' : '待修改'),
      ),
    ),
  ai: () =>
    simple(
      'AI 辅导',
      course + '　/　传感器信号与读数',
      box(
        '核对思路',
        '<p>为什么不能把 18、22、18 直接连起来比较？</p><div class="tip">先找三次读数的仪表编号。中间那一次和另外两次来自同一台仪表吗？试着只保留同一编号的记录。</div><p>' +
          go('回到讲义依据 · v2', 'read') +
          '</p>' +
          b('再给一个提示', 'hint', 'Lightbulb'),
      ),
      box(
        '还需要帮助？',
        '<p>可以直接把问题交给老师。私人辅导内容不会随问题发送。</p>' +
          b('向老师求助', 'request', 'MessageSquareText', 'primary') +
          '<footer>' +
          go('返回原活动', s.source) +
          '</footer>',
      ),
    ),
  project: () =>
    simple(
      '小组项目',
      '机电一体化系统　/　异步交接',
      box(
        '核对异常读数',
        '<p>上一班留下了三条记录。请核对仪表编号，写出你确认的事实和仍待查证的疑问。</p><label>我的交接记录<textarea id="text">' +
          esc(s.text) +
          '</textarea></label>' +
          b(s.project ? '已交接 · 查看' : '预览交接', 'handoff', '', 'primary'),
      ),
      box(
        '学习伙伴',
        '<p>可以从讲义找依据，或选择学习伙伴和支持助手接续指导。随时可以停止并手工完成。</p>' +
          b('查看指导', 'partner', 'Sparkles') +
          '<footer>' +
          go('查阅讲义', 'read') +
          '</footer>',
      ),
    ),
  growth: () =>
    head('学习档案', '仅当前学号 · 个人学习证据') +
    box(
      '机电一体化系统',
      list(
        row('FileText', '交接记录', s.submitted ? 'v1 → v2 · 已修订' : 'v1 · 已收到反馈', 'work'),
        row('NotebookPen', '个人笔记', esc(s.note || '还没有笔记'), 'note'),
        row('RotateCcw', '表格数据整理', '基础练习 · 复习', 'quiz', '', 'blue'),
      ),
    ),
  assistant: () =>
    head('辅导工作台', classNames[0] + '　·　辅导教师') +
    box('批改与答疑', pending(), go('学生跟进', 'support')),
  support: () =>
    head('学生跟进', '限任教课程 · 私密求助') +
    box(
      '跟进事项',
      row(
        'MessageSquareText',
        '陈宁 · 如何核对编号？',
        classNames[0],
        'help',
        tag(s.replied ? '已回应' : '待答疑'),
      ),
    ),
  live: () =>
    simple(
      '课堂与互动',
      course,
      box(
        '仪表读数研讨',
        '<p>请学员先比较读数，再说明还需要核对的字段。</p>' +
          b(s.live ? '查看课堂结果' : '预览派发', 'dispatch', 'Presentation', 'primary'),
        tag(s.live ? '已派发' : '未派发'),
      ),
      box(
        '课堂材料',
        row('FileText', '仪表读数讲义', '固定版本 v2', 'source') + go('返回原章', 'prep'),
      ),
    ),
  analysis: () =>
    simple(
      '学习分析',
      classNames[0],
      box(
        '目标复盘',
        '<strong>区分观察事实和推测</strong><p>同一作品需有前后两次提交才能对照。' +
          (s.submitted ? '林晓已提交修订。' : '尚无修订样本。') +
          '</p>' +
          go('核对作品', 'grade'),
      ),
      box(
        '主动求助',
        row('MessageSquareText', '陈宁 · 仪表编号', '依据学生主动提供的信息', 'help'),
      ),
    ),
  classroom: () =>
    head('班级支持', '班主任　/　授权状态') +
    box(
      '尚未开放跨课程学情',
      '<p>当前没有获批的跨课程访问范围。</p>' + b('预览获批后的流程', 'scope', 'Users'),
    ),
  platform: () =>
    head('机构管理', '系统管理员　/　平台范围') +
    box('机构列表', row('Building2', '示例学院', '机构编码 3300804', 'org', tag('启用'))),
  research: () =>
    head('研究项目', '独立授权空间 · 合成样本') +
    box(
      '异步项目学习观察',
      '<p>需核实研究授权、同意范围和有效配对。当前不提供成效结论。</p>' +
        b('检查取证范围', 'consent', 'ShieldCheck'),
    ),
};
const journeys = [
  ['中断后续学', 'student', 'read', 'work', 'feedback'],
  ['跨班反馈', 'teacher', 'queue', 'grade', 'feedback', 'work'],
  ['备课发布', 'teachcourses', 'prep', 'live', 'analysis'],
  ['异步实践', 'project', 'ai', 'read', 'growth'],
  ['授权边界', 'assistant', 'classroom', 'admin', 'platform', 'research'],
];
let path = Number(params.get('flow')) || 0;
if (!journeys[path]) path = 0;
function guide() {
  const [, ...steps] = journeys[path];
  return (
    '<div class="guide"><div class="bar"><strong>流程草图 · ' +
    journeys[path][0] +
    '</strong>' +
    b('看高保真', 'high', '', 'link') +
    '</div><div class="actions">' +
    steps
      .map((k, j) => link(j + 1 + ' ' + routes[k][0], k, '', k === id ? 'primary' : 'btn'))
      .join('') +
    b('异常状态', 'fault', 'AlertCircle', 'btn') +
    '</div></div>'
  );
}
function modal(title, html, foot = '') {
  dialog.innerHTML =
    '<div class="bar"><h2 id="dlg">' +
    title +
    '</h2>' +
    b('', 'close', 'X', 'icon', '关闭') +
    '</div>' +
    html +
    (foot ? '<footer>' + b('取消', 'close') + foot + '</footer>' : '');
  if (!dialog.open) dialog.showModal();
  else dialog.querySelector('button').focus();
  dialog.scrollTop = 0;
}
function preview() {
  modal(
    'R7 · 设计评审',
    '<small>全部为合成样例，操作仅在本页演示。刷新后重置。</small><h3>品牌方向</h3><div class="choices">' +
      ['jade', 'ink', 'tea']
        .map((c, j) =>
          b(
            '<i class="' + c + '"></i>' + ['江南青 · 推荐', '墨蓝 · 紧凑', '陶土 · 阅读'][j],
            'style:' + c,
            '',
            style === c && !wire ? 'selected' : 'btn',
          ),
        )
        .join('') +
      '</div><h3>低保真交互旅程</h3><div class="actions">' +
      journeys.map((v, j) => b(v[0], 'flow:' + j)).join('') +
      '</div><h3>高保真页面</h3>' +
      roles
        .map(
          (r, j) =>
            '<div class="role"><strong>' +
            r +
            '</strong><div>' +
            Object.keys(routes)
              .filter((k) => routes[k][2] === j)
              .map((k) => b(routes[k][0], 'show:' + k, '', 'link'))
              .join('') +
            '</div></div>',
        )
        .join('') +
      '<div class="actions">' +
      b('状态演练', 'fault', 'CircleHelp') +
      b('重置样例', 'reset', 'RotateCcw') +
      '<a href="start.html" class="link">评审总览</a>' +
      '</div>',
  );
}
function toast(t) {
  clearTimeout(timer);
  $('#notice').textContent = t;
  timer = setTimeout(() => ($('#notice').textContent = ''), 3200);
}
const confirmBtn = (t, k) => b(t, k, '', 'primary');
const question = (key, t, body, action) => modal(t, '<p>' + body + '</p>', confirmBtn(action, key));
const input = (field, t, v = '') =>
  '<label>' + t + '<textarea id="' + field + '" maxlength="1000">' + esc(v) + '</textarea></label>';
const brief = (t, d) => modal(t, '<p>' + d + '</p>' + b('知道了', 'close'));
function run(action) {
  const [k, v] = action.split(':');
  if (routes[k]) {
    page(k);
    return;
  }
  switch (k) {
    case 'menu':
      if (innerWidth < 960) {
        document.body.classList.toggle('opened');
        $('.icon').setAttribute('aria-expanded', document.body.classList.contains('opened'));
        if (document.body.classList.contains('opened')) $('nav a').focus();
      } else {
        compact = !compact;
        render(false);
      }
      return;
    case 'close':
      return dialog.close();
    case 'review':
      return preview();
    case 'account':
      return modal(
        names[role],
        '<p>' +
          roles[role] +
          ' · 示例学院</p>' +
          b('切换预览身份', 'review', 'Users') +
          ' ' +
          link('退出预览', 'login', 'LogOut', 'btn'),
      );
    case 'inbox':
      return modal(
        '通知',
        role === 0
          ? row('MessageSquareText', '交接记录有反馈', '张老师', 'work')
          : '<p>暂无新通知</p>',
      );
    case 'style':
      style = v;
      wire = false;
      render(false);
      return;
    case 'flow':
      wire = true;
      path = +v;
      page(journeys[path][1]);
      return;
    case 'show':
      wire = false;
      s.source = 'student';
      s.assist = false;
      page(v);
      return;
    case 'high':
      wire = false;
      render(false);
      return;
    case 'reset':
      s = init();
      wire = false;
      page('student');
      return;
    case 'day':
      s.day = +v;
      break;
    case 'tab':
      s.tab = +v;
      break;
    case 'lesson':
      s.lesson = +v;
      page('read');
      return;
    case 'planToggle':
      s.planned = !s.planned;
      s.day = 2;
      break;
    case 'ask':
      s.source = id;
      page('ai');
      return;
    case 'send':
      if (!s.draft.trim()) return toast('请填写交接记录');
      if (s.draft === init().draft)
        return brief('草稿还没有改动', '请根据反馈补充记录，再提交新版本。');
      return question(
        'submit',
        '提交修订 v2？',
        esc(s.draft) + '<br>保留原版 v1，仅本页演示。',
        '提交 v2',
      );
    case 'submit':
      s.submitted = true;
      s.reviewed = false;
      toast('修订已收到 · v2');
      break;
    case 'reviewComment':
      if (!s.commentDraft?.trim() && s.commentDraft !== undefined) return toast('请填写反馈');
      return question('commentOk', '确认发给林晓？', esc(s.commentDraft ?? s.comment), '发送反馈');
    case 'commentOk':
      s.reviewed = true;
      s.comment = s.commentDraft ?? s.comment;
      delete s.commentDraft;
      page(backGrade());
      toast('演示反馈已发出');
      return;
    case 'generate':
      s.prepared = true;
      toast('已载入示例草稿，待教师审核');
      break;
    case 'publish':
      if (!s.brief.trim()) return toast('请先填写学习目标');
      return question(
        'publishOk',
        '审核章节 v3',
        classNames[0] + '<br>' + esc(s.brief) + '<br>引用讲义 v2 · 发布前学生仍看到章节 v2。',
        '确认发布',
      );
    case 'publishOk':
      s.published = true;
      toast('章节 v3 已发布至示例班');
      break;
    case 'source':
      return brief(
        '仪表读数讲义 · v2',
        '先核对时间和仪表编号，再比较同一编号的两次读数。缺项请标注并核实。',
      );
    case 'help':
      return s.replied
        ? brief('我的回应', esc(s.reply))
        : modal(
            '陈宁 · 私密求助',
            '<p>编号模糊时能直接比较吗？</p>' +
              input('reply', '给陈宁的建议', '先标注缺项，再向交接人核实原始记录。'),
            confirmBtn('仅回复陈宁', 'replyOk'),
          );
    case 'replyOk':
      s.reply = $('#reply').value;
      if (!s.reply.trim()) return;
      s.replied = true;
      break;
    case 'second':
      return modal(
        '陈宁 · 表格数据整理',
        '<p>02 班　/　作品 v1</p><p>我按日期筛选了本周记录，把空白值单独标记。</p>' +
          input('second', '教师反馈', s.second || ''),
        confirmBtn('反馈给陈宁', 'secondOk'),
      );
    case 'secondOk':
      s.second = $('#second').value;
      if (!s.second.trim()) return;
      toast('本页已保存示例反馈');
      break;
    case 'dispatch':
      return s.live
        ? brief('课堂结果', '正在等待学生提交，当前没有结果。')
        : question('liveOk', '派发课堂任务？', classNames[0] + ' · 仪表读数研讨', '确认派发');
    case 'liveOk':
      s.live = true;
      break;
    case 'hint':
      return brief('提示 2', '把来源为 B02 的那条记录单独列出。A01 剩下哪两次读数？');
    case 'request':
      return modal(
        '向教师求助',
        input('requestText', '只发送以下问题，不附带对话') + '<small>关联本章讲义 v2</small>',
        confirmBtn('确认转交', 'requestOk'),
      );
    case 'requestOk':
      if (!$('#requestText').value.trim()) return $('#requestText').focus();
      return brief('已模拟转交', '仅教师可以读取这条问题。可以继续原活动。');
    case 'partner':
      return modal(
        '学习伙伴 → 支持助手',
        '<p>请确认中间读数的仪表编号与另两次是否相同。</p>' + b('停止指导，手工完成', 'close'),
        confirmBtn('继续看提示', 'hint'),
      );
    case 'handoff':
      if (!s.text.trim()) return toast('请先填写交接记录');
      return question(
        'handoffOk',
        '仅向小组展示以下内容',
        esc(s.text),
        s.project ? '返回' : '确认交接',
      );
    case 'handoffOk':
      s.project = true;
      break;
    case 'note':
      return modal(
        '个人笔记',
        input('memo', lessons[s.lesson] + ' · 仅本人', s.note),
        confirmBtn('保存笔记', 'saveNote'),
      );
    case 'saveNote':
      s.note = $('#memo').value;
      toast('已在本页暂存');
      break;
    case 'quiz':
      return modal(
        '表格数据整理 · 自测',
        '<p>只查看某一天的数据，同时保留其他日期的行，应该使用什么？</p>' +
          b('删除其他行', 'wrong') +
          ' ' +
          b('筛选日期', 'right'),
      );
    case 'wrong':
      return modal('再想一想', '<p>删除会改变原始数据。</p>' + b('重新练习', 'quiz'));
    case 'right':
      s.checked = true;
      render(false);
      return brief('回答正确', '筛选仅改变当前可见范围，原始数据仍然保留。');
    case 'search':
      return modal(
        '按课程查找',
        '<label>课程名称<input id="lookup" type="search"></label><div id="matches">' +
          [course, comp]
            .map((x, j) =>
              row(
                'BookOpen',
                x,
                '秋季学期',
                role === 1 ? (j ? 'queue' : 'prep') : j ? 'quiz' : 'chapter',
              ),
            )
            .join('') +
          '</div>',
      );
    case 'scope':
      return modal(
        '合成授权情境 · 仅所负责班级',
        row('Users', '示例一班 · 1 项待跟进', '核对计划 → 联系 → 复核恢复', 'follow') +
          '<p>仅展示进度与已授权事项。无私人对话、笔记或研究数据。</p>',
      );
    case 'follow':
      return brief(
        '跟进记录',
        '12 月 21 日 · 学员选择补学时间。12 月 23 日 · 待本人确认恢复情况。',
      );
    case 'consent':
      return brief('暂不取证', '未提供研究授权和有效同意。拒绝或退出均不影响正常学习。');
    case 'org':
      return brief(
        '示例学院 · 3300804',
        '查看机构状态与管理员配置。更改机构状态需单独确认作用范围。',
      );
    case 'create':
      return modal(
        '新建教学班',
        '<label>课程名称<input placeholder="查找本机构课程"></label><p>示例学院 · 秋季学期 · 仅预览表单</p>',
      );
    case 'students':
    case 'staff':
    case 'edit':
    case 'del':
      return brief(
        { students: '维护学生', staff: '安排教师', edit: '修改教学班', del: '删除前核对' }[k] +
          ' · ' +
          v,
        {
          students: '当前名册仅限本机构已分班学生。',
          staff:
            '当前辅导教师为' +
            (v.endsWith('301') ? '张老师' : '周老师') +
            '。此处任教不授予编辑权限。',
          edit: '修改名称和班号前检查唯一性。',
          del: '存在名单关联，无法删除。历史记录保留。',
        }[k],
      );
    case 'fault':
      return modal(
        '异常状态演练',
        row('RefreshCw', '连接中断', '保留草稿，恢复后先查回执', 'offline') +
          row('ShieldCheck', '任教权限失效', '退出详情，不保留学生内容', 'lost') +
          row('AlertCircle', '章节已换版', '停止发布，核对版本', 'stale'),
      );
    case 'offline':
      return modal(
        '暂未收到回执',
        '<p>草稿仍在本页。请先核对已提交版本，避免重复提交。</p>' + b('核对版本', 'work'),
      );
    case 'lost':
      return modal(
        '访问范围已变化',
        '<p>当前无法读取学生作品。请重新核对身份。</p>' + b('返回登录', 'login'),
      );
    case 'stale':
      return modal(
        '章节已有新版本',
        '<p>另一位教师已更新章节。本次修改未覆盖原内容。</p>' + b('返回备课核对', 'prep'),
      );
  }
  render(false);
}
document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-do]');
  if (target) {
    const key = target.dataset.do;
    run(key);
    if (!target.isConnected && !dialog.open)
      Array.from(app.querySelectorAll('[data-do]'))
        .find((x) => x.dataset.do === key)
        ?.focus({ preventScroll: true });
    return;
  }
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      dialog.close();
  }
  if (e.target.closest('a')) {
    dialog.close();
    document.body.classList.remove('opened');
    if (e.target.closest('a').hash === '#ai') s.source = 'student';
    if (e.target.closest('a').hash === '#read' && id === 'student') s.source = 'student';
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.body.classList.contains('opened') && !dialog.open) {
    document.body.classList.remove('opened');
    $('.icon').focus();
  }
});
document.addEventListener('input', (e) => {
  const { id: k, value } = e.target;
  if (['draft', 'brief', 'text'].includes(k)) s[k] = value;
  if (k === 'comment') s.commentDraft = value;
  if (k === 'draft') $('#saved').textContent = '已暂存 · 刷新预览后重置';
  if (k === 'lookup')
    document
      .querySelectorAll('#matches button')
      .forEach((btn) => (btn.hidden = !btn.textContent.includes(value)));
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'filter') {
    s.filter = e.target.value;
    render(false);
    $('#filter').focus();
  }
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  s.q = new FormData(e.target).get('query').trim();
  $('#results').innerHTML = results();
});
window.addEventListener('hashchange', () => render());
render();
dialog.addEventListener('close', () => {
  if (!dialog.open) dialog.replaceChildren();
});
