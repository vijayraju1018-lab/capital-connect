import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import en from '../i18n/locales/en';
import hi from '../i18n/locales/hi';
import te from '../i18n/locales/te';

export type Language = 'en' | 'te' | 'hi';
type PhraseKey = keyof typeof en;
type PhraseCatalog = Partial<Record<PhraseKey, string>>;

const catalogs: Record<Language, PhraseCatalog> = {
  en,
  te,
  hi,
};
const STORAGE_KEY = 'lbi_language';
const translatedText = new WeakMap<Text, { source: string; output: string }>();
const translatedAttributes = new WeakMap<Element, Map<string, { source: string; output: string }>>();

interface I18nContextValue {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function readLanguage(): Language {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'en' || stored === 'te' || stored === 'hi') return stored;
  } catch {
    // Storage may be unavailable in privacy modes.
  }
  return 'en';
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function englishSource(value: string): string | null {
  const normalized = normalizeText(value);
  if (Object.prototype.hasOwnProperty.call(en, normalized)) return normalized;

  for (const language of ['te', 'hi'] as const) {
    const match = Object.entries(catalogs[language]).find(
      ([, translation]) => normalizeText(translation) === normalized,
    );
    if (match) return match[0];
  }
  return null;
}

function localizeTextNode(node: Text, language: Language): void {
  const current = node.data;
  const previous = translatedText.get(node);
  const source = previous && current === previous.output ? previous.source : englishSource(current);
  if (!source) return;
  const leading = current.match(/^\s*/)?.[0] ?? '';
  const trailing = current.match(/\s*$/)?.[0] ?? '';
  const output = catalogs[language][source as PhraseKey] ?? source;
  const next = `${leading}${output}${trailing}`;

  translatedText.set(node, { source, output: next });
  if (current !== next) node.data = next;
}

function localizeAttribute(element: Element, attribute: string, language: Language): void {
  const current = element.getAttribute(attribute);
  if (current === null) return;
  let state = translatedAttributes.get(element);
  if (!state) {
    state = new Map();
    translatedAttributes.set(element, state);
  }
  const previous = state.get(attribute);
  const source = previous && current === previous.output ? previous.source : englishSource(current);
  if (!source) return;
  const output = catalogs[language][source as PhraseKey] ?? source;
  state.set(attribute, { source, output });
  if (current !== output) element.setAttribute(attribute, output);
}

function localizeDocument(language: Language): void {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (parent && !parent.closest('script, style, noscript')) {
      localizeTextNode(node as Text, language);
    }
  }

  localizeElement(document.body, language);
}

function localizeElement(element: Element, language: Language): void {
  for (const attribute of ['aria-label', 'placeholder', 'title', 'alt']) {
    localizeAttribute(element, attribute, language);
  }
}

function localizeAddedNode(node: Node, language: Language): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const textNode = node as Text;
    if (!textNode.parentElement?.closest('script, style, noscript')) {
      localizeTextNode(textNode, language);
    }
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;

  const element = node as Element;
  localizeElement(element, language);
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let textNode: Node | null;
  while ((textNode = walker.nextNode())) {
    if (!textNode.parentElement?.closest('script, style, noscript')) {
      localizeTextNode(textNode as Text, language);
    }
  }
  element.querySelectorAll('*').forEach((child) => localizeElement(child, language));
}

function handleMutations(records: MutationRecord[], language: Language): void {
  for (const record of records) {
    if (record.type === 'characterData') {
      localizeAddedNode(record.target, language);
    } else if (record.type === 'attributes' && record.target instanceof Element) {
      if (record.attributeName) localizeAttribute(record.target, record.attributeName, language);
    } else {
      record.addedNodes.forEach((node) => localizeAddedNode(node, language));
    }
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(readLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
    try {
      window.localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // Storage may be unavailable in privacy modes.
    }

    localizeDocument(language);
    const observer = new MutationObserver((records) => handleMutations(records, language));
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-label', 'placeholder', 'title', 'alt'],
    });
    return () => observer.disconnect();
  }, [language]);

  const value = useMemo<I18nContextValue>(
    () => ({
      language,
      setLanguage: setLanguageState,
      t: (key) => catalogs[language][key as PhraseKey] ?? catalogs.en[key as PhraseKey] ?? key,
    }),
    [language],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) {
    return {
      language: 'en',
      setLanguage: () => undefined,
      t: (key) => catalogs.en[key as PhraseKey] ?? key,
    };
  }
  return context;
}
