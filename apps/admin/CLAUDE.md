# Admin dashboard (apps/admin)

Rules for this part of the repo. The rules for everything are in the CLAUDE.md at the root.

## Admin shell

- Program editor: the schedule gets the full width. Clicking a day opens `ProgramDayDrawer` (apps/admin/src/components/program-day.tsx) to pick its workout or rest, toggle the weigh-in, or edit the workout; dragging a day onto another swaps them (`swapCells` in packages/shared/src/program-grid.ts, with Undo in the toast); "Fill days" opens the workout palette in a Drawer and the brush bar shows above the grid.

- Sidebar: Today (`/`: who needs you, unread chats, the week) and Clients first, then a Build group (Programs, Workouts, Exercises, Recipes). The unread chat count sits on Clients. There is no Messages page: `/messages`, `/users` and `/users/:id` only redirect to the new pages.
- Clients (`/clients`) is a table of only the clients you coach, owners too (search, sort and paging on the server; stacked rows on phones). A row opens the client page `/clients/:id` with tabs in `?tab=`: Overview, Program, Progress, Food, Chat, Profile & access (account, coach, quick workouts, temporary password, block, delete). Your own program, progress and food are at My training (`/my-training`, in the menu under your name), never in the table. Account actions live in `components/person-actions.tsx`, the chat in `components/client-chat.tsx`, progress charts in `components/person-stats.tsx`.

- The sidebar collapses to an icon rail (remembered per device); collapsed items show a `Tooltip side="right"`. The signed-in person sits at the bottom (`UserMenu` in apps/admin/src/components/user-menu.tsx) with Settings, the theme switch, Open the phone app and Sign out. Settings live at `/settings`.

## Feedback after an action (admin)

- Editors (workouts, programs) keep their draft in `useDraftHistory` (undo/redo, Cmd/Ctrl+Z), show `HistoryControls` (Undo, Redo, Discard changes) and keep a browser safety copy with `useDraftBackup` (apps/admin/src/components/draft-history.tsx). New editors do the same.
- Any editor with a save button uses `useUnsavedChangesGuard` (apps/admin/src/components/unsaved-changes.tsx): our own "Leave without saving?" dialog for in-app navigation. Never use `window.confirm`.

- After a save, archive, delete, assign or reset, call `toast({ title, description? })` from `@project180/ui`. It shows bottom-right (bottom-centre on phones) and hides itself. Never put inline "Saved" text in headers. `<Toaster />` is mounted once in `apps/admin/src/routes/__root.tsx`.
- Use `tone: 'error'` only for failures that aren't already shown next to the form.
- Bulk edits in an editor (copy a week to every week, clear, etc.) show a toast with `action: { label: 'Undo', onClick }` that restores the previous draft.
- Theme changes go through `setThemePreference` (one cross-fade via the View Transitions API); never toggle `data-theme` directly.

## Platform pages

- The platform admin's sidebar: Overview (`/platform`: people, errors at a glance, spend, sign-ups), Businesses (businesses, coaches, starter library), then Watch: Sign-ins, Who did what; then Run: Claude (spend, switches, models, limits, top users, failures), System (errors, database, site setup and email). Routes are `apps/admin/src/routes/_dash/platform_.<page>.tsx`; the sections live in `components/platform-sections.tsx` and `components/platform-records.tsx`. Add a new platform section to the page it belongs to, not to the Overview, and keep the Overview to what needs attention.
