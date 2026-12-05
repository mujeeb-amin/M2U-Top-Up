const offlineMessages = {
  'ps-AF': {
    title: 'تاسو له انټرنېټ سره وصل نه یاست',
    message: 'افغان پاور د ثبتونو د کتلو او د راکړو ورکړو د تایید لپاره انټرنېټ ته اړتیا لري. بېرته وصل شئ او بیا هڅه وکړئ.',
    retry: 'بیا هڅه وکړئ',
  },
  'fa-AF': {
    title: 'شما به اینترنت وصل نیستید',
    message: 'افغان پاور برای نمایش ثبت‌ها و تأیید معاملات به اینترنت نیاز دارد. دوباره وصل شوید و تلاش کنید.',
    retry: 'دوباره تلاش کنید',
  },
};

try {
  const language = window.localStorage.getItem('m2u-topup.language');
  const theme = window.localStorage.getItem('m2u.theme');
  if (theme === 'dark') document.documentElement.classList.add('dark');

  const copy = Object.hasOwn(offlineMessages, language) && offlineMessages[language];
  if (copy) {
    document.documentElement.lang = language;
    document.documentElement.dir = 'rtl';
    for (const [key, value] of Object.entries(copy)) {
      document.getElementById(key).textContent = value;
    }
  }
} catch {
  // The English fallback works when browser preference storage is unavailable.
}
