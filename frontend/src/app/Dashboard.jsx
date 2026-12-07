import { Icon } from './Visuals.jsx';

const colors = ['#1478ef', '#16a36c', '#f2aa17', '#8958e8', '#e44d72', '#14a4b9'];
const networkColor = (network, index) => ({
  AWCC: '#1478ef', ROSHAN: '#e44d72', ETISALAT: '#16a36c', ATOMA: '#f2aa17', SALAAM: '#8958e8',
})[network.code?.toUpperCase()] || colors[index % colors.length];

const valueOrDash = (value, format) => value === null || value === undefined ? '—' : format(value);
const countFormat = (value, language) => new Intl.NumberFormat(language).format(Number(value ?? 0));
const dayLabel = (value, language) => new Intl.DateTimeFormat(language, { month: 'numeric', day: '2-digit', timeZone: 'Asia/Kabul' }).format(new Date(`${value}T12:00:00Z`));

function Card({ item, t, format, language, can, go, activate }) {
  const allowed = item.permission ? can(item.permission) : false;
  const label = t(item.label);
  const combinedCash = item.money && item.secondaryValue !== undefined;
  const display = item.money && item.secondaryValue !== undefined
    ? `${valueOrDash(item.value, format)} AFN · ${valueOrDash(item.secondaryValue, format)} USD`
    : item.money
      ? `${valueOrDash(item.value, format)}${item.value == null ? '' : ` ${item.currency ?? 'AFN'}`}`
    : item.value == null ? '—' : countFormat(item.value, language);
  const content = <>
    <span className="summary-icon"><Icon name={item.icon} size={19} /></span>
    <span className="summary-copy">
      <small>{label}</small>
      {combinedCash
        ? <strong className="summary-cash-balances"><span>{valueOrDash(item.value, format)} AFN</span><span>{valueOrDash(item.secondaryValue, format)} USD</span></strong>
        : <strong>{display}</strong>}
    </span>
    {allowed && <Icon name="chevron" size={15} />}
  </>;
  const onClick = () => item.action ? activate({ page: item.page ?? 'finance', action: item.action }) : go(item.page);
  return allowed
    ? <button className={`summary-card tone-${item.tone ?? 'blue'}`} type="button" onClick={onClick} aria-label={`${label}: ${display}`}>{content}</button>
    : <article className={`summary-card tone-${item.tone ?? 'blue'}`} aria-label={`${label}: ${display}`}>{content}</article>;
}

function Empty({ t }) { return <div className="empty dashboard-empty">{t('noDashboardData')}</div>; }

