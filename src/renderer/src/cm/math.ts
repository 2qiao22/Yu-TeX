import { StateField, type EditorState, type Text } from '@codemirror/state'
import { showTooltip, EditorView, type Tooltip } from '@codemirror/view'
import katex from 'katex'
import { MATH_ENVS } from './latex'

export interface MathRange { from: number; to: number; inner: string; display: boolean }
const ENV_ALT = MATH_ENVS.join('|')

/** 文書中の数式範囲をすべて求める(コメント・verbatim は除外) */
export function findMath(text: string): MathRange[] {
  const out: MathRange[] = []
  const re = new RegExp(`\\\\begin\\{(verbatim\\*?|lstlisting|minted|comment)\\}|\\\\begin\\{((?:${ENV_ALT})\\*?)\\}|\\\\verb\\*?([^A-Za-z\\s*])|\\\\\\[|\\\\\\(|\\$\\$|\\$|%[^\\n]*|\\\\[\\s\\S]`, 'g')
  let m: RegExpExecArray | null
  const closeAt = (close: string, from: number, limitPara: boolean): number => {
    const stop = limitPara ? text.slice(from).search(/\n\s*\n/) : -1
    const end = stop < 0 ? text.length : from + stop
    for (let i = from; i < end; i++) {
      if (text.startsWith(close, i)) return i
      if (text[i] === '\\') i++
    }
    return -1
  }
  while ((m = re.exec(text))) {
    const t = m[0], from = m.index
    if (m[1]) {
      const e = text.indexOf(`\\end{${m[1]}}`, from)
      re.lastIndex = e < 0 ? text.length : e
    } else if (m[2]) {
      const close = `\\end{${m[2]}}`
      const e = text.indexOf(close, from)
      if (e < 0) continue
      out.push({ from, to: e + close.length, inner: text.slice(from, e + close.length), display: true })
      re.lastIndex = e + close.length
    } else if (m[3]) {
      const e = text.indexOf(m[3], from + t.length)
      if (e > 0) re.lastIndex = e + 1
    } else if (t === '\\[' || t === '\\(' || t === '$$' || t === '$') {
      const close = t === '\\[' ? '\\]' : t === '\\(' ? '\\)' : t
      const e = closeAt(close, from + t.length, true)
      if (e < 0) continue
      const to = e + close.length
      if (e > from + t.length) out.push({ from, to, inner: text.slice(from + t.length, e), display: t === '\\[' || t === '$$' })
      re.lastIndex = to
    }
  }
  return out
}

/** 対応する閉じ括弧の位置(open は '{' の位置)。無ければ -1 */
export function matchBrace(text: string, open: number, limit = 20000): number {
  let d = 0
  for (let i = open; i < text.length && i < open + limit; i++) {
    const c = text[i]
    if (c === '\\') i++
    else if (c === '{') d++
    else if (c === '}' && --d === 0) return i
  }
  return -1
}
/** 文書内の \newcommand を KaTeX のマクロに変換 */
export function macrosOf(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of text.matchAll(/\\(?:re)?newcommand\*?\s*\{?(\\[A-Za-z]+)\}?\s*(?:\[\d\])?\s*\{/g)) {
    const open = m.index + m[0].length - 1
    const e = matchBrace(text, open)
    if (e > 0) out[m[1]] = text.slice(open + 1, e)
  }
  for (const m of text.matchAll(/\\DeclareMathOperator(\*?)\s*\{(\\[A-Za-z]+)\}\s*\{([^}]*)\}/g)) out[m[2]] = `\\operatorname${m[1]}{${m[3]}}`
  return out
}
/** KaTeX が未対応の書き方を寄せる */
export function toKatex(src: string): string {
  return src
    .replace(/(^|[^\\])%.*$/gm, '$1')
    .replace(/\\label\{[^}]*\}/g, '')
    .replace(/\\(begin|end)\{(multline|eqnarray|flalign|dmath|empheq)(\*?)\}/g, (_a, b, n, s) => `\\${b}{${n === 'eqnarray' || n === 'flalign' ? 'align' : 'gather'}${s}}`)
    .replace(/\\(begin|end)\{(math|displaymath|subequations)\}/g, '')
    .replace(/\\(begin|end)\{(equation|align|gather|alignat)\}/g, '\\$1{$2*}') // 番号は実際と異なるため付けない
    .replace(/\\(nonumber|notag)\b/g, '\\notag ')
    .trim()
}
export function renderMath(el: HTMLElement, src: string, display: boolean, macros: Record<string, string>): boolean {
  try {
    katex.render(toKatex(src), el, { displayMode: display, throwOnError: true, strict: 'ignore', macros: { ...macros }, trust: false })
    return true
  } catch {
    return false
  }
}

let cache: { doc: Text; math: MathRange[]; macros: Record<string, string>; text: string } | null = null
export function analyzed(state: EditorState) {
  if (cache?.doc !== state.doc) {
    const text = state.doc.toString()
    cache = { doc: state.doc, math: findMath(text), macros: macrosOf(text), text }
  }
  return cache!
}

function tip(state: EditorState): Tooltip | null {
  const sel = state.selection.main
  if (!sel.empty) return null
  const a = analyzed(state)
  const r = a.math.find(r => sel.head > r.from && sel.head < r.to)
  if (!r || !r.inner.trim()) return null
  return {
    pos: r.from, above: true, strictSide: false, arrow: false,
    create: () => {
      const dom = document.createElement('div')
      dom.className = 'cm-math-tip'
      if (!renderMath(dom, r.inner, r.display, a.macros)) dom.style.display = 'none'
      return { dom }
    }
  }
}
export const mathPreview = StateField.define<Tooltip | null>({
  create: tip,
  update: (v, tr) => (tr.docChanged || tr.selection ? tip(tr.state) : v),
  provide: f => [showTooltip.from(f), EditorView.baseTheme({})]
})
