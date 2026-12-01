# CyberSPECTRA

**AI-Integrated SOC Supervisory Analytics and Cyber Risk Optimization System**

Cyber + SPECTRA: **S**upervisory **P**latform for **E**vidence-based **C**yber **T**hreat and **R**isk **A**nalytics.

A major project (B.Tech, 4th year) built on two Smart India Hackathon 2026 problem statements:

- **SIH 26157** Supervisory Analytics Tool for SOC Assessment (NCIIPC)
- **SIH 26105** AI-Powered Continuous Cyber Risk Quantification and Investment Optimization (AICTE)

CyberSPECTRA reads a SOC's own alert and case records, finds where operations fall short (execution gaps and
missing evidence), lets a human examiner confirm the findings, and turns confirmed weaknesses into a rupee
range of financial exposure with budget-aware recommendations.

## Status

Version **0.1.0**, Phase 0 (foundation). See [PROJECT_STATE.md](PROJECT_STATE.md) for what is built and tested.

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, Vite, TypeScript, Tailwind CSS v4, lucide icons, Mona Sans (bundled) |
| Backend | Python, FastAPI, SQLAlchemy, Pydantic |
| Database | PostgreSQL (pgvector added in the RAG phase), DuckDB for large log files |
| Testing | pytest, Postman, ESLint, TypeScript |
| Deployment | Render (planned) and a local offline package |

## Run it locally (Windows, PowerShell)

Requirements: Python 3.12 or 3.13, Node.js 20.19+ or 22.12+, PostgreSQL 17, Git.

Backend (terminal 1):

```powershell
cd backend
py -3.13 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
copy .env.example .env      # then edit .env and set your database password
pytest
uvicorn app.main:app --reload
```

Frontend (terminal 2):

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. API docs: http://localhost:8000/api/docs

## Team

Sri Shaileswara Rao Sulakay (23EG105B56, team lead), Rachana Reddy Kancharla (23EG105B49), Kavya Buri (23EG105B09).
Guide: Dr. Jhum Swain, Assistant Professor.
