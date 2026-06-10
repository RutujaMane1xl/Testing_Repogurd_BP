# RepoGuard — Frontend

The web client for **RepoGuard**, a repository security scanner. It's a single-page
React app that talks to the [Backend](../Backend) REST API.

---

## Tech stack

| Area | Choice |
|------|--------|
| Framework | **React 18** |
| Build tool | **Vite 5** |
| Routing | **react-router-dom 6** |
| Styling | **Tailwind CSS 3** + CSS design tokens |
| State / auth | React Context (`auth.jsx`, `theme.jsx`) |
| HTTP | tiny `fetch` wrapper (`src/api.js`) with JWT injection |

No component library — UI primitives live in `src/components/ui.jsx`.

---

## Getting started

```bash
# from the repo root you can run both apps:  npm run dev
# or just the frontend:
cd frontend
npm install
npm run dev          # Vite dev server on http://localhost:5173
```

The dev server proxies `/api` to the backend at `http://localhost:4000`
(see [`vite.config.js`](./vite.config.js)), so start the backend too.

### Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start the Vite dev server (HMR) on port 5173 |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the production build locally |

---

## Environment

Only `VITE_*` variables are exposed to the browser. Copy `.env.example` → `.env`:

| Variable | Default | Purpose |
|----------|---------|---------|
| `VITE_API_URL` | `/api` | API base URL. In dev the Vite proxy forwards `/api` → backend. In production set the full backend URL (e.g. `https://api.example.com/api`) or keep `/api` if nginx proxies it. |

---

## Project structure

```
frontend/
├─ index.html              # app entry, mounts #root
├─ vite.config.js          # dev server + /api proxy
├─ tailwind.config.js      # maps design tokens → Tailwind colors
├─ postcss.config.js
├─ public/                 # static assets (favicon)
└─ src/
   ├─ main.jsx             # ReactDOM root + providers
   ├─ App.jsx              # route table (see below)
   ├─ api.js               # fetch wrapper (JWT, qs() helper, error handling)
   ├─ auth.jsx             # AuthProvider, useAuth(), can(perm), RequireAuth
   ├─ theme.jsx            # light/dark theme, accent, density, font-size
   ├─ index.css            # design tokens (CSS vars) + base styles
   ├─ components/          # shared UI
   │  ├─ ui.jsx            # PageHeader, Modal, Card, Badge, Field, Select, Spinner, Stat, Menu, EmptyState, Skeleton, useToast…
   │  ├─ Layout.jsx        # sidebar nav + topbar shell
   │  ├─ DataTable.jsx     # server- & client-mode table (sort/filter/search/paginate/export)
   │  ├─ icons.jsx         # inline stroke icons (<Icon name="…" />)
   │  ├─ ScanModal.jsx     # run-scan dialog with live progress
   │  ├─ EmailChips.jsx    # comma/Enter email input with validation
   │  ├─ FilterSelect.jsx, StatusPill.jsx, CategoryPicker.jsx, PhoneInput.jsx,
   │  ├─ RepositoryCard.jsx, RepositoryFormModal.jsx, NotificationCenter.jsx,
   │  └─ CommandPalette.jsx, ThemeMenu.jsx
   ├─ pages/               # one component per route
   │  ├─ Dashboard.jsx     Reports.jsx     Projects.jsx   ProjectDetail.jsx
   │  ├─ Repositories.jsx  Schedules.jsx   Scans.jsx      ScanDetail.jsx
   │  ├─ Bugs.jsx          CustomPatterns.jsx             Users.jsx
   │  ├─ Roles.jsx         Notifications.jsx              Settings.jsx
   │  └─ Profile.jsx       Login.jsx
   └─ lib/                 # small helpers (e.g. severity.jsx)
```

### Routes (`src/App.jsx`)

| Path | Page | Notes |
|------|------|-------|
| `/login` | Login | public |
| `/` | Dashboard | |
| `/reports` | Reports | charts & KPIs |
| `/projects`, `/projects/:id` | Projects / ProjectDetail | |
| `/repositories` | Repositories | connect & scan repos |
| `/schedules` | Schedules | recurring scans |
| `/scans`, `/scans/:id` | Scans / ScanDetail | history + findings report |
| `/bugs` | Bugs | findings triage + suppression |
| `/users` | Users | admin |
| `/roles` | Roles & Permissions | admin |
| `/custom-patterns` | Custom Patterns | admin |
| `/settings` | Settings | SMTP, Email Templates, Recipients, Data Flush |
| `/notifications` | Notifications | |
| `/profile` | Profile | account + activity |

Everything except `/login` is wrapped in `<RequireAuth>` + `<Layout>`.

---

## Auth & permissions

- `useAuth()` exposes `user`, `login()`, `logout()`, `updateUser()`, and `can(perm)`.
- `can(perm)` returns `true` if the user holds the permission **or** is a Super
  Admin (permissions include `"*"`).
- Sidebar items and admin UI are gated with `can(...)`; the JWT is stored in
  `localStorage` and attached by `api.js` on every request.

---

## Theming & design tokens

Colors, spacing density and font size are driven by CSS variables on the
`<html>` element (set by `theme.jsx`, persisted in `localStorage`):

- `data-theme` → `light` | `dark`
- `data-density` → `comfortable` | `compact`
- `data-font` → `sm` | `md` | `lg`
- accent via `--c-accent` / `--c-accent2`

`tailwind.config.js` maps tokens to Tailwind color names — use them directly:
`brand`, `ink`, `dim`, `muted`, `surface`, `surface2`, `line`, `line2`, `bg`,
`panel`, `ok`, `warn`, `danger`. Example: `className="text-ink bg-surface border-line"`.

---

## Conventions

- **Pages** compose primitives from `ui.jsx`; start with
  `<PageHeader title=… subtitle=… actions=… />`.
- **Tables** use the shared `DataTable` (pass a `fetcher` for server-side
  pagination/sort/search, or `rows` for client-side).
- **Dialogs** use `<Modal>`; toasts via `useToast()`.
- **Icons** are referenced by name: `<Icon name="bug" className="w-4 h-4" />`
  (add new paths in `icons.jsx`).

---

## Production build

```bash
npm run build      # → dist/
```

Serve `dist/` behind any static host. The included [`Dockerfile`](./Dockerfile)
builds the app and serves it with nginx ([`nginx.conf`](./nginx.conf)), proxying
`/api` to the backend. See the root `docker-compose.yml` for the full stack.
