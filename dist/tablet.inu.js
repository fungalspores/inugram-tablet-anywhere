// ==InuPlugin==
// @name         Tablet Anywhere
// @id           com.github.fungalspores.tablet-anywhere
// @author       fungalspores
// @version      1.4.0
// @description  Two-pane tablet layout in split-screen, windows and portrait, not only fullscreen
// @description:ru Планшетный режим (две панели) в split-screen, окне и портрете, а не только на весь экран
// @icon         inu://settings
// @grant        unsafe.jvm
// @grant        unsafe.xposed
// @plugin-api   1
// @platform     android
// ==/InuPlugin==


// src/tablet/state.ts
var AU = inu.jvm.cls("org.telegram.messenger.AndroidUtilities");
var LA = inu.jvm.cls("org.telegram.ui.LaunchActivity");
var ChatActivity = inu.jvm.cls("org.telegram.ui.ChatActivity");
var ChatMessageCell = inu.jvm.cls("org.telegram.ui.Cells.ChatMessageCell");
var View = inu.jvm.cls("android.view.View");
var ViewGroup = inu.jvm.cls("android.view.ViewGroup");
var MeasureSpec = inu.jvm.cls("android.view.View$MeasureSpec");
var PointerIcon = inu.jvm.cls("android.view.PointerIcon");
var GradientDrawable = inu.jvm.cls("android.graphics.drawable.GradientDrawable");
var LayerDrawable = inu.jvm.cls("android.graphics.drawable.LayerDrawable");
var Drawable = inu.jvm.cls("android.graphics.drawable.Drawable");
var JArray = inu.jvm.cls("java.lang.reflect.Array");
var ArrayDeque = inu.jvm.cls("java.util.ArrayDeque");
var Handler = inu.jvm.cls("android.os.Handler");
var Looper = inu.jvm.cls("android.os.Looper");
var Log = inu.jvm.cls("android.util.Log");
var JMath = inu.jvm.cls("java.lang.Math");
var AtomicBoolean = inu.jvm.cls("java.util.concurrent.atomic.AtomicBoolean");
var AtomicInteger = inu.jvm.cls("java.util.concurrent.atomic.AtomicInteger");
var AtomicReference = inu.jvm.cls("java.util.concurrent.atomic.AtomicReference");
var MAIN = new Handler(Looper.callStatic("getMainLooper"));
var EXACTLY = 1 << 30;
var POINTER_GRAB = 1014;
var LOG_TAG = "TabletAnywhere";
var ApplicationLoader = inu.jvm.cls("org.telegram.messenger.ApplicationLoader");
var PREFS = ApplicationLoader.getStaticField("applicationContext").call("getSharedPreferences", "inu_tablet_anywhere", 0);
var RATIO_KEY = "ratio";
function readBool(key, def) {
  const v = localStorage.getItem(key);
  return v === null ? def : v === "1";
}
function writeBool(key, value) {
  localStorage.setItem(key, value ? "1" : "0");
}
function readInt(key, def) {
  const n = Number.parseInt(localStorage.getItem(key) ?? "", 10);
  return Number.isFinite(n) ? n : def;
}
function writeInt(key, value) {
  localStorage.setItem(key, String(value));
}
var DEFAULT_MIN_WINDOW_DP = 600;
var MIN_LEFT_DP = 260;
var MIN_RIGHT_DP = 320;
var STOCK_LEFT_DP = 320;
var STOCK_LEFT_PERMILLE = 350;
var RATIO_MIN = 150;
var RATIO_MAX = 850;
var DOUBLE_TAP_MS = 400;
var ENABLED = new AtomicBoolean(readBool("enabled", true));
var FORCE_TABLET = new AtomicBoolean(readBool("force", false));
var MIN_WINDOW = new AtomicInteger(readInt("minWindowDp", DEFAULT_MIN_WINDOW_DP));
var GRIP_ON = new AtomicBoolean(readBool("grip", true));
var RATIO = new AtomicInteger(PREFS.call("getInt", RATIO_KEY, 0));
var SCOPE_DEPTH = new AtomicInteger(0);
var SCOPE_FAKED = new AtomicBoolean(false);
var LEFT_WIDTH = new AtomicInteger(0);
var STOPPED = new AtomicBoolean(false);
var CREATE_PENDING = new AtomicBoolean(false);
var LAST_EVENT = new AtomicReference("—");
var LAST_ERROR = new AtomicReference(null);
var MEASURES = new AtomicInteger(0);
var LAYOUTS = new AtomicInteger(0);
var Diag = inu.jvm.defineClass({
  staticMethods: {
    event: {
      params: ["java.lang.String"],
      returns: "void",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function (msg: string) {
                LAST_EVENT.set(msg)
                Log.d(LOG_TAG, msg)
              }`,
        captures: ["LAST_EVENT", "Log", "LOG_TAG"],
        slots: 0,
        code: [
          ["capture", 0],
          ["capture", 1],
          ["capture", 2],
          ["arg", [0]],
          ["call", 0, ["set"], [3]],
          ["call", 1, ["d"], [2, 3]]
        ],
        tries: []
      }, [LAST_EVENT, Log, LOG_TAG])
    },
    error: {
      params: ["java.lang.String", "java.lang.Throwable"],
      returns: "void",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function (where: string, e: any) {
                LAST_ERROR.set(where + ': ' + e)
                Log.e(LOG_TAG, where + ' failed: ' + e)
              }`,
        captures: ["LAST_ERROR", "Log", "LOG_TAG"],
        slots: 0,
        code: [
          ["capture", 0],
          ["capture", 1],
          ["capture", 2],
          ["arg", [0]],
          ["add", 3, [": "]],
          ["arg", [1]],
          ["add", 4, 5],
          ["call", 0, ["set"], [6]],
          ["add", 3, [" failed: "]],
          ["add", 8, 5],
          ["call", 1, ["e"], [2, 9]]
        ],
        tries: []
      }, [LAST_ERROR, Log, LOG_TAG])
    }
  }
});
var DRAGGING = new AtomicBoolean(false);
var GRIP_PREFIX = "inu.tablet-anywhere.grip";
var GRIP_TAG = GRIP_PREFIX + "." + Date.now();
var RATIO_PREFS = PREFS;
var RATIO_PREF_KEY = RATIO_KEY;
function setEnabled(v) {
  ENABLED.call("set", v);
  writeBool("enabled", v);
}
function setForceTablet(v) {
  FORCE_TABLET.call("set", v);
  writeBool("force", v);
}
function setMinWindow(dp) {
  MIN_WINDOW.call("set", dp);
  writeInt("minWindowDp", dp);
}
function setGripOn(v) {
  GRIP_ON.call("set", v);
  writeBool("grip", v);
}
function setRatio(permille) {
  RATIO.call("set", permille);
  PREFS.call("edit").call("putInt", RATIO_KEY, permille).call("apply");
}
function getRatio() {
  return RATIO.call("get");
}

