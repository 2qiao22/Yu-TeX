import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Lang } from '../shared/i18n'

const EVENTS = new Set(['fs-change', 'settings', 'pdf-updated', 'pdf-goto', 'source-goto', 'pdf-window-closed', 'flush', 'term-data', 'term-exit'])
const bridge = {
  lang: ipcRenderer.sendSync('lang') as Lang,
  call: async (name: string, ...args: unknown[]) => {
    const r = await ipcRenderer.invoke('api', name, args)
    if (!r.ok) throw new Error(r.error)
    return r.value
  },
  on: (event: string, cb: (data: any) => void) => {
    if (!EVENTS.has(event)) throw new Error('unknown event: ' + event)
    const h = (_e: unknown, data: unknown) => cb(data)
    ipcRenderer.on(event, h)
    return () => { ipcRenderer.off(event, h) }
  },
  pathOf: (f: File) => webUtils.getPathForFile(f),
  flushed: () => ipcRenderer.send('flushed'),
  setTitle: (t: string) => ipcRenderer.send('title', t)
}
export type Bridge = typeof bridge
contextBridge.exposeInMainWorld('bridge', bridge)
