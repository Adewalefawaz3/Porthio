# Porthio

Campus group chat and event tickets that work in any browser. No phone number, no SIM, no app install.

- **Groups:** the person who creates a group is its admin. People join with a link or a 6-letter code. The admin chooses **Let them in** (automatic) or **Ask me first** (approve each request). Chat, announcements, polls, voice notes, files and a weekly schedule.
- **Events:** create an event page, add free or paid tickets, share the link. Buyers get a QR ticket. You and your helpers scan it at the door.
- **Sign in:** Google, or email + password. No email codes.
- **Shared computer mode:** a tick box at sign-in. The session is wiped when the tab closes, after 20 idle minutes or after 4 hours.

Stack: React + Vite (static site) · Supabase (database, login, files, live updates) · Paystack (paid tickets, optional) · hosted free on Cloudflare Pages.

---

## Setup guide (about 30 minutes, all free)

You need three free accounts: **GitHub**, **Supabase** and **Cloudflare**. Paystack is only needed later, for paid tickets.

### Step 1. Put the code on GitHub

1. Go to github.com → **New repository** → name it `porthio` → **Public** or **Private** → leave "Add a README" **unticked** → **Create repository**.
2. On the empty repo page click **uploading an existing file**.
3. Unzip `porthio.zip` on your computer. Open the `porthio` folder, select **everything inside it** (including the `public`, `src` and `supabase` folders) and drag it into the GitHub page.
4. Click **Commit changes**.

> Do not upload a `.env` file or anything with a secret key in it. Nothing in this zip contains secrets.

### Step 2. Create the database (Supabase)

