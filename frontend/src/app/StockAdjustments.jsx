import { useLanguage } from '../i18n/LanguageProvider.jsx';
import { useEffect, useState } from 'react';
import { downloadXlsx } from '../services/xlsx-export.js';
import { repairMojibake } from '../i18n/messages.js';
import { errorText } from './error-messages.js';

const labels = {
  title: ['Stock Adjustments', 'د زېرمې سمونونه', 'تعدیلات موجودی'],
  create: ['New Stock Adjustment', 'د زېرمې نوی سمون', 'تعدیل جدید موجودی'],
  stock: ['Inventory record', 'د زېرمې ثبت', 'رکورد موجودی'],
  total: ['Total stock', 'ټوله زېرمه', 'موجودی کل'],
  reserved: ['Reserved stock', 'ساتل شوې زېرمه', 'موجودی رزرو'],
  available: ['Available stock', 'شته زېرمه', 'موجودی قابل دسترس'],
  actual: ['Verified actual balance', 'تایید شوې حقیقي زېرمه', 'موجودی واقعی تأییدشده'],
  difference: ['Difference', 'توپیر', 'تفاوت'],
  reason: ['Reason', 'دلیل', 'دلیل'],
  evidence: ['Evidence reference (optional)', 'د ثبوت حواله (اختیاري)', 'مرجع مدرک (اختیاری)'],
  reference: ['Reference', 'حواله', 'مرجع'],
  requester: ['Requester', 'غوښتونکی', 'درخواست کننده'],
  approver: ['Approver', 'تاییدوونکی', 'تأیید کننده'],
  status: ['Status', 'حالت', 'وضعیت'],
  pending: ['Pending', 'په تمه', 'در انتظار'],
  approved: ['Approved', 'تایید شوی', 'تأیید شده'],
  rejected: ['Rejected', 'رد شوی', 'رد شده'],
  cancelled: ['Cancelled', 'لغوه شوی', 'لغو شده'],
  approve: ['Approve', 'تایید', 'تأیید'],
  reject: ['Reject', 'رد', 'رد'],
  cancel: ['Cancel request', 'غوښتنه لغوه کړئ', 'لغو درخواست'],
  details: ['Details', 'جزئیات', 'جزئیات'],
  search: ['Search references or reasons', 'حواله یا دلیل ولټوئ', 'جستجوی مرجع یا دلیل'],
  sort: ['Sort by', 'په اساس ترتیب', 'مرتب سازی'],
  ascending: ['Ascending', 'لوړ ترتیب', 'صعودی'],
  descending: ['Descending', 'ټیټ ترتیب', 'نزولی'],
  submit: ['Request approval', 'د تایید غوښتنه', 'درخواست تأیید'],
  shortage: ['Shortages', 'کموالی', 'کمبودها'],
  surplus: ['Surpluses', 'زیاتوالی', 'مازادها'],
  all: ['All statuses', 'ټول حالتونه', 'همه وضعیت‌ها'],
  close: ['Close', 'تړل', 'بستن'],
  reverse: ['Request reversal', 'د بېرته ګرځولو غوښتنه', 'درخواست برگشت'],
  reversal: ['Reversal reference', 'د بېرته ګرځولو حواله', 'مرجع برگشت'],
  reversed: ['Reversed', 'بېرته ګرځول شوی', 'برگشت شده'],
  branch: ['Branch', 'څانګه', 'شعبه'],
  network: ['Network', 'شبکه', 'شبکه'],
  sim: ['SIM card', 'سیم کارت', 'سیم کارت'],
};
const minor = (value) => {
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(String(value))) return null;
  const [whole, fraction = ''] = String(value).split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
};
const fmt = (value) => {
  const amount = BigInt(value ?? 0);
  const sign = amount < 0n ? '-' : '';
  const positive = amount < 0n ? -amount : amount;
  return `${sign}${positive / 100n}.${String(positive % 100n).padStart(2, '0')}`;
};

