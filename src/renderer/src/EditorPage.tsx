import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AlignCenter, ArrowLeft, ArrowRight, Bold, BookMarked, ChevronDown, ChevronRight, CircleHelp, Code, Columns2, ExternalLink, Files, History as HistoryIcon, Image, Italic, Fish, Link, List, ListOrdered, MessageSquareQuote, MoreHorizontal, Omega, PanelLeft, PanelRight, Redo2, Search, Settings as Gear, Sigma, SquareTerminal, Table, Tag, Undo2, Pencil } from 'lucide-react'
import { compile, stopCompile, syncToPdf } from './actions'
import { api, baseName, bridge, imageUrl } from './api'
import { editor } from './cm/editor'
import { HistoryView } from './History'
import { FigureModal, HotkeysModal, LinkModal, SettingsModal, SymbolPalette, TableModal, WordCountModal } from './Modals'
import { PdfPane, PdfView, syncFromPdf, useSourceJump, type Controls } from './PdfPane'
import { currentDir, FileTree, newFile, newFolder, Outline, SearchPanel, uploadFiles } from './Sidebar'
import { get, set, useStore, type Layout } from './store'
import { attempt, Dropdown, Head, Item, prompt, Sep, useDrag, usePersist } from './ui'
import { $t } from './i18n'
import { isTerminalKey, TerminalPanel, toggleTerminal } from './Terminal'

export function EditorPage() {
  const { layout, rail, history, modal } = useStore()
  const [side, setSide] = usePersist('side-w', 250)
  const [ratio, setRatio] = usePersist('split', 0.5)
  const body = useRef<HTMLDivElement>(null)
  useSourceJump()
  useEffect(() => bridge.on('pdf-window-closed', (e: { id: string }) => { if (e.id === get().project?.id && get().layout === 'detached') set({ layout: 'both' }) }), [])
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && isTerminalKey(e)) { e.preventDefault(); toggleTerminal(); return }
      if ((e.target as Element).closest?.('.term-panel')) return
      const k = e.key.toLowerCase()
      if (e.defaultPrevented || !e.ctrlKey) return
      if (k === 'enter' || (k === 's' && !e.shiftKey)) { e.preventDefault(); void compile() }
      else if (k === 'f' && e.shiftKey) { e.preventDefault(); set({ rail: 'search', history: false }) }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])
  const dragSide = useDrag(x => setSide(Math.max(150, Math.min(520, x - 48))))
  const dragSplit = useDrag(x => {
    const r = body.current!.getBoundingClientRect()
    setRatio(Math.max(0.15, Math.min(0.85, (x - r.left) / r.width)))
  })
  const showEd = layout !== 'pdf', showPdf = layout === 'both' || layout === 'pdf'
  return (
    <div className="app">
      <TopBar />
      <div className="main">
        <Rail />
        {rail && !history && <>
          <aside className="side" style={{ width: side }}>
            <div className="side-inner" style={{ display: rail === 'files' ? 'flex' : 'none' }}><FileTree /><Outline /></div>
            {rail === 'search' && <div className="side-inner"><SearchPanel /></div>}
          </aside>
          <div className="vsplit" onPointerDown={dragSide} />
        </>}
        {history && <HistoryView />}
        <div className="panes" ref={body} style={{ display: history ? 'none' : 'flex' }}>
          <div className="pane-wrap" style={{ display: showEd ? 'flex' : 'none', flex: showPdf ? `0 0 calc(${ratio * 100}% - 6px)` : '1 1 0' }}><EditorPane /></div>
          {showEd && showPdf && <div className="vsplit wide" onPointerDown={dragSplit} onDoubleClick={() => setRatio(0.5)}>
            <button title={$t('コードの位置を PDF で表示 (Ctrl+Alt+J)')} aria-label={$t('コードの位置を PDF で表示')} onClick={() => syncToPdf()}><ArrowRight size={12} /></button>
            <button title={$t('PDF の位置をコードで表示')} aria-label={$t('PDF の位置をコードで表示')} onClick={syncFromPdf}><ArrowLeft size={12} /></button>
          </div>}
          <div className="pane-wrap" style={{ display: showPdf ? 'flex' : 'none', flex: '1 1 0' }}><PdfPane /></div>
        </div>
      </div>
      {modal === 'settings' && <SettingsModal />}
      {modal === 'wordcount' && <WordCountModal />}
      {modal === 'hotkeys' && <HotkeysModal />}
      {modal === 'table' && <TableModal />}
      {modal === 'figure' && <FigureModal />}
      {modal === 'link' && <LinkModal />}
    </div>
  )
}

