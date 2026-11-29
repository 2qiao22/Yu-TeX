import { app } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import type { HistoryVersion, Project } from '../shared/types'
import { decode, flat, safe } from './files'
import { writeJson } from './store'
import { $t } from './i18n'

/* 変更履歴: 内容ハッシュをキーにファイルを gzip 保存し、バージョンごとに path→hash の一覧を持つ */
interface Version extends HistoryVersion { files: Record<string, string> }
const MAX_FILE = 50e6
const base = (p: Project) => path.join(app.getPath('userData'), 'history', p.id)
const indexFile = (p: Project) => path.join(base(p), 'versions.json')
const objFile = (p: Project, h: string) => path.join(base(p), 'objects', h + '.gz')
const statCache = new Map<string, { m: number; s: number; h: string }>()

function load(p: Project): Version[] {
  const f = indexFile(p)
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : []
}

export function snapshot(p: Project): boolean {
  if (!fs.existsSync(p.path)) return false
  const versions = load(p)
  const prev = versions.at(-1)?.files ?? {}
  const files: Record<string, string> = {}
  for (const rel of flat(p.path)) {
    const abs = path.join(p.path, rel)
    const st = fs.statSync(abs)
    if (st.size > MAX_FILE) continue
    const c = statCache.get(abs)
    if (c && c.m === st.mtimeMs && c.s === st.size && fs.existsSync(objFile(p, c.h))) {
      files[rel] = c.h
      continue
    }
    const buf = fs.readFileSync(abs)
    const h = createHash('sha1').update(buf).digest('hex')
    const o = objFile(p, h)
    if (!fs.existsSync(o)) {
      fs.mkdirSync(path.dirname(o), { recursive: true })
      fs.writeFileSync(o, gzipSync(buf))
    }
    statCache.set(abs, { m: st.mtimeMs, s: st.size, h })
    files[rel] = h
  }
  const changed: HistoryVersion['changed'] = []
  for (const f of Object.keys(files)) if (files[f] !== prev[f]) changed.push({ path: f, op: f in prev ? 'edited' : 'added' })
  for (const f of Object.keys(prev)) if (!(f in files)) changed.push({ path: f, op: 'removed' })
  if (!changed.length) return false
  versions.push({ id: randomUUID(), time: Date.now(), changed, files })
  writeJson(indexFile(p), versions)
  return true
}
export const list = (p: Project): HistoryVersion[] =>
  load(p).map(({ id, time, label, changed }) => ({ id, time, label, changed })).reverse()

function version(p: Project, id: string) {
  const vs = load(p)
  const i = vs.findIndex(v => v.id === id)
  if (i < 0) throw new Error($t('バージョンが見つかりません'))
  return { v: vs[i], prev: vs[i - 1] as Version | undefined }
}
const object = (p: Project, h: string) => gunzipSync(fs.readFileSync(objFile(p, h)))

export function filesAt(p: Project, id: string): string[] {
  return Object.keys(version(p, id).v.files).sort()
}
/** バージョン id とその直前の内容(バイナリは null) */
export function diff(p: Project, id: string, file: string): { before: string; after: string; binary: boolean } {
  const { v, prev } = version(p, id)
  const a = prev?.files[file] ? object(p, prev.files[file]) : Buffer.alloc(0)
  const b = v.files[file] ? object(p, v.files[file]) : Buffer.alloc(0)
  if (a.subarray(0, 8000).includes(0) || b.subarray(0, 8000).includes(0)) return { before: '', after: '', binary: true }
  return { before: decode(a).text, after: decode(b).text, binary: false }
}
export function label(p: Project, id: string, text: string) {
  const vs = load(p)
  const v = vs.find(v => v.id === id)
  if (!v) return
  if (text) v.label = text
  else delete v.label
  writeJson(indexFile(p), vs)
}
export function restoreFile(p: Project, id: string, file: string) {
  const { v } = version(p, id)
  if (!v.files[file]) throw new Error($t('このバージョンにファイルは存在しません'))
  snapshot(p)
  write(p, v, file)
  snapshot(p)
}
export function restoreAll(p: Project, id: string) {
  const { v } = version(p, id)
  snapshot(p)
  for (const f of Object.keys(v.files)) write(p, v, f)
  // 復元対象に無いファイルは消す(直前にスナップショット済みなので戻せる)。履歴対象外の巨大ファイルは残す
  for (const f of flat(p.path)) {
    const abs = path.join(p.path, f)
    if (!(f in v.files) && fs.statSync(abs).size <= MAX_FILE) fs.rmSync(abs)
  }
  snapshot(p)
}
function write(p: Project, v: Version, file: string) {
  const abs = safe(p.path, file)
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, object(p, v.files[file]))
}
export const remove = (p: Project) => fs.rmSync(base(p), { recursive: true, force: true })