// src/tablet/pane.ts
var Pane = inu.jvm.defineClass({
  staticMethods: {
    /**
     * Left pane width for a window `width` px wide with the given insets.
     * With a custom ratio (per-mille) it is clamped so that the chat keeps
     * MIN_RIGHT_DP and the list keeps MIN_LEFT_DP; without one it is
     * Telegram's own formula (at least 320dp, otherwise 35%).
     */
    leftWidth: {
      params: ["int", "int", "int"],
      returns: "int",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function (width: number, insetLeft: number, insetRight: number) {
                const r = RATIO.get()
                const avail = width - insetLeft - insetRight
                let left = insetLeft + avail * r / 1000
                if (r <= 0) left = insetLeft + avail * STOCK_LEFT_PERMILLE / 1000
                const max = width - insetRight - AU.dp(MIN_RIGHT_DP)
                const min = insetLeft + AU.dp(r > 0 ? MIN_LEFT_DP : STOCK_LEFT_DP)
                if (left > max) left = max
                if (left < min) left = min
                return left
              }`,
        captures: ["RATIO", "STOCK_LEFT_PERMILLE", "AU", "MIN_RIGHT_DP", "MIN_LEFT_DP", "STOCK_LEFT_DP"],
        slots: 2,
        code: [
          ["capture", 0],
          ["capture", 1],
          ["capture", 2],
          ["capture", 3],
          ["capture", 4],
          ["capture", 5],
          ["call", 0, ["get"], []],
          ["arg", [0]],
          ["arg", [1]],
          ["sub", 7, 8],
          ["arg", [2]],
          ["sub", 9, 10],
          ["mul", 11, 6],
          ["div", 12, [1e3]],
          ["add", 8, 13],
          ["setSlot", 0, 14],
          ["le", 6, [0]],
          ["jumpIfFalsy", 16, 22],
          ["mul", 11, 1],
          ["div", 18, [1e3]],
          ["add", 8, 19],
          ["setSlot", 0, 20],
          ["sub", 7, 10],
          ["call", 2, ["dp"], [3]],
          ["sub", 22, 23],
          ["gt", 6, [0]],
          ["jumpIfFalsy", 25, 29],
          ["setSlot", 1, 4],
          ["jump", 30],
          ["setSlot", 1, 5],
          ["getSlot", 1],
          ["call", 2, ["dp"], [30]],
          ["add", 8, 31],
          ["getSlot", 0],
          ["gt", 33, 24],
          ["jumpIfFalsy", 34, 37],
          ["setSlot", 0, 24],
          ["getSlot", 0],
          ["lt", 37, 32],
          ["jumpIfFalsy", 38, 41],
          ["setSlot", 0, 32],
          ["getSlot", 0],
          ["return", 41]
        ],
        tries: []
      }, [RATIO, STOCK_LEFT_PERMILLE, AU, MIN_RIGHT_DP, MIN_LEFT_DP, STOCK_LEFT_DP])
    },
    /**
     * Width the chat pane gets for a window `width` px wide. Same result as
     * `width - leftWidth(width, 0, 0)` without calling back into this class
     * (a routine cannot capture the class it is defined in).
     */
    rightWidth: {
      params: ["int"],
      returns: "int",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function (width: number) {
                const r = RATIO.get()
                let left = width * r / 1000
                if (r <= 0) left = width * STOCK_LEFT_PERMILLE / 1000
                const max = width - AU.dp(MIN_RIGHT_DP)
                const min = AU.dp(r > 0 ? MIN_LEFT_DP : STOCK_LEFT_DP)
                if (left > max) left = max
                if (left < min) left = min
                return width - left
              }`,
        captures: ["RATIO", "STOCK_LEFT_PERMILLE", "AU", "MIN_RIGHT_DP", "MIN_LEFT_DP", "STOCK_LEFT_DP"],
        slots: 2,
        code: [
          ["capture", 0],
          ["capture", 1],
          ["capture", 2],
          ["capture", 3],
          ["capture", 4],
          ["capture", 5],
          ["call", 0, ["get"], []],
          ["arg", [0]],
          ["mul", 7, 6],
          ["div", 8, [1e3]],
          ["setSlot", 0, 9],
          ["le", 6, [0]],
          ["jumpIfFalsy", 11, 16],
          ["mul", 7, 1],
          ["div", 13, [1e3]],
          ["setSlot", 0, 14],
          ["call", 2, ["dp"], [3]],
          ["sub", 7, 16],
          ["gt", 6, [0]],
          ["jumpIfFalsy", 18, 22],
          ["setSlot", 1, 4],
          ["jump", 23],
          ["setSlot", 1, 5],
          ["getSlot", 1],
          ["call", 2, ["dp"], [23]],
          ["getSlot", 0],
          ["gt", 25, 17],
          ["jumpIfFalsy", 26, 29],
          ["setSlot", 0, 17],
          ["getSlot", 0],
          ["lt", 29, 24],
          ["jumpIfFalsy", 30, 33],
          ["setSlot", 0, 24],
          ["getSlot", 0],
          ["sub", 7, 33],
          ["return", 34]
        ],
        tries: []
      }, [RATIO, STOCK_LEFT_PERMILLE, AU, MIN_RIGHT_DP, MIN_LEFT_DP, STOCK_LEFT_DP])
    },
    /** Window width in px: the launch layout if laid out, else the display size. */
    windowWidth: {
      params: [],
      returns: "int",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function () {
                const a = LA.instance
                if (a !== null) {
                  const l = a.launchLayout
                  if (l !== null) {
                    const w = l.getWidth()
                    if (w > 0) return w
                  }
                }
                return AU.displaySize.x
              }`,
        captures: ["LA", "AU"],
        slots: 0,
        code: [
          ["capture", 0],
          ["capture", 1],
          ["get", 0, ["instance"]],
          ["ne", 2, [null]],
          ["jumpIfFalsy", 3, 12],
          ["get", 2, ["launchLayout"]],
          ["ne", 5, [null]],
          ["jumpIfFalsy", 6, 12],
          ["call", 5, ["getWidth"], []],
          ["gt", 8, [0]],
          ["jumpIfFalsy", 9, 12],
          ["return", 8],
          ["get", 1, ["displaySize"]],
          ["get", 12, ["x"]],
          ["return", 13]
        ],
        tries: []
      }, [LA, AU])
    },
    /** True when the app shows two panes right now (not the single-pane "full size" mode). */
    twoPanes: {
      params: [],
      returns: "boolean",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function () {
                const a = LA.instance
                if (a === null || a.tabletFullSize) return false
                return a.actionBarLayout !== null && a.rightActionBarLayout !== null
              }`,
        captures: ["LA"],
        slots: 1,
        code: [
          ["capture", 0],
          ["get", 0, ["instance"]],
          ["eq", 1, [null]],
          ["setSlot", 0, 2],
          ["jumpIfTruthy", 2, 7],
          ["get", 1, ["tabletFullSize"]],
          ["setSlot", 0, 5],
          ["getSlot", 0],
          ["jumpIfFalsy", 7, 10],
          ["return", [false]],
          ["get", 1, ["actionBarLayout"]],
          ["ne", 10, [null]],
          ["setSlot", 0, 11],
          ["jumpIfFalsy", 11, 17],
          ["get", 1, ["rightActionBarLayout"]],
          ["ne", 14, [null]],
          ["setSlot", 0, 15],
          ["getSlot", 0],
          ["return", 17]
        ],
        tries: []
      }, [LA])
    },
    /** Chat list share (per-mille) for a divider at x px of a `width` px wide window. */
    ratioAt: {
      params: ["int", "int"],
      returns: "int",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function (x: number, width: number) {
                if (width <= 0) return RATIO.get()
                let r = JMath.round(x * 1000 / width)
                if (r < RATIO_MIN) r = RATIO_MIN
                if (r > RATIO_MAX) r = RATIO_MAX
                return r
              }`,
        captures: ["RATIO", "JMath", "RATIO_MIN", "RATIO_MAX"],
        slots: 1,
        code: [
          ["capture", 0],
          ["capture", 1],
          ["capture", 2],
          ["capture", 3],
          ["arg", [1]],
          ["le", 4, [0]],
          ["jumpIfFalsy", 5, 9],
          ["call", 0, ["get"], []],
          ["return", 7],
          ["arg", [0]],
          ["mul", 9, [1e3]],
          ["div", 10, 4],
          ["call", 1, ["round"], [11]],
          ["setSlot", 0, 12],
          ["getSlot", 0],
          ["lt", 14, 2],
          ["jumpIfFalsy", 15, 18],
          ["setSlot", 0, 2],
          ["getSlot", 0],
          ["gt", 18, 3],
          ["jumpIfFalsy", 19, 22],
          ["setSlot", 0, 3],
          ["getSlot", 0],
          ["return", 22]
        ],
        tries: []
      }, [RATIO, JMath, RATIO_MIN, RATIO_MAX])
    }
  }
});

// src/tablet/scope.ts
var Scope = inu.jvm.defineClass({
  staticMethods: {
    /** opens the scope (nested calls are counted, only the outermost one acts) */
    enter: {
      params: [],
      returns: "void",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function () {
                if (SCOPE_DEPTH.incrementAndGet() !== 1) return
                let fake = false
                if (ENABLED.get()) {
                  const w = AU.displaySize.x / AU.density
                  fake = w >= MIN_WINDOW.get()
                }
                SCOPE_FAKED.set(fake)
                if (fake) AU.isInMultiwindow = false
              }`,
        captures: ["SCOPE_DEPTH", "ENABLED", "AU", "MIN_WINDOW", "SCOPE_FAKED"],
        slots: 1,
        code: [
          ["capture", 0],
          ["capture", 1],
          ["capture", 2],
          ["capture", 3],
          ["capture", 4],
          ["call", 0, ["incrementAndGet"], []],
          ["ne", 5, [1]],
          ["jumpIfFalsy", 6, 9],
          ["return"],
          ["setSlot", 0, [false]],
          ["call", 1, ["get"], []],
          ["jumpIfFalsy", 10, 19],
          ["get", 2, ["displaySize"]],
          ["get", 12, ["x"]],
          ["get", 2, ["density"]],
          ["div", 13, 14],
          ["call", 3, ["get"], []],
          ["ge", 15, 16],
          ["setSlot", 0, 17],
          ["getSlot", 0],
          ["call", 4, ["set"], [19]],
          ["getSlot", 0],
          ["jumpIfFalsy", 21, 24],
          ["set", 2, ["isInMultiwindow"], [false]]
        ],
        tries: []
      }, [SCOPE_DEPTH, ENABLED, AU, MIN_WINDOW, SCOPE_FAKED])
    },
    /** closes the scope and restores the real isInMultiwindow */
    exit: {
      params: [],
      returns: "void",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function () {
                if (SCOPE_DEPTH.decrementAndGet() > 0) return
                SCOPE_DEPTH.set(0)
                if (SCOPE_FAKED.get()) {
                  SCOPE_FAKED.set(false)
                  const a = LA.instance
                  AU.isInMultiwindow = a !== null && a.isInMultiWindowMode()
                }
              }`,
        captures: ["SCOPE_DEPTH", "SCOPE_FAKED", "LA", "AU"],
        slots: 1,
        code: [
          ["capture", 0],
          ["capture", 1],
          ["capture", 2],
          ["capture", 3],
          ["call", 0, ["decrementAndGet"], []],
          ["gt", 4, [0]],
          ["jumpIfFalsy", 5, 8],
          ["return"],
          ["call", 0, ["set"], [[0]]],
          ["call", 1, ["get"], []],
          ["jumpIfFalsy", 9, 20],
          ["call", 1, ["set"], [[false]]],
          ["get", 2, ["instance"]],
          ["ne", 12, [null]],
          ["setSlot", 0, 13],
          ["jumpIfFalsy", 13, 18],
          ["call", 12, ["isInMultiWindowMode"], []],
          ["setSlot", 0, 16],
          ["getSlot", 0],
          ["set", 3, ["isInMultiwindow"], 18]
        ],
        tries: []
      }, [SCOPE_DEPTH, SCOPE_FAKED, LA, AU])
    }
  }
});
var scopeHook = {
  before: inu.xposed.routine({
    v: 1,
    source: `() => Scope.enter()`,
    captures: ["Scope"],
    slots: 0,
    code: [
      ["capture", 0],
      ["call", 0, ["enter"], []]
    ],
    tries: []
  }, [Scope]),
  after: inu.xposed.routine({
    v: 1,
    source: `() => Scope.exit()`,
    captures: ["Scope"],
    slots: 0,
    code: [
      ["capture", 0],
      ["call", 0, ["exit"], []]
    ],
    tries: []
  }, [Scope])
};

// src/tablet/hooks.ts
var hookCheckLayout = () => inu.xposed.hookAllOverloads(LA, "checkLayout", scopeHook);
var hookSmallTablet = () => inu.xposed.hookAllOverloads(AU, "isSmallTablet", {
  before: inu.xposed.routine({
    v: 1,
    source: `
      (ctx) => {
            if (SCOPE_FAKED.get()) ctx.setReturnValue(false)
          }`,
    captures: ["SCOPE_FAKED"],
    slots: 0,
    code: [
      ["capture", 0],
      ["call", 0, ["get"], []],
      ["jumpIfFalsy", 1, 4],
      ["setResult", [false]]
    ],
    tries: []
  }, [SCOPE_FAKED])
});
var hookTabletForce = () => inu.xposed.hookAllOverloads(AU, "isTabletForce", {
  before: inu.xposed.routine({
    v: 1,
    source: `
      (ctx) => {
            if (ENABLED.get() && FORCE_TABLET.get()) {
              const w = AU.displaySize.x / AU.density
              if (w >= MIN_WINDOW.get()) ctx.setReturnValue(true)
            }
          }`,
    captures: ["ENABLED", "FORCE_TABLET", "AU", "MIN_WINDOW"],
    slots: 1,
    code: [
      ["capture", 0],
      ["capture", 1],
      ["capture", 2],
      ["capture", 3],
      ["call", 0, ["get"], []],
      ["setSlot", 0, 4],
      ["jumpIfFalsy", 4, 9],
      ["call", 1, ["get"], []],
      ["setSlot", 0, 7],
      ["getSlot", 0],
      ["jumpIfFalsy", 9, 19],
      ["get", 2, ["displaySize"]],
      ["get", 11, ["x"]],
      ["get", 2, ["density"]],
      ["div", 12, 13],
      ["call", 3, ["get"], []],
      ["ge", 14, 15],
      ["jumpIfFalsy", 16, 19],
      ["setResult", [true]]
    ],
    tries: []
  }, [ENABLED, FORCE_TABLET, AU, MIN_WINDOW])
});
var hookLeftFragmentSize = () => inu.xposed.hookAllOverloads(AU, "getTabletLeftFragmentSize", {
  before: inu.xposed.routine({
    v: 1,
    source: `
      (ctx) => {
            if (RATIO.get() <= 0) return
            ctx.setReturnValue(Pane.leftWidth(ctx.args[0], ctx.args[1], ctx.args[2]))
          }`,
    captures: ["RATIO", "Pane"],
    slots: 0,
    code: [
      ["capture", 0],
      ["capture", 1],
      ["call", 0, ["get"], []],
      ["le", 2, [0]],
      ["jumpIfFalsy", 3, 6],
      ["return"],
      ["arg", [0]],
      ["arg", [1]],
      ["arg", [2]],
      ["call", 1, ["leftWidth"], [6, 7, 8]],
      ["setResult", 9]
    ],
    tries: []
  }, [RATIO, Pane])
});
var hookMinTabletSide = () => inu.xposed.hookAllOverloads(AU, "getMinTabletSide", {
  before: inu.xposed.routine({
    v: 1,
    source: `
      (ctx) => {
            if (!Pane.twoPanes()) return
            ctx.setReturnValue(Pane.rightWidth(Pane.windowWidth()))
          }`,
    captures: ["Pane"],
    slots: 0,
    code: [
      ["capture", 0],
      ["call", 0, ["twoPanes"], []],
      ["not", 1],
      ["jumpIfFalsy", 2, 5],
      ["return"],
      ["call", 0, ["windowWidth"], []],
      ["call", 0, ["rightWidth"], [5]],
      ["setResult", 6]
    ],
    tries: []
  }, [Pane])
});
var hookGroupPhotosWidth = () => inu.xposed.hookAllOverloads(ChatMessageCell, "getGroupPhotosWidth", {
  before: inu.xposed.routine({
    v: 1,
    source: `
      (ctx) => {
            if (!Pane.twoPanes()) return
            const mo = ctx.thisObject.getMessageObject()
            if (mo !== null && mo.preview) return // preview cells are sized by their host
            ctx.setReturnValue(Pane.rightWidth(Pane.windowWidth()))
          }`,
    captures: ["Pane"],
    slots: 1,
    code: [
      ["capture", 0],
      ["call", 0, ["twoPanes"], []],
      ["not", 1],
      ["jumpIfFalsy", 2, 5],
      ["return"],
      ["this"],
      ["call", 5, ["getMessageObject"], []],
      ["ne", 6, [null]],
      ["setSlot", 0, 7],
      ["jumpIfFalsy", 7, 12],
      ["get", 6, ["preview"]],
      ["setSlot", 0, 10],
      ["getSlot", 0],
      ["jumpIfFalsy", 12, 15],
      ["return"],
      ["call", 0, ["windowWidth"], []],
      ["call", 0, ["rightWidth"], [15]],
      ["setResult", 16]
    ],
    tries: []
  }, [Pane])
});
var installHooks = () => [
  hookCheckLayout(),
  hookSmallTablet(),
  hookTabletForce(),
  hookLeftFragmentSize(),
  hookMinTabletSide(),
  hookGroupPhotosWidth()
];

// src/tablet/grip.ts
var GRIP_W = AU.callStatic("dp", 16);
var GRIP_HALF = Math.floor(GRIP_W / 2);
var PILL_COLOR = 2575861896 - 4294967296;
var DRAG_OFFSET = new AtomicReference();
var LAST_DOWN = new AtomicReference();
var LAST_WHY = new AtomicReference();
var TOUCH_HOLDER = new AtomicReference();
var FindGrip = inu.jvm.defineClass({
  staticMethods: {
    in: {
      params: ["android.view.ViewGroup"],
      returns: "android.view.View",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function (l: any) {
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
              }`,
        captures: ["GRIP_PREFIX", "GRIP_TAG", "STOPPED"],
        slots: 3,
        code: [
          ["capture", 0],
          ["capture", 1],
          ["capture", 2],
          ["setSlot", 0, [null]],
          ["arg", [0]],
          ["call", 4, ["getChildCount"], []],
          ["sub", 5, [1]],
          ["setSlot", 1, 6],
          ["getSlot", 1],
          ["ge", 8, [0]],
          ["jumpIfFalsy", 9, 46],
          ["getSlot", 1],
          ["call", 4, ["getChildAt"], [11]],
          ["call", 12, ["getTag"], []],
          ["eq", 13, [null]],
          ["setSlot", 2, 14],
          ["jumpIfTruthy", 14, 21],
          ["call", 13, ["toString"], []],
          ["call", 17, ["startsWith"], [0]],
          ["not", 18],
          ["setSlot", 2, 19],
          ["getSlot", 2],
          ["jumpIfFalsy", 21, 24],
          ["jump", 42],
          ["getSlot", 0],
          ["eq", 24, [null]],
          ["setSlot", 2, 25],
          ["jumpIfFalsy", 25, 30],
          ["call", 1, ["equals"], [13]],
          ["setSlot", 2, 28],
          ["getSlot", 2],
          ["setSlot", 2, 30],
          ["jumpIfFalsy", 30, 36],
          ["call", 2, ["get"], []],
          ["not", 33],
          ["setSlot", 2, 34],
          ["getSlot", 2],
          ["jumpIfFalsy", 36, 40],
          ["setSlot", 0, 12],
          ["jump", 42],
          ["call", 12, ["setOnTouchListener"], [[null]]],
          ["call", 4, ["removeViewInLayout"], [12]],
          ["getSlot", 1],
          ["sub", 42, [1]],
          ["setSlot", 1, 43],
          ["loop", 8],
          ["getSlot", 0],
          ["return", 46]
        ],
        tries: []
      }, [GRIP_PREFIX, GRIP_TAG, STOPPED])
    }
  }
});
var Insets = inu.jvm.defineClass({
  staticMethods: {
    left: {
      params: ["android.view.View"],
      returns: "int",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function (l: any) {
                try {
                  const ins = l.insets
                  if (ins !== null) return ins.left
                } catch (e) {
                }
                return 0
              }`,
        captures: [],
        slots: 0,
        code: [
          ["arg", [0]],
          ["get", 0, ["insets"]],
          ["ne", 1, [null]],
          ["jumpIfFalsy", 2, 6],
          ["get", 1, ["left"]],
          ["return", 4],
          ["jump", 8],
          ["catch"],
          ["return", [0]]
        ],
        tries: [[0, 5, 7]]
      })
    },
    right: {
      params: ["android.view.View"],
      returns: "int",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function (l: any) {
                try {
                  const ins = l.insets
                  if (ins !== null) return ins.right
                } catch (e) {
                }
                return 0
              }`,
        captures: [],
        slots: 0,
        code: [
          ["arg", [0]],
          ["get", 0, ["insets"]],
          ["ne", 1, [null]],
          ["jumpIfFalsy", 2, 6],
          ["get", 1, ["right"]],
          ["return", 4],
          ["jump", 8],
          ["catch"],
          ["return", [0]]
        ],
        tries: [[0, 5, 7]]
      })
    }
  }
});
var Create = inu.jvm.defineClass({
  staticMethods: {
    grip: {
      params: [],
      returns: "void",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function () {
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
              }`,
        captures: ["CREATE_PENDING", "STOPPED", "LA", "Diag", "FindGrip", "GradientDrawable", "PILL_COLOR", "AU", "JArray", "Drawable", "LayerDrawable", "View", "GRIP_TAG", "TOUCH_HOLDER", "PointerIcon", "POINTER_GRAB"],
        slots: 2,
        code: [
          ["capture", 0],
          ["capture", 1],
          ["capture", 2],
          ["capture", 3],
          ["capture", 4],
          ["capture", 5],
          ["capture", 6],
          ["capture", 7],
          ["capture", 8],
          ["capture", 9],
          ["capture", 10],
          ["capture", 11],
          ["capture", 12],
          ["capture", 13],
          ["capture", 14],
          ["capture", 15],
          ["call", 0, ["set"], [[false]]],
          ["call", 1, ["get"], []],
          ["jumpIfFalsy", 17, 20],
          ["return"],
          ["get", 2, ["instance"]],
          ["eq", 20, [null]],
          ["setSlot", 0, 21],
          ["jumpIfTruthy", 21, 27],
          ["get", 20, ["launchLayout"]],
          ["eq", 24, [null]],
          ["setSlot", 0, 25],
          ["getSlot", 0],
          ["jumpIfFalsy", 27, 31],
          ["call", 3, ["event"], [["create: no activity"]]],
          ["return"],
          ["get", 20, ["launchLayout"]],
          ["call", 4, ["in"], [31]],
          ["ne", 32, [null]],
          ["jumpIfFalsy", 33, 36],
          ["return"],
          ["new", 5, []],
          ["call", 36, ["setColor"], [6]],
          ["call", 7, ["dp"], [[2]]],
          ["add", 38, [0.5]],
          ["call", 36, ["setCornerRadius"], [39]],
          ["call", 7, ["dp"], [[4]]],
          ["call", 7, ["dp"], [[56]]],
          ["call", 36, ["setSize"], [41, 42]],
          ["call", 8, ["newInstance"], [9, [1]]],
          ["call", 8, ["set"], [44, [0], 36]],
          ["new", 10, [44]],
          ["call", 46, ["setLayerGravity"], [[0], [17]]],
          ["new", 11, [20]],
          ["call", 48, ["setTag"], [12]],
          ["call", 48, ["setBackground"], [46]],
          ["call", 48, ["setAlpha"], [[0.6]]],
          ["call", 48, ["setClickable"], [[true]]],
          ["call", 13, ["get"], []],
          ["ne", 53, [null]],
          ["jumpIfFalsy", 54, 57],
          ["call", 48, ["setOnTouchListener"], [53]],
          ["call", 14, ["getSystemIcon"], [20, 15]],
          ["call", 48, ["setPointerIcon"], [57]],
          ["jump", 61],
          ["catch"],
          ["setSlot", 1, [-1]],
          ["get", 20, ["shadowTablet"]],
          ["ne", 62, [null]],
          ["jumpIfFalsy", 63, 67],
          ["call", 31, ["indexOfChild"], [62]],
          ["setSlot", 1, 65],
          ["getSlot", 1],
          ["lt", 67, [0]],
          ["jumpIfFalsy", 68, 76],
          ["get", 20, ["layersActionBarLayout"]],
          ["ne", 70, [null]],
          ["jumpIfFalsy", 71, 76],
          ["call", 70, ["getView"], []],
          ["call", 31, ["indexOfChild"], [73]],
          ["setSlot", 1, 74],
          ["getSlot", 1],
          ["ge", 76, [0]],
          ["jumpIfFalsy", 77, 82],
          ["getSlot", 1],
          ["call", 31, ["addView"], [48, 79]],
          ["jump", 83],
          ["call", 31, ["addView"], [48]],
          ["call", 31, ["requestLayout"], []],
          ["call", 3, ["event"], [["created"]]],
          ["jump", 88],
          ["catch"],
          ["call", 3, ["error"], [["create"], 86]]
        ],
        tries: [[17, 19, 86], [20, 30, 86], [31, 35, 86], [36, 85, 86], [57, 59, 60]]
      }, [CREATE_PENDING, STOPPED, LA, Diag, FindGrip, GradientDrawable, PILL_COLOR, AU, JArray, Drawable, LayerDrawable, View, GRIP_TAG, TOUCH_HOLDER, PointerIcon, POINTER_GRAB])
    }
  }
});
var Invalidate = inu.jvm.defineClass({
  staticMethods: {
    panes: {
      params: [],
      returns: "void",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function () {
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
              }`,
        captures: ["LA", "ArrayDeque", "ViewGroup", "ChatActivity", "Diag"],
        slots: 3,
        code: [
          ["capture", 0],
          ["capture", 1],
          ["capture", 2],
          ["capture", 3],
          ["capture", 4],
          ["get", 0, ["instance"]],
          ["eq", 5, [null]],
          ["jumpIfFalsy", 6, 9],
          ["return"],
          ["new", 1, []],
          ["get", 5, ["actionBarLayout"]],
          ["ne", 10, [null]],
          ["jumpIfFalsy", 11, 16],
          ["get", 5, ["actionBarLayout"]],
          ["call", 13, ["getView"], []],
          ["call", 9, ["add"], [14]],
          ["get", 5, ["rightActionBarLayout"]],
          ["ne", 16, [null]],
          ["jumpIfFalsy", 17, 22],
          ["get", 5, ["rightActionBarLayout"]],
          ["call", 19, ["getView"], []],
          ["call", 9, ["add"], [20]],
          ["get", 5, ["layersActionBarLayout"]],
          ["ne", 22, [null]],
          ["jumpIfFalsy", 23, 28],
          ["get", 5, ["layersActionBarLayout"]],
          ["call", 25, ["getView"], []],
          ["call", 9, ["add"], [26]],
          ["setSlot", 0, [0]],
          ["call", 9, ["isEmpty"], []],
          ["not", 29],
          ["setSlot", 1, 30],
          ["jumpIfFalsy", 30, 36],
          ["getSlot", 0],
          ["lt", 33, [5e3]],
          ["setSlot", 1, 34],
          ["getSlot", 1],
          ["jumpIfFalsy", 36, 58],
          ["call", 9, ["poll"], []],
          ["getSlot", 0],
          ["add", 39, [1]],
          ["setSlot", 0, 40],
          ["call", 38, ["forceLayout"], []],
          ["instanceOf", 38, 2],
          ["jumpIfFalsy", 43, 57],
          ["setSlot", 2, [0]],
          ["getSlot", 2],
          ["call", 38, ["getChildCount"], []],
          ["lt", 46, 47],
          ["jumpIfFalsy", 48, 57],
          ["getSlot", 2],
          ["call", 38, ["getChildAt"], [50]],
          ["call", 9, ["add"], [51]],
          ["getSlot", 2],
          ["add", 53, [1]],
          ["setSlot", 2, 54],
          ["loop", 46],
          ["loop", 29],
          ["get", 5, ["rightActionBarLayout"]],
          ["eq", 58, [null]],
          ["jumpIfFalsy", 59, 63],
          ["setSlot", 1, [null]],
          ["jump", 65],
          ["call", 58, ["getLastFragment"], []],
          ["setSlot", 1, 63],
          ["getSlot", 1],
          ["ne", 65, [null]],
          ["setSlot", 1, 66],
          ["jumpIfFalsy", 66, 71],
          ["instanceOf", 65, 3],
          ["setSlot", 1, 69],
          ["getSlot", 1],
          ["jumpIfFalsy", 71, 85],
          ["get", 65, ["messages"]],
          ["ne", 73, [null]],
          ["jumpIfFalsy", 74, 81],
          ["iterate", 73],
          ["advance", 76, 81],
          ["set", 77, ["forceUpdate"], [true]],
          ["set", 77, ["layoutCreated"], [false]],
          ["loop", 77],
          ["get", 65, ["chatAdapter"]],
          ["ne", 81, [null]],
          ["jumpIfFalsy", 82, 85],
          ["call", 81, ["notifyDataSetChanged"], []],
          ["get", 5, ["launchLayout"]],
          ["ne", 85, [null]],
          ["jumpIfFalsy", 86, 89],
          ["call", 85, ["requestLayout"], []],
          ["jump", 92],
          ["catch"],
          ["call", 4, ["error"], [["invalidate"], 90]]
        ],
        tries: [[5, 8, 90], [9, 89, 90]]
      }, [LA, ArrayDeque, ViewGroup, ChatActivity, Diag])
    }
  }
});
var Overlays = inu.jvm.defineClass({
  staticMethods: {
    chatCovered: {
      params: [],
      returns: "boolean",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function () {
                const a = LA.instance
                if (a === null || a.rightActionBarLayout === null) return false
                const f = a.rightActionBarLayout.getLastFragment()
                if (f === null || !(f instanceof ChatActivity)) return false
                const alert = f.chatAttachAlert
                return alert !== null && alert.isShowing()
              }`,
        captures: ["LA", "ChatActivity"],
        slots: 1,
        code: [
          ["capture", 0],
          ["capture", 1],
          ["get", 0, ["instance"]],
          ["eq", 2, [null]],
          ["setSlot", 0, 3],
          ["jumpIfTruthy", 3, 9],
          ["get", 2, ["rightActionBarLayout"]],
          ["eq", 6, [null]],
          ["setSlot", 0, 7],
          ["getSlot", 0],
          ["jumpIfFalsy", 9, 12],
          ["return", [false]],
          ["get", 2, ["rightActionBarLayout"]],
          ["call", 12, ["getLastFragment"], []],
          ["eq", 13, [null]],
          ["setSlot", 0, 14],
          ["jumpIfTruthy", 14, 20],
          ["instanceOf", 13, 1],
          ["not", 17],
          ["setSlot", 0, 18],
          ["getSlot", 0],
          ["jumpIfFalsy", 20, 23],
          ["return", [false]],
          ["get", 13, ["chatAttachAlert"]],
          ["ne", 23, [null]],
          ["setSlot", 0, 24],
          ["jumpIfFalsy", 24, 29],
          ["call", 23, ["isShowing"], []],
          ["setSlot", 0, 27],
          ["getSlot", 0],
          ["return", 29]
        ],
        tries: []
      }, [LA, ChatActivity])
    }
  }
});
var RunnableC = inu.jvm.cls("java.lang.Runnable");
var PostedCreate = inu.jvm.defineClass({
  interfaces: [RunnableC],
  methods: {
    run: {
      params: [],
      returns: "void",
      body: inu.jvm.routine({
        v: 1,
        source: `function () { Create.grip() }`,
        captures: ["Create"],
        slots: 0,
        code: [
          ["capture", 0],
          ["call", 0, ["grip"], []]
        ],
        tries: []
      }, [Create])
    }
  }
});
var PostedInvalidate = inu.jvm.defineClass({
  interfaces: [RunnableC],
  methods: {
    run: {
      params: [],
      returns: "void",
      body: inu.jvm.routine({
        v: 1,
        source: `function () { Invalidate.panes() }`,
        captures: ["Invalidate"],
        slots: 0,
        code: [
          ["capture", 0],
          ["call", 0, ["panes"], []]
        ],
        tries: []
      }, [Invalidate])
    }
  }
});
var PostedRemove = inu.jvm.defineClass({
  interfaces: [RunnableC],
  methods: {
    run: {
      params: [],
      returns: "void",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function () {
                try {
                  const a = LA.instance
                  if (a === null || a.launchLayout === null) return
                  FindGrip.in(a.launchLayout)
                  a.launchLayout.requestLayout()
                } catch (e) {
                }
              }`,
        captures: ["LA", "FindGrip"],
        slots: 1,
        code: [
          ["capture", 0],
          ["capture", 1],
          ["get", 0, ["instance"]],
          ["eq", 2, [null]],
          ["setSlot", 0, 3],
          ["jumpIfTruthy", 3, 9],
          ["get", 2, ["launchLayout"]],
          ["eq", 6, [null]],
          ["setSlot", 0, 7],
          ["getSlot", 0],
          ["jumpIfFalsy", 9, 12],
          ["return"],
          ["get", 2, ["launchLayout"]],
          ["call", 1, ["in"], [12]],
          ["get", 2, ["launchLayout"]],
          ["call", 14, ["requestLayout"], []],
          ["jump", 18],
          ["catch"]
        ],
        tries: [[2, 11, 17], [12, 16, 17]]
      }, [LA, FindGrip])
    }
  }
});
var INVALIDATE_RUNNABLE = new PostedInvalidate();
var CREATE_RUNNABLE = new PostedCreate();
var REMOVE_RUNNABLE = new PostedRemove();
var GripTouch = inu.jvm.defineClass({
  interfaces: [inu.jvm.cls("android.view.View$OnTouchListener")],
  methods: {
    onTouch: {
      params: ["android.view.View", "android.view.MotionEvent"],
      returns: "boolean",
      body: inu.jvm.routine({
        v: 1,
        source: `
        function (v: any, e: any) {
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
              }`,
        captures: ["LAST_DOWN", "DOUBLE_TAP_MS", "RATIO", "RATIO_PREFS", "RATIO_PREF_KEY", "Invalidate", "DRAGGING", "DRAG_OFFSET", "JMath", "Pane", "Diag"],
        slots: 1,
        code: [
          ["capture", 0],
          ["capture", 1],
          ["capture", 2],
          ["capture", 3],
          ["capture", 4],
          ["capture", 5],
          ["capture", 6],
          ["capture", 7],
          ["capture", 8],
          ["capture", 9],
          ["capture", 10],
          ["arg", [0]],
          ["call", 11, ["getParent"], []],
          ["eq", 12, [null]],
          ["jumpIfFalsy", 13, 16],
          ["return", [false]],
          ["arg", [1]],
          ["call", 16, ["getActionMasked"], []],
          ["eq", 17, [0]],
          ["jumpIfFalsy", 18, 46],
          ["call", 16, ["getDownTime"], []],
          ["call", 0, ["get"], []],
          ["call", 0, ["set"], [20]],
          ["ne", 21, [null]],
          ["setSlot", 0, 23],
          ["jumpIfFalsy", 23, 29],
          ["sub", 20, 21],
          ["lt", 26, 1],
          ["setSlot", 0, 27],
          ["getSlot", 0],
          ["jumpIfFalsy", 29, 39],
          ["call", 0, ["set"], [[null]]],
          ["call", 2, ["set"], [[0]]],
          ["call", 3, ["edit"], []],
          ["call", 33, ["putInt"], [4, [0]]],
          ["call", 34, ["apply"], []],
          ["call", 5, ["panes"], []],
          ["call", 12, ["requestLayout"], []],
          ["return", [true]],
          ["call", 6, ["set"], [[true]]],
          ["call", 16, ["getX"], []],
          ["call", 8, ["round"], [40]],
          ["call", 7, ["set"], [41]],
          ["call", 11, ["setAlpha"], [[1]]],
          ["call", 12, ["requestDisallowInterceptTouchEvent"], [[true]]],
          ["return", [true]],
          ["eq", 17, [2]],
          ["jumpIfFalsy", 46, 69],
          ["call", 6, ["get"], []],
          ["not", 48],
          ["jumpIfFalsy", 49, 52],
          ["return", [false]],
          ["call", 12, ["getWidth"], []],
          ["gt", 52, [0]],
          ["jumpIfFalsy", 53, 68],
          ["call", 11, ["getLeft"], []],
          ["call", 16, ["getX"], []],
          ["add", 55, 56],
          ["call", 7, ["get"], []],
          ["call", 58, ["intValue"], []],
          ["sub", 57, 59],
          ["call", 8, ["round"], [60]],
          ["call", 9, ["ratioAt"], [61, 52]],
          ["call", 2, ["get"], []],
          ["ne", 62, 63],
          ["jumpIfFalsy", 64, 68],
          ["call", 2, ["set"], [62]],
          ["call", 12, ["requestLayout"], []],
          ["return", [true]],
          ["eq", 17, [1]],
          ["setSlot", 0, 69],
          ["jumpIfTruthy", 69, 74],
          ["eq", 17, [3]],
          ["setSlot", 0, 72],
          ["getSlot", 0],
          ["jumpIfFalsy", 74, 90],
          ["call", 6, ["get"], []],
          ["not", 76],
          ["jumpIfFalsy", 77, 80],
          ["return", [false]],
          ["call", 6, ["set"], [[false]]],
          ["call", 11, ["setAlpha"], [[0.6]]],
          ["eq", 17, [1]],
          ["jumpIfFalsy", 82, 89],
          ["call", 3, ["edit"], []],
          ["call", 2, ["get"], []],
          ["call", 84, ["putInt"], [4, 85]],
          ["call", 86, ["apply"], []],
          ["call", 5, ["panes"], []],
          ["return", [true]],
          ["return", [true]],
          ["jump", 95],
          ["catch"],
          ["call", 10, ["error"], [["touch"], 92]],
          ["return", [false]]
        ],
        tries: [[11, 15, 92], [16, 38, 92], [39, 45, 92], [46, 51, 92], [52, 68, 92], [69, 79, 92], [80, 89, 92]]
      }, [LAST_DOWN, DOUBLE_TAP_MS, RATIO, RATIO_PREFS, RATIO_PREF_KEY, Invalidate, DRAGGING, DRAG_OFFSET, JMath, Pane, Diag])
    }
  }
});
var TOUCH = new GripTouch();
TOUCH_HOLDER.call("set", TOUCH);
var measureHook = {
  before: inu.xposed.routine({
    v: 1,
    source: `() => Scope.enter()`,
    captures: ["Scope"],
    slots: 0,
    code: [
      ["capture", 0],
      ["call", 0, ["enter"], []]
    ],
    tries: []
  }, [Scope]),
  after: inu.xposed.routine({
    v: 1,
    source: `
    (ctx) => {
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
      }`,
    captures: ["MEASURES", "LA", "LEFT_WIDTH", "Pane", "Insets", "MeasureSpec", "EXACTLY", "FindGrip", "GRIP_W", "Diag", "Scope"],
    slots: 1,
    code: [
      ["capture", 0],
      ["capture", 1],
      ["capture", 2],
      ["capture", 3],
      ["capture", 4],
      ["capture", 5],
      ["capture", 6],
      ["capture", 7],
      ["capture", 8],
      ["capture", 9],
      ["capture", 10],
      ["call", 0, ["incrementAndGet"], []],
      ["this"],
      ["get", 1, ["instance"]],
      ["call", 12, ["getMeasuredWidth"], []],
      ["call", 12, ["getMeasuredHeight"], []],
      ["call", 2, ["set"], [[0]]],
      ["ne", 13, [null]],
      ["setSlot", 0, 17],
      ["jumpIfFalsy", 17, 23],
      ["get", 13, ["launchLayout"]],
      ["eq", 20, 12],
      ["setSlot", 0, 21],
      ["getSlot", 0],
      ["setSlot", 0, 23],
      ["jumpIfFalsy", 23, 28],
      ["call", 3, ["twoPanes"], []],
      ["setSlot", 0, 26],
      ["getSlot", 0],
      ["setSlot", 0, 28],
      ["jumpIfFalsy", 28, 34],
      ["get", 13, ["actionBarLayout"]],
      ["ne", 31, [null]],
      ["setSlot", 0, 32],
      ["getSlot", 0],
      ["setSlot", 0, 34],
      ["jumpIfFalsy", 34, 40],
      ["get", 13, ["rightActionBarLayout"]],
      ["ne", 37, [null]],
      ["setSlot", 0, 38],
      ["getSlot", 0],
      ["jumpIfFalsy", 40, 57],
      ["call", 4, ["left"], [12]],
      ["call", 4, ["right"], [12]],
      ["call", 3, ["leftWidth"], [14, 42, 43]],
      ["call", 2, ["set"], [44]],
      ["get", 13, ["actionBarLayout"]],
      ["call", 46, ["getView"], []],
      ["call", 5, ["makeMeasureSpec"], [44, 6]],
      ["call", 5, ["makeMeasureSpec"], [15, 6]],
      ["call", 47, ["measure"], [48, 49]],
      ["get", 13, ["rightActionBarLayout"]],
      ["call", 51, ["getView"], []],
      ["sub", 14, 44],
      ["call", 5, ["makeMeasureSpec"], [53, 6]],
      ["call", 5, ["makeMeasureSpec"], [15, 6]],
      ["call", 52, ["measure"], [54, 55]],
      ["call", 7, ["in"], [12]],
      ["ne", 57, [null]],
      ["jumpIfFalsy", 58, 63],
      ["call", 5, ["makeMeasureSpec"], [8, 6]],
      ["call", 5, ["makeMeasureSpec"], [15, 6]],
      ["call", 57, ["measure"], [60, 61]],
      ["jump", 66],
      ["catch"],
      ["call", 9, ["error"], [["measure"], 64]],
      ["call", 10, ["exit"], []]
    ],
    tries: [[11, 63, 64]]
  }, [MEASURES, LA, LEFT_WIDTH, Pane, Insets, MeasureSpec, EXACTLY, FindGrip, GRIP_W, Diag, Scope])
};
var layoutHook = {
  before: inu.xposed.routine({
    v: 1,
    source: `() => Scope.enter()`,
    captures: ["Scope"],
    slots: 0,
    code: [
      ["capture", 0],
      ["call", 0, ["enter"], []]
    ],
    tries: []
  }, [Scope]),
  after: inu.xposed.routine({
    v: 1,
    source: `
    (ctx) => {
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
      }`,
    captures: ["LAYOUTS", "LA", "FindGrip", "STOPPED", "GRIP_ON", "LEFT_WIDTH", "Overlays", "LAST_WHY", "Diag", "CREATE_PENDING", "GRIP_HALF", "MeasureSpec", "GRIP_W", "EXACTLY", "Scope"],
    slots: 2,
    code: [
      ["capture", 0],
      ["capture", 1],
      ["capture", 2],
      ["capture", 3],
      ["capture", 4],
      ["capture", 5],
      ["capture", 6],
      ["capture", 7],
      ["capture", 8],
      ["capture", 9],
      ["capture", 10],
      ["capture", 11],
      ["capture", 12],
      ["capture", 13],
      ["capture", 14],
      ["call", 0, ["incrementAndGet"], []],
      ["this"],
      ["get", 1, ["instance"]],
      ["call", 2, ["in"], [16]],
      ["call", 3, ["get"], []],
      ["jumpIfFalsy", 19, 22],
      ["return"],
      ["setSlot", 0, [null]],
      ["call", 4, ["get"], []],
      ["not", 23],
      ["jumpIfFalsy", 24, 28],
      ["setSlot", 0, ["switched off"]],
      ["jump", 46],
      ["eq", 17, [null]],
      ["setSlot", 1, 28],
      ["jumpIfTruthy", 28, 34],
      ["get", 17, ["launchLayout"]],
      ["ne", 31, 16],
      ["setSlot", 1, 32],
      ["getSlot", 1],
      ["jumpIfFalsy", 34, 38],
      ["setSlot", 0, ["other layout"]],
      ["jump", 46],
      ["call", 5, ["get"], []],
      ["le", 38, [0]],
      ["jumpIfFalsy", 39, 43],
      ["setSlot", 0, ["single pane"]],
      ["jump", 46],
      ["call", 6, ["chatCovered"], []],
      ["jumpIfFalsy", 43, 46],
      ["setSlot", 0, ["chat overlay"]],
      ["getSlot", 0],
      ["ne", 46, [null]],
      ["jumpIfFalsy", 47, 68],
      ["call", 7, ["get"], []],
      ["eq", 49, [null]],
      ["setSlot", 1, 50],
      ["jumpIfTruthy", 50, 57],
      ["getSlot", 0],
      ["call", 49, ["equals"], [53]],
      ["not", 54],
      ["setSlot", 1, 55],
      ["getSlot", 1],
      ["jumpIfFalsy", 57, 64],
      ["getSlot", 0],
      ["call", 7, ["set"], [59]],
      ["getSlot", 0],
      ["add", ["hidden: "], 61],
      ["call", 8, ["event"], [62]],
      ["ne", 18, [null]],
      ["jumpIfFalsy", 64, 67],
      ["call", 18, ["layout"], [[0], [0], [0], [0]]],
      ["return"],
      ["call", 7, ["set"], [[null]]],
      ["eq", 18, [null]],
      ["jumpIfFalsy", 69, 74],
      ["call", 9, ["set"], [[true]]],
      ["call", 8, ["event"], [["waiting for create"]]],
      ["return"],
      ["call", 5, ["get"], []],
      ["get", 17, ["actionBarLayout"]],
      ["call", 75, ["getView"], []],
      ["get", 17, ["rightActionBarLayout"]],
      ["call", 77, ["getView"], []],
      ["call", 76, ["getMeasuredHeight"], []],
      ["call", 76, ["layout"], [[0], [0], 74, 79]],
      ["call", 78, ["getMeasuredWidth"], []],
      ["add", 74, 81],
      ["call", 78, ["getMeasuredHeight"], []],
      ["call", 78, ["layout"], [74, [0], 82, 83]],
      ["sub", 74, 10],
      ["call", 16, ["getMeasuredHeight"], []],
      ["call", 18, ["getMeasuredHeight"], []],
      ["ne", 87, 86],
      ["jumpIfFalsy", 88, 93],
      ["call", 11, ["makeMeasureSpec"], [12, 13]],
      ["call", 11, ["makeMeasureSpec"], [86, 13]],
      ["call", 18, ["measure"], [90, 91]],
      ["add", 85, 12],
      ["call", 18, ["layout"], [85, [0], 93, 86]],
      ["add", ["shown at x="], 85],
      ["call", 8, ["event"], [95]],
      ["jump", 100],
      ["catch"],
      ["call", 8, ["error"], [["layout"], 98]],
      ["call", 14, ["exit"], []]
    ],
    tries: [[15, 21, 98], [22, 67, 98], [68, 73, 98], [74, 97, 98]]
  }, [LAYOUTS, LA, FindGrip, STOPPED, GRIP_ON, LEFT_WIDTH, Overlays, LAST_WHY, Diag, CREATE_PENDING, GRIP_HALF, MeasureSpec, GRIP_W, EXACTLY, Scope])
};
var launchLayoutHooks = {
  onMeasure: measureHook,
  onLayout: layoutHook
};
var pumpGrip = () => {
  if (!CREATE_PENDING.call("get") || STOPPED.call("get")) return;
  MAIN.call("post", CREATE_RUNNABLE);
};
var postInvalidatePanes = (delayMs = 0) => {
  MAIN.call("postDelayed", INVALIDATE_RUNNABLE, delayMs);
};
var postRemoveGrips = () => {
  MAIN.call("post", REMOVE_RUNNABLE);
};

