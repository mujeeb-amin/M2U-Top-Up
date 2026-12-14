const messages = {
  en: {
    errorRequired: 'Complete all required fields and try again.', errorInvalid: 'Check the highlighted values and try again.',
    errorDuplicate: 'A record with this value already exists. Choose a different value.', errorInsufficient: 'There are not enough funds or available units to complete this operation.',
    errorAuthentication: 'Your sign-in details are incorrect. Check them and try again.', errorExpired: 'Your session has expired. Sign in again to continue.',
    errorForbidden: 'You do not have permission to perform this action.', errorNotFound: 'This record or page is no longer available. Refresh and try again.',
    errorTooLarge: 'This file or request is too large. Choose a smaller file or reduce the request.', errorRateLimit: 'Too many attempts. Wait a moment, then try again.',
    errorUnavailable: 'The service or database is temporarily unavailable. Try again later.', errorServer: 'Something went wrong on the server. Try again later.',
    errorNetwork: 'Unable to reach the service. Check your connection and try again.', errorUnexpected: 'The service returned an unexpected response. Refresh and try again.',
    errorOtp: 'The verification code is invalid or has expired. Request a new code and try again.', errorReauthentication: 'The current password is incorrect. Check it and try again.',
    errorDefault: 'The operation could not be completed. Check your entries and try again.',
  },
  'ps-AF': {
    errorRequired: 'ټولې اړینې خانې ډکې کړئ او بیا هڅه وکړئ.', errorInvalid: 'نښه شوي ارزښتونه وګورئ او بیا هڅه وکړئ.',
    errorDuplicate: 'په دې ارزښت یو ریکارډ شته. بل ارزښت وټاکئ.', errorInsufficient: 'د دې کار لپاره کافي پیسې یا موجود توکي نشته.',
    errorAuthentication: 'د ننوتلو معلومات ناسم دي. وګورئ او بیا هڅه وکړئ.', errorExpired: 'ستاسو ناسته پای ته رسېدلې. د دوام لپاره بیا ننوځئ.',
    errorForbidden: 'تاسو د دې کار د ترسره کولو اجازه نه لرئ.', errorNotFound: 'دا ریکارډ یا پاڼه نور شتون نه لري. تازه یې کړئ.',
    errorTooLarge: 'دا فایل یا غوښتنه ډېره لویه ده. کوچنی فایل وټاکئ یا غوښتنه کمه کړئ.', errorRateLimit: 'هڅې ډېرې شوې دي. لږ انتظار وکړئ او بیا هڅه وکړئ.',
    errorUnavailable: 'خدمت یا ډیټابېس لنډمهاله شتون نه لري. وروسته بیا هڅه وکړئ.', errorServer: 'په سرور کې ستونزه رامنځته شوه. وروسته بیا هڅه وکړئ.',
    errorNetwork: 'خدمت ته اړیکه نه نیول کېږي. خپله اړیکه وګورئ او بیا هڅه وکړئ.', errorUnexpected: 'خدمت نااټکل شوی ځواب ورکړ. پاڼه تازه او بیا هڅه وکړئ.',
    errorOtp: 'د تایید کوډ ناسم یا پای ته رسېدلی. نوی کوډ وغواړئ او بیا هڅه وکړئ.', errorReauthentication: 'اوسنی پاسورډ ناسم دی. وګورئ او بیا هڅه وکړئ.',
    errorDefault: 'کار بشپړ نه شو. معلومات وګورئ او بیا هڅه وکړئ.',
  },
  'fa-AF': {
    errorRequired: 'همهٔ خانه‌های الزامی را تکمیل کنید و دوباره تلاش کنید.', errorInvalid: 'مقادیر مشخص‌شده را بررسی کنید و دوباره تلاش کنید.',
    errorDuplicate: 'رکوردی با این مقدار موجود است. مقدار دیگری انتخاب کنید.', errorInsufficient: 'برای تکمیل این عملیات موجودی یا پول کافی نیست.',
    errorAuthentication: 'اطلاعات ورود نادرست است. آن را بررسی کنید و دوباره تلاش کنید.', errorExpired: 'نشست شما پایان یافته است. برای ادامه دوباره وارد شوید.',
    errorForbidden: 'اجازهٔ انجام این کار را ندارید.', errorNotFound: 'این رکورد یا صفحه دیگر در دسترس نیست. صفحه را تازه کنید.',
    errorTooLarge: 'این فایل یا درخواست بسیار بزرگ است. فایل کوچک‌تری انتخاب کنید یا درخواست را کاهش دهید.', errorRateLimit: 'تعداد تلاش‌ها زیاد است. کمی صبر کنید و دوباره تلاش کنید.',
    errorUnavailable: 'سرویس یا پایگاه داده موقتاً در دسترس نیست. بعداً دوباره تلاش کنید.', errorServer: 'در سرور مشکلی رخ داد. بعداً دوباره تلاش کنید.',
    errorNetwork: 'اتصال به سرویس ممکن نیست. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.', errorUnexpected: 'سرویس پاسخ غیرمنتظره داد. صفحه را تازه کنید و دوباره تلاش کنید.',
    errorOtp: 'کد تأیید نادرست یا منقضی شده است. کد تازه بخواهید و دوباره تلاش کنید.', errorReauthentication: 'رمز عبور فعلی نادرست است. آن را بررسی کنید و دوباره تلاش کنید.',
    errorDefault: 'عملیات تکمیل نشد. اطلاعات را بررسی کنید و دوباره تلاش کنید.',
  },
};

