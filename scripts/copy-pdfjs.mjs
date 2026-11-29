// pdf.js が実行時に読む CMap・標準フォント・WASM をオフラインで使えるよう同梱する
import { cpSync } from 'node:fs'
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs'])
  cpSync(`node_modules/pdfjs-dist/${d}`, `src/renderer/public/pdfjs/${d}`, { recursive: true })
