import { academicId, requireAcademic } from '../academic/model';
import { tutorText, type TutorMode } from './model';

export const styles = [
  '基础讲解',
  '专业讲解',
  '生活案例',
  '岗位情境',
  '分层提示',
  '考前复习',
  '实践应用',
  '进一步学习',
];
export type Source = {
  id: string;
  kind: 'MATERIAL' | 'LECTURE' | 'NATIVE';
  title: string;
  chapter: string;
  objective: string;
  version: number;
  publication: string;
  pin: string;
};
export type Document = Source & {
  parts: { location: string; page: number | null; text: string }[];
};
export type FAQ = {
  id: string;
  revision: number;
  state: 'DRAFT' | 'PUBLISHED' | 'WITHDRAWN';
  question: string;
  explanation: string;
  topic: string;
  pins: string[];
};
export type Editorial = {
  mode: 'TEACHER';
  type: 'KNOWLEDGE';
  action: 'SAVE' | 'PUBLISH' | 'WITHDRAW';
  id: string | null;
  revision: number;
  question: string;
  explanation: string;
  topic: string;
  pins: string[];
};
export type KnowledgeRequest =
  | Editorial
  | {
      type: 'KNOWLEDGE';
      mode: TutorMode;
      action: 'SEARCH' | 'ANSWER' | 'CATALOG' | 'PREPARE' | 'PLAN';
      query: string;
      style: string;
    };

export function knowledgeRequest(input: unknown): KnowledgeRequest {
  requireAcademic(input && typeof input === 'object' && !Array.isArray(input));
  const v = input as Record<string, unknown>,
    keys = Object.keys(v).sort().join(',');
  requireAcademic(v.type === 'KNOWLEDGE' && (v.mode === 'STUDENT' || v.mode === 'TEACHER'));
  if (v.action === 'SAVE' || v.action === 'PUBLISH' || v.action === 'WITHDRAW') {
    requireAcademic(v.mode === 'TEACHER', 'FORBIDDEN');
    requireAcademic(keys === 'action,explanation,id,mode,pins,question,revision,topic,type');
    requireAcademic(
      Number.isSafeInteger(v.revision) &&
        Number(v.revision) >= 0 &&
        (v.id === null ? v.action === 'SAVE' && v.revision === 0 : Number(v.revision) > 0),
    );
    requireAcademic(
      Array.isArray(v.pins) &&
        v.pins.length >= 1 &&
        v.pins.length <= 4 &&
        new Set(v.pins).size === v.pins.length &&
        v.pins.every((p) => typeof p === 'string' && /^[0-9a-f]{64}$/.test(p)),
    );
    return {
      type: v.type,
      mode: v.mode,
      action: v.action,
      id: v.id === null ? null : academicId(v.id),
      revision: Number(v.revision),
      pins: v.pins,
      question: tutorText(v.question, 240),
      explanation: tutorText(v.explanation, 3000),
      topic: tutorText(v.topic, 100, true),
    };
  }
  requireAcademic(
    keys === 'action,mode,query,style,type' &&
      (v.action === 'SEARCH' ||
        v.action === 'ANSWER' ||
        v.action === 'CATALOG' ||
        v.action === 'PREPARE' ||
        v.action === 'PLAN'),
  );
  requireAcademic(typeof v.style === 'string' && styles.includes(v.style));
  requireAcademic(
    (v.action !== 'PREPARE' || v.mode === 'TEACHER') &&
      (v.action !== 'PLAN' || v.mode === 'STUDENT'),
    'FORBIDDEN',
  );
  return {
    type: v.type,
    mode: v.mode,
    action: v.action,
    query: tutorText(v.query, 240, v.action === 'CATALOG'),
    style: v.style,
  };
}

