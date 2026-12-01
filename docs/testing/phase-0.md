# Phase 0 test checklist (v0.1.0)

Mark each test Pass or Fail. Only commit and push once every test passes.

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 1 | Backend unit tests | In the backend terminal: `pytest` | `9 passed` (one warning is fine) | |
| 2 | Health in the browser | Open http://localhost:8000/api/health | JSON with `"status":"ok"` and `"database":"connected"` | |
| 3 | Swagger docs | Open http://localhost:8000/api/docs, open GET /api/health, Try it out, Execute | Response code 200 | |
| 4 | Postman collection | Import `docs/testing/CyberSPECTRA.postman_collection.json`, run the collection | All tests pass | |
| 5 | Website, all working | Open http://localhost:5173 | Four green pills, no dark lines in the spectrum | |
| 6 | API failure | Press Ctrl+C in the backend terminal, then click Run checks again | API: Not reachable, red fix text, dark lines appear | |
| 7 | API recovery | Start the backend again, click Run checks again | All green again | |
| 8 | Database failure | Services app, stop `postgresql-x64-17`, click Run checks again | Database: Not connected | |
| 9 | Database recovery | Start the service again, click Run checks again | All green again | |
| 10 | Offline mode | In `backend/.env` set `APP_MODE=offline`, restart the backend, run checks | Mode pill says Offline | |
| 11 | Online mode back | Set `APP_MODE=online`, restart the backend | Mode pill says Online | |
| 12 | Mobile layout | In the browser press F12, then Ctrl+Shift+M, pick a phone | Nothing overflows sideways, everything readable | |
| 13 | Keyboard | Press Tab on the page | A blue focus ring appears on the button | |
| 14 | Frontend quality | In the frontend terminal: `npm run lint` then `npm run build` | No errors | |
| 15 | No secrets in Git | At the root: `git status` before committing | `.env`, `.venv` and `node_modules` are NOT listed | |
