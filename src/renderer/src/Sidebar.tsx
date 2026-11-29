import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Book, CaseSensitive, File, FileCode, FileImage, FilePlus, FileText, Folder, FolderOpen, FolderPlus, Regex, Upload, WholeWord } from 'lucide-react'
import type { SearchHit, TreeNode } from '../../shared/types'
import { api, baseName, bridge, dirName, extOf, isImage } from './api'
import { editor } from './cm/editor'
import { outline, type OutlineItem } from './cm/latex'
import { get, patchProject, refreshTree, set, useStore } from './store'
import { attempt, Caret, confirm, contextMenu, Item, prompt, Sep, toast, usePersist, useDrag } from './ui'
import { $t } from './i18n'

const icon = (n: TreeNode, open: boolean) => {
  if (n.dir) return open ? <FolderOpen size={16} /> : <Folder size={16} />
  const e = extOf(n.name)
  if (e === 'tex') return <FileText size={16} />
  if (e === 'bib') return <Book size={16} />
  if (isImage(n.name) || e === 'pdf' || e === 'eps') return <FileImage size={16} />
  if (['sty', 'cls', 'bst'].includes(e)) return <FileCode size={16} />
  return <File size={16} />
}
const TYPE = 'application/x-yu-tex'

export async function newFile(dir: string) {
  const p = get().project!
  const n = await prompt($t('新規ファイル'), 'name.tex', { ok: $t('作成'), selectStem: true, message: dir ? $t('{0}/ に作成します', dir) : undefined })
  if (!n) return
  const path = await attempt(api.createFile(p.id, dir, n))
  if (path) { await refreshTree(); await editor.open(path) }
}
export async function newFolder(dir: string) {
  const n = await prompt($t('新規フォルダ'), '', { ok: $t('作成'), message: $t('フォルダ名') })
  if (n && await attempt(api.createFolder(get().project!.id, dir, n))) await refreshTree()
}
export async function uploadFiles(dir: string) {
  const r = await attempt(api.pickUpload(get().project!.id, dir))
  if (r?.length) { await refreshTree(); toast($t('{0} 件のファイルを追加しました', r.length)) }
}
export const currentDir = () => {
  const s = get().selected[0]
  if (!s) return ''
  const find = (ns: TreeNode[]): TreeNode | undefined => ns.flatMap(n => (n.path === s ? [n] : n.children ? [find(n.children)] : [])).find(Boolean)
  return find(get().tree)?.dir ? s : dirName(s)
}
async function move(from: string, to: string) {
  if (from === to) return
  const p = get().project!
  await editor.flush()
  const open = get().doc?.path
  const r = await attempt(api.move(p.id, from, to))
  if (!r) return
  editor.forget(from)
  set({ project: await api.getProject(p.id) })
  await refreshTree()
  if (open && (open === from || open.startsWith(from + '/'))) await editor.open(r + open.slice(from.length))
}
async function remove(paths: string[]) {
  const p = get().project!
  if (!await confirm($t('削除しますか?'), <><ul>{paths.map(x => <li key={x}>{x}</li>)}</ul><p>{$t('ファイルは Windows のごみ箱へ移動します。')}</p></>, { ok: $t('削除'), danger: true })) return
  await editor.flush()
  await attempt(api.remove(p.id, paths))
  paths.forEach(x => editor.forget(x))
  const d = get().doc
  if (d && paths.some(x => d.path === x || d.path.startsWith(x + '/'))) set({ doc: null })
  set({ selected: [] })
  await refreshTree()
}

