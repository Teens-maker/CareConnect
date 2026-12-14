# CareConnect

**Private family care coordination: shared schedules, clear ownership of tasks, and handoff notes, without the WhatsApp chaos.**

## Problem
Families caring for ageing relatives or dependants rely on scattered WhatsApp threads, sticky notes and verbal check-ins. Important updates (missed medicine, clinic notes, who is driving on Wednesday) get buried, causing burnout and gaps in care.

## What it does today
- **Care circles:** invite-only family spaces with roles: Coordinator, Helper (stored as `MEMBER`) and View only (`VIEWER`).
- **Clear task ownership:** a task is *asked* of someone, then *accepted*, then *done*. People can decline with a reason, take open tasks ("I'll take it"), hand them on, and undo. Being asked never counts as accepting.
- **Today:** one main next action (an answer you owe, someone you're waiting on, or your overdue task), overdue tasks, today's schedule, who is doing what this week and tasks nobody has yet.
- **Task detail:** progress (Asked, Accepted, Done), location with Open in Maps, instructions, and a history of every change and note.
- **Plan:** a week view that flags days with tasks nobody has accepted.
- **Circle:** the person's preferences and what they agreed to share, phone invites by WhatsApp or SMS with single-use codes that expire in 48 hours, role changes, removing access, and emergency contacts with "last checked" dates.
- **Their own view:** a large-print screen for the person being cared for, in English or isiXhosa, with "I've taken it", call family and "I need help".
- **Care log:** handoff notes with how the person is doing.
- **Repeating tasks:** every day or on chosen days, worked out in the circle's time zone. Change one repeat or this-and-later; stop repeating. A helper can accept every repeat at once.
- **Medicine reminders:** pending, sent, seen and reported (given or not given) are separate states; "seen" never counts as given, and the app gives no dosing advice.
- **Reminders and deadlines:** a background worker reminds the person who has a task when it's due, alerts coordinators if it's still open an hour later, and returns asked tasks to "nobody yet" when their answer-by time passes. Each is sent once, even across restarts.
- **Appointments and lifts:** clinic or doctor, what to bring, and a linked lift task with its own driver. "No lift arranged yet" shows until a driver accepts.
- **Shopping list:** shared, with quantity, note or budget, "I'll buy it" and who bought what.
- **Documents:** PDFs and photos up to 10 MB, encrypted at rest (AES-256-GCM), with who-can-see chosen before upload and version history. File types are checked from the file's contents.
- **Activity feed, comments, corrections:** every change with who and when; comments on tasks; corrections are added, never overwrite.
- **Your account:** notification choices, quiet hours (urgent help always comes through), download my data, get help privately.
- **Sharing basis:** how the coordinator has permission to share is recorded, with a history of every change.
- **Offline and live:** changes made with no signal wait on the phone ("not yet synced") and send later, safely, with idempotency keys; an open app refreshes within a couple of seconds of someone else's change.

## Tech stack
- **Mobile:** React Native with Expo and Expo Router, TypeScript, Plus Jakarta Sans, Ionicons
- **API:** Node.js, Express 5, TypeScript
- **Database:** PostgreSQL through Prisma
- **Auth:** email and password, JWT stored in the phone's secure storage. Password reset by emailed code, change password, sign out everywhere, delete account
- **Notifications:** Expo push (needs a development or store build; Expo Go can't receive them)
- **Hosting:** Render blueprint in `render.yaml` (API on Render, database on Neon). Set `DOCUMENTS_KEY` once and never change it: stored documents can't be opened without it
- **Email and errors:** Resend for reset codes, Sentry for crash reports (both optional in development)

## Run it locally

### API
You need a PostgreSQL database. The quickest is a free hosted one (Neon or Render): copy its connection string. Or install Postgres locally.

```bash
cd backend
npm install
cp .env.example .env          # set DATABASE_URL; JWT_SECRET can stay empty in development
npx prisma migrate dev        # creates the tables
npm run dev                   # http://localhost:8000/health
```

In development, password reset codes are printed in this terminal instead of emailed.

### Mobile
```bash
cd mobile
npm install --legacy-peer-deps
cp .env.example .env          # set EXPO_PUBLIC_API_URL to your computer's Wi-Fi IP
npx expo start --go -c
```

Everything except push notifications works in Expo Go. For push, make a development build (below).

### Checks
```bash
cd backend && npm run typecheck
cd backend && npm test        # needs a separate database whose name contains "test"; it empties every table
cd mobile && npm run typecheck
```

`npm test` runs against `TEST_DATABASE_URL` if set, otherwise `DATABASE_URL`, and refuses to run unless the database name contains `test`. The same checks run on GitHub for every push and pull request (`.github/workflows/ci.yml`).

## Test it as a whole family

You can be several people at once to try asking, accepting and declining tasks.

1. Sign up in the app and create a circle.
2. Add a pretend family to it:
   ```bash
   cd backend
   npm run demo -- you@example.com
   ```
   This adds Thandi and Sipho (helpers) and Lerato (view only), plus a task Thandi asked you to do, one you asked Thandi to do and one nobody has. Run it again to reset them, or add `--remove` to take them out.
3. Open the app in a browser too: in the `npx expo start` terminal press `w`. Open a private (incognito) window at the same address and sign in as `thandi.demo@careconnect.test`, password `careconnect123`. Each window is a different person.
4. Accept, decline or take tasks in one window and pull down to refresh the other.

To test a real invite: on the Circle tab, tap **Copy** next to the family code (or **Invite** for a single-use code), then in the private window create a new account and choose **I have an invite code**.

## Put it online

### API on Render
1. Push this repo to GitHub.
2. On render.com: **New > Blueprint**, pick the repo. It reads `render.yaml` and creates the database and the API, with a generated `JWT_SECRET`.
3. In the API's **Environment** tab, set `RESEND_API_KEY` and `EMAIL_FROM` (needed for password reset in production) and, optionally, `SENTRY_DSN`.
4. Each deploy runs the database migrations before starting. Check `https://<your-service>.onrender.com/health`.

### App builds with EAS
```bash
npm install -g eas-cli
cd mobile
eas login
eas init                       # links the project and adds its projectId to app.json (push needs it)
eas build -p android --profile preview      # installable APK for testers
eas build -p android --profile production   # Play Store bundle
eas build -p ios --profile production       # needs an Apple Developer account
```

Set the API address for each build profile in `mobile/eas.json`. Before the first store build, confirm the app ID in `app.json` (`com.infinitycybertech.careconnect`): it can't be changed once the app is published.

## Repository structure
```text
careconnect/
├── backend/    # Express API, Prisma schema and migrations, test/ (API tests)
├── mobile/     # Expo app: src/app (screens), src/components, src/lib
└── docs/       # Product and MVP notes
```
