export const languages = [
  { code: 'en', name: 'English', direction: 'ltr' },
  { code: 'ps-AF', name: 'پښتو', direction: 'rtl' },
  { code: 'fa-AF', name: 'دری', direction: 'rtl' },
];

const cp1252Bytes = new Map([
  ['€',0x80],['‚',0x82],['ƒ',0x83],['„',0x84],['…',0x85],['†',0x86],['‡',0x87],['ˆ',0x88],['‰',0x89],['Š',0x8a],['‹',0x8b],['Œ',0x8c],['Ž',0x8e],['‘',0x91],['’',0x92],['“',0x93],['”',0x94],['•',0x95],['–',0x96],['—',0x97],['˜',0x98],['™',0x99],['š',0x9a],['›',0x9b],['œ',0x9c],['ž',0x9e],['Ÿ',0x9f],
]);
const mojibakeMarker = /(?:Ã|Â|Ø|Ù|Ú|Û|â€|ƒ)/g;

export function repairMojibake(value) {
  if (typeof value !== 'string' || !mojibakeMarker.test(value)) {
    mojibakeMarker.lastIndex = 0;
    return value;
  }
  mojibakeMarker.lastIndex = 0;
  try {
    const bytes = [];
    for (const character of value) {
      const code = character.codePointAt(0);
      if (code <= 0xff) bytes.push(code);
      else if (cp1252Bytes.has(character)) bytes.push(cp1252Bytes.get(character));
      else return value;
    }
    const repaired = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
    const remaining = (repaired.match(mojibakeMarker) ?? []).length;
    const original = (value.match(mojibakeMarker) ?? []).length;
    return remaining < original ? repaired : value;
  } catch {
    return value;
  } finally {
    mojibakeMarker.lastIndex = 0;
  }
}

export const defaultLanguage = 'en';

export const languageFor = (locale) =>
  languages.find((language) => language.code === locale) ?? languages[0];

export const directionFor = (locale) => languageFor(locale).direction;

export const messages = {
  en: {
    title: 'M2U & Top-Up',
    description: 'A clean foundation for a dependable management system.',
    apiLabel: 'API status',
    connected: 'Connected',
    checking: 'Checking…',
    unavailable: 'Unavailable',
    financialNote:
      'Financial records are served by the API. Browser storage is for editable drafts only.',
  },
  'fa-AF': {
    title: 'مدیریت ام‌تو‌یو و تاپ‌آپ',
    description: 'زیرساختی ساده و قابل اعتماد برای سیستم مدیریت.',
    apiLabel: 'وضعیت API',
    connected: 'متصل',
    checking: 'در حال بررسی…',
    unavailable: 'در دسترس نیست',
    financialNote:
      'اطلاعات مالی از API دریافت می‌شود. ذخیره‌سازی مرورگر فقط برای پیش‌نویس‌ها است.',
  },
  'ps-AF': {
    title: 'د M2U او ټاپ‌اپ مدیریت',
    description: 'د یوه باوري مدیریتي سیستم لپاره ساده بنسټ.',
    apiLabel: 'د API حالت',
    connected: 'وصل دی',
    checking: 'کتل کېږي…',
    unavailable: 'شتون نه لري',
    financialNote:
      'مالي معلومات له API څخه ترلاسه کېږي. د براوزر زېرمه یوازې د مسودو لپاره ده.',
  },
};
