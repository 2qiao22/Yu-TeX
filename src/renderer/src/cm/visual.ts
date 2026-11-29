import { StateField, type EditorState, type Range, type Extension } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { get } from '../store'
import { imageUrl, isImage } from '../api'
import { analyzed, matchBrace, renderMath } from './math'
import { $t, locale } from '../i18n'

/* ビジュアルエディタ: ソースはそのままに、カーソルが無い箇所だけを整形表示する */
class MathW extends WidgetType {
  constructor(readonly src: string, readonly display: boolean, readonly macros: Record<string, string>) { super() }
  eq(o: MathW) { return o.src === this.src && o.display === this.display }
  toDOM() {
    const el = document.createElement(this.display ? 'div' : 'span')
    el.className = this.display ? 'v-math-block' : 'v-math'
    if (!renderMath(el, this.src, this.display, this.macros)) { el.textContent = this.src; el.classList.add('v-err') }
    return el
  }
  ignoreEvent() { return false }
}
class TextW extends WidgetType {
  constructor(readonly text: string, readonly cls: string, readonly block = false) { super() }
  eq(o: TextW) { return o.text === this.text && o.cls === this.cls }
  toDOM() {
    const el = document.createElement(this.block ? 'div' : 'span')
    el.className = this.cls
    el.textContent = this.text
    return el
  }
  ignoreEvent() { return false }
}
class TitleW extends WidgetType {
  constructor(readonly title: string, readonly author: string, readonly date: string) { super() }
  eq(o: TitleW) { return o.title === this.title && o.author === this.author && o.date === this.date }
  toDOM() {
    const el = document.createElement('div')
    el.className = 'v-title'
    for (const [c, t] of [['t', this.title], ['a', this.author], ['d', this.date]]) {
      const d = document.createElement('div')
      d.className = c
      d.textContent = t
      el.append(d)
    }
    return el
  }
  ignoreEvent() { return false }
}
const urlCache = new Map<string, string>()
export function clearImageCache() {
  urlCache.forEach(u => URL.revokeObjectURL(u))
  urlCache.clear()
}
class ImageW extends WidgetType {
  constructor(readonly file: string) { super() }
  eq(o: ImageW) { return o.file === this.file }
  toDOM(view: EditorView) {
    const el = document.createElement('span')
    el.className = 'v-img'
    const id = get().project!.id
    const f = get().index.files.find(x => x === this.file || x.replace(/\.[^.]+$/, '') === this.file || x.endsWith('/' + this.file))
    if (!f || !isImage(f)) { el.textContent = '🖼 ' + this.file; return el }
    const key = id + f
    const show = (u: string) => {
      const img = new Image()
      img.onload = () => view.requestMeasure()
      img.src = u
      el.replaceChildren(img)
    }
    if (urlCache.has(key)) show(urlCache.get(key)!)
    else imageUrl(id, f).then(u => { urlCache.set(key, u); show(u) }).catch(() => { el.textContent = '🖼 ' + this.file })
    return el
  }
  ignoreEvent() { return false }
}
class TableW extends WidgetType {
  constructor(readonly rows: string[][], readonly align: string[], readonly macros: Record<string, string>) { super() }
  eq(o: TableW) { return JSON.stringify(o.rows) === JSON.stringify(this.rows) && o.align.join() === this.align.join() }
  toDOM() {
    const wrap = document.createElement('div')
    wrap.className = 'v-table'
    const t = document.createElement('table')
    for (const r of this.rows) {
      const tr = document.createElement('tr')
      let col = 0
      for (let c of r) {
        const td = document.createElement('td')
        const mc = /^\\multicolumn\{(\d+)\}\{[^}]*\}\{([\s\S]*)\}$/.exec(c)
        if (mc) { td.colSpan = +mc[1]; c = mc[2]; td.style.textAlign = 'center' }
        else td.style.textAlign = this.align[col] ?? 'left'
        col += td.colSpan
        // $...$ とそれ以外を分けて描画
        c.split(/(\$[^$]+\$)/).forEach(part => {
          if (/^\$.+\$$/.test(part)) {
            const s = document.createElement('span')
            if (!renderMath(s, part.slice(1, -1), false, this.macros)) s.textContent = part
            td.append(s)
          } else td.append(plain(part))
        })
        tr.append(td)
      }
      t.append(tr)
    }
    wrap.append(t)
    return wrap
  }
  ignoreEvent() { return false }
}
const plain = (s: string) => {
  let p = ''
  while (p !== s) { p = s; s = s.replace(/\\(?:text\w\w|emph|underline|textsuperscript)\{([^{}]*)\}/g, '$1') }
  return s.replace(/\\(?:bfseries|centering|itshape|small|large|Large)\b\s*/g, '').replace(/\\([%&_#$])/g, '$1').replace(/~/g, ' ').replace(/\\\\(\[[^\]]*\])?/g, ' ')
}

function parseTabular(src: string): { rows: string[][]; align: string[] } | null {
  const m = /^\\begin\{(tabular\*?|tabularx)\}(?:\s*\[[^\]]*\])?/.exec(src)
  if (!m) return null
  let i = m[0].length
  if (m[1] !== 'tabular') { const e = matchBrace(src, src.indexOf('{', i)); if (e < 0) return null; i = e + 1 }
  const o = src.indexOf('{', i)
  const e = matchBrace(src, o)
  if (o < 0 || e < 0) return null
  const spec = src.slice(o + 1, e).replace(/[@!><]\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, '').replace(/([pmbX])(\{[^}]*\})?/g, 'l')
  const align = [...spec].filter(c => 'lcr'.includes(c)).map(c => ({ l: 'left', c: 'center', r: 'right' })[c]!)
  const body = src.slice(e + 1, src.lastIndexOf('\\end{')).replace(/(^|[^\\])%.*$/gm, '$1')
    .replace(/\\(hline|toprule|midrule|bottomrule)(\[[^\]]*\])?|\\(cline|cmidrule)(\([^)]*\))?\{[^}]*\}/g, '')
  const rows = body.split(/\\\\(?:\[[^\]]*\])?/).map(r => r.split(/(?<!\\)&/).map(c => c.trim())).filter(r => r.some(Boolean))
  return rows.length ? { rows, align } : null
}

