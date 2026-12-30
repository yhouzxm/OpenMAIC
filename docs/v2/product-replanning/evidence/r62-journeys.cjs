const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs');
const [tenant, course, id, activity, study] = Array.from({ length: 5 }, () => crypto.randomUUID());
(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [375, 1440]) {
      const p = await browser.newPage({ viewport: { width, height: 820 } });
      p.setDefaultTimeout(3200);
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      let mode = 'teacher',
        manage = true,
        withdrawn = false;
      const base = 'https://fixture.invalid/';
      await p.route('**/*', (r) => {
        const path = new URL(r.request().url()).pathname;
        if (r.request().isNavigationRequest())
          return r.fulfill({
            contentType: 'text/html',
            body: '<main id="research"><p role="status"></p></main>',
          });
        if (path.endsWith('/csrf')) return r.fulfill({ json: { csrfToken: 'test' } });
        if (mode === 'research') {
          if (r.request().method() === 'POST') {
            expect(r.request().postDataJSON().type).toBe('STUDY_WITHDRAW');
            withdrawn = true;
          }
          return r.fulfill({
            json: {
              mode: 'STUDENT',
              study: { title: '试点', invitation: '自愿' },
              participant: { revision: 1, consented: true, withdrawn },
            },
          });
        }
        if (mode === 'teacher')
          return r.fulfill({
            json: {
              mode: 'TEACHER',
              canManageContent: manage,
              templatesAvailable: manage,
              chapters: [],
              resources: [],
              materials: [],
              activities: [],
              rows: [],
              published: [],
            },
          });
        if (mode === 'advisor')
          return r.fulfill({
            json: {
              rows: [1, 2].map((i) => ({
                id: String(i),
                group: 'g',
                person: String(i),
                className: '班级',
                course: '课程' + i,
                name: '同名',
                offeringName: '测试',
                tasks: [],
                issues: [],
                outreach: true,
                history:
                  i === 1
                    ? [{ action: 'ACK' }, { action: 'RECOVER' }]
                    : [{ action: 'DONE' }, { action: 'RECOVER' }],
              })),
            },
          });
        const c = {
          id,
          course_id: course,
          name: '测试',
          mode: 'STUDENT',
          course_name: '课程',
          status: 'OPEN',
        };
        return r.fulfill({
          json: {
            rows: path.endsWith('/courses')
              ? [c]
              : path.endsWith('/tasks')
                ? [
                    {
                      ...c,
                      id: activity,
                      offering_id: id,
                      actions: [],
                      title: '知识自测',
                      practice: { errors: 1 },
                      kind: 'QUIZ',
                    },
                  ]
                : [],
            entries: [],
            scope: 'student',
            asOf: Date.now(),
          },
        });
      });
      const script = (file) => fs.readFileSync('app/zhiban/local/' + file + '.js', 'utf8');
      for (manage of [true, false]) {
        await p.goto(base + '?space=' + tenant + '#reuse-outline');
        await p.addScriptTag({ content: script('curriculum') });
        await p.evaluate(
          ([t, id]) =>
            window.zhibanCurriculum.render(
              t,
              { id },
              document.querySelector('main'),
              'teacher',
              () => '/',
            ),
          [tenant, id],
        );
        await expect(p.getByRole('dialog', { name: '教学模板库' })).toHaveCount(manage ? 1 : 0);
      }
      console.log('PASS', width, 'teacher template gate');
      for (mode of ['advisor', 'student']) {
        await p.goto(base + '?mode=' + mode);
        await p.evaluate(() => (window.zhibanPagination = { create: () => ({}) }));
        await p.addScriptTag({
          content: script('workspace').replace(
            "root.replaceChildren(el('p', '正在加载我的课程…', 'muted'));",
            mode === 'advisor' ? 'advisingPanel();return;' : "taskHub('tasks');return;",
          ),
        });
        await p.evaluate(
          (t) => window.zhibanWorkspace.render(t, document.querySelector('main')),
          tenant,
        );
        if (mode === 'advisor') {
          await p.getByText('班级学习支持').click();
          await p.getByText('恢复待复核 · 1').click();
          await expect(p.getByText(/同名 · 课程1/)).toHaveCount(1);
          await expect(p.getByText(/同名 · 课程2/)).toHaveCount(0);
        } else {
          await p.getByRole('button', { name: '全部任务', exact: true }).click();
          await p.getByText('我的学习档案', { exact: true }).click();
          await expect(p.getByText('继续目标练习与复习')).toHaveAttribute(
            'href',
            '/zhiban/student/courses/' +
              course +
              '/tutor?space=' +
              tenant +
              '&offering=' +
              id +
              '#practice-' +
              activity,
          );
        }
        console.log('PASS', width, mode);
      }
      mode = 'research';
      await p.goto(
        base + '?' + new URLSearchParams({ tenant, offering: id, group: course, study }),
      );
      await p.addScriptTag({ content: script('research') });
      p.once('dialog', (d) => d.accept());
      await p.getByText('退出本轮研究', { exact: true }).click();
      await expect(p.getByText(/你已退出/)).toBeVisible();
      await expect(p.getByText('返回学习中心')).toHaveAttribute(
        'href',
        '/zhiban?space=' + tenant + '&offering=' + id,
      );
      expect(errors).toEqual([]);
      console.log('PASS', width, 'withdraw and return');
      await p.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
