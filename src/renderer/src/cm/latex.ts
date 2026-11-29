import { StreamLanguage, foldService, HighlightStyle, syntaxHighlighting, type StringStream } from '@codemirror/language'
import type { Extension, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { Tag } from '@lezer/highlight'
import { $t } from '../i18n'

/* ---- 字句解析(色分け) ---- */
export const T = {
  cmd: Tag.define(), env: Tag.define(), math: Tag.define(), mathCmd: Tag.define(), comment: Tag.define(),
  ref: Tag.define(), brace: Tag.define(), num: Tag.define(), opt: Tag.define(), heading: Tag.define()
}
export const MATH_ENVS = ['equation', 'align', 'gather', 'multline', 'eqnarray', 'alignat', 'flalign', 'math', 'displaymath', 'dmath', 'IEEEeqnarray', 'empheq', 'subequations']
const isMathEnv = (n: string) => MATH_ENVS.includes(n.replace(/\*$/, ''))
const VERB_ENVS = new Set(['verbatim', 'verbatim*', 'lstlisting', 'minted', 'Verbatim', 'comment'])
const REF_CMD = /^\\(?:[A-Za-z]*ref|[A-Za-z]*cite[A-Za-z]*|label|nocite|input|include|includegraphics|usepackage|documentclass|bibliography|bibliographystyle|addbibresource|url|href|includepdf|subfile|RequirePackage)\*?$/
const HEAD_CMD = /^\\(?:part|chapter|(?:sub)*section|(?:sub)?paragraph|title)\*?$/

interface S { math: string; verb: string; next: '' | 'env-begin' | 'env-end' | 'ref' | 'head'; inArg: '' | 'ref' | 'env-begin' | 'env-end' | 'opt'; head: number }

function token(s: StringStream, st: S): string | null {
  if (st.verb) {
    const end = s.string.indexOf(`\\end{${st.verb}}`, s.pos)
    if (end < 0) { s.skipToEnd(); return 'opt' }
    if (end > s.pos) { s.pos = end; return 'opt' }
    st.verb = ''
  }
  if (st.inArg === 'env-begin' || st.inArg === 'env-end') {
    const m = s.match(/^[^}\s]+/) as RegExpMatchArray | null
    if (m) {
      const name = m[0]
      if (st.inArg === 'env-begin') {
        if (VERB_ENVS.has(name)) st.verb = name
        else if (isMathEnv(name)) st.math = name
      } else if (st.math === name) st.math = ''
      st.inArg = ''
      return 'env'
    }
    st.inArg = ''
  }
  if (st.inArg === 'ref') {
    if (s.eat('}')) { st.inArg = ''; return 'brace' }
    if (s.match(/^[^}%]+/)) return 'ref'
    st.inArg = ''
  }
  if (s.eatSpace()) return null
  const c = s.peek()!
  if (st.next) {
    if (c === '{') {
      s.next()
      if (st.next === 'head') st.head = 1
      else st.inArg = st.next
      st.next = ''
      return 'brace'
    }
    if (c === '[') { s.match(/^\[[^\]]*\]?/); return 'opt' }
    if (c !== '*') st.next = ''
  }
  if (c === '%') { s.skipToEnd(); return 'comment' }
  if (c === '\\') {
    if (s.match(/^\\verb\*?([^A-Za-z\s*]).*?\1/)) return 'opt'
    const m = s.match(/^\\(?:[A-Za-z@]+\*?|[぀-ヿ一-鿿]+|.)?/) as RegExpMatchArray | null
    const cmd = m?.[0] ?? (s.next(), '')
    if (cmd === '\\[') { st.math = '\\]'; return 'mathCmd' }
    if (cmd === '\\(') { st.math = '\\)'; return 'mathCmd' }
    if ((cmd === '\\]' || cmd === '\\)') && st.math === cmd) { st.math = ''; return 'mathCmd' }
    if (cmd === '\\begin') st.next = 'env-begin'
    else if (cmd === '\\end') st.next = 'env-end'
    else if (REF_CMD.test(cmd)) st.next = 'ref'
    else if (HEAD_CMD.test(cmd)) st.next = 'head'
    return st.math ? 'mathCmd' : 'cmd'
  }
  if (c === '$') {
    const d = s.match('$$') ? '$$' : (s.next(), '$')
    if (st.math === d) st.math = ''
    else if (!st.math) st.math = d
    return 'mathCmd'
  }
  if (c === '{' || c === '}') {
    s.next()
    if (st.head) { st.head += c === '{' ? 1 : -1 }
    return 'brace'
  }
  if (c === '[' || c === ']' || c === '&' || c === '~') { s.next(); return st.math ? 'math' : 'brace' }
  if (st.math) { if (!s.match(/^[^\\$%{}\s&~[\]]+/)) s.next(); return 'math' }
  if (s.match(/^\d+(\.\d+)?(pt|cm|mm|em|ex|in|zw|zh|bp)?(?![A-Za-z])/)) return st.head ? 'heading' : 'num'
  if (!s.match(/^[^\\$%{}\s&~[\]\d]+/)) s.next()
  return st.head ? 'heading' : null
}

