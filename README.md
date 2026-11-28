# Sahyadri Multispeciality Hospital

Patient registration, appointment booking, and a secure doctor workspace for consultation notes, prescriptions, and patient reports.

| Layer    | Technology                                | Hosting            |
| -------- | ----------------------------------------- | ------------------ |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS  | Vercel (free)      |
| Backend  | Python 3.11, FastAPI, SQLAlchemy, Alembic | Render (free)      |
| Database | MySQL 8                                   | Aiven MySQL (free) |

**Guides:** [DEPLOYMENT.md](DEPLOYMENT.md) (go live) · [API_KEYS_SETUP.md](API_KEYS_SETUP.md) (every credential and where to get it) · [USER_MANUAL.md](USER_MANUAL.md) (how patients, doctors and admins use the app)

---

## What the system does

**Patients (no account needed)**

- Register with full name, **mobile number (required)**, **email (required)**, date of birth or age, gender, address and optional blood group.
- Choose the doctor they want to visit, see the consultation fee, and pick an open time slot.
- Get a Patient ID, an Appointment ID, and a downloadable/printable appointment slip.
- Duplicate registrations (same mobile or email) and double-booked slots are blocked.
- Later, use **My bookings** (Patient ID + booking access code) to reschedule, cancel or book another visit.
- Optional confirmation email and SMS.

**Doctors (login with mobile number + password)**

- See today's overview, appointments, and their own patients only.
- Search patients by name, Patient ID or mobile number and open their full profile.
- Read, write and edit consultation notes: symptoms, examination, diagnosis, treatment, notes, advice, follow-up. Every edit keeps the previous version.
- Prepare prescriptions with any number of medicines (name, dosage, frequency, duration, instructions); download or print as PDF; earlier versions are kept.
- Reports: a full history for one patient, or a report across all their patients, filterable by patient, treatment, medicine and date, grouped patient-wise, treatment-wise or medicine-wise. Export to PDF or Excel (CSV).
- Set their consultation fee and daily time slots; change their profile and password.

**Administrator (optional)**

- Read-only hospital-wide reports across all doctors, plus a log of patient messages.

### Built-in doctors

The API creates these 10 doctors automatically the first time it starts (it never duplicates or overwrites them):

| Mobile (login) | Doctor               | Specialty                | Fee (₹) |
| -------------- | -------------------- | ------------------------ | ------- |
| 9000000001     | Dr. Anjali Deshpande | General Medicine         | 650     |
| 9000000002     | Dr. Rajesh Kulkarni  | Cardiology               | 1000    |
| 9000000003     | Dr. Amit Joshi       | Orthopaedics             | 800     |
| 9000000004     | Dr. Meera Shah       | Paediatrics              | 650     |
| 9000000005     | Dr. Neha Kulkarni    | Dermatology              | 650     |
| 9000000006     | Dr. Sneha Deshmukh   | Obstetrics & Gynaecology | 750     |
| 9000000007     | Dr. Rahul Patwardhan | Neurology                | 900     |
| 9000000008     | Dr. Priya Nair       | Ophthalmology            | 600     |
| 9000000009     | Dr. Smita Bhosale    | Psychiatry               | 900     |
| 9000000010     | Dr. Suresh Patil     | ENT                      | 600     |

Their first password is whatever you set in `DOCTOR_INITIAL_PASSWORD` (backend environment). No password is stored in the code. Until it is set, the doctors appear for booking but nobody can sign in as them. Each doctor should change the password in **Profile settings** after first login. Fees and time slots can be changed by each doctor in **Availability & fees**.

---

## Project structure

