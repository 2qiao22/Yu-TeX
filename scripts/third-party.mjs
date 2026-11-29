// アプリに同梱されるライブラリのライセンス文を集めて THIRD_PARTY_NOTICES.txt を作る
import fs from 'node:fs'
import path from 'node:path'

const roots = [
  'react', 'react-dom', 'zustand', 'lucide-react', 'pdfjs-dist', 'katex', 'jszip', 'node-pty', '@xterm/xterm', '@xterm/addon-fit',
  '@codemirror/state', '@codemirror/view', '@codemirror/language', '@codemirror/commands', '@codemirror/search', '@codemirror/autocomplete',
  '@codemirror/lint', '@codemirror/merge', '@replit/codemirror-vim', '@replit/codemirror-emacs', '@lezer/highlight'
]
const seen = new Map()
const missing = []
const visit = name => {
  if (seen.has(name)) return
  const dir = path.join('node_modules', name)
  if (!fs.existsSync(dir)) return
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
  const files = fs.readdirSync(dir).filter(f => /^(licen[cs]e|notice|copying)/i.test(f) && fs.statSync(path.join(dir, f)).isFile())
  if (!files.length) missing.push(name)
  seen.set(name, `${pkg.name} ${pkg.version} (${pkg.license})\n\n` + (files.length ? files.map(f => fs.readFileSync(path.join(dir, f), 'utf8').trim()).join('\n\n') : `License: ${pkg.license}`))
  Object.keys(pkg.dependencies ?? {}).forEach(visit)
}
roots.forEach(visit)
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  const dir = path.join('node_modules/pdfjs-dist', d)
  for (const f of fs.readdirSync(dir).filter(f => /licen[cs]e/i.test(f))) seen.set(`pdfjs ${d}/${f}`, `pdfjs-dist: ${d}/${f}\n\n` + fs.readFileSync(path.join(dir, f), 'utf8').trim())
}
const bar = '\n\n' + '='.repeat(78) + '\n\n'
fs.writeFileSync('THIRD_PARTY_NOTICES.txt', 'Yu-TeX bundles the following third-party software.\nElectron and Chromium licenses are shipped next to the executable.' + bar + [...seen.values()].join(bar) + '\n')
console.log(`${seen.size} notices`, missing.length ? 'no license file: ' + missing.join(', ') : '')