export const latexLanguage = StreamLanguage.define<S>({
  name: 'latex',
  startState: () => ({ math: '', verb: '', next: '', inArg: '', head: 0 }),
  copyState: s => ({ ...s }),
  blankLine: st => { if (st.math === '$') st.math = ''; st.head = 0; st.next = ''; st.inArg = '' },
  token,
  tokenTable: T,
  languageData: { commentTokens: { line: '%' }, closeBrackets: { brackets: ['(', '[', '{', '$'] }, wordChars: '@' }
})
export const bibLanguage = StreamLanguage.define<{ key: boolean; depth: number }>({
  name: 'bibtex',
  startState: () => ({ key: false, depth: 0 }),
  token(s, st) {
    if (s.eatSpace()) return null
    if (st.depth === 0 && s.match(/^@\w+/)) { st.key = true; return 'cmd' }
    if (s.match(/^%.*/)) return 'comment'
    const c = s.peek()
    if (c === '{' || c === '}' || c === '(' || c === ')') {
      s.next()
      st.depth = Math.max(0, st.depth + (c === '{' ? 1 : c === '}' ? -1 : 0))
      return 'brace'
    }
    if (st.key && s.match(/^[^,\s}]+/)) { st.key = false; return 'ref' }
    if (st.depth === 1 && s.match(/^[\w-]+(?=\s*=)/)) return 'env'
    if (s.match(/^\\[A-Za-z]+/)) return 'cmd'
    if (s.match(/^\d+/)) return 'num'
    if (!s.match(/^[^\s{}\\\d,=]+/)) s.next()
    return st.depth > 1 ? 'math' : null
  },
  tokenTable: T,
  languageData: { commentTokens: { line: '%' } }
})

