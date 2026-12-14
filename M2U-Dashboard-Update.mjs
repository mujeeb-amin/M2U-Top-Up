import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';

// Targeted patch; never replace whole application files with an older version.
const root = process.cwd();
const app = 'frontend/src/app/App.jsx';
const dashboard = 'frontend/src/app/Dashboard.jsx';
const css = 'frontend/src/styles.css';
const business = 'backend/src/business.js';
const helper = 'backend/src/dashboard-period.js';
const test = 'backend/scripts/dashboard-period.test.mjs';
const originals = new Map();
const updates = new Map();
function read(rel) {
  const file = path.join(root, rel);
  if (!fs.statSync(file).isFile() || fs.lstatSync(file).isSymbolicLink()) throw Error(`Invalid file: ${rel}`);
  const raw = fs.readFileSync(file);
  originals.set(rel, raw);
  return raw.toString('utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}
function replaceOne(s, old, next, label) {
  const matches = typeof old === 'string' ? s.split(old).length - 1 : [...s.matchAll(new RegExp(old.source, old.flags.replace('g','')+'g'))].length;
  if (matches !== 1) throw Error(`${label}: expected exactly one match; found ${matches}. No changes applied.`);
  return s.replace(old, () => next);
}
function add(rel, content) {
  if (fs.existsSync(path.join(root, rel))) throw Error(`${rel} already exists. No changes applied.`);
  updates.set(rel, content);
}
try {
  if (!fs.existsSync(path.join(root, 'backend/prisma/schema.prisma'))) throw Error('Run from the M2U project root.');
  let a = read(app);
  a = replaceOne(a, 'const translations = {', `const translations = {
  dashboardAllTime: ['All Time', 'ټول وخت', 'تمام مدت'],
  dashboardLastMonth: ['Last Month', 'تېره میاشت', 'ماه گذشته'],
  dashboardCustom: ['Custom', 'ځانګړی', 'دلخواه'],
  dashboardStartDate: ['From', 'له نېټې', 'از تاریخ'],
  dashboardEndDate: ['To (inclusive)', 'تر نېټې (شامل)', 'تا تاریخ (شامل)'],
  dashboardInvalidRange: ['Select a valid start and end date.', 'د پیل او پای سمې نېټې وټاکئ.', 'تاریخ شروع و پایان معتبر انتخاب کنید.'],
  dashboardPeriodSales: ['Sales', 'پلور', 'فروش'],
  dashboardPeriodProfit: ['Net profit', 'خالصه ګټه', 'مفاد خالص'],
  dashboardPeriodTotal: ['Selected period', 'ټاکل شوې موده', 'دوره انتخاب‌شده'],
  dashboardPeriodLedger: ['AFN ledger · selected period', 'افغاني دفتر · ټاکل شوې موده', 'دفتر افغانی · دوره انتخاب‌شده'],
  dashboardRecentTrend: ['Up to 7 days ending in the selected period', 'د ټاکل شوې مودې تر پایه ۷ ورځې', 'حداکثر ۷ روز منتهی به پایان دوره'],
  dashboardSnapshot: ['Current balances and counts are not historical snapshots.', 'اوسني بیلانسونه او شمېرې تاریخي نه دي.', 'موجودی‌ها و تعدادهای جاری، وضعیت تاریخی نیستند.'],`, 'Translations');
  a = replaceOne(a, "  const [dashboardBranch, setDashboardBranch] = useState('');", `  const [dashboardPeriod, setDashboardPeriod] = useState('all');
  const [dashboardDraft, setDashboardDraft] = useState({ from: '', to: '' });
  const [dashboardRange, setDashboardRange] = useState({ period: 'all', from: '', to: '' });
  const [dashboardBranch, setDashboardBranch] = useState('');
  function selectDashboardPeriod(period) {
    setDashboardPeriod(period);
    if (period !== 'custom') {
      setDashboardRange({ period, from: '', to: '' });
      setData(null);
    } else if (dashboardDraft.from && dashboardDraft.to && dashboardDraft.from <= dashboardDraft.to) {
      setDashboardRange({ period, ...dashboardDraft });
      setData(null);
    }
  }
  function changeDashboardDate(key, value) {
    const next = { ...dashboardDraft, [key]: value };
    setDashboardDraft(next);
    if (next.from && next.to && next.from <= next.to) {
      setDashboardRange({ period: 'custom', ...next });
      setData(null);
    }
  }`, 'Dashboard state');
  a = replaceOne(a, "      if (appliedDates.from) params.set('date', appliedDates.from);", `      params.set('period', dashboardRange.period);
      if (dashboardRange.period === 'custom') {
        params.set('from', dashboardRange.from);
        params.set('to', dashboardRange.to);
      }`, 'Dashboard API query');
  a = replaceOne(a, '    dashboardBranch,\n  ]);', '    dashboardBranch,\n    dashboardRange,\n  ]);', 'Dashboard reload dependencies');
  // Remove the entire header button (not only its icon), and keep the same handler in profile.
  const headerPattern = /            <button\s+type="button"\s+title=\{t\('changePassword'\)\}\s+aria-label=\{t\('changePassword'\)\}\s+onClick=\{\(\) => \{\s+setError\(''\);\s+setForm\(\{\s+_password: true,\s+currentPassword: '',\s+password: '',\s+\}\);\s+\}\}\s*>\s*<Icon name="key" size=\{17\} \/>\s*<\/button>\n/;
  a = replaceOne(a, headerPattern, '', 'Header change-password button');
  a = replaceOne(a, '              <div className="tools profile-security-actions">', `              <div className="tools profile-security-actions">
                <button type="button" onClick={() => {
                  setError('');
                  setForm({ _password: true, currentPassword: '', password: '' });
                }}>
                  <Icon name="key" size={17} />{t('changePassword')}
                </button>`, 'Profile change-password button');
  const filterPattern = /          \{page === 'dashboard' && \(\s*<form\s+className="tools dashboard-filters"[\s\S]*?<\/form>\s*\)\}\n(?=          \{page === 'dashboard' && data\?\.series)/;
  a = replaceOne(a, filterPattern, `          {page === 'dashboard' && (
            <div className="dashboard-compact-filters">
              <div className="dashboard-filter-group">
                <span className="dashboard-filter-label" id="dashboard-date-label">{t('dashboardDate')}</span>
                <div className="dashboard-period-buttons" role="group" aria-labelledby="dashboard-date-label">
                  {[
                    ['all', 'dashboardAllTime', 'infinity'],
                    ['last-month', 'dashboardLastMonth', 'calendar'],
                    ['custom', 'dashboardCustom', 'calendar'],
                  ].map(([period, label, icon]) => (
                    <button key={period} type="button"
                      className={dashboardPeriod === period ? 'is-selected' : ''}
                      aria-pressed={dashboardPeriod === period}
                      onClick={() => selectDashboardPeriod(period)}>
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d={icon === 'infinity' ? 'M12 12c-2-3-3.5-5-6-5a5 5 0 0 0 0 10c2.5 0 4-2 6-5s3.5-5 6-5a5 5 0 0 1 0 10c-2.5 0-4-2-6-5z' : 'M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16'} />
                      </svg>
                      {t(label)}
                    </button>
                  ))}
                </div>
              </div>
              {!!dashboardBranches.length && ['ADMIN', 'MANAGER', 'AUDITOR'].includes(user.role) && (
                <label className="dashboard-filter-group dashboard-branch-filter">
                  <span className="dashboard-filter-label">{t('branchId')}</span>
                  <select value={dashboardBranch} onChange={(event) => {
                    setDashboardBranch(event.target.value);
                    setData(null);
                  }}>
                    <option value="">{t('all')}</option>
                    {dashboardBranches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                  </select>
                </label>
              )}
              {dashboardPeriod === 'custom' && (
                <div className="dashboard-custom-dates">
                  <label className="dashboard-filter-group"><span className="dashboard-filter-label">{t('dashboardStartDate')}</span>
                    <input type="date" value={dashboardDraft.from} max={dashboardDraft.to || undefined} onChange={(event) => changeDashboardDate('from', event.target.value)} />
                  </label>
                  <label className="dashboard-filter-group"><span className="dashboard-filter-label">{t('dashboardEndDate')}</span>
                    <input type="date" value={dashboardDraft.to} min={dashboardDraft.from || undefined} onChange={(event) => changeDashboardDate('to', event.target.value)} />
                  </label>
                  {(!dashboardDraft.from || !dashboardDraft.to || dashboardDraft.from > dashboardDraft.to) && <small className="dashboard-range-message" role="status">{t('dashboardInvalidRange')}</small>}
                </div>
              )}
            </div>
          )}
`, 'Dashboard filter JSX');
  // While a custom range is incomplete, do not present the old period's data as the new one.
  a = replaceOne(a, "          {page === 'dashboard' && data?.series && (", "          {page === 'dashboard' && data?.series && (dashboardPeriod !== 'custom' || (dashboardDraft.from && dashboardDraft.to && dashboardDraft.from <= dashboardDraft.to)) && (", 'Custom range display guard');
  updates.set(app, a);

  let d = read(dashboard);
  d = replaceOne(d, '  const financial = data.finance;', `  const financial = data.finance;
  const periodSelected = Boolean(data.period && data.period !== 'day');`, 'Dashboard period labels');
  d = replaceOne(d, '<small>{t(item.label)}</small><strong>{text}', "<small>{t(periodSelected && item.label === 'todaySales' ? 'dashboardPeriodSales' : periodSelected && item.label === 'netProfit' ? 'dashboardPeriodProfit' : item.label)}</small><strong>{text}", 'Dashboard KPI title');
  d = replaceOne(d, "{t(item.label === 'todaySales' ? 'successfulToday' : item.label === 'netProfit' ? 'ledgerToday' : 'currentTotal')}", "{t(periodSelected && ['todaySales', 'purchases'].includes(item.label) ? 'dashboardPeriodTotal' : periodSelected && item.label === 'netProfit' ? 'dashboardPeriodLedger' : item.label === 'todaySales' ? 'successfulToday' : item.label === 'netProfit' ? 'ledgerToday' : 'currentTotal')}", 'Dashboard KPI caption');
  d = replaceOne(d, '    <div className="dashboard-kpi-grid">', `    {periodSelected && <p className="dashboard-filter-note">{t('dashboardSnapshot')}</p>}
    <div className="dashboard-kpi-grid">`, 'Current balance explanation');
  for (const title of ['salesComparison', 'incomeExpenses']) {
    d = replaceOne(d, `{t('${title}')}</h2>`, `{t('${title}')}</h2>{periodSelected && <p className="dashboard-filter-note">{t('dashboardRecentTrend')}</p>}`, `Trend caption ${title}`);
  }
  updates.set(dashboard, d);

  let c = read(css);
  if (c.includes('/* M2U compact dashboard filters */')) throw Error('Dashboard CSS already patched.');
  c += `\n/* M2U compact dashboard filters */
.dashboard-compact-filters{display:flex;align-items:flex-end;flex-wrap:wrap;gap:10px 16px;margin:0 0 14px;max-width:100%;min-width:0}
.dashboard-compact-filters .dashboard-filter-group{display:flex;flex-direction:column;align-items:stretch;gap:5px;margin:0;min-width:0;max-width:100%}
.dashboard-filter-label{font-size:12px;font-weight:600;line-height:1.4;color:var(--ink)}
.dashboard-period-buttons{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0;max-width:100%}
.dashboard-compact-filters .dashboard-period-buttons button,.dashboard-compact-filters select,.dashboard-compact-filters input[type=date]{height:38px;min-height:38px;max-width:100%;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--ink);font-size:12px;font-weight:500;padding:0 11px;box-shadow:none}
.dashboard-compact-filters .dashboard-period-buttons button{display:inline-flex;justify-content:center;align-items:center;gap:6px;white-space:nowrap}
.dashboard-compact-filters .dashboard-period-buttons button.is-selected{background:linear-gradient(110deg,#086cff,#1845dc);border-color:#1768ee;color:#fff}
.dashboard-compact-filters .dashboard-period-buttons button:not(.is-selected):hover{background:var(--soft);border-color:var(--primary)}
.dashboard-compact-filters .dashboard-branch-filter{width:150px}
.dashboard-compact-filters select{width:100%}
.dashboard-custom-dates{display:flex;align-items:flex-end;gap:8px;flex-wrap:wrap;max-width:100%;min-width:0}
.dashboard-range-message,.dashboard-filter-note{font-size:12px;color:var(--muted);margin:0 0 6px}
@media(max-width:600px){.dashboard-compact-filters{gap:8px 12px}.dashboard-period-buttons{gap:4px}.dashboard-compact-filters .dashboard-period-buttons button{padding-inline:8px}.dashboard-custom-dates{width:100%}.dashboard-custom-dates .dashboard-filter-group{flex:1 1 130px}.dashboard-custom-dates input{width:100%;min-width:0}}
`;
  updates.set(css,c);

  let b = read(business);
  b = replaceOne(b, "import { buildListQuery, dateBoundary, listPage } from './list-query.js';", "import { buildListQuery, dateBoundary, listPage } from './list-query.js';\nimport { dashboardPeriod } from './dashboard-period.js';", 'Dashboard period import');
  const routeStart = b.indexOf("  r.get('/dashboard', async (req, res) => {");
  const routeEnd = b.indexOf("  r.get('/users', async (req, res) => {", routeStart);
  if (routeStart < 0 || routeEnd < 0) throw Error('Dashboard route not found.');
  let route = b.slice(routeStart, routeEnd);
  route = replaceOne(route, /    \/\/ Afghanistan business day; date attribution uses transaction creation time\.\n[\s\S]*?      where = \{ createdAt: \{ gte: day, lt: end \} \};/, `    // Preserve Afghanistan business-day attribution and legacy single-date API.
    const { period, day, end, where, trendDays, offset } = dashboardPeriod(req.query);`, 'Dashboard date range');
  route = replaceOne(route, 'Array.from({ length: 7 }, (_, i) => {\n          const d = new Date(+day - (6 - i) * 86400000),', 'Array.from({ length: trendDays }, (_, i) => {\n          const d = new Date(+day - (trendDays - 1 - i) * 86400000),', 'Bounded chart range');
  route = replaceOne(route, 'where: { ...dataScope, createdAt: { lt: end } },', "where: { ...dataScope, ...(period === 'day' ? { createdAt: { lt: end } } : where) },", 'Recent sales period');
  route = replaceOne(route, 'where: { createdAt: { lt: end }, ...(!financial || stockScope.branchId ? { actorId: req.user.id } : {}) },', "where: { ...(period === 'day' ? { createdAt: { lt: end } } : where), ...(!financial || stockScope.branchId ? { actorId: req.user.id } : {}) },", 'Recent activity period');
  // Period-specific transaction counts; keep legacy daily API behavior and current approval queues.
  for (const status of ['PENDING','FAILED']) {
    route = replaceOne(route, `db.sale.count({ where: { ...dataScope, status: '${status}' } })`, `db.sale.count({ where: { ...dataScope, ...(period === 'day' ? {} : where), status: '${status}' } })`, `Transaction count ${status}`);
  }
  route = replaceOne(route, '      date: new Date(+day + offset).toISOString().slice(0, 10),', '      date: new Date(+day + offset).toISOString().slice(0, 10),\n      period,', 'Dashboard response period');
  b = b.slice(0,routeStart) + route + b.slice(routeEnd);
  updates.set(business,b);

  add(helper, `import { dateBoundary } from './list-query.js';
const DAY = 86400000;
const OFFSET = 270 * 60000;
const invalid = () => { throw Object.assign(new Error('Invalid dashboard date range'), { status: 400 }); };
export function dashboardPeriod(query, now = Date.now()) {
  const today = new Date(Math.floor((now + OFFSET) / DAY) * DAY - OFFSET);
  const period = query.period === undefined ? 'day' : query.period;
  let start, end;
  if (period === 'day') {
    start = query.date ? dateBoundary(query.date, 'dashboard') : today;
    end = new Date(+start + DAY);
  } else if (period === 'all') {
    end = new Date(+today + DAY);
  } else if (period === 'last-month') {
    const local = new Date(+today + OFFSET);
    const year = local.getUTCFullYear(), month = local.getUTCMonth();
    start = new Date(Date.UTC(year, month - 1, 1) - OFFSET);
    end = new Date(Date.UTC(year, month, 1) - OFFSET);
  } else if (period === 'custom') {
    if (typeof query.from !== 'string' || typeof query.to !== 'string') invalid();
    start = dateBoundary(query.from, 'start');
    end = dateBoundary(query.to, 'end', 1);
    if (+start >= +end) invalid();
  } else invalid();
  const day = new Date(+end - DAY);
  const trendDays = period === 'day' || !start ? 7 : Math.min(7, Math.round((+end - +start) / DAY));
  const where = { createdAt: { ...(start ? { gte: start } : {}), lt: end } };
  return { period, day, end, where, trendDays, offset: OFFSET };
}
`);
  add(test, `import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboardPeriod } from '../src/dashboard-period.js';
const now = Date.parse('2026-12-13T12:00:00Z');
const iso = value => value.toISOString();
test('all time through current Kabul business day', () => {
  const r = dashboardPeriod({period:'all'}, now);
  assert.equal(r.where.createdAt.gte, undefined);
  assert.equal(iso(r.end), '2026-12-13T19:30:00.000Z');
  assert.equal(r.trendDays, 7);
});
test('previous calendar month, not last 30 days', () => {
  const r = dashboardPeriod({period:'last-month'}, now);
  assert.equal(iso(r.where.createdAt.gte), '2026-10-31T19:30:00.000Z');
  assert.equal(iso(r.end), '2026-11-30T19:30:00.000Z');
});
test('January rollover', () => {
  const r = dashboardPeriod({period:'last-month'}, Date.parse('2027-01-01T01:00:00Z'));
  assert.equal(iso(r.where.createdAt.gte), '2026-11-30T19:30:00.000Z');
  assert.equal(iso(r.end), '2026-12-31T19:30:00.000Z');
});
test('inclusive custom end and bounded trend', () => {
  const r = dashboardPeriod({period:'custom',from:'2026-12-01',to:'2026-12-02'}, now);
  assert.equal(iso(r.where.createdAt.gte), '2026-11-30T19:30:00.000Z');
  assert.equal(iso(r.end), '2026-12-02T19:30:00.000Z');
  assert.equal(r.trendDays, 2);
});
test('reject invalid ranges', () => {
  for (const q of [{period:'bad'}, {period:'custom'}, {period:'custom',from:'2026-12-02',to:'2026-12-01'}, {period:'custom',from:'2026-02-30',to:'2026-03-01'}]) assert.throws(()=>dashboardPeriod(q,now), {status:400});
});
test('legacy single date preserves 7-day chart', () => {
  const r = dashboardPeriod({date:'2026-12-01'},now);
  assert.equal(iso(r.where.createdAt.gte),'2026-11-30T19:30:00.000Z');
  assert.equal(r.trendDays,7);
});
`);
  console.log('PREFLIGHT PASS:', [...updates.keys()].join('\n  '));
  if (!process.argv.includes('--apply')) { console.log('Preview only. Add --apply to install.'); process.exit(0); }
  const backup = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'M2U-Dashboard-Update', randomUUID());
  for (const [rel, bytes] of originals) {
    const dest = path.join(backup, rel);
    fs.mkdirSync(path.dirname(dest), {recursive:true});
    fs.writeFileSync(dest, bytes, {flag:'wx'});
  }
  const written = [];
  try {
    for (const [rel, value] of updates) {
      const target = path.join(root,rel);
      if (originals.has(rel) && !fs.readFileSync(target).equals(originals.get(rel))) throw Error(`File changed during patch: ${rel}`);
      if (!originals.has(rel) && fs.existsSync(target)) throw Error(`New file already exists: ${rel}`);
      written.push(rel);
      const original = originals.get(rel)?.toString('utf8');
      const output = original === undefined ? value : (original.startsWith('\uFEFF') ? '\uFEFF' : '') + (original.includes('\r\n') ? value.replace(/\n/g, '\r\n') : value);
      fs.writeFileSync(target, output, {flag: originals.has(rel) ? 'w' : 'wx'});
    }
  } catch (error) {
    for (const rel of written.reverse()) {
      if (originals.has(rel)) fs.writeFileSync(path.join(root,rel), originals.get(rel));
      else fs.rmSync(path.join(root,rel),{force:true});
    }
    throw error;
  }
  console.log('DASHBOARD UPDATE APPLIED');
  console.log('Original source backup:', backup);
  console.log('No database, environment, Git or deployment changes.');
} catch (error) {
  console.error('UPDATE STOPPED:', error.message);
  process.exitCode = 1;
}
