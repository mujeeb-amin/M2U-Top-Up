import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Icon } from './Visuals.jsx';
import { PasswordInput } from './PasswordInput.jsx';
import { errorText, errorKey } from './error-messages.js';
import NotificationCenter from './NotificationCenter.jsx';
import './system-settings.css';

const categories = {
  general: ['generalSettings', 'branches'],
  localization: ['localization', 'clock'],
  currency: ['currencySettings', 'exchange'],
  security: ['securitySettings', 'key'],
  registration: ['registrationSettings', 'employees'],
  approval: ['approvalSettings', 'approvals'],
  notification: ['notificationSettings', 'bolt'],
  backup: ['backupSettings', 'download'],
  appearance: ['appearance', 'sun'],
  information: ['systemInformation', 'audit'],
};

const fields = [
  ['systemName', 'systemName', 'text', 100],
  ['companyName', 'companyName', 'text', 100],
  ['email', 'companyEmail', 'email', 254],
  ['phone', 'companyPhone', 'tel', 32],
  ['address', 'companyAddress', 'text', 500],
  ['website', 'website', 'url', 512],
];

const preferenceFields = {
  localization: [
    ['defaultLanguage', 'defaultLanguageSetting', [['en', 'English'], ['ps-AF', 'پښتو'], ['fa-AF', 'دری']]],
    ['timeZone', 'timeZoneSetting', [...new Set(['Asia/Kabul', 'UTC', ...Intl.supportedValuesOf('timeZone')])].map((zone) => [zone, zone])],
    ['dateFormat', 'dateFormatSetting', [['locale', 'formatLanguageDefault'], ['ymd', 'YYYY-MM-DD'], ['dmy', 'DD/MM/YYYY'], ['mdy', 'MM/DD/YYYY']]],
    ['hourCycle', 'timeFormatSetting', [['12', 'format12Hours'], ['24', 'format24Hours']]],
    ['numberFormat', 'numberFormatSetting', [['latin', 'formatLatin'], ['locale', 'formatLanguageDefault']]],
  ],
  currency: [
    ['displayCurrency', 'displayCurrencySetting', [['AFN', 'AFN'], ['USD', 'USD']]],
    ['currencyDisplay', 'currencyDisplaySetting', [['code', 'formatCurrencyCode'], ['symbol', 'formatCurrencySymbol']]],
    ['decimalFormat', 'decimalFormatSetting', [['fixed', 'formatFixedDecimals'], ['trim', 'formatTrimDecimals']]],
    ['thousandsSeparator', 'thousandsSeparatorSetting', [[true, 'formatShow'], [false, 'formatHide']]],
  ],
  security: [
    ['passwordMinLength', 'passwordMinimumSetting', [12, 64]],
    ['sessionTimeoutMinutes', 'sessionTimeoutSetting', [15, 480]],
    ['loginAttemptLimit', 'loginLimitSetting', [3, 10]],
    ['requireEmailOtp', 'emailOtpRequiredSetting', [[true, 'active'], [false, 'inactive']]],
  ],
  registration: [
    ['publicRegistrationEnabled', 'publicRegistrationSetting', [[true, 'active'], [false, 'inactive']]],
    ['registrationRequiresApproval', 'registrationApprovalSetting', [[true, 'active'], [false, 'inactive']]],
  ],
};

export function ReauthenticationFields({ t }) {
  return (
    <>
      <label>
        {t('currentPassword')}
        <PasswordInput t={t} name="reauthPassword" autoComplete="current-password" maxLength={256} required />
      </label>
    </>
  );
}