/* ---- 折りたたみ ---- */
export const SECTION_LEVEL: Record<string, number> = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5, subparagraph: 6, frametitle: 7 }
const SEC_RE = /^\s*\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?\s*[[{]/
function fold(state: EditorState, from: number): { from: number; to: number } | null {
  const line = state.doc.lineAt(from)
  const sec = SEC_RE.exec(line.text)
  if (sec) {
    const lv = SECTION_LEVEL[sec[1]]
    let end = line.number
    for (let n = line.number + 1; n <= state.doc.lines; n++) {
      const t = state.doc.line(n).text
      const m = SEC_RE.exec(t)
      if ((m && SECTION_LEVEL[m[1]] <= lv) || /^\s*\\end\{document\}/.test(t)) break
      if (t.trim()) end = n
    }
    return end > line.number ? { from: line.to, to: state.doc.line(end).to } : null
  }
  const b = /^\s*\\begin\{([^}]+)\}/.exec(line.text)
  if (b) {
    let depth = 0
    for (let n = line.number; n <= state.doc.lines; n++) {
      const t = state.doc.line(n).text
      depth += t.split(`\\begin{${b[1]}}`).length - t.split(`\\end{${b[1]}}`).length
      if (depth <= 0) return n > line.number ? { from: line.to, to: state.doc.line(n).from + t.lastIndexOf(`\\end{${b[1]}}`) } : null
    }
  }
  return null
}
export const latexFold = foldService.of((s, from) => fold(s, from))

/* ---- アウトライン ---- */
export interface OutlineItem { level: number; title: string; line: number; children: OutlineItem[] }
export function outline(text: string): OutlineItem[] {
  const root: OutlineItem[] = []
  const stack: OutlineItem[] = []
  text.split('\n').forEach((raw, i) => {
    const l = raw.replace(/(^|[^\\])%.*$/, '$1')
    const m = /\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph|frametitle)\*?\s*(?:\[([^\]]*)\])?\{/.exec(l) ?? /\\begin\{(frame)\}(?:<[^>]*>)?(?:\[[^\]]*\])?\{/.exec(l)
    if (!m) return
    let d = 1, j = m.index + m[0].length
    const st = j
    while (j < l.length && d) { if (l[j] === '\\') j++; else if (l[j] === '{') d++; else if (l[j] === '}') d--; j++ }
    const title = (m[2] ?? l.slice(st, d ? l.length : j - 1)).replace(/\\label\{[^}]*\}/g, '').replace(/\\(?:text\w\w|emph|texorpdfstring)\{([^}]*)\}/g, '$1').replace(/~/g, ' ').trim()
    const item: OutlineItem = { level: SECTION_LEVEL[m[1]] ?? 7, title: title || $t('(無題)'), line: i + 1, children: [] }
    while (stack.length && stack.at(-1)!.level >= item.level) stack.pop()
    ;(stack.at(-1)?.children ?? root).push(item)
    stack.push(item)
  })
  return root
}

