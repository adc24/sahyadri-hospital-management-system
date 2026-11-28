# Credentials and API keys — how to get them and where to put them

| #   | Credential                                | Needed?                                | Where it goes                                                       |
| --- | ----------------------------------------- | -------------------------------------- | ------------------------------------------------------------------- |
| 1   | MySQL connection + CA certificate (Aiven) | **Required**                           | `DATABASE_URL`, `DATABASE_SSL_CA`                                   |
| 2   | Session secret                            | **Required in production**             | `SECRET_KEY`                                                        |
| 3   | Website address                           | **Required in production**             | `FRONTEND_URL`                                                      |
| 4   | Doctor / admin first passwords            | Required to enable doctor login        | `DOCTOR_INITIAL_PASSWORD`, `ADMIN_MOBILE`, `ADMIN_INITIAL_PASSWORD` |
| 5   | Brevo email API key                       | Optional                               | `EMAIL_ENABLED`, `BREVO_API_KEY`, `EMAIL_FROM`                      |
| 6   | MSG91 SMS keys                            | Optional (paid credits + DLT in India) | `SMS_ENABLED`, `MSG91_*`                                            |
| 7   | Delivery-report tokens                    | Optional                               | `BREVO_WEBHOOK_TOKEN`, `MSG91_WEBHOOK_TOKEN`                        |

No AI keys, payment keys or Google keys are used.

## Where to put values

- **Local:** `backend/.env` (copy from `backend/.env.example`). Restart the API after changes.
- **Render:** Dashboard → your service → **Environment** → **Add Environment Variable** → **Save Changes** (Render redeploys).
- **Vercel:** nothing secret. The frontend has no keys at all.

Rules:

- Never commit `.env` files, never paste secrets into `vercel.json`, the frontend, screenshots or chat messages.
- Use different values for local and production.
- To generate a random value (secret key, tokens):

  ```sh
  python -c "import secrets; print(secrets.token_urlsafe(48))"
  ```

---

## 1. MySQL database (Aiven)

**Used for:** storing all patients, appointments, notes, prescriptions and doctors.

1. <https://console.aiven.io> → your MySQL service → **Overview** → **Connection information**.
2. Copy Host, Port, User, Password, Database name.
3. Click **CA certificate → Download** to get `ca.pem`.

**`DATABASE_URL`**

```text
mysql+pymysql://USER:PASSWORD@HOST:PORT/DATABASE?charset=utf8mb4
```

Example shape (not real): `mysql+pymysql://avnadmin:YOUR_AIVEN_PASSWORD@mysql-yourproject.aivencloud.com:24567/defaultdb?charset=utf8mb4`

If the password contains `@ : / ? # % &` or spaces, encode it:

```sh
python -c "from urllib.parse import quote; from getpass import getpass; print(quote(getpass('Password: '), safe=''))"
```

and put the printed result in place of PASSWORD. (`@` becomes `%40`, `#` becomes `%23`, etc.)

**`DATABASE_SSL_CA`** — either

- paste the whole content of `ca.pem` (all lines, including `-----BEGIN CERTIFICATE-----` / `-----END CERTIFICATE-----`), or
- a file path: locally e.g. `C:/certs/ca.pem` or `/home/me/ca.pem`; on Render add a **Secret File** named `ca.pem` and use `/etc/secrets/ca.pem`.

For a local MySQL on your own computer, leave `DATABASE_SSL_CA` empty.

**Check:** start the API and open `/api/health` → `{"status":"ok","database":"mysql"}`.

**Common errors:** `Access denied` → wrong password or not encoded; timeout → wrong port, or the Aiven service is powered off; certificate error → incomplete PEM, or you used an IP address instead of the Aiven hostname.

---

## 2. `SECRET_KEY`

**Used for:** signing doctor sign-in sessions. Nobody issues it; you create it.

- **Render:** next to the variable click **Generate**, or paste the output of the command above.
- **Local:** optional. If empty, a temporary key is used (doctors are signed out when the API restarts).

Changing it signs every doctor out. Keep it secret.

---

## 3. `FRONTEND_URL`

**Used for:** allowing only your own website to send changes to the API.

Value: your Vercel production address exactly as shown in the browser, e.g. `https://sahyadri-hospital.vercel.app` (no trailing `/`). Extra addresses (custom domain, a preview URL) go in `CORS_ORIGINS`, separated by commas. Locally nothing is needed.

---

## 4. Doctor and administrator passwords

**`DOCTOR_INITIAL_PASSWORD`** — the first password for the 10 built-in doctors (mobiles `9000000001`–`9000000010`). 12–128 characters. It is applied only to doctors who have never had a password, so changing it later does not reset anyone. Give it to the doctors privately and ask them to change it in **Profile settings**.

**`ADMIN_MOBILE` + `ADMIN_INITIAL_PASSWORD`** — optional. Creates one administrator (hospital-wide read-only reports). Mobile must be a 10-digit Indian number not used by a doctor.

Forgotten password: run locally against the production database

