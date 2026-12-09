import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { defaultLanguage, languageFor, messages } from './messages.js';
import { createDisplayFormat, defaultDisplayPreferences, selectDisplayPreferences } from './display-format.js';

const LANGUAGE_STORAGE_KEY = 'm2u-topup.language';
const LanguageContext = createContext(null);

function readSavedLanguage() {
  try {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return stored ? languageFor(stored).code : null;
  } catch {
    return null;
  }
}

export function LanguageProvider({ children }) {
  const [personalLanguage, setLanguageState] = useState(readSavedLanguage);
  const [preferences, setPreferences] = useState(null);
  const language = personalLanguage ?? preferences?.defaultLanguage ?? defaultLanguage;
  const format = useMemo(() => createDisplayFormat(language, preferences ?? defaultDisplayPreferences), [language, preferences]);
  const applyDisplayPreferences = useCallback((settings) => {
    setPreferences(selectDisplayPreferences(settings));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const base = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';
    fetch(`${base}/display-preferences`, { cache: 'no-store', signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((settings) => {
        if (settings && !controller.signal.aborted)
          setPreferences((current) => current ?? selectDisplayPreferences(settings));
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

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
  }, [language]);

  const value = useMemo(
    () => ({
      language,
      setLanguage,
      format,
      applyDisplayPreferences,
      copy: messages[language] ?? messages[defaultLanguage],
    }),
    [language, format, applyDisplayPreferences, setLanguage],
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