/* ---- 配色テーマ ---- */
interface C { label: string; dark?: boolean; bg: string; fg: string; gutter: string; line: string; active: string; sel: string; cmd: string; env: string; math: string; comment: string; ref: string; num: string; brace: string }
export const THEMES: Record<string, C> = {
  light: { label: $t('ライト (TextMate)'), bg: '#ffffff', fg: '#1b1b1b', gutter: '#f4f5f6', line: '#8d96a5', active: '#0000000c', sel: '#b5d5ff', cmd: '#0000e0', env: '#7a3e9d', math: '#0b7a4b', comment: '#5f826b', ref: '#a31515', num: '#1750c4', brace: '#5d6879' },
  eclipse: { label: 'Eclipse', bg: '#ffffff', fg: '#000000', gutter: '#ebebeb', line: '#888888', active: '#e8f2fe', sel: '#b5d5ff', cmd: '#7f0055', env: '#3f7f7f', math: '#2a00ff', comment: '#3f7f5f', ref: '#2a00ff', num: '#116644', brace: '#555555' },
  github: { label: 'GitHub', bg: '#ffffff', fg: '#24292f', gutter: '#ffffff', line: '#8c959f', active: '#f6f8fa', sel: '#b6e3ff', cmd: '#cf222e', env: '#8250df', math: '#0550ae', comment: '#6e7781', ref: '#0a3069', num: '#0550ae', brace: '#57606a' },
  solarized_light: { label: 'Solarized Light', bg: '#fdf6e3', fg: '#586e75', gutter: '#eee8d5', line: '#93a1a1', active: '#eee8d588', sel: '#d9d2bd', cmd: '#268bd2', env: '#6c71c4', math: '#2aa198', comment: '#93a1a1', ref: '#cb4b16', num: '#d33682', brace: '#859900' },
  dark: { label: $t('ダーク'), dark: true, bg: '#1e2530', fg: '#e7e9ee', gutter: '#1b222c', line: '#677283', active: '#ffffff0a', sel: '#35506f', cmd: '#7cc4ff', env: '#d5a6ff', math: '#8fd9a8', comment: '#7f8ea3', ref: '#ffb38a', num: '#f0c674', brace: '#afb5c0' },
  monokai: { label: 'Monokai', dark: true, bg: '#272822', fg: '#f8f8f2', gutter: '#2f3129', line: '#8f908a', active: '#3e3d32', sel: '#49483e', cmd: '#f92672', env: '#a6e22e', math: '#66d9ef', comment: '#75715e', ref: '#e6db74', num: '#ae81ff', brace: '#cfcfc2' },
  dracula: { label: 'Dracula', dark: true, bg: '#282a36', fg: '#f8f8f2', gutter: '#282a36', line: '#6272a4', active: '#44475a55', sel: '#44475a', cmd: '#ff79c6', env: '#8be9fd', math: '#50fa7b', comment: '#6272a4', ref: '#f1fa8c', num: '#bd93f9', brace: '#f8f8f2' },
  solarized_dark: { label: 'Solarized Dark', dark: true, bg: '#002b36', fg: '#93a1a1', gutter: '#01313f', line: '#586e75', active: '#073642', sel: '#0a4a5c', cmd: '#268bd2', env: '#6c71c4', math: '#2aa198', comment: '#586e75', ref: '#cb4b16', num: '#d33682', brace: '#859900' },
  nord: { label: 'Nord', dark: true, bg: '#2e3440', fg: '#d8dee9', gutter: '#2e3440', line: '#616e88', active: '#3b4252', sel: '#434c5e', cmd: '#81a1c1', env: '#8fbcbb', math: '#a3be8c', comment: '#616e88', ref: '#ebcb8b', num: '#b48ead', brace: '#88c0d0' },
  cobalt: { label: 'Cobalt', dark: true, bg: '#002240', fg: '#ffffff', gutter: '#011e3a', line: '#808cab', active: '#00000059', sel: '#274667', cmd: '#ff9d00', env: '#ffee80', math: '#3ad900', comment: '#0088ff', ref: '#80ffbb', num: '#ff628c', brace: '#e1efff' }
}
export function themeExt(name: string): Extension {
  const c = THEMES[name] ?? THEMES.light
  return [
    EditorView.theme({
      '&': { backgroundColor: c.bg, color: c.fg },
      '.cm-content': { caretColor: c.fg },
      '.cm-cursor, .cm-dropCursor': { borderLeftColor: c.fg },
      '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: c.sel + ' !important' },
      '.cm-gutters': { backgroundColor: c.gutter, color: c.line, border: 'none' },
      '.cm-activeLine': { backgroundColor: c.active },
      '.cm-activeLineGutter': { backgroundColor: c.active, color: c.fg },
      '.cm-selectionMatch': { backgroundColor: c.dark ? '#ffffff22' : '#ffe9a0' },
      '&.cm-focused .cm-matchingBracket': { backgroundColor: c.dark ? '#ffffff2c' : '#00000018', outline: '1px solid #8888' },
      '.cm-foldPlaceholder': { backgroundColor: 'transparent', border: '1px solid ' + c.line, color: c.line }
    }, { dark: !!c.dark }),
    syntaxHighlighting(HighlightStyle.define([
      { tag: T.cmd, color: c.cmd }, { tag: T.env, color: c.env }, { tag: T.math, color: c.math }, { tag: T.mathCmd, color: c.math, filter: 'brightness(0.9)' },
      { tag: T.comment, color: c.comment, fontStyle: 'italic' }, { tag: T.ref, color: c.ref }, { tag: T.brace, color: c.brace },
      { tag: T.num, color: c.num }, { tag: T.opt, color: c.comment }, { tag: T.heading, fontWeight: 'bold' }
    ]))
  ]
}
