import { localeOf, translate, type Lang } from '../../shared/i18n'

/* 言語は読み込み時に一度だけ決まる。変更時は画面を再読み込みする(main.tsx) */
export const lang: Lang = typeof window !== 'undefined' && window.bridge ? window.bridge.lang : 'ja'
export const locale = localeOf(lang)
export const $t = (key: string, ...args: unknown[]) => translate(lang, key, args)
