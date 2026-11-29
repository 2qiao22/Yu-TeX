import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { checkName, checkRel, decode, safe } from '../src/main/files'
import { parseBlg, parseLog } from '../src/main/logparser'
import { parseBib } from '../src/main/indexer'
import { findMath, matchBrace, macrosOf } from '../src/renderer/src/cm/math'
import { outline } from '../src/renderer/src/cm/latex'

const root = path.resolve('/proj')
describe('files', () => {
  it('プロジェクト外のパスを拒否する', () => {
    expect(() => safe(root, '../x')).toThrow()
    expect(() => safe(root, 'a/../../x')).toThrow()
    expect(() => safe(root, path.resolve('/etc/x'))).toThrow()
    expect(safe(root, 'a/b.tex')).toBe(path.join(root, 'a', 'b.tex'))
    expect(safe(root, '..foo.tex')).toBe(path.join(root, '..foo.tex'))
  })
  it('不正な名前を拒否する', () => {
    for (const n of ['', '..', 'a:b', 'con', 'aux.tex', '.texbuild', 'a?']) expect(() => checkName(n)).toThrow()
    expect(checkRel('章/はじめに.tex')).toBe('章/はじめに.tex')
  })
  it('文字コードを判別する', () => {
    expect(decode(new Uint8Array([0x93, 0xfa, 0x96, 0x7b])).text).toBe('日本')
    expect(decode(new TextEncoder().encode('日本')).encoding).toBe('utf-8')
  })
})
describe('log', () => {
  const log = [
    '(./main.tex (c:/texlive/2026/texmf-dist/tex/latex/base/article.cls (c:/x/size10.clo)) (./ch/one.tex',
    "LaTeX Warning: Reference `nope' on page 1 undefined on input line 4.", '',
    'Overfull \\hbox (12.3pt too wide) in paragraph at lines 7--8', ' []\\OT1/cmr/m/n/10 long', '', ')',
    './main.tex:9: Undefined control sequence.', 'l.9 \\foo', '        bar', 'The control sequence at the end',
    'Package hyperref Warning: Token not allowed', "(hyperref)                removing `math shift' on input line 12.", ')',
    "! LaTeX Error: File `nai.sty' not found.", '', 'Type X to quit', 'l.3 \\usepackage', '  {nai}'
  ].join('\n')
  const e = parseLog(log, root, root)
  it('警告をファイル・行に対応づける', () => {
    expect(e[0]).toMatchObject({ level: 'warning', file: 'ch/one.tex', line: 4 })
    expect(e[1]).toMatchObject({ level: 'typesetting', file: 'ch/one.tex', line: 7 })
    expect(e[3]).toMatchObject({ level: 'warning', file: 'main.tex', line: 12 })
  })
  it('エラーと説明', () => {
    expect(e[2]).toMatchObject({ level: 'error', file: 'main.tex', line: 9 })
    expect(e[2].hint).toBeTruthy()
    expect(e[4].message).toContain('not found')
  })
  it('blg', () => expect(parseBlg('Warning--I didn\'t find a database entry for "x"')).toHaveLength(1))
})
it('bib', () => {
  const r = parseBib('@article{a1, title={The {TeX} book}, year=1984, author="Knuth"}\n@string{x="y"}\n@book{b,\n title = {B}}')
  expect(r).toEqual([{ key: 'a1', type: 'article', title: 'The TeX book', author: 'Knuth', year: '1984' }, { key: 'b', type: 'book', title: 'B', author: '', year: '' }])
})
describe('math', () => {
  const inner = (s: string) => findMath(s).map(m => m.inner)
  it('範囲検出', () => {
    expect(inner('a $x$ \\$5 \\[y\\] % $no$\n $$z$$ \\(w\\)')).toEqual(['x', 'y', 'z', 'w'])
    expect(inner('\\begin{verbatim}$a$\\end{verbatim} $b$')).toEqual(['b'])
    expect(inner('\\begin{align*}a&b\\end{align*}')).toHaveLength(1)
    expect(inner('$a\n\n b$')).toEqual([])
  })
  it('括弧とマクロ', () => {
    expect(matchBrace('{a{b}\\}c}', 0)).toBe(8)
    expect(macrosOf('\\newcommand{\\R}{\\mathbb{R}}')).toEqual({ '\\R': '\\mathbb{R}' })
  })
})
it('アウトライン', () => {
  const o = outline('\\section{A}\n% \\section{X}\n\\subsection{B \\textbf{c}}\n\\section*{D}')
  expect(o.map(x => x.title)).toEqual(['A', 'D'])
  expect(o[0].children[0]).toMatchObject({ title: 'B c', line: 3 })
})