const LAYOUTS: { id: Layout; label: string; icon: typeof Columns2 }[] = [
  { id: 'both', label: $t('エディタと PDF'), icon: Columns2 }, { id: 'editor', label: $t('エディタのみ'), icon: PanelLeft },
  { id: 'pdf', label: $t('PDF のみ'), icon: PanelRight }, { id: 'detached', label: $t('PDF を別ウィンドウで表示'), icon: ExternalLink }
]
function setLayout(l: Layout) {
  set({ layout: l, history: false })
  if (l === 'detached') void api.openPdfWindow(get().project!.id)
}
async function renameProject() {
  const p = get().project!
  const n = await prompt($t('プロジェクト名を変更'), p.name, { ok: $t('変更') })
  if (!n) return
  await editor.flush()
  await stopCompile()
  const r = await attempt(api.renameProject(p.id, n))
  if (r) set({ project: r })
}
const S = { sub: ['\\begin{equation}\n\t#{}\n\\end{equation}', '\\begin{align}\n\t#{} &= #{} \\\\\n\t &= #{}\n\\end{align}'] }

function TopBar() {
  const { project, layout, history, compiling, hasPdf, doc, visual, symbols, terminal } = useStore()
  const p = project!
  const text = doc?.kind === 'text'
  return (
    <header className="topbar">
      <button className="home" title={$t('プロジェクト一覧に戻る')} aria-label={$t('プロジェクト一覧に戻る')} onClick={() => { location.hash = '' }}><Fish size={19} /></button>
      <nav className="menubar">
        <Dropdown hover className="mb" button={$t('ファイル')}>
          <Item onClick={() => newFile(currentDir())}>{$t('新規ファイル')}</Item><Item onClick={() => newFolder(currentDir())}>{$t('新規フォルダ')}</Item><Item onClick={() => uploadFiles(currentDir())}>{$t('ファイルをアップロード')}</Item>
          <Sep />
          <Item onClick={() => attempt(api.exportZip(p.id))}>{$t('ソースをダウンロード (.zip)')}</Item><Item disabled={!hasPdf} onClick={() => attempt(api.savePdf(p.id))}>{$t('PDF をダウンロード')}</Item>
          <Sep />
          <Item onClick={() => set({ history: true })}>{$t('変更履歴')}</Item><Item onClick={() => set({ modal: 'wordcount' })}>{$t('単語数カウント')}</Item>
          <Sep />
          <Item onClick={async () => {
            const n = await prompt($t('プロジェクトをコピー'), p.name + $t(' (コピー)'), { ok: $t('コピー') })
            if (!n) return
            await editor.flush()
            const c = await attempt(api.copyProject(p.id, n))
            if (c) location.hash = '#/project/' + c.id
          }}>{$t('コピーを作成')}</Item>
          <Item onClick={renameProject}>{$t('プロジェクト名を変更')}</Item><Item onClick={() => attempt(api.reveal(p.id))}>{$t('エクスプローラーで表示')}</Item>
          <Sep /><Item onClick={() => set({ modal: 'settings' })}>{$t('設定')}</Item>
        </Dropdown>
        <Dropdown hover className="mb" button={$t('編集')}>
          <Item disabled={!text} hint="Ctrl+Z" onClick={() => editor.run.undo()}>{$t('元に戻す')}</Item><Item disabled={!text} hint="Ctrl+Y" onClick={() => editor.run.redo()}>{$t('やり直し')}</Item>
          <Sep />
          <Item disabled={!text} hint="Ctrl+F" onClick={() => editor.run.find()}>{$t('検索と置換')}</Item><Item hint="Ctrl+Shift+F" onClick={() => set({ rail: 'search', history: false })}>{$t('プロジェクト内を検索')}</Item>
          <Item disabled={!text} hint="Ctrl+Shift+L" onClick={() => editor.run.gotoLine()}>{$t('指定行へ移動')}</Item>
          <Sep /><Item disabled={!text} hint="Ctrl+A" onClick={() => editor.run.selectAll()}>{$t('すべて選択')}</Item>
        </Dropdown>
        <Dropdown hover className="mb" button={$t('挿入')}>
          <Head>{$t('数式')}</Head>
          <Item disabled={!text} onClick={() => editor.wrap('$', '$')}>{$t('インライン数式')}</Item><Item disabled={!text} onClick={() => editor.insertSnippet('\\[\n\t#{}\n\\]')}>{$t('ディスプレイ数式')}</Item>
          <Item disabled={!text} onClick={() => editor.insertSnippet(S.sub[0])}>{$t('番号付き数式')}</Item><Item disabled={!text} onClick={() => editor.insertSnippet(S.sub[1])}>{$t('複数行の数式 (align)')}</Item>
          <Item checked={symbols} onClick={() => set({ symbols: !symbols })}>{$t('記号パレット')}</Item>
          <Sep />
          <Item disabled={!text} onClick={() => set({ modal: 'figure' })}>{$t('図')}</Item><Item disabled={!text} onClick={() => set({ modal: 'table' })}>{$t('表')}</Item><Item disabled={!text} onClick={() => set({ modal: 'link' })}>{$t('リンク')}</Item>
          <Item disabled={!text} onClick={() => editor.insertSnippet('\\cite{#{key}}', false)}>{$t('引用')}</Item><Item disabled={!text} onClick={() => editor.insertSnippet('\\ref{#{key}}', false)}>{$t('相互参照')}</Item>
          <Item disabled={!text} onClick={() => editor.insertSnippet('\\footnote{#{}}', false)}>{$t('脚注')}</Item><Item disabled={!text} onClick={() => editor.insert('\\tableofcontents\n')}>{$t('目次')}</Item>
        </Dropdown>
        <Dropdown hover className="mb" button={$t('表示')}>
          {LAYOUTS.map(l => <Item key={l.id} checked={layout === l.id} onClick={() => setLayout(l.id)}>{l.label}</Item>)}
          <Sep />
          <Item checked={!visual} onClick={() => editor.setVisual(false)}>{$t('コードエディタ')}</Item><Item checked={visual} onClick={() => editor.setVisual(true)}>{$t('ビジュアルエディタ')}</Item>
          <Sep /><Item checked={terminal} hint="Ctrl+J" onClick={toggleTerminal}>{$t('ターミナル')}</Item>
          <Sep /><Item disabled={!text} onClick={() => editor.run.foldAll()}>{$t('すべて折りたたむ')}</Item><Item disabled={!text} onClick={() => editor.run.unfoldAll()}>{$t('すべて展開')}</Item>
        </Dropdown>
        <Dropdown hover className="mb" button={$t('書式')}>
          <Item disabled={!text} hint="Ctrl+B" onClick={() => editor.wrap('\\textbf{', '}')}>{$t('太字')}</Item><Item disabled={!text} hint="Ctrl+I" onClick={() => editor.wrap('\\textit{', '}')}>{$t('斜体')}</Item>
          <Item disabled={!text} onClick={() => editor.wrap('\\underline{', '}')}>{$t('下線')}</Item><Item disabled={!text} onClick={() => editor.wrap('\\texttt{', '}')}>{$t('等幅')}</Item>
          <Sep /><Item disabled={!text} onClick={() => editor.list('itemize')}>{$t('箇条書き')}</Item><Item disabled={!text} onClick={() => editor.list('enumerate')}>{$t('番号付きリスト')}</Item>
          <Sep /><Head>{$t('段落スタイル')}</Head>{HEADINGS.map(([id, l]) => <Item key={id} disabled={!text} onClick={() => editor.setHeading(id)}>{l}</Item>)}
          <Sep /><Item disabled={!text} hint="Ctrl+/" onClick={() => editor.run.comment()}>{$t('コメントの切り替え')}</Item>
        </Dropdown>
        <Dropdown hover className="mb" button={$t('ヘルプ')}>
          <Item onClick={() => set({ modal: 'hotkeys' })}>{$t('キーボードショートカット')}</Item>
        </Dropdown>
      </nav>
      <div className="proj-name">
        <Dropdown className="mb name" button={<><span>{p.name}</span><ChevronDown size={14} /></>}>
          <Item icon={<Pencil size={15} />} onClick={renameProject}>{$t('名前を変更')}</Item>
          <Item icon={<Gear size={15} />} onClick={() => set({ modal: 'settings', settingsTab: 'compiler' })}>{$t('コンパイラの設定')}</Item>
        </Dropdown>
      </div>
      <div className="top-right">
        {compiling && layout !== 'both' && layout !== 'pdf' && <span className="spin" />}
        {layout === 'editor' || layout === 'detached' ? <button className="recompile solo" onClick={() => compile()} disabled={compiling}>{$t('再コンパイル')}</button> : null}
        <button className={'mb' + (history ? ' on' : '')} onClick={async () => { await editor.flush(); set({ history: !history }) }}><HistoryIcon size={16} />{' '}{$t('履歴')}</button>
        <Dropdown className="mb" align="right" button={<><Columns2 size={16} />{' '}{$t('レイアウト')}</>}>
          {LAYOUTS.map(l => <Item key={l.id} checked={layout === l.id} onClick={() => setLayout(l.id)}>{l.label}</Item>)}
        </Dropdown>
      </div>
    </header>
  )
}

