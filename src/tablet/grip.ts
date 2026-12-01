// The draggable divider ("grip") between the chat list and the chat, and the
// launch layout hooks that apply our split.
//
// The launch layout is an anonymous RelativeLayout created inside
// LaunchActivity.setupActionBarLayout(); its class is looked up at runtime (see
// index.ts). It gets one hook on onMeasure and one on onLayout. Each hook
// wraps the stock code in the two-pane scope (scope.ts) and then:
//   - onMeasure: re-measures both panes with the split from Pane, because the
//     stock pass always uses Telegram's own 35%;
//   - onLayout: lays both panes out at that split and puts the grip on the border.
//
// Declaration order matters: a routine captures free names by value when it is
// BUILT, so everything a routine uses has to be declared above it. Cross-
// routine calls go through static-method classes (routines only call members).

import {
  AU, ArrayDeque, AtomicBoolean, AtomicInteger, AtomicReference, ChatActivity, CREATE_PENDING,
  DOUBLE_TAP_MS, Drawable, DRAGGING, EXACTLY, GradientDrawable, GRIP_ON, GRIP_PREFIX, GRIP_TAG,
  JArray, JMath, LA, LayerDrawable, LEFT_WIDTH, Log, LOG_TAG, MAIN, MeasureSpec, PointerIcon,
  POINTER_GRAB, RATIO, RATIO_PREF_KEY, RATIO_PREFS, STOPPED, View, ViewGroup,
} from './state.js'
import { Pane } from './pane.js'
import { Scope } from './scope.js'

// ---------------------------------------------------------------------------
// constants and state
// ---------------------------------------------------------------------------

const GRIP_W: number = AU.callStatic('dp', 16)
const GRIP_HALF: number = Math.floor(GRIP_W / 2)

// state shared between touch events (atomics: read/written on the UI thread)
const DRAG_OFFSET: any = new AtomicInteger(0) // down x inside the grip
const LAST_DOWN: any = new AtomicReference() // down time, for double tap
const LAST_WHY: any = new AtomicReference() // last "grip hidden" reason, to log once

// ---------------------------------------------------------------------------
// helper classes (routines call them as members)
// ---------------------------------------------------------------------------

/** removes every grip of this plugin from `l` (stale ones from older plugin
 *  instances included) and returns ours if it is still there */
const FindGrip: any = inu.jvm.defineClass({
  staticMethods: {
    in: {
      params: ['android.view.ViewGroup'],
      returns: 'android.view.View',
      body: inu.jvm.routine(function (l: any) {
        let mine = null
        for (let i = l.getChildCount() - 1; i >= 0; i--) {
          const c = l.getChildAt(i)
          const t = c.getTag()
          if (t === null || !t.toString().startsWith(GRIP_PREFIX)) continue
          if (mine === null && GRIP_TAG.equals(t) && !STOPPED.get()) {
            mine = c
          } else {
            c.setOnTouchListener(null)
            l.removeViewInLayout(c)
          }
        }
        return mine
      }),
    },
  },
})

/** insets of the launch layout (androidx.core.graphics.Insets), 0 if unknown */
const Insets: any = inu.jvm.defineClass({
  staticMethods: {
    left: {
      params: ['android.view.View'],
      returns: 'int',
      body: inu.jvm.routine(function (l: any) {
        try {
          const ins = l.insets
          if (ins !== null) return ins.left
        } catch (e) {
        }
        return 0
      }),
    },
    right: {
      params: ['android.view.View'],
      returns: 'int',
      body: inu.jvm.routine(function (l: any) {
        try {
          const ins = l.insets
          if (ins !== null) return ins.right
        } catch (e) {
        }
        return 0
      }),
    },
  },
})

// ---------------------------------------------------------------------------
// routines posted to the main thread from JS (never during a layout pass)
// ---------------------------------------------------------------------------

