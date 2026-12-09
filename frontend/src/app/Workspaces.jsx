import { useLanguage } from '../i18n/LanguageProvider.jsx';
import { Icon } from './Visuals.jsx';
export const workspaceCopy = {
  branches:['Organize your locations and regional operations.','خپلې څانګې او سیمه‌ییز عملیات تنظیم کړئ.','شعبات و فعالیت‌های منطقه‌ای را مدیریت کنید.'],
  networks:['Manage telecom operators, available credit and stock thresholds.','مخابراتي شبکې، کریډیټ او د زېرمې حد اداره کړئ.','شبکه‌های مخابراتی، اعتبار موجود و حداقل موجودی را مدیریت کنید.'],
  sims:['Manage SIM cards linked to telecom operators.','له شبکو سره تړلي سیم کارتونه اداره کړئ.','سیم‌کارت‌های متصل به شبکه‌ها را مدیریت کنید.'],
  packages:['Manage the internet and product catalog.','د انټرنېټ او محصولاتو لړلیک اداره کړئ.','بسته‌های اینترنتی و فهرست محصولات را مدیریت کنید.'],
  suppliers:['Manage supplier contacts and purchase relationships.','د عرضه کوونکو اړیکې او پېرودونه اداره کړئ.','اطلاعات و ارتباطات تأمین‌کنندگان را مدیریت کنید.'],
  customers:['Manage customers, contact information and credit limits.','پېرودونکي، اړیکې او د پور حد اداره کړئ.','مشتریان، اطلاعات تماس و سقف اعتبار را مدیریت کنید.'],
  agencies:['Manage agency hierarchy, branch assignments and contact details.','استازولۍ، څانګې او د اړیکو معلومات اداره کړئ.','نمایندگی‌ها، شعبات مربوطه و اطلاعات تماس را مدیریت کنید.'],
  stocks:['Monitor available and reserved telecom credit.','شته او ساتل شوی مخابراتي کریډیټ وڅارئ.','اعتبار قابل استفاده و رزروشده را نظارت کنید.'],
  purchases:['Register credit purchases and supplier payments.','د کریډیټ پېرود او د عرضه کوونکو تادیات ثبت کړئ.','خرید اعتبار و پرداخت تأمین‌کنندگان را ثبت کنید.'],
  sales:['Create a top-up request and record the verified provider result.','د کریډیټ غوښتنه جوړه او د شبکې تایید شوې پایله ثبت کړئ.','درخواست فروش اعتبار و نتیجه تأییدشده شبکه را ثبت کنید.'],
  transfers:['Move credit between inventory accounts of the same network.','د یوې شبکې د زېرمو ترمنځ کریډیټ ولېږدوئ.','اعتبار را بین حساب‌های موجودی یک شبکه انتقال دهید.'],
  movements:['Review the stock movement history.','د زېرمې د خوځښتونو تاریخچه وګورئ.','تاریخچه گردش موجودی را بررسی کنید.'],
  finance:['Record cash, capital, expenses, advances and repayments.','صندوق، پانګه، لګښتونه او تادیات ثبت کړئ.','صندوق، سرمایه، مصارف، پیش‌پرداخت و تسویه را ثبت کنید.'],
  employees:['Maintain employee profiles and salary information.','د کارکوونکو پروفایلونه او معاشونه اداره کړئ.','پروفایل و معلومات معاش کارمندان را مدیریت کنید.'],
  journals:['Review posted financial documents and journal entries.','مالي اسناد او د دفتر ثبتونه وګورئ.','اسناد مالی و ثبت‌های روزنامچه را بررسی کنید.'],
  balances:['Review debit, credit and balances by currency.','ډیبیټ، کریډیټ او بیلانس د اسعارو له مخې وګورئ.','بدهکار، بستانکار و بیلانس هر ارز را بررسی کنید.'],
  reports:['Analyze income, cost, expenses and net profit by currency.','عاید، لګښت او خالصه ګټه د اسعارو له مخې وګورئ.','عاید، بهای تمام‌شده، مصارف و مفاد خالص را بررسی کنید.'],
  users:['Create system accounts with assigned roles.','د ټاکلو رولونو سره د سیستم حسابونه جوړ کړئ.','حساب کاربران را با نقش‌های تعیین‌شده ایجاد کنید.'],
  audit:['Review the recorded history of system actions.','د سیستم د عملیاتو تاریخچه وګورئ.','تاریخچه ثبت‌شده فعالیت‌های سیستم را بررسی کنید.'],
};
export const workspaceLabels={
  onPage:['On this page','په دې پاڼه کې','در این صفحه'], totalRecords:['Total records','ټول ثبتونه','مجموع رکوردها'], activeOnPage:['Active on page','په پاڼه کې فعال','فعال در این صفحه'],
  newRecord:['New record','نوی ثبت','ثبت جدید'], pageTotal:['Page total','د پاڼې ټولټال','مجموع این صفحه'], history:['History','تاریخچه','تاریخچه'],
  all:['All','ټول','همه'], filter:['Filter','فلټر','فیلتر'], selected:['Selected record','ټاکل شوی ثبت','رکورد انتخاب‌شده'], chooseRecord:['Select a record to see its details.','د جزیاتو لپاره ثبت وټاکئ.','برای مشاهده جزئیات یک رکورد انتخاب کنید.'],
  purchaseDetails:['Purchase details','د پېرود جزیات','جزئیات خرید'], saleDetails:['Top-up request','د کریډیټ غوښتنه','درخواست فروش اعتبار'], transferDetails:['Transfer details','د لېږد جزیات','جزئیات انتقال'], paymentDetails:['Financial operation','مالي عملیات','عملیات مالی'],
  summary:['Transaction summary','د معاملې لنډیز','خلاصه معامله'], remaining:['Unpaid balance','پاتې پور','باقی‌مانده پرداخت'], submitRequest:['Reserve credit & register request','کریډیټ وساتئ او غوښتنه ثبت کړئ','رزرو اعتبار و ثبت درخواست'],
  purchaseHelp:['A confirmed purchase increases stock; paid cash is deducted from the cash account.','تایید شوی پېرود زېرمه زیاتوي او نغدې پیسې له صندوق څخه کمیږي.','خرید ثبت‌شده موجودی را افزایش می‌دهد و پرداخت نقدی از صندوق کم می‌شود.'],
  saleHelp:['Manual operation: credit is reserved first. Only record success after confirming the result through the official provider.','لاسي عملیات: لومړی کریډیټ ساتل کېږي؛ یوازې د رسمي شبکې له تایید وروسته بریالیتوب ثبت کړئ.','عملیات دستی: ابتدا اعتبار رزرو می‌شود؛ فقط پس از تأیید نتیجه توسط ابزار رسمی شبکه، موفقیت را ثبت کنید.'],
  transferHelp:['Transfers do not create sales or revenue. Source and destination must use the same network.','لېږد پلور یا عاید نه دی؛ دواړه حسابونه باید د یوې شبکې وي.','انتقال داخلی فروش یا عاید نیست؛ مبدأ و مقصد باید متعلق به یک شبکه باشند.'],
  financeHelp:['Each financial operation posts a balanced journal entry. AFN and USD are kept separate.','هر مالي عملیات متوازن سند ثبتوي؛ افغاني او ډالر جلا دي.','هر عملیات مالی سند متوازن ثبت می‌کند؛ صندوق افغانی و دالر مستقل است.'],
  invalidAmounts:['Check the amounts before saving.','له ثبت مخکې مبلغونه وګورئ.','قبل از ذخیره مبالغ را بررسی کنید.'],
  contact:['Contact','اړیکه','تماس'], location:['Location','ځای','موقعیت'], distribution:['Agency distribution on this page','په دې پاڼه کې د استازولیو وېش','پراکندگی نمایندگی‌های این صفحه'], unknown:['Not specified','نه دی ټاکل شوی','مشخص نشده'],
  operators:['Operators','شبکې','شبکه‌های مخابراتی'], noNetwork:['No network records yet.','تر اوسه شبکه نشته.','هنوز شبکه‌ای ثبت نشده است.'],
  openRecord:['View details','جزیات وګورئ','مشاهده جزئیات'], referenceAuto:['Unique reference generated automatically','ځانګړې مرجع په خپله جوړېږي','شناسه یکتا به‌صورت خودکار ایجاد می‌شود'],
  searchPageHint:['Search applies to the loaded page.','لټون په اوسني مخ تطبیق کېږي.','جستجو روی صفحه بارگذاری‌شده انجام می‌شود.'],
  cashOut:['Cash payment','نغدي تادیه','پرداخت نقدی'], catalogSelect:['Choose network (filter)','شبکه وټاکئ (فلټر)','انتخاب شبکه (فیلتر)'],
  stockHint:['Available balance','شته کریډیټ','اعتبار قابل استفاده'], noStock:['Create a branch, SIM and inventory account first.','لومړی څانګه، سیم او د زېرمې حساب جوړ کړئ.','ابتدا شعبه، سیم‌کارت و حساب موجودی ایجاد کنید.'],
  noMap:['Geographic coordinates are not stored yet. Distribution is grouped by recorded province, not mapped to invented locations.','جغرافیایي مختصات نشته؛ وېش د ثبت شوي ولایت له مخې دی.','مختصات جغرافیایی ثبت نشده؛ پراکندگی براساس ولایت واقعی ثبت‌شده نمایش داده می‌شود.'],
};
const colorFor=(code)=>({AWCC:'#086bed',ROSHAN:'#d93147',ETISALAT:'#15a04e',ATOMA:'#ed9b0b',MTN:'#ed9b0b',SALAAM:'#7350c9'})[String(code).toUpperCase()]||'#2358c7';
const sum=(rows,k)=>rows.reduce((a,r)=>{try{return a+BigInt(r[k]??0);}catch{return a;}},0n);
export const descriptions=workspaceCopy;
export function PageStats({page,data,t,format}){
 const { format: display } = useLanguage();
 const rows=data?.rows??[];let items=[['totalRecords',data?.total??0,page,'blue'],['onPage',rows.length,'journals','purple']];
 const m=(label,key,color='green',icon='finance')=>[label,format(sum(rows,key)),icon,color];
 if(['networks','sims','agencies','branches'].includes(page))items.push(['activeOnPage',rows.filter(r=>r.active).length,'users','green'],['inactive',rows.filter(r=>r.active===false).length,'clock','orange']);
 else if(page==='purchases')items.push(m('amount','amount','green','stocks'),m('paid','paid','orange'));
 else if(page==='sales')items.push(['pending',rows.filter(r=>r.status==='PENDING').length,'clock','orange'],['SUCCESS',rows.filter(r=>r.status==='SUCCESS').length,'sales','green']);
 else if(page==='stocks')items.push(m('available','available','green','stocks'),m('reserved','reserved','orange','clock'));
 else if(page==='transfers')items.push(m('amount','amount','green','transfers'));
 else if(page==='customers')items.push(m('creditLimit','creditLimit','orange','finance'));
 else if(page==='finance')items.push(...display.currencyOrder.map((code) => ['CASH', display.currency(data.summary?.[code.toLowerCase()], code), 'finance', code === 'AFN' ? 'green' : 'orange']));
 else if(page==='employees')items.push(m('salary','salary','green','employees'));
 else if(page==='users')items.push(['role',new Set(rows.map(r=>r.role)).size,'users','green']);
 if(page==='reports')items=[...rows.map((r,i)=>['profit',`${format(r.profit)} ${r.currency}`,'reports',i?'purple':'green']),['totalRecords',data.total,'journals','blue']];
 return <div className="workspace-stats">{items.map(([label,value,icon,color],i)=><article className={`kpi ${color}`} key={i}><div className="kpi-icon"><Icon name={icon} size={23}/></div><div><span>{t(label)}</span><strong>{value}</strong><small>{t(label==='totalRecords'?'records':label==='CASH'?'currentTotal':'onPage')}</small></div></article>)}</div>;
}
export function NetworkWorkspace({rows,t,format,onSelect}){return <div className="operator-grid">{rows.map(n=><button type="button" className="operator-card panel" key={n.id} onClick={()=>onSelect(n)} style={{'--operator':colorFor(n.code)}}><div className="operator-top"><span className="operator-mark">{n.code}</span><span className={'status '+(n.active?'success':'failed')}>{t(n.active?'active':'inactive')}</span></div><strong>{n.name}</strong><div className="operator-values"><span>{t('available')}<b>{n.available!=null?format(n.available)+' AFN':'—'}</b></span><span>{t('lowStock')}<b>{format(n.lowStock, 'AFN')}</b></span></div><div className="operator-bottom">{t('openRecord')} <Icon name="chevron" size={15}/></div></button>)}{!rows.length&&<div className="panel empty">{t('noNetwork')}</div>}</div>}
export function AgencyWorkspace({rows,selected,onSelect,t,display}){
 const r=rows.find(x=>x.id===selected)||rows[0];const provinces=Object.entries(rows.reduce((acc,x)=>{const p=x.province||t('unknown');acc[p]=(acc[p]||0)+1;return acc;},{})).sort((a,b)=>b[1]-a[1]);
 return <div className="agency-workspace"><section className="panel agency-preview"><h2><Icon name="agencies"/>{t('selected')}</h2><div className="agency-art"><Icon name="agencies" size={62}/><span>AFGHAN POWER</span></div>{r?<><div className="panel-heading"><h2>{r.name}</h2><span className={'status '+(r.active?'success':'failed')}>{t(r.active?'active':'inactive')}</span></div><div className="agency-selector"><select aria-label={t('selected')} value={r.id} onChange={e=>onSelect(e.target.value)}>{rows.map(a=><option key={a.id} value={a.id}>{a.name} · {a.code}</option>)}</select></div><div className="mini-stats">{['code','phone','branchId','parentId'].map(k=><div key={k}><span>{t(k)}</span><b>{display(k,r[k])}</b></div>)}<div><span>{t('province')}</span><b>{r.province||'—'}</b></div></div></>:<p className="empty">{t('chooseRecord')}</p>}</section><section className="panel"><h2><Icon name="branches"/>{t('distribution')}</h2><p className="muted-note">{t('noMap')}</p><div className="region-bars">{provinces.map(([p,count])=><div key={p}><div><span>{p}</span><b>{count}</b></div><div className="region-track"><i style={{width:`${count/Math.max(1,rows.length)*100}%`}}/></div></div>)}</div>{!rows.length&&<p className="empty">{t('empty')}</p>}</section></div>
}
export const transactionPages=['sales','purchases','transfers','finance'];
export function TransactionSummary({page,form,t,lookups}){
 const { format } = useLanguage();
 const total=page==='sales'?form.price:page==='purchases'?form.cost:form.amount;const valid=v=>/^\d{1,12}(\.\d{1,2})?$/.test(String(v));const parse=v=>{const [a,b='']=String(v).split('.');return BigInt(a)*100n+BigInt(b.padEnd(2,'0'));};
 const hasPaid=['purchases','sales'].includes(page),ok=valid(total)&&(!hasPaid||valid(form.paid)&&parse(form.paid)<=parse(total));const source=lookups.stocks?.find(x=>x.id===(form.stockId||form.sourceId));
 return <section className="transaction-summary"><h3><Icon name="finance"/>{t('summary')}</h3><div className="summary-amount"><small>{t(page==='sales'?'price':page==='purchases'?'cost':'amount')}</small><strong>{valid(total)?format.amount(parse(total)):'—'} <small>{format.currencyLabel(form.currency || 'AFN')}</small></strong></div>{hasPaid&&<div className="mini-stats"><div><span>{t('paid')}</span><b>{valid(form.paid)?format.amount(parse(form.paid)):'—'}</b></div><div><span>{t('remaining')}</span><b>{ok?format.amount(parse(total)-parse(form.paid)):'—'}</b></div></div>}{source&&<div className="summary-stock"><Icon name="stocks"/><div><small>{t('stockHint')}</small><b>{format.currency(source.available ?? 0, 'AFN')}</b></div></div>}<p className="context-note"><Icon name="clock" size={17}/>{t(({sales:'saleHelp',purchases:'purchaseHelp',transfers:'transferHelp',finance:'financeHelp'})[page])}</p>{hasPaid&&valid(total)&&valid(form.paid)&&!ok&&<p className="error">{t('invalidAmounts')}</p>}</section>
}
