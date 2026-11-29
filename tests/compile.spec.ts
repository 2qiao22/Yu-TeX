/* 実際の TeX Live を使う結合テスト。全テンプレート × 日本語・スペース入りパスでコンパイルし、SyncTeX の往復も確認する */
import { afterAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { compile, forward, inverse, stop, texBin, wordCount, lint, clean } from '../src/main/compile'
import { TEMPLATES } from '../src/main/templates'
import { projectIndex, search } from '../src/main/indexer'
import type { Compiler, Project } from '../src/shared/types'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), '日本語 テスト-'))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }))
let n = 0
function project(files: Record<string, string>, compiler: Compiler, mainDoc = 'main.tex'): Project {
  const dir = path.join(tmp, 'プロジェクト ' + ++n)
  for (const [f, c] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    fs.writeFileSync(path.join(dir, f), c)
  }
  return { id: 'p' + n, name: 'x', path: dir, managed: true, state: 'active', updated: 0, mainDoc, compiler, shellEscape: false, trustRc: false }
}
const opt = { draft: false, stopOnFirstError: false }

describe.skipIf(!texBin())('TeX Live', () => {
  for (const t of TEMPLATES) it(`テンプレート ${t.id}`, async () => {
    const p = project(t.files('タイトル Test'.replace(t.compiler === 'pdflatex' ? 'タイトル ' : '', '')), t.compiler)
    const r = await compile(p, opt)
    expect(r.entries.filter(e => e.level === 'error')).toEqual([])
    expect(r).toMatchObject({ status: 'success', hasPdf: true })
    const src = fs.readFileSync(path.join(p.path, 'main.tex'), 'utf8').split('\n')
    const line = src.findIndex((l, i) => i > src.findIndex(x => x.includes('begin{document}')) && /\\section|\\titlepage|\\maketitle/.test(l)) + 1
    const boxes = await forward(p, { file: 'main.tex', line, column: 0 })
    expect(boxes.length).toBeGreaterThan(0)
    const back = await inverse(p, boxes[0].page, boxes[0].h + 5, boxes[0].v - 2)
    expect(back?.file).toBe('main.tex')
    expect(Math.abs(back!.line - line)).toBeLessThan(12)
  }, 180000)

  for (const c of ['latex', 'xelatex', 'platex'] as Compiler[]) it(`コンパイラ ${c}`, async () => {
    const r = await compile(project({ 'main.tex': `\\documentclass{${c === 'platex' ? 'jsarticle' : 'article'}}\\begin{document}Hello $x$\\end{document}` }, c), opt)
    expect(r).toMatchObject({ status: 'success', hasPdf: true })
  }, 120000)

  it('エラー: 場所が特定でき PDF は出る', async () => {
    const p = project({ 'main.tex': '\\documentclass{article}\n\\begin{document}\nHi \\foo\n\n\\input{sub/a}\n\\end{document}', 'sub/a.tex': 'x\n\\barr y' }, 'pdflatex')
    const r = await compile(p, opt)
    expect(r.status).toBe('error')
    expect(r.hasPdf).toBe(true)
    expect(r.entries.filter(e => e.level === 'error').map(e => [e.file, e.line])).toEqual([['main.tex', 3], ['sub/a.tex', 2]])
    // 直すと成功に戻る
    fs.writeFileSync(path.join(p.path, 'sub/a.tex'), 'x')
    fs.writeFileSync(path.join(p.path, 'main.tex'), '\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}')
    expect((await compile(p, opt)).status).toBe('success')
    const r2 = await compile(project({ 'main.tex': '\\documentclass{article}\n\\begin{document}\nHi \\foo\n\\end{document}' }, 'pdflatex'), { draft: false, stopOnFirstError: true })
    expect(r2).toMatchObject({ status: 'error', hasPdf: false })
  }, 120000)

  it('サブフォルダのメイン文書・下書きモード・include', async () => {
    const p = project({ 'src/main.tex': '\\documentclass{report}\\usepackage{graphicx}\\begin{document}\\include{ch/one}\\includegraphics{nai}\\end{document}', 'src/ch/one.tex': 'テスト abc' }, 'lualatex', 'src/main.tex')
    const r = await compile(p, { draft: true, stopOnFirstError: false })
    expect(r).toMatchObject({ hasPdf: true })
    expect(r.entries.filter(e => e.level === 'error').every(e => /nai/.test(e.message))).toBe(true)
    expect(fs.existsSync(path.join(p.path, 'src', 'main.aux'))).toBe(false)
  }, 120000)

  it('停止・latexmkrc の許可・メイン無し・消去', async () => {
    const p = project({ 'main.tex': '\\documentclass{article}\\begin{document}\\def\\x{\\x}\\x\\end{document}' }, 'pdflatex')
    const run = compile(p, opt)
    await new Promise(r => setTimeout(r, 3000))
    await stop(p.id)
    expect((await run).status).toBe('stopped')
    const q = project({ 'main.tex': '\\documentclass{article}\\begin{document}a\\end{document}', latexmkrc: "$pdflatex = 'pdflatex %O %S';" }, 'pdflatex')
    expect((await compile(q, opt)).status).toBe('needs-trust')
    expect((await compile({ ...q, trustRc: true }, opt)).status).toBe('success')
    await clean(q)
    expect(fs.existsSync(path.join(q.path, '.texbuild'))).toBe(false)
    expect((await compile(project({ 'a.txt': '' }, 'pdflatex', ''), opt)).status).toBe('no-main')
  }, 120000)

  it('単語数・lint・索引・検索', async () => {
    const p = project({ 'main.tex': '\\documentclass{article}\\begin{document}\nOne two three 日本語 $x$\\label{a} \\begin{itemize}\n\\end{document}', 'r.bib': '@book{k, title={T}}' }, 'pdflatex')
    const w = await wordCount(p)
    expect(w.text).toBe(6)
    expect(w.inline).toBe(1)
    expect((await lint(fs.readFileSync(path.join(p.path, 'main.tex'), 'utf8'), p.path)).length).toBeGreaterThan(0)
    const ix = projectIndex(p.path)
    expect([ix.labels[0].key, ix.cites[0].key]).toEqual(['a', 'k'])
    expect(search(p.path, 'TWO', { caseSensitive: false, regexp: false, wholeWord: true })).toHaveLength(1)
  }, 60000)
})