export default function StockAdjustments({ call, user, language, refreshBadge }) {
  const { format } = useLanguage();
  const lang = language === 'ps-AF' ? 1 : language === 'fa-AF' ? 2 : 0;
  const tr = (key) => repairMojibake(labels[key][lang]);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('createdAt');
  const [order, setOrder] = useState('desc');
  const [summary, setSummary] = useState({ pending: 0, shortages: 0, surpluses: 0 });
  const [stocks, setStocks] = useState([]);
  const [sims, setSims] = useState([]);
  const [branches, setBranches] = useState([]);
  const [networks, setNetworks] = useState([]);
  const [selected, setSelected] = useState('');
  const [actual, setActual] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const stock = stocks.find((item) => item.id === selected);
  const current = stock ? BigInt(stock.available) + BigInt(stock.reserved) : 0n;
  const verified = minor(actual);
  const difference = verified === null || !stock ? null : verified - current;
  const load = async () => {
    const params = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (query) params.set('q', query);
    if (status) params.set('status', status);
    params.set('sort', sort);
    params.set('order', order);
    const response = await call(`stock-adjustments?${params}`);
    setRows(response.rows);
    setTotal(response.total);
    setSummary(response.summary);
  };
  useEffect(() => { load().catch((cause) => setError(cause.message)); }, [page, query, status, sort, order]);
  const openForm = async () => {
    setBusy(true); setError('');
    try {
      const [stockData, simData, branchData, networkData] = await Promise.all([
        call('stocks?page=1&pageSize=100'), call('sims?page=1&pageSize=100'),
        user.role === 'AGENCY' ? Promise.resolve({ rows: [] }) : call('branches?page=1&pageSize=100'), call('networks?page=1&pageSize=100'),
      ]);
      setStocks(stockData.rows.filter((item) => item.active));
      setSims(simData.rows); setBranches(branchData.rows); setNetworks(networkData.rows);
      setSelected(''); setActual(''); setFormOpen(true);
    } catch (cause) { setError(cause.message); } finally { setBusy(false); }
  };
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const fields = new FormData(event.currentTarget);
      await call('stock-adjustments', {
        reference: fields.get('reference'), stockId: selected, actualBalance: actual,
        reason: fields.get('reason'), evidenceReference: fields.get('evidenceReference'),
      });
      setFormOpen(false); await load(); await refreshBadge();
    } catch (cause) { setError(cause.message); } finally { setBusy(false); }
  };
  const decide = async (row, decision) => {
    const reason = window.prompt(tr('reason'));
    if (!reason?.trim()) return;
    setBusy(true); setError('');
    try {
      await call(`approvals/${row.id}/${decision}`, { reason });
      await load(); await refreshBadge();
      if (detail?.id === row.id) setDetail(await call(`stock-adjustments/${row.id}`));
    } catch (cause) { setError(cause.message); } finally { setBusy(false); }
  };
  const requestReversal = async (row) => {
    const reason = window.prompt(tr('reason'));
    if (!reason?.trim()) return;
    setBusy(true); setError('');
    try {
      await call(`stock-adjustments/${row.id}/reverse`, { reason });
      setDetail(await call(`stock-adjustments/${row.id}`));
      await refreshBadge();
    } catch (cause) { setError(cause.message); } finally { setBusy(false); }
  };
  const exportAll = async () => {
    setBusy(true); setError('');
    try {
      const records = [];
      for (let index = 1; index <= 100; index++) {
        const params = new URLSearchParams({ page: String(index), pageSize: '100', sort, order });
        if (query) params.set('q', query);
        if (status) params.set('status', status);
        const result = await call(`stock-adjustments?${params}`);
        records.push(...result.rows);
        if (records.length >= result.total) break;
        if (index === 100) throw Error('Narrow the export filters');
      }
      const mapped = records.map((row) => ({ Reference: row.reference, Status: row.status, Branch: row.branchId, Network: row.networkId, SIM: row.simId, System: format.amount(row.systemTotal), Reserved: format.amount(row.reserved), Available: format.amount(row.available), Actual: format.amount(row.actual), Difference: format.amount(row.difference), Reason: row.reason, Evidence: row.evidenceReference }));
      downloadXlsx({ filename: 'stock-adjustments.xlsx', sheetName: tr('title'), headers: Object.keys(mapped[0] ?? {}), rows: mapped.map(Object.values) });
    } catch (cause) { setError(cause.message); } finally { setBusy(false); }
  };
  return <section className="stock-adjustments">
    {error && <p role="alert" className="error">{errorText({ message: error, status: error?.status }, language === 'ps-AF' ? 'ps-AF' : language === 'fa-AF' ? 'fa-AF' : 'en')}</p>}
    <div className="tools"><button className="primary" onClick={openForm} disabled={busy || !['ADMIN', 'MANAGER', 'BRANCH_MANAGER', 'AGENCY'].includes(user.role)}>{tr('create')}</button><button onClick={exportAll} disabled={!total || busy}>Excel</button><button onClick={() => window.print()}>Print</button></div>
    <div className="stats-grid"><div className="panel">{tr('pending')}: {summary.pending}</div><div className="panel">{tr('shortage')}: {summary.shortages}</div><div className="panel">{tr('surplus')}: {summary.surpluses}</div></div>
    <div className="panel"><div className="tools"><input aria-label={tr('search')} placeholder={tr('search')} value={query} onChange={(event) => { setPage(1); setQuery(event.target.value); }} /><select aria-label={tr('status')} value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}><option value="">{tr('all')}</option>{['PENDING','APPROVED','REJECTED','CANCELLED'].map((item) => <option key={item} value={item}>{tr(item.toLowerCase())}</option>)}</select><select aria-label={tr('sort')} value={sort} onChange={(event) => { setPage(1); setSort(event.target.value); }}><option value="createdAt">Date</option><option value="reference">{tr('reference')}</option><option value="status">{tr('status')}</option><option value="difference">{tr('difference')}</option></select><select aria-label={tr('sort')} value={order} onChange={(event) => setOrder(event.target.value)}><option value="desc">{tr('descending')}</option><option value="asc">{tr('ascending')}</option></select></div>
    <div className="table-wrap"><table><thead><tr>{['reference','status','total','reserved','available','actual','difference','reason'].map((key) => <th key={key}>{tr(key)}</th>)}<th>{tr('details')}</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td>{row.reference}</td><td>{tr(row.status.toLowerCase())}</td><td>{format.amount(row.systemTotal)}</td><td>{format.amount(row.reserved)}</td><td>{format.amount(row.available)}</td><td>{format.amount(row.actual)}</td><td>{format.amount(row.difference)}</td><td>{row.reason}</td><td><button onClick={async () => { try { setDetail(await call(`stock-adjustments/${row.id}`)); } catch (cause) { setError(cause.message); } }}>{tr('details')}</button></td></tr>)}</tbody></table></div>
    <div className="tools"><button disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button><span>{page} / {Math.max(1, Math.ceil(total / 25))}</span><button disabled={page * 25 >= total} onClick={() => setPage(page + 1)}>›</button></div></div>
    {formOpen && <div className="overlay" onClick={() => setFormOpen(false)}><section className="dialog" role="dialog" aria-modal="true" aria-label={tr('create')} onClick={(event) => event.stopPropagation()}><h2>{tr('create')}</h2><form className="form-grid" onSubmit={submit}><label>{tr('reference')}<input name="reference" required maxLength="100" defaultValue={`ADJ-${crypto.randomUUID().slice(0, 8).toUpperCase()}`} /></label><label>{tr('stock')}<select required value={selected} onChange={(event) => { const next = stocks.find((item) => item.id === event.target.value); setSelected(event.target.value); setActual(next ? fmt(BigInt(next.available) + BigInt(next.reserved)) : ''); }}><option value="">—</option>{stocks.map((item) => <option key={item.id} value={item.id}>{item.code}</option>)}</select></label>{stock && <div className="panel wide"><p>{tr('stock')}: {stock.code}</p><p>{tr('branch')}: {branches.find((item) => item.id === stock.branchId)?.name ?? stock.branchId}</p><p>{tr('sim')}: {sims.find((item) => item.id === stock.simId)?.number ?? stock.simId}</p><p>{tr('network')}: {networks.find((item) => item.id === sims.find((sim) => sim.id === stock.simId)?.networkId)?.name ?? '—'}</p><p>{tr('total')}: {format.amount(current)} · {tr('reserved')}: {format.amount(stock.reserved)} · {tr('available')}: {format.amount(stock.available)}</p></div>}<label>{tr('actual')}<input required inputMode="decimal" value={actual} onChange={(event) => setActual(event.target.value)} /></label><p>{tr('difference')}: {difference === null ? '—' : format.amount(difference)}</p><label className="wide">{tr('reason')}<input name="reason" required maxLength="500" /></label><label>{tr('evidence')}<input name="evidenceReference" maxLength="160" /></label><div className="tools wide"><button type="button" onClick={() => setFormOpen(false)}>{tr('close')}</button><button className="primary" disabled={busy || difference === null || difference === 0n}>{tr('submit')}</button></div></form></section></div>}
    {detail && <div className="overlay" onClick={() => setDetail(null)}><section className="dialog" role="dialog" aria-modal="true" aria-label={tr('details')} onClick={(event) => event.stopPropagation()}><h2>{detail.reference}</h2><p>{tr('status')}: {detail.reversal?.status === 'APPROVED' ? tr('reversed') : tr(detail.status.toLowerCase())}</p><p>{tr('total')}: {format.amount(detail.systemTotal)} · {tr('reserved')}: {format.amount(detail.reserved)} · {tr('actual')}: {format.amount(detail.actual)}</p><p>{tr('difference')}: {format.amount(detail.difference)}</p><p>{tr('reason')}: {detail.reason}</p><p>{tr('evidence')}: {detail.evidenceReference || '—'}</p><p>{tr('requester')}: {detail.requesterName || detail.requesterId} · {tr('approver')}: {detail.approverName || detail.approverId || '—'}</p><p>{format.dateTime(detail.createdAt)} · {detail.decidedAt ? format.dateTime(detail.decidedAt) : '—'}</p>{detail.events?.map((event) => <p key={event.id}>{event.action}: {event.actorName || event.actorId} · {event.reason}</p>)}<div className="tools">{detail.status === 'PENDING' && user.id === detail.requesterId && <button disabled={busy} onClick={() => decide(detail, 'cancel')}>{tr('cancel')}</button>}{detail.status === 'PENDING' && user.role === 'MANAGER' && user.id !== detail.requesterId && <><button disabled={busy} onClick={() => decide(detail, 'reject')}>{tr('reject')}</button><button disabled={busy} onClick={() => decide(detail, 'approve')}>{tr('approve')}</button></>}{detail.status === 'APPROVED' && !detail.reversal && ['ADMIN', 'MANAGER'].includes(user.role) && <button disabled={busy} onClick={() => requestReversal(detail)}>{tr('reverse')}</button>}{detail.reversal && <p>{tr('reversal')}: {detail.reversal.reference} ({detail.reversal.status})</p>}<button onClick={() => setDetail(null)}>{tr('close')}</button></div></section></div>}
  </section>;
}