export function Dashboard({ data, t, format, go, quick, can, activate, health, user, language }) {
  const financial = data.finance;
  const summary = data.summary ?? {};
  const metrics = [
    { label: 'customers', value: data.customers, icon: 'customers', page: 'customers', permission: 'customers', color: 'orange' },
    { label: 'todaySales', value: data.sales, money: true, icon: 'sales', page: 'sales', permission: 'sales', color: 'blue' },
    { label: 'purchases', value: data.purchases, money: true, icon: 'purchases', page: 'purchases', permission: 'purchases', color: 'green' },
    { label: 'netProfit', value: financial?.profit, money: true, icon: 'finance', page: 'reports', permission: 'reports', color: 'green' },
    { label: 'available', value: data.available, money: true, icon: 'stocks', page: 'stocks', permission: 'stocks', color: 'purple' },
  ];
  const summaryGroups = [
    { title: 'directoryOverview', icon: 'branches', items: [
      { label: 'suppliers', value: summary.suppliers, icon: 'suppliers', page: 'suppliers', permission: 'suppliers', tone: 'green' },
      { label: 'branches', value: summary.branches, icon: 'branches', page: 'branches', permission: 'branches', tone: 'orange' },
      { label: 'employees', value: summary.employees, icon: 'employees', page: 'employees', permission: 'employees', tone: 'purple' },
      { label: 'networks', value: summary.networks, icon: 'networks', page: 'networks', permission: 'networks', tone: 'blue' },
      { label: 'activeSimCards', value: summary.activeSims, icon: 'sims', page: 'sims', permission: 'sims', tone: 'blue' },
      { label: 'internetPackages', value: summary.packages, icon: 'packages', page: 'packages', permission: 'packages', tone: 'cyan' },
    ] },
    { title: 'transactionOverview', icon: 'sales', items: [
      { label: 'pendingApprovals', value: summary.pendingApprovals, icon: 'approvals', action: 'approvals', permission: 'approvals', tone: 'purple' },
      { label: 'successfulTransactions', value: summary.successfulTransactions, icon: 'sales', page: 'sales', permission: 'sales', tone: 'green' },
      { label: 'failedTransactions', value: summary.failedTransactions, icon: 'close', page: 'sales', permission: 'sales', tone: 'red' },
      { label: 'pendingTransactions', value: summary.pendingTransactions, icon: 'clock', page: 'sales', permission: 'sales', tone: 'orange' },
    ] },
    { title: 'financialOverview', icon: 'finance', items: [
      { label: 'expenses', value: financial?.expenses, money: true, icon: 'expense', page: 'finance', permission: 'finance', tone: 'orange' },
      { label: 'commissions', value: financial?.commissions, money: true, icon: 'commissions', action: 'commissions', permission: 'commissions', tone: 'purple' },
      { label: 'receivables', value: financial?.receivables, money: true, icon: 'balances', page: 'statements', permission: 'statements', tone: 'blue' },
      { label: 'payables', value: financial?.payables, money: true, icon: 'suppliers', page: 'finance', permission: 'finance', tone: 'cyan' },
      { label: 'cashBalances', value: financial?.afn, secondaryValue: financial?.usd, money: true, icon: 'finance', page: 'finance', permission: 'finance', tone: 'green' },
    ] },
  ];
  const max = Math.max(1, ...data.series.flatMap((row) => [Number(row.sales ?? 0), Number(row.purchases ?? 0), Math.abs(Number(row.profit ?? 0))]));
  const hasSalesTrend = data.series.some((row) => Number(row.sales ?? 0) !== 0 || Number(row.purchases ?? 0) !== 0);
  const linePoints = (key) => data.series.filter((row) => row[key] !== null && row[key] !== undefined).map((row, index, list) => {
    const x = list.length < 2 ? 350 : 28 + (index * 644) / (list.length - 1);
    const y = key === 'profit'
      ? 60 - (Number(row[key]) / max) * 43
      : 102 - (Math.max(0, Number(row[key])) / max) * 88;
    return `${x},${y}`;
  }).join(' ');
  const networks = data.networks ?? [];
  const networkSales = networks.reduce((sum, row) => sum + Number(row.sales ?? 0), 0);
  const donut = [];
  let angle = 0;
  networks.forEach((network, index) => {
    const next = angle + (networkSales ? Number(network.sales ?? 0) / networkSales * 360 : 0);
    donut.push(`${networkColor(network, index)} ${angle}deg ${next}deg`);
    angle = next;
  });
  const lowStock = networks.filter((row) => row.available != null && row.lowStock != null && row.active && BigInt(row.available) < BigInt(row.lowStock));
  const kpiAction = (item) => item.action
    ? activate({ page: 'finance', action: item.action })
    : go(item.page);
  const kpi = (item) => {
    const value = item.money ? valueOrDash(item.value, format) : countFormat(item.value, language);
    const text = item.value == null ? '—' : value;
    const body = <><span className="kpi-icon"><Icon name={item.icon} size={25} /></span><span className="kpi-copy"><small>{t(item.label)}</small><strong>{text}{item.money && item.value != null && <small className="kpi-currency"> {item.currency ?? 'AFN'}</small>}</strong><span>{t(item.label === 'todaySales' ? 'successfulToday' : item.label === 'netProfit' ? 'ledgerToday' : 'currentTotal')}</span></span></>;
    return can(item.permission)
      ? <button key={item.label} type="button" className={`kpi dashboard-kpi ${item.color}`} onClick={() => kpiAction(item)}>{body}<Icon name="chevron" size={17} /></button>
      : <article key={item.label} className={`kpi dashboard-kpi ${item.color}`}>{body}</article>;
  };
  const networkItems = data.salesByService ?? [];
  const maxService = Math.max(1, ...networkItems.map((item) => Number(item.amount)));
  const quickActions = [['sales','newSale','blue'],['purchases','newPurchase','green'],['finance','newPayment','purple'],['reports','reports','outline']]
    .filter(([page]) => can(page, page !== 'reports'));
  const miniStats = [['pending',summary.pendingTransactions ?? data.pending],['failed',summary.failedTransactions ?? data.failed],['agencies',data.agencies]]
    .filter(([,value]) => value !== null && value !== undefined);

  return <div className="dash dashboard-redesign">
    <section className="hero">
      <div><span className="eyebrow">AFGHAN POWER · M2U</span><h1>{t('welcome')}, {user.name}</h1><p>{t('overview')}</p></div>
      <div className="hero-date"><Icon name="clock" />{new Intl.DateTimeFormat(language, { dateStyle: 'full', timeZone: 'Asia/Kabul' }).format(data.date ? new Date(data.date) : new Date())}</div>
      <svg className="hero-art" viewBox="0 0 480 140" aria-hidden="true"><path fill="#4077d9" opacity=".35" d="M0 140L95 48l45 34 70-61 90 86 70-54 110 87z"/><path fill="#071d55" opacity=".7" d="M0 140l130-42 60 18 110-52 80 42 100-25v59z"/><g stroke="#b7d9ff" strokeWidth="2" fill="none"><path d="M330 132l20-115 20 115M336 98h28M340 76h20M344 54h12M330 132l34-34-24-22 16-22M370 132l-34-34 24-22-16-22M350 17V4"/><path d="M332 15q-10 12 0 24M368 15q10 12 0 24M321 7q-19 20 0 40M379 7q19 20 0 40"/></g></svg>
    </section>

    <div className="dashboard-kpi-grid">{metrics.filter((item) => can(item.permission) && item.value != null).map(kpi)}</div>
    <div className="dashboard-summary-flat-grid">{summaryGroups.flatMap((group) => group.items.filter((item) => can(item.permission) && item.value !== null && item.value !== undefined).map((item) => <Card key={`${group.title}-${item.label}`} item={item} t={t} format={format} language={language} can={can} go={go} activate={activate} />))}</div>
    <div className="dashboard-overview-grid">
      {(can('sales') || can('purchases') || can('reports')) && <section className="panel dashboard-chart sales-trend-panel">
        <h2><Icon name="reports" />{t('salesComparison')}</h2>
        <div className="chart-legend"><span><i className="dot blue-dot" />{t('sales')}</span>{data.purchases !== null && <span><i className="dot green-dot" />{t('purchases')}</span>}</div>
        {data.series.length ? <div className={`trend-chart${hasSalesTrend ? '' : ' is-empty'}`}><svg viewBox="0 0 700 125" preserveAspectRatio="none" aria-label={t('salesTrend')} role="img">{hasSalesTrend ? <><polyline points={linePoints('sales')} className="trend-sales" />{data.purchases !== null && <polyline points={linePoints('purchases')} className="trend-purchases" />}</> : <g className="zero-trend"><line x1="28" y1="102" x2="672" y2="102" />{data.series.map((row, index) => <circle key={row.date} cx={data.series.length < 2 ? 350 : 28 + (index * 644) / (data.series.length - 1)} cy="102" r="3" />)}<text x="24" y="97" textAnchor="end">0</text></g>}</svg><div className="trend-labels">{data.series.map((row) => <small key={row.date}>{dayLabel(row.date, language)}</small>)}</div>{!hasSalesTrend && <div className="trend-empty">{t('noDashboardData')}</div>}</div> : <Empty t={t} />}
      </section>}
      {can('networks') && can('sales') && <section className="panel dashboard-chart network-chart-panel">
        <h2><Icon name="networks" />{t('networkShare')}</h2>
        {networks.length ? <><div className="donut dashboard-donut" style={{ background: networkSales ? `conic-gradient(${donut.join(',')})` : 'var(--line)' }}><div><strong>{format(data.sales)}</strong><small>AFN</small></div></div><div className="network-legend">{networks.map((row, index) => <div key={row.id}><i className="dot" style={{ background: networkColor(row, index) }} /><span>{row.name}</span><b>{networkSales ? (Number(row.sales ?? 0) / networkSales * 100).toFixed(1) : '0.0'}%</b></div>)}</div></> : <Empty t={t} />}
      </section>}
      {(quickActions.length > 0 || miniStats.length > 0) && <section className="panel dashboard-chart dashboard-quick-panel"><div className="panel-heading"><h2><Icon name="bolt" />{t('quickActions')}</h2></div>{quickActions.length > 0 && <div className="dashboard-quick-grid">{quickActions.map(([page,key,color]) => <button key={page} className={`quick-button ${color}`} onClick={() => page === 'reports' ? go(page) : quick(page)}><Icon name={page}/>{t(key)}<Icon name="chevron" size={15}/></button>)}</div>}{miniStats.length > 0 && <div className="dashboard-mini-stats">{miniStats.map(([key,value])=><div key={key}><span>{t(key)}</span><b>{countFormat(value,language)}</b></div>)}</div>}</section>}
    </div>

    <div className="dashboard-charts-grid dashboard-secondary-charts">
      {can('sales') && <section className="panel dashboard-chart">
        <h2><Icon name="sales" />{t('salesByService')}</h2>
        {networkItems.length ? <div className="service-bars">{networkItems.map((row, index) => <div className="service-bar-row" key={row.kind}><span>{t(row.kind)}</span><div><i style={{ width: `${Number(row.amount) / maxService * 100}%`, background: colors[index % colors.length] }} /></div><b>{format(row.amount)}</b></div>)}</div> : <Empty t={t} />}
      </section>}
      {financial && can('reports') && <section className="panel dashboard-chart income-chart-panel">
        <h2><Icon name="finance" />{t('incomeExpenses')}</h2>
        {data.series.some((row) => Number(row.income ?? 0) !== 0 || Number(row.expenses ?? 0) !== 0) ? <div className="income-bars">{data.series.map((row) => { const limit = Math.max(1, ...data.series.flatMap((item) => [Number(item.income ?? 0), Number(item.expenses ?? 0)])); return <div className="income-day" key={row.date}><div className="income-pair"><i className="income-bar" style={{ height: `${Math.max(0, Number(row.income ?? 0) / limit * 100)}%` }} title={`${t('income')}: ${format(row.income)}`} /><i className="expenses-bar" style={{ height: `${Math.max(0, Number(row.expenses ?? 0) / limit * 100)}%` }} title={`${t('expenses')}: ${format(row.expenses)}`} /></div><small>{dayLabel(row.date, language)}</small></div>; })}</div> : <Empty t={t} />}
        <div className="chart-legend"><span><i className="dot green-dot" />{t('income')}</span><span><i className="dot orange-dot" />{t('expenses')}</span></div>
      </section>}
    </div>

    <div className="dashboard-details-grid">
      {can('stocks') && <section className="panel dashboard-detail-card">
        <div className="panel-heading"><h2><Icon name="stocks" />{t('networkStock')}</h2>{can('stocks') && <button className="link" onClick={() => go('stocks')}>{t('viewAll')}</button>}</div>
        {networks.length ? <div className="network-cards">{networks.map((row, index) => <article className="network-card" key={row.id}><span className="network-logo" style={{ background: networkColor(row, index) }}>{row.code}</span><span><b>{row.name}</b><small>{format(row.available)} AFN · {t('reserved')}: {format(row.reserved)}</small><span className={`status ${!row.active ? 'failed' : BigInt(row.available) < BigInt(row.lowStock) ? 'pending' : 'success'}`}>{t(!row.active ? 'inactive' : BigInt(row.available) < BigInt(row.lowStock) ? 'low' : 'active')}</span></span></article>)}</div> : <Empty t={t} />}
      </section>}
      {can('stocks') && <section className="panel dashboard-detail-card">
        <div className="panel-heading"><h2><Icon name="sims" />{t('simBalances')}</h2>{can('stocks') && <button className="link" onClick={() => go('stocks')}>{t('viewAll')}</button>}</div>
        <div className="table-wrap dashboard-table"><table><thead><tr><th>{t('number')}</th><th>{t('available')}</th><th>{t('reserved')}</th></tr></thead><tbody>{(data.simBalances ?? []).map((row) => <tr key={row.id}><td>{row.number}</td><td>{format(row.available)} AFN</td><td>{format(row.reserved)} AFN</td></tr>)}</tbody></table>{!data.simBalances?.length && <Empty t={t} />}</div>
      </section>}
      {can('agencies') && <section className="panel dashboard-detail-card">
        <div className="panel-heading"><h2><Icon name="agencies" />{t('topAgencies')}</h2>{can('agencies') && <button className="link" onClick={() => go('agencies')}>{t('viewAll')}</button>}</div>
        {(data.topAgencies ?? []).length ? <div className="dashboard-list">{data.topAgencies.map((row, index) => <button type="button" className="dashboard-list-row" key={row.id} disabled={!can('agencies')} onClick={() => go('agencies')}><span className="rank">{index + 1}</span><b>{row.name}</b><strong>{format(row.sales)} AFN</strong></button>)}</div> : <Empty t={t} />}
      </section>}
      {can('sales') && <section className="panel dashboard-detail-card recent">
        <div className="panel-heading"><h2><Icon name="journals" />{t('recentSales')}</h2>{can('sales') && <button className="link" onClick={() => go('sales')}>{t('viewAll')}</button>}</div>
        <div className="table-wrap dashboard-table"><table><thead><tr>{['kind', 'networks', 'price', 'status', 'createdAt'].map((key) => <th key={key}>{t(key)}</th>)}</tr></thead><tbody>{(data.recent ?? []).map((row) => <tr key={row.id}><td>{t(row.kind)}</td><td>{row.network}</td><td>{format(row.price)} AFN</td><td><span className={`status ${row.status.toLowerCase()}`}>{t(row.status)}</span></td><td>{new Date(row.createdAt).toLocaleTimeString(language, { timeZone: 'Asia/Kabul', hour: '2-digit', minute: '2-digit' })}</td></tr>)}</tbody></table>{!data.recent?.length && <Empty t={t} />}</div>
      </section>}
      {can('audit') && <section className="panel dashboard-detail-card">
        <div className="panel-heading"><h2><Icon name="audit" />{t('recentActivities')}</h2>{can('audit') && <button className="link" onClick={() => go('audit')}>{t('viewAll')}</button>}</div>
        {(data.recentActivities ?? []).length ? <div className="dashboard-list">{data.recentActivities.map((row) => { const translated = t(row.action); const action = translated === row.action ? row.action.toLowerCase().replaceAll('_', ' ') : translated; return <div className="activity-row" key={row.id}><Icon name="audit" size={16} /><span><b>{action}</b><small>{row.actorName} · {new Date(row.createdAt).toLocaleString(language, { timeZone: 'Asia/Kabul' })}</small></span></div>; })}</div> : <Empty t={t} />}
      </section>}
      {can('stocks') && <section className="panel dashboard-detail-card">
        <div className="panel-heading"><h2><Icon name="reconciliation" />{t('lowStockAlerts')}</h2>{can('stocks') && <button className="link" onClick={() => go('stocks')}>{t('viewAll')}</button>}</div>
        {lowStock.length ? <div className="dashboard-list">{lowStock.map((row) => <button className="dashboard-list-row" type="button" key={row.id} disabled={!can('stocks')} onClick={() => go('stocks')}><span className="status pending">{t('low')}</span><b>{row.name}</b><strong>{format(row.available)} / {format(row.lowStock)}</strong></button>)}</div> : <Empty t={t} />}
      </section>}
      {can('approvals') && <section className="panel dashboard-detail-card">
        <div className="panel-heading"><h2><Icon name="approvals" />{t('pendingApprovals')}</h2>{summary.pendingApprovals != null && <button className="link" onClick={() => activate({ page: 'finance', action: 'approvals' })}>{t('viewAll')}</button>}</div>
        {(data.pendingApprovals ?? []).length ? <div className="dashboard-list">{data.pendingApprovals.map((row) => <button className="dashboard-list-row" type="button" key={row.id} disabled={summary.pendingApprovals == null} onClick={() => activate({ page: 'finance', action: 'approvals' })}><b>{row.reference}</b><span>{t(row.kind)}</span><strong>{format(row.amount)} {row.currency}</strong></button>)}</div> : <Empty t={t} />}
      </section>}
      {user.role === 'ADMIN' && <section className="panel dashboard-detail-card">
        <div className="panel-heading"><h2><Icon name="finance" />{t('systemHealth')}</h2></div>
        <div className="health-row"><span>{t('postgres')}</span><b className={`status ${health?.postgres ? 'success' : 'pending'}`}>{health?.postgres ? t('connected') : t('unverified')}</b></div>
      </section>}
    </div>

  </div>;
}
