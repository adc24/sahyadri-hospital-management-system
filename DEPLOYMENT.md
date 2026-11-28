# Deployment guide — Aiven MySQL + Render + Vercel (all free)

Order matters: **database → backend → frontend → connect them**. Allow about 30–45 minutes.

```text
Browser ──► Vercel (website) ──/api/*──► Render (FastAPI) ──TLS──► Aiven (MySQL)
```

The website calls `/api/...` on its own Vercel address; `vercel.json` forwards those calls to Render. This keeps doctor sign-in cookies working in every browser.

You need free accounts on **GitHub**, **Aiven**, **Render** and **Vercel**. Exact button names on these sites sometimes change; the steps below describe what to look for.

---

## Step 0 — Put the project on GitHub

1. Create an empty repository at <https://github.com/new> (Private is fine).
2. In the project root:

   ```sh
   git init
   git add .
   git commit -m "Sahyadri hospital system"
   git branch -M main
   git remote add origin https://github.com/YOUR-NAME/YOUR-REPO.git
   git push -u origin main
   ```

3. Check that no `.env` file was uploaded (they are listed in `.gitignore`). Only `.env.example` files belong in Git.

---

## Step 1 — Create the MySQL database on Aiven

1. Sign up at <https://console.aiven.io/signup>.
2. **Create service** → **MySQL** → choose the **Free** plan → pick a cloud region close to your Render region (e.g. Singapore / Frankfurt / Oregon) → give it a name → **Create**.
3. Wait until the status is **Running** (a few minutes).
4. On the service **Overview** page, under **Connection information**, note:
   - **Host** (e.g. `mysql-xxxx.aivencloud.com`)
   - **Port** (e.g. `12345` — not 3306)
   - **User** (`avnadmin`)
   - **Password** (click the eye icon)
   - **Database name** (`defaultdb`)
   - **CA certificate** → **Download** (`ca.pem`)
