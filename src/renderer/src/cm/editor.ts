import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, snippet, acceptCompletion } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab, redo, undo, toggleLineComment, deleteLine } from '@codemirror/commands'
import { bracketMatching, codeFolding, foldAll, foldGutter, foldKeymap, indentUnit, unfoldAll } from '@codemirror/language'
import { forceLinting, linter, setDiagnostics, lintGutter, type Diagnostic } from '@codemirror/lint'
import { gotoLine, highlightSelectionMatches, openSearchPanel, search, searchKeymap, selectNextOccurrence } from '@codemirror/search'
import { Compartment, EditorSelection, EditorState, StateEffect, StateField, type Extension } from '@codemirror/state'
import { crosshairCursor, Decoration, drawSelection, dropCursor, EditorView, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, rectangularSelection } from '@codemirror/view'
import { vim, Vim } from '@replit/codemirror-vim'
import { emacs } from '@replit/codemirror-emacs'
import { FONT_STACKS, type Settings } from '../../../shared/types'
import { api, baseName, bridge, dirName, extOf, isImage, isTex } from '../api'
import { get, patchProject, refreshTree, set } from '../store'
import { attempt, toast } from '../ui'
import { bibCompletions, latexCompletions } from './complete'
import { bibLanguage, latexFold, latexLanguage, themeExt } from './latex'
import { mathPreview } from './math'
import { visualMode } from './visual'
import { $t } from '../i18n'

const comp = { theme: new Compartment(), font: new Compartment(), keys: new Compartment(), auto: new Compartment(), close: new Compartment(), spell: new Compartment(), math: new Compartment(), visual: new Compartment(), lint: new Compartment() }

/* ---- 一時ハイライト(PDF からのジャンプ先) ---- */
const flash = StateEffect.define<number | null>()
const flashField = StateField.define({
  create: () => Decoration.none,
  update(v, tr) {
    v = v.map(tr.changes)
    for (const e of tr.effects) if (e.is(flash)) v = e.value === null ? Decoration.none : Decoration.set(Decoration.line({ class: 'cm-flash' }).range(e.value))
    return v
  },
  provide: f => EditorView.decorations.from(f)
})

interface Saved { state: EditorState; scroll: number }
type Listener = () => void

class Editor {
  view: EditorView | null = null
  path: string | null = null
  private states = new Map<string, Saved>()
  private lastSaved = ''
  private crlf = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private saving: Promise<void> = Promise.resolve()
  private seq = 0
  private listeners = new Set<Listener>()
  onEdit: () => void = () => {}
  compile: () => void = () => {}
  syncToPdf: () => void = () => {}

  /** カーソル移動・編集・ファイル切替の通知 */
  subscribe = (f: Listener) => { this.listeners.add(f); return () => { this.listeners.delete(f) } }
  private notify() { this.listeners.forEach(f => f()) }

  mount(parent: HTMLElement) {
    if (this.view) parent.append(this.view.dom)
    else this.view = new EditorView({ parent, state: this.makeState('', 'empty.tex') })
  }
  reset() {
    clearTimeout(this.timer)
    this.view?.destroy()
    this.view = null
    this.path = null
    this.states.clear()
    this.seq++
  }

