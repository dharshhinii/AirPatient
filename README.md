# AirPatient XR

AI-Powered AR/VR Virtual Patient Simulation System — **AirBrain Technologies Private Limited**.

> **Educational Simulation Only:** Not for real-world clinical diagnosis or treatment. Zero real patient data (PHI).

## Monorepo Layout

- `frontend/` — Next.js (App Router, TypeScript, React 19, Tailwind CSS) + R3F v9 / `@react-three/xr` v6 / `@react-three/uikit` v1
- `backend/` — FastAPI (Python 3.13) server-authoritative WebSocket proxy (`gemini-live-1`), clinical state API & hybrid grader
- `supabase/` — PostgreSQL migrations (`001_initial_schema.sql`) and fictional clinical case seeds
- `evals/` — Automated diagnosis-leakage, grading-variance, and doctor-calibration evaluations

## Quick Start

### Frontend
```bash
cd frontend
npm install
npm run dev
```

### Backend
```bash
cd backend
uv venv --python 3.13
uv pip install -r requirements.txt
uv run uvicorn app.main:app --reload --port 8000
```
