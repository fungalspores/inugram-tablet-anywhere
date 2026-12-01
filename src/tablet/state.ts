// Shared state of the plugin: Java handles, persistent settings and the atomics
// that compiled routines (running on the UI thread) read and write.
//
// A routine captures its free names by value when it is built and can only
// capture `const` bindings and imports, so everything a routine touches is a
// `const` here (atomics for values that change at runtime).

// ---------------------------------------------------------------------------
// Telegram / Android classes
// ---------------------------------------------------------------------------

export const AU: any = inu.jvm.cls('org.telegram.messenger.AndroidUtilities')
export const LA: any = inu.jvm.cls('org.telegram.ui.LaunchActivity')
export const ChatActivity: any = inu.jvm.cls('org.telegram.ui.ChatActivity')
export const ChatMessageCell: any = inu.jvm.cls('org.telegram.ui.Cells.ChatMessageCell')

export const View: any = inu.jvm.cls('android.view.View')
export const ViewGroup: any = inu.jvm.cls('android.view.ViewGroup')
export const MeasureSpec: any = inu.jvm.cls('android.view.View$MeasureSpec')
export const PointerIcon: any = inu.jvm.cls('android.view.PointerIcon')
export const GradientDrawable: any = inu.jvm.cls('android.graphics.drawable.GradientDrawable')
export const LayerDrawable: any = inu.jvm.cls('android.graphics.drawable.LayerDrawable')
export const Drawable: any = inu.jvm.cls('android.graphics.drawable.Drawable')
export const JArray: any = inu.jvm.cls('java.lang.reflect.Array')
export const ArrayDeque: any = inu.jvm.cls('java.util.ArrayDeque')
export const Handler: any = inu.jvm.cls('android.os.Handler')
export const Looper: any = inu.jvm.cls('android.os.Looper')
export const Log: any = inu.jvm.cls('android.util.Log')
export const JMath: any = inu.jvm.cls('java.lang.Math')

export const AtomicBoolean: any = inu.jvm.cls('java.util.concurrent.atomic.AtomicBoolean')
export const AtomicInteger: any = inu.jvm.cls('java.util.concurrent.atomic.AtomicInteger')
export const AtomicReference: any = inu.jvm.cls('java.util.concurrent.atomic.AtomicReference')

export const MAIN: any = new Handler(Looper.callStatic('getMainLooper'))
export const EXACTLY = 1 << 30 // MeasureSpec.EXACTLY
export const POINTER_GRAB = 1014 // PointerIcon.TYPE_GRAB
export const LOG_TAG: any = 'TabletAnywhere'

// ---------------------------------------------------------------------------
// persistent settings
// ---------------------------------------------------------------------------

// Most settings live in the plugin's localStorage. The divider ratio is the
// exception: the drag routine cannot touch JS, so it writes it through
// SharedPreferences (the key is exported below) and is read back from there on load.
const ApplicationLoader: any = inu.jvm.cls('org.telegram.messenger.ApplicationLoader')
const PREFS: any = ApplicationLoader.getStaticField('applicationContext')
  .call('getSharedPreferences', 'inu_tablet_anywhere', 0)
const RATIO_KEY = 'ratio'

function readBool(key: string, def: boolean): boolean {
  const v = localStorage.getItem(key)
  return v === null ? def : v === '1'
}
function writeBool(key: string, value: boolean): void {
  localStorage.setItem(key, value ? '1' : '0')
}
function readInt(key: string, def: number): number {
  const n = Number.parseInt(localStorage.getItem(key) ?? '', 10)
  return Number.isFinite(n) ? n : def
}
function writeInt(key: string, value: number): void {
  localStorage.setItem(key, String(value))
}

// ---------------------------------------------------------------------------
// layout limits
// ---------------------------------------------------------------------------

export const DEFAULT_MIN_WINDOW_DP = 600 // below this the app stays single-pane
export const MIN_LEFT_DP = 260 // the chat list never gets narrower than this
export const MIN_RIGHT_DP = 320 // the chat never gets narrower than this
export const STOCK_LEFT_DP = 320 // Telegram's own minimum for the chat list
export const STOCK_LEFT_PERMILLE = 350 // Telegram's own split: 35% for the list
export const RATIO_MIN = 150 // chat list share, per-mille of the window width
export const RATIO_MAX = 850
export const DOUBLE_TAP_MS = 400 // double tap on the grip resets the split

