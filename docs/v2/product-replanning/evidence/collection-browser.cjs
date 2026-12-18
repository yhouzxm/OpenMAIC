// Real browser DOM and KnowledgePg commands. Static login/catalog adapters for the isolated SQL fixture only.
const { chromium, expect } = require(process.cwd() + '/node_modules/@playwright/test');
const { readFileSync } = require('node:fs');
module.exports = async function verify({
  tenantId,
  revisionId,
  target,
  otherCourse,
  source,
  course,
  chapter,
  pin,
  material,
  store,
  prof,
  student,
}) {
  const browser = await chromium.launch(),
    errors = [];
  let tokenFailures = [],
    writes = 0,
    denied = 0;
  async function open(role, width) {
    const p = await browser.newPage({ viewport: { width, height: 812 } });
    p.setDefaultTimeout(8000);
    p.on('dialog', (d) => d.accept());
    p.on('pageerror', (e) => errors.push(e.message));
    await p.route('**/*', async (r) => {
      const req = r.request();
      if (req.isNavigationRequest())
        return r.fulfill({ contentType: 'text/html', body: '<main id="tutor"></main>' });
      if (req.url().includes('csrf') && role === 'student' && tokenFailures.length) {
        const status = tokenFailures.shift();
        if (status === 403) denied++;
        return r.fulfill({ status, json: {} });
      }
      if (req.url().includes('csrf')) return r.fulfill({ json: { csrfToken: 'fixture' } });
      if (req.method() === 'GET')
        return r.fulfill({ json: { rows: [], policy: { enabled: false }, capability: {} } });
      const cmd = req.postDataJSON();
      if (cmd.action === 'SAVE') writes++;
      if (cmd.type === 'KNOWLEDGE' && cmd.action === 'CATALOG')
        return r.fulfill({
          json: {
            documents: [
              {
                pin,
                chapterId: chapter,
                id: material,
                kind: 'MATERIAL',
                title: '合成操作单',
                chapter: 'Guide',
                objective: '读数',
                version: 1,
              },
            ],
          },
        });
      if (cmd.type === 'KNOWLEDGE' && cmd.action === 'PLAN')
        return r.fulfill({ json: { sources: [] } });
      if (cmd.type === 'PRACTICE_PATH' && role === 'student')
        return r.fulfill({
          json: await store.practice(
            student,
            req.url().endsWith('/' + target) ? target : source,
            cmd,
            req.headers()['x-zhiban-command'],
          ),
        });
      if (cmd.type !== 'COLLECTION') throw Error('Unexpected request');
      try {
        const data = await store.collection(
          role === 'student' ? student : prof,
          req.url().endsWith('/' + target) ? target : source,
          cmd,
          req.headers()['x-zhiban-command'],
        );
        return r.fulfill({ json: data });
      } catch (e) {
        errors.push(e.code || e.message);
        return r.fulfill({ status: 409, json: {} });
      }
    });
    await p.goto(
      'https://localhost/zhiban/tutor?' +
        new URLSearchParams({ role, tenant: tenantId, offering: source, course }) +
        '#collection',
    );
    for (const suff of ['css', 'js'])
      await p[suff === 'css' ? 'addStyleTag' : 'addScriptTag']({
        content: readFileSync('app/zhiban/local/tutor.' + suff, 'utf8'),
      });
    return p;
  }
  try {
    const p = await open('student', 375),
      lib = p.locator('.kb-library');
    const create = async (kind, title) => {
      await lib.getByLabel('新建类型').selectOption(kind);
      await lib.getByText('新建记录', { exact: true }).click();
      await lib.getByLabel('标题', { exact: true }).fill(title);
    };
    await create('NOTE', '编号顺序');
    await lib.getByLabel('私人笔记或收藏理由').fill('只给自己看');
    tokenFailures = [503, 503];
    await lib.getByText('保存到本人档案').click();
    await expect(p.getByText(/本次未提交/)).toBeVisible();
    expect(writes).toBe(0);
    await expect(lib.getByLabel('私人笔记或收藏理由')).toHaveValue('只给自己看');
    tokenFailures = [503];
    await lib.getByText('保存到本人档案').click();
    await expect(lib).toContainText('编号顺序');
    expect(writes).toBe(1);
    await lib.getByText(/我的文字作品与教师反馈/).click();
    await lib.locator('summary').filter({ hasText: '模拟交接 · 任务' }).click();
    await expect(lib.getByText('公开反馈 · 请补充单位')).toBeVisible();
    await expect(lib.getByText('复核后补充单位')).toBeVisible();
    await lib.getByText('以后一份作品写反思').click();
    await expect(lib.getByLabel('本人文字作品')).toHaveValue(revisionId);
    await lib.getByLabel('标题', { exact: true }).fill('模拟交接复盘');
    console.log(
      'PASS same-task revision comparison and public feedback to learner-selected reflection',
    );
    await lib.getByLabel('同章任务').selectOption({ label: '模拟交接 v1' });
    await lib.getByLabel('个人贡献及前后变化').fill('第二次核对了仪表编号');
    await lib.getByLabel('作品说明与反思').fill('交接前复查单位');
    await lib.getByText('保存到本人档案').click();
    const pick = (scope) => scope.locator('summary').filter({ hasText: '模拟交接复盘' });
    await pick(lib).click();
    const download = p.waitForEvent('download');
    download.catch(() => {});
    await pick(lib).locator('..').getByText('导出此项说明').click();
    const exported = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
    expect(exported.title).toBe('模拟交接复盘');
    expect(exported.submission).toBe(revisionId);
    expect(JSON.stringify(exported)).not.toMatch(/我的原文|只给自己看/);
    await pick(lib).locator('..').getByText('仅向本班教师分享说明').click();
    await expect(pick(lib)).toContainText('已交任课教师');
    const t = await open('teacher', 1440),
      staff = t.locator('.kb-library');
    await pick(staff).click();
    await expect(staff).not.toContainText('编号顺序');
    await expect(staff).not.toContainText('我的原文');
    await staff.getByLabel('说明核对意见或建议补充的证据').fill('补充时间标注');
    await staff.getByText('提交教师意见').click();
    await expect(pick(staff)).toContainText('教师已核对');
    await lib.getByText('刷新记录').click();
    await expect(pick(lib)).toContainText('教师已核对');
    await pick(lib).click();
    await expect(lib).toContainText('补充时间标注');
    await pick(lib).locator('..').getByText('撤回授权').click();
    await expect(pick(lib)).toContainText('仅本人');
    await staff.getByText('刷新记录').click();
    await expect(pick(staff)).toHaveCount(0);
    // Exercise the shipped archive renderer with synthetic course list + existing SQL-backed commands.
    const code = readFileSync('app/zhiban/local/workspace.js', 'utf8');
    const snippet = code.slice(
      code.indexOf('function studentArchive()'),
      code.indexOf('if (!teaching) panel.append(studentArchive()'),
    );
    await p.addScriptTag({
      content: `(()=>{
      const tenant='${tenantId}',controllers=new Set(),dead=false,rows=[];
      const request=async()=>({rows:[{id:'${source}',mode:'STUDENT',name:'演练班',course_id:'${course}',course_name:'合成课程'},{id:'${target}',mode:'STUDENT',name:'实验班',course_id:'${otherCourse}',course_name:'计算机应用基础'}]});
      const el=(k,t)=>{const n=document.createElement(k);if(t)n.textContent=t;return n};
      const button=(s,f)=>{const n=el('button',s);n.onclick=()=>f();return n},link=t=>el('a',t),courseHref=()=>'/';
      const supportFetch=async(path,cmd,signal)=>{
        const resp=await fetch(path,{method:'POST',signal,headers:{'x-zhiban-command':crypto.randomUUID()},body:JSON.stringify(cmd)});
        if(!resp.ok)throw Error();
        return resp.json();
      };
      ${snippet}
      const a=studentArchive();a.id='trial-archive';document.body.append(a);
    })()`,
    });
    const arch = p.locator('#trial-archive');
    await arch.getByText('我的学习档案').click();
    await arch.getByText('合成课程 · 演练班').click();
    await arch.getByText('查看修订与反馈 · 模拟交接', { exact: true }).click();
    await expect(arch.getByText(/第 1 次提交.*请补充单位/)).toBeVisible();
    await expect(arch.getByText(/第 2 次提交.*此版暂无公开反馈/)).toBeVisible();
    await arch
      .getByText(/自测 v1 · 关联版本 1/)
      .first()
      .click();
    await expect(arch.getByText(/延迟练习 第 2 轮/).first()).toBeVisible();
    console.log(
      'PASS independent transfer and delayed rounds rendered separately from task revisions',
    );
    const [noteFile] = await Promise.all([
      p.waitForEvent('download'),
      arch.getByText('下载私人笔记 · 编号顺序').click(),
    ]);
    const privateNote = JSON.parse(readFileSync(await noteFile.path(), 'utf8'));
    expect(privateNote.note.text).toBe('只给自己看');
    expect(privateNote.note.pin).toBe(pin);
    console.log('PASS separate private note download with source pin');
    const checks = arch.getByRole('checkbox');
    await arch.getByText('计算机应用基础 · 实验班').click();
    await expect(checks).toHaveCount(3);
    await arch.getByLabel(/模拟交接复盘 · 我的作品/).check();
    await arch.getByLabel(/表格核对 · 我的作品/).check();
    await arch.getByText('上移').click();
    const [save] = await Promise.all([
      p.waitForEvent('download'),
      arch.getByText('导出选中说明').click(),
    ]);
    const selected = JSON.parse(readFileSync(await save.path(), 'utf8'));
    expect(selected.works.map((r) => r.title)).toEqual(['表格核对', '模拟交接复盘']);
    expect(JSON.stringify(selected)).not.toMatch(/我的原文|只给自己看|补充时间标注/);
    console.log(
      'PASS two-course archive renderer, selection order, SQL export without private note, opinion or original',
    );

    const inspect = async (data) => {
      await arch.getByLabel('选择本人作品集文件').setInputFiles({
        name: 'works.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(data)),
      });
      await arch.getByText('核对携带文件', { exact: true }).click();
    };
    await inspect(selected);
    await expect(arch).toContainText('2 项与本人当前记录一致');
    await inspect({ ...selected, works: [{ ...selected.works[0], description: '篡改' }] });
    await expect(arch).toContainText('核对未通过');
    console.log('PASS current identity portable recheck and local tamper refusal');
    await lib.getByText('英语专项学习路径', { exact: true }).click();
    const training = lib.locator('summary').filter({ hasText: '英语专项学习路径' }).locator('..');
    for (const label of [
      '基础诊断',
      '词汇',
      '语法',
      '阅读理解',
      '长难句',
      '写作修订',
      '翻译',
      '综合模拟',
    ]) {
      await training.getByText('进入' + label, { exact: true }).click();
      await expect(
        lib.locator('details[open]').filter({ hasText: '通用练习，不代表官方题型' }).last(),
      ).toBeVisible();
    }
    await training.getByText('进入基础诊断', { exact: true }).click();
    console.log('PASS eight authorized English sections and integrated rehearsal handoff');
    student.now = Date.now();
    const path = p.locator('.kb-path');
    const press = async (name) => path.getByRole('button', { name, exact: true }).click();
    const english = lib.locator('summary').filter({ hasText: '基础诊断合成练习' });
    if (!(await english.locator('..').evaluate((e) => e.open))) await english.click();
    await english.locator('..').getByText('检查配套自测与复习').click();
    await press('No change');
    await path.getByLabel('我遇到的困难').selectOption('概念理解');
    await press('确认或修正');
    await press('It got warmer');
    await press('Production increased');
    await press('加入个人计划');
    await expect(path.getByText('调整复习时间')).toBeVisible();
    student.now += 9 * 86400000;
    await press('刷新练习');
    await press('A rise');
    await expect(path).toContainText('延迟题均答对');
    await path.locator('.kb-review summary').first().click();
    await path.getByLabel('搜索错题').fill('reading went up');
    await expect(path.locator('.kb-review')).toContainText('What happened');
    console.log(
      'PASS English synthetic practice via bound course, correction, variant, transfer, opt-in delayed review and lookup',
    );
    const single = path.locator('.kb-review details').first();
    await single.locator('summary').first().click();
    await single.getByText('核对我的原选择').click();
    await single.getByText('核对单次错因').click();
    await single.getByLabel('只标记这次错答').selectOption('情境应用');
    await single.getByText('保存这次错因').click();
    await single.getByText('请任课教师核对错因').click();
    await expect(single).toContainText('已交任课教师');
    await staff.getByText('刷新记录').click();
    const mark = staff.locator('summary').filter({ hasText: '逐题错因' });
    await mark.click();
    await staff.getByLabel('建议修正的错因与复练方法').fill('注意动词的方向');
    await mark.locator('..').getByText('提交教师意见').click();
    await expect(mark).toContainText('教师已核对');
    await single.getByText('核对单次错因').click();
    await expect(single).toContainText('注意动词的方向');
    await single.getByText('撤回并自行修正').click();
    await expect(single.getByLabel('只标记这次错答')).toBeVisible();
    console.log('PASS mobile single-error opt-in, teacher advice and withdrawal');
    await arch.getByText('跨课程错题', { exact: true }).click();
    await arch.getByLabel('跨课搜索错题').fill('情境应用');
    await arch.getByRole('button', { name: '查找错题', exact: true }).click();
    await expect(arch).toContainText('已查第 1 至 2 班，匹配 1 次错答');
    console.log(
      'PASS opt-in search matches only the tagged attempt after teacher sharing is withdrawn',
    );
    await arch.getByLabel('跨课搜索错题').fill('reading went up');
    await arch.getByRole('button', { name: '查找错题', exact: true }).click();
    await expect(arch).toContainText('已查第 1 至 2 班，匹配 2 次错答');
    await arch.locator('summary').filter({ hasText: '次错答' }).first().click();
    await arch.getByText('加入考前复习', { exact: true }).first().click();
    await arch.getByText('加入考前复习', { exact: true }).first().click();
    await expect(arch.getByText('移出清单')).toHaveCount(1);
    await arch.getByText('加入考前复习', { exact: true }).nth(1).click();
    await arch.getByText('移到最前').last().click();
    await arch.getByText('移出清单').first().click();
    await arch.getByText('移出清单').click();
    await expect(arch.getByText('本次考前复习清单')).toHaveCount(0);
    console.log('PASS exam checklist add, deduplicate, prioritize and remove');
    await arch.getByLabel('跨课搜索错题').fill('not-in-exercises');
    await expect(arch).not.toContainText('What happened');
    await arch.getByRole('button', { name: '查找错题', exact: true }).click();
    await expect(arch).toContainText('匹配 0 次错答');
    console.log('PASS opt-in cross-course error search and query change clears old results');
    for (const x of [t, p])
      expect(await x.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
        true,
      );
    await staff.getByText('刷新记录').click();
    await expect(mark).toHaveCount(0);
    await staff.getByLabel('新建类型').selectOption('UNIT');
    await staff.getByText('新建记录', { exact: true }).click();
    await staff.getByLabel('标题', { exact: true }).fill('面授后读数补学');
    await staff.getByLabel('同章任务').selectOption({ label: '模拟交接 v1' });
    await staff.getByLabel('补学类型').fill('面授后补学');
    await staff.getByLabel('建议用时').fill('5 分钟，自行安排');
    await staff.getByLabel('短讲义').fill('记录仪表编号，再核对单位。');
    await staff.getByText('分段并预览字幕').click();
    const consent = staff.getByLabel(/已核对分段字幕/);
    await consent.check();
    await staff.getByLabel('短讲义').fill('记录仪表编号，\n再核对单位。');
    await expect(consent).toBeDisabled();
    await expect(consent).not.toBeChecked();
    await staff.getByText('分段并预览字幕').click();
    await consent.check();
    await staff.getByText('保存草稿').click();
    const unit = (s) => s.locator('summary').filter({ hasText: '面授后读数补学' });
    await expect(unit(staff)).toContainText('草稿');
    await lib.getByText('刷新记录').click();
    await expect(lib.getByText('刷新记录')).toBeEnabled();
    await expect(unit(lib)).toHaveCount(0);
    await unit(staff).click();
    await unit(staff).locator('..').getByText('审核并发布').click();
    await expect(unit(staff)).toContainText('已发布');
    await lib.getByText('刷新记录').click();
    await unit(lib).click();
    const unitBody = unit(lib).locator('..');
    await unitBody.getByText('播放字幕短片').click();
    await expect
      .poll(() => unitBody.locator('video').evaluateAll((v) => v[0]?.videoWidth))
      .toBe(896);
    await unitBody.getByText('暂停短片').click();
    await unitBody.getByText('后一段').click();
    await expect(unitBody).toContainText('第 2 段 · 再核对单位。');
    await unitBody.getByText('结束播放').click();
    await p.evaluate(() =>
      Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', {
        value: undefined,
        configurable: true,
      }),
    );
    await unitBody.getByText('播放字幕短片').click();
    await expect(unitBody).toContainText('当前设备无法播放');
    await unitBody.getByText(/分段字幕 · 2 段/).click();
    await expect(unitBody.getByText('再核对单位。', { exact: true })).toBeVisible();
    console.log(
      'PASS edited captions invalidate confirmation, video frames, next segment and media-disabled fallback',
    );
    await expect(unitBody.getByText('打开原任务 · 模拟交接')).toHaveAttribute(
      'href',
      /#activity-[a-f0-9-]{36}$/,
    );
    const [offline] = await Promise.all([
      p.waitForEvent('download'),
      unitBody.getByText('下载本版补学说明').click(),
    ]);
    const plain = readFileSync(await offline.path(), 'utf8');
    expect(plain).toContain('面授后读数补学 v2');
    expect(plain).toContain('记录仪表编号');
    expect(plain).toContain('需联网');
    expect(plain).not.toMatch(/我的原文|只给自己看|补充时间标注/);
    await unitBody.getByText('就目标提问').click();
    await expect(p.getByLabel('课程问题', { exact: true })).toHaveValue('读数');
    await unit(staff).click();
    await unit(staff).locator('..').getByText('撤下并转草稿').click();
    await expect(unit(staff)).toContainText('草稿');
    await unitBody.getByText('下载本版补学说明').click();
    await expect(p.getByText(/版本已变化，请刷新/)).toBeVisible();
    console.log(
      'PASS teacher short unit draft to review, original task, offline version, prompt and stale-download refusal',
    );
    tokenFailures = [403, 403];
    await lib.getByText('刷新记录').click();
    await expect(lib).toHaveCount(0);
    expect(denied).toBe(1);
    expect(errors).toEqual([]);
    console.log(
      'PASS injected token failures: no unsafe retry, preserves input on 503, revocation clears private shelf',
    );
    console.log(
      'PASS 375/1440 browser + SQL fixture: private note, proof, export, share, teacher response, withdrawal',
    );
  } finally {
    await browser.close();
  }
};