  private extensions(path: string): Extension {
    const s = get().settings
    const bib = extOf(path) === 'bib'
    const tex = isTex(path)
    return [
      comp.keys.of(this.keys(s)),
      keymap.of([
        { key: 'Mod-Enter', run: () => (this.compile(), true) },
        { key: 'Mod-s', run: () => (this.compile(), true), preventDefault: true },
        { key: 'Mod-.', run: () => (this.compile(), true) },
        { key: 'Mod-b', run: () => (this.wrap('\\textbf{', '}'), true) },
        { key: 'Mod-i', run: () => (this.wrap('\\textit{', '}'), true) },
        { key: 'Mod-/', run: toggleLineComment },
        { key: 'Mod-u', run: v => this.mapSel(v, t => t.toUpperCase()) },
        { key: 'Mod-Shift-u', run: v => this.mapSel(v, t => t.toLowerCase()) },
        { key: 'Mod-Shift-l', run: gotoLine },
        { key: 'Mod-Shift-d', run: deleteLine },
        { key: 'Mod-Alt-j', run: () => (this.syncToPdf(), true) },
        { key: 'Mod-d', run: selectNextOccurrence, preventDefault: true },
        { key: 'Enter', run: v => this.continueList(v) },
        { key: 'Tab', run: acceptCompletion }
      ]),
      lineNumbers(), highlightActiveLineGutter(), highlightSpecialChars(), history(), foldGutter({ openText: '▾', closedText: '▸' }), codeFolding(),
      drawSelection(), dropCursor(), EditorState.allowMultipleSelections.of(true), bracketMatching(), rectangularSelection(), crosshairCursor(),
      highlightActiveLine(), highlightSelectionMatches(), search({ top: true }), EditorView.lineWrapping, indentUnit.of('    '), EditorState.tabSize.of(4), lintGutter(), flashField,
      keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab]),
      tex ? [latexLanguage, latexFold] : bib ? bibLanguage : [],
      comp.theme.of(themeExt(s.editorTheme)), comp.font.of(this.font(s)), comp.close.of(s.autoCloseBrackets ? closeBrackets() : []),
      comp.auto.of(this.auto(s, path)), comp.spell.of(this.spell(s)),
      comp.math.of(tex && s.equationPreview ? mathPreview : []),
      comp.visual.of(tex && get().visual ? visualMode() : []),
      comp.lint.of(this.lintExt(s, path)),
      EditorState.phrases.of(PHRASES),
      EditorView.domEventHandlers({ paste: (e, v) => this.onPaste(e, v), drop: (e, v) => this.onDrop(e, v) }),
      EditorView.updateListener.of(u => {
        if (u.docChanged && this.path) {
          // 外部変更の取り込みは保存・自動コンパイルの対象にしない
          if (!u.transactions.some(t => t.isUserEvent('external'))) this.markDirty()
        }
        if (u.docChanged || u.selectionSet) this.notify()
      })
    ]
  }
  private makeState(doc: string, path: string) { return EditorState.create({ doc, extensions: this.extensions(path) }) }
  private keys(s: Settings): Extension {
    if (s.keybindings === 'vim') { Vim.defineEx('write', 'w', () => this.compile()); return vim() }
    return s.keybindings === 'emacs' ? emacs() : []
  }
  private font(s: Settings) {
    return EditorView.theme({ '.cm-scroller': { fontFamily: FONT_STACKS[s.fontFamily]?.css ?? FONT_STACKS.monaco.css, fontSize: s.fontSize + 'px', lineHeight: { compact: '1.33', normal: '1.6', wide: '2' }[s.lineHeight] } })
  }
  private auto(s: Settings, path: string): Extension {
    const src = extOf(path) === 'bib' ? bibCompletions : isTex(path) ? latexCompletions : null
    return s.autoComplete && src ? autocompletion({ override: [src], icons: false, maxRenderedOptions: 60 }) : []
  }
  private spell(s: Settings) { return EditorView.contentAttributes.of({ spellcheck: s.spellCheck ? 'true' : 'false', lang: s.spellLanguage }) }
  private lintExt(s: Settings, path: string): Extension {
    if (!s.codeCheck || !/\.(tex|ltx)$/i.test(path)) return []
    return linter(async view => {
      const p = get().project
      if (!p) return []
      const doc = view.state.doc
      const items = await api.lint(p.id, path, doc.toString())
      return items.flatMap((i): Diagnostic[] => {
        if (i.line < 1 || i.line > doc.lines) return []
        const l = doc.line(i.line)
        const from = Math.min(l.to, l.from + Math.max(0, i.col - 1))
        return [{ from, to: Math.min(l.to, from + Math.max(1, i.len)), severity: i.severity, message: i.message, source: 'ChkTeX' }]
      })
    }, { delay: 1200 })
  }
  applySettings(s: Settings) {
    const path = this.path ?? 'empty.tex'
    const effects = this.settingEffects(s, path)
    this.view?.dispatch({ effects })
    for (const [k, v] of this.states) if (k !== this.path) v.state = v.state.update({ effects: this.settingEffects(s, k) }).state
  }
  private settingEffects(s: Settings, path: string) {
    const tex = isTex(path)
    return [
      comp.keys.reconfigure(this.keys(s)), comp.theme.reconfigure(themeExt(s.editorTheme)), comp.font.reconfigure(this.font(s)), comp.auto.reconfigure(this.auto(s, path)),
      comp.close.reconfigure(s.autoCloseBrackets ? closeBrackets() : []), comp.spell.reconfigure(this.spell(s)),
      comp.math.reconfigure(tex && s.equationPreview ? mathPreview : []), comp.lint.reconfigure(this.lintExt(s, path)), comp.visual.reconfigure(tex && get().visual ? visualMode() : [])
    ]
  }
  setVisual(on: boolean) {
    set({ visual: on })
    this.applySettings(get().settings)
    this.view?.focus()
  }

  /* ---- ファイルの開閉・保存 ---- */
  async open(path: string, pos?: { line: number; column?: number }): Promise<void> {
    const p = get().project
    if (!p) return
    if (this.path === path && get().doc?.path === path && get().doc?.kind === 'text') { if (pos) this.goto(pos.line, pos.column); return }
    const my = ++this.seq
    await this.flush()
    let f: Awaited<ReturnType<typeof api.readFile>>
    try { f = isImage(path) || extOf(path) === 'pdf' ? { binary: true, size: 0 } : await api.readFile(p.id, path) } catch { toast($t('ファイルを開けません: {0}', path), 'error'); return }
    if (my !== this.seq || !this.view) return
    this.stash()
    set({ selected: [path] })
    if (f.binary) {
      this.path = null
      set({ doc: { path, kind: isImage(path) ? 'image' : extOf(path) === 'pdf' ? 'pdf' : 'binary', size: f.size } })
      this.notify()
      return
    }
    if (f.encoding !== 'utf-8') toast($t('{0} は {1} です。編集すると UTF-8 で保存されます。', baseName(path), f.encoding))
    const cached = this.states.get(path)
    let state = cached?.state ?? this.makeState(f.text, path)
    if (state.doc.toString() !== f.text) state = state.update({ changes: diffChange(state.doc.toString(), f.text), userEvent: 'external' }).state
    this.path = null
    this.view.setState(state)
    this.path = path
    this.lastSaved = f.text
    this.crlf = f.crlf
    set({ doc: { path, kind: 'text' }, dirty: false })
    this.applySettings(get().settings)
    this.showProblems()
    void patchProject({ openFile: path })
    requestAnimationFrame(() => {
      if (this.path !== path || !this.view) return
      if (pos) this.goto(pos.line, pos.column)
      else if (cached) this.view.scrollDOM.scrollTop = cached.scroll
      this.view.focus()
    })
    this.notify()
  }
  private stash() {
    if (this.path && this.view) this.states.set(this.path, { state: this.view.state, scroll: this.view.scrollDOM.scrollTop })
  }
  /** 削除・移動されたファイルの状態を捨てる */
  forget(path: string) {
    for (const k of [...this.states.keys()]) if (k === path || k.startsWith(path + '/')) this.states.delete(k)
    if (this.path && (this.path === path || this.path.startsWith(path + '/'))) {
      clearTimeout(this.timer)
      this.path = null
      set({ doc: null, dirty: false })
    }
  }
  private markDirty() {
    set({ dirty: true })
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), 500)
    this.onEdit()
  }
  flush(): Promise<void> {
    clearTimeout(this.timer)
    const p = get().project, path = this.path
    if (!p || !path || !this.view) return this.saving
    const text = this.view.state.doc.toString()
    if (text === this.lastSaved) { set({ dirty: false }); return this.saving }
    const prev = this.lastSaved
    this.lastSaved = text
    const crlf = this.crlf
    this.saving = this.saving.then(async () => {
      try {
        const ok = await api.writeFile(p.id, path, text, crlf)
        if (!ok) toast($t('{0} は削除または移動されたため保存できません', path), 'error')
        if (this.path === path && this.view?.state.doc.toString() === text) set({ dirty: false })
        const index = await api.index(p.id)
        if (get().project?.id === p.id) set({ index })
      } catch (e) {
        if (this.path === path && this.lastSaved === text) this.lastSaved = prev
        toast($t('保存に失敗しました: {0}', (e as Error).message), 'error')
      }
    })
    return this.saving
  }
  /** 外部エディタ等による変更を取り込む */
  async reloadExternal() {
    const p = get().project, path = this.path
    if (!p || !path || !this.view) return
    await this.saving
    // 読み込み中に自分の保存が走った場合、読んだ内容は古いので捨てる(入力の巻き戻り防止)
    const before = this.lastSaved
    const f = await api.readFile(p.id, path).catch(() => null)
    if (this.lastSaved !== before || this.path !== path) return
    if (!f) { if (get().index.files.length && !(await api.tree(p.id).then(t => JSON.stringify(t).includes(JSON.stringify(path))))) this.forget(path); return }
    if (f.binary || this.path !== path || !this.view || f.text === this.lastSaved) return
    const cur = this.view.state.doc.toString()
    if (cur !== this.lastSaved) return // 編集中は手元を優先
    this.lastSaved = f.text
    this.crlf = f.crlf
    this.view.dispatch({ changes: diffChange(cur, f.text), userEvent: 'external' })
  }

  /* ---- 診断 ---- */
  showProblems() {
    const view = this.view, path = this.path, r = get().result
    if (!view || !path || get().settings.codeCheck) { if (view && get().settings.codeCheck) forceLinting(view); return }
    const doc = view.state.doc
    const ds = (r?.entries ?? []).filter(e => e.file === path && e.line && e.line <= doc.lines && e.level !== 'typesetting').map((e): Diagnostic => {
      const l = doc.line(e.line!)
      const lead = l.text.length - l.text.trimStart().length
      return { from: l.from + lead, to: l.to, severity: e.level === 'error' ? 'error' : 'warning', message: e.message }
    })
    view.dispatch(setDiagnostics(view.state, ds.sort((a, b) => a.from - b.from)))
  }

  /* ---- 移動・編集コマンド ---- */
  goto(line: number, column = 0, len = 0) {
    const v = this.view
    if (!v) return
    const l = v.state.doc.line(Math.min(Math.max(1, line), v.state.doc.lines))
    const at = Math.min(l.to, l.from + column)
    v.dispatch({ selection: { anchor: at, head: Math.min(l.to, at + len) }, effects: [EditorView.scrollIntoView(at, { y: 'center' }), flash.of(l.from)] })
    v.focus()
    setTimeout(() => this.view?.dispatch({ effects: flash.of(null) }), 1600)
  }
  cursor() {
    const v = this.view
    if (!v) return { line: 1, column: 0 }
    const h = v.state.selection.main.head
    const l = v.state.doc.lineAt(h)
    return { line: l.number, column: h - l.from }
  }
  text() { return this.path && this.view ? this.view.state.doc.toString() : '' }
  wrap(before: string, after: string) {
    const v = this.view
    if (!v) return
    v.dispatch(v.state.changeByRange(r => {
      const doc = v.state.doc
      // 既に囲まれていれば外す
      if (doc.sliceString(r.from - before.length, r.from) === before && doc.sliceString(r.to, r.to + after.length) === after)
        return { changes: [{ from: r.from - before.length, to: r.from }, { from: r.to, to: r.to + after.length }], range: EditorSelection.range(r.from - before.length, r.to - before.length) }
      return { changes: [{ from: r.from, insert: before }, { from: r.to, insert: after }], range: EditorSelection.range(r.from + before.length, r.to + before.length) }
    }), { userEvent: 'input' })
    v.focus()
  }
  insert(text: string) {
    const v = this.view
    if (!v) return
    v.dispatch(v.state.replaceSelection(text), { userEvent: 'input', scrollIntoView: true })
    v.focus()
  }
  /** #{} をタブ位置とするスニペットを行単位で挿入 */
  insertSnippet(tpl: string, ownLine = true) {
    const v = this.view
    if (!v) return
    const r = v.state.selection.main
    const l = v.state.doc.lineAt(r.from)
    const pre = ownLine && l.text.slice(0, r.from - l.from).trim() ? '\n' : ''
    snippet(pre + tpl)(v, null, r.from, r.to)
    v.focus()
  }
  setHeading(level: string) {
    const v = this.view
    if (!v) return
    const l = v.state.doc.lineAt(v.state.selection.main.head)
    const m = /^(\s*)\\(?:part|chapter|(?:sub)*section|(?:sub)?paragraph)(\*?)\{(.*)\}\s*$/.exec(l.text)
    const inner = m ? m[3] : l.text.trim()
    const insert = level ? `${m?.[1] ?? ''}\\${level}${m?.[2] ?? ''}{${inner}}` : inner
    v.dispatch({ changes: { from: l.from, to: l.to, insert }, selection: { anchor: l.from + insert.length - (level ? 1 : 0) }, userEvent: 'input' })
    v.focus()
  }
  list(env: string) {
    const v = this.view
    if (!v) return
    const r = v.state.selection.main
    if (r.empty) return this.insertSnippet(`\\begin{${env}}\n\t\\item #{}\n\\end{${env}}`)
    const a = v.state.doc.lineAt(r.from), b = v.state.doc.lineAt(r.to)
    const items = v.state.sliceDoc(a.from, b.to).split('\n').filter(x => x.trim()).map(x => '    \\item ' + x.trim())
    v.dispatch({ changes: { from: a.from, to: b.to, insert: `\\begin{${env}}\n${items.join('\n')}\n\\end{${env}}` }, userEvent: 'input' })
    v.focus()
  }
  private mapSel(v: EditorView, f: (s: string) => string) {
    v.dispatch(v.state.changeByRange(r => {
      const t = f(v.state.sliceDoc(r.from, r.to))
      return { changes: { from: r.from, to: r.to, insert: t }, range: EditorSelection.range(r.from, r.from + t.length) }
    }), { userEvent: 'input' })
    return true
  }
  /** \item 行で Enter を押すと次の \item を挿入。空の \item なら取り除く */
  private continueList(v: EditorView): boolean {
    const r = v.state.selection.main
    if (!r.empty || !isTex(this.path ?? '')) return false
    const l = v.state.doc.lineAt(r.head)
    const m = /^(\s*)\\item(\[[^\]]*\])?(\s*)(.*)$/.exec(l.text)
    if (!m || r.head !== l.to) return false
    if (!m[4]) {
      v.dispatch({ changes: { from: l.from, to: l.to, insert: m[1] }, selection: { anchor: l.from + m[1].length }, userEvent: 'input' })
      return true
    }
    const ins = `\n${m[1]}\\item${m[2] ? '[]' : ''} `
    v.dispatch({ changes: { from: r.head, insert: ins }, selection: { anchor: r.head + ins.length - (m[2] ? 2 : 0) }, userEvent: 'input', scrollIntoView: true })
    return true
  }
  figure(path: string, width = '0.8', caption = '', label = '') {
    const w = width ? `[width=${width}\\linewidth]` : ''
    const name = label || baseName(path).replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '-')
    this.insertSnippet(`\\begin{figure}[htbp]\n\t\\centering\n\t\\includegraphics${w}{${path}}\n\t\\caption{#{${(caption || 'Caption').replace(/[{}]/g, '\\$&')}}}\n\t\\label{fig:${name}}\n\\end{figure}\n`)
  }
  private onPaste(e: ClipboardEvent, v: EditorView): boolean {
    const p = get().project
    const item = [...(e.clipboardData?.items ?? [])].find(i => i.kind === 'file' && i.type.startsWith('image/'))
    if (!item || !p || e.clipboardData?.getData('text/plain')) return false
    const file = item.getAsFile()
    if (!file) return false
    e.preventDefault()
    void (async () => {
      const data = new Uint8Array(await file.arrayBuffer())
      const dir = dirName(this.mainDir())
      const path = await attempt(api.saveBinary(p.id, (dir ? dir + '/' : '') + `image.${item.type === 'image/jpeg' ? 'jpg' : 'png'}`, data))
      if (path) { await refreshTree(); this.figure(this.relToMain(path)) }
    })()
    void v
    return true
  }
  private onDrop(e: DragEvent, v: EditorView): boolean {
    const p = get().project
    const dragged = e.dataTransfer?.getData('application/x-yu-tex')
    const pos = v.posAtCoords({ x: e.clientX, y: e.clientY })
    if (dragged) {
      e.preventDefault()
      if (pos !== null) v.dispatch({ selection: { anchor: pos } })
      const f = (JSON.parse(dragged) as string[])[0]
      this.insertFileRef(f)
      return true
    }
    const files = [...(e.dataTransfer?.files ?? [])]
    if (!files.length || !p) return false
    e.preventDefault()
    if (pos !== null) v.dispatch({ selection: { anchor: pos } })
    void (async () => {
      const up = await attempt(api.upload(p.id, dirName(this.mainDir()), files.map(f => bridge.pathOf(f))))
      await refreshTree()
      up?.forEach(f => this.insertFileRef(f))
    })()
    return true
  }
  insertFileRef(f: string) {
    const r = this.relToMain(f)
    if (isImage(f) || /\.(pdf|eps)$/i.test(f)) this.figure(r)
    else if (/\.tex$/i.test(f)) this.insert(`\\input{${r.replace(/\.tex$/i, '')}}`)
    else if (/\.bib$/i.test(f)) this.insert(`\\bibliography{${r.replace(/\.bib$/i, '')}}`)
    else this.insert(r)
  }
  private mainDir() { return get().project?.mainDoc ?? '' }
  /** TeX はメイン文書のフォルダを基準に相対パスを解決する */
  relToMain(f: string) {
    const d = dirName(this.mainDir())
    if (!d) return f
    if (f.startsWith(d + '/')) return f.slice(d.length + 1)
    return '../'.repeat(d.split('/').length) + f
  }
  run = {
    undo: () => this.view && (undo(this.view), this.view.focus()),
    redo: () => this.view && (redo(this.view), this.view.focus()),
    find: () => this.view && openSearchPanel(this.view),
    gotoLine: () => this.view && gotoLine(this.view),
    comment: () => this.view && (toggleLineComment(this.view), this.view.focus()),
    foldAll: () => this.view && foldAll(this.view),
    unfoldAll: () => this.view && unfoldAll(this.view),
    selectAll: () => this.view && (this.view.dispatch({ selection: { anchor: 0, head: this.view.state.doc.length } }), this.view.focus())
  }
}

