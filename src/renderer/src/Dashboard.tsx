import { useEffect, useMemo, useState } from 'react'
import { Archive, ArchiveRestore, Copy, Download, FileArchive, FileText, FolderOpen, ChevronDown, Globe, Fish, Pencil, Plus, Search, Settings as Gear, Trash2, X } from 'lucide-react'
import type { Project } from '../../shared/types'
import { api, bridge } from './api'
import { SettingsModal } from './Modals'
import { saveSettings, set, useStore } from './store'
import { attempt, confirm, contextMenu, Dropdown, Head, Item, prompt, Sep, toast } from './ui'
import { $t, lang, locale } from './i18n'
import { LANGUAGES } from '../../shared/i18n'

type Row = Project & { missing: boolean }
type Filter = 'active' | 'archived' | 'trashed'
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'active', label: $t('すべてのプロジェクト') },
  { id: 'archived', label: $t('アーカイブ済みプロジェクト') },
  { id: 'trashed', label: $t('ゴミ箱') }
]
const ago = (t: number) => {
  const s = (Date.now() - t) / 1000
  if (s < 60) return $t('たった今')
  if (s < 3600) return $t('{0} 分前', Math.floor(s / 60))
  if (s < 86400) return $t('{0} 時間前', Math.floor(s / 3600))
  if (s < 86400 * 30) return $t('{0} 日前', Math.floor(s / 86400))
  return new Date(t).toLocaleDateString(locale)
}