function Rail() {
  const { rail, history, terminal } = useStore()
  const tog = (r: 'files' | 'search') => set({ rail: rail === r && !history ? null : r, history: false })
  const b = (r: 'files' | 'search', label: string, I: typeof Files) => <button className={rail === r && !history ? 'on' : ''} title={label} aria-label={label} onClick={() => tog(r)}><I size={20} /></button>
  return (
    <nav className="rail">
      {b('files', $t('ファイルツリー'), Files)}{b('search', $t('プロジェクト内検索'), Search)}
      <span className="flex" />
      <button className={terminal ? 'on' : ''} title={$t('ターミナル (Ctrl+J)')} aria-label={$t('ターミナル (Ctrl+J)')} onClick={toggleTerminal}><SquareTerminal size={20} /></button>
      <button title={$t('キーボードショートカット')} aria-label={$t('キーボードショートカット')} onClick={() => set({ modal: 'hotkeys' })}><CircleHelp size={20} /></button>
      <button title={$t('設定')} aria-label={$t('設定')} onClick={() => set({ modal: 'settings' })}><Gear size={20} /></button>
    </nav>
  )
}

const HEADINGS: [string, string][] = [['', $t('標準テキスト')], ['chapter', $t('章 (chapter)')], ['section', $t('節 (section)')], ['subsection', $t('小節 (subsection)')], ['subsubsection', $t('小々節 (subsubsection)')], ['paragraph', $t('段落 (paragraph)')], ['subparagraph', $t('小段落 (subparagraph)')]]

