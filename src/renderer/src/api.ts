import type { Api } from '../../main/api'
import type { Bridge } from '../../preload'

declare global { interface Window { bridge: Bridge } }
export const bridge = window.bridge
export const api = new Proxy({} as Api, {
  get: (_t, name: string) => (...args: unknown[]) => bridge.call(name, ...args)
})
export const isImage = (p: string) => /\.(png|jpe?g|gif|svg|webp|bmp)$/i.test(p)
export const isTex = (p: string) => /\.(tex|ltx|sty|cls|tikz|dtx|def|bbl)$/i.test(p)
export const extOf = (p: string) => /\.([^./]+)$/.exec(p)?.[1].toLowerCase() ?? ''
export const baseName = (p: string) => p.split('/').pop()!
export const dirName = (p: string) => p.split('/').slice(0, -1).join('/')
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', bmp: 'image/bmp' }
export async function imageUrl(id: string, path: string): Promise<string> {
  return URL.createObjectURL(new Blob([(await api.readBinary(id, path)) as BlobPart], { type: MIME[extOf(path)] ?? 'application/octet-stream' }))
}