export function Dashboard() {
  const [rows, setRows] = useState<Row[]>([])
  const [filter, setFilter] = useState<Filter>('active')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<{ key: 'name' | 'updated'; asc: boolean }>({ key: 'updated', asc: false })
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [tex, setTex] = useState<{ bin: string; ok: boolean } | null>(null)
  const modal = useStore(s => s.modal)
  const reload = async () => { const r = await attempt(api.listProjects()); if (r) setRows(r as Row[]) }
  useEffect(() => { void reload(); void api.texInfo().then(setTex) }, [])
  useEffect(() => setSel(new Set()), [filter])

  const shown = useMemo(() => rows
    .filter(r => r.state === filter && r.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (sort.asc ? 1 : -1) * (sort.key === 'name' ? a.name.localeCompare(b.name, 'ja', { numeric: true }) : a.updated - b.updated)), [rows, filter, q, sort])
  const open = (p: { id: string } | null | undefined) => { if (p) location.hash = '#/project/' + p.id }
  const create = async (title: string, template: string) => {
    const name = await prompt(title, '', { ok: $t('作成'), message: $t('プロジェクト名') })
    if (name) open(await attempt(api.createProject(name, template)))
  }
  const each = async (ids: Iterable<string>, f: (id: string) => Promise<unknown>) => {
    for (const id of ids) await attempt(f(id))
    setSel(new Set())
    await reload()
  }
  const setState = (ids: Iterable<string>, state: Filter) => each(ids, id => api.patchProject(id, { state }))
  const destroy = async (list: Row[]) => {
    const ext = list.some(p => !p.managed)
    if (await confirm($t('完全に削除しますか?'), <>
      <p>{$t('次のプロジェクトを削除します。変更履歴も失われます。')}</p><ul>{list.map(p => <li key={p.id}>{p.name}</li>)}</ul>
      <p>{$t('フォルダは Windows のごみ箱へ移動します。')}{ext && $t('外部から開いたフォルダの中身は削除されず、一覧から外れるだけです。')}</p>
    </>, { ok: $t('削除'), danger: true })) await each(list.map(p => p.id), api.deleteProject)
  }
  const copy = async (p: Row) => {
    const n = await prompt($t('プロジェクトをコピー'), p.name + $t(' (コピー)'), { ok: $t('コピー') })
    if (n && await attempt(api.copyProject(p.id, n))) await reload()
  }
  const rename = async (p: Row) => {
    const n = await prompt($t('プロジェクト名を変更'), p.name, { ok: $t('変更') })
    if (n && await attempt(api.renameProject(p.id, n))) await reload()
  }
  const menu = (p: Row) => <>
    <Item icon={<FolderOpen size={15} />} onClick={() => open(p)} disabled={p.missing}>{$t('開く')}</Item>
    <Item icon={<Pencil size={15} />} onClick={() => rename(p)}>{$t('名前を変更')}</Item>
    <Item icon={<Copy size={15} />} onClick={() => copy(p)} disabled={p.missing}>{$t('コピー')}</Item>
    <Item icon={<Download size={15} />} onClick={() => attempt(api.exportZip(p.id))} disabled={p.missing}>{$t('.zip でダウンロード')}</Item>
    <Item icon={<FolderOpen size={15} />} onClick={() => attempt(api.reveal(p.id))} disabled={p.missing}>{$t('エクスプローラーで表示')}</Item>
    <Sep />
    {p.state === 'active'
      ? <><Item icon={<Archive size={15} />} onClick={() => setState([p.id], 'archived')}>{$t('アーカイブ')}</Item><Item icon={<Trash2 size={15} />} onClick={() => setState([p.id], 'trashed')}>{$t('ゴミ箱へ移動')}</Item></>
      : <><Item icon={<ArchiveRestore size={15} />} onClick={() => setState([p.id], 'active')}>{$t('復元')}</Item><Item danger icon={<Trash2 size={15} />} onClick={() => destroy([p])}>{$t('完全に削除')}</Item></>}
  </>
  const selected = shown.filter(r => sel.has(r.id))
  const th = (key: 'name' | 'updated', label: string) => (
    <button className="th" onClick={() => setSort({ key, asc: sort.key === key ? !sort.asc : key === 'name' })}>{label}{sort.key === key && (sort.asc ? ' ↑' : ' ↓')}</button>
  )
  return (
    <div className="dash" onDrop={async e => {
      const f = [...e.dataTransfer.files].filter(f => /\.zip$/i.test(f.name))
      for (const x of f) if (await attempt(api.importZip(bridge.pathOf(x)))) toast($t('{0} を取り込みました', x.name))
      if (f.length) await reload()
    }}>
      <header className="dash-top">
        <div className="brand"><Fish size={20} /> Yu-TeX</div>
        <span className="flex" />
        <Dropdown className="mb" align="right" title="言語 / Language" button={<><Globe size={16} /> {LANGUAGES.find(l => l.id === lang)?.label}<ChevronDown size={13} /></>}>
          {LANGUAGES.map(l => <Item key={l.id} checked={l.id === lang} onClick={() => l.id !== lang && attempt(saveSettings({ language: l.id }))}>{l.label}</Item>)}
        </Dropdown>
        <button className="icon-btn" title={$t('設定')} aria-label={$t('設定')} onClick={() => set({ modal: 'settings', settingsTab: 'app' })}><Gear size={18} /></button>
      </header>
      <div className="dash-body">
        <aside className="dash-side">
          <Dropdown className="btn primary block" button={<><Plus size={16} />{' '}{$t('新規プロジェクト')}</>}>
            <Item onClick={() => create($t('空のプロジェクト'), 'blank')}>{$t('空のプロジェクト')}</Item>
            <Item onClick={() => create($t('空のプロジェクト(日本語)'), 'blank-ja')}>{$t('空のプロジェクト(日本語)')}</Item>
            <Item onClick={() => create($t('サンプルプロジェクト'), 'example')}>{$t('サンプルプロジェクト')}</Item>
            <Item icon={<FileArchive size={15} />} onClick={async () => open(await attempt(api.importZip()))}>{$t('プロジェクトをアップロード (.zip)')}</Item>
            <Item icon={<FolderOpen size={15} />} onClick={async () => open(await attempt(api.openFolder()))}>{$t('既存のフォルダを開く')}</Item>
            <Sep /><Head>{$t('テンプレート')}</Head>
            <Item onClick={() => create($t('日本語論文 (LuaLaTeX)'), 'lualatex-ja')}>{$t('日本語論文 (LuaLaTeX + jlreq)')}</Item>
            <Item onClick={() => create($t('日本語論文 (upLaTeX)'), 'uplatex-ja')}>{$t('日本語論文 (upLaTeX + jsarticle)')}</Item>
            <Item onClick={() => create($t('日本語レポート・学位論文'), 'report-ja')}>{$t('日本語レポート・学位論文')}</Item>
            <Item onClick={() => create($t('スライド'), 'beamer-ja')}>{$t('スライド (Beamer)')}</Item>
          </Dropdown>
          <nav>{FILTERS.map(f => <button key={f.id} className={filter === f.id ? 'on' : ''} onClick={() => setFilter(f.id)}>{f.label}<span>{rows.filter(r => r.state === f.id).length}</span></button>)}</nav>
        </aside>
        <main className="dash-main">
          {tex && !tex.ok && <div className="notice warn">{$t('TeX Live が見つかりません。TeX Live をインストールするか、')}<button className="link" onClick={() => set({ modal: 'settings', settingsTab: 'app' })}>{$t('設定')}</button>{$t('で bin フォルダを指定してください。')}</div>}
          <div className="dash-head">
            <h1>{FILTERS.find(f => f.id === filter)!.label}</h1>
            {selected.length > 0 && <div className="row">
              {filter === 'active'
                ? <><button className="btn secondary" onClick={() => setState(sel, 'archived')}><Archive size={15} />{' '}{$t('アーカイブ')}</button><button className="btn secondary" onClick={() => setState(sel, 'trashed')}><Trash2 size={15} />{' '}{$t('ゴミ箱')}</button></>
                : <><button className="btn secondary" onClick={() => setState(sel, 'active')}>{$t('復元')}</button><button className="btn danger" onClick={() => destroy(selected)}>{$t('完全に削除')}</button></>}
            </div>}
          </div>
          <div className="search-box"><Search size={16} /><input aria-label={$t('プロジェクトを検索')} placeholder={$t('プロジェクトを検索…')} value={q} onChange={e => setQ(e.target.value)} />{q && <button className="icon-btn" aria-label={$t('クリア')} onClick={() => setQ('')}><X size={14} /></button>}</div>
          <div className="table">
            <div className="tr head">
              <input type="checkbox" aria-label={$t('すべて選択')} checked={shown.length > 0 && selected.length === shown.length} onChange={e => setSel(new Set(e.target.checked ? shown.map(r => r.id) : []))} />
              {th('name', $t('タイトル'))}<span>{$t('保存場所')}</span>{th('updated', $t('最終更新'))}<span>{$t('操作')}</span>
            </div>
            {shown.map(p => (
              <div className="tr" key={p.id} onContextMenu={e => contextMenu(e, menu(p))}>
                <input type="checkbox" aria-label={$t('{0} を選択', p.name)} checked={sel.has(p.id)} onChange={e => { const n = new Set(sel); e.target.checked ? n.add(p.id) : n.delete(p.id); setSel(n) }} />
                <button className="link title" disabled={p.missing} onClick={() => open(p)}><FileText size={15} /> {p.name}</button>
                <span className="dim path" title={p.path}>{p.missing ? $t('フォルダが見つかりません') : p.managed ? $t('Yu-TeX フォルダ') : p.path}</span>
                <span className="dim" title={new Date(p.updated).toLocaleString(locale)}>{ago(p.updated)}</span>
                <span className="row">
                  <button className="icon-btn" title={$t('コピー')} aria-label={$t('コピー')} disabled={p.missing} onClick={() => copy(p)}><Copy size={15} /></button>
                  <button className="icon-btn" title={$t('.zip でダウンロード')} aria-label={$t('.zip でダウンロード')} disabled={p.missing} onClick={() => attempt(api.exportZip(p.id))}><Download size={15} /></button>
                  {p.state === 'active'
                    ? <button className="icon-btn" title={$t('ゴミ箱へ移動')} aria-label={$t('ゴミ箱へ移動')} onClick={() => setState([p.id], 'trashed')}><Trash2 size={15} /></button>
                    : <button className="icon-btn" title={$t('復元')} aria-label={$t('復元')} onClick={() => setState([p.id], 'active')}><ArchiveRestore size={15} /></button>}
                </span>
              </div>
            ))}
            {!shown.length && <div className="empty">{q ? $t('一致するプロジェクトはありません') : filter === 'active' ? $t('「新規プロジェクト」から始めましょう。.zip をここにドロップして取り込むこともできます。') : $t('プロジェクトはありません')}</div>}
          </div>
        </main>
      </div>
      {modal === 'settings' && <SettingsModal />}
    </div>
  )
}