function EditorPane() {
  const { doc, visual, symbols, dirty, terminal } = useStore()
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => { editor.mount(host.current!) }, [])
  const tex = doc?.kind === 'text' && /\.(tex|ltx)$/i.test(doc.path)
  return (
    <section className="pane" aria-label={$t('エディタ')}>
      <div className="crumbs">
        {doc ? doc.path.split('/').map((s, i, a) => <span key={i}>{i > 0 && <ChevronRight size={13} />}{i === a.length - 1 ? <b>{s}</b> : s}</span>) : <span className="dim">{$t('ファイルが選択されていません')}</span>}
        {doc?.kind === 'text' && <span className="save-state">{dirty ? $t('保存中…') : $t('保存済み')}</span>}
      </div>
      {doc?.kind === 'text' && <div className="toolbar ed-bar">
        {tex && <div className="seg" role="group" aria-label={$t('エディタの種類')}>
          <button className={!visual ? 'on' : ''} onClick={() => editor.setVisual(false)}>{$t('コード')}</button><button className={visual ? 'on' : ''} onClick={() => editor.setVisual(true)}>{$t('ビジュアル')}</button>
        </div>}
        <Tb t={$t('元に戻す (Ctrl+Z)')} I={Undo2} f={() => editor.run.undo()} /><Tb t={$t('やり直し (Ctrl+Y)')} I={Redo2} f={() => editor.run.redo()} />
        {tex && <>
          <HeadingMenu />
          <Dropdown title={$t('数式を挿入')} button={<><Sigma size={16} /><ChevronDown size={12} /></>}>
            <Item onClick={() => editor.wrap('$', '$')}>{$t('インライン数式')}</Item><Item onClick={() => editor.insertSnippet('\\[\n\t#{}\n\\]')}>{$t('ディスプレイ数式')}</Item><Item onClick={() => editor.insertSnippet(S.sub[0])}>{$t('番号付き数式')}</Item><Item onClick={() => editor.insertSnippet(S.sub[1])}>{$t('複数行の数式 (align)')}</Item>
          </Dropdown>
          <i className="vr" />
          <FlexTools />
        </>}
        {!tex && <span className="flex" />}
        <Tb t={$t('検索と置換 (Ctrl+F)')} I={Search} f={() => editor.run.find()} />
      </div>}
      <div className="pane-body ed-body">
        <div className="cm-host" ref={host} style={{ display: doc?.kind === 'text' ? 'block' : 'none' }} />
        {doc && doc.kind !== 'text' && <FilePreview key={doc.path} path={doc.path} kind={doc.kind} size={doc.size} />}
        {!doc && <div className="pdf-empty">{$t('左のファイルツリーからファイルを選んでください')}</div>}
      </div>
      {symbols && tex && <SymbolPalette />}
      {terminal && <TerminalPanel />}
      <div className="status"><button className={terminal ? 'on' : ''} title={$t('ターミナル (Ctrl+J)')} onClick={toggleTerminal}><SquareTerminal size={13} /> {$t('ターミナル')}</button><span className="flex" />{doc?.kind === 'text' && <StatusBar />}</div>
    </section>
  )
}
const Tb = ({ t, I, f, on }: { t: string; I: typeof Bold; f: () => void; on?: boolean }) => <button className={'icon-btn' + (on ? ' on' : '')} title={t} aria-label={t} onMouseDown={e => e.preventDefault()} onClick={f}><I size={16} /></button>

