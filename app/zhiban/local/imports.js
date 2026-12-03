(async () => {
  const root = document.getElementById('imports'),
    params = new URLSearchParams(location.search),
    tenant = params.get('tenant'),
    base = '/api/zhiban/imports/' + encodeURIComponent(tenant);
  let openingAccess = null;
  if (params.get('platform') === '1' || params.get('kind') === 'users') {
    openingAccess = await window.zhibanAccountOpening.request(tenant).catch(() => null);
  }
  const platformImport = openingAccess?.platform && params.get('kind') === 'users';
  if (!platformImport && window.zhibanAdminShell && !(await window.zhibanAdminShell.ready)) return;
  const kinds = {
    USERS: '用户数据',
    REGISTRATIONS: '课程注册数据',
    COURSES: '课程草稿',
    CLASSES: '行政班',
    OFFERINGS: '教学班',
    DIRECTORY: '正式档案',
    CLASS_MEMBERS: '行政班成员',
    ENROLLMENTS: '教学班学生',
  };
  const registrationColumns = [
    '学生入学学期',
    '选课年度学期',
    '学院名称',
    '学习中心名称',
    '学习中心代码',
    '专业层次',
    '专业',
    '学生类别',
    '学号',
    '姓名',
    '课程ID',
    '课程名称',
    '班主任工号',
    '班主任姓名',
    '班级名称',
    '学分',
    '学时',
    '考试单位',
    '课程类型',
    '课程性质',
    '建议开设学期',
    '修读类型',
    '选课次数',
    '注册时间',
    '注册操作人',
    '是否转报考',
    '选课状态',
    '是否确认',
    '确认时间',
    '确认操作人',
    '缴费状态',
    '备注',
  ];
  const registrationFields = {
    学生入学学期: 'admission',
    选课年度学期: 'term',
    学习中心代码: 'center',
    学号: 'studentNo',
    姓名: 'studentName',
    课程ID: 'courseCode',
    课程名称: 'courseName',
    班级名称: 'className',
    选课状态: 'status',
    是否确认: 'confirmed',
    班主任工号: 'headTeacherNo',
    班主任姓名: 'headTeacherName',
  };
  const registrationIdentifiers = new Set(['学习中心代码', '学号', '课程ID', '班主任工号']);
  let registrationRows = [],
    registrationClasses = new Map(),
    registrationDates = new Map();
  let savedRegistrationClasses = new Map();
  function renderRows(table, rows, append) {
    const body = table.createTBody();
    if (rows.length <= 10) {
      rows.forEach((row) => append(body, row));
      return;
    }
    let page = 1,
      size = '10';
    const pager = el('nav');
    pager.setAttribute('aria-label', '导入明细分页');
    const paginationUI = window.zhibanPagination.create();
    function draw() {
      body.replaceChildren();
      const start = (page - 1) * Number(size),
        totalPages = Math.ceil(rows.length / Number(size));
      rows.slice(start, start + Number(size)).forEach((row) => append(body, row));
      paginationUI.render(pager, {
        key: size,
        page,
        totalPages,
        knownPages: totalPages,
        hasNext: page < totalPages,
        size,
        sizes: ['10', '20', '50', '100'],
        move: (target) => {
          page = target;
          draw();
        },
        resize: (value) => {
          size = value;
          page = 1;
          draw();
        },
      });
    }
    table.parentElement?.append(pager);
    draw();
  }
  const userColumns = [
    '所属机构',
    '姓名',
    '学号／工号',
    '手机号',
    '邮箱',
    '证件类型',
    '证件号码',
    '身份',
    '状态',
  ];
  const classColumns = [
    '入学年度',
    '学期',
    '班级编码',
    '班级名称',
    '班主任',
    '班级人数',
    '学生类别',
    '学生类别代码',
    '专业层次代码',
    '专业层次',
    '分校代码',
    '所属学院',
    '教学点代码',
    '所属学习中心',
    '专业代码',
    '专业名称',
    '培养方案号',
  ];
  const classCodeHeaders = [
    '行政班编号',
    '行政班代码',
    '行政班编码',
    '班级编号',
    '班级代码',
    '班级编码',
  ];
  const classNameHeaders = ['行政班名称', '班级名称'];
  const accountRequests = '/api/zhiban/onboarding/' + encodeURIComponent(tenant) + '/requests';
  const excelMaxBytes = 8 * 1024 * 1024;
  const requestRows = 50;
  // The workbook is one upload. Requests use the existing bounded write contracts.
  function* segments(rows, size = requestRows) {
    for (let offset = 0; offset < rows.length; offset += size)
      yield { offset, rows: rows.slice(offset, offset + size) };
  }
  const kindLabelText = (value) => kinds[value] || (value === 'TERMS' ? '学期（历史）' : value);
  const states = {
    READY: '可导入',
    SKIP: '相同记录 · 跳过',
    BLOCKED: '需处理',
    IMPORTED: '已导入',
    SKIPPED: '已跳过',
    FAILED: '未成功',
  };
  const codes = {
    INVALID_INPUT: '列、字段或格式不正确',
    DUPLICATE: '本文件内重复',
    FORBIDDEN: '当前授权已失效',
    NOT_FOUND: '本空间对象不存在或不可用',
    CONFLICT: '现有内容不同或预览后已变更',
    INVALID_STATE: '已退班／停用关系请单独处理，或课程尚未发布',
    INACTIVE_MEMBER: '不是当前有效的成员／学生',
    CAPACITY_FULL: '教学班容量不足',
    UNAVAILABLE: '暂不可用，请先读取原批次结果',
  };
  let csrf = null,
    columns = {},
    current = null,
    busy = false,
    after = null,
    userRows = null;
  const el = (tag, text) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const button = (label, fn) => {
    const b = el('button', label);
    b.type = 'button';
    b.className = 'button';
    b.onclick = fn;
    return b;
  };
  const notice = el('p');
  notice.setAttribute('role', 'status');
  async function api(path, payload) {
    const headers = { 'x-zhiban-request': 'identity-v1' };
    if (payload) {
      if (!csrf) {
        if (window.zhibanAdminForms) csrf = await window.zhibanAdminForms.csrfToken();
        else {
          const r = await fetch('/api/zhiban/identity/csrf', {
            headers,
            credentials: 'same-origin',
            cache: 'no-store',
          });
          if (!r.ok)
            throw Error(
              r.status === 401
                ? '登录已失效，请重新登录。'
                : '安全校验服务暂不可用，请稍后重试。尚未提交本次操作。',
            );
          csrf = (await r.json()).csrfToken;
        }
      }
      headers['content-type'] = 'application/json';
      headers['x-zhiban-csrf'] = csrf;
    }
    const read = payload ? fetch : window.zhibanMemberPresentation?.read || fetch;
    const r = await read(path, {
        method: payload ? 'POST' : 'GET',
        headers,
        credentials: 'same-origin',
        cache: 'no-store',
        body: payload ? JSON.stringify(payload) : undefined,
        signal: AbortSignal.timeout(20000),
      }),
      j = await r.json();
    if (!r.ok)
      throw Error(
        r.status === 401
          ? '请重新登录'
          : r.status === 503
            ? '服务暂不可用，请稍后核对结果。'
            : codes[j.error?.code] || '请求未完成，请核对结果。',
      );
    return j;
  }
  function save(name, data, type) {
    const u = URL.createObjectURL(new Blob([data], { type })),
      a = el('a');
    a.href = u;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  }
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[\s]*[=+\-@\t\r\n]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  const heading = el('h1', '教务批量导入');
  const kindLabel = el('label', '导入类别'),
    kind = el('select');
  kind.setAttribute('aria-label', '导入类别');
  kindLabel.append(kind);
  for (const [v, t] of Object.entries(kinds)) {
    const o = el('option', t);
    o.value = v;
    kind.append(o);
  }
  const route = location.pathname.split('/').at(-1);
  kind.value =
    { classes: 'CLASSES', students: 'DIRECTORY', registrations: 'REGISTRATIONS' }[route] ||
    (params.get('kind') === 'users' ? 'USERS' : 'COURSES');
  const hint = el('p'),
    fileLabel = el('span', '上传 Excel 文件'),
    file = el('input');
  file.type = 'file';
  file.accept = '.xlsx,.xls';
  file.id = 'imports-file';
  file.hidden = true;
  file.setAttribute('aria-label', '上传 Excel 文件');
  file.setAttribute('aria-describedby', 'imports-file-help');
  const batchArea = el('section'),
    history = el('section');
  batchArea.className = 'import-batch';
  history.className = 'import-panel import-history';
  const steps = el('ol');
  steps.className = 'import-steps';
  steps.setAttribute('aria-label', '导入进度');
  for (const [index, label] of ['上传文件', '核对预览', '导入结果'].entries()) {
    const item = el('li');
    item.append(el('span', String(index + 1)), el('strong', label));
    steps.append(item);
  }
  function step(index) {
    for (const [i, item] of [...steps.children].entries()) {
      if (i === index) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    }
    inputs.hidden = index !== 0;
    batchArea.hidden = index === 0;
  }
  function restart() {
    if (busy) return;
    file.value = '';
    fileName.textContent = '未选择文件';
    notice.textContent = '';
    invalidate();
    chooseFile.focus();
  }
  function invalidate(clearBatch = true) {
    current = null;
    userRows = null;
    registrationRows = [];
    registrationClasses = new Map();
    savedRegistrationClasses = new Map();
    registrationDates = new Map();
    batchArea.replaceChildren();
    step(0);
    const url = new URL(location.href);
    if (clearBatch && url.searchParams.has('batch')) {
      url.searchParams.delete('batch');
      window.history.replaceState(null, '', url);
    }
  }
  const workbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  function saveWorkbook(name, rows, sheetName = '导入', instructions = []) {
    const xlsx = window.XLSX;
    if (!xlsx) {
      notice.textContent = 'Excel 组件未加载，请刷新页面后重试。';
      return;
    }
    const book = xlsx.utils.book_new();
    const sheet = xlsx.utils.aoa_to_sheet(rows);
    sheet['!cols'] = rows[0].map(() => ({ wch: 18 }));
    xlsx.utils.book_append_sheet(book, sheet, sheetName);
    if (instructions.length)
      xlsx.utils.book_append_sheet(
        book,
        xlsx.utils.aoa_to_sheet(instructions.map((line) => [line])),
        '填写说明',
      );
    save(name, xlsx.write(book, { bookType: 'xlsx', type: 'array' }), workbookType);
  }
  const template = button('下载 Excel 模板', () => {
    if (kind.value === 'USERS') saveWorkbook('用户数据导入模板.xlsx', [userColumns], '导入数据');
    else if (kind.value === 'CLASSES')
      saveWorkbook('行政班数据导入模板.xlsx', [classColumns], '导入数据', [
        '班级编码和班级名称必填，班级编码请使用文本格式，保留前导零。',
        '教学点代码、入学年度、学期一并填写，可为课程注册保存固定映射。学期填写春季或秋季。',
        '相同编码及名称的已有行政班将跳过；同编码不同名称请先核对。',
      ]);
    else if (kind.value === 'REGISTRATIONS')
      saveWorkbook('课程注册数据导入模板.xlsx', [registrationColumns], '导入数据', [
        '先提交用户导入、完成开户和入驻，再导入行政班。学生正式档案须有对应学号。',
        '学习中心代码、学号、课程ID请使用文本格式，保留前导零。',
        '仅导入选课成功且已确认的记录。已保存映射会带入班级编码，新学期需核对起止日期。',
      ]);
    else saveWorkbook('zhiban-' + kind.value + '.xlsx', [columns[kind.value]]);
  });
  function updateKind(clearBatch = true) {
    notice.textContent = '';
    invalidate(clearBatch);
    file.value = '';
    fileName.textContent = '未选择文件';
    hint.textContent =
      kind.value === 'REGISTRATIONS'
        ? '确认后会补建缺少的学期、课程、教学班及学生入班和选课关系。已有转班或退选记录须单独核对。'
        : kind.value === 'USERS'
          ? openingAccess
            ? '使用当前机构名称，身份填写学生或教师，状态填写正常。' +
              (openingAccess.mode === 'DIRECT'
                ? '导入后可直接登录，初始密码为 Ouchn@ 加身份证中的8位出生日期。'
                : '确认后提交系统管理员审批。')
            : '使用当前机构名称，身份填写学生或教师，状态填写正常。身份证号码请用文本格式填写。提交后，将原 Excel 与核验清单通过受控渠道交给平台操作人。'
          : kind.value === 'CLASSES'
            ? '支持 17 列行政班档案模板。教学点代码、入学年度和学期用于匹配课程注册；班主任姓名和班级人数按原表留档。'
            : kind.value === 'DIRECTORY'
              ? '正式姓名、学号与工号按文件更新；留空的学号／工号会清空。不会修改本人联系方式或登录标识。'
              : kind.value === 'COURSES'
                ? '课程只创建草稿，不自动发布或指定负责人。'
                : kind.value === 'ENROLLMENTS' || kind.value === 'CLASS_MEMBERS'
                  ? '仅加入已有有效学生；曾退班、停用或需要转班的关系必须单独处理。'
                  : '已存在且内容相同的记录跳过；内容不同时拒绝覆盖。';
  }
  kind.onchange = () => updateKind();
  file.onchange = () => {
    invalidate();
    fileName.textContent = file.files[0]?.name || '未选择文件';
    notice.textContent = '';
  };
  async function workbookRows(source, expected, readClasses = false) {
    if (!source) throw Error('请先选择 Excel 文件。');
    const extension = source.name.match(/\.(xlsx|xls)$/i)?.[1].toLowerCase();
    if (!extension || source.size > excelMaxBytes)
      throw Error('请选择不超过 8 MB 的 .xlsx 或 .xls 文件。');
    const xlsx = window.XLSX;
    if (!xlsx) throw Error('Excel 组件未加载，请刷新页面后重试。');
    const bytes = new Uint8Array(await source.arrayBuffer());
    const signature = [...bytes.subarray(0, 8)].join(',');
    const isZip = signature.startsWith('80,75,3,4,');
    const isXls =
      signature === '208,207,17,224,161,177,26,225' ||
      ([9, 25, 41, 73].includes(bytes[0]) && bytes[1] === 0);
    if (!(extension === 'xlsx' ? isZip : isXls)) throw Error('文件内容与 Excel 扩展名不匹配。');
    let sheet;
    try {
      const book = xlsx.read(bytes, { sheets: 0, cellHTML: false });
      if (extension === 'xlsx' && book.bookType !== 'xlsx') throw Error();
      sheet = book.Sheets[book.SheetNames[0]];
      if (!sheet?.['!ref']) throw Error();
    } catch {
      throw Error('无法读取第一个工作表，请使用未加密的 Excel 文件。');
    }
    const range = xlsx.utils.decode_range(sheet['!fullref'] || sheet['!ref']);
    if (readClasses && range.e.c > 63) throw Error('工作表列数超出行政班模板范围。');
    const classCodeColumn =
      readClasses &&
      Array.from({ length: range.e.c + 1 }, (_, c) =>
        xlsx.utils.format_cell(sheet[xlsx.utils.encode_cell({ r: 0, c })] ?? {}).trim(),
      ).findIndex((header) => header === 'code' || classCodeHeaders.includes(header));
    for (const [address, entry] of Object.entries(sheet)) {
      if (address.startsWith('!')) continue;
      const { c, r } = xlsx.utils.decode_cell(address);
      if (entry.f || entry.F || entry.t === 'e')
        throw Error('第 ' + (r + 1) + ' 行包含公式或错误值，请填写固定值。');
      if (
        expected === userColumns &&
        r > 0 &&
        c === 2 &&
        entry.v !== undefined &&
        entry.v !== '' &&
        entry.t !== 's'
      )
        throw Error('第 ' + (r + 1) + ' 行：学号／工号须使用文本单元格，避免丢失前导零。');
      if (
        expected === userColumns &&
        openingAccess?.mode === 'DIRECT' &&
        r > 0 &&
        c === userColumns.indexOf('证件号码') &&
        entry.v !== undefined &&
        entry.v !== '' &&
        entry.t !== 's'
      )
        throw Error(
          `第 ${r + 1} 行：证件号码须使用文本单元格。请从原始资料重新粘贴完整号码，Excel 数值格式可能已丢失末位。`,
        );
      if (
        readClasses &&
        r > 0 &&
        c === classCodeColumn &&
        entry.t === 'n' &&
        !Number.isSafeInteger(entry.v)
      )
        throw Error('第 ' + (r + 1) + ' 行：班级编码超出 Excel 数字精度，请使用文本格式。');
      if (
        expected === registrationColumns &&
        r > 0 &&
        registrationIdentifiers.has(expected[c]) &&
        entry.v !== undefined &&
        entry.v !== '' &&
        entry.t !== 's'
      )
        throw Error('第 ' + (r + 1) + ' 行：' + expected[c] + '须使用文本格式，保留前导零。');
      if (!readClasses && c >= expected.length && entry.v !== undefined && entry.v !== '')
        throw Error('工作表含有模板以外的列。');
    }
    const rows = [];
    for (let r = 0; r <= range.e.r; r++) {
      const row = Array.from({ length: readClasses ? range.e.c + 1 : expected.length }, (_, c) => {
        const entry = sheet[xlsx.utils.encode_cell({ r, c })];
        return entry?.v === undefined ? '' : xlsx.utils.format_cell(entry);
      });
      rows.push(row);
    }
    if (expected === userColumns && ['学号', '工号', '登录名', '学号/工号'].includes(rows[0][2]))
      rows[0][2] = userColumns[2];
    if (!readClasses && rows[0].some((value, i) => value !== expected[i]))
      throw Error('首行列名与所选导入类别不匹配，请使用该类别的模板。');
    while (rows.length > 1 && rows.at(-1).every((value) => value === '')) rows.pop();
    if (rows.length < 2) throw Error('工作表没有可导入的数据。');
    if (rows.some((row) => row.some((value) => /[\u0000-\u001f\u007f]/.test(value))))
      throw Error('单元格内不能包含换行、制表符或其他控制字符。');
    return rows;
  }
  async function classWorkbookRows() {
    const [head, ...rows] = await workbookRows(file.files?.[0], classColumns, true);
    if (head.length === 2 && head[0] === 'code' && head[1] === 'name') return [head, ...rows];
    const uniqueColumn = (labels) => {
      const matches = head.flatMap((value, index) =>
        labels.includes(value.trim()) ? [index] : [],
      );
      if (matches.length !== 1) throw Error(`表头须包含唯一的${labels[0]}列。`);
      return matches[0];
    };
    const code = uniqueColumn(classCodeHeaders),
      name = uniqueColumn(classNameHeaders);
    const mappingHeaders = ['教学点代码', '入学年度', '学期'];
    if (mappingHeaders.some((field) => head.includes(field))) {
      const mapping = mappingHeaders.map((field) => uniqueColumn([field]));
      const keys = [...columns.CLASSES, 'center', 'year', 'season'];
      const indices = [code, name, ...mapping];
      const metadata = [
        ['班主任', 'headTeacher'],
        ['班级人数', 'declaredCount'],
        ['学生类别', 'studentType'],
        ['学生类别代码', 'studentTypeCode'],
        ['专业层次代码', 'levelCode'],
        ['专业层次', 'level'],
        ['分校代码', 'branchCode'],
        ['所属学院', 'college'],
        ['所属学习中心', 'centerName'],
        ['专业代码', 'majorCode'],
        ['专业名称', 'major'],
        ['培养方案号', 'planCode'],
      ];
      if (metadata.some(([name]) => head.includes(name))) {
        for (const [name, key] of metadata) {
          indices.push(uniqueColumn([name]));
          keys.push(key);
        }
      }
      return [keys, ...rows.map((row) => indices.map((index) => row[index].trim()))];
    }
    return [columns.CLASSES, ...rows.map((row) => [row[code].trim(), row[name].trim()])];
  }
  function workbookCsv(rows) {
    const csv = rows
      .map((row) => row.map((value) => '"' + value.replaceAll('"', '""') + '"').join(','))
      .join('\r\n');
    if (new TextEncoder().encode(csv).length > 65536)
      throw Error('部分行的字段内容过长，请按模板缩短。');
    return csv;
  }
  const identityCardProblem = (type, number) =>
    window.zhibanAccountOpening.identityCardProblem(type, number);
  async function sendUsers(commit) {
    const result = { rows: [], blocked: false };
    for (const part of segments(userRows, openingAccess?.mode === 'DIRECT' ? 20 : requestRows)) {
      notice.textContent = `正在${commit ? '提交' : '核对'}开户申请（${part.offset} / ${userRows.length}）…`;
      const direct = openingAccess?.mode === 'DIRECT';
      const publicRows = part.rows.map(
        ({ identityType: _type, identityNumber: _number, phone: _phone, email: _email, ...row }) =>
          row,
      );
      let response;
      try {
        if (openingAccess) {
          const { mode, revision } = openingAccess;
          const payload = direct
            ? { type: 'IMPORT_USERS', commit, rows: part.rows, mode, revision }
            : commit
              ? { type: 'SUBMIT', rows: publicRows, mode, revision }
              : { type: 'PREVIEW', rows: publicRows };
          response = await window.zhibanAccountOpening.request(tenant, payload);
        } else {
          response = await api(accountRequests, {
            type: commit ? 'COMMIT_IMPORT' : 'PREVIEW_IMPORT',
            rows: part.rows,
          });
        }
      } catch (error) {
        const first = part.offset + 2;
        const last = first + part.rows.length - 1;
        const range = first === last ? `第 ${first} 行` : `第 ${first}–${last} 行`;
        throw Error(`${range}${commit ? '提交' : '预览'}失败：${error.message}`);
      }
      if (
        openingAccess &&
        (response.mode !== openingAccess.mode || response.revision !== openingAccess.revision)
      )
        throw Error('开户权限已变化，请重新预览。');
      result.rows.push(...response.rows.map((row) => ({ ...row, line: row.line + part.offset })));
      result.blocked ||= response.blocked;
      if (commit && response.blocked) break;
    }
    return result;
  }
  async function readUsers() {
    const sheet = await workbookRows(file.files?.[0], userColumns);
    const unit =
      openingAccess?.organization ??
      (await window.zhibanMemberPresentation?.spaceName(tenant).catch(() => ''));
    if (!unit) throw Error('无法确认当前机构，请刷新后重试。');
    const logins = new Set();
    return sheet.slice(1).map((row, index) => {
      const [
        organization,
        name,
        loginName,
        phone,
        email,
        identityType,
        identityNumber,
        role,
        status,
      ] = row.map((value) => value.trim());
      const fail = (message) => {
        throw Error(`第 ${index + 2} 行：${message}`);
      };
      if (organization !== unit) fail(`所属机构须填写当前机构“${unit}”。`);
      if (!name || name.length > 80) fail('姓名须为 1–80 个字符。');
      if (!/^@?[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/.test(loginName))
        fail('学号／工号格式有误，请使用文本格式填写。');
      if (logins.has(loginName.toLowerCase())) fail('学号／工号在文件内重复。');
      logins.add(loginName.toLowerCase());
      if (!['学生', '教师'].includes(role)) fail('身份须为学生或教师。');
      if (status !== '正常') fail('开户申请只接受状态为“正常”的记录。');
      if (openingAccess?.mode === 'DIRECT') {
        const problem = identityCardProblem(identityType, identityNumber);
        if (problem) fail(problem);
        const contactProblem = window.zhibanAccountOpening.contactProblem(phone, email);
        if (contactProblem) fail(contactProblem);
      }
      return {
        organization,
        name,
        loginName,
        role,
        status,
        ...(openingAccess ? { identityType, identityNumber, phone, email } : {}),
      };
    });
  }
  function showUsers(result, committed) {
    step(committed && !result.blocked ? 2 : 1);
    const title = el('h2', committed && !result.blocked ? '开户申请提交结果' : '用户数据预览');
    title.tabIndex = -1;
    const wrap = el('div');
    wrap.className = 'roster-table';
    const table = el('table');
    const head = table.createTHead().insertRow();
    for (const label of [
      '行号',
      '所属机构',
      '姓名',
      '登录账号（学号／工号）',
      '拟加入身份',
      '结果',
    ]) {
      const th = el('th', label);
      th.scope = 'col';
      head.append(th);
    }
    wrap.append(table);
    renderRows(table, result.rows, (body, row) => {
      const source = userRows[row.line - 2];
      const tr = body.insertRow();
      const label = {
        READY: openingAccess ? '已开户' : committed ? '未提交' : '可提交',
        SKIP: '已有相同申请',
        CONFLICT: '该登录名已有不同申请',
        IMPORTED: '已提交 · 等待平台核验',
        NEW: openingAccess?.mode === 'DIRECT' ? '待开户' : '待提交审批',
        PENDING: '待系统管理员审批',
        CLAIMED: '已开户，可使用默认密码登录',
      }[row.state];
      for (const value of [
        row.line,
        source.organization,
        source.name,
        source.loginName,
        source.role,
        label,
      ])
        tr.insertCell().textContent = String(value);
    });
    const actions = el('div');
    actions.className = 'import-actions';
    actions.append(button('更换文件', restart));
    if (openingAccess && committed) {
      window.zhibanAccountOpening.delivery(
        actions,
        result.rows.map((row) => ({ ...row, name: userRows[row.line - 2].name })),
      );
    } else if (
      !openingAccess &&
      !result.blocked &&
      (committed || result.rows.every((row) => row.state === 'SKIP'))
    ) {
      const requestIds = result.rows.map((row) => row.requestId).filter(Boolean);
      if (requestIds.length)
        actions.append(
          button('下载平台核验清单', () =>
            save(
              '开户申请平台核验.json',
              JSON.stringify(
                { kind: 'ZHIBAN_ACCOUNT_IMPORT_SELECTION_V1', tenantId: tenant, requestIds },
                null,
                2,
              ),
              'application/json',
            ),
          ),
        );
    } else if (
      !result.blocked &&
      !committed &&
      (openingAccess || result.rows.some((row) => row.state === 'READY'))
    ) {
      const submit = button(
        openingAccess
          ? openingAccess.mode === 'DIRECT'
            ? '确认批量开户'
            : '提交系统管理员审批'
          : '确认提交开户申请',
        async () => {
          if (busy) return;
          controls(true);
          submit.disabled = true;
          try {
            const next = await sendUsers(true);
            showUsers(next, true);
          } catch (error) {
            notice.textContent = error.message + ' 可用原文件重新预览核对。';
            submit.disabled = false;
          } finally {
            controls(false);
          }
        },
      );
      submit.classList.add('import-primary');
      actions.append(submit);
    }
    batchArea.replaceChildren(title, wrap, actions);
    notice.textContent = result.blocked
      ? committed
        ? '提交已暂停。已成功的申请保留，请用原文件重新预览。'
        : '有申请冲突，请核对后更换文件。'
      : openingAccess && committed
        ? openingAccess.mode === 'DIRECT'
          ? '开户结果已返回。'
          : '已提交系统管理员审批。'
        : committed
          ? '已提交的申请可在普通账户开通中核对。'
          : '请核对姓名、名册引用和拟加入身份。确认前不会创建开户申请。';
    title.focus();
  }
  function controls(on) {
    busy = on;
    root.setAttribute('aria-busy', String(on));
    for (const n of [kind, file, chooseFile, template, preview]) n.disabled = on;
  }
  function contextUrl(id) {
    const url = new URL(location.href);
    url.searchParams.set('batch', id);
    return url;
  }
  async function read(id) {
    if (busy) return;
    controls(true);
    try {
      const b = await api(base + '/' + id);
      show(b);
      notice.textContent = '已读取数据库中的原批次结果。';
    } catch (e) {
      notice.textContent = window.zhibanAdminForms?.message(e) || e.message;
    } finally {
      controls(false);
    }
  }
  function combineBatches(parts) {
    return {
      id: parts[0].batch.id,
      kind: parts[0].batch.kind,
      parts,
      complete: parts.every(({ batch }) => batch.complete),
      canCommit:
        parts.some(({ batch }) => batch.canCommit) &&
        parts.every(({ batch }) => batch.complete || batch.canCommit),
      status: parts.some(({ batch }) => batch.status === 'BLOCKED') ? 'BLOCKED' : 'PREVIEW',
      expiresAt: parts.reduce(
        (earliest, { batch }) => Math.min(earliest, batch.expiresAt),
        Infinity,
      ),
      rows: parts.flatMap(({ offset, batch }) =>
        batch.rows.map((row) => ({ ...row, line: row.line + offset })),
      ),
    };
  }
  async function previewWorkbook() {
    const [header, ...rows] =
      kind.value === 'CLASSES'
        ? await classWorkbookRows()
        : await workbookRows(file.files?.[0], columns[kind.value]);
    const seen = new Set();
    const code = (row, field) => row[header.indexOf(field)];
    for (const [index, row] of rows.entries()) {
      const keys = {
        DIRECTORY: [
          JSON.stringify(['member', code(row, 'membershipId')]),
          ...['studentNo', 'employeeNo']
            .filter((field) => code(row, field))
            .map((field) => JSON.stringify([field, code(row, field).trim()])),
        ],
        CLASS_MEMBERS: [code(row, 'membershipId')],
        ENROLLMENTS: [JSON.stringify([code(row, 'offeringId'), code(row, 'membershipId')])],
        OFFERINGS: [JSON.stringify([code(row, 'termId'), code(row, 'code')])],
        CLASSES: [
          JSON.stringify(['code', code(row, 'code')]),
          ...(code(row, 'center')
            ? [
                JSON.stringify([
                  code(row, 'center'),
                  code(row, 'year'),
                  code(row, 'season'),
                  code(row, 'name'),
                ]),
              ]
            : []),
        ],
      }[kind.value] ?? [code(row, 'code')];
      for (const key of keys) {
        if (seen.has(key)) throw Error(`第 ${index + 2} 行与原表其他行重复。`);
        seen.add(key);
      }
    }
    const parts = [];
    // Preview requests accept at most 64 KiB of CSV, including the header.
    for (let offset = 0; offset < rows.length; ) {
      let batchRows = rows.slice(offset, offset + requestRows);
      let csv;
      while (true) {
        try {
          csv = workbookCsv([header, ...batchRows]);
          break;
        } catch (error) {
          if (batchRows.length === 1) throw error;
          batchRows = batchRows.slice(0, Math.ceil(batchRows.length / 2));
        }
      }
      const part = { offset, rows: batchRows };
      offset += batchRows.length;
      notice.textContent = `正在核对 Excel（${part.offset} / ${rows.length}）…`;
      parts.push({
        offset: part.offset,
        batch: await api(base, {
          type: 'PREVIEW',
          kind: kind.value,
          csv,
        }),
      });
    }
    return parts.length === 1 ? parts[0].batch : combineBatches(parts);
  }
  function show(b) {
    current = b;
    if (Object.hasOwn(kinds, b.kind)) kind.value = b.kind;
    const outcome =
      b.complete ||
      b.status === 'PARTIAL' ||
      b.rows.some((row) => ['IMPORTED', 'SKIPPED', 'FAILED'].includes(row.state));
    step(outcome ? 2 : 1);
    if (!b.parts) window.history.replaceState(null, '', contextUrl(b.id));
    batchArea.replaceChildren(
      el(
        'h2',
        kindLabelText(b.kind) +
          ' · ' +
          (b.complete
            ? '导入完成'
            : b.status === 'EXPIRED'
              ? '批次已过期'
              : b.status === 'BLOCKED'
                ? '核对预览（需处理）'
                : outcome
                  ? '导入结果'
                  : '核对预览'),
      ),
      el(
        'p',
        b.parts
          ? `共 ${b.rows.length} 行。各段结果可在「我的批次结果」回查。`
          : '批次编号：' + b.id,
      ),
      ...(b.canCommit ? [el('p', '确认有效至 ' + new Date(b.expiresAt).toLocaleString())] : []),
    );
    const wrap = el('div'),
      table = el('table'),
      head = el('thead'),
      tr = el('tr');
    wrap.className = 'roster-table';
    for (const t of ['行号', '对象', '内容与目标', '结果', '说明']) tr.append(el('th', t));
    head.append(tr);
    table.append(head);
    wrap.append(table);
    renderRows(table, b.rows, (body, r) => {
      const tr = el('tr');
      tr.append(el('td', String(r.line)), el('td', r.label || '—'));
      const content = el('td'),
        details = el('details');
      details.append(el('summary', '查看本行内容与目标'));
      const names = {
        code: '编号',
        name: '名称',
        description: '说明',
        startsOn: '开始日期',
        endsOn: '结束日期',
        courseId: '课程 ID',
        termId: '学期 ID',
        classId: '行政班 ID',
        membershipId: '成员 ID',
        offeringId: '教学班 ID',
        capacity: '容量',
        formalName: '正式姓名',
        studentNo: '学号',
        employeeNo: '工号',
      };
      for (const [key, value] of Object.entries(r.command || {}))
        if (names[key])
          details.append(
            el(
              'p',
              names[key] + '：' + (value === null || value === '' ? '（空）' : String(value)),
            ),
          );
      const group = r.command?.registrationGroup;
      if (group)
        details.append(
          el('p', `课程注册映射：${group.center} · ${group.admission} · ${group.className}`),
        );
      content.append(details);
      tr.append(content, el('td', states[r.state]), el('td', codes[r.code] || '—'));
      body.append(tr);
    });
    batchArea.append(wrap);
    const commit = button(outcome ? '继续原批次' : '确认导入', async () => {
      if (busy || !current?.canCommit) return;
      controls(true);
      commit.disabled = true;
      const id = current.id;
      try {
        if (b.parts) {
          for (const part of b.parts) {
            while (part.batch.canCommit) {
              notice.textContent = `正在导入 Excel（第 ${part.offset + 2} 行起）…`;
              const done = part.batch.rows.filter((row) =>
                ['IMPORTED', 'SKIPPED'].includes(row.state),
              ).length;
              part.batch = await api(base + '/' + part.batch.id, { type: 'COMMIT' });
              const next = part.batch.rows.filter((row) =>
                ['IMPORTED', 'SKIPPED'].includes(row.state),
              ).length;
              if (next === done) break;
            }
            if (!part.batch.complete) break;
          }
          show(combineBatches(b.parts));
        } else show(await api(base + '/' + id, { type: 'COMMIT' }));
        batchArea.querySelector('h2').focus();
        notice.textContent = '结果已从数据库返回。';
        await list(false);
      } catch (e) {
        notice.textContent =
          '提交结果可能未知：' + e.message + '。请从「我的批次结果」核对后继续。';
        current.canCommit = false;
      } finally {
        controls(false);
      }
    });
    commit.classList.add('import-primary');
    const actions = el('div');
    actions.className = 'import-actions';
    actions.append(
      button(b.complete ? '继续导入' : '更换文件', restart),
      ...(b.parts ? [] : [button('读取原批次结果', () => read(b.id))]),
      button('下载本批次结果 CSV', () =>
        save(
          'zhiban-import-' + b.id + '.csv',
          '\uFEFF' +
            [
              ['line', 'label', 'state', 'code'],
              ...b.rows.map((r) => [r.line, r.label, r.state, r.code || '']),
            ]
              .map((r) => r.map(cell).join(','))
              .join('\r\n'),
          'text/csv;charset=utf-8',
        ),
      ),
    );
    if (b.canCommit) actions.append(commit);
    batchArea.append(actions);
    batchArea.querySelector('h2').tabIndex = -1;
  }
  function registrationGroup(row) {
    return JSON.stringify([row.center, row.admission, row.className]);
  }
  async function prepareRegistrations() {
    const sheet = await workbookRows(file.files?.[0], registrationColumns);
    registrationRows = sheet.slice(1).map((row, index) => {
      const values = Object.fromEntries(
        Object.entries(registrationFields).map(([header, field]) => [
          field,
          row[registrationColumns.indexOf(header)].trim(),
        ]),
      );
      if (Object.entries(values).some(([key, value]) => !key.startsWith('headTeacher') && !value))
        throw Error('第 ' + (index + 2) + ' 行缺少选课学期、学生、课程、行政班或选课确认信息。');
      if (values.status !== '成功' || values.confirmed !== '已确认')
        throw Error('第 ' + (index + 2) + ' 行须为选课成功且已确认。');
      return values;
    });
    const groups = new Map(
      registrationRows.map(({ center, admission, className }) => {
        const group = { center, admission, className };
        return [registrationGroup(group), group];
      }),
    );
    for (const part of segments([...groups.values()])) {
      const { rows } = await api(base, { type: 'LOOKUP_REGISTRATION_CLASSES', groups: part.rows });
      for (const row of rows) {
        const key = registrationGroup(row);
        savedRegistrationClasses.set(key, row);
        if (row.active) registrationClasses.set(key, row.classCode);
      }
    }
    registrationSetup();
  }
  function registrationSetup(neededTerms = []) {
    step(1);
    const title = el('h2', '核对课程注册');
    const form = el('form');
    form.className = 'import-fields';
    const groups = new Map(registrationRows.map((row) => [registrationGroup(row), row]));
    for (const [key, row] of groups) {
      const label = el(
        'label',
        `行政班代码（${row.center} · ${row.admission} · ${row.className}）`,
      );
      const input = el('input');
      input.required = true;
      input.maxLength = 40;
      input.pattern = '[A-Za-z0-9][A-Za-z0-9._\\-]{0,39}';
      input.value = registrationClasses.get(key) ?? '';
      input.oninput = () => registrationClasses.set(key, input.value.trim());
      label.append(input);
      const saved = savedRegistrationClasses.get(key);
      if (saved)
        label.append(
          el('small', saved.active ? '已按固定映射带入行政班' : '原行政班已停用，请重新核对'),
        );
      form.append(label);
    }
    const datesToShow = new Set([...registrationDates.keys(), ...neededTerms]);
    for (const name of datesToShow) {
      const pair = registrationDates.get(name) ?? { startsOn: '', endsOn: '' };
      registrationDates.set(name, pair);
      for (const [key, caption] of [
        ['startsOn', '开始日期'],
        ['endsOn', '结束日期'],
      ]) {
        const label = el('label', name + ' · ' + caption);
        const input = el('input');
        input.type = 'date';
        input.required = true;
        input.value = pair[key];
        input.oninput = () => {
          pair[key] = input.value;
        };
        label.append(input);
        form.append(label);
      }
    }
    const apply = el('button', '生成课程注册预览');
    apply.type = 'submit';
    apply.className = 'button import-primary';
    form.append(apply);
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (busy) return;
      controls(true);
      apply.disabled = true;
      try {
        const result = await sendRegistrations(null);
        const missing = result.rows.filter((row) => row.state === 'NEED_TERM');
        if (missing.length) {
          registrationSetup(missing.map((row) => registrationRows[row.line - 2].term));
          notice.textContent = '请填写新学期的实际起止日期，再生成预览。';
        } else showRegistrations(result);
      } catch (error) {
        notice.textContent = window.zhibanAdminForms?.message(error) || error.message;
      } finally {
        apply.disabled = false;
        controls(false);
      }
    };
    batchArea.replaceChildren(title, form, button('更换文件', restart));
    notice.textContent =
      '已匹配的行政班会自动带入。补齐或更正后，确认导入会保存通过核验的对应关系。';
  }
  async function sendRegistrations(approved) {
    const result = { rows: [], blocked: false, committed: !!approved, plan: [] };
    const seen = new Set();
    const created = new Set();
    for (const [index, row] of registrationRows.entries()) {
      const key = JSON.stringify([row.term, row.courseCode, row.studentNo.toLowerCase()]);
      if (seen.has(key)) throw Error(`第 ${index + 2} 行与原表其他选课记录重复。`);
      seen.add(key);
    }
    for (const part of segments(registrationRows)) {
      const rows = part.rows.map((row) => ({
        ...row,
        classCode: registrationClasses.get(registrationGroup(row)),
        mappingRevision: savedRegistrationClasses.get(registrationGroup(row))?.revision ?? null,
      }));
      const terms = [...new Set(rows.map((row) => row.term))]
        .filter((name) => registrationDates.has(name))
        .map((name) => ({ name, ...registrationDates.get(name) }));
      const payload = { type: 'PREVIEW_REGISTRATIONS', rows, terms, plan: null };
      notice.textContent = `正在${approved ? '导入' : '核对'}课程注册（${part.offset} / ${registrationRows.length}）…`;
      let response = await api(base, payload);
      if (approved && !response.blocked) {
        const previous = approved[part.offset / requestRows];
        const approvedRows = previous.rows;
        const compatible = response.rows.every((row, i) => {
          const original = approvedRows[i];
          return (
            row.studentBinding === original.studentBinding &&
            row.teacherBinding === original.teacherBinding &&
            row.teacherUnmatched === original.teacherUnmatched &&
            row.bindings &&
            original.bindings &&
            original.bindings.every(
              (id, j) => id === row.bindings[j] || (!id && created.has(row.bindings[j])),
            ) &&
            (original.state !== 'SKIP' || row.state === 'SKIP')
          );
        });
        if (!compatible) throw Error(`第 ${part.offset + 2} 行所在区段已变化，请重新生成预览。`);
        const plan = created.size ? response.plan : previous.plan;
        response = await api(base, { ...payload, type: 'COMMIT_REGISTRATIONS', plan });
        for (const row of response.rows) {
          if (row.createdCourse) created.add(row.bindings[0]);
          if (row.createdTerm) created.add(row.bindings[1]);
          if (row.createdClass) created.add(row.bindings[2]);
          if (row.createdOffering) created.add(row.bindings[3]);
        }
      }
      result.plan.push(response);
      result.rows.push(...response.rows.map((row) => ({ ...row, line: row.line + part.offset })));
      result.blocked ||= response.blocked;
      if (approved && response.blocked) break;
    }
    if (!approved) {
      const counts = new Map();
      for (const row of result.rows)
        if (row.state === 'READY') counts.set(row.target, (counts.get(row.target) ?? 0) + 1);
      for (const row of result.rows) {
        if (row.state === 'READY' && counts.get(row.target) > row.remaining) {
          row.state = 'BLOCKED';
          row.code = 'CAPACITY_FULL';
          result.blocked = true;
        }
      }
    }
    if (approved && result.rows.length < registrationRows.length) {
      for (let i = result.rows.length; i < registrationRows.length; i++)
        result.rows.push({ line: i + 2, state: 'PENDING' });
    }
    return result;
  }
  function showRegistrations(result) {
    step(result.committed ? 2 : 1);
    const title = el('h2', result.committed ? '课程注册导入结果' : '课程注册预览');
    title.tabIndex = -1;
    const wrap = el('div');
    wrap.className = 'roster-table';
    const table = el('table');
    const head = table.createTHead().insertRow();
    for (const label of ['行号', '学生', '课程', '教学班编号', '选课学期', '行政班', '结果']) {
      const th = el('th', label);
      th.scope = 'col';
      head.append(th);
    }
    const outcome = (row) => {
      if (row.state === 'BLOCKED' && row.field)
        return (
          {
            STUDENT:
              row.code === 'NOT_FOUND'
                ? '本机构未找到该学号，请核对学号及导入机构'
                : '该学号对应多条档案，请先处理重复档案',
            STUDENT_NAME: '学号已匹配，但姓名与用户档案不一致',
            HEAD_TEACHER: '班主任工号已匹配，但姓名不符或档案重复',
          }[row.field] || '匹配信息冲突'
        );
      if (row.state === 'BLOCKED')
        return (
          {
            NOT_FOUND: '关联对象不存在，请重新核对',
            CONFLICT: '学生、行政班关系、课程或学期信息冲突',
            INACTIVE_MEMBER: '学生资格或行政班成员关系无效',
            INVALID_STATE: '课程未发布、教学班已关闭、对象已停用或有历史退选',
          }[row.code] ||
          codes[row.code] ||
          '需重新核对'
        );
      if (row.state === 'NEED_TERM') return '待填写学期日期';
      if (row.state === 'PENDING') return '尚未处理';
      if (row.state === 'SKIP')
        return [
          row.mappingChanged && (result.committed ? '已保存行政班映射' : '保存行政班映射'),
          row.addClassMember && (result.committed ? '已加入行政班' : '加入行政班'),
          row.teacherUnmatched && '班主任账号未匹配，未建立班主任关联',
          row.metadataChanged &&
            (result.committed ? '已规范教学班名称与编号' : '规范教学班名称与编号'),
          '已选课',
        ]
          .filter(Boolean)
          .join(' · ');
      return [
        row.createdTerm && (result.committed ? '已建学期' : '新建学期'),
        row.createdCourse && (result.committed ? '已发布课程' : '新建并发布课程'),
        row.createdOffering && (result.committed ? '已建教学班' : '新建教学班'),
        row.addClassMember && (result.committed ? '已加入行政班' : '加入行政班'),
        row.teacherUnmatched && '班主任账号未匹配，未建立班主任关联',
        result.committed ? '已选课' : '添加选课',
      ]
        .filter(Boolean)
        .join('、');
    };
    const exportRows = [['行号', '课程ID', '教学班编号', '选课学期', '结果']];
    for (const row of result.rows) {
      const source = registrationRows[row.line - 2];
      exportRows.push([
        row.line,
        source.courseCode,
        row.offeringCode || '',
        source.term,
        outcome(row),
      ]);
    }
    wrap.append(table);
    renderRows(table, result.rows, (body, row) => {
      const source = registrationRows[row.line - 2];
      const tr = body.insertRow();
      const label = outcome(row);
      for (const value of [
        row.line,
        source.studentName,
        source.courseName,
        row.offeringCode || '确认导入后自动编号',
        source.term,
        source.className,
        label,
      ])
        tr.insertCell().textContent = String(value);
    });
    const actions = el('div');
    actions.className = 'import-actions';
    actions.append(
      button('更换文件', restart),
      button('返回核对', () => registrationSetup()),
    );
    if (result.committed)
      actions.append(
        button('下载本次结果 CSV', () =>
          save(
            '课程注册导入结果.csv',
            '\uFEFF' + exportRows.map((row) => row.map(cell).join(',')).join('\r\n'),
            'text/csv;charset=utf-8',
          ),
        ),
      );
    if (
      !result.committed &&
      !result.blocked &&
      result.rows.some(
        (row) =>
          row.state === 'READY' ||
          row.mappingChanged ||
          row.addClassMember ||
          row.metadataChanged ||
          row.headTeacherChanged,
      )
    ) {
      const commit = button('确认导入课程注册', async () => {
        if (busy) return;
        controls(true);
        commit.disabled = true;
        try {
          showRegistrations(await sendRegistrations(result.plan));
        } catch (error) {
          notice.textContent = error.message + ' 请返回核对并重新生成预览，已选课的行会跳过。';
        } finally {
          controls(false);
        }
      });
      commit.classList.add('import-primary');
      actions.append(commit);
    }
    batchArea.replaceChildren(title, wrap, actions);
    notice.textContent = result.committed
      ? result.blocked
        ? '导入已暂停，已成功的行保留。请核对原因后重新预览。'
        : '已完成课程注册。'
      : result.blocked
        ? '请处理标记行，再生成预览。'
        : '请核对预览。确认后才会创建学期、发布新课程并写入选课。';
    title.focus();
  }
  const preview = button('预览并保存批次', async () => {
    if (busy) return;
    controls(true);
    current = null;
    batchArea.replaceChildren();
    try {
      if (kind.value === 'REGISTRATIONS') {
        await prepareRegistrations();
        return;
      }
      if (kind.value === 'USERS') {
        openingAccess = await window.zhibanAccountOpening.request(tenant).catch((error) => {
          if (error.status === 503) return null;
          throw error;
        });
        userRows = await readUsers();
        showUsers(await sendUsers(false), false);
        return;
      }
      const b = await previewWorkbook();
      show(b);
      batchArea.querySelector('h2').focus();
      notice.textContent = '已保存批次预览；尚未写入教务业务数据。';
      await list(false);
    } catch (e) {
      notice.textContent = window.zhibanAdminForms?.message(e) || e.message;
    } finally {
      controls(false);
    }
  });
  async function list(next = false) {
    const page = await api(base + (next && after ? '?after=' + after : ''));
    columns = page.kinds;
    after = page.next;
    history.replaceChildren(el('h2', '我的批次结果'));
    if (!page.rows.length) history.append(el('p', '暂无批次。'));
    else {
      const wrap = el('div');
      wrap.className = 'import-table-wrap';
      const table = el('table');
      table.setAttribute('aria-label', '我的批次结果');
      const head = el('thead');
      const header = el('tr');
      const labels = ['批次编号', '导入类别', '创建时间', '总行数', '已完成', '需处理', '操作'];
      for (const label of labels) {
        const cell = el('th', label);
        cell.scope = 'col';
        header.append(cell);
      }
      head.append(header);
      const body = el('tbody');
      for (const batch of page.rows) {
        const row = el('tr');
        const number = el('td');
        const id = el('abbr', batch.id.slice(0, 8));
        id.title = batch.id;
        number.append(id);
        row.append(
          number,
          el('td', kindLabelText(batch.kind)),
          el('td', new Date(Number(batch.createdAt)).toLocaleString('zh-CN')),
          el('td', batch.total),
          el('td', batch.completed),
          el('td', batch.blocked),
        );
        const actions = el('td');
        const view = button('查看结果', async () => {
          await read(batch.id);
          batchArea.querySelector('h2')?.focus();
        });
        view.classList.add('import-text-button');
        actions.append(view);
        row.append(actions);
        [...row.cells].forEach((cell, index) => {
          cell.dataset.label = labels[index];
        });
        body.append(row);
      }
      table.append(head, body);
      wrap.append(table);
      history.append(wrap);
    }
    const pager = el('div');
    pager.className = 'import-actions';
    pager.append(
      button('刷新首批', () => {
        if (!busy) list(false).catch((e) => (notice.textContent = e.message));
      }),
    );
    if (after)
      pager.append(
        button('下一批', () => {
          if (!busy) list(true).catch((e) => (notice.textContent = e.message));
        }),
      );
    history.append(pager);
  }
  const inputs = el('div');
  inputs.className = 'import-fields';
  const category = el('div');
  category.className = 'import-field';
  const kindOptions = el('div');
  kindOptions.className = 'import-kind-options';
  kind.id = 'imports-kind';
  kindLabel.htmlFor = kind.id;
  kindOptions.append(kind, template);
  category.append(kindLabel, kindOptions);
  const upload = el('div');
  upload.className = 'import-field';
  const drop = el('div');
  drop.className = 'import-file-box';
  const fileHelp = el('p', '.xlsx / .xls · 最大 8 MB');
  fileHelp.id = 'imports-file-help';
  const rules = el('p', '读取第一个工作表，首行须为模板列名。学号、工号和编号建议使用文本格式。');
  const chooser = el('div');
  chooser.className = 'import-file-chooser';
  const chooseFile = button('选择文件', () => file.click());
  chooseFile.setAttribute('aria-describedby', fileHelp.id);
  const fileName = el('span', '未选择文件');
  fileName.setAttribute('aria-live', 'polite');
  chooser.append(chooseFile, fileName);
  drop.append(file, chooser, fileHelp, rules);
  upload.append(fileLabel, drop);
  hint.className = 'import-hint';
  const actions = el('div');
  actions.className = 'import-actions';
  preview.classList.add('import-primary');
  actions.append(preview);
  inputs.append(category, upload, hint, actions);
  const panel = el('section');
  panel.className = 'import-panel import-workflow';
  panel.setAttribute('aria-label', '导入流程');
  panel.append(steps, notice, inputs, batchArea);
  notice.className = 'import-notice';
  root.replaceChildren(heading, panel, history);
  step(0);
  controls(true);
  try {
    if (platformImport) {
      kind.replaceChildren(new Option('用户数据', 'USERS'));
      kind.value = 'USERS';
      history.hidden = true;
    } else await list();
    updateKind(false);
    controls(false);
    if (params.get('batch')) await read(params.get('batch'));
  } catch (e) {
    notice.textContent = window.zhibanAdminForms?.message(e) || e.message;
  } finally {
    root.setAttribute('aria-busy', 'false');
  }
})();