// src/tablet/settings.ts
var RATIO_MIN_PCT = Math.ceil(RATIO_MIN / 10);
var diagRow = (info) => inu.ui.button({
  id: "diag",
  text: "Диагностика разделителя",
  subtitle: info(),
  multiline: true,
  onClick: () => {
    LAST_ERROR.call("set", null);
  }
});
var makeSettingsPage = (relayout2, diagInfo2) => {
  const applyRatio = (permille) => {
    setRatio(permille);
    relayout2();
    postInvalidatePanes(100);
  };
  const page = inu.ui.settingsPage({
    title: "Планшетный режим",
    items: () => [
      inu.ui.header("Режим"),
      inu.ui.check({
        id: "enabled",
        text: "Две панели в окне и split-screen",
        subtitle: "Не только в полноэкранном режиме",
        checked: ENABLED.call("get"),
        onChange: (v) => {
          setEnabled(v);
          relayout2();
        }
      }),
      inu.ui.slider({
        id: "min",
        text: "Минимальная ширина окна",
        min: 400,
        max: 1e3,
        step: 20,
        value: MIN_WINDOW.call("get"),
        default: DEFAULT_MIN_WINDOW_DP,
        label: (v) => `${v} dp`,
        onChange: (v) => {
          setMinWindow(v);
          relayout2();
        }
      }),
      inu.ui.check({
        id: "force",
        text: "Планшет даже в узком окне",
        subtitle: "Если система считает окно «телефоном» (<600dp). Применяется после поворота, изменения окна или перезапуска",
        multiline: true,
        checked: FORCE_TABLET.call("get"),
        onChange: (v) => setForceTablet(v)
      }),
      inu.ui.separator("Окно уже этой ширины остаётся в одну панель: правой панели нужно место."),
      inu.ui.header("Разделитель панелей"),
      inu.ui.check({
        id: "grip",
        text: "Перетаскиваемый разделитель",
        subtitle: "Тяните полоску между списком чатов и чатом. Двойное нажатие сбрасывает ширину",
        checked: GRIP_ON.call("get"),
        onChange: (v) => {
          setGripOn(v);
          relayout2();
        }
      }),
      inu.ui.slider({
        id: "ratio",
        text: "Ширина списка чатов",
        min: 0,
        max: 85,
        step: 1,
        value: Math.round(getRatio() / 10),
        default: 0,
        label: (v) => v < RATIO_MIN_PCT ? "как в Telegram" : `${v}%`,
        onChange: (v) => applyRatio(v < RATIO_MIN_PCT ? 0 : v * 10)
      }),
      inu.ui.button({
        id: "reset",
        text: "Сбросить ширину",
        onClick: () => {
          applyRatio(0);
          page.invalidate();
        }
      }),
      inu.ui.separator(
        `По умолчанию Telegram отдаёт списку чатов ${STOCK_LEFT_PERMILLE / 10}% (минимум ${MIN_LEFT_DP}dp). Чату всегда остаётся минимум ${MIN_RIGHT_DP}dp.`
      ),
      diagRow(diagInfo2)
    ]
  });
  return page;
};

