import { useEffect, useRef, useState } from 'react'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { ChevronDown, Plus, SquareTerminal, X } from 'lucide-react'
import { FONT_STACKS, type TermInfo, type TermShell } from '../../shared/types'
import { api, bridge } from './api'
import { get, saveSettings, set, useStore } from './store'
import { attempt, Dropdown, Head, Item, useDrag, usePersist } from './ui'
import { $t } from './i18n'

export const toggleTerminal = () => set({ terminal: !get().terminal, history: false, layout: get().layout === 'pdf' ? 'both' : get().layout })
export const isTerminalKey = (e: KeyboardEvent) =>
  e.ctrlKey && !e.altKey && !e.shiftKey && (e.key.toLowerCase() === 'j' || e.key === '`' || e.key === '@' || e.code === 'Backquote')

const LIGHT = { background: '#ffffff', foreground: '#1b222c', cursor: '#1b222c', cursorAccent: '#ffffff', selectionBackground: '#b5d5ff' }
const DARK = { background: '#1b222c', foreground: '#e7e9ee', cursor: '#e7e9ee', cursorAccent: '#1b222c', selectionBackground: '#35506f' }
const theme = () => (document.documentElement.dataset.theme === 'dark' ? DARK : LIGHT)

function TermView({ id, active }: { id: string; active: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const term = useRef<XTerm | null>(null)
  const s = useStore(x => x.settings)
  useEffect(() => {
    const x = new XTerm({
      fontFamily: FONT_STACKS[s.fontFamily]?.css ?? FONT_STACKS.monaco.css, fontSize: s.fontSize, theme: theme(),
      cursorBlink: true, scrollback: 5000, minimumContrastRatio: 4.5, windowsPty: { backend: 'conpty', buildNumber: 22000 }
    })
    const fit = new FitAddon()
    x.loadAddon(fit)
    x.open(host.current!)
    term.current = x
    x.attachCustomKeyEventHandler(e => {
      if (isTerminalKey(e)) return false
      if (e.type !== 'keydown' || !e.ctrlKey) return true
      const k = e.key.toLowerCase()
      // 選択中の Ctrl+C はコピー、それ以外は中断(SIGINT)
      if (k === 'c' && (x.hasSelection() || e.shiftKey)) {
        e.preventDefault()
        void navigator.clipboard.writeText(x.getSelection())
        x.clearSelection()
        return false
      }
      // 既定の貼り付け(paste イベント)に任せる
      return k !== 'v'
    })
    let seen = -1
    let dead = false
    const queue: { data: string; total: number }[] = []
    const off = bridge.on('term-data', (e: { id: string; data: string; total: number }) => {
      if (e.id !== id) return
      if (seen < 0) queue.push(e)
      else if (e.total > seen) x.write(e.data)
    })
    void api.termAttach(id).then(r => {
      if (dead) return
      x.write(r.data)
      seen = r.total
      queue.filter(e => e.total > seen).forEach(e => x.write(e.data))
    }).catch(() => {})
    const input = x.onData(d => void api.termWrite(id, d))
    let timer: ReturnType<typeof setTimeout>
    const size = () => {
      if (!host.current?.clientWidth || !host.current.clientHeight) return
      fit.fit()
      clearTimeout(timer)
      timer = setTimeout(() => void api.termResize(id, x.cols, x.rows), 80)
    }
    const ro = new ResizeObserver(size)
    ro.observe(host.current!)
    const mo = new MutationObserver(() => { x.options.theme = theme() })
    mo.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    return () => {
      dead = true
      clearTimeout(timer)
      ro.disconnect()
      mo.disconnect()
      off()
      input.dispose()
      x.dispose()
      term.current = null
    }
  }, [id])
  useEffect(() => {
    if (!term.current) return
    term.current.options.fontSize = s.fontSize
    term.current.options.fontFamily = FONT_STACKS[s.fontFamily]?.css ?? FONT_STACKS.monaco.css
  }, [s.fontSize, s.fontFamily])
  useEffect(() => { if (active) term.current?.focus() }, [active])
  return <div className="term-view" ref={host} style={{ display: active ? undefined : 'none' }} />
}

export function TerminalPanel() {
  const id = useStore(s => s.project!.id)
  const settings = useStore(s => s.settings)
  const [list, setList] = useState<TermInfo[]>([])
  const [cur, setCur] = useState('')
  const [shells, setShells] = useState<TermShell[]>([])
  const [h, setH] = usePersist('terminal-h', 240)
  const ref = useRef<HTMLDivElement>(null)
  const drag = useDrag((_x, y) => {
    const r = ref.current!.getBoundingClientRect()
    setH(Math.max(90, Math.min(innerHeight - 260, r.bottom - y)))
  })
  const open = async (shell = settings.terminalShell) => {
    const n = await attempt(api.termCreate(id, shell, 80, 24))
    if (!n) return false
    setList(l => [...l, n])
    setCur(n.id)
    return true
  }
  useEffect(() => {
    let live = true
    void api.termShells().then(x => live && setShells(x))
    void api.termList(id).then(async l => {
      if (!live) return
      if (l.length) { setList(l); setCur(l.at(-1)!.id) } else if (!await open()) set({ terminal: false })
    })
    const off = bridge.on('term-exit', (e: { id: string }) => setList(l => {
      const n = l.filter(x => x.id !== e.id)
      if (l.length && !n.length) queueMicrotask(() => set({ terminal: false }))
      return n
    }))
    return () => { live = false; off() }
  }, [id])
  useEffect(() => { if (list.length && !list.some(x => x.id === cur)) setCur(list.at(-1)!.id) }, [list, cur])
  return (
    <div className="term-panel" ref={ref} style={{ height: h }} aria-label={$t('ターミナル')}>
      <div className="hsplit" onPointerDown={drag} />
      <div className="term-head">
        <div className="term-tabs" role="tablist">
          {list.map(x => (
            <div key={x.id} className={'term-tab' + (x.id === cur ? ' on' : '')}>
              <button role="tab" aria-selected={x.id === cur} onClick={() => setCur(x.id)}><SquareTerminal size={14} /> {x.title}</button>
              <button className="x" title={$t('ターミナルを終了')} aria-label={$t('ターミナルを終了')} onClick={() => void api.termKill(x.id)}><X size={13} /></button>
            </div>
          ))}
        </div>
        <button className="icon-btn" title={$t('新しいターミナル')} aria-label={$t('新しいターミナル')} onClick={() => void open()}><Plus size={16} /></button>
        <Dropdown title={$t('使用するシェル')} button={<ChevronDown size={14} />}>
          {shells.map(x => <Item key={x.id} onClick={() => void open(x.id)}>{$t('新しいターミナル: {0}', x.label)}</Item>)}
          <Head>{$t('既定のシェル')}</Head>
          {shells.map(x => <Item key={x.id} checked={(shells.find(y => y.id === settings.terminalShell) ?? shells[0]).id === x.id} onClick={() => saveSettings({ terminalShell: x.id })}>{x.label}</Item>)}
        </Dropdown>
        <span className="flex" />
        <button className="icon-btn" title={$t('パネルを閉じる')} aria-label={$t('パネルを閉じる')} onClick={() => set({ terminal: false })}><ChevronDown size={16} /></button>
      </div>
      <div className="term-body">{list.map(x => <TermView key={x.id} id={x.id} active={x.id === cur} />)}</div>
    </div>
  )
}