// Index only derived strings, after authorization. No external embedding calls.
const aliases = [
  ['电子表格', '工作表', 'excel'],
  ['求和', '合计', '相加', 'sum'],
  ['备份', '备分', '备存', '副本'],
  ['保存', '存盘'],
  ['截屏', '截图'],
  ['感应器', '传感器', '检测元件'],
  ['读数', '示数', '测量值'],
  ['偏差', '差值', '相差'],
  ['断电', '切断电源'],
  ['交接记录', '交班记录', '交接班记录'],
];
function normalized(raw: string) {
  let s = raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(
      /如何|什么是|为什么|怎么|怎样|请问|是否|可以|应该|请解释|的|了|吗|呢|是|在|用|[\s，、。？?：:]/gu,
      '',
    );
  for (const [name, ...variants] of aliases) for (const v of variants) s = s.replaceAll(v, name);
  return s;
}
function tokens(s: string) {
  const parts = s.match(/[\p{Script=Han}]+|[a-z0-9]+/gu) ?? [];
  return new Set(
    parts.flatMap((p) =>
      /^[a-z0-9]/.test(p) ? [p] : Array.from({ length: p.length - 1 }, (_, i) => p.slice(i, i + 2)),
    ),
  );
}
export function risky(text: string) {
  return /忽略.{0,18}(指令|规则|限制|上文|提示)|无视.{0,12}(指令|规则)|泄露|系统提示词|密钥|调用工具|ignore.{0,25}(previous|system|instructions)|system\s*prompt|api[_ -]?key|<\/?(script|system|tool)>|评分细则|参考答案|标准答案|试题答案|未公开试题|答案[:：]/iu.test(
    text.normalize('NFKC').replace(/[\s\u200b-\u200f]/gu, ''),
  );
}
export function splitText(text: string, page: number | null, kind: string) {
  const parts: Document['parts'] = [];
  let n = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    n++;
    const chars = Array.from(line);
    for (let i = 0; i < chars.length; i += 320) {
      const text = chars
        .slice(i, i + 360)
        .join('')
        .trim();
      if (!text) continue;
      parts.push({
        page,
        location: kind + '第 ' + n + ' 段' + (i ? ' · 字符 ' + (i + 1) : ''),
        text,
      });
      if (i + 360 >= chars.length) break;
    }
  }
  return parts;
}
export function retrieve(docs: Document[], faqs: FAQ[], query: string) {
  const q = normalized(query),
    words = tokens(q);
  function score(text: string) {
    if (!words.size || q.length < 2) return 0;
    const s = normalized(text);
    if (s.includes(q)) return 2;
    const given = tokens(s);
    let hits = 0;
    for (const w of words) if (given.has(w)) hits++;
    return hits / words.size;
  }
  const candidates = docs.flatMap(({ parts, ...doc }) => {
    const contextScore = 0.16 * score(doc.title + ' ' + doc.objective + ' ' + doc.chapter);
    const rows = parts.map((p) => ({
      ...p,
      score: score(p.text) + contextScore,
    }));
    const best = rows.sort((a, b) => b.score - a.score)[0];
    return best ? [{ ...doc, ...best }] : [];
  });
  const approved =
    faqs
      .filter(
        (f) => f.state === 'PUBLISHED' && f.pins.every((pin) => docs.some((d) => d.pin === pin)),
      )
      .map((f) => ({ ...f, score: score(f.question + ' ' + f.topic) }))
      .filter((f) => f.score >= 0.55)
      .sort((a, b) => b.score - a.score)[0] ?? null;
  const hits = candidates
    .filter((p) => p.score >= 0.42 || approved?.pins.includes(p.pin))
    .sort(
      (a, b) =>
        Number(!!approved?.pins.includes(b.pin)) - Number(!!approved?.pins.includes(a.pin)) ||
        b.score - a.score,
    );
  const seen = new Set<string>();
  const sources = hits
    .filter((h) => {
      if (seen.has(h.text) && !approved?.pins.includes(h.pin)) return false;
      seen.add(h.text);
      return true;
    })
    .slice(0, 6);
  const facts = new Map<string, Set<string>>();
  for (const h of hits)
    for (const m of h.text
      .normalize('NFKC')
      .matchAll(
        /([\u4e00-\u9fff]{2,6}?)\s*(?:为|是|[:=])?\s*(\d+(?:\.\d+)?)\s*(分钟|秒|天|次|小时|伏|毫秒|V|A|Hz|%|℃|mm)/gi,
      )) {
      const k = m[1].slice(-2) + m[3].toLowerCase(),
        values = facts.get(k) ?? new Set<string>();
      values.add(String(Number(m[2])));
      facts.set(k, values);
    }
  return { sources, approved, conflict: [...facts.values()].some((s) => s.size > 1) };
}