5. Build your connection string (see [API_KEYS_SETUP.md](API_KEYS_SETUP.md#1-mysql-database-aiven) for special characters):

   ```text
   mysql+pymysql://avnadmin:PASSWORD@HOST:PORT/defaultdb?charset=utf8mb4
   ```

You do **not** need to create any tables. The backend does it automatically.

> Aiven's free plan is a single small server meant for development and small projects. Read Aiven's current free-plan terms (storage, inactivity rules) in its console.

---

## Step 2 — Deploy the backend on Render

1. Sign up at <https://dashboard.render.com/register> with GitHub.
2. **New +** → **Web Service** → connect your GitHub repository.
3. Fill in:

   | Field              | Value                                                                                |
   | ------------------ | ------------------------------------------------------------------------------------ |
   | Name               | `sahyadri-hospital-api` (gives `https://sahyadri-hospital-api.onrender.com` if free) |
   | Language / Runtime | **Python 3**                                                                         |
   | Branch             | `main`                                                                               |
   | Root Directory     | `backend`                                                                            |
   | Build Command      | `pip install -r requirements.txt`                                                    |
   | Start Command      | `uvicorn app.main:create_app --factory --host 0.0.0.0 --port $PORT --no-access-log`  |
   | Instance Type      | **Free**                                                                             |

4. **Environment Variables** — add:

   | Key                                       | Value                                                                                                                                                            |
   | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `PYTHON_VERSION`                          | `3.11.11`                                                                                                                                                        |
   | `APP_ENV`                                 | `production`                                                                                                                                                     |
   | `SECRET_KEY`                              | click **Generate** (or paste a long random value)                                                                                                                |
   | `DATABASE_URL`                            | the Aiven connection string from step 1                                                                                                                          |
   | `DATABASE_SSL_CA`                         | open `ca.pem` in a text editor, copy **everything** including the `-----BEGIN CERTIFICATE-----` and `-----END CERTIFICATE-----` lines, and paste it as the value |
   | `FRONTEND_URL`                            | leave for now; filled in at step 4                                                                                                                               |
   | `DOCTOR_INITIAL_PASSWORD`                 | first password for the 10 doctors (12+ characters)                                                                                                               |
   | `ADMIN_MOBILE` / `ADMIN_INITIAL_PASSWORD` | optional administrator account                                                                                                                                   |

   Alternative to pasting the certificate: **Secret Files** → add file named `ca.pem` with the certificate content, then set `DATABASE_SSL_CA=/etc/secrets/ca.pem`.

5. Under **Advanced**, set **Health Check Path** to `/api/health`.
6. **Create Web Service** and wait for **Live** (first build takes a few minutes). Open `https://YOUR-SERVICE.onrender.com/api/health`; you should see:

   ```json
   { "status": "ok", "database": "mysql" }
   ```

   `https://YOUR-SERVICE.onrender.com/docs` shows the API documentation.

7. Copy your Render URL (top of the service page).

What happens on every start: the API applies database migrations and makes sure the 10 doctors exist. Existing data and changed passwords are never overwritten.

_Blueprint alternative:_ **New + → Blueprint**, select the repo, set the Blueprint path to `backend/render.yaml`, then fill the values it asks for.

---

## Step 3 — Deploy the website on Vercel

1. In your code, open `vercel.json` and make sure the destination is **your** Render URL:

   ```json
   "destination": "https://sahyadri-hospital-api.onrender.com/api/:path*"
   ```

   Replace the host if Render gave you a different name. Commit and push:

   ```sh
   git commit -am "Point Vercel to Render" && git push
   ```

2. Sign up at <https://vercel.com/signup> with GitHub → **Add New… → Project** → **Import** your repository.
3. Settings:

   | Field                 | Value                                           |
   | --------------------- | ----------------------------------------------- |
   | Framework Preset      | **Vite**                                        |
   | Root Directory        | `./` (the project root — **not** `backend`)     |
   | Build Command         | `npm run build`                                 |
   | Output Directory      | `dist`                                          |
   | Install Command       | `npm ci`                                        |
   | Environment Variables | none required (leave `VITE_API_BASE_URL` unset) |

4. **Deploy.** Copy the production address, e.g. `https://sahyadri-hospital.vercel.app`.

---

## Step 4 — Connect website and backend

1. Render → your service → **Environment** → set `FRONTEND_URL` to the exact Vercel address (with `https://`, without a trailing `/`). Save; Render redeploys.
2. Open `https://YOUR-SITE.vercel.app/api/health` — it must show the same JSON as in step 2. If it shows the website page or an error, see _Troubleshooting_.

Custom domain later? Add it in Vercel, then add it to Render as `CORS_ORIGINS=https://www.your-domain.com` (comma-separate several).

---

## Step 5 — Final check

| Check                | How                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Website loads        | Open the Vercel URL. First load after a quiet period can take up to a minute ("Connecting to the hospital service…").                      |
| Doctors listed       | **Doctors & fees** shows 10 specialists with time slots.                                                                                   |
| Patient registration | Register with a real mobile/email of yours, choose a doctor and slot, confirm. Patient ID and Appointment ID appear. Reload — still there. |
| Duplicate blocked    | Register again with the same mobile → clear error message.                                                                                 |
| Doctor login         | **Doctor login** → the doctor's mobile (e.g. `9000000002`) + `DOCTOR_INITIAL_PASSWORD`.                                                    |
| Notes & prescription | Open the appointment, save notes, add 2 medicines, download PDF.                                                                           |
| Reports              | **Reports** → filter by medicine → export PDF and CSV.                                                                                     |
| Data in MySQL        | Aiven → service → (optional) connect with MySQL Workbench and look at `patients`, `appointments`.                                          |
| Email/SMS            | Only after configuring them ([API_KEYS_SETUP.md](API_KEYS_SETUP.md)): the confirmation page shows "Confirmation messages · Sent".          |

Then ask each doctor to change their password in **Profile settings**.

---

## Updating the app

Push to `main`. Vercel and Render redeploy automatically. Database migrations run on Render's next start.

---

## Troubleshooting

| Problem                                                                    | Fix                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Render deploy fails: `SECRET_KEY is required` / `requires DATABASE_SSL_CA` | Add the missing variable in Render → Environment.                                                                                                                                                                                                        |
| `/api/health` → `"database":"not_migrated"` or 503                         | Check the Render **Logs**. Usually a wrong `DATABASE_URL` (password encoding, port, database name) or the Aiven service is powered off.                                                                                                                  |
| Logs: `Access denied`                                                      | Wrong user/password, or special characters not percent-encoded.                                                                                                                                                                                          |
| Logs: certificate / SSL error                                              | `DATABASE_SSL_CA` must contain the full Aiven CA certificate including BEGIN/END lines. Host in `DATABASE_URL` must be the Aiven hostname, not an IP.                                                                                                    |
| `your-site.vercel.app/api/health` shows the website or 404                 | `vercel.json` destination doesn't match your Render URL, or you deployed before pushing the change. Fix, push, redeploy.                                                                                                                                 |
| Registration says "This request origin is not allowed"                     | `FRONTEND_URL` on Render must exactly equal the address in the browser bar (`https://…vercel.app`, no `/` at the end). Preview URLs (with random letters) need adding to `CORS_ORIGINS`.                                                                 |
| Doctor login: "mobile number or password is incorrect"                     | `DOCTOR_INITIAL_PASSWORD` was empty on first start or changed later. It only applies to accounts that never had a password. Use `python -m app.manage reset-doctor-password --mobile …` locally with `DATABASE_URL`/`DATABASE_SSL_CA` pointing at Aiven. |
| Doctor login works, then logs out on refresh                               | Use the Vercel address (not the onrender.com address) in the browser.                                                                                                                                                                                    |
| "Too many attempts"                                                        | Rate limit; wait 10 minutes.                                                                                                                                                                                                                             |
| First page load slow                                                       | Render free sleeps after 15 minutes; it wakes in about a minute.                                                                                                                                                                                         |
| Email not sent on Render                                                   | This project uses Brevo's HTTPS API, not SMTP (Render free blocks SMTP ports). Check `EMAIL_ENABLED=true`, key and verified sender.                                                                                                                      |
