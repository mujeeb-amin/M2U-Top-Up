export const defaultDisplayPreferences = {
  defaultLanguage: 'en',
  timeZone: 'Asia/Kabul',
  dateFormat: 'locale',
  hourCycle: '24',
  numberFormat: 'latin',
  displayCurrency: 'AFN',
  currencyDisplay: 'code',
  decimalFormat: 'fixed',
  thousandsSeparator: true,
};

export function selectDisplayPreferences(settings) {
  return Object.fromEntries(Object.entries(defaultDisplayPreferences)
    .map(([key, fallback]) => [key, settings[key] ?? fallback]));
}

const datePatterns = { ymd: ['year', 'month', 'day'], dmy: ['day', 'month', 'year'], mdy: ['month', 'day', 'year'] };

export function decimalFromMinorUnits(value) {
  const minor = BigInt(value);
  const positive = minor < 0n ? -minor : minor;
  return `${minor < 0n ? '-' : ''}${positive / 100n}.${String(positive % 100n).padStart(2, '0')}`;
}

export function createDisplayFormat(language, preferences = {}) {
  const settings = selectDisplayPreferences(preferences);
  const locale = settings.numberFormat === 'latin' ? 'en-US' : language;
  const numberingSystem = settings.numberFormat === 'latin' ? 'latn' : undefined;
  const numeric = { useGrouping: settings.thousandsSeparator };
  const numbers = new Intl.NumberFormat(locale, numeric);
  const percent = new Intl.NumberFormat(locale, { ...numeric, style: 'percent', maximumFractionDigits: 1 });
  const moneyOptions = {
    ...numeric,
    minimumFractionDigits: settings.decimalFormat === 'fixed' ? 2 : 0,
    maximumFractionDigits: 2,
  };
  const money = new Intl.NumberFormat(locale, moneyOptions);
  const dateFormatters = new Map();
  const currencyLabels = new Map();
  const dateOptions = settings.dateFormat === 'locale' ? { dateStyle: 'medium' }
    : { calendar: 'gregory', year: 'numeric', month: '2-digit', day: '2-digit' };
  const clock = new Intl.DateTimeFormat(language, {
    timeZone: settings.timeZone, numberingSystem, hour: '2-digit', minute: '2-digit',
    hourCycle: settings.hourCycle === '12' ? 'h12' : 'h23',
  });

  function date(value) {
    if (!value) return '—';
    const dayOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
    const instant = new Date(value);
    if (Number.isNaN(+instant)) return '—';
    const timeZone = dayOnly ? 'UTC' : settings.timeZone;
    if (!dateFormatters.has(timeZone)) dateFormatters.set(timeZone,
      new Intl.DateTimeFormat(language, { ...dateOptions, timeZone, numberingSystem }));
    const formatter = dateFormatters.get(timeZone);
    if (settings.dateFormat === 'locale') return formatter.format(instant);
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(({ type, value }) => [type, value]));
    return datePatterns[settings.dateFormat].map((part) => parts[part]).join(settings.dateFormat === 'ymd' ? '-' : '/');
  }

  function time(value) {
    return value && !Number.isNaN(+new Date(value)) ? clock.format(new Date(value)) : '—';
  }

  function currencyLabel(currency) {
    if (settings.currencyDisplay !== 'symbol' || !['AFN', 'USD'].includes(currency)) return currency;
    if (!currencyLabels.has(currency)) {
      const parts = new Intl.NumberFormat(currency === 'AFN' ? 'fa-AF' : 'en-US', {
        style: 'currency', currency, currencyDisplay: 'narrowSymbol',
      }).formatToParts(0);
      currencyLabels.set(currency, parts.find((part) => part.type === 'currency')?.value ?? currency);
    }
    return currencyLabels.get(currency);
  }

  function amount(value) {
    return value == null ? '—' : money.format(decimalFromMinorUnits(value));
  }

  return {
    date,
    time,
    dateTime: (value) => value && !Number.isNaN(+new Date(value)) ? `${date(value)} · ${time(value)}` : '—',
    number: (value) => value == null ? '—' : numbers.format(value),
    percent: (value) => percent.format(value),
    amount,
    currencyLabel,
    currency: (value, code) => value == null ? '—' : `${amount(value)} ${currencyLabel(code)}`,
    currencyOrder: settings.displayCurrency === 'USD' ? ['USD', 'AFN'] : ['AFN', 'USD'],
  };
}
