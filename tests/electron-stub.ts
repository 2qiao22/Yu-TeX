// ユニットテスト用: electron への依存を差し替える
import os from 'node:os'
import path from 'node:path'
export const app = { getPath: () => path.join(os.tmpdir(), 'yu-tex-test') }
