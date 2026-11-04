# PlanEatRepeat

This is an app for planning dinners for Madeleine and Aslak.
At it's core it solves two problems:

1. What dinners can we make?
2. What did we plan to make on what day?

Number 2 is pretty straight forward, we just record what dinner was planned for what day and that's that.
For number 1 we are specifically interested in having a list of dinners that we like to make as an inspiration when we make our dinner plans.
We are not trying to solve the issues of figuring out what can be created with our current ingredients, and we are not making a recipe list (at least yet)..

## Hosting

The web app is hosted on [Vercel](https://vercel.com/) at [PlanEatRepeat.com](https://planeatrepeat.com/)

### Deployments and database migrations

- Vercel Preview deployments build the web app but have no database access and
  never run database migrations. Their `DATABASE_URL` is a non-routable
  sentinel, and `MIGRATION_DATABASE_URL` is not configured for Preview.
- Vercel Production builds the app first, then runs `prisma migrate deploy`
  through `MIGRATION_DATABASE_URL`. A failed build or migration prevents the
  new deployment from being published.
- `MIGRATION_DATABASE_URL` is configured only for Vercel Production and should
  use a Supabase direct connection, or the session-mode pooler when a direct
  connection is unavailable. Do not use the transaction-mode pooler for
  migrations.
- Production migrations must be backward-compatible with the currently
  deployed application. Prefer additive changes; backfill and deploy compatible
  application code before later removing or constraining old fields.
- Never edit, rename, or delete a migration after it has reached a shared or
  production database. Verify a current Supabase backup before any destructive
  migration.

## Technology

The project was Bootstrapped with [create-t3-app](https://create.t3.gg/).

- [React](https://react.dev/)
- [Next.js](https://nextjs.org)
- [Prisma](https://prisma.io)
- [Tailwind CSS](https://tailwindcss.com)
- [tRPC](https://trpc.io)
- [shadcn/ui](https://ui.shadcn.com/)
- [Vercel](https://vercel.com/)
- [Supabase](https://supabase.com/)
- [Clerk](https://clerk.com/)

## Local Setup

### Install

```bash
pnpm install
cp .env.example .env
cp apps/web/.env.example apps/web/.env
```

Fill in the web app's keys in `apps/web/.env`. Start it with `pnpm dev:web`
and open `http://localhost:9000`. `pnpm dev` uses the same port.

### Database

Start Postgres:

```bash
docker compose -f database-docker.yml up -d
```

Initialize/seed local DB:

```bash
pnpm db:reset
```

Reset everything (destructive local reset):

```bash
pnpm db:fix
```

## Testing the Mobile App on Your Phone

The easiest way to test the mobile app is with [Expo Go](https://expo.dev/go) on an Android phone, with the phone and your Mac on the same Wi-Fi network.

### One-time setup

1. Install Expo Go from the Play Store on the phone.
2. Set up the mobile env file:

```bash
cp apps/mobile/.env.example apps/mobile/.env
```

Fill in `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` (same Clerk dev instance as the web app). Leave `EXPO_PUBLIC_API_URL` commented out — the app infers your Mac's IP from the Metro connection.

### Every time

1. Start the database and web API on the Mac (see Local Setup above for first-time DB seeding):

```bash
docker compose -f database-docker.yml up -d
pnpm dev:web
```

2. Start the mobile dev server in another terminal:

```bash
pnpm dev:mobile
```

3. Open Expo Go on the phone and scan the QR code from the terminal.
4. When the app loads, tap **local login** to sign in as aslakhol@gmail.com. This uses a dev-only bypass endpoint that only exists when the web server runs in development mode on a local network — no OAuth dance needed.

You should land on the Weekly Plan with the seeded dinners available. Changes you make in `apps/mobile` hot-reload on the phone.

### Gotchas

- The mobile app expects the web API at `http://<your-mac-ip>:9000`. The web server fails if that port is occupied. To use another port, run `pnpm dev:web -- --port <port>`, update `NEXT_PUBLIC_APP_URL` in `apps/web/.env`, and set `EXPO_PUBLIC_API_URL` in `apps/mobile/.env` to `http://<your-mac-ip>:<port>`. Find your IP with `ipconfig getifaddr en0`, then restart the mobile dev server.
- **macOS firewall**: accept the "allow incoming connections" prompt for Node the first time, or the phone can't reach Metro or the API.
- **"local login" fails with 403/404**: the web server is not in dev mode, or the phone isn't hitting it over the local network. Check that opening `http://<your-mac-ip>:9000` in the phone's browser shows the web app.

## Commands

```bash
# run
pnpm dev:web              # web
pnpm dev:mobile           # mobile (QR code, for Expo Go on a physical phone)
pnpm dev:mobile:android   # mobile (Android emulator/device via adb)
pnpm dev                  # web
pnpm dev:all              # web + mobile

# quality/build
pnpm lint
pnpm build

# database
pnpm db:migrate
pnpm db:studio
pnpm db:reset
pnpm db:fix           # destructive local reset

# screenshots
pnpm capture         # web + mobile + side-by-side
pnpm capture:web     # web + side-by-side (requires capture/mobile/*.png)
pnpm capture:mobile  # mobile + side-by-side (requires capture/web/*.png)
```

## Capture Screenshots

Use these commands to capture screenshots and compose side-by-side images.

### Prerequisites

- `pnpm dev:web` is running on `http://localhost:9000`
- `pnpm dev:mobile:android` is running on `http://localhost:8081`
- Mobile app is logged in (tap `local login` once after startup)
- `adb` and ImageMagick (`magick`) are installed
- Playwright Chromium is installed once:

```bash
pnpm --filter @planeatrepeat/web exec playwright install chromium
```

### Run

```bash
pnpm capture         # full flow
pnpm capture:web     # web only + side-by-side refresh
pnpm capture:mobile  # mobile only + side-by-side refresh
```

### What It Does

1. `pnpm capture`: verifies web and mobile dev servers, captures both platforms, then creates side-by-side images.
2. `pnpm capture:web`: verifies web dev server, captures web, then re-creates side-by-side images using existing mobile screenshots.
3. `pnpm capture:mobile`: verifies web and mobile dev servers, captures mobile, then re-creates side-by-side images using existing web screenshots.

### Outputs

- `capture/web/plan.png`
- `capture/web/dinners.png`
- `capture/mobile/plan.png`
- `capture/mobile/dinners.png`
- `capture/side-by-side/plan.png`
- `capture/side-by-side/dinners.png`
