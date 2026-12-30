// Offline review. No session, model call or business write.
const $ = (s) => document.querySelector(s);
const ico = (n) => icons[n] || '';
const brand =
  '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="8" r="5" fill="#eb9e39"/><path d="M2 12Q12 12 18.5 20V36Q12 29 2 28ZM38 12Q28 12 21.5 20V36Q28 29 38 28Z" fill="#09685c"/><path d="M6 20q7 1 12 7m16-7q-7 1-12 7" fill="none" stroke="white" stroke-width="1.5"/></svg>';
const link = (id, text, cls = '', on = false) =>
  `<a href="#${id}" class="${cls}" ${on ? 'aria-current="page"' : ''}>${text}</a>`;
const row = (title, detail, end, icon = '') =>
  `<div class="row">${icon ? '<span class="icon">' + ico(icon) + '</span>' : ''}<div class="desc"><strong>${title}</strong><small>${detail}</small></div>${end}</div>`;
const head = (title, sub, action = '') =>
  `<div class="line"><div><h1>${title}</h1>${sub ? '<p class="sub">' + sub + '</p>' : ''}</div>${action}</div>`;
const section = (title, action = '') => `<div class="section"><h2>${title}</h2>${action}</div>`;
const arrow = ico('ChevronRight');
const lesson = '机电一体化系统',
  other = '计算机应用基础',
  activity = '输送线交接记录';
