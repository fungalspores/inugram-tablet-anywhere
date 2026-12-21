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
// Rules this file follows (learned the hard way, see git history):
//   - a routine captures free names by value when BUILT: declare above, use below;
//   - a routine can only call members of Java values: shared logic lives in
//     static-method classes, never in bare JS functions or `.run()` on routines;
//   - a routine cannot hand another routine to Java (PluginRefusal: forbidden):
//     anything posted to the main thread is a defineClass Runnable;
//   - numbers cross as long: `setColor(int)` needs a value inside the int range.

import {
  AU, ArrayDeque, AtomicBoolean, AtomicReference, ChatActivity, CREATE_PENDING,
  Diag, DOUBLE_TAP_MS, Drawable, DRAGGING, EXACTLY, GradientDrawable, GRIP_ON, GRIP_PREFIX,
  GRIP_TAG, JArray, JMath, LA, LAYOUTS, LayerDrawable, LEFT_WIDTH, Log, LOG_TAG, MAIN,
  MeasureSpec, MEASURES, PointerIcon, POINTER_GRAB, RATIO, RATIO_PREF_KEY, RATIO_PREFS,
  STOPPED, View, ViewGroup,
} from './state.js'
import { Pane } from './pane.js'
import { Scope } from './scope.js'

// ---------------------------------------------------------------------------
// constants and state
// ---------------------------------------------------------------------------

const GRIP_W: number = AU.callStatic('dp', 16)
const GRIP_HALF: number = Math.floor(GRIP_W / 2)
// ARGB as a signed 32-bit int (see the note on numbers at the top)
const PILL_COLOR: number = 0x99888888 - 0x100000000

const DRAG_OFFSET: any = new AtomicReference() // down x inside the grip, as an Integer
const LAST_DOWN: any = new AtomicReference() // down time, for double tap
const LAST_WHY: any = new AtomicReference() // last "grip hidden" reason, logged once
const TOUCH_HOLDER: any = new AtomicReference() // the grip's touch listener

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

/** creates the grip inside the current launch layout; must run on the main thread */
const Create: any = inu.jvm.defineClass({
  staticMethods: {
    grip: {
      params: [],
      returns: 'void',
      body: inu.jvm.routine(function () {
        CREATE_PENDING.set(false)
        try {
          if (STOPPED.get()) return
          const a = LA.instance
          if (a === null || a.launchLayout === null) {
            Diag.event('create: no activity')
            return
          }
          const l = a.launchLayout
          if (FindGrip.in(l) !== null) return
          const pill = new GradientDrawable()
          pill.setColor(PILL_COLOR)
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
          const touch = TOUCH_HOLDER.get()
          if (touch !== null) h.setOnTouchListener(touch)
          try {
            h.setPointerIcon(PointerIcon.getSystemIcon(a, POINTER_GRAB))
          } catch (e) {
          }
          // z-order: stock children are background, left pane, right pane,
          // shadowTablet, layersView. Insert before the shadow so pop-ups and
          // their dimming cover the grip (it used to be added last, on top of them).
          let idx = -1
          const shadow = a.shadowTablet
          if (shadow !== null) idx = l.indexOfChild(shadow)
          if (idx < 0) {
            const lv = a.layersActionBarLayout
            if (lv !== null) idx = l.indexOfChild(lv.getView())
          }
          if (idx >= 0) l.addView(h, idx)
          else l.addView(h)
          l.requestLayout()
          Diag.event('created')
        } catch (e) {
          Diag.error('create', e)
        }
      }),
    },
  },
})

/** after a width change both pane trees (and the open chat's messages) must be
 *  re-measured, otherwise nested screens keep their old size */
const Invalidate: any = inu.jvm.defineClass({
  staticMethods: {
    panes: {
      params: [],
      returns: 'void',
      body: inu.jvm.routine(function () {
        try {
          const a = LA.instance
          if (a === null) return
          const q = new ArrayDeque()
          if (a.actionBarLayout !== null) q.add(a.actionBarLayout.getView())
          if (a.rightActionBarLayout !== null) q.add(a.rightActionBarLayout.getView())
          if (a.layersActionBarLayout !== null) q.add(a.layersActionBarLayout.getView())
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
          Diag.error('invalidate', e)
        }
      }),
    },
  },
})

/** true when the chat pane shows an overlay that reaches the pane border
 *  (attach menu / bots menu): the grip is a sibling above the pane and would
 *  be drawn over it */
const Overlays: any = inu.jvm.defineClass({
  staticMethods: {
    chatCovered: {
      params: [],
      returns: 'boolean',
      body: inu.jvm.routine(function () {
        const a = LA.instance
        if (a === null || a.rightActionBarLayout === null) return false
        const f = a.rightActionBarLayout.getLastFragment()
        if (f === null || !(f instanceof ChatActivity)) return false
        const alert = f.chatAttachAlert
        return alert !== null && alert.isShowing()
      }),
    },
  },
})

