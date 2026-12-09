import assert from 'node:assert/strict';
import test from 'node:test';
import { createDisplayFormat, decimalFromMinorUnits } from '../frontend/src/i18n/display-format.js';

test('uses configured dates and times while preserving date-only values', () => {
  const instant = '2026-12-08T20:00:00Z';
  const kabul = createDisplayFormat('en', { dateFormat: 'ymd' });
  assert.equal(kabul.dateTime(instant), '2026-12-09 · 00:30');
  const utc = createDisplayFormat('en', { timeZone: 'UTC', dateFormat: 'dmy', hourCycle: '12' });
  assert.equal(utc.dateTime(instant).replace(/\s+/g, ' '), '08/12/2026 · 08:00 PM');
  const newYork = createDisplayFormat('en', { timeZone: 'America/New_York', dateFormat: 'mdy' });
  assert.equal(newYork.date('2026-12-08'), '12/08/2026');
  assert.equal(newYork.date('2026-12-08T00:00:00Z'), '12/07/2026');
  assert.equal(newYork.date('invalid'), '—');
});

test('formats exact minor units, grouping, decimals and currency labels without conversion', () => {
  const standard = createDisplayFormat('en');
  assert.equal(standard.amount('900719925474099323'), '9,007,199,254,740,993.23');
  assert.equal(standard.currency(-10n, 'AFN'), '-0.10 AFN');
  assert.deepEqual(standard.currencyOrder, ['AFN', 'USD']);
  const custom = createDisplayFormat('en', {
    thousandsSeparator: false, decimalFormat: 'trim', currencyDisplay: 'symbol', displayCurrency: 'USD',
  });
  assert.deepEqual(custom.currencyOrder, ['USD', 'AFN']);
  assert.equal(custom.currency(123450n, 'USD'), '1234.5 $');
  assert.match(custom.currency(123400n, 'AFN'), /^1234 \S+/u);
  assert.equal(custom.number(1234), '1234');
  assert.equal(decimalFromMinorUnits(123450n), '1234.50');
});

test('uses the effective interface language for localized numbers', () => {
  for (const language of ['en', 'ps-AF', 'fa-AF']) {
    const format = createDisplayFormat(language, { numberFormat: 'locale' });
    assert.equal(format.number(1234), new Intl.NumberFormat(language).format(1234));
    assert.equal(format.amount(123456n), new Intl.NumberFormat(language, {
      minimumFractionDigits: 2, maximumFractionDigits: 2,
    }).format(1234.56));
  }
});
