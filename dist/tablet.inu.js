// ==InuPlugin==
// @name         Tablet Anywhere
// @id           com.github.fungalspores.tablet-anywhere
// @author       fungalspores
// @version      1.3.0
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
var DRAG_OFFSET = new AtomicInteger(0);
var LAST_DOWN = new AtomicReference();
var LAST_WHY = new AtomicReference();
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
var makeCreateGrip = (touch) => inu.jvm.routine({
  v: 1,
  source: `
  () => {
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
  }`,
  captures: ["CREATE_PENDING", "STOPPED", "LA", "FindGrip", "GradientDrawable", "AU", "JArray", "Drawable", "LayerDrawable", "View", "GRIP_TAG", "touch", "PointerIcon", "POINTER_GRAB", "Log", "LOG_TAG"],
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
    ["jumpIfFalsy", 27, 30],
    ["return"],
    ["get", 20, ["launchLayout"]],
    ["call", 3, ["in"], [30]],
    ["ne", 31, [null]],
    ["jumpIfFalsy", 32, 35],
    ["return"],
    ["new", 4, []],
    ["bitOr", [2575861896], [0]],
    ["call", 35, ["setColor"], [36]],
    ["call", 5, ["dp"], [[2]]],
    ["add", 38, [0.5]],
    ["call", 35, ["setCornerRadius"], [39]],
    ["call", 5, ["dp"], [[4]]],
    ["call", 5, ["dp"], [[56]]],
    ["call", 35, ["setSize"], [41, 42]],
    ["call", 6, ["newInstance"], [7, [1]]],
    ["call", 6, ["set"], [44, [0], 35]],
    ["new", 8, [44]],
    ["call", 46, ["setLayerGravity"], [[0], [17]]],
    ["new", 9, [20]],
    ["call", 48, ["setTag"], [10]],
    ["call", 48, ["setBackground"], [46]],
    ["call", 48, ["setAlpha"], [[0.6]]],
    ["call", 48, ["setClickable"], [[true]]],
    ["call", 48, ["setOnTouchListener"], [11]],
    ["call", 12, ["getSystemIcon"], [20, 13]],
    ["call", 48, ["setPointerIcon"], [54]],
    ["jump", 58],
    ["catch"],
    ["call", 30, ["addView"], [48]],
    ["call", 30, ["requestLayout"], []],
    ["jump", 64],
    ["catch"],
    ["add", ["createGrip failed: "], 61],
    ["call", 14, ["e"], [15, 62]]
  ],
  tries: [[17, 19, 61], [20, 29, 61], [30, 34, 61], [35, 60, 61], [54, 56, 57]]
}, [CREATE_PENDING, STOPPED, LA, FindGrip, GradientDrawable, AU, JArray, Drawable, LayerDrawable, View, GRIP_TAG, touch, PointerIcon, POINTER_GRAB, Log, LOG_TAG]);
var removeGrips = inu.jvm.routine({
  v: 1,
  source: `
  () => {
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
}, [LA, FindGrip]);
var invalidatePanes = inu.jvm.routine({
  v: 1,
  source: `
  () => {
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
  }`,
  captures: ["LA", "ArrayDeque", "ViewGroup", "ChatActivity", "Log", "LOG_TAG"],
  slots: 3,
  code: [
    ["capture", 0],
    ["capture", 1],
    ["capture", 2],
    ["capture", 3],
    ["capture", 4],
    ["capture", 5],
    ["get", 0, ["instance"]],
    ["eq", 6, [null]],
    ["jumpIfFalsy", 7, 10],
    ["return"],
    ["new", 1, []],
    ["get", 6, ["actionBarLayout"]],
    ["ne", 11, [null]],
    ["jumpIfFalsy", 12, 17],
    ["get", 6, ["actionBarLayout"]],
    ["call", 14, ["getView"], []],
    ["call", 10, ["add"], [15]],
    ["get", 6, ["rightActionBarLayout"]],
    ["ne", 17, [null]],
    ["jumpIfFalsy", 18, 23],
    ["get", 6, ["rightActionBarLayout"]],
    ["call", 20, ["getView"], []],
    ["call", 10, ["add"], [21]],
    ["setSlot", 0, [0]],
    ["call", 10, ["isEmpty"], []],
    ["not", 24],
    ["setSlot", 1, 25],
    ["jumpIfFalsy", 25, 31],
    ["getSlot", 0],
    ["lt", 28, [5e3]],
    ["setSlot", 1, 29],
    ["getSlot", 1],
    ["jumpIfFalsy", 31, 53],
    ["call", 10, ["poll"], []],
    ["getSlot", 0],
    ["add", 34, [1]],
    ["setSlot", 0, 35],
    ["call", 33, ["forceLayout"], []],
    ["instanceOf", 33, 2],
    ["jumpIfFalsy", 38, 52],
    ["setSlot", 2, [0]],
    ["getSlot", 2],
    ["call", 33, ["getChildCount"], []],
    ["lt", 41, 42],
    ["jumpIfFalsy", 43, 52],
    ["getSlot", 2],
    ["call", 33, ["getChildAt"], [45]],
    ["call", 10, ["add"], [46]],
    ["getSlot", 2],
    ["add", 48, [1]],
    ["setSlot", 2, 49],
    ["loop", 41],
    ["loop", 24],
    ["get", 6, ["rightActionBarLayout"]],
    ["eq", 53, [null]],
    ["jumpIfFalsy", 54, 58],
    ["setSlot", 1, [null]],
    ["jump", 60],
    ["call", 53, ["getLastFragment"], []],
    ["setSlot", 1, 58],
    ["getSlot", 1],
    ["ne", 60, [null]],
    ["setSlot", 1, 61],
    ["jumpIfFalsy", 61, 66],
    ["instanceOf", 60, 3],
    ["setSlot", 1, 64],
    ["getSlot", 1],
    ["jumpIfFalsy", 66, 80],
    ["get", 60, ["messages"]],
    ["ne", 68, [null]],
    ["jumpIfFalsy", 69, 76],
    ["iterate", 68],
    ["advance", 71, 76],
    ["set", 72, ["forceUpdate"], [true]],
    ["set", 72, ["layoutCreated"], [false]],
    ["loop", 72],
    ["get", 60, ["chatAdapter"]],
    ["ne", 76, [null]],
    ["jumpIfFalsy", 77, 80],
    ["call", 76, ["notifyDataSetChanged"], []],
    ["get", 6, ["launchLayout"]],
    ["ne", 80, [null]],
    ["jumpIfFalsy", 81, 84],
    ["call", 80, ["requestLayout"], []],
    ["jump", 88],
    ["catch"],
    ["add", ["invalidatePanes failed: "], 85],
    ["call", 4, ["e"], [5, 86]]
  ],
  tries: [[6, 9, 85], [10, 84, 85]]
}, [LA, ArrayDeque, ViewGroup, ChatActivity, Log, LOG_TAG]);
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
              }`,
        captures: ["LAST_DOWN", "DOUBLE_TAP_MS", "RATIO", "RATIO_PREFS", "RATIO_PREF_KEY", "invalidatePanes", "DRAGGING", "DRAG_OFFSET", "JMath", "Pane", "Log", "LOG_TAG"],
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
          ["capture", 11],
          ["arg", [0]],
          ["call", 12, ["getParent"], []],
          ["eq", 13, [null]],
          ["jumpIfFalsy", 14, 17],
          ["return", [false]],
          ["arg", [1]],
          ["call", 17, ["getActionMasked"], []],
          ["eq", 18, [0]],
          ["jumpIfFalsy", 19, 47],
          ["call", 17, ["getDownTime"], []],
          ["call", 0, ["get"], []],
          ["call", 0, ["set"], [21]],
          ["ne", 22, [null]],
          ["setSlot", 0, 24],
          ["jumpIfFalsy", 24, 30],
          ["sub", 21, 22],
          ["lt", 27, 1],
          ["setSlot", 0, 28],
          ["getSlot", 0],
          ["jumpIfFalsy", 30, 40],
          ["call", 0, ["set"], [[null]]],
          ["call", 2, ["set"], [[0]]],
          ["call", 3, ["edit"], []],
          ["call", 34, ["putInt"], [4, [0]]],
          ["call", 35, ["apply"], []],
          ["call", 5, ["run"], []],
          ["call", 13, ["requestLayout"], []],
          ["return", [true]],
          ["call", 6, ["set"], [[true]]],
          ["call", 17, ["getX"], []],
          ["call", 8, ["round"], [41]],
          ["call", 7, ["set"], [42]],
          ["call", 12, ["setAlpha"], [[1]]],
          ["call", 13, ["requestDisallowInterceptTouchEvent"], [[true]]],
          ["return", [true]],
          ["eq", 18, [2]],
          ["jumpIfFalsy", 47, 69],
          ["call", 6, ["get"], []],
          ["not", 49],
          ["jumpIfFalsy", 50, 53],
          ["return", [false]],
          ["call", 13, ["getWidth"], []],
          ["gt", 53, [0]],
          ["jumpIfFalsy", 54, 68],
          ["call", 12, ["getLeft"], []],
          ["call", 17, ["getX"], []],
          ["add", 56, 57],
          ["call", 7, ["get"], []],
          ["sub", 58, 59],
          ["call", 8, ["round"], [60]],
          ["call", 9, ["ratioAt"], [61, 53]],
          ["call", 2, ["get"], []],
          ["ne", 62, 63],
          ["jumpIfFalsy", 64, 68],
          ["call", 2, ["set"], [62]],
          ["call", 13, ["requestLayout"], []],
          ["return", [true]],
          ["eq", 18, [1]],
          ["setSlot", 0, 69],
          ["jumpIfTruthy", 69, 74],
          ["eq", 18, [3]],
          ["setSlot", 0, 72],
          ["getSlot", 0],
          ["jumpIfFalsy", 74, 90],
          ["call", 6, ["get"], []],
          ["not", 76],
          ["jumpIfFalsy", 77, 80],
          ["return", [false]],
          ["call", 6, ["set"], [[false]]],
          ["call", 12, ["setAlpha"], [[0.6]]],
          ["eq", 18, [1]],
          ["jumpIfFalsy", 82, 89],
          ["call", 3, ["edit"], []],
          ["call", 2, ["get"], []],
          ["call", 84, ["putInt"], [4, 85]],
          ["call", 86, ["apply"], []],
          ["call", 5, ["run"], []],
          ["return", [true]],
          ["return", [true]],
          ["jump", 96],
          ["catch"],
          ["add", ["grip touch failed: "], 92],
          ["call", 10, ["e"], [11, 93]],
          ["return", [false]]
        ],
        tries: [[12, 16, 92], [17, 39, 92], [40, 46, 92], [47, 52, 92], [53, 68, 92], [69, 79, 92], [80, 89, 92]]
      }, [LAST_DOWN, DOUBLE_TAP_MS, RATIO, RATIO_PREFS, RATIO_PREF_KEY, invalidatePanes, DRAGGING, DRAG_OFFSET, JMath, Pane, Log, LOG_TAG])
    }
  }
});
var TOUCH = new GripTouch();
var createGrip = makeCreateGrip(TOUCH);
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
      }`,
    captures: ["LA", "LEFT_WIDTH", "Pane", "Insets", "MeasureSpec", "EXACTLY", "FindGrip", "GRIP_W", "Log", "LOG_TAG", "Scope"],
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
      ["this"],
      ["get", 0, ["instance"]],
      ["call", 11, ["getMeasuredWidth"], []],
      ["call", 11, ["getMeasuredHeight"], []],
      ["call", 1, ["set"], [[0]]],
      ["ne", 12, [null]],
      ["setSlot", 0, 16],
      ["jumpIfFalsy", 16, 22],
      ["get", 12, ["launchLayout"]],
      ["eq", 19, 11],
      ["setSlot", 0, 20],
      ["getSlot", 0],
      ["setSlot", 0, 22],
      ["jumpIfFalsy", 22, 27],
      ["call", 2, ["twoPanes"], []],
      ["setSlot", 0, 25],
      ["getSlot", 0],
      ["setSlot", 0, 27],
      ["jumpIfFalsy", 27, 33],
      ["get", 12, ["actionBarLayout"]],
      ["ne", 30, [null]],
      ["setSlot", 0, 31],
      ["getSlot", 0],
      ["setSlot", 0, 33],
      ["jumpIfFalsy", 33, 39],
      ["get", 12, ["rightActionBarLayout"]],
      ["ne", 36, [null]],
      ["setSlot", 0, 37],
      ["getSlot", 0],
      ["jumpIfFalsy", 39, 56],
      ["call", 3, ["left"], [11]],
      ["call", 3, ["right"], [11]],
      ["call", 2, ["leftWidth"], [13, 41, 42]],
      ["call", 1, ["set"], [43]],
      ["get", 12, ["actionBarLayout"]],
      ["call", 45, ["getView"], []],
      ["call", 4, ["makeMeasureSpec"], [43, 5]],
      ["call", 4, ["makeMeasureSpec"], [14, 5]],
      ["call", 46, ["measure"], [47, 48]],
      ["get", 12, ["rightActionBarLayout"]],
      ["call", 50, ["getView"], []],
      ["sub", 13, 43],
      ["call", 4, ["makeMeasureSpec"], [52, 5]],
      ["call", 4, ["makeMeasureSpec"], [14, 5]],
      ["call", 51, ["measure"], [53, 54]],
      ["call", 6, ["in"], [11]],
      ["ne", 56, [null]],
      ["jumpIfFalsy", 57, 62],
      ["call", 4, ["makeMeasureSpec"], [7, 5]],
      ["call", 4, ["makeMeasureSpec"], [14, 5]],
      ["call", 56, ["measure"], [59, 60]],
      ["jump", 66],
      ["catch"],
      ["add", ["measure failed: "], 63],
      ["call", 8, ["e"], [9, 64]],
      ["call", 10, ["exit"], []]
    ],
    tries: [[11, 62, 63]]
  }, [LA, LEFT_WIDTH, Pane, Insets, MeasureSpec, EXACTLY, FindGrip, GRIP_W, Log, LOG_TAG, Scope])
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
      }`,
    captures: ["LA", "FindGrip", "STOPPED", "GRIP_ON", "LEFT_WIDTH", "LAST_WHY", "Log", "LOG_TAG", "CREATE_PENDING", "MAIN", "createGrip", "GRIP_HALF", "MeasureSpec", "GRIP_W", "EXACTLY", "Scope"],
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
      ["this"],
      ["get", 0, ["instance"]],
      ["call", 1, ["in"], [16]],
      ["call", 2, ["get"], []],
      ["jumpIfFalsy", 19, 22],
      ["return"],
      ["setSlot", 0, [null]],
      ["call", 3, ["get"], []],
      ["not", 23],
      ["jumpIfFalsy", 24, 28],
      ["setSlot", 0, ["switched off"]],
      ["jump", 42],
      ["eq", 17, [null]],
      ["setSlot", 1, 28],
      ["jumpIfTruthy", 28, 34],
      ["get", 17, ["launchLayout"]],
      ["ne", 31, 16],
      ["setSlot", 1, 32],
      ["getSlot", 1],
      ["jumpIfFalsy", 34, 38],
      ["setSlot", 0, ["other layout"]],
      ["jump", 42],
      ["call", 4, ["get"], []],
      ["le", 38, [0]],
      ["jumpIfFalsy", 39, 42],
      ["setSlot", 0, ["single pane"]],
      ["getSlot", 0],
      ["ne", 42, [null]],
      ["jumpIfFalsy", 43, 65],
      ["call", 5, ["get"], []],
      ["eq", 45, [null]],
      ["setSlot", 1, 46],
      ["jumpIfTruthy", 46, 54],
      ["call", 5, ["get"], []],
      ["getSlot", 0],
      ["call", 49, ["equals"], [50]],
      ["not", 51],
      ["setSlot", 1, 52],
      ["getSlot", 1],
      ["jumpIfFalsy", 54, 61],
      ["getSlot", 0],
      ["call", 5, ["set"], [56]],
      ["getSlot", 0],
      ["add", ["grip hidden: "], 58],
      ["call", 6, ["d"], [7, 59]],
      ["ne", 18, [null]],
      ["jumpIfFalsy", 61, 64],
      ["call", 18, ["layout"], [[0], [0], [0], [0]]],
      ["return"],
      ["call", 5, ["set"], [[null]]],
      ["eq", 18, [null]],
      ["jumpIfFalsy", 66, 73],
      ["call", 8, ["getAndSet"], [[true]]],
      ["not", 68],
      ["jumpIfFalsy", 69, 72],
      ["call", 9, ["call"], [["post"], 10]],
      ["return"],
      ["call", 4, ["get"], []],
      ["get", 17, ["actionBarLayout"]],
      ["call", 74, ["getView"], []],
      ["get", 17, ["rightActionBarLayout"]],
      ["call", 76, ["getView"], []],
      ["call", 75, ["getMeasuredHeight"], []],
      ["call", 75, ["layout"], [[0], [0], 73, 78]],
      ["call", 77, ["getMeasuredWidth"], []],
      ["add", 73, 80],
      ["call", 77, ["getMeasuredHeight"], []],
      ["call", 77, ["layout"], [73, [0], 81, 82]],
      ["sub", 73, 11],
      ["call", 16, ["getMeasuredHeight"], []],
      ["call", 18, ["getMeasuredHeight"], []],
      ["ne", 86, 85],
      ["jumpIfFalsy", 87, 92],
      ["call", 12, ["makeMeasureSpec"], [13, 14]],
      ["call", 12, ["makeMeasureSpec"], [85, 14]],
      ["call", 18, ["measure"], [89, 90]],
      ["add", 84, 13],
      ["call", 18, ["layout"], [84, [0], 92, 85]],
      ["jump", 98],
      ["catch"],
      ["add", ["layout failed: "], 95],
      ["call", 6, ["e"], [7, 96]],
      ["call", 15, ["exit"], []]
    ],
    tries: [[16, 21, 95], [22, 64, 95], [65, 72, 95], [73, 94, 95]]
  }, [LA, FindGrip, STOPPED, GRIP_ON, LEFT_WIDTH, LAST_WHY, Log, LOG_TAG, CREATE_PENDING, MAIN, createGrip, GRIP_HALF, MeasureSpec, GRIP_W, EXACTLY, Scope])
};
var launchLayoutHooks = {
  onMeasure: measureHook,
  onLayout: layoutHook
};
var postRemoveGrips = () => {
  MAIN.call("post", removeGrips);
};
var postInvalidatePanes = (delayMs = 0) => {
  MAIN.call("postDelayed", invalidatePanes, delayMs);
};

// src/tablet/settings.ts
var RATIO_MIN_PCT = Math.ceil(RATIO_MIN / 10);
var makeSettingsPage = (relayout2) => {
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
      )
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
function hookLaunchLayout() {
  if (layoutHooked) return true;
  const activity = LA.getStaticField("instance");
  if (activity === null) return false;
  const layout = activity.getField("launchLayout");
  if (layout === null) return false;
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
    hookLaunchLayout();
  } catch (e) {
    console.error("tablet: hook failed", e);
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
  if (hookLaunchLayout()) clearInterval(poll);
}, 1e3);
inu.registerSettings(makeSettingsPage(refresh));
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