interface Tool { t: string; I: typeof Bold; f: () => void; on?: boolean }
function FlexTools() {
  const symbols = useStore(s => s.symbols)
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(ref.current!)
    return () => ro.disconnect()
  }, [])
  const tools: Tool[] = [
    { t: $t('太字 (Ctrl+B)'), I: Bold, f: () => editor.wrap('\\textbf{', '}') },
    { t: $t('斜体 (Ctrl+I)'), I: Italic, f: () => editor.wrap('\\textit{', '}') },
    { t: $t('記号パレット'), I: Omega, on: symbols, f: () => set({ symbols: !symbols }) },
    { t: $t('リンクを挿入'), I: Link, f: () => set({ modal: 'link' }) },
    { t: $t('相互参照を挿入'), I: Tag, f: () => editor.insertSnippet('\\ref{#{key}}', false) },
    { t: $t('引用を挿入'), I: BookMarked, f: () => editor.insertSnippet('\\cite{#{key}}', false) },
    { t: $t('図を挿入'), I: Image, f: () => set({ modal: 'figure' }) },
    { t: $t('表を挿入'), I: Table, f: () => set({ modal: 'table' }) },
    { t: $t('箇条書き'), I: List, f: () => editor.list('itemize') },
    { t: $t('番号付きリスト'), I: ListOrdered, f: () => editor.list('enumerate') },
    { t: $t('等幅'), I: Code, f: () => editor.wrap('\\texttt{', '}') },
    { t: $t('引用文'), I: MessageSquareQuote, f: () => editor.insertSnippet('\\begin{quote}\n\t#{}\n\\end{quote}') },
    { t: $t('中央揃え'), I: AlignCenter, f: () => editor.insertSnippet('\\begin{center}\n\t#{}\n\\end{center}') }
  ]
  const fit = w >= tools.length * 30 ? tools.length : Math.max(0, Math.floor((w - 32) / 30))
  return <div className="flex-tools" ref={ref}>
    {tools.slice(0, fit).map(x => <Tb key={x.t} {...x} />)}
    {fit < tools.length && <Dropdown title={$t('その他')} button={<MoreHorizontal size={16} />}>{tools.slice(fit).map(x => <Item key={x.t} icon={<x.I size={15} />} onClick={x.f}>{x.t}</Item>)}</Dropdown>}
  </div>
}

