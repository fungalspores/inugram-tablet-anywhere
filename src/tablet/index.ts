// Tablet Anywhere — Inugram plugin.
//
// Keeps Telegram's two-pane (tablet) layout in split-screen, freeform/desktop
// windows and portrait, and adds a draggable divider between the chat list
// and the chat.
//
// Layout of the plugin:
//   state.ts     Java handles, persistent settings, atomics shared with routines
//   pane.ts      pane geometry (chat list / chat widths) — one source of truth
//   scope.ts     the "two-pane scope" in which Telegram decides the pane count
//   hooks.ts     all hooks except the launch layout's own measure/layout
//   grip.ts      the divider and the launch layout measure/layout hooks
//   settings.ts  the settings page
//   index.ts     wiring: install hooks, find the launch layout, lifecycle

import {
  AU, LA, LAYOUTS, LAST_ERROR, LAST_EVENT, LOG_TAG, Log, MAIN, MEASURES, SCOPE_DEPTH, STOPPED,
} from './state.js'
import { installHooks } from './hooks.js'
import { launchLayoutHooks, postRemoveGrips, pumpGrip } from './grip.js'
import { makeSettingsPage } from './settings.js'

const disposers: (() => void)[] = installHooks()

// ---------------------------------------------------------------------------
// relayout: ask Telegram to redo checkLayout + the launch layout
// ---------------------------------------------------------------------------

const relayout = inu.jvm.routine(() => {
  try {
    const a = LA.instance
    if (a === null) return
    a.checkLayout()
    const l = a.launchLayout
    if (l !== null) {
      l.requestLayout()
      l.invalidate()
    }
  } catch (e) {
  }
})

const refresh = (): void => {
  MAIN.call('post', relayout)
}

// ---------------------------------------------------------------------------
// the launch layout: an anonymous class, looked up at runtime
// ---------------------------------------------------------------------------

let layoutHooked = false

/** hooks onMeasure/onLayout of the current launch layout's class; true once done */
function hookLaunchLayout(): boolean {
  if (layoutHooked) return true
  const activity = LA.getStaticField('instance')
  if (activity === null) return false
  const layout = activity.getField('launchLayout')
  if (layout === null) return false
  const cls = layout.call('getClass') as JavaClass
  disposers.push(inu.xposed.hookAllOverloads(cls, 'onMeasure', launchLayoutHooks.onMeasure))
  disposers.push(inu.xposed.hookAllOverloads(cls, 'onLayout', launchLayoutHooks.onLayout))
  layoutHooked = true
  Log.d(LOG_TAG, 'launch layout hooked')
  refresh()
  return true
}

function hookLaunchLayoutSafely(): void {
  try {
    hookLaunchLayout()
  } catch (e) {
    console.error('tablet: hook failed', e)
  }
}

// the layout is rebuilt on account switches etc. — same class, so one hook is
// enough, but it only exists once the activity has been created.
disposers.push(inu.xposed.hookAllOverloads(LA, 'setupActionBarLayout', {
  after() {
    // hooks can only be registered on the plugin thread
    setTimeout(() => {
      hookLaunchLayoutSafely()
      refresh()
    }, 0)
  },
}))

// the JS phase above may be skipped (busy engine on startup), so also poll
hookLaunchLayoutSafely()
// The same tick serves the grip: a layout pass only raises a flag (routines
// cannot post to Java), and the plugin thread posts the creation.
const poll = setInterval(() => {
  hookLaunchLayoutSafely()
  pumpGrip()
}, 200)

// ---------------------------------------------------------------------------
// settings
// ---------------------------------------------------------------------------

const diagInfo = (): string => {
  const err = LAST_ERROR.call('get')
  const lines = [
    `hooked=${layoutHooked} measures=${MEASURES.call('get')} layouts=${LAYOUTS.call('get')} ${LAST_EVENT.call('get')}`,
  ]
  if (err !== null) lines.push('error: ' + err)
  return lines.join('\n')
}

inu.registerSettings(makeSettingsPage(refresh, diagInfo))

// ---------------------------------------------------------------------------
// lifecycle
// ---------------------------------------------------------------------------

inu.onUnload(() => {
  clearInterval(poll)
  for (const d of disposers) {
    try {
      d()
    } catch {}
  }
  STOPPED.call('set', true)
  SCOPE_DEPTH.call('set', 0)
  // put the real multi-window flag back in case a hook was mid-scope
  try {
    const a = LA.getStaticField('instance')
    AU.setStaticField('isInMultiwindow', a !== null && a.call('isInMultiWindowMode'))
  } catch {}
  postRemoveGrips()
})
