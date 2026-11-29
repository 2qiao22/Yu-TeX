import { useEffect, useMemo, useState, type ReactNode } from 'react'
import katex from 'katex'
import { X } from 'lucide-react'
import { COMPILERS, FONT_STACKS, type Compiler, type Settings, type WordCount } from '../../shared/types'
import { api, baseName, dirName, isImage } from './api'
import { editor } from './cm/editor'
import { THEMES } from './cm/latex'
import { get, patchProject, refreshTree, saveSettings, set, useStore, type SettingsTab } from './store'
import { attempt, confirm, Modal, Toggle } from './ui'
import { $t } from './i18n'
import { LANGUAGES } from '../../shared/i18n'

const close = () => set({ modal: null })
const Row = ({ label, sub, children }: { label: string; sub?: string; children: ReactNode }) => <label className="set-row"><span><b>{label}</b>{sub && <small>{sub}</small>}</span>{children}</label>

export function SettingsModal() {
  const { settings: s, settingsTab: tab, project, index } = useStore()
  const [info, setInfo] = useState<{ bin: string; ok: boolean; version: string } | null>(null)
  useEffect(() => { void api.texInfo().then(setInfo) }, [s.texPath])
  const save = (p: Partial<Settings>) => void attempt(saveSettings(p))
  const sw = (k: keyof Settings) => <Toggle on={!!s[k]} label={k} onChange={v => save({ [k]: v })} />
  const sel = (k: keyof Settings, opts: [string, string][]) => <select className="input" value={String(s[k])} onChange={e => save({ [k]: e.target.value })}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
  const tabs: [SettingsTab, string][] = [['editor', $t('エディタ')], ...(project ? [['compiler', $t('コンパイラ')] as [SettingsTab, string]] : []), ['appearance', $t('外観')], ['app', $t('アプリ')]]
  const t = tabs.some(x => x[0] === tab) ? tab : 'editor'
  const mains = index.files.filter(f => /\.(tex|ltx)$/i.test(f))
  return (
    <Modal title={$t('設定')} wide onClose={close}>
      <div className="settings">
        <nav>{tabs.map(([id, l]) => <button key={id} className={t === id ? 'on' : ''} onClick={() => set({ settingsTab: id })}>{l}</button>)}</nav>
        <div>
          {t === 'editor' && <>
            <Row label={$t('オートコンプリート')} sub={$t('コマンド・参照・引用などの候補を表示')}>{sw('autoComplete')}</Row>
            <Row label={$t('括弧の自動補完')}>{sw('autoCloseBrackets')}</Row>
            <Row label={$t('コードチェック')} sub={$t('ChkTeX で LaTeX の問題を検出')}>{sw('codeCheck')}</Row>
            <Row label={$t('数式プレビュー')} sub={$t('カーソル位置の数式をその場で表示')}>{sw('equationPreview')}</Row>
            <Row label={$t('キーバインド')}>{sel('keybindings', [['default', $t('標準')], ['vim', 'Vim'], ['emacs', 'Emacs']])}</Row>
            <Row label={$t('スペルチェック')} sub={$t('初回のみ辞書のダウンロードにネット接続が必要です')}>{sw('spellCheck')}</Row>
            {s.spellCheck && <Row label={$t('スペルチェックの言語')}>{sel('spellLanguage', [['en-US', $t('英語 (米)')], ['en-GB', $t('英語 (英)')], ['de', $t('ドイツ語')], ['fr', $t('フランス語')], ['es', $t('スペイン語')]])}</Row>}
          </>}
          {t === 'compiler' && project && <>
            <Row label={$t('コンパイラ')} sub={$t('日本語は LuaLaTeX または upLaTeX を推奨')}><select className="input" value={project.compiler} onChange={e => patchProject({ compiler: e.target.value as Compiler })}>{COMPILERS.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Row>
            <Row label={$t('メイン文書')}><select className="input" value={project.mainDoc} onChange={e => patchProject({ mainDoc: e.target.value })}>{!mains.includes(project.mainDoc) && <option value={project.mainDoc}>{project.mainDoc || $t('(なし)')}</option>}{mains.map(f => <option key={f}>{f}</option>)}</select></Row>
            <Row label={$t('自動コンパイル')}>{sw('autoCompile')}</Row>
            <Row label={$t('高速 [下書き] モード')} sub={$t('画像を省略して素早くコンパイル')}>{sw('draft')}</Row>
            <Row label={$t('最初のエラーで停止')}>{sw('stopOnFirstError')}</Row>
            <Row label={$t('シェルコマンドの実行を許可 (-shell-escape)')} sub={$t('minted などで必要。信頼できるプロジェクトでのみ有効にしてください')}><Toggle on={project.shellEscape} label="shell-escape" onChange={async v => {
              if (v && !await confirm($t('シェルコマンドの実行を許可しますか?'), $t('この文書は PC 上で任意のコマンドを実行できるようになります。信頼できるプロジェクトでのみ有効にしてください。'), { ok: $t('許可'), danger: true })) return
              await patchProject({ shellEscape: v })
            }} /></Row>
            {project.trustRc && <Row label={$t('latexmkrc の実行を許可')}><Toggle on label="latexmkrc" onChange={() => patchProject({ trustRc: false })} /></Row>}
          </>}
          {t === 'appearance' && <>
            <Row label={$t('全体のテーマ')}>{sel('overallTheme', [['light', $t('ライト')], ['dark', $t('ダーク')], ['system', $t('システムに合わせる')]])}</Row>
            <Row label={$t('エディタのテーマ')}>{sel('editorTheme', Object.entries(THEMES).map(([k, v]) => [k, v.label]))}</Row>
            <Row label={$t('文字サイズ')}><select className="input" value={s.fontSize} onChange={e => save({ fontSize: +e.target.value })}>{[10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24].map(n => <option key={n} value={n}>{n}px</option>)}</select></Row>
            <Row label={$t('フォント')}>{sel('fontFamily', Object.entries(FONT_STACKS).map(([k, v]) => [k, v.label]))}</Row>
            <Row label={$t('行の高さ')}>{sel('lineHeight', [['compact', $t('狭い')], ['normal', $t('標準')], ['wide', $t('広い')]])}</Row>
            <Row label={$t('PDF を暗色で表示')}>{sw('pdfDarkInvert')}</Row>
          </>}
          {t === 'app' && <>
            <Row label={$t('言語') === 'Language' ? 'Language / 言語' : '言語 / Language'}>{sel('language', LANGUAGES.map(l => [l.id, l.label]))}</Row>
            <Row label={$t('TeX Live の bin フォルダ')} sub={info ? (info.ok ? $t('検出済み: {0}', info.bin) : $t('見つかりません')) : ''}><span className="row">
              {s.texPath && <button className="btn secondary small" onClick={() => save({ texPath: '' })}>{$t('自動検出に戻す')}</button>}
              <button className="btn secondary small" onClick={async () => { const d = await api.pickFolder(); if (d) save({ texPath: d }) }}>{$t('選択…')}</button></span></Row>
            <Row label={$t('プロジェクトの保存先')} sub={s.projectsRoot}><button className="btn secondary small" onClick={async () => { const d = await api.pickFolder(); if (d) save({ projectsRoot: d }) }}>{$t('変更…')}</button></Row>
            <p className="dim">{$t('Yu-TeX {0} — すべての処理はこの PC 内で完結し、ネット接続は不要です。', info?.version)}</p>
          </>}
        </div>
      </div>
    </Modal>
  )
}

export function WordCountModal() {
  const [r, setR] = useState<WordCount | null>(null)
  const [err, setErr] = useState('')
  const [raw, setRaw] = useState(false)
  useEffect(() => { void editor.flush().then(() => api.wordCount(get().project!.id)).then(setR).catch(e => setErr(e.message)) }, [])
  return (
    <Modal title={$t('単語数カウント')} small onClose={close}>
      {err && <p>{err}</p>}{!r && !err && <p>{$t('数えています…')}</p>}
      {r && <><table className="wc"><tbody>
        {([[$t('本文(単語数・日本語は文字数)'), r.text], [$t('見出し'), r.headers], [$t('本文外(キャプションなど)'), r.captions], [$t('見出しの数'), r.nHeaders], [$t('インライン数式'), r.inline], [$t('ディスプレイ数式'), r.display]] as const).map(([l, v]) => <tr key={l}><td>{l}</td><td>{v.toLocaleString()}</td></tr>)}
      </tbody></table>
        <button className="link" onClick={() => setRaw(!raw)}>{raw ? $t('詳細を隠す') : $t('詳細を表示')}</button>{raw && <pre className="wc-raw">{r.raw}</pre>}</>}
    </Modal>
  )
}

const KEYS: [string, [string, string][]][] = [
  [$t('共通'), [['Ctrl + J', $t('ターミナルの表示切り替え')], ['Ctrl + Enter / Ctrl + S', $t('再コンパイル')], ['Ctrl + F', $t('検索と置換')], ['Ctrl + Shift + F', $t('プロジェクト内を検索')], ['Ctrl + Z / Ctrl + Y', $t('元に戻す / やり直し')], ['F11', $t('全画面表示')]]],
  [$t('移動'), [['Ctrl + Home / End', $t('文書の先頭 / 末尾')], ['Ctrl + Shift + L', $t('指定行へ移動')], ['Ctrl + Alt + J', $t('カーソル位置を PDF で表示')], [$t('PDF をダブルクリック'), $t('対応するソースへ移動')]]],
  [$t('編集'), [['Ctrl + /', $t('コメントの切り替え')], ['Ctrl + D', $t('次の一致を選択に追加')], ['Ctrl + Shift + D', $t('行を削除')], ['Ctrl + A', $t('すべて選択')], ['Tab / Shift + Tab', $t('インデント / 解除')], ['Ctrl + U', $t('大文字にする')], ['Ctrl + Shift + U', $t('小文字にする')], ['Ctrl + B', $t('太字')], ['Ctrl + I', $t('斜体')], ['Alt + ↑ / ↓', $t('行を移動')], ['Ctrl + Alt + ↑ / ↓', $t('カーソルを追加')]]],
  [$t('オートコンプリート'), [['Ctrl + Space', $t('候補を表示')], ['↑ / ↓', $t('候補を移動')], ['Enter / Tab', $t('候補を挿入')]]]
]
export const HotkeysModal = () => <Modal title={$t('キーボードショートカット')} wide onClose={close}><div className="keys">{KEYS.map(([h, ks]) => <div key={h}><h3>{h}</h3>{ks.map(([k, d]) => <p key={k}><kbd>{k}</kbd><span>{d}</span></p>)}</div>)}</div></Modal>

export function TableModal() {
  const [size, setSize] = useState({ r: 3, c: 3 })
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null)
  const [cells, setCells] = useState<string[][]>(() => Array.from({ length: 20 }, () => Array(12).fill('')))
  const [align, setAlign] = useState<string[]>(Array(12).fill('c'))
  const [style, setStyle] = useState<'lines' | 'booktabs' | 'grid'>('lines')
  const [caption, setCaption] = useState('')
  const [label, setLabel] = useState('')
  const h = hover ?? size
  const insert = () => {
    const rows = cells.slice(0, size.r).map(r => '\t\t' + r.slice(0, size.c).map(x => x || ' ').join(' & ') + ' \\\\')
    const [top, mid, bot] = style === 'booktabs' ? ['\\toprule', '\\midrule', '\\bottomrule'] : ['\\hline', '\\hline', '\\hline']
    const body = style === 'grid' ? rows.flatMap(r => [r, '\t\t\\hline']) : [rows[0], '\t\t' + mid, ...rows.slice(1), '\t\t' + bot]
    const spec = style === 'grid' ? '|' + align.slice(0, size.c).join('|') + '|' : align.slice(0, size.c).join('')
    const t = `\\begin{table}[htbp]\n\t\\centering\n\t\\caption{${caption || 'Caption'}}\n\t\\label{tab:${label || 'my_label'}}\n\t\\begin{tabular}{${spec}}\n\t\t${top}\n${body.join('\n')}\n\t\\end{tabular}\n\\end{table}\n`
    close()
    editor.insert(t.replace(/\t/g, '    '))
  }
  /** 表計算ソフトからの貼り付けに対応 */
  const paste = (e: React.ClipboardEvent, r: number, c: number) => {
    const t = e.clipboardData.getData('text/plain')
    if (!/[\t\n]/.test(t.trim())) return
    e.preventDefault()
    const rows = t.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(x => x.split('\t'))
    const n = cells.map(x => [...x])
    rows.forEach((row, i) => row.forEach((v, j) => { if (r + i < 20 && c + j < 12) n[r + i][c + j] = v }))
    setCells(n)
    setSize({ r: Math.min(20, Math.max(size.r, r + rows.length)), c: Math.min(12, Math.max(size.c, c + Math.max(...rows.map(x => x.length)))) })
  }
  return (
    <Modal title={$t('表を挿入')} wide onClose={close} footer={<><button className="btn secondary" onClick={close}>{$t('キャンセル')}</button><button className="btn primary" onClick={insert}>{$t('挿入')}</button></>}>
      <div className="tbl">
        <div>
          <div className="grid-pick" onMouseLeave={() => setHover(null)}>{Array.from({ length: 8 }, (_, r) => <div key={r}>{Array.from({ length: 8 }, (_, c) => <button key={c} aria-label={$t('{0}行{1}列', r + 1, c + 1)} className={r < h.r && c < h.c ? 'on' : ''} onMouseEnter={() => setHover({ r: r + 1, c: c + 1 })} onClick={() => setSize({ r: r + 1, c: c + 1 })} />)}</div>)}</div>
          <p className="dim">{$t('{0} 行 × {1} 列', h.r, h.c)}</p>
          <select className="input" aria-label={$t('罫線')} value={style} onChange={e => setStyle(e.target.value as typeof style)}><option value="lines">{$t('横罫線')}</option><option value="booktabs">{$t('booktabs(要パッケージ)')}</option><option value="grid">{$t('格子')}</option></select>
        </div>
        <div className="tbl-edit">
          <table><thead><tr>{Array.from({ length: size.c }, (_, c) => <th key={c}><select aria-label={$t('列{0}の揃え', c + 1)} value={align[c]} onChange={e => setAlign(align.map((a, i) => (i === c ? e.target.value : a)))}><option value="l">{$t('左')}</option><option value="c">{$t('中央')}</option><option value="r">{$t('右')}</option></select></th>)}</tr></thead>
            <tbody>{Array.from({ length: size.r }, (_, r) => <tr key={r}>{Array.from({ length: size.c }, (_, c) => <td key={c}><input aria-label={$t('{0}行{1}列の内容', r + 1, c + 1)} value={cells[r][c]} onPaste={e => paste(e, r, c)} onChange={e => { const n = cells.map(x => [...x]); n[r][c] = e.target.value; setCells(n) }} /></td>)}</tr>)}</tbody></table>
          <div className="row"><input className="input" placeholder={$t('キャプション')} value={caption} onChange={e => setCaption(e.target.value)} /><input className="input" placeholder={$t('ラベル (tab:…)')} value={label} onChange={e => setLabel(e.target.value)} /></div>
        </div>
      </div>
    </Modal>
  )
}

