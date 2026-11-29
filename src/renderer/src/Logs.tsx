import { useState } from 'react'
import { ChevronDown, CircleAlert, Copy, Info, Trash2, TriangleAlert } from 'lucide-react'
import type { LogEntry } from '../../shared/types'
import { api } from './api'
import { editor } from './cm/editor'
import { set, useStore } from './store'
import { attempt, Caret, confirm, Dropdown, Item, toast } from './ui'
import { $t } from './i18n'

const LEVEL = { error: $t('エラー'), warning: $t('警告'), typesetting: $t('組版') }
const ICON = { error: CircleAlert, warning: TriangleAlert, typesetting: Info }
type Tab = 'all' | LogEntry['level']

export function Logs() {
  const { result, project, compiling } = useStore()
  const [tab, setTab] = useState<Tab>('all')
  const [raw, setRaw] = useState(false)
  const entries = result?.entries ?? []
  const count = (t: Tab) => (t === 'all' ? entries.length : entries.filter(e => e.level === t).length)
  const order = { error: 0, warning: 1, typesetting: 2 }
  const list = entries.filter(e => tab === 'all' || e.level === tab).map((e, i) => ({ e, i })).sort((a, b) => order[a.e.level] - order[b.e.level] || a.i - b.i)
  const go = async (e: LogEntry) => {
    if (!e.file) return
    await editor.open(e.file)
    editor.goto(e.line ?? 1)
  }
  return (
    <div className="logs">
      {result?.status === 'no-tex' && <Notice title={$t('TeX Live が見つかりません')} text={$t('TeX Live をインストールするか、設定 > アプリ で latexmk のあるフォルダを指定してください。')}><button className="btn secondary" onClick={() => set({ modal: 'settings', settingsTab: 'app' })}>{$t('設定を開く')}</button></Notice>}
      {result?.status === 'no-main' && <Notice title={$t('メイン文書がありません')} text={$t('\\documentclass を含む .tex ファイルを作成し、ファイルツリーの右クリックメニューから「メイン文書に設定」を選んでください。')} />}
      {result?.status === 'error' && !result.hasPdf && <Notice title={$t('PDF を生成できませんでした')} text={$t('エラーを修正してから再コンパイルしてください。')} />}
      <div className="log-tabs" role="tablist">
        {(['all', 'error', 'warning', 'typesetting'] as Tab[]).map(t => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'all' ? $t('すべてのログ') : LEVEL[t]} <span>{count(t)}</span></button>)}
      </div>
      <div className="log-list">
        {list.map(({ e, i }) => <Entry key={i} e={e} go={() => go(e)} />)}
        {!list.length && <div className="empty">{compiling ? $t('コンパイルしています…') : result ? (tab === 'all' ? $t('問題は見つかりませんでした 🎉') : $t('該当する項目はありません')) : $t('まだコンパイルしていません')}</div>}
        {result?.rawLog && <div className="log-card raw">
          <button className="log-head" onClick={() => setRaw(!raw)} aria-expanded={raw}><Caret open={raw} /><b>{$t('生のログ')}</b></button>
          {raw && <><button className="icon-btn copy" title={$t('コピー')} aria-label={$t('ログをコピー')} onClick={() => { void navigator.clipboard.writeText(result.rawLog); toast($t('コピーしました')) }}><Copy size={15} /></button><pre>{result.rawLog}</pre></>}
        </div>}
      </div>
      <div className="log-foot">
        {result && result.ms > 0 && <span className="dim">{$t('{0} 秒', (result.ms / 1000).toFixed(1))}</span>}<span className="flex" />
        <button className="btn secondary small" disabled={compiling} onClick={async () => {
          if (!await confirm($t('キャッシュを消去しますか?'), $t('コンパイルで生成された補助ファイルと PDF を削除します。ソースファイルには影響しません。'), { ok: $t('消去') })) return
          await attempt(api.cleanBuild(project!.id))
          set({ result: null })
          toast($t('キャッシュを消去しました'))
        }}><Trash2 size={14} />{' '}{$t('キャッシュを消去')}</button>
        <Dropdown className="btn secondary small" align="right" button={<>{$t('その他のログとファイル')}{' '}<ChevronDown size={14} /></>}>
          <div className="scroll-menu">{result?.outputFiles.map(f => <Item key={f.name} hint={f.size > 1e6 ? (f.size / 1e6).toFixed(1) + ' MB' : Math.ceil(f.size / 1e3) + ' KB'} onClick={() => attempt(api.saveOutput(project!.id, f.name))}>{f.name}</Item>)}
            {!result?.outputFiles.length && <Item disabled>{$t('ファイルはありません')}</Item>}</div>
        </Dropdown>
      </div>
    </div>
  )
}
const Notice = ({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) => <div className="notice err"><b>{title}</b><p>{text}</p>{children}</div>

function Entry({ e, go }: { e: LogEntry; go: () => void }) {
  const [open, setOpen] = useState(e.level === 'error')
  const I = ICON[e.level]
  return (
    <div className={'log-card ' + e.level}>
      <div className="log-head">
        <button className="lh-main" onClick={() => setOpen(!open)} aria-expanded={open}><I size={16} /><b>{e.message}</b></button>
        {e.file && <button className="link loc" title={$t('該当箇所へ移動')} onClick={go}>{e.file}{e.line ? `, ${e.line}` : ''}</button>}
      </div>
      {open && <div className="log-detail">{e.hint && <p className="hint">{e.hint}</p>}<pre>{e.content}</pre></div>}
    </div>
  )
}
