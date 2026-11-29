import fs from 'node:fs'
import path from 'node:path'
import type { ProjectIndex, SearchHit } from '../shared/types'
import { decode, flat, readText } from './files'

const cache = new Map<string, { m: number; part: Omit<ProjectIndex, 'files'> }>()

export function parseBib(text: string): ProjectIndex['cites'] {
  const out: ProjectIndex['cites'] = []
  const re = /@(\w+)\s*[{(]\s*([^,\s{}]+)\s*,/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (/^(comment|string|preamble)$/i.test(m[1])) continue
    const body = text.slice(re.lastIndex, re.lastIndex + 3000).split(/\n\s*@\w+\s*[{(]/)[0]
    const field = (n: string) =>
      (new RegExp(`\\b${n}\\s*=\\s*(?:\\{((?:[^{}]|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*)\\}|"([^"]*)"|(\\d+))`, 'i').exec(body) ?? [])
        .slice(1).find(Boolean)?.replace(/[{}]/g, '').replace(/\s+/g, ' ') ?? ''
    out.push({ key: m[2], type: m[1].toLowerCase(), title: field('title'), author: field('author'), year: field('year') || field('date').slice(0, 4) })
  }
  return out
}

function parse(file: string, text: string): Omit<ProjectIndex, 'files'> {
  const r: Omit<ProjectIndex, 'files'> = { labels: [], cites: [], commands: [], environments: [] }
  if (/\.bib$/i.test(file)) return { ...r, cites: parseBib(text) }
  text.split('\n').forEach((raw, i) => {
    const l = raw.replace(/(^|[^\\])%.*$/, '$1')
    for (const m of l.matchAll(/\\label\s*(?:\[[^\]]*\])?\{([^}]+)\}|[[,]\s*label\s*=\s*\{?([^,\]}]+)/g)) r.labels.push({ key: (m[1] ?? m[2]).trim(), file, line: i + 1 })
    for (const m of l.matchAll(/\\bibitem(?:\[[^\]]*\])?\{([^}]+)\}/g)) r.cites.push({ key: m[1], type: 'bibitem', title: '', author: '', year: '' })
    for (const m of l.matchAll(/\\(?:re)?(?:new|provide)command\*?\s*\{?\\([A-Za-z@]+)\}?\s*(?:\[(\d)\])?/g)) r.commands.push({ name: m[1], args: +(m[2] ?? 0) })
    for (const m of l.matchAll(/\\(?:New|Renew|Provide)DocumentCommand\s*\{?\\([A-Za-z@]+)\}?\s*\{([^}]*)\}/g)) r.commands.push({ name: m[1], args: (m[2].match(/m/g) ?? []).length })
    for (const m of l.matchAll(/\\DeclareMathOperator\*?\s*\{\\([A-Za-z@]+)\}/g)) r.commands.push({ name: m[1], args: 0 })
    for (const m of l.matchAll(/\\def\s*\\([A-Za-z@]+)((?:#\d)*)/g)) r.commands.push({ name: m[1], args: m[2].length / 2 })
    for (const m of l.matchAll(/\\(?:newenvironment|newtheorem|newtcolorbox|NewDocumentEnvironment)\*?\s*(?:\[[^\]]*\])?\{([^}]+)\}/g)) r.environments.push(m[1])
  })
  return r
}

export function projectIndex(root: string): ProjectIndex {
  const files = flat(root)
  const out: ProjectIndex = { labels: [], cites: [], commands: [], environments: [], files }
  for (const f of files) {
    if (!/\.(tex|bib|sty|cls|ltx|tikz)$/i.test(f)) continue
    const abs = path.join(root, f)
    try {
      const m = fs.statSync(abs).mtimeMs
      let c = cache.get(abs)
      if (!c || c.m !== m) cache.set(abs, (c = { m, part: parse(f, readText(abs).text) }))
      out.labels.push(...c.part.labels)
      out.cites.push(...c.part.cites)
      out.commands.push(...c.part.commands)
      out.environments.push(...c.part.environments)
    } catch { /* 読めないファイルは無視 */ }
  }
  return out
}

export function search(root: string, query: string, o: { caseSensitive: boolean; regexp: boolean; wholeWord: boolean }): SearchHit[] {
  if (!query) return []
  let src = o.regexp ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (o.wholeWord) src = `\\b(?:${src})\\b`
  const re = new RegExp(src, o.caseSensitive ? 'gu' : 'giu')
  const hits: SearchHit[] = []
  for (const f of flat(root)) {
    const abs = path.join(root, f)
    if (fs.statSync(abs).size > 2e6) continue
    const buf = fs.readFileSync(abs)
    if (buf.subarray(0, 4000).includes(0)) continue
    decode(buf).text.split(/\r?\n/).forEach((text, i) => {
      if (hits.length >= 2000) return
      for (const m of text.matchAll(re)) if (m[0]) hits.push({ file: f, line: i + 1, col: m.index, len: m[0].length, text: text.slice(0, 400) })
    })
  }
  return hits
}
