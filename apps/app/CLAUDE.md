# Phone app (apps/app)

Rules for this part of the repo. The rules for everything are in the CLAUDE.md at the root.

## Phone app (apps/app): every feature must feel native on a phone AND look good in a browser

**Every new feature: obvious, beautiful, and designed twice (phone PWA and web).** Most people use the app installed on their phone as a PWA, but it's also used in a desktop browser, and both must look finished, not just "working". A screen that looks good on a phone but stretched, empty or awkward on a laptop is not done.

- **Obvious:** a new feature must be easy to find and easy to understand without being told. Visible entry point (a tab, a card, a clear button with a label), a one-line hint where an action isn't self-evident (e.g. "Click a day to change it"), hover/press states on everything tappable, and no hidden gestures as the only way to do something.
- **Designed for both, not just squeezed:** design the phone layout, then design the desktop layout on purpose (columns, side panels, wider cards that fill the row), instead of letting the phone column stretch or leaving half the screen empty.
- **Fixed bars never cover content:** the bottom tab bar, mini workout bar and sticky buttons must never sit on top of buttons or text at any width. Leave room for them (padding) or move the action somewhere else on desktop.
- **Balanced on desktop:** columns should end at a similar height; don't stack everything in one tall left column while the right side stays empty. Long secondary blocks (charts, history) go full width under the main grid or into their own column.
- **Before calling it done:** screenshot it at 375px and 1440px, in light and dark, and look at both like a user would. If either looks unfinished, fix it.

Design and build every screen phone-first, then check it at desktop width. Before calling a feature done:

- **Phone (375–430px wide):** one column, 16px side padding, nothing cut off or scrolling sideways. Tap targets at least 44px; the main action is a large button within thumb reach (bottom of the screen or a bottom sheet). Respect the notch and home indicator (pt-safe / pb-safe). Numbers you type use the numeric keypad (inputMode).
- **Native feel:** instant feedback on every tap (press scale, optimistic updates), smooth Motion transitions, bottom sheets instead of new pages for quick actions, no hover-only actions, no browser-default controls (dates use DatePicker, selects use Select), works in light and dark, and keeps working with poor signal where it matters (the workout screen).
- **Browser (laptop/desktop):** full width, no narrow centred column. Grow the padding (md:px-8 lg:px-12) and use more grid columns instead of stretching inputs across the screen.
- **Users never see admin:** nothing in apps/app links to, mentions or hints at the admin dashboard. Admin features live only in apps/admin.
- Don't show settings that never change for us (weights are always kg; the time zone is always Africa/Johannesburg).