/** creates the grip inside the current launch layout; `touch` is the listener */
const makeCreateGrip = (touch: any) => inu.jvm.routine(() => {
  CREATE_PENDING.set(false)
  try {
    if (STOPPED.get()) return
    const a = LA.instance
    if (a === null || a.launchLayout === null) return
    const l = a.launchLayout
    if (FindGrip.in(l) !== null) return
    const pill = new GradientDrawable()
    pill.setColor(0x99888888 | 0)
    pill.setCornerRadius(AU.dp(2) + 0.5)
    pill.setSize(AU.dp(4), AU.dp(56))
    const layers = JArray.newInstance(Drawable, 1)
    JArray.set(layers, 0, pill)
    const bg = new LayerDrawable(layers)
    bg.setLayerGravity(0, 17) // Gravity.CENTER
    const h = new View(a)
    h.setTag(GRIP_TAG)
    h.setBackground(bg)
    h.setAlpha(0.6)
    h.setClickable(true)
    h.setOnTouchListener(touch)
    try {
      h.setPointerIcon(PointerIcon.getSystemIcon(a, POINTER_GRAB))
    } catch (e) {
    }
    l.addView(h)
    l.requestLayout()
  } catch (e) {
    Log.e(LOG_TAG, 'createGrip failed: ' + e)
  }
})

/** removes every grip (unload, or the grip was switched off) */
const removeGrips = inu.jvm.routine(() => {
  try {
    const a = LA.instance
    if (a === null || a.launchLayout === null) return
    FindGrip.in(a.launchLayout)
    a.launchLayout.requestLayout()
  } catch (e) {
  }
})

/** after a width change both pane trees (and the open chat's messages) must be
 *  re-measured, otherwise nested screens keep their old size */
const invalidatePanes: any = inu.jvm.routine(() => {
  try {
    const a = LA.instance
    if (a === null) return
    const q = new ArrayDeque()
    if (a.actionBarLayout !== null) q.add(a.actionBarLayout.getView())
    if (a.rightActionBarLayout !== null) q.add(a.rightActionBarLayout.getView())
    let n = 0
    while (!q.isEmpty() && n < 5000) {
      const v = q.poll()
      n++
      v.forceLayout()
      if (v instanceof ViewGroup) {
        for (let i = 0; i < v.getChildCount(); i++) q.add(v.getChildAt(i))
      }
    }
    // message layouts are keyed by width with a 52dp hysteresis: reset them
    const rl = a.rightActionBarLayout
    const f = rl === null ? null : rl.getLastFragment()
    if (f !== null && f instanceof ChatActivity) {
      const msgs = f.messages
      if (msgs !== null) {
        for (const m of msgs) {
          m.forceUpdate = true
          m.layoutCreated = false
        }
      }
      const ad = f.chatAdapter
      if (ad !== null) ad.notifyDataSetChanged()
    }
    const l = a.launchLayout
    if (l !== null) l.requestLayout()
  } catch (e) {
    Log.e(LOG_TAG, 'invalidatePanes failed: ' + e)
  }
})

// ---------------------------------------------------------------------------
// the grip's touch handling
// ---------------------------------------------------------------------------

const GripTouch = inu.jvm.defineClass({
  interfaces: [inu.jvm.cls('android.view.View$OnTouchListener')],
  methods: {
    onTouch: {
      params: ['android.view.View', 'android.view.MotionEvent'],
      returns: 'boolean',
      body: inu.jvm.routine(function (v: any, e: any) {
        try {
          const p = v.getParent()
          if (p === null) return false
          const act = e.getActionMasked()
          if (act === 0) {
            // double tap resets the split to Telegram's default
            const now = e.getDownTime()
            const last = LAST_DOWN.get()
            LAST_DOWN.set(now)
            if (last !== null && now - last < DOUBLE_TAP_MS) {
              LAST_DOWN.set(null)
              RATIO.set(0)
              RATIO_PREFS.edit().putInt(RATIO_PREF_KEY, 0).apply()
              invalidatePanes.run()
              p.requestLayout()
              return true
            }
            DRAGGING.set(true)
            DRAG_OFFSET.set(JMath.round(e.getX()))
            v.setAlpha(1.0)
            p.requestDisallowInterceptTouchEvent(true)
            return true
          }
          if (act === 2) {
            if (!DRAGGING.get()) return false
            const w = p.getWidth()
            if (w > 0) {
              // divider x = grip left + finger offset inside the grip
              const x = v.getLeft() + e.getX() - DRAG_OFFSET.get()
              const r = Pane.ratioAt(JMath.round(x), w)
              if (r !== RATIO.get()) {
                RATIO.set(r)
                p.requestLayout()
              }
            }
            return true
          }
          if (act === 1 || act === 3) {
            if (!DRAGGING.get()) return false
            DRAGGING.set(false)
            v.setAlpha(0.6)
            if (act === 1) {
              RATIO_PREFS.edit().putInt(RATIO_PREF_KEY, RATIO.get()).apply()
              invalidatePanes.run()
            }
            return true
          }
          return true
        } catch (err) {
          Log.e(LOG_TAG, 'grip touch failed: ' + err)
          return false
        }
      }),
    },
  },
})
const TOUCH: any = new GripTouch()
const createGrip: any = makeCreateGrip(TOUCH)