export function FileTree() {
  const { tree, selected, doc, project } = useStore()
  const [closed, setClosed] = usePersist<Record<string, boolean>>('tree-' + project!.id, {})
  const [over, setOver] = useState<string | null>(null)
  const flatPaths = useMemo(() => {
    const out: string[] = []
    const w = (ns: TreeNode[]) => ns.forEach(n => { out.push(n.path); if (n.dir && !closed[n.path]) w(n.children!) })
    w(tree)
    return out
  }, [tree, closed])
  const drop = async (e: React.DragEvent, dir: string) => {
    e.preventDefault()
    e.stopPropagation()
    setOver(null)
    const own = e.dataTransfer.getData(TYPE)
    if (own) { for (const f of JSON.parse(own) as string[]) await move(f, (dir ? dir + '/' : '') + baseName(f)); return }
    const files = [...e.dataTransfer.files].map(f => bridge.pathOf(f)).filter(Boolean)
    if (files.length && await attempt(api.upload(project!.id, dir, files))) { await refreshTree(); toast($t('{0} 件のファイルを追加しました', files.length)) }
  }
  const rename = async (n: TreeNode) => {
    const v = await prompt($t('名前を変更'), n.name, { ok: $t('変更'), selectStem: !n.dir })
    if (v && v !== n.name) await move(n.path, (dirName(n.path) ? dirName(n.path) + '/' : '') + v)
  }
  const menu = (n: TreeNode) => {
    const targets = selected.includes(n.path) ? selected : [n.path]
    const dir = n.dir ? n.path : dirName(n.path)
    return <>
      {targets.length === 1 && <Item onClick={() => rename(n)} hint="F2">{$t('名前を変更')}</Item>}
      {!n.dir && targets.length === 1 && <Item onClick={() => attempt(api.downloadFile(project!.id, n.path))}>{$t('ダウンロード')}</Item>}
      {/\.(tex|ltx)$/i.test(n.name) && <Item onClick={() => patchProject({ mainDoc: n.path }).then(() => toast($t('メイン文書を {0} に設定しました', n.path)))}>{$t('メイン文書に設定')}</Item>}
      <Item onClick={() => attempt(api.reveal(project!.id, n.path))}>{$t('エクスプローラーで表示')}</Item>
      <Item danger onClick={() => remove(targets)} hint="Del">{$t('削除')}</Item>
      <Sep />
      <Item onClick={() => newFile(dir)}>{$t('新規ファイル')}</Item><Item onClick={() => newFolder(dir)}>{$t('新規フォルダ')}</Item><Item onClick={() => uploadFiles(dir)}>{$t('アップロード')}</Item>
    </>
  }
  const click = (e: React.MouseEvent, n: TreeNode) => {
    if (e.ctrlKey) { set({ selected: selected.includes(n.path) ? selected.filter(x => x !== n.path) : [...selected, n.path] }); return }
    if (e.shiftKey && selected[0]) {
      const a = flatPaths.indexOf(selected[0]), b = flatPaths.indexOf(n.path)
      set({ selected: a <= b ? flatPaths.slice(a, b + 1) : flatPaths.slice(b, a + 1).reverse() })
      return
    }
    set({ selected: [n.path] })
    if (n.dir) setClosed({ ...closed, [n.path]: !closed[n.path] })
    else void editor.open(n.path)
  }
  const render = (ns: TreeNode[], depth: number): React.ReactNode => ns.map(n => (
    <div key={n.path}>
      <button className={'tree-row' + (selected.includes(n.path) ? ' sel' : '') + (doc?.path === n.path ? ' cur' : '') + (over === n.path ? ' over' : '')}
        style={{ paddingLeft: 8 + depth * 14 }} draggable title={n.path} role="treeitem" aria-expanded={n.dir ? !closed[n.path] : undefined}
        onClick={e => click(e, n)} onContextMenu={e => contextMenu(e, menu(n))}
        onKeyDown={e => { if (e.key === 'F2') void rename(n); if (e.key === 'Delete') void remove(selected.includes(n.path) ? selected : [n.path]) }}
        onDragStart={e => e.dataTransfer.setData(TYPE, JSON.stringify(selected.includes(n.path) ? selected : [n.path]))}
        onDragOver={e => { if (n.dir) { e.preventDefault(); e.stopPropagation(); setOver(n.path) } }}
        onDragLeave={() => setOver(null)} onDrop={e => n.dir && drop(e, n.path)}>
        <span className="tw">{n.dir && <Caret open={!closed[n.path]} />}</span>{icon(n, !closed[n.path])}<span className="nm">{n.name}</span>
        {project!.mainDoc === n.path && <span className="main-badge" title={$t('メイン文書')}>main</span>}
      </button>
      {n.dir && !closed[n.path] && render(n.children!, depth + 1)}
    </div>
  ))
  return (
    <div className="side-sec tree-sec">
      <div className="side-head"><span>{$t('ファイルツリー')}</span>
        <button className="icon-btn" title={$t('新規ファイル')} aria-label={$t('新規ファイル')} onClick={() => newFile(currentDir())}><FilePlus size={16} /></button>
        <button className="icon-btn" title={$t('新規フォルダ')} aria-label={$t('新規フォルダ')} onClick={() => newFolder(currentDir())}><FolderPlus size={16} /></button>
        <button className="icon-btn" title={$t('アップロード')} aria-label={$t('アップロード')} onClick={() => uploadFiles(currentDir())}><Upload size={16} /></button>
      </div>
      <div className={'tree' + (over === '' ? ' over' : '')} role="tree" onClick={e => e.target === e.currentTarget && set({ selected: [] })}
        onDragOver={e => { e.preventDefault(); setOver('') }} onDragLeave={e => e.target === e.currentTarget && setOver(null)} onDrop={e => drop(e, '')}
        onContextMenu={e => contextMenu(e, <><Item onClick={() => newFile('')}>{$t('新規ファイル')}</Item><Item onClick={() => newFolder('')}>{$t('新規フォルダ')}</Item><Item onClick={() => uploadFiles('')}>{$t('アップロード')}</Item></>)}>
        {render(tree, 0)}
      </div>
    </div>
  )
}

