'use client';

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { translations } from '@/lib/translations';

const LanguageContext = createContext({
  language: 'fr',
  direction: 'ltr',
  setLanguage: () => {},
  toggleLanguage: () => {},
  t: (key) => translations.fr[key] || key,
});

export default function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState('fr');

  useEffect(() => {
    const saved = window.localStorage.getItem('gemi_language');
    if (saved === 'ar' || saved === 'fr') {
      setLanguageState(saved);
      return;
    }

    fetch('/api/organization-profile')
      .then((response) => response.json())
      .then((data) => setLanguageState(data?.organization?.language_code === 'ar' ? 'ar' : 'fr'))
      .catch(() => setLanguageState('fr'));
  }, []);

  useEffect(() => {
    const direction = language === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = language;
    document.documentElement.dir = direction;
    document.body.dir = direction;
  }, [language]);

  const value = useMemo(() => {
    const setLanguage = (nextLanguage) => {
      const normalized = nextLanguage === 'ar' ? 'ar' : 'fr';
      window.localStorage.setItem('gemi_language', normalized);
      setLanguageState(normalized);
    };
    return {
      language,
      direction: language === 'ar' ? 'rtl' : 'ltr',
      setLanguage,
      toggleLanguage: () => setLanguage(language === 'fr' ? 'ar' : 'fr'),
      t: (key, variables = {}) => {
        const template = translations[language]?.[key] || translations.fr[key] || key;
        return Object.entries(variables).reduce(
          (result, [name, value]) => result.replaceAll(`{${name}}`, String(value)),
          template,
        );
      },
    };
  }, [language]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}