const HEADS: Record<string, string> = { part: 'v-h0', chapter: 'v-h1', section: 'v-h2', subsection: 'v-h3', subsubsection: 'v-h4', paragraph: 'v-h5', subparagraph: 'v-h5' }
const STYLES: Record<string, string> = { textbf: 'v-b', textit: 'v-i', emph: 'v-i', underline: 'v-u', texttt: 'v-tt', textsc: 'v-sc', textsf: 'v-sf', caption: 'v-caption', footnote: 'v-footnote', url: 'v-link', textsuperscript: 'v-sup', textsubscript: 'v-sub' }
const hide = Decoration.replace({})

function build(state: EditorState): DecorationSet {
  const { text, math, macros } = analyzed(state)
  const decos: Range<Decoration>[] = []
  const touched = (from: number, to: number) => state.selection.ranges.some(r => r.to >= from && r.from <= to)
  /** 行全体を占める範囲だけをブロックとして置換する */
  const block = (from: number, to: number, w: WidgetType) => {
    const a = state.doc.lineAt(from), b = state.doc.lineAt(to)
    const whole = !text.slice(a.from, from).trim() && !text.slice(to, b.to).trim()
    decos.push(Decoration.replace({ widget: w, block: whole }).range(whole ? a.from : from, whole ? b.to : to))
  }
  const skip: [number, number][] = []
  const inSkip = (p: number) => skip.some(([a, b]) => p >= a && p < b)

  let start = 0
  const bd = /^[^%\n]*\\begin\{document\}[ \t]*\n?/m.exec(text)
  if (bd) {
    const end = bd.index + bd[0].length
    if (!touched(0, Math.max(0, end - 1))) {
      const last = text[end - 1] === '\n' ? end - 1 : end
      decos.push(Decoration.replace({ widget: new TextW($t('▸ 文書プリアンブルを表示'), 'v-preamble', true), block: true }).range(0, last))
    }
    skip.push([0, end])
    start = end
  }
  for (const m of math) {
    if (m.from < start) continue
    skip.push([m.from, m.to])
    if (touched(m.from, m.to)) continue
    const multi = text.slice(m.from, m.to).includes('\n')
    if (m.display) block(m.from, m.to, new MathW(m.inner, true, macros))
    else if (!multi) decos.push(Decoration.replace({ widget: new MathW(m.inner, false, macros) }).range(m.from, m.to))
  }
  const field = (n: string) => {
    const i = text.search(new RegExp(`\\\\${n}\\s*\\{`))
    if (i < 0) return ''
    const o = text.indexOf('{', i)
    const e = matchBrace(text, o)
    return e < 0 ? '' : plain(text.slice(o + 1, e)).replace(/\\(and|thanks\{[^}]*\})/g, ' ').replace(/\\today/g, new Date().toLocaleDateString(locale)).trim()
  }
  const re = /\\begin\{([A-Za-z*]+)\}|\\end\{([A-Za-z*]+)\}|\\([A-Za-z]+)\*?|%[^\n]*|\\.|~/g
  re.lastIndex = start
  const lists: { type: string; n: number }[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const from = m.index, to = from + m[0].length
    if (inSkip(from)) continue
    const [tok, begin, end, cmd] = m
    if (tok === '~') {
      if (!touched(from, to)) decos.push(Decoration.replace({ widget: new TextW('\u00a0', 'v-nbsp') }).range(from, to))
      continue
    }
    if (tok[0] === '%') { decos.push(Decoration.mark({ class: 'v-comment' }).range(from, to)); continue }
    if (begin) {
      if (/^(verbatim|lstlisting|minted)/.test(begin)) {
        const e = text.indexOf(`\\end{${begin}}`, to)
        const stop = e < 0 ? text.length : e
        if (stop > to) decos.push(Decoration.mark({ class: 'v-tt' }).range(to, stop))
        re.lastIndex = stop
        continue
      }
      if (/^tabular[x*]?$/.test(begin)) {
        const close = `\\end{${begin}}`
        const e = text.indexOf(close, to)
        if (e > 0) {
          const stop = e + close.length
          if (!touched(from, stop)) {
            const t = parseTabular(text.slice(from, stop))
            if (t) { block(from, stop, new TableW(t.rows, t.align, macros)); re.lastIndex = stop; continue }
          }
        }
      }
      if (/^(itemize|enumerate|description)$/.test(begin)) lists.push({ type: begin, n: 0 })
      const line = state.doc.lineAt(from)
      if (/^(itemize|enumerate|description|figure\*?|table\*?|center|abstract|document)$/.test(begin) && !touched(line.from, line.to) && /^\s*\\begin\{[^}]+\}(\[[^\]]*\])?\s*$/.test(line.text)) {
        const name = begin.replace('*', '')
        const labels: Record<string, string> = { figure: $t('図'), table: $t('表'), abstract: $t('概要') }
        decos.push(Decoration.replace({ widget: new TextW(labels[name] ?? '', labels[name] ? 'v-env' : 'v-gone', true), block: true }).range(line.from, line.to))
        re.lastIndex = line.to
      } else decos.push(Decoration.mark({ class: 'v-cmd' }).range(from, to))
      continue
    }
    if (end) {
      if (/^(itemize|enumerate|description)$/.test(end)) lists.pop()
      const line = state.doc.lineAt(from)
      if (/^(itemize|enumerate|description|figure\*?|table\*?|center|abstract|document)$/.test(end) && !touched(line.from, line.to) && line.text.trim() === tok) {
        decos.push(Decoration.replace({ widget: new TextW('', 'v-gone', true), block: true }).range(line.from, line.to))
      } else decos.push(Decoration.mark({ class: 'v-cmd' }).range(from, to))
      continue
    }
    if (!cmd) continue
    if (cmd === 'item') {
      const l = lists.at(-1)
      if (l) l.n++
      const opt = /^\s*\[([^\]]*)\]/.exec(text.slice(to, to + 120))
      const stop = to + (opt?.[0].length ?? 0)
      if (!touched(from, stop)) {
        const depth = lists.filter(x => x.type === l?.type).length
        const mark = opt ? opt[1] : l?.type === 'enumerate' ? (depth > 1 ? `(${String.fromCharCode(96 + Math.min(26, l.n))})` : `${l.n}.`) : depth > 1 ? '–' : '•'
        decos.push(Decoration.replace({ widget: new TextW(mark, 'v-item') }).range(from, stop))
      }
      continue
    }
    if (cmd === 'maketitle') {
      if (!touched(from, to)) block(from, to, new TitleW(field('title') || $t('(タイトルなし)'), field('author'), field('date')))
      continue
    }
    if (cmd === 'centering' || cmd === 'noindent') {
      if (!touched(from, to)) decos.push(hide.range(from, to))
      continue
    }
    // 引数を 1 つ取るコマンド
    const am = /^\s*(\[[^\]]*\])?\s*\{/.exec(text.slice(to, to + 200))
    if (am) {
      const open = to + am[0].length - 1
      const close = matchBrace(text, open)
      if (close > 0) {
        const inner = text.slice(open + 1, close)
        if (cmd in HEADS || cmd in STYLES) {
          if (close > open + 1) decos.push(Decoration.mark({ class: HEADS[cmd] ?? STYLES[cmd], inclusive: false }).range(open + 1, close))
          if (!touched(from, close + 1) && close > open + 1) {
            decos.push(hide.range(from, open + 1), hide.range(close, close + 1))
          } else decos.push(Decoration.mark({ class: 'v-cmd' }).range(from, open + 1))
          re.lastIndex = open + 1
          continue
        }
        if (!inner.includes('\n')) {
          const chip = (label: string, cls: string) => { if (!touched(from, close + 1)) decos.push(Decoration.replace({ widget: new TextW(label, cls) }).range(from, close + 1)); re.lastIndex = close + 1 }
          if (/cite/i.test(cmd)) { chip('📖 ' + inner, 'v-chip'); continue }
          if (/ref$/i.test(cmd)) { chip('🔗 ' + inner, 'v-chip'); continue }
          if (cmd === 'label') { chip('🏷 ' + inner, 'v-chip dim'); continue }
          if (cmd === 'includegraphics') {
            if (!touched(from, close + 1)) decos.push(Decoration.replace({ widget: new ImageW(inner.trim()) }).range(from, close + 1))
            re.lastIndex = close + 1
            continue
          }
        }
      }
    }
    decos.push(Decoration.mark({ class: 'v-cmd' }).range(from, to))
  }
  return Decoration.set(decos, true)
}

export function visualMode(): Extension {
  const field = StateField.define<DecorationSet>({
    create: build,
    update: (v, tr) => (tr.docChanged || tr.selection || tr.effects.length ? build(tr.state) : v),
    provide: f => EditorView.decorations.from(f)
  })
  return [field, EditorView.editorAttributes.of({ class: 'visual' })]
}