export function Outline() {
  const doc = useStore(s => s.doc)
  const [open, setOpen] = usePersist('outline-open', true)
  const [h, setH] = usePersist('outline-h', 260)
  const [folded, setFolded] = useState<Set<string>>(new Set())
  const text = useSyncExternalStore(editor.subscribe, () => editor.text())
  const line = useSyncExternalStore(editor.subscribe, () => editor.cursor().line)
  const isTexDoc = doc?.kind === 'text' && /\.(tex|ltx)$/i.test(doc.path)
  const items = useMemo(() => (isTexDoc && open ? outline(text) : []), [text, isTexDoc, open])
  const current = useMemo(() => {
    let cur = 0
    const w = (xs: OutlineItem[]) => xs.forEach(x => { if (x.line <= line) cur = Math.max(cur, x.line); w(x.children) })
    w(items)
    return cur
  }, [items, line])
  const ref = useRef<HTMLDivElement>(null)
  const drag = useDrag((_x, y) => { const r = ref.current!.getBoundingClientRect(); setH(Math.max(60, Math.min(innerHeight - 260, r.bottom - y))) })
  const render = (xs: OutlineItem[], depth: number): React.ReactNode => xs.map((x, i) => {
    const key = `${depth}/${x.title}/${i}`
    return (
      <div key={key}>
        <div className={'ol-row' + (x.line === current ? ' cur' : '')} style={{ paddingLeft: 6 + depth * 14 }}>
          <button className="tw" aria-label={$t('開閉')} onClick={() => { const n = new Set(folded); n.has(key) ? n.delete(key) : n.add(key); setFolded(n) }}>{x.children.length > 0 && <Caret open={!folded.has(key)} />}</button>
          <button className="nm" title={x.title} onClick={() => editor.goto(x.line)}>{x.title}</button>
        </div>
        {!folded.has(key) && render(x.children, depth + 1)}
      </div>
    )
  })
  return (
    <div ref={ref} className="side-sec" style={{ height: open ? h : 'auto', flex: 'none' }}>
      {open && <div className="hsplit" onPointerDown={drag} />}
      <button className="side-head" onClick={() => setOpen(!open)} aria-expanded={open}><Caret open={open} /><span>{$t('ファイルのアウトライン')}</span></button>
      {open && <div className="outline">
        {render(items, 0)}
        {!items.length && <div className="empty small">{isTexDoc ? $t('このファイルには見出しがありません。\\section などを追加すると、ここに表示されます。') : $t('このファイルではアウトラインを表示できません')}</div>}
      </div>}
    </div>
  )
}

export function SearchPanel() {
  const [q, setQ] = useState('')
  const [o, setO] = useState({ caseSensitive: false, regexp: false, wholeWord: false })
  const [hits, setHits] = useState<SearchHit[] | null>(null)
  const [err, setErr] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { input.current?.focus(); input.current?.select() }, [])
  useEffect(() => {
    if (!q) { setHits(null); setErr(''); return }
    let live = true
    const t = setTimeout(async () => {
      try {
        await editor.flush()
        const r = await api.search(get().project!.id, q, o)
        if (live) { setHits(r); setErr('') }
      } catch { if (live) { setHits([]); setErr($t('正規表現が正しくありません')) } }
    }, 250)
    return () => { live = false; clearTimeout(t) }
  }, [q, o])
  const groups = useMemo(() => Object.entries(Object.groupBy(hits ?? [], h => h.file)) as [string, SearchHit[]][], [hits])
  const opt = (k: keyof typeof o, label: string, I: typeof Regex) => <button className={'icon-btn' + (o[k] ? ' on' : '')} title={label} aria-label={label} aria-pressed={o[k]} onClick={() => setO({ ...o, [k]: !o[k] })}><I size={16} /></button>
  return (
    <div className="side-sec grow">
      <div className="side-head"><span>{$t('プロジェクト内検索')}</span></div>
      <div className="search-panel">
        <div className="search-box"><input ref={input} aria-label={$t('プロジェクト内を検索')} placeholder={$t('検索')} value={q} onChange={e => setQ(e.target.value)} />
          {opt('caseSensitive', $t('大文字/小文字を区別'), CaseSensitive)}{opt('wholeWord', $t('単語単位'), WholeWord)}{opt('regexp', $t('正規表現'), Regex)}</div>
        <div className="hits">
          {err && <div className="empty small">{err}</div>}
          {hits && !err && <div className="hit-count">{$t('{0} ファイル中 {1} 件', groups.length, hits.length)}{hits.length >= 2000 && $t('(上限)')}</div>}
          {groups.map(([f, hs]) => <details key={f} open><summary>{f} <span>{hs.length}</span></summary>
            {hs.map((h, i) => <button key={i} className="hit" onClick={async () => { await editor.open(h.file); editor.goto(h.line, h.col, h.len) }}>
              <i>{h.line}</i>{h.text.slice(Math.max(0, h.col - 30), h.col)}<mark>{h.text.slice(h.col, h.col + h.len)}</mark>{h.text.slice(h.col + h.len, h.col + h.len + 80)}
            </button>)}
          </details>)}
        </div>
      </div>
    </div>
  )
}
