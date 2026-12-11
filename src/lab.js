export const patients = [
  { id: 'P001', name: 'مريض أ' },
  { id: 'P002', name: 'مريض ب' },
  { id: 'P003', name: 'مريض ج' },
];

export const tests = ['CBC', 'Creatinine', 'Urea', 'Na', 'K', 'Ca', 'ABG', 'AST', 'ALT', 'Glucose', 'Ferritin', 'Troponin', 'CK-MB', 'D-dimer', 'FT3', 'FT4', 'TSH'];
export const panelComponents = ['pH', 'PO2', 'PCO2', 'HCO3', 'O2'];
export const kinds = { lab: 'دفتر التحاليل', initiative: 'كشف المبادرة', committee: 'كشف اللجنة' };
export const makeWorkspace = () => ({ version: 1, pages: [] });

const dateToken = String.raw`\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}`;
const datesPattern = () => new RegExp(dateToken, 'g');

export function normalizeDate(value) {
  const digits = value.replace(/[٠-٩۰-۹]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code >= 0x6f0 ? code - 0x6f0 : code - 0x660);
  });
  const parts = digits.trim().split(/[-/.]/);
  if (parts.length !== 3 || parts.some((part) => !/^\d{1,4}$/.test(part))) return '';
  const [year, month, day] = parts[0].length === 4 ? parts : [...parts].reverse();
  if (year.length !== 4 || month.length > 2 || day.length > 2 || Number(year) < 1900) return '';
  const date = [year, month.padStart(2, '0'), day.padStart(2, '0')].join('-');
  const parsed = new Date(date);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date ? date : '';
}

function fold(value) {
  return value.normalize('NFKC').replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) % 16))
    .replace(/[\u0610-\u061a\u064b-\u065f\u0640\u200e\u200f]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/\s+/g, ' ').trim();
}

export function proposedPatient(value) {
  const normalized = fold(value).toUpperCase();
  return patients.find(({ id, name }) => id === normalized || fold(name) === fold(value))?.id ?? '';
}

export function parseRows(text, kind) {
  const lines = text.split(/\r?\n/).map((line, index) => ({ source: line.trim(), line: index + 1 }));
  return lines.filter(({ source }) => source).map(({ source, line }) => {
    const normalized = fold(source);
    const dates = [...normalized.matchAll(datesPattern())].map(([value]) => normalizeDate(value));
    const id = normalized.match(/\bP00[1-3]\b/i)?.[0].toUpperCase();
    const name = normalized.split(/[|;]|(?=\d)/)[0].trim();
    const patient = patients.find((item) => item.id === id || (!id && fold(item.name) === name));
    const candidates = tests.filter((item) => new RegExp(`(?:^|[^a-z0-9-])${item}(?:$|[^a-z0-9-])`, 'i').test(normalized));
    const expectedDates = kind === 'lab' ? 1 : 2;
    return {
      line, source, patientId: patient?.id ?? '',
      start: dates.length === expectedDates ? dates[0] : '',
      end: kind !== 'lab' && dates.length === 2 ? dates[1] : '',
      test: candidates.length === 1 ? candidates[0] : '', status: 'pending',
    };
  });
}

export function validatePage(workspace, page) {
  if (!Object.hasOwn(kinds, page.kind) || !/^[A-Z0-9_-]{2,32}$/.test(page.reference)) {
    throw new Error('اكتبي رمز صفحة من 2 إلى 32 حرفًا أو رقمًا إنجليزيًا.');
  }
  if (page.layout && page.kind === 'lab'
      && (!page.pageDate || normalizeDate(page.pageDate) !== page.pageDate || page.rows.some((row) => row.start !== page.pageDate))) {
    throw new Error('أكدي تاريخ الإجراء المشترك لكل صفوف الصفحة.');
  }
  const previous = workspace.pages.find((saved) => saved.kind === page.kind && saved.reference === page.reference);
  if (workspace.pages.some((saved) => saved.id !== previous?.id && saved.fingerprints.includes(page.fingerprint))) {
    throw new Error('الصورة سبق اعتمادها تحت مرجع آخر. افتحي مرجع الصفحة الأصلي.');
  }
  if (!page.rows.length || page.rows.some((row) => row.status === 'pending')) {
    throw new Error('راجعي كل سطر وحددي اعتماده أو استبعاده قبل حفظ الصفحة.');
  }
  for (const row of page.rows.filter((item) => item.status === 'accepted')) {
    const validPatient = patients.some((item) => item.id === row.patientId);
    const validFields = page.kind === 'lab' ? tests.includes(row.test) || (page.layout && row.panelPending && panelComponents.includes(row.test)) : normalizeDate(row.end) === row.end && row.end >= row.start;
    if (!validPatient || !row.start || normalizeDate(row.start) !== row.start || !validFields) {
      throw new Error(`راجعي المريض والحقول المطلوبة في السطر ${row.line}.`);
    }
  }
  return previous;
}

export function savePage(workspace, draft, revisionApproved) {
  const previous = validatePage(workspace, draft);
  if (previous && !revisionApproved) throw new Error('المرجع موجود. فعّلي اعتماد تصحيح الصفحة الموجودة.');
  const id = previous?.id ?? crypto.randomUUID();
  const history = [...(previous?.history ?? [])];
  if (previous) {
    history.push({ revision: previous.revision, reviewedAt: previous.reviewedAt, rows: previous.rows, pageDate: previous.pageDate, layout: previous.layout });
  }
  const page = {
    id, kind: draft.kind, reference: draft.reference, rows: draft.rows,
    fingerprints: [...new Set([...(previous?.fingerprints ?? []), draft.fingerprint])],
    revision: (previous?.revision ?? 0) + 1,
    reviewedAt: new Date().toISOString(), history, pageDate: draft.pageDate, layout: draft.layout,
  };
  const pages = previous ? workspace.pages.map((saved) => saved.id === id ? page : saved) : [...workspace.pages, page];
  return { version: 1, pages };
}

export function pageRecords(workspace) {
  return workspace.pages.flatMap((page) => page.rows
    .filter((row) => row.status === 'accepted')
    .map((row) => ({ ...row, kind: page.kind, reference: page.reference, id: `${page.id}:${row.line}` })));
}

export function makeReport(workspace, month) {
  const records = pageRecords(workspace);
  const periods = records.filter((row) => row.kind !== 'lab');
  const totals = new Map();
  const held = [];
  const pendingPanels = [];
  let outside = 0;

  const visiblePeriods = periods.filter((period) => !month || (period.start.slice(0, 7) <= month && period.end.slice(0, 7) >= month));
  const summaries = visiblePeriods.map((period) => ({ ...period, counts: new Map() }));
  const byId = new Map(summaries.map((period) => [period.id, period]));

  for (const event of records.filter((row) => row.kind === 'lab' && (!month || row.start.slice(0, 7) === month))) {
    if (event.panelPending) {
      pendingPanels.push(event);
      continue;
    }
    const matches = visiblePeriods.filter((period) => period.patientId === event.patientId
      && event.start >= period.start && event.start <= period.end);
    if (!matches.length) {
      outside += 1;
      continue;
    }
    if (matches.length > 1) {
      held.push({ ...event, periods: matches.map((period) => period.reference) });
      continue;
    }
    const counts = byId.get(matches[0].id).counts;
    counts.set(event.test, (counts.get(event.test) ?? 0) + 1);
    totals.set(event.test, (totals.get(event.test) ?? 0) + 1);
  }
  return { summaries, totals, held, outside, pendingPanels };
}

export function demoImage(kind) {
  return new URL(`./examples/${kind}.png`, document.baseURI);
}
