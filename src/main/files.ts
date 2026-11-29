import fs from 'node:fs'
import path from 'node:path'
import type { TreeNode } from '../shared/types'
import { $t } from './i18n'

export const BUILD_DIR = '.texbuild'
const HIDDEN = new Set([BUILD_DIR, '.git', 'node_modules', '.DS_Store', 'Thumbs.db', 'desktop.ini', '__MACOSX'])
export const isHidden = (name: string) => HIDDEN.has(name)

/** プロジェクトの外を指すパスを拒否する */
export function safe(root: string, rel: string): string {
  const abs = path.resolve(root, rel)
  const r = path.relative(root, abs)
  if (r === '..' || r.startsWith('..' + path.sep) || path.isAbsolute(r)) throw new Error($t('不正なパスです: ') + rel)
  return abs
}
export function checkName(name: string): string {
  const n = name.trim()
  if (
    !n || n === '.' || n === '..' || isHidden(n) || /[. ]$/.test(n) ||
    // eslint-disable-next-line no-control-regex
    /[<>:"|?*\\/\x00-\x1f]/.test(n) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)
  ) throw new Error($t('使用できない名前です: {0}', name))
  return n
}
/** "a/b/c.tex" 形式(サブフォルダ込み)の入力を検証 */
export const checkRel = (rel: string) => {
  const parts = rel.split('/').filter(Boolean)
  if (!parts.length) throw new Error($t('名前を入力してください'))
  return parts.map(checkName).join('/')
}

export function tree(root: string, rel = ''): TreeNode[] {
  const out: TreeNode[] = []
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    if (isHidden(e.name) || e.isSymbolicLink()) continue
    const p = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) out.push({ name: e.name, path: p, dir: true, children: tree(root, p) })
    else if (e.isFile()) out.push({ name: e.name, path: p, dir: false })
  }
  return out.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, 'ja', { numeric: true }) : a.dir ? -1 : 1))
}
export function flat(root: string): string[] {
  const out: string[] = []
  const walk = (ns: TreeNode[]) => ns.forEach(n => (n.dir ? walk(n.children!) : out.push(n.path)))
  walk(tree(root))
  return out
}

export function decode(buf: Uint8Array): { text: string; encoding: string } {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) buf = buf.subarray(3)
  for (const encoding of ['utf-8', 'shift_jis', 'euc-jp']) {
    try {
      return { text: new TextDecoder(encoding, { fatal: true }).decode(buf), encoding }
    } catch { /* 次の文字コードを試す */ }
  }
  return { text: new TextDecoder().decode(buf), encoding: 'utf-8' }
}
export const readText = (abs: string) => decode(fs.readFileSync(abs))

/** 衝突しないファイル名を返す */
export function unique(abs: string): string {
  if (!fs.existsSync(abs)) return abs
  const { dir, name, ext } = path.parse(abs)
  for (let i = 1; ; i++) {
    const c = path.join(dir, `${name} (${i})${ext}`)
    if (!fs.existsSync(c)) return c
  }
}
export function findMain(root: string): string {
  const cands = flat(root).filter(f => {
    if (!/\.(tex|ltx)$/i.test(f)) return false
    try { return /^[^%\n]*\\documentclass/m.test(readText(path.join(root, f)).text) } catch { return false }
  })
  const score = (f: string) => (/(^|\/)main\.tex$/i.test(f) ? 0 : 10) + f.split('/').length
  return cands.sort((a, b) => score(a) - score(b))[0] ?? ''
}
