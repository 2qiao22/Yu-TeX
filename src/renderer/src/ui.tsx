import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronRight, X } from 'lucide-react'
import { create } from 'zustand'
import { $t } from './i18n'

/* ---- トースト / ダイアログ ---- */
interface Dialog {
  id: number; kind: 'prompt' | 'confirm'; title: string; message?: ReactNode; value?: string; ok: string; danger?: boolean
  selectStem?: boolean; resolve: (v: string | null) => void
}
interface Ui { toasts: { id: number; text: string; kind: 'info' | 'error' }[]; dialog: Dialog | null; menu: { x: number; y: number; items: ReactNode } | null }
const useUi = create<Ui>(() => ({ toasts: [], dialog: null, menu: null }))
let seq = 0
export function toast(text: string, kind: 'info' | 'error' = 'info') {
  const id = ++seq
  useUi.setState(s => ({ toasts: [...s.toasts, { id, text, kind }] }))
  setTimeout(() => useUi.setState(s => ({ toasts: s.toasts.filter(t => t.id !== id) })), kind === 'error' ? 7000 : 3500)
}
/** 失敗をトーストで知らせる */
export async function attempt<T>(p: Promise<T>): Promise<T | undefined> {
  try { return await p } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); return undefined }
}
const ask = (d: Omit<Dialog, 'id' | 'resolve'>) => new Promise<string | null>(resolve => {
  useUi.getState().dialog?.resolve(null)
  useUi.setState({ dialog: { ...d, id: ++seq, resolve } })
})
export const prompt = (title: string, value = '', o: { ok?: string; message?: ReactNode; selectStem?: boolean } = {}) =>
  ask({ kind: 'prompt', title, value, ok: o.ok ?? 'OK', message: o.message, selectStem: o.selectStem })
export const confirm = async (title: string, message: ReactNode, o: { ok?: string; danger?: boolean } = {}) =>
  (await ask({ kind: 'confirm', title, message, ok: o.ok ?? 'OK', danger: o.danger })) !== null
export const contextMenu = (e: { clientX: number; clientY: number; preventDefault(): void; stopPropagation(): void }, items: ReactNode) => {
  e.preventDefault()
  e.stopPropagation()
  useUi.setState({ menu: { x: e.clientX, y: e.clientY, items } })
}

export function UiHost() {
  const { toasts, dialog, menu } = useUi()
  const close = (v: string | null) => { useUi.setState({ dialog: null }); dialog?.resolve(v) }
  return (
    <>
      {dialog && <DialogView key={dialog.id} d={dialog} close={close} />}
      {menu && <Floating x={menu.x} y={menu.y} close={() => useUi.setState({ menu: null })}>{menu.items}</Floating>}
      <div className="toasts" role="status">{toasts.map(t => <div key={t.id} className={'toast ' + t.kind}>{t.text}</div>)}</div>
    </>
  )
}
function DialogView({ d, close }: { d: Dialog; close: (v: string | null) => void }) {
  const [v, setV] = useState(d.value ?? '')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const i = input.current
    i?.focus()
    const dot = d.selectStem ? v.lastIndexOf('.') : -1
    i?.setSelectionRange(0, dot > 0 ? dot : v.length)
  }, [])
  return (
    <Modal title={d.title} onClose={() => close(null)} small footer={<>
      <button className="btn secondary" onClick={() => close(null)}>{$t('キャンセル')}</button>
      <button className={'btn ' + (d.danger ? 'danger' : 'primary')} autoFocus={d.kind === 'confirm'} disabled={d.kind === 'prompt' && !v.trim()} onClick={() => close(v)}>{d.ok}</button>
    </>}>
      {d.message && <div className="dialog-msg">{d.message}</div>}
      {d.kind === 'prompt' && <input ref={input} className="input" aria-label={d.title} value={v} onChange={e => setV(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && !e.nativeEvent.isComposing && v.trim() && close(v)} />}
    </Modal>
  )
}