/** 先頭・末尾の共通部分を除いた最小の置換 */
export function diffChange(a: string, b: string) {
  let s = 0
  const max = Math.min(a.length, b.length)
  while (s < max && a[s] === b[s]) s++
  let e = 0
  while (e < max - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++
  return { from: s, to: a.length - e, insert: b.slice(s, b.length - e) }
}

const PHRASES = {
  Find: $t('検索'), Replace: $t('置換'), next: $t('次へ'), previous: $t('前へ'), all: $t('すべて選択'), 'match case': $t('大文字/小文字を区別'), regexp: $t('正規表現'), 'by word': $t('単語単位'),
  replace: $t('置換'), 'replace all': $t('すべて置換'), close: $t('閉じる'), 'current match': $t('現在の一致'), 'on line': $t('行'), 'Go to line': $t('行へ移動'), go: $t('移動'),
  'replaced $ matches': $t('$ 件を置換しました'), 'replaced match on line $': $t('$ 行目を置換しました'), 'Folded lines': $t('折りたたまれた行'), 'Unfolded lines': $t('展開された行'), 'folded code': $t('折りたたまれたコード'), unfold: $t('展開'), 'Fold line': $t('折りたたむ'), 'Unfold line': $t('展開する'),
  'No diagnostics': $t('問題はありません'), Diagnostics: $t('問題'), Completions: $t('補完候補')
}
export const editor = new Editor()
