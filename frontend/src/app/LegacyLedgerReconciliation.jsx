import { useLanguage } from '../i18n/LanguageProvider.jsx';
import { useEffect, useState } from 'react';
import { repairMojibake } from '../i18n/messages.js';
import { errorText } from './error-messages.js';

const copy = {
  title: ['Legacy ledger reconciliation', 'د پخواني دفتر سمون', 'تطبیق دفتر قدیمی'],
  explanation: ['Unassigned entries require evidence and independent manager approval. Closed-period entries cannot be changed here.', 'بې تړاوه ثبتونه ثبوت او د خپلواک مدیر تایید ته اړتیا لري. د تړلې دورې ثبتونه دلته نه بدلېږي.', 'اسناد بدون انتساب به مدرک و تأیید مدیر مستقل نیاز دارند. اسناد دوره بسته در این بخش قابل تغییر نیستند.'],
  search: ['Search reference', 'حواله ولټوئ', 'جستجوی مرجع'],
  reference: ['Journal reference', 'د ژورنال حواله', 'مرجع سند'],
  type: ['Classification', 'طبقه بندي', 'نوع انتساب'],
  company: ['Company-wide', 'د شرکت عمومي', 'کل شرکت'],
  branch: ['Branch', 'څانګه', 'شعبه'],
  agency: ['Agency', 'استازولي', 'نمایندگی'],
  choose: ['Choose', 'وټاکئ', 'انتخاب کنید'],
  evidence: ['Evidence reference', 'د ثبوت حواله', 'مرجع مدرک'],
  reason: ['Reason', 'دلیل', 'دلیل'],
  request: ['Request attribution', 'د انتساب غوښتنه', 'درخواست انتساب'],
  cancel: ['Cancel', 'لغوه', 'انصراف'],
  submit: ['Submit for approval', 'تایید ته وسپارئ', 'ارسال برای تأیید'],
  sent: ['Attribution submitted for independent manager approval.', 'انتساب د خپلواک مدیر تایید ته وسپارل شو.', 'انتساب برای تأیید مدیر مستقل ارسال شد.'],
  empty: ['No unassigned journals', 'بې تړاوه ژورنال نشته', 'سند بدون انتساب وجود ندارد'],
  previous: ['Previous', 'مخکینی', 'قبلی'],
  next: ['Next', 'بل', 'بعدی'],
  journals: ['Unassigned journals', 'بې تړاوه ژورنالونه', 'اسناد بدون انتساب'],
  cashOwnership: ['Cash ownership review', 'د نغدو مالکیت ارزونه', 'بررسی مالکیت صندوق'],
  cashExplanation: ['Review the verified owner of cash for each sale, purchase, or cash allocation. If the owner differs, approval creates balanced clearing entries. Unassigned journals must be classified first.', 'د هر پلور، پېرود یا نغدي تخصیص لپاره د نغدو تایید شوی مالک وټاکئ. که مالک توپیر ولري، تایید متوازن تصفیوي ثبتونه جوړوي. لومړی بې تړاوه ژورنالونه طبقه بندي کړئ.', 'مالک تأییدشده صندوق هر فروش، خرید یا تخصیص نقدی را بررسی کنید. در صورت تفاوت مالک، تأیید اسناد تصفیوی متوازن ایجاد می‌کند. اسناد بدون انتساب باید ابتدا طبقه‌بندی شوند.'],
  cashRequest: ['Review cash owner', 'د نغدو مالک وڅېړئ', 'بررسی مالک صندوق'],
};