export function Modal({ title, children, footer, onClose, small, wide }: { title: string; children: ReactNode; footer?: ReactNode; onClose: () => void; small?: boolean; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && !e.isComposing && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })
  return (
    <div className="backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (small ? ' small' : '') + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <div className="modal-head"><h2>{title}</h2><button className="icon-btn" aria-label={$t('閉じる')} onClick={onClose}><X size={18} /></button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

/* ---- メニュー ---- */
const CloseCtx = createContext<() => void>(() => {})
const closeAllMenus = () => window.dispatchEvent(new Event('close-menus'))
function Floating({ x, y, children, close }: { x: number; y: number; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })
  useLayoutEffect(() => {
    const r = ref.current!.getBoundingClientRect()
    setPos({ left: Math.max(4, Math.min(x, innerWidth - r.width - 6)), top: Math.max(4, Math.min(y, innerHeight - r.height - 6)) })
  }, [x, y])
  useEffect(() => {
    const h = (e: Event) => !ref.current?.contains(e.target as Node) && !(e.target as Element).closest?.('.menu-button.open') && close()
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('mousedown', h, true)
    window.addEventListener('keydown', k)
    window.addEventListener('blur', close)
    window.addEventListener('close-menus', close)
    return () => {
      window.removeEventListener('mousedown', h, true)
      window.removeEventListener('keydown', k)
      window.removeEventListener('blur', close)
      window.removeEventListener('close-menus', close)
    }
  })
  return <div ref={ref} className="menu" style={pos} role="menu"><CloseCtx.Provider value={close}>{children}</CloseCtx.Provider></div>
}
export function Dropdown({ button, children, className, title, align = 'left', hover }: { button: ReactNode; children: ReactNode; className?: string; title?: string; align?: 'left' | 'right'; hover?: boolean }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const ref = useRef<HTMLButtonElement>(null)
  const open = () => {
    const r = ref.current!.getBoundingClientRect()
    setAt({ x: align === 'right' ? r.right - 250 : r.left, y: r.bottom + 3 })
  }
  return (
    <>
      <button ref={ref} className={'menu-button ' + (className ?? 'icon-btn') + (at ? ' open' : '')} title={title} aria-label={title} aria-haspopup="menu" data-menubar={hover ? '' : undefined}
        onMouseDown={e => e.preventDefault()} onClick={() => (at ? setAt(null) : open())}
        onMouseEnter={() => { if (hover && !at && document.querySelector('[data-menubar].open')) { closeAllMenus(); open() } }}>{button}</button>
      {at && <Floating x={at.x} y={at.y} close={() => setAt(null)}>{children}</Floating>}
    </>
  )
}
export function Item({ children, onClick, icon, hint, checked, disabled, danger, keep }: { children: ReactNode; onClick?: () => void; icon?: ReactNode; hint?: string; checked?: boolean; disabled?: boolean; danger?: boolean; keep?: boolean }) {
  const close = useContext(CloseCtx)
  return (
    <button className={'menu-item' + (danger ? ' danger' : '')} role="menuitem" disabled={disabled} onMouseDown={e => e.preventDefault()}
      onClick={() => { if (!keep) close(); onClick?.() }}>
      {checked !== undefined ? <span className="mi-icon">{checked && <Check size={15} />}</span> : icon ? <span className="mi-icon">{icon}</span> : null}
      <span className="mi-label">{children}</span>{hint && <span className="mi-hint">{hint}</span>}
    </button>
  )
}
export const Sep = () => <div className="menu-sep" />
export const Head = ({ children }: { children: ReactNode }) => <div className="menu-head">{children}</div>
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return <button className={'toggle' + (on ? ' on' : '')} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}><span /></button>
}
export const Caret = ({ open }: { open: boolean }) => <ChevronRight size={14} className={'caret' + (open ? ' open' : '')} />

export function useDrag(onMove: (x: number, y: number) => void) {
  return (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest('button')) return
    e.preventDefault()
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    document.body.classList.add('dragging')
    const move = (ev: PointerEvent) => onMove(ev.clientX, ev.clientY)
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('lostpointercapture', up)
      document.body.classList.remove('dragging')
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('lostpointercapture', up)
  }
}
/** 次回起動時にも引き継ぐ UI の値 */
export function usePersist<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => { try { return JSON.parse(localStorage.getItem(key)!) ?? init } catch { return init } })
  return [v, x => { setV(x); localStorage.setItem(key, JSON.stringify(x)) }]
}
