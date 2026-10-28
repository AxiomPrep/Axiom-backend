# Axiom API on Supabase Edge Functions

All Next.js `/api/*` routes run in **one** function named `api`. This is the live backend (Render is not used).

## Deploy

```bash
cd backend
npm run sync:edge-api
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase secrets set --env-file .env.local
npx supabase functions deploy api --no-verify-jwt
```

Function URL:

`https://afkjjeskssmtnzvmnkoe.supabase.co/functions/v1/api/...`

Example: `https://afkjjeskssmtnzvmnkoe.supabase.co/functions/v1/api/plans`

## Frontend

Set both of these to the functions origin **without** `/api`:

```
API_ORIGIN=https://YOUR_PROJECT_REF.supabase.co/functions/v1
NEXT_PUBLIC_API_ORIGIN=https://YOUR_PROJECT_REF.supabase.co/functions/v1
```

The app already calls `/api/checkout`, so the live URL becomes:

`https://YOUR_PROJECT_REF.supabase.co/functions/v1/api/checkout`

## Razorpay webhook

Live webhook URL:

`https://YOUR_PROJECT_REF.supabase.co/functions/v1/api/webhooks/razorpay`

Events: `payment.captured`, `order.paid`

Secret must match `RAZORPAY_WEBHOOK_SECRET`.

## Cron (same paths as Render)

Call with `Authorization: Bearer CRON_SECRET`:

- `/api/cron/repair`
- `/api/cron/expire-access`
- `/api/cron/consistency-rewards`
- `/api/cron/rag-index`

Use GitHub Actions or any uptime cron. Supabase free does not replace these by itself.

## Secrets (copy from Render)

Same names as `backend/.env.example`, especially:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET`
- `CRON_SECRET`
- `FRONTEND_ORIGIN` / `FRONTEND_ORIGINS` / `NEXT_PUBLIC_APP_URL`
- `ANTHROPIC_API_KEY` (notes search)
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_IDS`
