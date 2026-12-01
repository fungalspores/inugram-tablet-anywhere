// Pane geometry. Everything that needs "how wide is the chat list / the chat"
// goes through here, so measure, layout and message sizing never disagree.
//
// Routines can only call members of Java values, hence the static-method class.

import {
  AU, JMath, LA, MIN_LEFT_DP, MIN_RIGHT_DP, RATIO, RATIO_MAX, RATIO_MIN,
  STOCK_LEFT_DP, STOCK_LEFT_PERMILLE,
} from './state.js'

export const Pane: any = inu.jvm.defineClass({
  staticMethods: {
    /**
     * Left pane width for a window `width` px wide with the given insets.
     * With a custom ratio (per-mille) it is clamped so that the chat keeps
     * MIN_RIGHT_DP and the list keeps MIN_LEFT_DP; without one it is
     * Telegram's own formula (at least 320dp, otherwise 35%).
     */
    leftWidth: {
      params: ['int', 'int', 'int'],
      returns: 'int',
      body: inu.jvm.routine(function (width: number, insetLeft: number, insetRight: number) {
        const r = RATIO.get()
        const avail = width - insetLeft - insetRight
        let left = insetLeft + avail * r / 1000
        if (r <= 0) left = insetLeft + avail * STOCK_LEFT_PERMILLE / 1000
        const max = width - insetRight - AU.dp(MIN_RIGHT_DP)
        const min = insetLeft + AU.dp(r > 0 ? MIN_LEFT_DP : STOCK_LEFT_DP)
        if (left > max) left = max
        if (left < min) left = min
        return left
      }),
    },
    /**
     * Width the chat pane gets for a window `width` px wide. Same result as
     * `width - leftWidth(width, 0, 0)` without calling back into this class
     * (a routine cannot capture the class it is defined in).
     */
    rightWidth: {
      params: ['int'],
      returns: 'int',
      body: inu.jvm.routine(function (width: number) {
        const r = RATIO.get()
        let left = width * r / 1000
        if (r <= 0) left = width * STOCK_LEFT_PERMILLE / 1000
        const max = width - AU.dp(MIN_RIGHT_DP)
        const min = AU.dp(r > 0 ? MIN_LEFT_DP : STOCK_LEFT_DP)
        if (left > max) left = max
        if (left < min) left = min
        return width - left
      }),
    },
    /** Window width in px: the launch layout if laid out, else the display size. */
    windowWidth: {
      params: [],
      returns: 'int',
      body: inu.jvm.routine(function () {
        const a = LA.instance
        if (a !== null) {
          const l = a.launchLayout
          if (l !== null) {
            const w = l.getWidth()
            if (w > 0) return w
          }
        }
        return AU.displaySize.x
      }),
    },
    /** True when the app shows two panes right now (not the single-pane "full size" mode). */
    twoPanes: {
      params: [],
      returns: 'boolean',
      body: inu.jvm.routine(function () {
        const a = LA.instance
        if (a === null || a.tabletFullSize) return false
        return a.actionBarLayout !== null && a.rightActionBarLayout !== null
      }),
    },
    /** Chat list share (per-mille) for a divider at x px of a `width` px wide window. */
    ratioAt: {
      params: ['int', 'int'],
      returns: 'int',
      body: inu.jvm.routine(function (x: number, width: number) {
        if (width <= 0) return RATIO.get()
        let r = JMath.round(x * 1000 / width)
        if (r < RATIO_MIN) r = RATIO_MIN
        if (r > RATIO_MAX) r = RATIO_MAX
        return r
      }),
    },
  },
})
