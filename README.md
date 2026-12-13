# QWait — QR Queue Automation & ML Wait-Time Estimator

A Next.js + Supabase web and PWA application for clinic and service-counter queue management. Patients scan a clinic QR poster, verify proximity with GPS geofencing, check in to a live queue, and see **ML-predicted wait-time confidence ranges** instead of static averages.

---

## Key Features

### 1. ML-Based Wait-Time Prediction (`/analytics`, `/api/wait-prediction`)
Replaces naive `people ahead × average time` with a **Ridge-regularized linear regression model** ([src/lib/waitTimeModel.ts](src/lib/waitTimeModel.ts)) trained on historical consultation durations (plus completed `check_in → check_out` durations extracted from Supabase `queue_events`):
- **Features:** Doctor (`speedFactor`), Visit Type (`follow_up`, `lab_work`, `routine`, `new_patient`, `urgent`), Time of Day (cyclical $\sin/\cos$ + morning peak / evening rush), Day of Week (cyclical $\sin/\cos$ + Monday / weekend indicators), and Queue Depth.
- **Queue Rollout & Confidence Range:** Rolls forward consultation durations slot-by-slot as the queue advances and computes an **85% confidence range** (e.g., `21–31 min`) using empirical holdout residual standard deviation.
- **Published Accuracy Benchmark (80/20 time-ordered split across 360 consultations):**
  - **ML Ridge Model:** `3.04 min` MAE · `3.95 min` RMSE · `80%` within ±5 min · `82.9%` interval coverage
  - **Naive Baseline (`people × avg`):** `9.13 min` MAE · `13.23 min` RMSE · `42.9%` within ±5 min
  - **Improvement:** **`66.7%` lower MAE** and **`70.1%` lower RMSE**

### 2. QR Check-In & GPS Geofencing (`/scan`, `/location/[id]`, `/location/[id]/qr`)
- Camera QR scanner powered by `jsQR` (with manual clinic ID / URL fallback).
- Printable clinic QR posters at `/location/[id]/qr`.
- Haversine distance + accuracy-aware geofence verification (`classifyFix` in [src/lib/geofence.ts](src/lib/geofence.ts)), with QR-only fallback when device GPS is unavailable.

### 3. Interactive Clinic Directory & Venue Registration (`/`, `/venue/register`)
- Live clinic directory sorted by GPS proximity, shortest predicted wait, or name, paired with an interactive Leaflet map ([src/components/VenueMap.tsx](src/components/VenueMap.tsx)).
- Venue registration with address geocoding, GPS acquisition, and an interactive draggable pin + geofence circle picker ([src/components/VenuePickerMap.tsx](src/components/VenuePickerMap.tsx)), persisted via `POST /api/venues`.

### 4. Real-Time Patient Tracker & Staff Portal (`/my-queue`, `/doctor`, `/admin/[locationId]`)
- Patients see live queue position, predicted wait range, distance to clinic, browser notifications when next in line, and one-tap check-out or cancellation.
- Staff portal for calling/completing the next ticket in line.
- Supports both **Supabase Mode** (persistent Postgres + Realtime) and **Demo Mode** (local storage + on-screen OTP when Supabase env vars are not configured).

---

## Tech Stack

- **Framework:** Next.js 14 (App Router), React 18, TypeScript
- **Database & Auth:** Supabase (`@supabase/supabase-js`)
- **Maps & QR:** Leaflet / OpenStreetMap, `jsQR`, `qrcode.react`
- **Icons & PWA:** `lucide-react`, Web App Manifest + Service Worker (`public/manifest.json`, `public/sw.js`)

---

## Getting Started

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.local.example` to `.env.local`:
```bash
cp .env.local.example .env.local
```

Set your Supabase credentials in `.env.local` (leave unset to run in Demo Mode):
```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-or-publishable-key
# Or: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SERVICE_ROLE_KEY=your-service-role-or-secret-key
```

### 3. Initialize Supabase Database
In your Supabase **SQL Editor**, run:
1. [supabase_schema.sql](supabase_schema.sql) — creates `profiles`, `locations`, `queue_events`, `location_estimates`, triggers, `my_queue_position`, and sample clinics.
2. [supabase_realtime.sql](supabase_realtime.sql) — enables Supabase Realtime broadcasts on `location_estimates`.

### 4. Run Locally
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

To build and verify for production:
```bash
npx tsc --noEmit && npm run build
```

---

## Deploying on Vercel

1. Import the repository into Vercel.
2. Add the environment variables under **Project Settings → Environment Variables**:
   - `NEXT_PUBLIC_SUPABASE_URL` (**Config**)
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (**Config**)
   - `SUPABASE_SERVICE_ROLE_KEY` (**Sensitive**)
3. Deploy (or **Redeploy** after modifying `NEXT_PUBLIC_*` variables so they are compiled into the client bundle).

---

## Live Staff Access

In Supabase mode, the staff portal (`/doctor` → `/admin/[locationId]`) checks `app_metadata.clinic_ids` on the signed-in user:
- A Supabase administrator sets `clinic_ids` in the staff user's **`app_metadata`** to an array of location UUIDs.
- `/api/staff-queue` verifies that the requested `clinic` UUID is in `app_metadata.clinic_ids` before listing waiting tickets or completing a consultation.
- In Demo Mode (`!isSupabaseConfigured`), `/doctor` uses the local demo passcode (`7788`) and sample patient queue.
