// The "two-pane scope": the time window in which Telegram decides how many
// panes to show. Outside of it the plugin changes nothing.
//
// Stock Telegram uses one pane whenever AndroidUtilities.isInMultiwindow is
// true, or when a "small tablet" is in portrait. Inside the scope we answer
// "not multi-window" and "not a small tablet"; when the scope ends the real
// values are restored, so keyboard and emoji logic still sees the truth.
//
// Routines can only call members of Java values, so entering/leaving the scope
// is a static-method class that every hook routine calls directly.

import {
  AU, ENABLED, LA, MIN_WINDOW, SCOPE_DEPTH, SCOPE_FAKED,
} from './state.js'

export const Scope: any = inu.jvm.defineClass({
  staticMethods: {
    /** opens the scope (nested calls are counted, only the outermost one acts) */
    enter: {
      params: [],
      returns: 'void',
      body: inu.jvm.routine(function () {
        if (SCOPE_DEPTH.incrementAndGet() !== 1) return
        let fake = false
        if (ENABLED.get()) {
          const w = AU.displaySize.x / AU.density
          fake = w >= MIN_WINDOW.get()
        }
        SCOPE_FAKED.set(fake)
        if (fake) AU.isInMultiwindow = false
      }),
    },
    /** closes the scope and restores the real isInMultiwindow */
    exit: {
      params: [],
      returns: 'void',
      body: inu.jvm.routine(function () {
        if (SCOPE_DEPTH.decrementAndGet() > 0) return
        SCOPE_DEPTH.set(0)
        if (SCOPE_FAKED.get()) {
          SCOPE_FAKED.set(false)
          const a = LA.instance
          AU.isInMultiwindow = a !== null && a.isInMultiWindowMode()
        }
      }),
    },
  },
})

/** hook shape for methods that only need the scope around them */
export const scopeHook = {
  before: inu.xposed.routine(() => Scope.enter()),
  after: inu.xposed.routine(() => Scope.exit()),
}