/** Java Runnables for the main thread (routines cannot be posted directly) */
const RunnableC: any = inu.jvm.cls('java.lang.Runnable')
const PostedCreate: any = inu.jvm.defineClass({
  interfaces: [RunnableC],
  methods: {
    run: {
      params: [],
      returns: 'void',
      body: inu.jvm.routine(function () { Create.grip() }),
    },
  },
})
const PostedInvalidate: any = inu.jvm.defineClass({
  interfaces: [RunnableC],
  methods: {
    run: {
      params: [],
      returns: 'void',
      body: inu.jvm.routine(function () { Invalidate.panes() }),
    },
  },
})
const PostedRemove: any = inu.jvm.defineClass({
  interfaces: [RunnableC],
  methods: {
    run: {
      params: [],
      returns: 'void',
      body: inu.jvm.routine(function () {
        try {
          const a = LA.instance
          if (a === null || a.launchLayout === null) return
          FindGrip.in(a.launchLayout)
          a.launchLayout.requestLayout()
        } catch (e) {
        }
      }),
    },
  },
})
const INVALIDATE_RUNNABLE: any = new PostedInvalidate()
const CREATE_RUNNABLE: any = new PostedCreate()
const REMOVE_RUNNABLE: any = new PostedRemove()

// ---------------------------------------------------------------------------
// the grip's touch handling
// ---------------------------------------------------------------------------

const GripTouch: any = inu.jvm.defineClass({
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
              Invalidate.panes()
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
              const x = v.getLeft() + e.getX() - DRAG_OFFSET.get().intValue()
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
              Invalidate.panes()
            }
            return true
          }
          return true
        } catch (err) {
          Diag.error('touch', err)
          return false
        }
      }),
    },
  },
})
const TOUCH: any = new GripTouch()
TOUCH_HOLDER.call('set', TOUCH)

// ---------------------------------------------------------------------------
// launch layout hooks
// ---------------------------------------------------------------------------

const measureHook = {
  before: inu.xposed.routine(() => Scope.enter()),
  after: inu.xposed.routine((ctx) => {
    try {
      MEASURES.incrementAndGet()
      const l = ctx.thisObject
      const a = LA.instance
      const width = l.getMeasuredWidth()
      const height = l.getMeasuredHeight()
      LEFT_WIDTH.set(0)
      if (a !== null && a.launchLayout === l && Pane.twoPanes()
        && a.actionBarLayout !== null && a.rightActionBarLayout !== null) {
        // the stock pass measured both panes with Telegram's 35%: do ours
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
      Diag.error('measure', e)
    }
    Scope.exit()
  }),
}

const layoutHook = {
  before: inu.xposed.routine(() => Scope.enter()),
  after: inu.xposed.routine((ctx) => {
    try {
      LAYOUTS.incrementAndGet()
      const l = ctx.thisObject
      const a = LA.instance
      const h = FindGrip.in(l)
      if (STOPPED.get()) return
      let why = null
      if (!GRIP_ON.get()) why = 'switched off'
      else if (a === null || a.launchLayout !== l) why = 'other layout'
      else if (LEFT_WIDTH.get() <= 0) why = 'single pane'
      else if (Overlays.chatCovered()) why = 'chat overlay'
      if (why !== null) {
        const last = LAST_WHY.get()
        if (last === null || !last.equals(why)) {
          LAST_WHY.set(why)
          Diag.event('hidden: ' + why)
        }
        if (h !== null) h.layout(0, 0, 0, 0)
        return
      }
      LAST_WHY.set(null)
      if (h === null) {
        // never add views during a layout pass, and a routine cannot post to
        // Java: just raise the flag, the JS side (index.ts) posts the creation
        CREATE_PENDING.set(true)
        Diag.event('waiting for create')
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
      Diag.event('shown at x=' + left)
    } catch (e) {
      Diag.error('layout', e)
    }
    Scope.exit()
  }),
}

/** the two hooks to install on the launch layout class */
export const launchLayoutHooks = {
  onMeasure: measureHook,
  onLayout: layoutHook,
}

/** called from JS: when a layout pass asked for the grip, create it on the main thread */
export const pumpGrip = (): void => {
  if (!CREATE_PENDING.call('get') || STOPPED.call('get')) return
  MAIN.call('post', CREATE_RUNNABLE)
}

/** run after a ratio change from the settings page */
export const postInvalidatePanes = (delayMs = 0): void => {
  MAIN.call('postDelayed', INVALIDATE_RUNNABLE, delayMs)
}

export const postRemoveGrips = (): void => {
  MAIN.call('post', REMOVE_RUNNABLE)
}