export function FigureModal() {
  const { index, project } = useStore()
  const imgs = useMemo(() => index.files.filter(f => isImage(f) || /\.(pdf|eps)$/i.test(f)), [index])
  const [file, setFile] = useState(imgs[0] ?? '')
  const [width, setWidth] = useState('0.8')
  const [caption, setCaption] = useState('')
  const [label, setLabel] = useState('')
  const up = async () => {
    const r = await attempt(api.pickUpload(project!.id, dirName(project!.mainDoc), true))
    if (r?.length) { await refreshTree(); setFile(r[0]) }
  }
  return (
    <Modal title={$t('図を挿入')} small onClose={close} footer={<><button className="btn secondary" onClick={close}>{$t('キャンセル')}</button><button className="btn primary" disabled={!file} onClick={() => { close(); editor.figure(editor.relToMain(file), width, caption, label) }}>{$t('挿入')}</button></>}>
      <label className="field">{$t('画像ファイル')}<span className="row"><select className="input" value={file} onChange={e => setFile(e.target.value)}>{!imgs.length && <option value="">{$t('(画像がありません)')}</option>}{imgs.map(f => <option key={f}>{f}</option>)}</select><button className="btn secondary" onClick={up}>{$t('アップロード')}</button></span></label>
      <label className="field">{$t('幅')}<select className="input" value={width} onChange={e => setWidth(e.target.value)}>{[['0.25', $t('¼ 幅')], ['0.5', $t('½ 幅')], ['0.8', $t('0.8 幅')], ['1', $t('全幅')], ['', $t('元のサイズ')]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label className="field">{$t('キャプション')}<input className="input" value={caption} onChange={e => setCaption(e.target.value)} /></label>
      <label className="field">{$t('ラベル@one')}<input className="input" placeholder={file ? 'fig:' + baseName(file).replace(/\.[^.]+$/, '') : ''} value={label} onChange={e => setLabel(e.target.value)} /></label>
      <p className="dim">{$t('ヒント: 画像をエディタへ直接ドロップ、またはクリップボードから貼り付けても挿入できます。')}</p>
    </Modal>
  )
}
export function LinkModal() {
  const [url, setUrl] = useState('https://')
  const [text, setText] = useState(() => { const v = editor.view; return v ? v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to) : '' })
  const ok = () => { close(); editor.insert(text ? `\\href{${url}}{${text}}` : `\\url{${url}}`) }
  return (
    <Modal title={$t('リンクを挿入')} small onClose={close} footer={<><button className="btn secondary" onClick={close}>{$t('キャンセル')}</button><button className="btn primary" onClick={ok}>{$t('挿入')}</button></>}>
      <label className="field">URL<input className="input" autoFocus value={url} onChange={e => setUrl(e.target.value)} onKeyDown={e => e.key === 'Enter' && ok()} /></label>
      <label className="field">{$t('表示テキスト')}<input className="input" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === 'Enter' && !e.nativeEvent.isComposing && ok()} /></label>
      <p className="dim">{$t('hyperref パッケージが必要です。')}</p>
    </Modal>
  )
}

