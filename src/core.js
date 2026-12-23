/* 관내 전보내신서 점검 핵심 로직 (브라우저·Node 공용, 외부 통신 없음) */
(function (root) {
'use strict';

/* ================= 기준 데이터 (매년 규정 개정 시 여기만 수정) ================= */
const CONFIG = {
  title: '2027. 3. 1.자 구미교육지원청 관내 전보',
  baseDate: '2027-02-28',          // 경력 산정 기준일
  careerFrom: '2022-03-01',        // 일반경력점 산정 시작(최근 5년)
  monthlyFromYear: 2026,           // 이 학년도부터 월평정점(근무월수환산점) 칸에 입력
  expireMonths: 60,                // 교사 현임교 근무상한 5년 (점검 대상: 교사 내신서만)
  minMonthsForRegular: 12,         // 현임교 1년 미만은 정기 전보 내신 불가
  maxWish: { '희망': 4, '만기': 6, '조정': 6, '특례': 1 },
  gradeTable: {
    1: ['선주', '금오', '송정', '형곡', '형일', '오태', '도봉', '옥계동부', '원호', '해마루', '구미문성', '구미인덕', '구미신당'],
    2: ['도산유', '상모유', '도산', '상모', '인동', '옥계', '비산', '도량', '형남', '양포', '인의', '원남', '구평남부', '구미사곡', '진평', '천생', '구미왕산', '구미봉곡', '정수', '선산', '구미원당', '문장'],
    3: ['구미', '광평', '구평', '구미신평', '지산', '신기', '황상', '야은', '고아', '남계', '구미오산'],
    4: ['해평', '산동', '구운', '장천'],
    5: ['무을', '옥성', '덕촌', '도개'],
  },
  // 최근 5년 급지 변경 학교: 학년도별 급지
  gradeHistory: {
    '구미오산': { 2022: 2, 2023: 2, 2024: 2, 2025: 3, 2026: 3 },
    '문장':     { 2022: 1, 2023: 1, 2024: 1, 2025: 2, 2026: 2 },
    '구미문성': { 2022: 2, 2023: 1, 2024: 1, 2025: 1, 2026: 1 },
    '구미인덕': { 2022: 2, 2023: 1, 2024: 1, 2025: 1, 2026: 1 },
    '구미신당': { 2022: 2, 2023: 2, 2024: 2, 2025: 1, 2026: 1 },
  },
  // 포상점 배점(별표1 3-다). 위에서부터 먼저 맞는 것 적용
  awardPoints: [
    { re: /훈장|포장|대통령|국무총리|모범공무원/, pt: 2.5 },
    { re: /장관|교육부|총장\(4년제\)|대학교총장|중앙교육연수원|국립특수교육원/, pt: 2.0 },
    { re: /교육감|도지사|시장|총장/, pt: 1.5 },
    { re: /교육장|연수원장|직속기관장/, pt: 1.0 },
  ],
  // 가산점 구분별 상한(별표1 1-나, 3). re는 내신서의 ‘가산구분’ 칸에 적용
  bonusCaps: [
    { re: /집단/, cap: 3, name: '집단활동 실적점' },
    { re: /특수경력/, cap: 4, name: '특수경력점' },
    { re: /특수가산/, cap: 2, name: '특수가산점' },
    { re: /장애/, cap: 2, name: '장애인 교사 가산점' },
    { re: /연구/, cap: 5, name: '연구실적점' },
    { re: /표창|포상|훈장|포장/, cap: 2.5, name: '포상점' },
  ],
  validReasons: ['희망', '만기', '특례', '조정', '기타', '비정기', '유예'],
};

/* ================= 유틸 ================= */
const nz = s => (s || '').replace(/\s+/g, '');
const round1 = v => Math.round((v + 1e-9) * 10) / 10;
const eq = (a, b, tol = 0.005) => Math.abs(a - b) <= tol;
const fmt1 = v => (Math.round(v * 10) / 10).toFixed(1);
const fmt2 = v => v.toFixed(2);
const fmt3 = v => v.toFixed(3);

function parseDate(s) {
  const m = /(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/.exec(s || '');
  if (!m) return null;
  return { y: +m[1], m: +m[2], d: +m[3], str: `${m[1]}. ${+m[2]}. ${+m[3]}.` };
}
function parseRange(s) {
  const ds = (s || '').match(/\d{4}[.\-/]\d{1,2}[.\-/]\d{1,2}/g) || [];
  if (ds.length < 2) return null;
  return { s: parseDate(ds[0]), e: parseDate(ds[1]) };
}
function dkey(d) { return d.y * 10000 + d.m * 100 + d.d; }
function addDay(d) {
  const t = new Date(Date.UTC(d.y, d.m - 1, d.d + 1));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
function subDay(d) {
  const t = new Date(Date.UTC(d.y, d.m - 1, d.d - 1));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
/* 가산점 종류는 가산구분으로만 판단. 집단활동실적점의 가산항목에도 ‘우수교(교육감표창)’, ‘연구학교’가 들어가므로
   항목 이름은 가산구분 칸이 비었을 때만, 괄호 안을 빼고 참고한다. */
function bonusKind(r) {
  const cat = nz(r.cat);
  if (!cat && /우수교|우수학교|우수유치원|연구학교|중심학교/.test(nz(r.item))) return '집단활동 실적점';
  const c = CONFIG.bonusCaps.find(x => x.re.test(cat || nz(r.item).replace(/\(.*?\)/g, '')));
  return c ? c.name : null;
}
/* 역법 계산(민법 제160조): 시작일~종료일(종료일 포함) 개월수, 1개월 미만 버림 */
function monthsBetween(s, e) {
  const e1 = addDay(e);
  let m = (e1.y - s.y) * 12 + (e1.m - s.m);
  if (e1.d < s.d) m -= 1;
  return Math.max(0, m);
}
function parseYM(s) {
  const m = /(\d+)\s*년\s*(\d+)\s*월/.exec(s || '');
  if (!m) return null;
  return +m[1] * 12 + +m[2];
}
const ymStr = n => `${Math.floor(n / 12)}년 ${n % 12}월`;
const num = s => { const m = /-?\d+(\.\d+)?/.exec((s || '').replace(/,/g, '')); return m ? parseFloat(m[0]) : null; };
const acadYear = d => (d.m >= 3 ? d.y : d.y - 1);

function schoolKey(name) {
  let n = nz(name).replace(/^경상북도/, '');
  if (/교육지원청|Wee센터|특수교육지원센터/.test(n)) return { key: n, office: true };
  n = n.replace(/\(.*?\)/g, '');
  // 병설유치원은 급지표에서 초등학교와 같은 이름으로 찾음 (구미초등학교병설유치원 → '구미')
  if (/병설유(치원)?$/.test(n)) { const el = n.replace(/(초등학교|초)?병설유(치원)?$/, ''); return { key: el + '병설유', grade: el, kinder: true }; }
  if (/유치원$/.test(n)) return { key: n.replace(/유치원$/, '') + '유' };
  return { key: n.replace(/초등학교$|초$/, '') };
}
function baseGrade(name) {
  const k = schoolKey(name);
  if (k.office) return 5;
  const gk = k.grade || k.key;
  for (const g of Object.keys(CONFIG.gradeTable)) if (CONFIG.gradeTable[g].includes(gk)) return +g;
  return null;
}
function gradeFor(name, ay) {
  const k = schoolKey(name);
  const h = CONFIG.gradeHistory[k.grade || k.key];
  if (h && h[ay] != null) return h[ay];
  return baseGrade(name);
}
const parseGrade = s => { const m = /(\d)\s*급지/.exec(s || ''); return m ? +m[1] : null; };

function maskName(s) {
  const n = (s || '').split('/')[0].trim();
  if (!n) return '';
  return n[0] + '○'.repeat(Math.max(1, n.length - 1));
}

/* ================= PDF 텍스트 → 내신서 구조 ================= */
const BASIC_LABELS = ['소속', '직위', '성명', '성별', '생년월일(연령)', '주민등록번호', '도로명주소', '대상자구분', '생활근거지', '전보사유',
  '총교육경력', '교직근속경력', '유보/하처', '현임교', '현임교근무기간', '현임교근무년월', '현임교구역', '현임교급지', '현소속교육청',
  '전임교', '전임교근무기간', '전임교근무년월', '전임교구역', '전임교급지', '전전임교', '전전임교근무기간', '전전임교근무년월', '전전임교구역', '전전임교급지',
  '동일시군근무기간', '동일시군근무년월', '순회교사희망여부', '특수학급교사여부', '승진후보자명부', '타시도교류/교환내신기관'];
const EXTRA_LABELS = ['참고사항', '첨부물1', '첨부물2', '첨부물3', '첨부물4', '첨부물5'];
const DEFER_LABELS = ['항목', '유예사유', '특례사유', '유예사유설명', '특례사유설명', '학교장의견'];

/* pages: [{ items:[{x,y,w,str}] }]  (y는 위에서부터 아래로) → 내신서 배열 */
function splitDocuments(pages) {
  const docs = [];
  let cur = null;
  pages.forEach((pg, pi) => {
    const items = pg.items.filter(it => it.str && it.str.trim() && it.y < 805);
    const starts = items.some(it => nz(it.str).includes('※전보기본사항'));
    if (starts || !cur) { cur = { pages: [], items: [] }; docs.push(cur); }
    cur.pages.push(pi + 1);
    const off = (cur.pages.length - 1) * 1000;
    for (const it of items) cur.items.push({ x: it.x, y: it.y + off, w: it.w || 0, str: it.str.trim(), cx: it.x + (it.w || 0) / 2 });
  });
  return docs.filter(d => d.items.length);
}

// 표가 다음 쪽으로 넘어가면 나이스가 '※ 가산점' 같은 제목과 머리글을 다시 인쇄하므로, 같은 제목의 조각을 모두 모은다.
// 반환: { 제목: [조각1 items, 조각2 items, …] }
function sections(items) {
  const heads = items.filter(it => /^※/.test(it.str)).sort((a, b) => a.y - b.y);
  const out = {};
  heads.forEach((h, i) => {
    const name = nz(h.str).replace('※', '');
    const y0 = h.y + 2, y1 = i + 1 < heads.length ? heads[i + 1].y - 2 : Infinity;
    (out[name] = out[name] || []).push(items.filter(it => it !== h && it.y > y0 && it.y < y1));
  });
  return out;
}

function clusterRows(items, tol = 8) {
  const s = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  for (const it of s) {
    const r = rows[rows.length - 1];
    if (r && it.y - r.y0 <= tol) r.items.push(it); else rows.push({ y0: it.y, items: [it] });
  }
  rows.forEach(r => r.items.sort((a, b) => a.x - b.x));
  return rows;
}

// 한 칸 안의 글자 조각을 이어 붙인다. 같은 줄의 조각은 공백으로, 칸 폭 때문에 다음 줄로
// 넘어간 조각은 공백 없이 붙인다(나이스 PDF는 실제 띄어쓰기를 한 조각 안에 그대로 담음).
function joinCell(parts) {
  const s = [...parts].sort((a, b) => a.y - b.y);
  const lines = [];
  for (const it of s) {
    const ln = lines[lines.length - 1];
    if (ln && Math.abs(it.y - ln.y) <= 2) ln.items.push(it); else lines.push({ y: it.y, items: [it] });
  }
  return lines.map(l => l.items.sort((a, b) => a.x - b.x).map(it => it.str).join(' ')).join('');
}

function labelValues(items, labels) {
  const L = new Set(labels.map(nz));
  const out = {}, parts = {};
  let slots = [];
  for (const row of clusterRows(items)) {
    const labs = row.items.filter(it => L.has(nz(it.str)));
    if (labs.length) {
      slots = labs.map((l, i) => ({ label: nz(l.str), x0: l.x + l.w, x1: i + 1 < labs.length ? labs[i + 1].x : Infinity }));
      for (const s of slots) if (!(s.label in out)) out[s.label] = '';
    }
    for (const it of row.items) {
      if (L.has(nz(it.str))) continue;
      const slot = slots.find(s => it.x >= s.x0 - 3 && it.x < s.x1) || null;
      if (slot) (parts[slot.label] = parts[slot.label] || []).push(it);
    }
  }
  for (const k in parts) out[k] = joinCell(parts[k]);
  return out;
}

function columnCenters(items, headDefs) {
  // headDefs: [{key, re, nth}]
  const cols = [];
  const top = Math.min(...items.map(it => it.y));
  const head = items.filter(it => it.y <= top + 16);
  for (const h of headDefs) {
    const found = head.filter(it => h.re.test(nz(it.str))).sort((a, b) => a.x - b.x);
    const f = found[h.nth || 0];
    if (f) cols.push({ key: h.key, cx: f.cx, y: f.y });
  }
  return cols;
}
const nearestCol = (cols, cx) => cols.reduce((b, c) => (!b || Math.abs(c.cx - cx) < Math.abs(b.cx - cx) ? c : b), null);

function tableRows(items, cols, anchorKey, anchorRe, headerBottom, stopRe) {
  const body = items.filter(it => it.y > headerBottom + 2);
  const stopItem = body.filter(it => stopRe && stopRe.test(nz(it.str))).sort((a, b) => a.y - b.y)[0];
  const limit = stopItem ? stopItem.y - 4 : Infinity;
  const anchors = body.filter(it => it.y < limit && anchorRe.test(nz(it.str)) && nearestCol(cols, it.cx)?.key === anchorKey).sort((a, b) => a.y - b.y);
  const rows = anchors.map(a => ({ y: a.y, cells: {} }));
  for (const it of body) {
    if (it.y >= limit) continue;
    let best = null;
    for (const r of rows) if (Math.abs(r.y - it.y) <= 10 && (!best || Math.abs(r.y - it.y) < Math.abs(best.y - it.y))) best = r;
    if (!best) continue;
    const c = nearestCol(cols, it.cx);
    ((best.parts = best.parts || {})[c.key] = best.parts[c.key] || []).push(it);
  }
  for (const r of rows) { for (const k in r.parts || {}) r.cells[k] = joinCell(r.parts[k]); delete r.parts; }
  // 합계 행
  let sum = null;
  if (stopItem) {
    const sitems = body.filter(it => Math.abs(it.y - stopItem.y) <= 6);
    sum = { capText: '', cells: {} };
    for (const it of sitems) {
      const t = nz(it.str);
      if (/상한점적용/.test(t)) sum.cap = num(t.split(':').pop());
      else if (/^-?\d+(\.\d+)?$/.test(t)) { const c = nearestCol(cols, it.cx); sum.cells[c.key] = num(t); }
    }
  }
  return { rows, sum };
}

// 쪽이 나뉜 표를 조각별로 읽어 행을 잇는다. 머리글이 없는 조각은 앞 조각의 열 위치를 쓴다. 합계는 마지막에 나온 것.
function readTable(segs, headDefs, minCols, headerBottom, anchorKey, anchorRe, stopRe) {
  const out = { rows: [], sum: null, ok: false };
  let cols = null;
  for (const seg of segs) {
    if (!seg.length) continue;
    const own = columnCenters(seg, headDefs);
    const hasHead = own.length >= minCols;
    if (hasHead) { cols = own; out.ok = true; }
    if (!cols) continue;
    const t = tableRows(seg, cols, anchorKey, anchorRe, hasHead ? headerBottom(seg, own) : -Infinity, stopRe);
    out.rows.push(...t.rows);
    if (t.sum) out.sum = t.sum;
  }
  return out;
}

function parseDocument(doc) {
  const sec = sections(doc.items);
  const segsOf = k => sec[Object.keys(sec).find(n => n.startsWith(k))] || [];
  const get = k => segsOf(k).flat();
  const colsBottom = (seg, cols) => Math.max(...cols.map(c => c.y));
  const r = { pages: doc.pages, warnings: [] };
  r.basic = labelValues(get('전보기본사항'), BASIC_LABELS);
  r.extra = labelValues(get('추가기본사항'), EXTRA_LABELS);
  r.defer = labelValues(get('유예및특례'), DEFER_LABELS);

  // 근무경력환산점
  const ct = readTable(segsOf('근무경력환산점'), [
    { key: 'cat', re: /^근무지경력/, nth: 0 }, { key: 'item', re: /^근무지경력/, nth: 1 },
    { key: 'org', re: /^기관명$/ }, { key: 'start', re: /^근무시작/ }, { key: 'end', re: /^근무종료/ },
    { key: 'ym', re: /^년월수$/ }, { key: 'grade', re: /^급지/ }, { key: 'yearPt', re: /^근무년수/ },
    { key: 'monPt', re: /^근무월수/ }, { key: 'total', re: /^총점$/ }, { key: 'note', re: /^비고$/ }], 9,
  (seg, cols) => Math.max(...seg.filter(it => /^(구분|항목|일|환산점|기관명|년월수|급지정보|총점|비고)$/.test(nz(it.str)) && it.y < cols[0].y + 15).map(it => it.y)),
  'start', /^\d{4}[-.]\d{2}[-.]\d{2}$/, /^합$|^합계$|상한점적용/);
  r.career = { rows: [], sum: null, ok: ct.ok };
  if (ct.ok) {
    r.career.rows = ct.rows.map(x => ({
      cat: x.cells.cat || '', item: x.cells.item || '', org: x.cells.org || '', start: parseDate(x.cells.start), end: parseDate(x.cells.end),
      ymText: x.cells.ym || '', months: parseYM(x.cells.ym), gradeText: x.cells.grade || '', grade: parseGrade(x.cells.grade),
      yearPt: num(x.cells.yearPt) || 0, monPt: num(x.cells.monPt) || 0, total: num(x.cells.total) || 0, note: x.cells.note || '',
      yearPtRaw: x.cells.yearPt, monPtRaw: x.cells.monPt,
    }));
    if (ct.sum) r.career.sum = { cap: ct.sum.cap, total: ct.sum.cells.total != null ? ct.sum.cells.total : null };
  } else if (get('근무경력환산점').length) r.warnings.push('근무경력환산점 표의 머리글을 찾지 못했습니다.');

  // 가산점
  const bt = readTable(segsOf('가산점'), [{ key: 'cat', re: /^가산구분$/ }, { key: 'item', re: /^가산항목$/ }, { key: 'pt', re: /^평정점$/ }, { key: 'note', re: /^비고$/ }], 3,
  colsBottom, 'pt', /^-?\d+(\.\d+)?$/, /^합계$|^합$|상한점적용/);
  r.bonus = {
    rows: bt.rows.map(x => ({ cat: x.cells.cat || '', item: x.cells.item || '', pt: num(x.cells.pt) || 0, note: x.cells.note || '' })),
    sum: bt.sum ? { cap: bt.sum.cap, total: bt.sum.cells.pt != null ? bt.sum.cells.pt : null } : null,
  };

  // 근무희망지
  const wt = readTable(segsOf('근무희망지'), [{ key: 'no', re: /^희망순번$/ }, { key: 'office', re: /^희망지역청$/ }, { key: 'school', re: /^희망학교$/ }, { key: 'zone', re: /^희망구역/ }, { key: 'note', re: /^비고$/ }], 3,
  colsBottom, 'no', /^\d+$/, null);
  r.wish = wt.rows.map(x => ({ no: +x.cells.no, office: x.cells.office || '', school: x.cells.school || '', zone: x.cells.zone || '', note: x.cells.note || '' }));

  // 총점
  const ts = get('총점');
  const lt = ts.find(it => nz(it.str) === '총점합계');
  const lc = ts.find(it => /^상한점적용환산점합계$/.test(nz(it.str)));
  r.grand = { total: null, cap: null };
  const pick = lab => {
    if (!lab) return null;
    const c = ts.filter(it => it.y > lab.y + 2 && it.y < lab.y + 45 && /^-?\d+(\.\d+)?$/.test(nz(it.str)))
      .sort((a, b) => Math.abs(a.cx - lab.cx) - Math.abs(b.cx - lab.cx))[0];
    return c ? num(c.str) : null;
  };
  r.grand.total = pick(lt); r.grand.cap = pick(lc);
  return r;
}

/* ================= 점검 규칙 ================= */
/* A24 생활근거지 형식: "시 두 자 + 공백 + 동(읍·면) 두 자" (예: 구미 송정, 김천 율곡).
   대구는 NEIS가 "대구 + 구·군"으로 적으므로(예: 대구 수성, 대구 북구, 대구 달서구) 대구 구·군 이름이면 통과. */
const DAEGU_GU = ['중', '동', '서', '남', '북', '수성', '달서', '달성', '군위'];
function checkHome(raw) {
  const out = [];
  const add = (sev, where, msg, fix) => out.push({ sev, where, msg, fix });
  const home = (raw || '').trim().replace(/\s+/g, ' ');
  // 대구: 구·군 이름 두 글자 기준(교감 연수자료 2026-12). 한 글자 구는 ‘구’를 붙여 두 자(대구 북구), 두 글자 구·군은 그대로(대구 수성)
  const dg = home.match(/^대구(광역시|시)? ?([가-힣]+?)(구|군)?$/);
  if (dg && DAEGU_GU.includes(dg[2])) {
    const right = `대구 ${dg[2].length === 1 ? dg[2] + '구' : dg[2]}`;
    if (home === right) add('통과', '생활근거지', home);
    else add('오류', '전보기본사항 생활근거지', `생활근거지는 구·군 이름을 두 글자로 씁니다(대구 수성○, 대구 수성구×, 대구 북구○, 대구 북×). 현재 입력: ‘${home}’`, right);
    return out;
  }
  if (/^대구(광역시|시)?( |$)/.test(home)) {
    add('오류', '전보기본사항 생활근거지', `생활근거지가 대구이면 ‘대구 수성’, ‘대구 북구’, ‘대구 달서’처럼 ‘대구’ 뒤에 구·군 이름을 두 글자로 입력해 주세요(중구·동구·서구·남구·북구·수성·달서·달성·군위). 현재 입력: ‘${home}’`, '대구 + 구·군 두 글자 (예: 대구 수성, 대구 북구)');
    return out;
  }
  if (!home) add('오류', '전보기본사항 생활근거지', '생활근거지 칸이 비어 있습니다. ‘구미 ○○’처럼 시와 동 이름 두 자로 입력해 주세요.');
  else if (/^[가-힣]{2} [가-힣]{2}$/.test(home) && !/[시군구]$/.test(home.split(' ')[0])) add('통과', '생활근거지', home);
  else {
    const tk = home.replace(/^(경상북도|경북|대구광역시|대구)\s*/, '').split(' ').filter(Boolean);
    const city = tk.length ? tk[0].replace(/(시|군)$/, '') : '';
    const dong = tk.length > 1 ? tk[tk.length - 1].replace(/\d+(가)?(동|읍|면|리)$|(동|읍|면|리)$/, '') : '';
    if (city.length === 2 && dong.length > 2 && /^[가-힣]+$/.test(dong)) add('확인', '전보기본사항 생활근거지', `생활근거지의 동(읍·면) 이름이 두 자보다 깁니다(현재 입력: ‘${home}’). ‘구미 ○○’처럼 두 자로 쓰는 것이 원칙이므로 맞게 입력했는지 확인해 주세요.`);
    else {
    const sug = city.length === 2 && dong.length === 2 ? `${city} ${dong}` : /^[가-힣]{4}$/.test(home) ? `${home.slice(0, 2)} ${home.slice(2)}` : null;
    add('오류', '전보기본사항 생활근거지', `생활근거지는 ‘구미 ○○’, ‘김천 ○○’처럼 시 이름 두 자와 동(읍·면) 이름 두 자로 입력해야 합니다${sug ? '' : '(시·동·읍·면 글자 없이)'}. 현재 입력: ‘${home}’`, sug || '시 두 자 + 동 두 자 (예: 구미 송정)');
    }
  }

  return out;
}

function check(d) {
  const F = [];  // {id, sev:'오류'|'확인'|'통과', where, msg, fix?}
  const add = (id, sev, where, msg, fix) => F.push({ id, sev, where, msg, fix });
  const b = d.basic;
  const base = parseDate(CONFIG.baseDate);
  const careerFrom = parseDate(CONFIG.careerFrom);
  const pos = b['직위'] || '';
  if (/교감|원감|교장|원장/.test(pos))
    add('대상', '확인', '전보기본사항 직위', `직위가 ‘${pos}’입니다. 이 점검기는 교사 내신서 기준이라 교(원)감 전보조서는 결과가 맞지 않을 수 있습니다.`);
  const reason = nz(b['전보사유']);
  const curSchool = b['현임교'] || '';

  // 필수칸
  const req = [['전보사유', '전보사유'], ['현임교', '현임교'], ['현임교근무기간', '현임교근무기간'], ['현임교급지', '현임교급지'], ['현임교구역', '현임교구역']];
  const miss = req.filter(([k]) => !nz(b[k])).map(([, n]) => n);
  if (miss.length) add('필수', '오류', '전보기본사항', `${miss.join(', ')} 칸이 비어 있습니다.`);
  if (reason && !CONFIG.validReasons.some(v => reason.includes(v)))
    add('필수', '확인', '전보기본사항', `전보사유 ‘${b['전보사유']}’가 일반적인 내신 종별(만기·희망·특례·조정·기타)과 다릅니다.`);

  // A24 생활근거지 형식
  checkHome(b['생활근거지']).forEach(f => add('A24', f.sev, f.where, f.msg, f.fix));

  // A25 만기·조정 전보자는 유보/하처 칸에 하처가 표시(조정 추가: 교감 연수자료 2026-12)
  const hcKind = ['만기', '조정'].find(k => reason.includes(k));
  if (hcKind) {
    const hc = (b['유보/하처'] || '').trim();
    if (!/하처/.test(nz(hc))) add('A25', '오류', '전보기본사항 유보/하처', `전보사유가 ‘${hcKind}’인데 유보/하처 칸이 ${hc ? `‘${hc}’로 되어 있습니다` : '비어 있습니다'}. 만기·조정 전보자는 6개 학교를 희망하고 ‘하처가’로 표시해야 합니다.`, '하처가');
    else add('A25', '통과', '유보/하처', hc);
  }

  // A1 현임교 급지
  const g0 = baseGrade(curSchool), gw = parseGrade(b['현임교급지']);
  if (curSchool) {
    if (g0 == null) add('A1', '확인', '전보기본사항', `현임교 ‘${curSchool}’를 인사급지표에서 찾지 못했습니다. 급지(${b['현임교급지'] || '미기재'})를 직접 확인해 주세요.`);
    else if (gw != null && gw !== g0) add('A1', '오류', '전보기본사항 현임교급지', `현임교급지가 ${gw}급지로 기재되어 있으나, 인사급지표상 ${g0}급지입니다.`, `${g0}급지`);
    else add('A1', '통과', '현임교급지', `${g0}급지 일치`);
  }

  // A8 기본사항 기간·년월
  const curR = parseRange(b['현임교근무기간']);
  const pairs = [['현임교', '현임교근무기간', '현임교근무년월'], ['전임교', '전임교근무기간', '전임교근무년월'], ['전전임교', '전전임교근무기간', '전전임교근무년월'], ['동일시군', '동일시군근무기간', '동일시군근무년월']];
  let a8bad = 0; const shortNotes = [];
  for (const [n, pk, yk] of pairs) {
    const rg = parseRange(b[pk]); const ym = parseYM(b[yk]);
    if (!rg && !nz(b[yk])) continue;
    if (!rg || ym == null) { add('A8', '확인', `전보기본사항 ${n}`, `${n} 근무기간 또는 근무년월을 읽지 못했습니다(기간: ${b[pk] || '없음'}, 년월: ${b[yk] || '없음'}).`); a8bad++; continue; }
    const m = monthsBetween(rg.s, rg.e);
    // 근무년월(근속경력)은 나이스가 휴직(육아휴직 포함) 기간을 빼고 자동 산출해 만기 판정에 쓰는 값이므로
    // 근무기간보다 짧은 것은 정상(통과, 차이만 안내). 근무기간보다 길면 [확인](다른 사례가 있을 수 있어 [수정] 대신, 사용자 확정 2026-12-17)
    if (ym < m) { const diff = m - ym; shortNotes.push(`${n} ${ymStr(ym)}(근무기간 ${ymStr(m)}, ${diff >= 12 ? ymStr(diff) : diff + '개월'} 차이)`); }
    else if (ym > m) { add('A8', '확인', `전보기본사항 ${n}근무년월`, `${n} 근무기간(${rg.s.str}~${rg.e.str})은 ${ymStr(m)}인데 근무년월이 ${ymStr(ym)}로 근무기간보다 길게 기재되어 있습니다. 나이스에서 불러온 값이 맞는지 확인해 주세요.`); a8bad++; }
  }
  if (!a8bad) add('A8', '통과', '기본사항 기간·년월', shortNotes.length ? `근무기간보다 짧은 근무년월: ${shortNotes.join(', ')}. 나이스가 휴직(육아휴직 포함) 기간을 빼고 자동 산출한 값이므로 그대로 두면 됩니다.` : '모두 일치');
  if (curR && dkey(curR.e) !== dkey(base)) add('A8', '확인', '전보기본사항 현임교근무기간', `현임교 근무기간 종료일이 ${curR.e.str}입니다. 기준일(${base.str})과 다릅니다.`);
  const tot = parseYM(b['총교육경력']), ten = parseYM(b['교직근속경력']);
  // A23 총교육경력은 교직근속경력과 같은 값이어야 함(임용 전 경력이 있어도 교직근속경력 기준)
  if (tot != null && ten != null) {
    if (tot !== ten) add('A23', '오류', '전보기본사항 총교육경력', `총교육경력(${ymStr(tot)})과 교직근속경력(${ymStr(ten)})이 다릅니다. 임용 전 경력이 있더라도 총교육경력은 교직근속경력 값과 같게 입력해야 합니다.`, ymStr(ten));
    else add('A23', '통과', '총교육경력', `교직근속경력과 일치(${ymStr(ten)})`);
  } else if (!nz(b['총교육경력']) || !nz(b['교직근속경력'])) add('A23', '확인', '전보기본사항', '총교육경력 또는 교직근속경력 칸을 읽지 못했습니다. 두 값이 같은지 확인해 주세요.');

  // A10, A11 자격·만기
  const curM = curR ? monthsBetween(curR.s, curR.e) : null;
  if (curM != null) {
    const lim = CONFIG.expireMonths;
    const limTxt = `${lim / 12}년`;
    if (curM < CONFIG.minMonthsForRegular && /희망|만기/.test(reason))
      add('A10', '오류', '전보기본사항 전보사유', `현임교 근무가 ${ymStr(curM)}로 1년 미만이라 정기 전보(${b['전보사유']}) 내신 대상이 아닙니다(인사관리기준 제8조 ①). 특례·비정기 해당 여부를 확인해 주세요.`);
    else add('A10', '통과', '내신 자격', `현임교 ${ymStr(curM)}`);
    if (reason.includes('만기') && curM < lim) add('A11', '오류', '전보기본사항 전보사유', `전보사유가 ‘만기’이나 현임교 근무가 ${ymStr(curM)}로 근무상한(${limTxt})에 미달합니다.`);
    else if (!reason.includes('만기') && curM >= lim && !/유예/.test(reason)) add('A11', '확인', '전보기본사항 전보사유', `현임교 근무가 ${ymStr(curM)}로 근무상한(${limTxt})에 도달했는데 전보사유가 ‘${b['전보사유'] || '미기재'}’입니다. 만기 또는 유예 대상 여부를 확인해 주세요.`);
    else add('A11', '통과', '만기 표시', reason.includes('만기') ? '만기 해당' : '만기 아님');
  }

  // 근무경력환산점 A2~A7, A9
  const rows = d.career.rows;
  let expSum = 0, rowErr = false;
  if (!d.career.ok) add('A6', '확인', '근무경력환산점', '근무경력환산점 표를 읽지 못했습니다. 직접 확인해 주세요.');
  else if (!rows.length) add('A3', '오류', '근무경력환산점', '근무경력환산점 행이 없습니다. 현임교 최근 5년 경력을 입력해야 합니다.');
  rows.forEach((r, i) => {
    const where = `근무경력환산점 ${i + 1}행(${r.start ? r.start.str : '?'}~${r.end ? r.end.str : '?'})`;
    if (!r.start || !r.end) { add('A5', '확인', where, '근무 시작일·종료일을 읽지 못했습니다.'); return; }
    const m = monthsBetween(r.start, r.end);
    let bad = false;
    // A3 범위·기관
    if (curSchool && schoolKey(r.org).key !== schoolKey(curSchool).key) { add('A3', '오류', where, `기관명이 현임교가 아닙니다(‘${r.org}’). 일반경력점은 현임교 최근 5년 경력만 산정합니다(별표1 1-가).`); bad = true; }
    if (dkey(r.start) < dkey(careerFrom) || dkey(r.end) > dkey(base)) { add('A3', '오류', where, `산정 기간(${careerFrom.str}~${base.str})을 벗어난 기간이 포함되어 있습니다.`); bad = true; }
    // A5 년월수
    if (r.months == null) add('A5', '확인', where, `년월수(‘${r.ymText}’)를 읽지 못했습니다.`);
    else if (r.months !== m) { add('A5', '오류', where, `년월수가 ${ymStr(r.months)}로 기재되어 있으나 근무기간으로 계산하면 ${ymStr(m)}입니다.`, ymStr(m)); bad = true; }
    // 학년도·급지
    const ay0 = acadYear(r.start), ay1 = acadYear(r.end);
    const gExp = gradeFor(r.org || curSchool, ay0);
    if (ay0 < CONFIG.monthlyFromYear && ay1 >= CONFIG.monthlyFromYear)
      { add('A6', '오류', where, `${CONFIG.monthlyFromYear}. 3. 1. 전후 기간이 한 행에 합쳐져 있습니다. ${CONFIG.monthlyFromYear}학년도 이후 근무분은 따로 나누어 근무월수환산점(월평정점) 칸에 입력해야 합니다.`); bad = true; }
    if (ay0 !== ay1) {
      const gs = new Set(); for (let y = ay0; y <= ay1; y++) gs.add(gradeFor(r.org || curSchool, y));
      if (gs.size > 1) { add('A2', '오류', where, `이 기간 중 학교 급지가 바뀌었습니다(${[...gs].join('·')}급지). 학년도별로 행을 나누어 급지를 적용해야 합니다.`); bad = true; }
    }
    if (gExp == null) add('A2', '확인', where, `기관 ‘${r.org}’의 급지를 급지표에서 찾지 못했습니다.`);
    else if (r.grade != null && r.grade !== gExp) { add('A2', '오류', where, `급지정보가 ${r.grade}급지로 기재되어 있으나 ${ay0}학년도 급지는 ${gExp}급지입니다.`, `${gExp}급지`); bad = true; }
    // A6 환산점
    const g = gExp != null ? gExp : r.grade;
    if (g != null) {
      const monthly = ay0 >= CONFIG.monthlyFromYear;
      // 2026학년도 이후: 월수 비례(1개월 미만 버림). 2025학년도 이전: 6개월 이상은 1년, 6개월 미만은 버림(사용자 확정 2026-12-07)
      const yrs = Math.floor(m / 12) + (m % 12 >= 6 ? 1 : 0);
      const exp = monthly ? round1(g * m / 12) : round1(g * yrs);
      const how = monthly ? `${g}급지 ${m}개월은` : `${g}급지 ${ymStr(m)}은 ${yrs}년으로 계산해(6개월 이상 1년, 미만 버림)`;
      expSum += exp;
      const colName = monthly ? '근무월수환산점(월평정점)' : '근무년수환산점(년평정점)';
      const wrongName = monthly ? '근무년수환산점(년평정점)' : '근무월수환산점(월평정점)';
      const right = monthly ? r.monPt : r.yearPt, wrong = monthly ? r.yearPt : r.monPt;
      if (exp > 0 && right === 0 && wrong === 0) {
        add('A6', '오류', where, `${colName}이 0.00점으로 기재되어 있습니다. ${how} ${fmt1(exp)}점입니다.${monthly ? ` ${CONFIG.monthlyFromYear}학년도 경력부터는 월 단위로 ${colName} 칸에 입력해야 합니다.` : ''}`, `${colName} ${fmt1(exp)}점`); bad = true;
      } else if (wrong !== 0) {
        add('A6', '오류', where, `환산점이 ${wrongName} 칸에 입력되어 있습니다. ${ay0}학년도 근무분은 ${colName} 칸에 입력해야 합니다(${fmt1(exp)}점).`, `${colName} ${fmt1(exp)}점`); bad = true;
      } else if (!eq(right, exp)) {
        add('A6', '오류', where, `${colName}이 ${fmt2(right)}점으로 기재되어 있으나 ${how} ${fmt1(exp)}점입니다${monthly ? '(별표3 조견표)' : ''}.`, `${fmt1(exp)}점`); bad = true;
      }
      if (!eq(r.total, r.yearPt + r.monPt)) { add('A7', '오류', where, `행 총점(${fmt2(r.total)})이 년수환산점+월수환산점(${fmt2(r.yearPt + r.monPt)})과 다릅니다.`); bad = true; }
    }
    if (bad) rowErr = true;
  });
  if (rows.length && !rowErr) add('A6', '통과', '행별 급지·년월수·환산점', `${rows.length}행 모두 일치`);

  // A4 연속성·A9 기본사항↔경력표
  if (rows.length) {
    const sorted = [...rows].filter(r => r.start && r.end).sort((a, b) => dkey(a.start) - dkey(b.start));
    let gapMsg = [];
    for (let i = 1; i < sorted.length; i++) {
      const prevEnd1 = addDay(sorted[i - 1].end);
      if (dkey(sorted[i].start) > dkey(prevEnd1)) gapMsg.push(`${sorted[i - 1].end.str}~${sorted[i].start.str} 사이 공백`);
      if (dkey(sorted[i].start) < dkey(prevEnd1)) gapMsg.push(`${sorted[i].start.str} 행 기간 중복`);
    }
    if (gapMsg.length) add('A4', '확인', '근무경력환산점', `경력 행 사이에 ${gapMsg.join(', ')}이 있습니다. 휴직·파견 등 사유가 있는지 확인해 주세요.`);
    const last = sorted[sorted.length - 1];
    if (last && dkey(last.end) !== dkey(base)) add('A4', '확인', '근무경력환산점', `마지막 행 종료일이 ${last.end.str}입니다. 기준일(${base.str})까지 입력되었는지 확인해 주세요.`);
    if (curR && sorted[0]) {
      const expStart = dkey(curR.s) > dkey(careerFrom) ? curR.s : careerFrom;
      if (dkey(sorted[0].start) !== dkey(expStart)) add('A9', '확인', '근무경력환산점', `첫 행 시작일(${sorted[0].start.str})이 현임교 근무 시작일 또는 산정 시작일(${parseDate(`${expStart.y}-${expStart.m}-${expStart.d}`).str})과 다릅니다.`);
      else if (!gapMsg.length && last && dkey(last.end) === dkey(base)) add('A4', '통과', '경력 행 연속성', '공백·중복 없음');
    }
  }

  // A7 경력 합계
  const sumRows = rows.reduce((s, r) => s + r.total, 0);
  const cs = d.career.sum;
  if (cs && cs.total != null && !eq(cs.total, sumRows)) add('A7', '오류', '근무경력환산점 합계', `행 총점의 합은 ${fmt2(sumRows)}점인데 합계가 ${fmt2(cs.total)}점으로 기재되어 있습니다.`);
  if (cs && cs.cap != null && cs.total != null && cs.cap > cs.total + 0.005) add('A7', '오류', '근무경력환산점 합계', `상한점적용 환산점(${fmt3(cs.cap)})이 합계(${fmt2(cs.total)})보다 큽니다.`);

  // 가산점 A15~A17, A19
  const bon = d.bonus.rows;
  const awards = bon.filter(r => bonusKind(r) === '포상점');
  if (awards.length > 1) add('A15', '오류', '가산점', `포상점이 ${awards.length}건 입력되어 있습니다. 포상점은 유리한 1종만 인정합니다.`);
  for (const a of awards) {
    const rule = CONFIG.awardPoints.find(p => p.re.test(nz(a.item)));
    if (!rule) add('A15', '확인', `가산점 ‘${a.item}’`, '포상 종류에 맞는 배점인지 확인해 주세요.');
    else if (!eq(rule.pt, a.pt)) add('A15', '오류', `가산점 ‘${a.item}’`, `평정점이 ${fmt3(a.pt)}점으로 기재되어 있으나 ${a.item}은 ${rule.pt}점입니다(별표1 3-다).`, `${rule.pt}점`);
    else add('A15', '통과', `포상점 ${a.item}`, `${fmt1(rule.pt)}점`);
  }
  if (awards.length && bon.some(r => bonusKind(r) === '연구실적점')) add('A15', '확인', '가산점', '포상점과 연구실적점이 함께 입력되어 있습니다. 같은 실적이면 중복 산정할 수 없으니(별표1 3) 서로 다른 실적인지 확인해 주세요.');
  const capGroups = {};
  for (const r of bon) { const k = bonusKind(r), c = CONFIG.bonusCaps.find(x => x.name === k); if (c) { capGroups[c.name] = capGroups[c.name] || { c, s: 0 }; capGroups[c.name].s += r.pt; } }
  for (const k of Object.keys(capGroups)) { const g = capGroups[k]; if (g.s > g.c.cap + 0.005) add('A16', '오류', '가산점', `${k} 합이 ${fmt3(g.s)}점으로 상한(${g.c.cap}점)을 넘습니다.`); }
  const bsum = bon.reduce((s, r) => s + r.pt, 0);
  const bs = d.bonus.sum;
  if (bs && bs.total != null && !eq(bs.total, bsum)) add('A17', '오류', '가산점 합계', `평정점 합은 ${fmt3(bsum)}점인데 합계가 ${fmt3(bs.total)}점으로 기재되어 있습니다.`);
  else if (bon.length) add('A17', '통과', '가산점 합계', fmt3(bsum));
  // A19 첨부물: 확인서는 모든 교사 필수, 가산점이 있으면 대상자명부도 확인
  const att = nz(Object.keys(d.extra).filter(k => /첨부물/.test(k)).map(k => d.extra[k]).join(' '));
  if (!/가산점확인서/.test(att)) add('A19', '오류', '추가기본사항 첨부물1', '첨부물에 ‘특수경력점및가산점확인서1부’가 없습니다. 모든 내신자가 첨부하는 서식이므로 [수정]에서 첨부물1에 반드시 입력해 주세요.', '첨부물1: 특수경력점및가산점확인서1부');
  else add('A19', '통과', '첨부물', '특수경력점및가산점확인서 입력');
  // 연수자료: 띄어쓰기 없이 입력, ‘인사기록카드사본1부’는 기재 안 함, 명칭은 ‘특수경력점및가산점부여대상자명부’(‘부여’ 없으면 [확인], 사용자 지시 2026-12-09)
  Object.keys(d.extra).filter(k => /첨부물/.test(k)).forEach(k => {
    const v = (d.extra[k] || '').trim();
    if (!v) return;
    if (/인사기록카드사본/.test(nz(v))) add('A19', '오류', `추가기본사항 ${k}`, `‘${v}’는 첨부물에 적지 않습니다. 인사기록카드 사본은 교감이 따로 출력해 제출하므로 이 칸을 지워 주세요.`, '(지우기)');
    else if (/\s/.test(v)) add('A19', '오류', `추가기본사항 ${k}`, `첨부물은 띄어쓰기 없이 입력합니다. 현재 입력: ‘${v}’`, nz(v));
    if (/대상자명부/.test(nz(v)) && !/부여대상자명부/.test(nz(v))) add('A19', '확인', `추가기본사항 ${k}`, `연수자료의 서류 이름은 ‘특수경력점및가산점부여대상자명부’입니다(‘부여’ 포함). 현재 입력(‘${v}’)도 인정되지만, 맞춰 쓰면 좋습니다.`, nz(v).replace(/(가산점)?대상자명부/, '가산점부여대상자명부').replace(/가산점가산점/, '가산점'));
  });
  if (bon.length) {
    const roster = att.match(/대상자명부(\d*)부?/);
    if (!roster) add('A19', '확인', '추가기본사항 첨부물', `가산점 항목(${bon.length}건)이 있으나 첨부물에 ‘특수경력점및가산점부여대상자명부○부’가 없습니다. 특수경력점이 없는 경우를 제외하고는 대상자명부를 첨부해야 하므로, [수정]에서 입력했는지 확인해 주세요.`, '첨부물2: 특수경력점및가산점부여대상자명부○부');
    else if (roster[1] === '' || +roster[1] === 0) add('A19', '확인', '추가기본사항 첨부물', '‘특수경력점및가산점부여대상자명부’의 부수가 비어 있거나 0부입니다. 실제 첨부하는 부수를 입력했는지 확인해 주세요.');
    else add('A19', '통과', '첨부물', `특수경력점및가산점부여대상자명부 ${roster[1]}부`);
  }

  // A18 총점
  const careerCap = cs && cs.cap != null ? cs.cap : (cs && cs.total != null ? cs.total : sumRows);
  const bonusCap = bs && bs.cap != null ? bs.cap : (bs && bs.total != null ? bs.total : bsum);
  const G = d.grand;
  if (G.total == null && G.cap == null) add('A18', '확인', '총점', '2쪽 총점을 읽지 못했습니다.');
  else {
    const expG = careerCap + bonusCap;
    let ok = true;
    if (G.total != null && !eq(G.total, expG)) { add('A18', '오류', '총점 합계', `경력점(${fmt3(careerCap)}) + 가산점(${fmt3(bonusCap)}) = ${fmt3(expG)}점인데 총점 합계가 ${fmt3(G.total)}점입니다.`); ok = false; }
    if (G.cap != null && !eq(G.cap, expG)) { if (ok) add('A18', '오류', '상한점적용 환산점 합계', `경력점 + 가산점 = ${fmt3(expG)}점인데 상한점적용 환산점 합계가 ${fmt3(G.cap)}점입니다.`); ok = false; }
    if (ok && !rowErr) add('A18', '통과', '총점', `${fmt3(expG)} 일치`);
  }
  // 수정 후 예상 점수
  let corrected = null;
  if (rowErr && rows.length) corrected = { career: expSum, total: expSum + bonusCap, curCareer: cs && cs.total != null ? cs.total : sumRows, curTotal: G.total };

  // 희망지 A12~A14
  const wish = d.wish.filter(w => nz(w.school) || nz(w.zone));
  const wishSchools = wish.map(w => w.school).filter(s => nz(s) && !/^없음$/.test(nz(s)));
  if (/기타/.test(reason)) {
    if (wishSchools.length) add('A14', '오류', '근무희망지', '전보사유가 ‘기타’(징계·유임곤란 등)인 경우 희망학교 없이 ‘하처가’로만 내신해야 합니다.');
  } else if (!wishSchools.length && !/하처/.test(nz(b['유보/하처']))) add('A12', '오류', '근무희망지', '근무희망지(1순위)가 없습니다.');
  const rk = Object.keys(CONFIG.maxWish).find(k => reason.includes(k));
  if (rk && wishSchools.length > CONFIG.maxWish[rk]) add('A12', '오류', '근무희망지', `전보사유 ‘${rk}’는 희망학교를 ${CONFIG.maxWish[rk]}교 이내로 써야 하는데 ${wishSchools.length}교가 기재되어 있습니다.`);
  else if (rk && wishSchools.length) add('A12', '통과', '희망학교 수', `${wishSchools.length}교`);
  const seen = new Set(); let a13 = false;
  wish.forEach(w => {
    if (!nz(w.school) || /^없음$/.test(nz(w.school))) return;
    const k = schoolKey(w.school).key;
    if (baseGrade(w.school) == null) { add('A13', '확인', `근무희망지 ${w.no}순위`, `희망학교 ‘${w.school}’를 관내 인사급지표에서 찾지 못했습니다.`); a13 = true; }
    if (curSchool && k === schoolKey(curSchool).key) { add('A13', '오류', `근무희망지 ${w.no}순위`, '희망학교가 현임교와 같습니다.'); a13 = true; }
    if (seen.has(k)) { add('A13', '오류', `근무희망지 ${w.no}순위`, `희망학교 ‘${w.school}’가 중복 기재되어 있습니다.`); a13 = true; }
    seen.add(k);
    if (w.office && !/구미/.test(w.office)) { add('A13', '확인', `근무희망지 ${w.no}순위`, `희망지역청이 ‘${w.office}’입니다. 관내 전보인지 확인해 주세요.`); a13 = true; }
  });
  const nos = wish.map(w => w.no);
  if (nos.some((n, i) => n !== i + 1)) { add('A13', '확인', '근무희망지', `희망순번이 1부터 차례대로 되어 있지 않습니다(${nos.join(', ')}).`); a13 = true; }
  if (wishSchools.length && !a13) add('A13', '통과', '희망학교 유효성', '이상 없음');

  // A20 유예·특례
  const df = d.defer;
  const hasDefer = nz(df['유예사유']), hasSp = nz(df['특례사유']);
  if (hasDefer) {
    if (!nz(df['유예사유설명'])) add('A20', '오류', '유예및특례신청', '유예사유가 있으나 유예사유설명이 비어 있습니다.');
    if (!nz(df['학교장의견'])) add('A20', '오류', '유예및특례신청', '유예 신청에 학교장의견이 비어 있습니다.');
    add('유예', '확인', '유예및특례신청', `유예 신청(사유: ${df['유예사유']})이 있습니다. 증빙과 사실 관계는 담당자가 확인해 주세요(인사관리기준 제10조).`);
  }
  if (hasSp) {
    if (!nz(df['특례사유설명'])) add('A20', '오류', '유예및특례신청', '특례사유가 있으나 특례사유설명이 비어 있습니다.');
    if (!nz(df['학교장의견'])) add('A20', '오류', '유예및특례신청', '특례 신청에 학교장의견이 비어 있습니다.');
    if (wishSchools.length > 1) add('A12', '오류', '근무희망지', `특례 신청은 희망학교를 1교만 써야 하는데 ${wishSchools.length}교가 기재되어 있습니다.`);
  }
  // A27 전보유예: 내신종류는 ‘만기’로, 참고사항에 유예(사유) 기재(교감 연수자료 2026-12)
  const note = nz(d.extra['참고사항']);
  if (reason.includes('유예')) add('A27', '오류', '전보기본사항 전보사유', '전보유예 신청자도 내신종류(전보사유)는 ‘만기’로 작성하고, 참고사항에 ‘유예(사유)’를 적습니다.', '전보사유: 만기 / 참고사항: 유예(사유)');
  if (hasDefer && !/유예/.test(note)) add('A27', '오류', '추가기본사항 참고사항', `유예 신청이 있는데 참고사항에 유예가 적혀 있지 않습니다. 참고사항에 ‘유예(${df['유예사유'] || '사유'})’처럼 기재해 주세요.`, '참고사항: 유예(사유)');
  else if (hasDefer) add('A27', '통과', '참고사항 유예', d.extra['참고사항']);
  if (reason.includes('특례') && !hasSp) add('A20', '오류', '유예및특례신청', '전보사유가 특례인데 특례사유가 비어 있습니다.');
  // A26 특례: 기본 붙임서류(확인서·대상자명부) 외 특례 증빙 첨부물 기록 확인
  if (reason.includes('특례') || hasSp) {
    const spAtt = Object.keys(d.extra).filter(k => /첨부물/.test(k)).map(k => (d.extra[k] || '').trim())
      .filter(v => nz(v) && !/가산점확인서|대상자명부/.test(nz(v)));
    if (!spAtt.length) add('A26', '확인', '추가기본사항 첨부물', '특례 신청인데 첨부물에 기본 붙임서류(특수경력점및가산점확인서·대상자명부) 외 특례 증빙서류 기록이 없습니다. 특례사항 증빙서류를 첨부물 칸에 입력했는지 확인해 주세요(인사관리기준 제9조).', '첨부물: 특례 증빙서류 ○부');
    else add('A26', '확인', '추가기본사항 첨부물', `특례 신청입니다. 기본 붙임서류 외 특례 증빙 첨부물(${spAtt.join(', ')})이 특례사유에 맞는 서류인지 확인해 주세요(인사관리기준 제9조).`);
  }

  // A28 타시도 칸: 해당자만 시·도 이름 두 글자(예: 대구) (교감 연수자료 2026-12)
  const ts = nz(b['타시도교류/교환내신기관']);
  if (ts && !/^(해당없음|없음|-|―)$/.test(ts)) {
    const SIDO = { 서울특별시: '서울', 부산광역시: '부산', 대구광역시: '대구', 인천광역시: '인천', 광주광역시: '광주', 대전광역시: '대전', 울산광역시: '울산', 세종특별자치시: '세종', 경기도: '경기', 강원도: '강원', 강원특별자치도: '강원', 충청북도: '충북', 충청남도: '충남', 전라북도: '전북', 전북특별자치도: '전북', 전라남도: '전남', 경상남도: '경남', 제주특별자치도: '제주', 제주도: '제주' };
    const two = Object.values(SIDO);
    if (two.includes(ts)) add('A28', '통과', '타시도', ts);
    else {
      const key = Object.keys(SIDO).find(k => ts.startsWith(k) || ts.startsWith(k.replace(/(특별자치시|특별자치도|특별시|광역시|도)$/, '')));
      add('A28', '오류', '전보기본사항 타시도', `타시도 칸은 해당자만 시·도 이름 두 글자로 입력합니다(예: 대구). 현재 입력: ‘${b['타시도교류/교환내신기관']}’`, key ? SIDO[key] : '시·도 두 글자 (예: 대구)');
    }
  }

  // A21 예/아니오
  const yn = ['순회교사희망여부', '특수학급교사여부', '승진후보자명부'];
  const badYn = yn.filter(k => !/^(예|아니오|아니요|해당없음)$/.test(nz(b[k])));
  if (badYn.length) add('A21', '오류', '전보기본사항', `${badYn.join(', ')} 칸이 ‘예/아니오’로 기재되어 있지 않습니다.`);
  else add('A21', '통과', '예/아니오 칸', '정상');
  if (/^예$/.test(nz(b['승진후보자명부']))) add('A21', '확인', '전보기본사항 승진후보자명부', '승진후보자명부 ‘예’입니다. 해당 여부를 확인해 주세요.');

  if (d.warnings.length) d.warnings.forEach(w => add('읽기', '확인', '파일', w));
  return { findings: F, corrected };
}

function person(d) {
  const b = d.basic;
  const name = (b['성명'] || '').split('/')[0].trim();
  return { school: b['소속'] || '(소속 미확인)', name, masked: maskName(name), pos: b['직위'] || '', reason: b['전보사유'] || '' };
}

/* 교감 안내 문구 */
function buildMessage(schoolName, people, opt) {
  opt = opt || {};
  const withCheck = opt.includeCheck !== false;
  const blocks = [];
  let nErr = 0, nChk = 0;
  for (const p of people) {
    const errs = p.result.findings.filter(f => f.sev === '오류');
    const chks = withCheck ? p.result.findings.filter(f => f.sev === '확인') : [];
    if (!errs.length && !chks.length) continue;
    nErr += errs.length; nChk += chks.length;
    const nm = opt.showName ? p.info.name : p.info.masked;
    const posTxt = (p.info.pos || '교사').replace(/\(.*\)/, '');
    let s = `■ ${nm} ${posTxt}\n`;
    errs.forEach(f => { s += ` - [수정] ${f.where}: ${f.msg}\n`; });
    chks.forEach(f => { s += ` - [확인] ${f.where}: ${f.msg}\n`; });
    const c = p.result.corrected;
    if (c) s += `   ※ 위 내용을 바로잡으면 근무경력환산점 합계는 ${fmt2(c.career)}점, 총점은 ${fmt3(c.total)}점이 됩니다(현재 기재 ${fmt2(c.curCareer)}점 / ${c.curTotal != null ? fmt3(c.curTotal) : '-'}점).\n`;
    blocks.push(s);
  }
  if (!blocks.length) return `${schoolName} 교감선생님께\n\n귀교에서 제출하신 ${CONFIG.title} 내신서(${people.length}명)를 점검한 결과, 수정이 필요한 사항이 없습니다. 협조해 주셔서 감사합니다.`;
  const cnt = [nErr ? `수정 ${nErr}건` : '', nChk ? `확인 ${nChk}건` : ''].filter(Boolean).join(', ');
  return `${schoolName} 교감선생님께\n\n안녕하십니까. 귀교에서 제출하신 ${CONFIG.title} 내신서를 점검한 결과, 아래와 같이 ${cnt}이 있어 안내드립니다.\n\n${blocks.join('\n')}\n[수정] 항목은 NEIS에서 해당 내용을 수정하신 뒤, 수정된 전보조서와 명부를 다시 제출해 주시기 바랍니다.${nChk ? '\n[확인] 항목은 내용을 확인하시어 이상이 없으면 회신만 주셔도 됩니다.' : ''}\n\n감사합니다.`;
}

const api = { CONFIG, splitDocuments, parseDocument, check, checkHome, person, buildMessage, monthsBetween, parseDate, round1, maskName, baseGrade, schoolKey };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NaesinCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