export default function LegacyLedgerReconciliation({ call, user, language }) {
  const { format } = useLanguage();
  const index = language === 'ps-AF' ? 1 : language === 'fa-AF' ? 2 : 0;
  const t = (key) => repairMojibake(copy[key][index]);
  const [data, setData] = useState({ rows: [], total: 0 });
  const [options, setOptions] = useState({ branches: [], agencies: [] });
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('journals');
  const [selected, setSelected] = useState(null);
  const [classification, setClassification] = useState('COMPANY');
  const [branchId, setBranchId] = useState('');
  const [agencyId, setAgencyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(page), pageSize: '25', q: query });
    const endpoint = mode === 'journals' ? 'legacy-ledger-reconciliation' : 'cash-ownership-reconciliation';
    call(`${endpoint}?${params}`).then((result) => { if (active) setData(result); }).catch((cause) => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, [page, query, mode]);
  const open = async (row) => {
    setBusy(true); setError(''); setNotice('');
    try {
      setOptions(await call('legacy-ledger-reconciliation/options'));
      setClassification('COMPANY'); setBranchId(''); setAgencyId(''); setSelected(row);
    } catch (cause) { setError(cause.message); } finally { setBusy(false); }
  };
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    const fields = new FormData(event.currentTarget);
    try {
      const endpoint = mode === 'journals' ? 'legacy-ledger-reconciliation' : 'cash-ownership-reconciliation';
      await call(`${endpoint}/${selected.id}/request`, { classification, branchId: classification === 'COMPANY' ? null : branchId, agencyId: classification === 'AGENCY' ? agencyId : null, reason: fields.get('reason'), evidenceReference: fields.get('evidenceReference') });
      setSelected(null); setNotice(t('sent'));
    } catch (cause) { setError(cause.message); } finally { setBusy(false); }
  };
  return <section className="panel records-panel">
    <div className="tools"><button type="button" aria-pressed={mode === 'journals'} onClick={() => { setMode('journals'); setPage(1); setQuery(''); setNotice(''); }}>{t('journals')}</button><button type="button" aria-pressed={mode === 'cash'} onClick={() => { setMode('cash'); setPage(1); setQuery(''); setNotice(''); }}>{t('cashOwnership')}</button></div>
    <p>{t(mode === 'journals' ? 'explanation' : 'cashExplanation')}</p>
    {error && <p role="alert" className="error">{errorText({ message: error, status: error?.status }, language)}</p>}
    {notice && <p role="status">{notice}</p>}
    <input aria-label={t('search')} placeholder={t('search')} value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
    <div className="table-wrap"><table><thead><tr><th>{t('reference')}</th><th>{t('type')}</th><th>{format.currencyOrder.map(format.currencyLabel).join(' / ')}</th><th></th></tr></thead><tbody>
      {data.rows.map((row) => <tr key={row.id}><td>{row.reference}</td><td>{row.kind}</td><td>{format.currencyLabel(row.currency)}</td><td>{['ADMIN', 'ACCOUNTANT'].includes(user.role) && <button disabled={busy} onClick={() => open(row)}>{t(mode === 'journals' ? 'request' : 'cashRequest')}</button>}</td></tr>)}
    </tbody></table></div>
    {!data.rows.length && <p>{t('empty')}</p>}
    <div className="tools"><button disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('previous')}</button><span>{page} / {Math.max(1, Math.ceil(data.total / 25))}</span><button disabled={page * 25 >= data.total} onClick={() => setPage(page + 1)}>{t('next')}</button></div>
    {selected && <div className="overlay" onClick={() => setSelected(null)}><section className="dialog" role="dialog" aria-modal="true" aria-label={t(mode === 'journals' ? 'request' : 'cashRequest')} onClick={(event) => event.stopPropagation()}><h2>{t(mode === 'journals' ? 'request' : 'cashRequest')}</h2><p>{selected.reference}</p>{error && <p role="alert" className="error">{errorText({ message: error, status: error?.status }, language)}</p>}<form className="form-grid" onSubmit={submit}>
      <label>{t('type')}<select value={classification} onChange={(event) => { setClassification(event.target.value); setBranchId(''); setAgencyId(''); }}><option value="COMPANY">{t('company')}</option><option value="BRANCH">{t('branch')}</option><option value="AGENCY">{t('agency')}</option></select></label>
      {classification !== 'COMPANY' && <label>{t('branch')}<select required value={branchId} onChange={(event) => { setBranchId(event.target.value); setAgencyId(''); }}><option value="">{t('choose')}</option>{options.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}
      {classification === 'AGENCY' && <label>{t('agency')}<select required value={agencyId} onChange={(event) => setAgencyId(event.target.value)}><option value="">{t('choose')}</option>{options.agencies.filter((agency) => agency.branchId === branchId).map((agency) => <option key={agency.id} value={agency.id}>{agency.name}</option>)}</select></label>}
      <label className="wide">{t('evidence')}<input name="evidenceReference" required maxLength={160} /></label><label className="wide">{t('reason')}<input name="reason" required maxLength={500} /></label>
      <div className="tools wide"><button type="button" onClick={() => setSelected(null)}>{t('cancel')}</button><button className="primary" disabled={busy}>{t('submit')}</button></div>
    </form></section></div>}
  </section>;
}