// ---------------------------------------------------------------------------
// runtime state (atomics: read/written from routines on the UI thread)
// ---------------------------------------------------------------------------

export const ENABLED: any = new AtomicBoolean(readBool('enabled', true))
export const FORCE_TABLET: any = new AtomicBoolean(readBool('force', false))
export const MIN_WINDOW: any = new AtomicInteger(readInt('minWindowDp', DEFAULT_MIN_WINDOW_DP))
export const GRIP_ON: any = new AtomicBoolean(readBool('grip', true))

/** chat list share of the window width in per-mille, 0 = Telegram's own split */
export const RATIO: any = new AtomicInteger(PREFS.call('getInt', RATIO_KEY, 0))

/** nesting depth of the "two-pane scope" (see hooks.ts), > 0 while faking */
export const SCOPE_DEPTH: any = new AtomicInteger(0)
export const SCOPE_FAKED: any = new AtomicBoolean(false)

/** left pane width applied by the last measure pass, 0 = not in two-pane mode */
export const LEFT_WIDTH: any = new AtomicInteger(0)

export const STOPPED: any = new AtomicBoolean(false)
/** a grip creation is already posted to the main thread */
export const CREATE_PENDING: any = new AtomicBoolean(false)

// diagnostics (shown on the settings page; see settings.ts)
export const LAST_EVENT: any = new AtomicReference('\u2014')
export const LAST_ERROR: any = new AtomicReference(null)
export const MEASURES: any = new AtomicInteger(0)
export const LAYOUTS: any = new AtomicInteger(0)

/** routines record the last event / error through this (they can only call members) */
export const Diag: any = inu.jvm.defineClass({
  staticMethods: {
    event: {
      params: ['java.lang.String'],
      returns: 'void',
      body: inu.jvm.routine(function (msg: string) {
        LAST_EVENT.set(msg)
        Log.d(LOG_TAG, msg)
      }),
    },
    error: {
      params: ['java.lang.String', 'java.lang.Throwable'],
      returns: 'void',
      body: inu.jvm.routine(function (where: string, e: any) {
        LAST_ERROR.set(where + ': ' + e)
        Log.e(LOG_TAG, where + ' failed: ' + e)
      }),
    },
  },
})
/** true between ACTION_DOWN and ACTION_UP/CANCEL of a grip drag */
export const DRAGGING: any = new AtomicBoolean(false)

/** identifies our grip views; a fresh suffix per plugin instance, so grips left
 *  behind by a previous instance (unload cannot touch the UI thread) are
 *  recognised by the prefix and removed */
export const GRIP_PREFIX: any = 'inu.tablet-anywhere.grip'
export const GRIP_TAG: any = GRIP_PREFIX + '.' + Date.now()

/** SharedPreferences handle and key, so routines can persist the ratio themselves */
export const RATIO_PREFS: any = PREFS
export const RATIO_PREF_KEY: any = RATIO_KEY

// ---------------------------------------------------------------------------
// JS-side setters (the drag routine writes RATIO and persists it itself)
// ---------------------------------------------------------------------------

export function setEnabled(v: boolean): void {
  ENABLED.call('set', v)
  writeBool('enabled', v)
}
export function setForceTablet(v: boolean): void {
  FORCE_TABLET.call('set', v)
  writeBool('force', v)
}
export function setMinWindow(dp: number): void {
  MIN_WINDOW.call('set', dp)
  writeInt('minWindowDp', dp)
}
export function setGripOn(v: boolean): void {
  GRIP_ON.call('set', v)
  writeBool('grip', v)
}
export function setRatio(permille: number): void {
  RATIO.call('set', permille)
  PREFS.call('edit').call('putInt', RATIO_KEY, permille).call('apply')
}
export function getRatio(): number {
  return RATIO.call('get') as number
}