const safeMessage = (raw, status) => {
  const value = String(raw ?? '').toLowerCase();
  if (/offline|failed to fetch|network unavailable/.test(value)) return 'errorNetwork';
  if (/reauthentication failed/.test(value)) return 'errorReauthentication';
  if (/database unavailable|service temporarily unavailable/.test(value)) return 'errorUnavailable';
  if (/otp|verification code|challenge/.test(value)) return 'errorOtp';
  if (/session expired|token expired/.test(value)) return 'errorExpired';
  if (/authentication required|session.*expired|invalid.*session/.test(value)) return 'errorExpired';
  if (/incorrect password|invalid credentials|invalid password/.test(value)) return 'errorAuthentication';
  if (/forbidden|permission|not authorized/.test(value)) return 'errorForbidden';
  if (/internal server error|server error/.test(value)) return 'errorServer';
  if (/too many requests|rate limit|too many attempts/.test(value)) return 'errorRateLimit';
  if (/not found/.test(value)) return 'errorNotFound';
  if (/request is too large|payload too large/.test(value)) return 'errorTooLarge';
  if (/invalid request|invalid json body|invalid request data/.test(value)) return 'errorInvalid';
  if (/conflicts with the current record state|concurrent update/.test(value)) return 'errorDefault';
  if (/insufficient|not enough|balance|stock/.test(value)) return 'errorInsufficient';
  if (/already exists|unique|duplicate/.test(value)) return 'errorDuplicate';
  if (/insufficient cash|attributed cash|credit limit|insufficient funds|insufficient inventory/.test(value)) return 'errorInsufficient';
  if (/required/.test(value)) return 'errorRequired';
  if (/invalid|must be|does not match/.test(value)) return 'errorInvalid';
  if (status === 400 || status === 422) return 'errorInvalid';
  if (status === 401) return 'errorAuthentication';
  if (status === 403) return 'errorForbidden';
  if (status === 404) return 'errorNotFound';
  if (status === 409) return 'errorDefault';
  if (status === 413) return 'errorTooLarge';
  if (status === 429) return 'errorRateLimit';
  if (status === 503) return 'errorUnavailable';
  if (status >= 500) return 'errorServer';
  return 'errorDefault';
};

export function errorText(error, language = 'en') {
  const key = error?.key ?? (error?.code === 'DATABASE_UNAVAILABLE' ? 'errorUnavailable' : error?.code === 'DUPLICATE_RECORD' ? 'errorDuplicate' : safeMessage(error?.message, error?.status));
  return messages[language]?.[key] ?? messages.en[key] ?? messages.en.errorDefault;
}

export function errorKey(error) {
  return error?.key ?? (error?.code === 'DATABASE_UNAVAILABLE' ? 'errorUnavailable' : error?.code === 'DUPLICATE_RECORD' ? 'errorDuplicate' : safeMessage(error?.message, error?.status));
}
