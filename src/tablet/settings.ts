// Settings page: every option maps onto one atomic from state.ts; the routines
// pick the new value up on their next run, so most changes apply immediately.

import {
  DEFAULT_MIN_WINDOW_DP, ENABLED, FORCE_TABLET, GRIP_ON, LAYOUTS, LAST_ERROR, LAST_EVENT,
  MEASURES, MIN_LEFT_DP, MIN_RIGHT_DP, MIN_WINDOW, RATIO, RATIO_MIN, STOCK_LEFT_PERMILLE,
  getRatio, setEnabled, setForceTablet, setGripOn, setMinWindow, setRatio,
} from './state.js'
import { postInvalidatePanes } from './grip.js'

const RATIO_MIN_PCT = Math.ceil(RATIO_MIN / 10)

export type Relayout = () => void

/** describes the plugin state for the diagnostics row */
export type DiagInfo = () => string

const diagRow = (info: DiagInfo): any =>
  inu.ui.button({
    id: 'diag',
    text: 'Диагностика разделителя',
    subtitle: info(),
    multiline: true,
    onClick: () => {
      LAST_ERROR.call('set', null)
    },
  })

export const makeSettingsPage = (relayout: Relayout, diagInfo: DiagInfo): any => {
  const applyRatio = (permille: number): void => {
    setRatio(permille)
    relayout()
    postInvalidatePanes(100)
  }

  const page: any = inu.ui.settingsPage({
    title: 'Планшетный режим',
    items: () => [
      inu.ui.header('Режим'),
      inu.ui.check({
        id: 'enabled',
        text: 'Две панели в окне и split-screen',
        subtitle: 'Не только в полноэкранном режиме',
        checked: ENABLED.call('get'),
        onChange: (v: boolean) => {
          setEnabled(v)
          relayout()
        },
      }),
      inu.ui.slider({
        id: 'min',
        text: 'Минимальная ширина окна',
        min: 400,
        max: 1000,
        step: 20,
        value: MIN_WINDOW.call('get'),
        default: DEFAULT_MIN_WINDOW_DP,
        label: (v: number) => `${v} dp`,
        onChange: (v: number) => {
          setMinWindow(v)
          relayout()
        },
      }),
      inu.ui.check({
        id: 'force',
        text: 'Планшет даже в узком окне',
        subtitle: 'Если система считает окно «телефоном» (<600dp). Применяется после поворота, изменения окна или перезапуска',
        multiline: true,
        checked: FORCE_TABLET.call('get'),
        onChange: (v: boolean) => setForceTablet(v),
      }),
      inu.ui.separator('Окно уже этой ширины остаётся в одну панель: правой панели нужно место.'),

      inu.ui.header('Разделитель панелей'),
      inu.ui.check({
        id: 'grip',
        text: 'Перетаскиваемый разделитель',
        subtitle: 'Тяните полоску между списком чатов и чатом. Двойное нажатие сбрасывает ширину',
        checked: GRIP_ON.call('get'),
        onChange: (v: boolean) => {
          setGripOn(v)
          relayout()
        },
      }),
      inu.ui.slider({
        id: 'ratio',
        text: 'Ширина списка чатов',
        min: 0,
        max: 85,
        step: 1,
        value: Math.round(getRatio() / 10),
        default: 0,
        label: (v: number) => (v < RATIO_MIN_PCT ? 'как в Telegram' : `${v}%`),
        onChange: (v: number) => applyRatio(v < RATIO_MIN_PCT ? 0 : v * 10),
      }),
      inu.ui.button({
        id: 'reset',
        text: 'Сбросить ширину',
        onClick: () => {
          applyRatio(0)
          page.invalidate()
        },
      }),
      inu.ui.separator(
        `По умолчанию Telegram отдаёт списку чатов ${STOCK_LEFT_PERMILLE / 10}% (минимум ${MIN_LEFT_DP}dp). `
        + `Чату всегда остаётся минимум ${MIN_RIGHT_DP}dp.`,
      ),
      diagRow(diagInfo),
    ],
  })
  return page
}
