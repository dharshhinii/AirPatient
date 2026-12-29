# AirPatient XR — Stage-by-Stage Build Guide

A plain-English reference explaining **what we are building**, **how it works**, and **why each stage exists** across the entire AirPatient XR project.

> **Mandatory Boundary:** AirPatient XR is an **educational simulation tool only** for MBBS training. It uses **100% fictional clinical cases** with **zero real patient data (PHI)**.

---

## High-Level Architecture

```mermaid
flowchart LR
  subgraph Client["Student / Faculty Browser (Next.js + R3F)"]
    UI["Dashboards & Case UI"]
    XR["3D / AR / VR Avatar + AudioWorklet"]
  end

  subgraph Server["Trusted Server (FastAPI Python 3.13)"]
    API["Auth, Clinical State & Grading APIs"]
    WS["WebSocket Proxy"]
  end

  subgraph AI["Google Gemini"]
    Live["Gemini Live 1 (Voice & Text)"]
    Judge["Assessment Judge LLM"]
  end

  subgraph DB["Supabase"]
    Pub["Read-Only Tables (RLS)"]
    Sec["case_version_secrets (Server Only)"]
    Store["Storage (Public .glb / Private .mp3)"]
  end

  UI -->|HTTPS + JWT| API
  XR <-->|WSS Audio/Text| WS
  WS <-->|BidiGenerateContent| Live
  API --> Judge
  UI -.->|Read Only via sb_publishable_| Pub
  API -->|Writes via sb_secret_| Pub
  API -->|Scoped Reads| Sec
  API -->|60s Signed URLs| Store
```

**Core idea:** The browser is treated as *untrusted*. It can only read safe data (never answer keys or rubrics) and sends all actions through FastAPI so transcripts, exam orders, diagnoses, and scores cannot be forged.

---

## Progress Snapshot

| Stage | Status | Summary |
| :--- | :--- | :--- |
| **Step 1** | ✅ Done | Monorepo scaffold, AirBrain UI shell, pinned Frontend & Backend deps, builds & tests green |
| **CI Setup** | ✅ Done | GitHub Actions workflow (`.github/workflows/ci.yml`) for Frontend & Backend checks |
| **GitHub Push** | ✅ Done | All commits pushed to `dharshhinii/AirPatient` (`main`, using `http.sslbackend=openssl`) |
| **Step 2** | ✅ Done | Migrations `001`–`003` applied on live Supabase DB & Storage buckets verified |
| **Step 3** | ✅ Done | 3 test accounts seeded & all 7 live security smoke tests passed (`pytest` + `ruff`) |
| **Step 4** | ✅ Done | Case 1 JSON (Abdominal Pain — Arjun Nair) authored & seeded on live Supabase DB |
| **Step 5** | ✅ Done | FastAPI JWKS auth, clinical state, exam/lab, submit & faculty override APIs built |
| **Step 6** | ✅ Done | WebSocket live proxy (`gemini-live-1` + fallback) & hybrid 6-criterion grader built |
| **Step 7–8** | ✅ MVP Built | Full Next.js 6-step UI + 3D/XR patient avatar, lip-sync, auscultation audio, & reports |
| **Steps 9–10** | 📋 Next | Cases 2–5, MPFB2 `.glb` Meshopt avatars, Faculty Case Builder, full AR/VR & `/evals` |

---

## Stage-by-Stage Breakdown

### Step 1: Scaffold the Monorepo & Lock Dependencies — `✅ Completed`
* **What we built:**
  * Root config: `.gitignore`, `.env.example`, `README.md`
  * `frontend/`: Next.js 15, React 19, TypeScript, Tailwind CSS v4, `@react-three/fiber` v9, `@react-three/drei` v10, `@react-three/xr` v6, `@react-three/uikit` v1, AirBrain-styled UI shell (`/`, `/login`, `/student`, `/faculty`).
  * `backend/`: Python 3.13 `.venv` via `uv`, FastAPI, Uvicorn, Pydantic v2, `google-genai` 3.12, PyJWT, HTTPX, Pytest, Ruff, `/health` endpoint and unit test.
  * `supabase/migrations/`, `supabase/seed/cases/`, `evals/` directories.
* **Why we did it:**
  * React 19 + R3F v9 + WebXR v6 + UIKit v1 are major versions that often clash if added late. Installing and building them together on Day 1 confirms everything works cleanly before writing feature code.
* **How we verified it:**
  * Backend: `pytest` (1/1 passed) and `ruff check` (clean).
  * Frontend: `tsc --noEmit` (clean) and `next build` (all routes compiled cleanly).