const w = (s: string) => s.trim().split(/\s+/)
const SYMBOLS: [string, string[]][] = [
  [$t('ギリシャ文字'), w('alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega')],
  [$t('矢印'), w('rightarrow leftarrow leftrightarrow Rightarrow Leftarrow Leftrightarrow mapsto longrightarrow longleftarrow Longrightarrow Longleftarrow longmapsto hookrightarrow hookleftarrow uparrow downarrow updownarrow Uparrow Downarrow nearrow searrow swarrow nwarrow rightleftharpoons rightharpoonup leftharpoonup rightsquigarrow')],
  [$t('演算子'), w('times div cdot pm mp ast star circ bullet oplus ominus otimes odot cap cup setminus wedge vee sum prod int iint iiint oint coprod bigcup bigcap bigoplus bigotimes partial nabla dagger')],
  [$t('関係'), w('leq geq neq approx equiv sim simeq cong propto ll gg in notin ni subset supset subseteq supseteq prec succ perp parallel mid models vdash lesssim gtrsim doteq asymp')],
  [$t('その他'), w('infty forall exists nexists neg emptyset varnothing aleph hbar ell Re Im angle triangle prime ldots cdots vdots ddots langle rangle lfloor rfloor lceil rceil square blacksquare checkmark therefore because clubsuit heartsuit spadesuit diamondsuit')]
]
export function SymbolPalette() {
  const [cat, setCat] = useState(0)
  const [q, setQ] = useState('')
  const list = q ? SYMBOLS.flatMap(s => s[1]).filter(s => s.toLowerCase().includes(q.toLowerCase())) : SYMBOLS[cat][1]
  const html = useMemo(() => Object.fromEntries(SYMBOLS.flatMap(s => s[1]).map(s => [s, katex.renderToString('\\' + s, { throwOnError: false })])), [])
  return (
    <div className="palette">
      <div className="pal-head">{SYMBOLS.map(([l], i) => <button key={l} className={!q && i === cat ? 'on' : ''} onClick={() => { setCat(i); setQ('') }}>{l}</button>)}<span className="flex" />
        <input className="input" placeholder={$t('記号を検索')} aria-label={$t('記号を検索')} value={q} onChange={e => setQ(e.target.value)} /><button className="icon-btn" aria-label={$t('記号パレットを閉じる')} onClick={() => set({ symbols: false })}><X size={15} /></button></div>
      <div className="pal-grid">{list.map(s => <button key={s} title={'\\' + s} aria-label={'\\' + s} onMouseDown={e => e.preventDefault()} onClick={() => editor.insert('\\' + s + ' ')} dangerouslySetInnerHTML={{ __html: html[s] }} />)}</div>
    </div>
  )
}