```text
sahyadri-hospital/
├── src/                      React frontend
│   ├── components/           Home, Registration, DoctorWorkspace, ClinicalViews, UI
│   ├── styles/               Page styles
│   ├── api.ts                API client (cookies, retries while the server wakes)
│   ├── data.ts               Shared types and date/format helpers
│   └── App.tsx               Routes and layout
├── public/                   Images, favicon, font licence
├── backend/
│   ├── app/
│   │   ├── main.py           FastAPI app (runs migrations + doctor setup on start)
│   │   ├── config.py         Environment settings
│   │   ├── models.py         Database tables
│   │   ├── schemas.py        Request/response validation
│   │   ├── auth.py           Doctor login, sessions, rate limiting
│   │   ├── manage.py         Doctor directory + operator commands
│   │   ├── routes/           booking, clinical, reports, notifications
│   │   └── services/         records, PDF/CSV documents, email/SMS outbox
│   ├── migrations/           Alembic database migrations
│   ├── tests/                Backend tests (pytest, real MySQL)
│   ├── requirements.txt
│   ├── render.yaml           Render blueprint
│   └── .env.example          Backend settings template
├── tests/                    Browser tests (Playwright)
├── docker-compose.yml        Optional local MySQL
├── vercel.json               Vercel build + /api forwarding to Render
└── .env.example              Frontend settings template
```

---

## Run it locally

### 1. Install the tools

- **Node.js 20.19+** (or 22) — <https://nodejs.org>
- **Python 3.11+** — <https://www.python.org/downloads/> (Windows: tick "Add Python to PATH")
- **MySQL 8**, either:
  - **Docker Desktop** (easiest, uses `docker-compose.yml`) — <https://www.docker.com/products/docker-desktop/>, or
  - **MySQL Community Server 8.4** — <https://dev.mysql.com/downloads/mysql/>, or
  - your **Aiven** database (see [DEPLOYMENT.md](DEPLOYMENT.md), step 1).

### 2. Start MySQL

**Option A — Docker.** In the project root create a file named `.env` containing a password you choose:

```dotenv
LOCAL_DB_PASSWORD=choose-a-strong-local-password
```

Then run:

```sh
docker compose up -d
```

This creates database `sahyadri`, user `sahyadri`, password = your `LOCAL_DB_PASSWORD`.

**Option B — installed MySQL.** Open a MySQL shell as root and run (use your own password):

```sql
CREATE DATABASE sahyadri CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'sahyadri'@'localhost' IDENTIFIED BY 'choose-a-strong-local-password';
GRANT ALL PRIVILEGES ON sahyadri.* TO 'sahyadri'@'localhost';
```

### 3. Start the backend (terminal 1)

macOS / Linux:

```sh
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Windows (PowerShell):

```powershell
cd backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `backend/.env`:

```dotenv
APP_ENV=development
DATABASE_URL=mysql+pymysql://sahyadri:choose-a-strong-local-password@127.0.0.1:3306/sahyadri?charset=utf8mb4
DOCTOR_INITIAL_PASSWORD=pick-a-password-of-12-plus-characters
```

If your password contains `@ : / ? # %`, percent-encode it in the URL (see [API_KEYS_SETUP.md](API_KEYS_SETUP.md)). Everything else can stay empty locally.

Start the API:

```sh
uvicorn app.main:create_app --factory --reload --port 8000
```

On first start it creates all tables and the 10 doctors. Check:

- Health: <http://localhost:8000/api/health> → `{"status":"ok","database":"mysql"}`
- Interactive API docs: <http://localhost:8000/docs>

### 4. Start the frontend (terminal 2, project root)

```sh
npm install
npm run dev
```

Open <http://localhost:5173>. The frontend finds the API on port 8000 automatically — no `.env` needed.

### 5. Try it

1. **Patient registration** → fill the form → choose a doctor and slot → confirm. Save the Patient ID and booking access code shown.
2. **Doctor login** → mobile `9000000001` + your `DOCTOR_INITIAL_PASSWORD` (book with Dr. Anjali Deshpande first so she has a patient).
3. Open the appointment → write notes → **Prescription** tab → add medicines → save → download PDF.
4. **Reports** → filter → export PDF / CSV.

---

## Configuration reference

All server settings live in `backend/.env` locally and in **Render → Environment** in production. See [API_KEYS_SETUP.md](API_KEYS_SETUP.md) for how to get each value.

