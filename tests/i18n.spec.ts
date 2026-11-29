import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { en } from '../src/shared/en'
import { translate } from '../src/shared/i18n'

const JA = /[぀-ヿ㐀-鿿]/
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (e.name === 'public' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)])
const keys = new Set<string>()
const raw: string[] = []
for (const f of walk('src').filter(f => /\.tsx?$/.test(f) && !/en\.ts$|templates\.ts$|shared.types\.ts$/.test(f))) {
  const sf = ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const hints = (n: ts.Node): boolean => !!n && ((ts.isVariableDeclaration(n) && n.name.getText() === 'HINTS') || hints(n.parent))
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && n.expression.getText() === '$t' && ts.isStringLiteral(n.arguments[0])) { keys.add(n.arguments[0].text); n.arguments.slice(1).forEach(visit); return }
    if (ts.isStringLiteral(n) && JA.test(n.text)) { if (hints(n)) keys.add(n.text); else raw.push(`${f}: ${n.text}`) }
    if ((ts.isTemplateExpression(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isJsxText(n)) && JA.test(n.getText())) raw.push(`${f}: ${n.getText()}`)
    ts.forEachChild(n, visit)
  }
  visit(sf)
}
it('すべての文言に英訳がある', () => {
  expect(keys.size).toBeGreaterThan(400)
  expect([...keys].filter(k => !(k in en))).toEqual([])
})
it('英訳に日本語や差し込み番号の食い違いが無い', () => {
  const ph = (s: string) => [...s.matchAll(/\{\d\}/g)].map(m => m[0]).sort().join()
  expect(Object.entries(en).filter(([k, v]) => JA.test(v) || ph(k) !== ph(v))).toEqual([])
})
it('翻訳を通していない日本語が無い', () => {
  const allowed = /自動生成|言語 \/ Language|Language \/ 言語|^.*i18n\.ts: 日本語|漢字/
  expect(raw.filter(r => !allowed.test(r))).toEqual([])
})
it('差し込みと目印', () => {
  expect(translate('en', '{0} ファイル中 {1} 件', [2, 5])).toBe('5 results in 2 files')
  expect(translate('ja', '編集@op', [])).toBe('編集')
})
