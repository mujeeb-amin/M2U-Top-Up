import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { defaultLanguage, languageFor, messages } from './messages.js';

const LANGUAGE_STORAGE_KEY = 'm2u-topup.language';
const LanguageContext = createContext(null);

function readSavedLanguage() {
  try {
    return languageFor(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).code;
  } catch {
    return defaultLanguage;
  }
}

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(readSavedLanguage);

  const setLanguage = useCallback((nextLanguage) => {
    const code = languageFor(nextLanguage).code;
    setLanguageState(code);
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, code);
    } catch {
      // The current selection still works for this session if storage is unavailable.
    }
  }, []);

  useEffect(() => {
    const { code, direction } = languageFor(language);
    document.documentElement.lang = code;
    document.documentElement.dir = direction;
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, code);
    } catch {
      // The current selection still works for this session if storage is unavailable.
    }
  }, [language]);

  const value = useMemo(
    () => ({
      language,
      setLanguage,
      copy: messages[language] ?? messages[defaultLanguage],
    }),
    [language],
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context)
    throw new Error('useLanguage must be used within LanguageProvider.');
  return context;
}