// ---------------------------------------------------------------------------
// launch layout hooks
// ---------------------------------------------------------------------------

const measureHook = {
  before: inu.xposed.routine(() => Scope.enter()),
  after: inu.xposed.routine((ctx) => {
    try {
      const l = ctx.thisObject
      const a = LA.instance
      const width = l.getMeasuredWidth()
      const height = l.getMeasuredHeight()
      LEFT_WIDTH.set(0)
      if (a !== null && a.launchLayout === l && Pane.twoPanes()
        && a.actionBarLayout !== null && a.rightActionBarLayout !== null) {
        // the stock pass measured both panes with Telegram's 35%: do ours. Also
        // needed at the stock ratio, so the grip stays visible and the panes are
        // laid out at exactly the width Pane reports to message cells.
        const left = Pane.leftWidth(width, Insets.left(l), Insets.right(l))
        LEFT_WIDTH.set(left)
        a.actionBarLayout.getView().measure(
          MeasureSpec.makeMeasureSpec(left, EXACTLY), MeasureSpec.makeMeasureSpec(height, EXACTLY))
        a.rightActionBarLayout.getView().measure(
          MeasureSpec.makeMeasureSpec(width - left, EXACTLY), MeasureSpec.makeMeasureSpec(height, EXACTLY))
      }
      const h = FindGrip.in(l) // also drops stale grips
      if (h !== null) {
        h.measure(MeasureSpec.makeMeasureSpec(GRIP_W, EXACTLY), MeasureSpec.makeMeasureSpec(height, EXACTLY))
      }
    } catch (e) {
      Log.e(LOG_TAG, 'measure failed: ' + e)
    }
    Scope.exit()
  }),
}

const layoutHook = {
  before: inu.xposed.routine(() => Scope.enter()),
  after: inu.xposed.routine((ctx) => {
    try {
      const l = ctx.thisObject
      const a = LA.instance
      const h = FindGrip.in(l)
      if (STOPPED.get()) return
      let why = null
      if (!GRIP_ON.get()) why = 'switched off'
      else if (a === null || a.launchLayout !== l) why = 'other layout'
      else if (LEFT_WIDTH.get() <= 0) why = 'single pane'
      if (why !== null) {
        if (LAST_WHY.get() === null || !LAST_WHY.get().equals(why)) {
          LAST_WHY.set(why)
          Log.d(LOG_TAG, 'grip hidden: ' + why)
        }
        if (h !== null) h.layout(0, 0, 0, 0)
        return
      }
      LAST_WHY.set(null)
      if (h === null) {
        // never add views during a layout pass: create it on the next loop
        if (!CREATE_PENDING.getAndSet(true)) MAIN.call('post', createGrip)
        return
      }
      const lw = LEFT_WIDTH.get()
      const lv = a.actionBarLayout.getView()
      const rv = a.rightActionBarLayout.getView()
      lv.layout(0, 0, lw, lv.getMeasuredHeight())
      rv.layout(lw, 0, lw + rv.getMeasuredWidth(), rv.getMeasuredHeight())
      const left = lw - GRIP_HALF
      const height = l.getMeasuredHeight()
      if (h.getMeasuredHeight() !== height) {
        h.measure(MeasureSpec.makeMeasureSpec(GRIP_W, EXACTLY), MeasureSpec.makeMeasureSpec(height, EXACTLY))
      }
      h.layout(left, 0, left + GRIP_W, height)
    } catch (e) {
      Log.e(LOG_TAG, 'layout failed: ' + e)
    }
    Scope.exit()
  }),
}

/** the two hooks to install on the launch layout class */
export const launchLayoutHooks = {
  onMeasure: measureHook,
  onLayout: layoutHook,
}

export const postRemoveGrips = (): void => {
  MAIN.call('post', removeGrips)
}

export const postInvalidatePanes = (delayMs = 0): void => {
  MAIN.call('postDelayed', invalidatePanes, delayMs)
}