function SettingsForm({ section, t, call, language, demoMode, onSettingsSaved, onDirtyChange }) {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState('');
  const [notice, setNotice] = useState(false);
  const fileInput = useRef(null);
  const formRef = useRef(null);
  const load = useEffectEvent(() => call('system-settings'));
  const sectionFields = section === 'general' ? fields : preferenceFields[section] ?? [];
  const editableKeys = sectionFields.map(([key]) => key);
  if (section === 'general') editableKeys.push('logo');
  const changes = saved && draft ? Object.fromEntries(editableKeys
    .filter((key) => draft[key] !== saved[key])
    .map((key) => [key, draft[key]])) : {};
  const dirty = Object.keys(changes).length > 0;

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warnBeforeLeave = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeLeave);
    return () => window.removeEventListener('beforeunload', warnBeforeLeave);
  }, [dirty]);

  useEffect(() => {
    let active = true;
    load().then((result) => {
      if (!active) return;
      setSaved(result);
      setDraft(result);
    }).catch(() => { if (active) setError('settingsLoadError'); });
    return () => { active = false; };
  }, []);

  if (!draft) return error ? <p role="alert">{t(error)}</p> : <p role="status">{t('loading')}</p>;

  const readOnly = demoMode || saved.readOnly;
  const general = section === 'general';
  const protectedSection = section === 'security' || section === 'registration';
  function change(key, value) {
    setDraft((current) => ({ ...current, [key]: value }));
    setInvalidField((current) => current === key ? '' : current);
    setNotice(false);
  }
  function validatePhone(event) {
    const phone = event.currentTarget.value.trim();
    const digits = phone.replace(/\D/g, '');
    const valid = !phone || (/^\+?[0-9](?:[0-9\s().-]*[0-9])?$/.test(phone) && digits.length >= 7 && digits.length <= 15);
    event.currentTarget.setCustomValidity(valid ? '' : t('invalidPhoneField'));
    change('phone', event.currentTarget.value);
  }

  async function pickLogo(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setNotice(false);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 2 * 1024 * 1024) {
      setInvalidField('logo');
      return;
    }
    setBusy(true);
    try {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      change('logo', data);
    } catch {
      setInvalidField('logo');
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setDraft(saved);
    setError('');
    setInvalidField('');
    setNotice(false);
    if (fileInput.current) fileInput.current.value = '';
    formRef.current?.reset();
  }

  async function save(event) {
    event.preventDefault();
    if (readOnly || busy || !dirty || invalidField) return;
    setBusy(true);
    setError('');
    setNotice(false);
    const form = event.currentTarget;
    const fields = new FormData(form);
    const payload = protectedSection ? {
      ...changes,
      password: fields.get('reauthPassword'),
    } : changes;
    try {
      const result = await call('system-settings', payload, undefined, 'PATCH');
      form.reset();
      setSaved(result);
      setDraft(result);
      onSettingsSaved(result);
      setNotice(true);
    } catch (failure) {
      const field = /^Invalid setting: (.+)$/.exec(failure.message)?.[1];
      if (editableKeys.includes(field)) setInvalidField(field);
      else setError(errorKey(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} className="system-settings-form" onSubmit={save}>
      {readOnly && <p className="context-note">{t('demoSettingsReadOnly')}</p>}
      {section === 'registration' && (
        <div className="context-note" role="status">
          <p>{t(saved.registration.enabled ? 'registrationOpen' : 'registrationClosed')}</p>
          <p>{t(saved.registration.requireApproval ? 'registrationApprovalOn' : 'registrationApprovalOff')}</p>
          {(saved.registration.registrationBlockedByEnvironment || saved.registration.approvalRequiredByEnvironment) && <p>{t('registrationEnvironmentOverride')}</p>}
        </div>
      )}
      <fieldset disabled={busy || readOnly}>
        {general && <div className="system-settings-logo">
          <span className="system-settings-preview">
            {draft.logo ? <img src={draft.logo} alt={t('companyLogo')} /> : <Icon name="branches" />}
          </span>
          <div>
            <label>
              {t('companyLogo')}
              <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" onChange={pickLogo} aria-invalid={invalidField === 'logo'} />
            </label>
            <small>{t('logoHelp')}</small>
            {draft.logo && <button type="button" onClick={() => change('logo', null)}>{t('removeLogo')}</button>}
          </div>
        </div>}
        <div className="form-grid">
          {general ? fields.map(([key, label, type, maxLength]) => (
            <label key={key} className={key === 'address' ? 'wide' : undefined}>
              {t(label)}
              {key === 'address' ? (
                <textarea dir="auto" rows={3} maxLength={maxLength} value={draft[key]} onChange={(event) => change(key, event.target.value)} aria-invalid={invalidField === key} />
              ) : (
                <input dir={key === 'phone' ? 'ltr' : type === 'text' ? 'auto' : 'ltr'} type={type} inputMode={key === 'phone' ? 'tel' : undefined} autoComplete={key === 'phone' ? 'tel' : key === 'email' ? 'email' : undefined} pattern={key === 'phone' ? '\\+?[0-9]([0-9 ().-]*[0-9])?' : undefined} maxLength={maxLength} value={draft[key]} required={key === 'systemName' || key === 'companyName'} onChange={key === 'phone' ? validatePhone : (event) => change(key, event.target.value)} aria-invalid={invalidField === key} />
              )}
            </label>
          )) : sectionFields.map(([key, label, options]) => (
            <label key={key}>
              {t(label)}
              {typeof options[0] === 'number' ? (
                <input type="number" min={options[0]} max={options[1]} step="1" required
                  value={draft[key]} onChange={(event) => change(key, event.target.value === '' ? '' : event.target.valueAsNumber)}
                  aria-invalid={invalidField === key} />
              ) : <select
                dir={key === 'timeZone' ? 'ltr' : undefined}
                disabled={(key === 'publicRegistrationEnabled' && saved.registration.registrationBlockedByEnvironment) ||
                  (key === 'registrationRequiresApproval' && saved.registration.approvalRequiredByEnvironment)}
                value={String(key === 'registrationRequiresApproval' ? (saved.registration.approvalRequiredByEnvironment || (draft[key] ?? saved.registration.requireApproval))
                  : key === 'publicRegistrationEnabled' && saved.registration.registrationBlockedByEnvironment ? false : draft[key])}
                onChange={(event) => change(key, options.find(([value]) => String(value) === event.target.value)[0])}
                aria-invalid={invalidField === key}
              >
                {options.map(([value, text]) => <option key={String(value)} value={String(value)}>{t(text)}</option>)}
              </select>}
            </label>
          ))}
        </div>
      </fieldset>
      {protectedSection && dirty && !readOnly && (
        <fieldset className="form-grid settings-reauth" disabled={busy}>
          <legend>{t('settingsReauthTitle')}</legend>
          <ReauthenticationFields t={t} />
        </fieldset>
      )}
      {invalidField && <p role="alert">{t(invalidField === 'logo' ? 'companyLogo' : sectionFields.find(([key]) => key === invalidField)[1])} — {t('invalidSettingValue')}</p>}
      {error && <p role="alert" className="error">{errorText({ key: error }, language)}</p>}
      {notice && <p role="status">{t('saved')}</p>}
      {!readOnly && (
        <div className="tools">
          <button type="submit" className="primary" disabled={busy || !dirty || Boolean(invalidField)}>{t('saveSettings')}</button>
          <button type="button" disabled={busy || (!dirty && !invalidField)} onClick={reset}>{t('resetSettings')}</button>
        </div>
      )}
    </form>
  );
}

function AppearanceSettings({ t, theme, setTheme, collapsed, setCollapsed }) {
  return <div className="system-settings-form"><div className="form-grid">
    <label>{t('themeSetting')}<select value={theme} onChange={(event) => setTheme(event.target.value)}>
      <option value="light">{t('lightTheme')}</option><option value="dark">{t('darkTheme')}</option><option value="system">{t('systemTheme')}</option>
    </select></label>
    <label>{t('sidebarSetting')}<select value={collapsed ? 'collapsed' : 'expanded'} onChange={(event) => setCollapsed(event.target.value === 'collapsed')}>
      <option value="expanded">{t('sidebarExpanded')}</option><option value="collapsed">{t('sidebarCollapsed')}</option>
    </select></label>
  </div><p className="context-note">{t('personalAppearanceHelp')}</p><p className="context-note">{t('brandingPreferencesHelp')}</p></div>;
}

function SystemInformation({ t, call, formatDateTime }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(false);
  const load = useEffectEvent(() => call('system-information'));
  useEffect(() => { let active = true; load().then((data) => { if (active) setInfo(data); }).catch(() => { if (active) setError(true); }); return () => { active = false; }; }, []);
  if (error) return <p role="alert">{t('systemInfoUnavailable')}</p>;
  if (!info) return <p role="status">{t('loading')}</p>;
  const rows = [
    ['applicationVersion', info.version], ['environmentType', t(info.environment)], ['backendHealth', t(info.backend)],
    ['databaseConnectivity', t(info.database)], ['lastSettingsUpdate', info.lastSettingsUpdate ? formatDateTime(info.lastSettingsUpdate) : t('notAvailable')],
    ['automaticScheduling', t(info.capabilities.automaticScheduling ? 'supported' : 'notSupported')],
    ['backupCapability', t(info.capabilities.databaseBackups ? 'supported' : 'disabledInDemo')],
    ['isolatedRestoreCapability', t(info.capabilities.isolatedRestore ? 'supported' : 'disabledInDemo')],
    ['rtlCapability', t(info.capabilities.rtlLanguages ? 'supported' : 'notSupported')],
  ];
  return <dl className="system-info-grid">{rows.map(([label, value]) => <div key={label}><dt>{t(label)}</dt><dd>{value}</dd></div>)}</dl>;
}

export default function SystemSettings({ t, format, language, section, onSelect, openPage, demoMode, call, onSettingsSaved, onDirtyChange, theme, setTheme, collapsed, setCollapsed, formatDateTime }) {
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  useEffect(() => onDirtyChange?.(hasUnsavedChanges), [hasUnsavedChanges, onDirtyChange]);
  const [label, icon] = categories[section];
  const editable = section === 'general' || Object.hasOwn(preferenceFields, section) || ['appearance', 'notification'].includes(section);
  const destination = section === 'approval'
    ? 'approval-settings'
    : section === 'backup' && !demoMode ? 'backups' : null;

  return (
    <div className="system-settings-layout">
      <div className="panel system-settings-nav" role="navigation" aria-label={t('settingsCategories')}>
        {Object.entries(categories).map(([id, [title, symbol]]) => (
          <button
            key={id}
            type="button"
            aria-current={section === id ? 'true' : undefined}
            aria-controls="system-settings-content"
            onClick={() => {
              if (id === section) return;
              if (hasUnsavedChanges && !window.confirm(t('unsavedSettingsWarning'))) return;
              setHasUnsavedChanges(false);
              onSelect(id);
            }}
          >
            <Icon name={symbol} size={18} />
            <span>{t(title)}</span>
          </button>
        ))}
      </div>
      <section className="panel system-settings-content" id="system-settings-content" aria-labelledby="system-settings-heading">
        <div className="system-settings-heading">
          <span className="system-settings-icon"><Icon name={icon} /></span>
          <h2 id="system-settings-heading">{t(label)}</h2>
          {!destination && !editable && section !== 'information' && <span className="system-settings-status">{t('unavailable')}</span>}
        </div>
        {section === 'notification' ? <NotificationCenter t={t} call={call} format={format} onDirtyChange={setHasUnsavedChanges} embedded /> : section === 'appearance' ? <AppearanceSettings t={t} theme={theme} setTheme={setTheme} collapsed={collapsed} setCollapsed={setCollapsed} /> : section === 'information' ? <SystemInformation t={t} call={call} formatDateTime={formatDateTime} /> : editable ? (
          <>
            {section === 'currency' && <p className="context-note">{t('displayCurrencyHelp')}</p>}
            {section === 'localization' && <p className="context-note">{t('defaultLanguageHelp')}</p>}
            {section === 'security' && <p className="context-note">{t('securitySettingsHelp')}</p>}
             {section === 'security' && <p className="context-note">{t('adminEmailOtpRequired')}</p>}
             <SettingsForm key={section} section={section} t={t} language={language} call={call} demoMode={demoMode} onSettingsSaved={(settings) => { setHasUnsavedChanges(false); onSettingsSaved(settings); }} onDirtyChange={setHasUnsavedChanges} />
            {section === 'security' && (
              <div className="tools settings-account-link">
                <button type="button" onClick={() => openPage('profile')}>{t('accountSecurityLink')}</button>
              </div>
            )}
            {section === 'registration' && (
              <div className="tools settings-account-link">
                <button type="button" onClick={() => openPage('approvals')}>{t('pendingAccountRegistrations')}</button>
              </div>
            )}
          </>
        ) : destination ? (
          <button type="button" className="primary" onClick={() => openPage(destination)}>
            {t(section === 'approval' ? 'approvalSettings' : 'databaseBackups')}
          </button>
        ) : (
          <p className="context-note">{section === 'backup' ? t('unavailable') : t('settingsUnavailableNote')}</p>
        )}
      </section>
    </div>
  );
}