const queue = [
  [
    '陈同学',
    activity,
    lesson,
    '01 班',
    '修订稿',
    '请补上两次读数的时间和复核办法。',
    '08:00 至 08:10，工件 20 件，脉冲 20 个。10:00 至 10:10，工件 20 件，脉冲 18 个。第二次少了 2 个脉冲。建议下一班先核对计数记录，再检查传感器位置。',
  ],
  [
    '李同学',
    '用电子表格核对库存',
    other,
    '02 班',
    '首次提交',
    '',
    '我新建了账面数、实盘数、差额三列。账面 32 件，实盘 31 件，差额是 −1。',
  ],
  [
    '周同学',
    '传感器读数比较',
    lesson,
    '01 班',
    '首次提交',
    '',
    '第一次计数一致，第二次少了两个脉冲。尚不能确定原因。',
  ],
];
function home() {
  return (
    head('教学工作台', '2026 春季 · 2 个教学班') +
    `<div class="cols"><div>
<section class="box">${section('待批作业', link('queue', '全部 3 份 ' + arrow))}
${queue.map(([n, t, c, b, s], i) => row(t, n + ' · ' + c + ' · <span style="white-space:nowrap">' + b + ' · ' + s + '</span>', link('grade-' + i + '-home', '批改 ' + arrow), 'FileText')).join('')}</section>
<section class="box">${section('学生求助', link('support', '查看求助 ' + arrow))}
${row('脉冲比工件少，能直接判断传感器坏了吗？', '吴同学 · 机电一体化系统 · 01 班', '<span class="flag warm">待回复</span>')}</section>
</div><div>
<section class="box cover"><img alt="" src="../r7-review/landscape.svg"><div class="lead">章节备课</div><h2>第 2 章　信号采集</h2>${link('prep', '继续备课', 'btn')}</section>
<section class="box">${section('任教课程', link('courses', '全部 ' + arrow))}
${row(lesson, '01 班 · 责任教师', link('chapter', '章节 ' + arrow))}
${row(other, '02 班 · 辅导教师', link('queue-1', '待批 ' + arrow))}</section>
</div></div>`
  );
}
function courses() {
  return (
    head('我的课程', '2026 春季') +
    `<div class="box">${section('任教课程')}
${row(lesson, '01 班 · 责任教师', link('chapter', '进入课程', 'action'), 'BookOpen')}
${row(other, '02 班 · 辅导教师', link('queue-1', '查看待批', 'action'), 'BookOpen')}</div>`
  );
}
function queuePage(filter) {
  return (
    head('待批作业', '按教学班查看尚未公布成绩的作品') +
    `<nav class="tabs">${[
      ['queue', '全部 3'],
      ['queue-0', '机电一体化系统 2'],
      ['queue-1', '计算机应用基础 1'],
    ]
      .map(([k, t]) => link(k, t, '', filter === k))
      .join('')}</nav>
<div class="box">${queue.map(([n, t, c, b, s], i) => (filter === 'queue' || filter === (i === 1 ? 'queue-1' : 'queue-0') ? row(n + '　' + t, c + ' · ' + b + ' · ' + s, link('grade-' + i + '-' + filter, '打开评分 ' + arrow, 'action'), 'FileText') : '')).join('')}</div>`
  );
}
function grade(i, origin) {
  const [name, title, course, group, ver, last, body] = queue[i];
  return (
    head(
      title,
      course + ' · ' + group,
      link(
        origin,
        origin === 'results' ? '← 返回课堂结果' : origin === 'home' ? '← 返回工作台' : '← 返回待批',
      ),
    ) +
    `<div class="cols">
<article class="box">${section(name + '的作品', '<small>' + ver + '</small>')}<div class="pad read"><p>${body}</p>
${last ? '<div class="partition"></div><h3>上次反馈</h3><blockquote>' + last + '</blockquote>' : ''}</div></article>
<section class="box pad"><h2>评分与反馈</h2><div class="partition"></div>
<div class="marks"><label>满分 <input type="number" min="1" value="100" style="width:80px" id="max"></label> <label>得分 <input type="number" min="0" style="width:80px" id="score"></label></div>
<p><label>给${name}的反馈<textarea rows="5" id="comment"></textarea></label></p>
<div class="line"><button class="action" id="save">暂存草稿</button><button class="btn" id="preview">发布前预览</button></div><small>暂存后学生不可见</small><div role="status" id="notice"></div></section></div>`
  );
}
function chapter() {
  return (
    head('课程章节', lesson + ' · 01 班 · 责任教师', link('prep', '备课与编排', 'btn')) +
    `<section class="box">${section('第 2 章　信号采集', '<small>学生可见 · 第 2 版</small>')}
${row('传感器与计数', '讲义 · 8 分钟', link('prep', '编辑草稿 ' + arrow), 'BookOpen')}
${row(activity, '作业 · 已发布', link('queue-0', '去批改 ' + arrow), 'FileText')}</section>`
  );
}
function prep() {
  return (
    head('传感器与计数', lesson + ' · 01 班 / 第 2 章　信号采集', link('chapter', '← 返回原章')) +
    `<div class="cols"><article class="box">
${section('讲义草稿', '<small>学生仍在阅读第 2 版</small>')}
<div class="pad read"><span class="lead">学习目标</span><p>看懂两组读数，分清观察结果和待核实的原因。</p>
<h2>为什么两次读数不一样？</h2><p>先看计数，再推测原因。上一次通过了 20 件工件，记录了 20 个脉冲。这一次同样通过 20 件工件，却只记录了 18 个脉冲。</p><blockquote>交接时，你会写“传感器损坏”，还是“少记录了两个脉冲，原因待查”？</blockquote><p>写下你能确认的事实，再向下一班提出一个具体的复核建议。</p></div></article>
<section class="box pad"><div class="pair">${ico('Sparkles')}<h2>AI 备课</h2></div><p><label>希望改进什么？<textarea rows="4">补充一个交接记录的反例，适合初次接触传感器的学员。</textarea></label></p>
<details><summary>参考资料 · 1 份</summary><p>传感器与计数 · 讲义第 2 版</p></details><div class="partition"></div><small>生成会使用模型额度，草稿需另行发布。</small><p><button class="action" id="example">查看示例建议</button></p><div id="notice" role="status"></div></section></div>`
  );
}
function support() {
  return (
    head('学生求助', lesson + ' · 01 班', link('analysis', '查看班级情况 ' + arrow)) +
    `<div class="cols"><article class="box pad"><div class="line"><h2>吴同学</h2><span class="flag warm">待回复</span></div><small>第 2 章 · 输送线交接记录</small><blockquote>脉冲比工件少，能直接判断传感器坏了吗？</blockquote><p><label>回复吴同学<textarea rows="4">先区分你读到的数值和推测。可以查哪一份记录来确认数值？</textarea></label></p><button id="reply" class="btn">预览回复</button><div id="notice" role="status"></div></article>
<section class="box pad"><h2>任务要求</h2><p>对比两次计数，写下时间、差额和下一班需要复核的事项。</p><div class="partition"></div>${link('chapter', '查看原章 ' + arrow)}</section></div>`
  );
}
function analysis() {
  return (
    head('学习分析', lesson + ' · 01 班') +
    `<div class="chips">${link('analysis', '待跟进', '', 'true')}${link('observe', '学生观察')}${link('audit-obj', '复盘改法 ↗')}${link('audit-hist', '记录改法 ↗')}</div><div class="box">${section('待跟进', '<small>近 30 天 · 本班</small>')}
${row('吴同学　提出了求助', activity + ' · 等待教师回复', link('support', '查看求助 ' + arrow, 'action'), 'MessagesSquare')}
<div class="pad"><details><summary>查看统计说明</summary><p>只显示有权限查看的教学记录。未提交不计为零分，进入课堂不代表出勤。学生私人自评不展示。</p></details></div></div>`
  );
}
const labels = {
  observe: '学生观察',
  results: '课堂结果',
  home: '教学工作台',
  courses: '我的课程',
  queue: '待批作业',
  grade: '批改作品',
  chapter: '课程章节',
  prep: '章节备课',
  support: '学生求助',
  analysis: '学习分析',
};
const menus = [
  ['home', 'House'],
  ['courses', 'BookOpen'],
  ['queue', 'ClipboardCheck'],
  ['support', 'MessagesSquare'],
];
const sub = [
  ['chapter', 'ListChecks'],
  ['prep', 'NotebookPen'],
  ['results', 'Presentation'],
  ['analysis', 'ChartNoAxesCombined'],
  ['observe', 'Users'],
];
const drafts = {};
function results(k) {
  const current = k === 'results-1' ? 1 : k === 'results-2' ? 2 : 0;
  const listings = [
    [['输送线交接记录', '陈同学 · 修订稿 · 待批改', link('grade-0-results', '去批改 ' + arrow)]],
    [['读数误差分析', '周同学 · 模拟计算 · 已提交', '<span class="flag warm">待复核</span>']],
    [['第二章课堂小结', '本班可见 · 第 1 版', '<span class="lead">已发布</span>']],
  ];
  return (
    head('课堂结果', lesson + ' · 01 班', link('audit-result', '查看配置改法 ' + arrow, 'action')) +
    `<nav class="tabs">${['正式成果', '实验报告', '课堂小结'].map((n, i) => link(i ? 'results-' + i : 'results', n, '', i === current)).join('')}</nav><div class="box">
${listings[current].map(([t, d, end]) => row(t, d, end, 'FileText')).join('')}</div>
<details class="pad"><summary>成果来源与计分说明</summary><p>只显示已正式提交的成果。课程成绩以教师已发布的结果为准。模拟计算不作仪器实测记录。</p></details>`
  );
}
function observe(k) {
  const second = k === 'observe-1';
  return (
    head('学生观察', lesson + ' · 01 班', link('analysis', '返回待跟进 ' + arrow)) +
    `<nav class="tabs">${link('observe', '观察记录', '', !second)}${link('observe-1', '学习证据', '', second)}</nav>
<section class="box">${section('陈同学', '<small>输送线交接记录 · 第 2 次提交</small>')}
<div class="pad">${second ? '<h3>个人作品</h3><blockquote>第二次少了 2 个脉冲。建议下一班先核对计数记录，再检查传感器位置。</blockquote><p>来源　交接记录修订稿</p>' : '<span class="flag warm">仅教师可见</span><p>第二稿补充了两组读数的时间，给出了核对计数记录的办法。</p><div class="partition"></div><span class="lead">已向本人发布</span><p>你已经补充了时间和复核方法。下次可以再写清楚由谁记录复核结果。</p>'}
</div></section><p class="caption">仅显示获授权的教学记录，缺少证据不表示能力不足。</p>`
  );
}
function render() {
  const k = location.hash.slice(1) || 'home',
    [view, num, ...from] = k.split('-');
  document.querySelectorAll('.bar a').forEach((a) => {
    if (a.hash === '#' + (['audit', 'notes'].includes(view) ? view : 'home'))
      a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (view === 'audit') {
    $('#app').innerHTML = audit(num);
    const current = $('.catalog [aria-current]');
    current.parentElement.scrollTop = current.offsetTop - current.parentElement.clientHeight / 2;
  } else if (view === 'notes') $('#app').innerHTML = notes();
  else {
    const idx = Object.hasOwn(queue, Number(num)) ? Number(num) : 0;
    const origin = from.join('-');
    const nav = ([s, i]) =>
      link(s, ico(i) + labels[s], '', s === (view === 'grade' ? 'queue' : view));
    const content =
      view === 'grade'
        ? grade(
            idx,
            ['queue', 'queue-0', 'queue-1', 'home', 'results'].includes(origin) ? origin : 'queue',
          )
        : view === 'observe'
          ? observe(k)
          : view === 'results'
            ? results(k)
            : view === 'queue'
              ? queuePage(k)
              : ({ home, courses, chapter, prep, support, analysis }[view] || home)();
    const context =
      view === 'grade'
        ? queue[idx][2]
        : ['chapter', 'prep', 'analysis', 'support', 'observe', 'results'].includes(view)
          ? lesson
          : '全部任教班级';
    $('#app').innerHTML =
      `<div class="shell"><aside class="side"><div class="brand">${brand}智伴 · 创学<button aria-label="切换导航" aria-controls="menu" aria-expanded="false" id="toggle">${ico('Menu')}</button></div>
<nav id="menu" aria-label="样稿页面">${menus.map(nav).join('')}<div class="label">机电一体化系统 · 01 班</div>${sub.map(nav).join('')}</nav></aside>
<div><header class="top"><div class="pair">${ico('BookOpen')} <b>${context}</b></div><span>周老师　·　教师</span></header><main>${content}<div class="caption">${link('audit-' + ({ chapter: 'ch', results: 'result', observe: 'observe', prep: 'ai', support: 'home', grade: 'grade', analysis: 'cases', queue: 'queue', courses: 'home' }[view] || 'home'), '查看现状对照 →')}</div></main></div></div>`;
    $('#toggle').onclick = () =>
      $('#toggle').setAttribute('aria-expanded', $('#menu').classList.toggle('show'));
    if (view === 'grade') {
      const max = $('#max'),
        score = $('#score'),
        comment = $('#comment');
      if (drafts[idx]) [max.value, score.value, comment.value] = drafts[idx];
      $('#save').onclick = () => {
        drafts[idx] = [max.value, score.value, comment.value];
        $('#notice').textContent = '已暂存到此样稿，刷新即清除。';
      };
      $('#preview').onclick = () => {
        $('#notice').textContent =
          max.value &&
          max.checkValidity() &&
          score.value &&
          score.checkValidity() &&
          Number(score.value) <= Number(max.value)
            ? '仅预览 · ' +
              queue[idx][0] +
              ' · ' +
              queue[idx][4] +
              ' · ' +
              score.value +
              ' / ' +
              max.value +
              ' 分　' +
              comment.value
            : '请核对满分和得分。';
      };
    }
    if ($('#example'))
      $('#example').onclick = () =>
        ($('#notice').textContent =
          '反例：“设备坏了，明天报修。” 这句话缺少时间和差额，也没有说明如何复核。');
    if ($('#reply'))
      $('#reply').onclick = () =>
        ($('#notice').textContent = '仅吴同学可见 · 未发送　' + $('textarea').value);
  }
  window.scrollTo(0, 0);
}
function audit(id) {
  const item = pages.find((x) => x.id === id) || pages[0];
  let prev = '';
  const directory = pages
    .map((x) => {
      const group = x.group === prev ? '' : '<b>' + x.group + '</b>';
      prev = x.group;
      return group + link('audit-' + x.id, x.name + '<small>' + x.p + '</small>', '', x === item);
    })
    .join('');
  const { name, p, why, plan, check, ref, proto, files } = item;
  const pos = pages.indexOf(item);
  const neighbors = [-1, 1].map((delta) => {
    const next = pages[pos + delta];
    return next
      ? link('audit-' + next.id, delta < 0 ? '← 上一项' : '下一项 →', 'action')
      : '<span></span>';
  });
  return `<main class="audit">${head('逐页检查', 'PG18 隔离教师账号 · ' + pages.length + ' 个页面与状态 · 点击图像看原尺寸', link('notes', '文案取舍 ' + arrow, 'action'))}
<div class="review"><nav aria-label="检查目录" class="catalog box">${directory}</nav>
<article class="box pad"><div class="line"><h2>${name}　<span class="flag warm">${p}</span></h2>${proto ? link(proto, '看改版样稿 ' + arrow, 'action') : ''}</div>
<div class="find"><div><b>现状与问题</b><p>${why}</p></div><div><b>调整方案</b><p>${plan}</p></div></div>
<div class="step"><strong>验收</strong>${check}</div><small>实现定位　${ref}</small>
<nav class="neighbors" aria-label="逐项浏览">${neighbors[0]}<small>${pos + 1} / ${pages.length}</small>${neighbors[1]}</nav>
<div class="pics">${files.map(([f, label]) => `<a href="screens/${f}" target="_blank" rel="noopener"><small>${label}　↗</small><img alt="${name} · ${label} 当前界面" src="screens/${f}"></a>`).join('')}</div></article></div></main>`;
}
function notes() {
  return `<main>${head('提示语怎么处理', '能从标题和按钮读懂的，不重复写。影响成绩、隐私和学生可见范围的，放在操作前。', link('audit', '回到逐页检查', 'action'))}
<section class="box"><div class="section notegrid"><b>现有文案或入口</b><b>出现时机</b><b>改法</b></div>${copy.map(([a, b, c]) => `<div class="row"><div class="notegrid"><p>${a}</p><strong class="lead">${b}</strong><p>${c}</p></div></div>`).join('')}</section></main>`;
}
addEventListener('hashchange', render);
render();