1. Go to supabase.com → **New project**. Name: `porthio`. Region: **West EU (London)** (closest to Nigeria). Save the database password somewhere safe (you won't need it for this guide).
2. When the project is ready, open **SQL Editor** → **New query**.
3. Open `supabase/schema.sql` from the zip, copy **all** of it, paste it in and click **Run**. You should see "Success. No rows returned".
   Run it only once, on a new project. It creates every table, security rule, function and file bucket.
   Then run each file in `supabase/migrations/` the same way, oldest first. They add later features (official event chats, promoter links).
4. Open **Project Settings → API** (or **Connect**). Copy:
   - **Project URL**, e.g. `https://abcd1234.supabase.co`
   - **anon / publishable key** (the long public one, **not** the service_role / secret key)

### Step 3. Put the site online (Cloudflare Pages)

1. Go to dash.cloudflare.com → **Workers & Pages** → **Create** → **Pages** tab → **Connect to Git**. Choose GitHub and pick the `porthio` repo.
   (If you only see "Create Worker", look for the small link **"Looking to deploy Pages? Get started"**.)
2. Build settings:
   - Framework preset: **None** (or Vite)
   - Build command: `npm run build`
   - Build output directory: `dist`
3. **Environment variables** (add these four):

   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | your Project URL from step 2 |
   | `VITE_SUPABASE_ANON_KEY` | your anon / publishable key |
   | `VITE_GOOGLE_ENABLED` | `false` (change to `true` after step 5) |
   | `VITE_PAYMENTS_ENABLED` | `false` (change to `true` after step 7) |

4. **Save and Deploy**. After a minute or two you get a link like `https://porthio.pages.dev`. That's your site.

Every time you change a file on GitHub, Cloudflare rebuilds the site automatically. Your users, chats and tickets live in Supabase, so they are never lost when you update the code.

After changing an environment variable, go to **Deployments → ⋯ → Retry deployment** so the site picks it up.

### Step 4. Tell Supabase your site address

In Supabase → **Authentication → URL Configuration**:

- **Site URL:** `https://porthio.pages.dev` (your real link)
- **Redirect URLs:** add `https://porthio.pages.dev/**` and `http://localhost:5173/**`

Then **Authentication → Sign In / Providers → Email**:

- Keep **Email** enabled.
- Turn **Confirm email** **OFF** for now, so people can sign up and go straight in. (When you want email verification at signup later, turn it back on. Nothing in the code needs to change.)

### Step 5. Google sign-in (optional, about 10 minutes)

1. Turn on 2-step verification for your Google account first (Google Cloud blocks access without it). Then go to console.cloud.google.com → create a project → **APIs & Services → OAuth consent screen** → External → fill in app name "Porthio" and your email → save.
2. **Credentials → Create credentials → OAuth client ID** → Web application.
   - Authorized JavaScript origins: `https://porthio.com`
   - Authorized redirect URIs: `https://YOUR-PROJECT.supabase.co/auth/v1/callback` (Supabase shows this exact URL on its Google provider page)
3. Copy the Client ID and Client secret into Supabase → **Authentication → Providers → Google** → enable → save.
4. That's it: the app checks Supabase and shows the Google button by itself once Google is enabled.

On shared computers the Google button is hidden on purpose, so nobody's Google account stays signed in on a café PC.

### Step 6. Make yourself the platform admin

Sign up on your site first. Then in Supabase **SQL Editor** run (with your email):

```sql
insert into public.platform_admins (user_id)
select id from auth.users where email = 'you@example.com';
```

You'll now see **Admin: reports** on the **Me** page, where you can review reports and remove bad messages, groups or events.

### Step 7. Paid tickets with Paystack (when you're ready)

Free tickets work without this step. Start in **test mode** and only switch to live keys after a test purchase works end to end.

1. Create a Paystack account → **Settings → API Keys & Webhooks**. Copy the **Test Secret Key** (`sk_test_...`). Keep it private. Never put it in GitHub, the site, or a chat.
2. In Supabase → **Edge Functions** → **Secrets** (or **Project Settings → Edge Functions**) add:
   - `PAYSTACK_SECRET_KEY` = your secret key
   - `SITE_URL` = `https://porthio.pages.dev`
3. Create the three functions. For each one: **Edge Functions → Deploy a new function → Via Editor**, use the exact name, paste the code from the matching file, and **turn off "Verify JWT"** (each function checks the caller itself):
   - `create-checkout` → `supabase/functions/create-checkout/index.ts`
   - `verify-payment` → `supabase/functions/verify-payment/index.ts`
   - `paystack-webhook` → `supabase/functions/paystack-webhook/index.ts`

   If you use the Supabase CLI instead: `supabase functions deploy --no-verify-jwt` from the project folder.
4. In Paystack, set **Webhook URL** to `https://YOUR-PROJECT.supabase.co/functions/v1/paystack-webhook`
5. In Cloudflare set `VITE_PAYMENTS_ENABLED` to `true` and redeploy.
6. Test: create an event with a ₦100 ticket, publish it, buy it with Paystack's test card. You should land on "You're in!" and see the QR ticket in **My tickets**.
7. When it works, replace the secret with your **Live** secret key and update the webhook in Paystack's live settings.

How the money works: the buyer pays the ticket price. Porthio records a 5% platform fee on each paid ticket (shown on the organizer's **Sales** panel). Paystack's own charges are separate. Paying organizers out is done by you from your Paystack balance for now.

---

## How it fits together

```
Browser (Cloudflare Pages, static)  ──►  Supabase
   React app                              ├─ Auth (Google, email+password)
                                          ├─ Postgres + Row Level Security (every table)
                                          ├─ Realtime (new messages, polls, join requests)
                                          ├─ Storage: group-files (private), event-posters (public)
                                          └─ Edge Functions ──► Paystack (paid tickets only)
```

Security in short:

- Every table has row-level security. People only ever see groups they belong to.
- The website can't write to tables directly, apart from a few safe columns. Everything else goes through database functions that check who you are and what you're allowed to do (admin, member, organizer, helper).
- Tickets are only created by the database after Paystack confirms the exact amount was paid. Paying twice, refreshing, or a slow webhook can't create two tickets.
- Rate limits stop message floods, spam join requests and mass reports.
- Group files are private and served through short-lived links.

## Working on it locally (optional)

```bash
npm install
cp .env.example .env      # fill in your Supabase URL and anon key
npm run dev               # http://localhost:5173
npm run build             # production build in dist/
```

## Folder map

```
supabase/schema.sql          the whole database in one file
supabase/functions/          Paystack edge functions
src/pages/                   screens (Chats, Group, Events, Tickets, Me, Admin...)
src/components/group/        chat, polls, files, schedule, group info
src/lib/                     Supabase client, login, helpers
public/                      icons, app manifest, offline support, security headers
wrangler.jsonc               Cloudflare hosting settings (page routing)
```

## Voice chat

Group voice chat works in the browser, with no phone number and no extra service to pay for. It is best for up to about 8 people.
On some mobile networks a call can't connect without a "TURN" relay server. If that happens a lot, get one (for example from Metered or Twilio) and add
`VITE_TURN_URL`, `VITE_TURN_USER` and `VITE_TURN_PASS` to `.env.production`, then redeploy.

## Later

- Native app: the same Supabase backend works for a React Native / Expo app. The website is already installable ("Install Porthio app" on the Me page).
- Turn on email confirmation at signup when you're ready (step 4).