---

### CI/CD Pipeline Setup (GitHub Actions) — `✅ Completed`
* **What we built:**
  * `.github/workflows/ci.yml` running two jobs on every push/PR to `main`:
    1. **Frontend:** `npm ci` → `npm run typecheck` → `npm run build`
    2. **Backend:** `uv` venv → `ruff check` → `pytest`
  * Added `concurrency` (`cancel-in-progress: true`) so rapid commits cancel older runs instead of wasting minutes.
* **Why we did it:**
  * Catches broken builds, type errors, or failing tests automatically on GitHub every time code is pushed.
* **Later (CD):**
  * **Frontend** auto-deploys to **Vercel** (gives HTTPS URLs needed for Android AR testing).
  * **Backend** deploys via Docker to an **always-on WebSocket-safe host** (Fly.io or VPS—not sleeping free tiers).

---

### Step 2: Supabase Database, Security Rules & Storage — `✅ SQL Written`
* **What we built:**
  * [001_initial_schema.sql](file:///d:/AirBrain/AirPatient/supabase/migrations/001_initial_schema.sql) — all 10 normalized tables, state-machine & immutability triggers, atomic grading RPC (`complete_session_grading`), performance indexes, privilege revocations, and read-only RLS policies.
  * [002_storage_buckets.sql](file:///d:/AirBrain/AirPatient/supabase/migrations/002_storage_buckets.sql) — two Storage buckets:
    * **Public bucket (`avatars`):** Meshopt `.glb` 3D avatars (cached fast by browsers, non-secret).
    * **Private bucket (`clinical-assets`):** Heart/lung auscultation `.mp3` clips and lab scan images (zero client `SELECT` policy; served strictly via 60-second signed URLs from FastAPI).
  * [supabase/README.md](file:///d:/AirBrain/AirPatient/supabase/README.md) — exact order to execute the migrations.
* **Security fixes baked into `001_initial_schema.sql` (and why):**
  * **Public vs. Secret split:** `case_versions` (student-safe metadata) vs. `case_version_secrets` (persona, labs, vitals, rubric — `REVOKE ALL`, zero client RLS policies) so students can never peek at answer keys via `sb_publishable_`.
  * **Restored `clinical_cases_select` policy:** Students only see clinical cases that have an approved version; faculty see all. (Previously missing, which caused total lockout under RLS.)
  * **Closed `case_version_secrets` `INSERT/UPDATE/DELETE` bypass:** Trigger checks `new.case_version_id` on `INSERT` and `old.case_version_id` on `UPDATE`/`DELETE`, and forbids changing `case_version_id` so approved secrets can never be repointed to a draft.
  * **Full `case_versions` approval & immutability gate:** Blocks direct `INSERT` as approved/archived, enforces `pending_review -> approved`, requires a matching `case_version_secrets` row, blocks self-approval (`approved_by = created_by`), locks all metadata columns on `approved -> archived`, and blocks `DELETE` on approved/archived versions.
  * **`case_assignments` & session assignment triggers:** Enforces assigning only approved versions to real `student` profiles by real `faculty` profiles, and verifies `simulation_sessions.assignment_id` matches `(student_id, case_version_id)`.
  * **Complete `simulation_sessions` lock + restart-safe grading fields:** Adds `grading_status`, `grading_attempts`, `grading_error`; locks all student/submitted columns and prevents reverting `submitted -> active/abandoned` while still allowing the grading worker to advance `submitted -> graded`.
  * **Atomic grading RPC (`complete_session_grading`):** Inserts `assessment_reports` and flips `simulation_sessions.status = 'graded'` in one PostgreSQL transaction (`service_role` only) so crashes can never leave half-graded states.
  * **Flexible categories & append-only overrides:** Replaces hardcoded 5-category `CHECK` with `length(trim(category)) between 2 and 64` (unblocking Module 9 custom cases), keeps `assessment_criterion_overrides` append-only for full audit history, and leaves `session_events` free of unique constraints so students can replay audio/re-check vitals (deduplication happens in the scorer).
  * **Cached RLS & indexes:** Wraps both `(select auth.uid())` and `(select public.is_faculty())` in every policy and adds indexes on all hot foreign keys and the grading queue.
* **Your action to finish Step 2:**
  * Run `001_initial_schema.sql` then `002_storage_buckets.sql` in your Supabase SQL Editor.

---

### Step 3: Seed 3 Test Accounts & Run Security Smoke Tests — `✅ Completed`
* **What we built & verified:**
  * [config.py](file:///d:/AirBrain/AirPatient/backend/app/core/config.py) and [supabase_admin.py](file:///d:/AirBrain/AirPatient/backend/app/core/supabase_admin.py) (`sb_secret_` via `apikey` header + non-browser `User-Agent`).
  * [003_grant_service_role.sql](file:///d:/AirBrain/AirPatient/supabase/migrations/003_grant_service_role.sql) (caught and fixed a live `42501 permission denied` for `service_role` before writing any feature code!).
  * [test_security_smoke.py](file:///d:/AirBrain/AirPatient/backend/tests/test_security_smoke.py) — automatically ensures the 3 test profiles (`student`, `faculty_author`, `medical_approver`) and verifies all 7 live DB/RLS/trigger/RPC/storage locks:
    1. Student (`sb_publishable_`) blocked from reading `case_version_secrets`.
    2. Student blocked from writing `session_transcripts` / `assessment_reports`.
    3. `auth.updateUser` metadata tampering cannot escalate `profiles.role`.
    4. Non-approver and self-approving faculty blocked from setting `status = 'approved'`.
    5. Approved `case_version_secrets` cannot be edited or repointed to a draft.
    6. Submitted sessions reject edits, status reversions, late inserts, and pass atomic `complete_session_grading(...)` RPC.
    7. `clinical_cases` RLS shows approved cases only, and private `clinical-assets` storage blocks student listing.
* **Why we did it:**
  * Running smoke tests against the live database immediately surfaced and fixed the missing `service_role` grant before Steps 4–10 depended on it.

---

### Step 4: Author Case 1 JSON & Start Medical Review — `⏳ Next`
* **What we will build:**
  * `supabase/seed/cases/case_01_abdominal_pain.json` (fictional patient Arjun Nair — Acute Appendicitis) matching the `case_version_secrets` contract.
  * Send a copy to a qualified doctor/reviewer **in parallel** while coding continues using the dev-seeded test approver.
* **Why we do it:**
  * Every module (AI patient, exam panel, lab panel, and grader) reads from this JSON schema—no hardcoded medical facts in Python or React. Parallel review avoids stalling engineering.

---

### Step 5: FastAPI Auth, Clinical State & Submit APIs — `📋 Planned`
* **What we will build:**
  * `backend/app/core/auth.py` (verifies Supabase JWTs via `JWKS_URL`, checks user role and session ownership).
  * REST endpoints:
    * `GET /api/v1/cases/approved`
    * `POST /api/v1/sessions/start` (returns sanitized `available_exams` & `available_investigations` keys/labels only)
    * `POST /api/v1/sessions/{id}/exam` (logs event, returns single finding + 60s signed URL for `.mp3`)
    * `POST /api/v1/sessions/{id}/investigation` (logs event, returns simulated result)
    * `POST /api/v1/sessions/{id}/submit` (locks attempt, sets `grading_status = 'pending'`)
* **Why we do it:**
  * Vitals, auscultation audio, and lab values are served deterministically from PostgreSQL. The AI patient never touches them, eliminating hallucinated lab values or premature diagnosis leaks.

---

### Step 6: Voice/Text WebSocket Proxy & Hybrid Grader — `📋 Planned`
* **What we will build:**
  * **WebSocket Proxy (`/ws/sessions/{id}`):**
    * Authenticates on the first JSON frame (5-second timeout).
    * Connects to `gemini-live-1` (`BidiGenerateContent`) with **only** `patient_profile_json`.
    * Enables `input_audio_transcription`, `output_audio_transcription`, `session_resumption`, and `context_window_compression`.
    * Splits avatar tool calls into `set_expression(emotion)` (face) and `set_posture(state)` (body).
    * Commits transcript turns atomically on `turn_complete`/`interrupted` behind an `asyncio.Lock`.
    * Enforces per-student limits (1 active WS, 20-minute cap).
  * **Hybrid Grader & Recovery Worker:**
    * **Deterministic (35%):** `clinical_examination` (20%) + `investigation_selection` (15%) scored purely from deduplicated `session_events` (handles empty `required_investigations` safely).
    * **LLM Judge (65%):** `medical_history` (20%), `patient_communication` (15%), `diagnostic_reasoning` (15%), `management_plan` (15%) scored with mandatory verbatim transcript quotes.
    * Writes `assessment_reports` and flips `status = 'graded'` in one atomic DB transaction, with a retry worker for stranded jobs.
* **Why we do it:**
  * Keeps `GEMINI_API_KEY` off the browser, records tamper-proof transcripts, eliminates double-counting between deterministic and LLM scores, and prevents server restarts from losing submitted assessments.

---

### Step 7: 2D Web Consultation & Report UI (First Playable Vertical Slice) — `📋 Planned`
* **What we will build:**
  * Working Next.js flow: Login → Approved Cases → Consultation Workspace (mic `AudioWorklet` 16 kHz capture, 24 kHz playback with `echoCancellation: true`, text chat, Exam/Lab panels, locked Submit modal) → 6-Criterion Evidence Report.
* **Why we do it:**
  * Proves the full 6-step student workflow works end-to-end in 2D *before* adding 3D/XR complexity.

---

### Step 8: 3D Virtual Patient, Meshopt Pipeline & Lip-Sync — `📋 Planned`
* **What we will build:**
  * Base rigged avatar built with **MPFB2 (MakeHuman for Blender)** + Mixamo clips (`idle_seated`, `guarding_abdomen`, `shivering`, `labored_breathing`), trimmed to needed blendshapes (~22–28) and compressed with `gltf-transform optimize --compress meshopt --texture-compress webp --texture-size 1024 --simplify false` (< 8 MB).
  * Loaded in R3F v9 via `useGLTF(avatarUrl, false, true)` (built-in Meshopt decoder).
  * Custom Web Audio `AnalyserNode` formant-to-viseme mapper wired directly to the 24 kHz playback node, layered with `set_expression` and `set_posture`.
* **Why we do it:**
  * MPFB2 avoids commercial licensing restrictions (unlike Avaturn), Meshopt preserves morph targets (unlike Draco), and client-side `AnalyserNode` lip-sync adds zero server latency.

---

### Step 9: All 5 Clinical Cases + Student & Faculty Dashboards — `📋 Planned`
* **What we will build:**
  * Reuse 1–2 MPFB2 base rigs (swapping clothing/hair/textures) for Cases 2–5 (Dengue, Migraine, Acute Asthma, Uncontrolled T2DM).
  * Full **Student Dashboard** (assigned cases, history, score trends).
  * Full **Faculty Console** (Case Builder with versioning, Medical Approver queue, Student Assignments, Transcript Inspector, Per-Criterion Override Drawer).
* **Why we do it:**
  * Completes Modules 1 and 9 and delivers the full governance loop: draft → review → medical approval → assign → simulate → faculty override.

---

### Step 10: Mobile AR, VR Mode, Always-On Hosting & Evals — `📋 Planned`
* **What we will build:**
  * **Mobile AR (`@react-three/xr` v6):** Hit-testing floor placement, 3D exam pins, and `<XRDomOverlay>` for HUD controls (plus clean 3D orbit fallback on iOS Safari).
  * **VR Mode (`@react-three/uikit`):** Diegetic 3D panels, controller raycasting, baked lighting (`< 80` draw calls, target `72 FPS` on Quest).
  * **Deployment:** Next.js on Vercel (HTTPS), FastAPI on always-on host (Fly.io or VPS).
  * **Evaluations (`/evals`):** 50 adversarial diagnosis-leakage tests, 5-run grading variance check, 10+ doctor-scored calibration transcripts, and final demo video/deck.
* **Why we do it:**
  * Reuses the same R3F scene across Web/AR/VR, avoids sleeping WebSocket hosts, and produces real, measurable quality metrics.

---

## Quick Glossary

| Term | Plain-English Meaning |
| :--- | :--- |
| **RLS (Row Level Security)** | PostgreSQL rules that control which exact rows each logged-in user can read or write. |
| **JWT** | Signed login token issued by Supabase Auth proving who the user is on every API/WS call. |
| **`sb_publishable_` / `sb_secret_`** | New Supabase API keys: publishable is safe in the browser (read-only via RLS); secret stays strictly on FastAPI. |
| **WebSocket Proxy** | FastAPI sits between the browser and Gemini Live so API keys stay hidden and transcripts are recorded server-side. |
| **`AudioWorklet`** | Low-latency browser audio thread for resampling mic audio to 16 kHz PCM and playing back 24 kHz audio smoothly. |
| **Meshopt** | 3D compression format that shrinks `.glb` files *without* breaking facial morph targets (unlike Draco). |
| **Viseme** | A mouth shape corresponding to a spoken sound, blended smoothly to create lip-sync. |
| **`<XRDomOverlay>`** | `@react-three/xr` v6 component that keeps normal HTML buttons/modals visible during Mobile AR sessions. |
| **`@react-three/uikit`** | 3D UI library that renders interactive crisp panels directly inside VR headsets where HTML overlays vanish. |
| **CI/CD** | Automated pipeline (GitHub Actions) that checks, builds, and deploys your code whenever you push. |
