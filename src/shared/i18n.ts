/* 日本語の原文をキーとする多言語対応。
 * 言語を追加するには、LANGUAGES に 1 行と、en.ts と同じ形の辞書を加えるだけでよい。
 * 訳が無いキーは日本語のまま表示される。「@」以降は同じ原文を訳し分けるための目印で、画面には出ない。 */
import { en } from './en'

export type Lang = 'ja' | 'en'
export const LANGUAGES: { id: Lang; label: string; locale: string }[] = [
  { id: 'ja', label: '日本語', locale: 'ja-JP' },
  { id: 'en', label: 'English', locale: 'en-US' }
]
const DICT: Record<Lang, Record<string, string>> = { ja: {}, en }

export function translate(lang: Lang, key: string, args: unknown[]): string {
  const s = DICT[lang]?.[key] ?? key.replace(/@[a-z]+$/, '')
  return args.length ? s.replace(/\{(\d+)\}/g, (_m, i) => String(args[+i] ?? '')) : s
}
export const localeOf = (lang: Lang) => LANGUAGES.find(l => l.id === lang)?.locale ?? 'ja-JP'
