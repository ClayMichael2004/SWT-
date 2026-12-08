# Zero-Card $0/Month Cloud Sync Deployment Guide (SWT)

This guide deploys full cloud sync for **SWT** (users, subscriptions, warranties, receipt uploads, and push token sync) at **$0/month with no credit card required**, using:

1. **Neon** — Managed PostgreSQL 16 (1 GB free, never auto-deletes)
2. **Backblaze B2** — S3-compatible receipt & PDF storage (10 GB free, no credit card)
3. **Render** — Go API Docker hosting with automatic HTTPS (750 hrs/month free, no credit card)
4. **cron-job.org** (or **UptimeRobot**) — Keeps the free Render API awake so mobile sync never hits a 50s cold-start timeout
5. **EAS Build** — Builds your Android `.apk` / `.aab` with `EXPO_PUBLIC_API_URL` baked in

---

## Step 1: Create Free PostgreSQL 16 Database on Neon

1. Sign up at [https://neon.tech](https://neon.tech) (no credit card required).
2. Click **Create Project** -> pick **PostgreSQL 16** and the region closest to your users -> name it `swt-prod`.
3. Copy your **Connection String** (make sure **Pooled connection** is optional or direct connection is fine, and it ends with `?sslmode=require`), for example:
   ```text
   postgresql://neondb_owner:PASSWORD@ep-xxxx.us-east-2.aws.neon.tech/neondb?sslmode=require
   ```
4. Apply both database migrations **in order**:
   - Open **SQL Editor** inside the Neon Console (or run `psql "$DATABASE_URL"` from your terminal).
   - First paste and run the entire contents of [`db/migrations/000001_init_schema.up.sql`](./db/migrations/000001_init_schema.up.sql).
   - Second paste and run the entire contents of [`db/migrations/000002_full_sync_and_notifications.up.sql`](./db/migrations/000002_full_sync_and_notifications.up.sql).
5. Quick check in Neon SQL Editor: run `SELECT tablename FROM pg_tables WHERE schemaname = 'public';` — you should see:
   `users`, `refresh_tokens`, `subscriptions`, `warranties`, `dispatched_notifications`, `user_push_tokens`.

---

## Step 2: Create Free Receipt Storage on Backblaze B2 (10 GB, No Card)

1. Sign up at [https://www.backblaze.com/cloud-storage](https://www.backblaze.com/cloud-storage) (no credit card required for the 10 GB free tier).
2. In the B2 dashboard, go to **Buckets -> Create a Bucket**:
   - **Bucket Unique Name:** e.g. `swt-receipts-vault-yourname`
   - **Files in Bucket are:** `Private` (presigned URLs work cleanly for uploads; use `Public` + custom URL only if you want direct unauthenticated image URLs)
   - **Default Encryption:** Enable
3. Look at the **Endpoint** shown on your new bucket card — e.g.:
   - `s3.us-west-004.backblazeb2.com` -> your **`STORAGE_REGION`** is `us-west-004` and **`STORAGE_ENDPOINT`** is `https://s3.us-west-004.backblazeb2.com`.
4. Add a **CORS Rule** so mobile uploads succeed with `Content-Type`:
   - On the bucket row, click **Bucket Settings -> CORS Rules**, switch to custom rules (or S3 API CORS via CLI) and allow `s3_put` & `s3_get` from `*` with `content-type` and `x-amz-*` allowed headers. (In Backblaze's UI, selecting **"Share everything in this bucket with every origin"** works for B2 + S3 APIs.)
5. Create a scoped API key under **Application Keys -> Add a New Application Key**:
   - **Name of Key:** `swt-api-prod`
   - **Allow access to Bucket(s):** select ONLY your new bucket
   - **Type of Access:** `Read and Write`
6. Save the generated key immediately and map the values:
   - `STORAGE_BUCKET` = your bucket name (`swt-receipts-vault-yourname`)
   - `STORAGE_REGION` = region from endpoint (e.g. `us-west-004`)
   - `STORAGE_ENDPOINT` = `https://s3.<your-region>.backblazeb2.com`
   - `STORAGE_ACCESS_KEY` = Backblaze **`keyID`**
   - `STORAGE_SECRET_KEY` = Backblaze **`applicationKey`**
   - `STORAGE_PUBLIC_URL` = *(leave blank unless you attach a public CDN/domain)*

---

## Step 3: Deploy the Go API Container on Render Free

1. Push this repository to GitHub (make sure no `.env` file is committed — `.gitignore` already excludes `.env`, `bin/`, and `*.zip`).
2. Sign up at [https://render.com](https://render.com) with GitHub (no credit card required).
3. Go to **New + -> Blueprint** -> select your repository. Render automatically detects [`render.yaml`](./render.yaml) (`plan: free`, Docker build via [`Dockerfile`](./Dockerfile), `/healthz` check, and auto-generated `JWT_SECRET`).
4. When prompted for the `sync: false` environment variables, paste:
   - `DATABASE_URL`: your Neon connection string from Step 1
   - `STORAGE_BUCKET`: from Step 2
   - `STORAGE_REGION`: from Step 2
   - `STORAGE_ENDPOINT`: from Step 2
   - `STORAGE_ACCESS_KEY`: your Backblaze `keyID`
   - `STORAGE_SECRET_KEY`: your Backblaze `applicationKey`
   - `STORAGE_PUBLIC_URL`: leave empty (or enter your CDN base URL if configured)
5. Click **Apply** and wait ~2 minutes for the Docker image to build and deploy.
6. Verify your live API URL (e.g. `https://swt-api.onrender.com/healthz`) returns:
   ```json
   {"status":"healthy","timestamp":"...","version":"1.0.0"}
   ```

---

## Step 4: Keep the Free Render Service Awake (Prevent 50s Cold Starts)

Render's free plan sleeps after 15 minutes of inactivity. Since SWT checks cloud reachability quickly in the background, keep `swt-api` warm with a free HTTP monitor:

1. Create a free account on [https://cron-job.org](https://cron-job.org) or [https://uptimerobot.com](https://uptimerobot.com) (no credit card required).
2. Add a recurring **GET** request every **10 minutes** to:
   ```text
   https://<your-render-service>.onrender.com/healthz
   ```
   *(Render's free tier includes 750 hours/month, which covers 1 service running 24/7 for an entire 31-day month = 744 hours.)*

---

## Step 5: Build the Mobile App With Cloud Sync Enabled

> **Important:** EAS Cloud builds run on Expo's servers, so terminal shell variables like `EXPO_PUBLIC_API_URL=... npm run build:apk` are **not** uploaded automatically. Always set `EXPO_PUBLIC_API_URL` in [`mobile/eas.json`](./mobile/eas.json) (`build.preview.env` / `build.production.env`) or via `npx eas env:create`.

Once `EXPO_PUBLIC_API_URL` is set in [`mobile/eas.json`](./mobile/eas.json) (e.g. `https://swt-api-34g9.onrender.com`), build cleanly:

```bash
cd mobile

# Option A: Build a downloadable Android APK (Preview / Direct install)
npm run build:apk

# Option B: Build Google Play App Bundle (.aab)
npm run build:apk:prod
```

### Verify End-to-End Cloud Sync
1. Install the built APK on your Android phone and create an account or sign in.
2. Add a subscription and a warranty with a scanned receipt image.
3. Pull down to refresh on the Home screen (or tap **Settings -> Account & Backup -> Cloud Sync**): it should report **Synced to cloud**.
4. Confirm in Neon SQL Editor:
   ```sql
   SELECT email, created_at FROM users;
   SELECT name, amount, billing_cycle, reminder_time FROM subscriptions;
   SELECT item_name, price, expiry_date, receipt_url FROM warranties;
   ```
5. Confirm in Backblaze B2 Bucket -> **Browse Files** that `receipts/<user-uuid>/<file>` appears.

---

## Troubleshooting

| Symptom | Likely Cause | Fix |
| :--- | :--- | :--- |
| Render deploy logs `FATAL: DATABASE_URL ...` or TLS error | Missing `DATABASE_URL` or missing `?sslmode=require` | Verify Neon URL includes `?sslmode=require` in Render Environment |
| Warranty sync works without image, receipt missing in B2 | `STORAGE_*` keys missing or CORS rejected `PUT` | Verify all 5 `STORAGE_*` env vars match Backblaze key + B2 CORS allows `PUT` & `Content-Type` |
| **Cloud Sync** says `Saved on this device` after idle period | Render free container went to sleep | Confirm Step 4 (`cron-job.org` pinging `/healthz` every 10 min) and check `https://<service>.onrender.com/healthz` |
| App never calls remote server after install | Built without `EXPO_PUBLIC_API_URL` | Rebuild with `EXPO_PUBLIC_API_URL=https://...` |
