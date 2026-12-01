// The hooks. Two groups:
//
//  1. two panes in any window — LaunchActivity.checkLayout() moves fragments
//     between the two stacks, and only does so inside the two-pane scope
//     (scope.ts). While the scope is open, isSmallTablet() answers false, so a
//     "small tablet" in portrait gets two panes as well.
//
//  2. message sizing — message bubbles and albums compute their width from
//     AndroidUtilities.getMinTabletSide() / ChatMessageCell.getGroupPhotosWidth(),
//     both of which assume Telegram's own split (or the whole window in
//     multi-window mode). With two panes shown they must follow the real pane.

import { AU, ChatMessageCell, ENABLED, FORCE_TABLET, LA, MIN_WINDOW, RATIO, SCOPE_FAKED } from './state.js'
import { Pane } from './pane.js'
import { scopeHook } from './scope.js'

// ---------------------------------------------------------------------------
// 1. two panes in any window
// ---------------------------------------------------------------------------

export const hookCheckLayout = (): (() => void) =>
  inu.xposed.hookAllOverloads(LA, 'checkLayout', scopeHook)

export const hookSmallTablet = (): (() => void) =>
  inu.xposed.hookAllOverloads(AU, 'isSmallTablet', {
    before: inu.xposed.routine((ctx) => {
      if (SCOPE_FAKED.get()) ctx.setReturnValue(false)
    }),
  })

/** optional: treat a wide enough window as a tablet even when the system
 *  resources say "phone" (smallest width < 600dp) */
export const hookTabletForce = (): (() => void) =>
  inu.xposed.hookAllOverloads(AU, 'isTabletForce', {
    before: inu.xposed.routine((ctx) => {
      if (ENABLED.get() && FORCE_TABLET.get()) {
        const w = AU.displaySize.x / AU.density
        if (w >= MIN_WINDOW.get()) ctx.setReturnValue(true)
      }
    }),
  })

/** Telegram's own left-pane formula. ART inlines it into its callers, so this
 *  only covers call sites that are not inlined; the launch layout itself is
 *  re-measured in grip.ts no matter what. */
export const hookLeftFragmentSize = (): (() => void) =>
  inu.xposed.hookAllOverloads(AU, 'getTabletLeftFragmentSize', {
    before: inu.xposed.routine((ctx) => {
      if (RATIO.get() <= 0) return
      ctx.setReturnValue(Pane.leftWidth(ctx.args[0], ctx.args[1], ctx.args[2]))
    }),
  })

// ---------------------------------------------------------------------------
// 2. message sizing
// ---------------------------------------------------------------------------

/** message bubbles size themselves by getMinTabletSide(). Answer with exactly
 *  the chat pane width whenever two panes are shown: a value that is too wide
 *  makes bubbles spill out, and Telegram only rebuilds a message when this
 *  width changes by more than 52dp, so it has to be exact and stable. */
export const hookMinTabletSide = (): (() => void) =>
  inu.xposed.hookAllOverloads(AU, 'getMinTabletSide', {
    before: inu.xposed.routine((ctx) => {
      if (!Pane.twoPanes()) return
      ctx.setReturnValue(Pane.rightWidth(Pane.windowWidth()))
    }),
  })

/** albums (grouped media) use getGroupPhotosWidth(), which returns the whole
 *  window width when isInMultiwindow is true. We only fake that flag inside
 *  the scope, so a cell re-measured at any other time (scrolling, drawing)
 *  would flip between the window and the pane width: the album and its caption
 *  spill out of the chat pane, and the comments button flickers. Answer with
 *  the real chat pane width instead. */
export const hookGroupPhotosWidth = (): (() => void) =>
  inu.xposed.hookAllOverloads(ChatMessageCell, 'getGroupPhotosWidth', {
    before: inu.xposed.routine((ctx) => {
      if (!Pane.twoPanes()) return
      const mo = ctx.thisObject.getMessageObject()
      if (mo !== null && mo.preview) return // preview cells are sized by their host
      ctx.setReturnValue(Pane.rightWidth(Pane.windowWidth()))
    }),
  })

export const installHooks = (): (() => void)[] => [
  hookCheckLayout(),
  hookSmallTablet(),
  hookTabletForce(),
  hookLeftFragmentSize(),
  hookMinTabletSide(),
  hookGroupPhotosWidth(),
]
