import React, { createContext, useContext } from 'react';
import { WorkspaceSettings } from '../types/settings';

export type UiLocale = 'zh-CN' | 'en-US';

export function resolveUiLocale(pref: WorkspaceSettings['replyLanguage'] | undefined): UiLocale {
  if (pref === 'en-US') return 'en-US';
  if (pref === 'zh-CN') return 'zh-CN';
  if (typeof navigator !== 'undefined' && !navigator.language.toLowerCase().startsWith('zh')) {
    return 'en-US';
  }
  return 'zh-CN';
}

interface I18nContextValue {
  locale: UiLocale;
  t: (zh: string, en: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh-CN',
  t: (zh) => zh,
});

export const I18nProvider: React.FC<{
  locale: UiLocale;
  children: React.ReactNode;
}> = ({ locale, children }) => {
  const value: I18nContextValue = {
    locale,
    t: (zh, en) => (locale === 'en-US' ? en : zh),
  };
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
