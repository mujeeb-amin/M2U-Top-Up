import { useEffect, useEffectEvent, useState } from 'react';
import { Icon } from './Visuals.jsx';
import './notification-center.css';

const fields = [
  ['inApp', 'notificationInApp'],
  ['lowStock', 'notificationLowStockLabel'],
  ['pendingApproval', 'notificationPendingApprovalLabel'],
  ['failedTransaction', 'notificationFailedTransactionLabel'],
  ['receivableReminder', 'notificationReceivableLabel'],
  ['payableReminder', 'notificationPayableLabel'],
  ['paymentReminder', 'notificationPaymentLabel'],
];

export default function NotificationCenter({ t, call, format, embedded = false, onDirtyChange }) {
  const [open, setOpen] = useState(embedded);
  const [prefs, setPrefs] = useState(null);
  const [savedPrefs, setSavedPrefs] = useState(null);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useEffectEvent(async () => Promise.all([call('notification-preferences'), call('notifications')]));

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    load().then(([settings, events]) => {
      if (!active) return;
      setPrefs(settings);
      setSavedPrefs(settings);
      setRows(events.rows ?? []);
    }).catch(() => { if (active) setError('notificationLoadError'); });
    return () => { active = false; };
  }, [open]);

  const dirty = prefs && savedPrefs && fields.some(([key]) => prefs[key] !== savedPrefs[key]);
  useEffect(() => { onDirtyChange?.(Boolean(dirty)); }, [dirty, onDirtyChange]);
  async function save(event) {
    event.preventDefault();
    if (!dirty || busy) return;
    setBusy(true); setError(''); setNotice(false);
    try {
      const changed = Object.fromEntries(fields.filter(([key]) => prefs[key] !== savedPrefs[key]).map(([key]) => [key, prefs[key]]));
      const result = await call('notification-preferences', changed, undefined, 'PUT');
      setPrefs(result); setSavedPrefs(result); setNotice(true);
      const events = await call('notifications');
      setRows(events.rows ?? []);
    } catch { setError('notificationSaveError'); }
    finally { setBusy(false); }
  }

  const content = <>
    <form className="notification-preferences" onSubmit={save}>
      <h3>{t('notificationPreferences')}</h3>
      <div className="notification-options">
        {fields.map(([key, label]) => <label key={key} className="notification-option">
          <input type="checkbox" checked={Boolean(prefs?.[key])} disabled={busy || (key === 'paymentReminder' && !prefs?.[key])} onChange={(event) => setPrefs((current) => ({ ...current, [key]: event.target.checked }))} />
          <span>{t(label)}{key === 'paymentReminder' && <small>{t('notificationPaymentUnsupported')}</small>}</span>
        </label>)}
      </div>
      {error && <p role="alert">{t(error)}</p>}
      {notice && <p role="status">{t('saved')}</p>}
      <div className="tools">
        <button className="primary" type="submit" disabled={!dirty || busy}>{t('saveSettings')}</button>
        <button type="button" disabled={!dirty || busy} onClick={() => { setPrefs(savedPrefs); setNotice(false); setError(''); }}>{t('resetSettings')}</button>
      </div>
    </form>
    <section className="notification-events" aria-label={t('notifications')}>
      <h3>{t('notifications')}</h3>
      {!rows.length ? <p className="empty">{t('notificationEmpty')}</p> : rows.map((row) => <article className="notification-event" key={row.id}>
        <strong>{t(row.titleKey)}</strong>
        <span dir="auto">{row.values?.reference ?? row.values?.name ?? ''}{row.values?.party ? ` · ${row.values.party}` : ''}{row.values?.amount ? ` · ${format?.amount(row.values.amount) ?? row.values.amount} ${row.values.currency ?? ''}` : ''}{row.values?.available !== undefined ? ` · ${t('available')}: ${format?.amount(row.values.available) ?? row.values.available} / ${format?.amount(row.values.threshold) ?? row.values.threshold}` : ''}</span>
        <time dateTime={row.createdAt}>{format?.dateTime(row.createdAt) ?? new Date(row.createdAt).toLocaleString()}</time>
      </article>)}
    </section>
  </>;

  if (embedded) return <div className="notification-center-embedded">{open && (prefs ? content : error ? <p role="alert">{t(error)}</p> : <p role="status">{t('loading')}</p>)}</div>;
  return <div className="notification-center">
    <button type="button" className="notification-trigger" aria-expanded={open} aria-label={t('notifications')} onClick={() => { setOpen((value) => !value); setError(''); }}>
      <Icon name="bell" size={18} /><span>{t('notifications')}</span>
    </button>
    {open && <section className="notification-popover panel" aria-label={t('notifications')}>
      <header><h2>{t('notifications')}</h2><button type="button" aria-label={t('close')} onClick={() => setOpen(false)}><Icon name="close" /></button></header>
      {prefs ? content : error ? <p role="alert">{t(error)}</p> : <p role="status">{t('loading')}</p>}
    </section>}
  </div>;
}