// src/tablet/index.ts
var disposers = installHooks();
var relayout = inu.jvm.routine({
  v: 1,
  source: `
  () => {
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
  }`,
  captures: ["LA"],
  slots: 0,
  code: [
    ["capture", 0],
    ["get", 0, ["instance"]],
    ["eq", 1, [null]],
    ["jumpIfFalsy", 2, 5],
    ["return"],
    ["call", 1, ["checkLayout"], []],
    ["get", 1, ["launchLayout"]],
    ["ne", 6, [null]],
    ["jumpIfFalsy", 7, 11],
    ["call", 6, ["requestLayout"], []],
    ["call", 6, ["invalidate"], []],
    ["jump", 13],
    ["catch"]
  ],
  tries: [[1, 4, 12], [5, 11, 12]]
}, [LA]);
var refresh = () => {
  MAIN.call("post", relayout);
};
var layoutHooked = false;
var System = inu.jvm.cls("java.lang.System");
var lastRecoverAt = 0;
var lastActivityId = 0;
var recover = inu.jvm.routine({
  v: 1,
  source: `
  () => {
    try {
      AU.resetTabletFlag()
      if (!AU.isTablet()) return // genuinely not a tablet window
      const a = LA.instance
      if (a === null) return
      a.invalidateTabletMode() // private: rebuilds the layout for the new mode
      Log.d(LOG_TAG, 'tablet mode recovered')
    } catch (e) {
      Diag.error('recover', e)
    }
  }`,
  captures: ["AU", "LA", "Log", "LOG_TAG", "Diag"],
  slots: 0,
  code: [
    ["capture", 0],
    ["capture", 1],
    ["capture", 2],
    ["capture", 3],
    ["capture", 4],
    ["call", 0, ["resetTabletFlag"], []],
    ["call", 0, ["isTablet"], []],
    ["not", 6],
    ["jumpIfFalsy", 7, 10],
    ["return"],
    ["get", 1, ["instance"]],
    ["eq", 10, [null]],
    ["jumpIfFalsy", 11, 14],
    ["return"],
    ["call", 10, ["invalidateTabletMode"], []],
    ["call", 2, ["d"], [3, ["tablet mode recovered"]]],
    ["jump", 19],
    ["catch"],
    ["call", 4, ["error"], [["recover"], 17]]
  ],
  tries: [[5, 9, 17], [10, 13, 17], [14, 16, 17]]
}, [AU, LA, Log, LOG_TAG, Diag]);
function recoverTabletMode() {
  const now = Date.now();
  if (now - lastRecoverAt < 2e3) return;
  lastRecoverAt = now;
  MAIN.call("post", recover);
}
function onActivityMaybeReplaced() {
  const activity = LA.getStaticField("instance");
  if (activity === null) return;
  const id = System.callStatic("identityHashCode", activity);
  if (id === lastActivityId) return;
  lastActivityId = id;
  if (layoutHooked) refresh();
}
function hookLaunchLayout() {
  if (layoutHooked) return true;
  const activity = LA.getStaticField("instance");
  if (activity === null) return false;
  const layout = activity.getField("launchLayout");
  if (layout === null) {
    recoverTabletMode();
    return false;
  }
  const cls = layout.call("getClass");
  disposers.push(inu.xposed.hookAllOverloads(cls, "onMeasure", launchLayoutHooks.onMeasure));
  disposers.push(inu.xposed.hookAllOverloads(cls, "onLayout", launchLayoutHooks.onLayout));
  layoutHooked = true;
  Log.d(LOG_TAG, "launch layout hooked");
  refresh();
  return true;
}
function hookLaunchLayoutSafely() {
  try {
    return hookLaunchLayout();
  } catch (e) {
    console.error("tablet: hook failed", e);
    return false;
  }
}
disposers.push(inu.xposed.hookAllOverloads(LA, "setupActionBarLayout", {
  after() {
    setTimeout(() => {
      hookLaunchLayoutSafely();
      refresh();
    }, 0);
  }
}));
hookLaunchLayoutSafely();
var poll = setInterval(() => {
  if (!hookLaunchLayoutSafely()) return;
  onActivityMaybeReplaced();
  pumpGrip();
}, 200);
var diagInfo = () => {
  const err = LAST_ERROR.call("get");
  const lines = [
    `hooked=${layoutHooked} activity=${lastActivityId} measures=${MEASURES.call("get")} layouts=${LAYOUTS.call("get")} ${LAST_EVENT.call("get")}`
  ];
  if (err !== null) lines.push("error: " + err);
  return lines.join("\n");
};
inu.registerSettings(makeSettingsPage(refresh, diagInfo));
inu.onUnload(() => {
  clearInterval(poll);
  for (const d of disposers) {
    try {
      d();
    } catch {
    }
  }
  STOPPED.call("set", true);
  SCOPE_DEPTH.call("set", 0);
  try {
    const a = LA.getStaticField("instance");
    AU.setStaticField("isInMultiwindow", a !== null && a.call("isInMultiWindowMode"));
  } catch {
  }
  postRemoveGrips();
});