| Variable                                       | Required               | Purpose                                                 |
| ---------------------------------------------- | ---------------------- | ------------------------------------------------------- |
| `APP_ENV`                                      | yes                    | `development` locally, `production` on Render           |
| `DATABASE_URL`                                 | yes                    | MySQL connection string                                 |
| `DATABASE_SSL_CA`                              | production             | Aiven CA certificate (file path or pasted PEM text)     |
| `SECRET_KEY`                                   | production             | Signs doctor sessions (Render can generate it)          |
| `FRONTEND_URL`                                 | production             | Your Vercel address, e.g. `https://sahyadri.vercel.app` |
| `DOCTOR_INITIAL_PASSWORD`                      | to enable doctor login | First password for the 10 built-in doctors              |
| `ADMIN_MOBILE`, `ADMIN_INITIAL_PASSWORD`       | optional               | Creates the administrator account                       |
| `EMAIL_ENABLED`, `BREVO_API_KEY`, `EMAIL_FROM` | optional               | Patient confirmation emails                             |
| `SMS_ENABLED`, `MSG91_*`                       | optional               | Patient confirmation SMS                                |
| `CORS_ORIGINS`                                 | optional               | Extra website addresses (custom domain)                 |

The frontend has one optional public setting, `VITE_API_BASE_URL`. Leave it empty locally and on Vercel.

Patients never see delivery settings: if email/SMS are switched off, the app simply doesn't mention them.

---

## Operator commands

Run from `backend/` with the virtual environment active and `DATABASE_URL` pointing at the target database:

```sh
python -m app.manage bootstrap                 # (Re)check the 10-doctor directory
python -m app.manage reset-doctor-password --mobile 9000000003
python -m app.manage create-doctor --name "Dr. New Doctor" --mobile 9876500011 \
  --specialty "General Medicine" --qualifications "MBBS, MD" \
  --registration "SMH-D11" --fee 700 --slots 09:00 09:30 10:00
python -m app.manage create-doctor ... --role admin   # another administrator
python -m app.manage rotate-patient-key --patient-id SH-XXXX   # after verifying identity in person
```

Passwords are typed at a hidden prompt, never passed on the command line.

---

## Tests

Use **separate, disposable** databases whose names end in `_test`; the tests wipe them.

```sql
CREATE DATABASE sahyadri_test CHARACTER SET utf8mb4;
CREATE DATABASE sahyadri_e2e_test CHARACTER SET utf8mb4;
GRANT ALL PRIVILEGES ON sahyadri_test.* TO 'sahyadri'@'localhost';
GRANT ALL PRIVILEGES ON sahyadri_e2e_test.* TO 'sahyadri'@'localhost';
```

Backend (from `backend/`, venv active):

```sh
export TEST_DATABASE_URL='mysql+pymysql://sahyadri:PASSWORD@127.0.0.1:3306/sahyadri_test?charset=utf8mb4'
pytest
```

Frontend and full browser tests (project root, same venv active so `python` is the backend Python):

```sh
npx tsc --noEmit
npm run build
npx playwright install chromium
export E2E_DATABASE_URL='mysql+pymysql://sahyadri:PASSWORD@127.0.0.1:3306/sahyadri_e2e_test?charset=utf8mb4'
npx playwright test
```

PowerShell: use `$env:TEST_DATABASE_URL = '...'`. Playwright starts its own API (port 8001) and site (port 5174).

What is covered: registration validation and duplicates, simultaneous booking of the same slot, reschedule/cancel, doctor login/logout/expiry/rate limiting, access control between doctors, notes and prescription revisions, PDF and CSV content, report filters, email/SMS sending (with simulated providers), automatic doctor setup, mobile layouts and accessibility.

---

## Security

- Doctor passwords hashed with Argon2id; sign-in sessions are signed, expire after 30 minutes, are stored as HttpOnly cookies and can be revoked.
- Login and registration are rate-limited; error messages never echo passwords or medical data.
- Every clinical API checks on the server that the record belongs to the signed-in doctor.
- Database traffic uses TLS with certificate and hostname verification in production.
- All secrets live only in backend environment variables. Nothing secret is in the code, the frontend, or `vercel.json`.

## Known limitations

- Render free services sleep after 15 minutes without traffic; the first request afterwards takes about a minute. The website shows "Connecting to the hospital service…" and retries automatically.
- Time slots repeat daily, 30-minute steps, up to 90 days ahead. Times are India time (IST).
- Exports are limited to 1,000 appointments at once (narrow the filters for more).
- No online payment.
- A lost booking access code is reissued by the hospital after checking the patient's identity (`rotate-patient-key`).
