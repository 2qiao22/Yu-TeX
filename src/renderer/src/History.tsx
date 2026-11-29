import { useEffect, useRef, useState } from 'react'
import { EditorState } from '@codemirror/state'
import { EditorView, lineNumbers } from '@codemirror/view'
import { unifiedMergeView } from '@codemirror/merge'
import { MoreVertical, RotateCcw, Tag, X } from 'lucide-react'
import { FONT_STACKS, type HistoryVersion } from '../../shared/types'
import { api, extOf, isTex } from './api'
import { bibLanguage, latexLanguage, themeExt } from './cm/latex'
import { editor } from './cm/editor'
import { get, refreshTree, set, useStore } from './store'
import { attempt, confirm, Dropdown, Item, prompt, toast } from './ui'
import { $t, locale } from './i18n'

const OP = { edited: $t('編集@op'), added: $t('追加@op'), removed: $t('削除@op') }

export function HistoryView() {
  const id = useStore(s => s.project!.id)
  const settings = useStore(s => s.settings)
  const [list, setList] = useState<HistoryVersion[]>([])
  const [only, setOnly] = useState(false)
  const [cur, setCur] = useState('')
  const [files, setFiles] = useState<string[]>([])
  const [file, setFile] = useState('')
  const [binary, setBinary] = useState(false)
  const host = useRef<HTMLDivElement>(null)
  const load = async () => {
    const l = await attempt(api.historyList(id))
    if (l) { setList(l); setCur(c => (l.some(v => v.id === c) ? c : l[0]?.id ?? '')) }
  }
  useEffect(() => { void load() }, [id])
  const v = list.find(x => x.id === cur)
  useEffect(() => {
    if (!v) return
    void attempt(api.historyFiles(id, v.id)).then(f => {
      if (!f) return
      setFiles([...new Set([...v.changed.map(c => c.path), ...f])].sort())
      setFile(x => (v.changed.some(c => c.path === x) ? x : v.changed[0]?.path ?? f[0] ?? ''))
    })
  }, [cur, list])
  useEffect(() => {
    if (!v || !file || !host.current) return
    let view: EditorView | undefined, live = true
    void attempt(api.historyDiff(id, v.id, file)).then(d => {
      if (!d || !live || !host.current) return
      setBinary(d.binary)
      if (d.binary) return
      view = new EditorView({
        parent: host.current,
        state: EditorState.create({
          doc: d.after || d.before,
          extensions: [
            lineNumbers(), EditorView.lineWrapping, EditorState.readOnly.of(true), EditorView.editable.of(false), themeExt(settings.editorTheme),
            isTex(file) ? latexLanguage : extOf(file) === 'bib' ? bibLanguage : [],
            EditorView.theme({ '.cm-scroller': { fontFamily: FONT_STACKS[settings.fontFamily]?.css, fontSize: settings.fontSize + 'px', lineHeight: '1.6' } }),
            d.before && d.after
              ? unifiedMergeView({ original: d.before, mergeControls: false, gutter: true, collapseUnchanged: { margin: 4, minSize: 8 } })
              : EditorView.editorAttributes.of({ class: d.after ? 'all-added' : 'all-removed' })
          ]
        })
      })
      // 最初の変更箇所へ
      requestAnimationFrame(() => host.current?.querySelector('.cm-changedLine, .cm-deletedChunk')?.scrollIntoView({ block: 'center' }))
    })
    return () => { live = false; view?.destroy() }
  }, [cur, file, list])

  const after = async (msg: string) => { await refreshTree(); await editor.reloadExternal(); await load(); toast(msg) }
  const restoreFile = async () => {
    if (!v || !await confirm($t('このファイルを復元しますか?'), $t('{0} を {1} の状態に戻します。現在の状態も履歴に残ります。', file, fmt(v.time)), { ok: $t('復元') })) return
    await editor.flush()
    await attempt(api.historyRestoreFile(id, v.id, file).then(() => after($t('ファイルを復元しました'))))
  }
  const restoreAll = async (v: HistoryVersion) => {
    if (!await confirm($t('プロジェクト全体を復元しますか?'), $t('すべてのファイルを {0} の状態に戻します。現在の状態も履歴に残ります。', fmt(v.time)), { ok: $t('復元') })) return
    await editor.flush()
    await attempt(api.historyRestoreAll(id, v.id).then(() => after($t('プロジェクトを復元しました'))))
    if (get().doc && !get().index.files.includes(get().doc!.path)) set({ doc: null })
  }
  const label = async (v: HistoryVersion) => {
    const t = await prompt($t('バージョンにラベルを付ける'), v.label ?? '', { ok: $t('保存') })
    if (t) { await attempt(api.historyLabel(id, v.id, t)); await load() }
  }
  const shown = list.filter(x => !only || x.label)
  let day = ''
  return (
    <div className="history">
      <div className="h-files">
        <div className="side-head"><span>{$t('ファイル')}</span></div>
        {files.map(f => { const c = v?.changed.find(c => c.path === f); return <button key={f} className={'tree-row' + (f === file ? ' cur sel' : '')} onClick={() => setFile(f)}><span className="nm">{f}</span>{c && <span className={'op ' + c.op}>{OP[c.op]}</span>}</button> })}
      </div>
      <div className="h-diff">
        <div className="crumbs"><b>{file}</b>{v && <span className="dim">{$t('{0} の変更', fmt(v.time))}</span>}<span className="flex" />
          {v && files.includes(file) && v.changed.find(c => c.path === file)?.op !== 'removed' && <button className="btn secondary small" onClick={restoreFile}><RotateCcw size={14} />{' '}{$t('このファイルを復元')}</button>}
          <button className="icon-btn" aria-label={$t('履歴を閉じる')} title={$t('履歴を閉じる')} onClick={() => set({ history: false })}><X size={17} /></button></div>
        <div className="h-view" ref={host} style={{ display: binary ? 'none' : undefined }} />
        {binary && <div className="pdf-empty">{$t('バイナリファイルの差分は表示できません')}</div>}
      </div>
      <div className="h-list">
        <div className="log-tabs"><button className={!only ? 'on' : ''} onClick={() => setOnly(false)}>{$t('すべての履歴')}</button><button className={only ? 'on' : ''} onClick={() => setOnly(true)}>{$t('ラベル')}</button></div>
        <div className="h-scroll">
          {shown.map(x => {
            const d = new Date(x.time).toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })
            const head = d !== day
            day = d
            return <div key={x.id}>
              {head && <div className="h-day">{d}</div>}
              <div className={'h-item' + (x.id === cur ? ' on' : '')}>
                <button className="h-main" onClick={() => setCur(x.id)}>
                  <b>{new Date(x.time).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</b>
                  {x.label && <span className="h-label"><Tag size={12} /> {x.label}</span>}
                  {x.changed.slice(0, 5).map(c => <span key={c.path} className="h-ch">{OP[c.op]}: {c.path}</span>)}
                  {x.changed.length > 5 && <span className="h-ch">{$t('ほか {0} 件', x.changed.length - 5)}</span>}
                </button>
                <Dropdown align="right" title={$t('操作')} button={<MoreVertical size={15} />}>
                  <Item onClick={() => label(x)}>{x.label ? $t('ラベルを編集') : $t('このバージョンにラベルを付ける')}</Item>
                  {x.label && <Item onClick={async () => { await attempt(api.historyLabel(id, x.id, '')); await load() }}>{$t('ラベルを削除')}</Item>}
                  <Item onClick={() => restoreAll(x)}>{$t('プロジェクトをこのバージョンに復元')}</Item>
                </Dropdown>
              </div>
            </div>
          })}
          {!shown.length && <div className="empty">{only ? $t('ラベルの付いたバージョンはありません') : $t('履歴はまだありません')}</div>}
        </div>
      </div>
    </div>
  )
}
const fmt = (t: number) => new Date(t).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