```sh
cd backend
# backend/.env: DATABASE_URL and DATABASE_SSL_CA of Aiven
python -m app.manage reset-doctor-password --mobile 9000000004
```

---

## 5. Email confirmations — Brevo (optional)

**Used for:** emails to patients on registration, booking, rescheduling and cancellation. Uses Brevo's HTTPS API, which works on Render's free plan (SMTP ports are blocked there). Brevo offers a free plan with a daily sending limit; check current limits on its pricing page.

1. Sign up at <https://www.brevo.com>.
2. **Verify a sender:** Brevo → **Senders, Domains & Dedicated IPs** → **Senders** → **Add a sender** → enter the email to send from → confirm the email Brevo sends you. (For better delivery, also authenticate your domain under **Domains** with the DNS records Brevo shows.)
3. **Create the key:** profile menu → **SMTP & API** → **API Keys** tab → **Generate a new API key** → name it → copy it (shown once; starts with `xkeysib-`).
4. Set:

   ```dotenv
   EMAIL_ENABLED=true
   BREVO_API_KEY=xkeysib-...
   EMAIL_FROM=the-verified-sender@yourdomain.com
   ```

5. **Check:** book an appointment with your own email. The confirmation page shows _Confirmation messages · Email · Sent_, and the email arrives. Brevo → **Transactional → Logs** shows it.

**Errors:** `unauthorized` → wrong key, or Brevo's IP restriction is on (Brevo → Security → Authorised IPs: deactivate the restriction or add Render's outbound IPs); nothing arrives → sender not verified, look in spam, check the Brevo log.

---

## 6. SMS confirmations — MSG91 (optional)

**Used for:** SMS to patients on registration, booking, rescheduling, cancellation. **Not free:** you buy SMS credits. For Indian numbers TRAI requires **DLT registration** (business entity, approved sender ID, approved message templates), which takes several days.

1. Sign up at <https://msg91.com> and complete KYC.
2. Register on a DLT portal (e.g. Jio, Airtel, Vodafone Idea, BSNL — any one) as a Principal Entity. Register a 6-letter **sender ID (header)** and four **transactional/service templates** (registration, booking, reschedule, cancellation). Note each **DLT template ID**.
3. In MSG91: add your DLT Entity ID and sender ID, then **SMS → Templates → Create** four templates linked to the DLT templates. Use these variables in this order:

   | Variable   | Filled with         |
   | ---------- | ------------------- |
   | `##VAR1##` | Patient name        |
   | `##VAR2##` | Patient ID          |
   | `##VAR3##` | Doctor name         |
   | `##VAR4##` | Specialization      |
   | `##VAR5##` | Date (YYYY-MM-DD)   |
   | `##VAR6##` | Time (IST, 24-hour) |
   | `##VAR7##` | Appointment ID      |

   Example text (must match what DLT approved): `Sahyadri Hospital Pune: appointment confirmed for ##VAR1## (##VAR2##) with ##VAR3## (##VAR4##) on ##VAR5## at ##VAR6##. Ref ##VAR7##`

   Copy each **MSG91 template ID** after approval.

4. **Auth key:** MSG91 → profile/**API** → **Authkey** → create → copy.
5. Buy SMS credits.
6. Set:

   ```dotenv
   SMS_ENABLED=true
   MSG91_AUTH_KEY=...
   MSG91_SENDER_ID=SHCARE
   MSG91_REGISTERED_TEMPLATE=...
   MSG91_BOOKED_TEMPLATE=...
   MSG91_RESCHEDULED_TEMPLATE=...
   MSG91_CANCELLED_TEMPLATE=...
   ```

7. **Check:** book with your own mobile; the confirmation page shows _SMS · Sent_; MSG91 **Reports** shows the message.

**Errors:** template/DLT mismatch, sender not approved, no credits — see MSG91 Reports for the reason. If you don't have DLT approval, keep `SMS_ENABLED=false`; everything else works.

---

## 7. Delivery-report tokens (optional)

"Sent" means the provider accepted the message. To show "Delivered", let the providers report back:

1. Generate two random values (command at the top). Set `BREVO_WEBHOOK_TOKEN` and/or `MSG91_WEBHOOK_TOKEN` on Render.
2. **Brevo:** Transactional → **Settings → Webhooks** → **Add a new webhook** → URL `https://YOUR-API.onrender.com/api/notifications/webhooks/brevo` → events _Delivered, Hard bounce, Blocked, Invalid_ → add a custom header `X-Sahyadri-Delivery-Token` with your `BREVO_WEBHOOK_TOKEN`.
3. **MSG91:** **SMS → Webhook (New) → Create Webhook** → event _On Report Received_ → URL `https://YOUR-API.onrender.com/api/notifications/webhooks/msg91` → JSON body with `requestId`, `status`, `telNum`, `CRQID` → header `X-Sahyadri-Delivery-Token` = your `MSG91_WEBHOOK_TOKEN`.
4. Book a test appointment; after the provider reports, the status changes to _Delivered_.

---

## Rotating a key

Create the new key at the provider → update the variable on Render → wait for the redeploy → send a test → delete the old key at the provider.