function HeadingMenu() {
  const cur = useSyncExternalStore(editor.subscribe, () => {
    const v = editor.view
    if (!v) return ''
    return /^\s*\\(chapter|(?:sub){0,2}section|(?:sub)?paragraph)\*?\{/.exec(v.state.doc.lineAt(v.state.selection.main.head).text)?.[1] ?? ''
  })
  return <Dropdown className="heading-btn" title={$t('段落スタイル')} button={<><span>{HEADINGS.find(h => h[0] === cur)?.[1].replace(/ \(.*/, '')}</span><ChevronDown size={13} /></>}>
    {HEADINGS.map(([id, l]) => <Item key={id} checked={id === cur} onClick={() => editor.setHeading(id)}>{l}</Item>)}
  </Dropdown>
}
function StatusBar() {
  const line = useSyncExternalStore(editor.subscribe, () => { const c = editor.cursor(); return $t('{0} 行、{1} 列', c.line, c.column + 1) })
  const sel = useSyncExternalStore(editor.subscribe, () => { const v = editor.view; return v ? v.state.selection.ranges.reduce((n, r) => n + r.to - r.from, 0) : 0 })
  return <><span>{line}</span>{sel > 0 && <span>{$t('{0} 文字選択中', sel)}</span>}</>
}

function FilePreview({ path, kind, size }: { path: string; kind: string; size?: number }) {
  const id = useStore(s => s.project!.id)
  const [url, setUrl] = useState('')
  const [pdf, setPdf] = useState<Uint8Array | null>(null)
  const [dim, setDim] = useState('')
  const ctl = useRef<Controls | null>(null)
  useEffect(() => {
    let live = true, u = ''
    if (kind === 'image') void attempt(imageUrl(id, path)).then(x => { if (!x) return; if (live) setUrl((u = x)); else URL.revokeObjectURL(x) })
    if (kind === 'pdf') void attempt(api.readBinary(id, path)).then(d => live && d && setPdf(d))
    return () => { live = false; if (u) URL.revokeObjectURL(u) }
  }, [id, path, kind])
  const [noop] = useState(() => () => {})
  return (
    <div className="preview">
      {kind === 'image' && url && <div className="img-wrap"><img src={url} alt={baseName(path)} onLoad={e => setDim(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight} px`)} /></div>}
      {kind === 'pdf' && <div className="pdf-prev"><PdfView data={pdf} zoomRef={ctl} onPage={noop} onScale={noop} /></div>}
      {kind === 'binary' && <div className="pdf-empty">{$t('このファイルはプレビューできません{0}', size ? ` (${Math.ceil(size / 1024)} KB)` : '')}</div>}
      <div className="preview-foot"><span className="dim">{path}{dim && $t(' ・ {0}', dim)}</span><span className="flex" /><button className="btn secondary small" onClick={() => attempt(api.downloadFile(id, path))}>{$t('ダウンロード')}</button></div>
    </div>
  )
}
