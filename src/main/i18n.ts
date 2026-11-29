import { translate } from '../shared/i18n'
import { getSettings } from './store'

export const $t = (key: string, ...args: unknown[]) => translate(getSettings().language, key, args)
