import { defineConfig } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { backendOrigin, browserOrigin, doctorPassword } from "./tests/fixtures";

const database = process.env.E2E_DATABASE_URL;
if (!database || !new URL(database).pathname.endsWith("_test")) {
  throw new Error(
    "Set E2E_DATABASE_URL to a dedicated MySQL database ending in _test. The browser test setup resets it.",
  );
}
const python = JSON.stringify(process.env.BACKEND_PYTHON || "python");

export default defineConfig({
  testDir: "./tests",
  timeout: 60000,
  workers: 1,
  use: {
    baseURL: browserOrigin,
    headless: true,
    viewport: { width: 1440, height: 1000 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  reporter: [["list"]],
  webServer: [
    {
      cwd: "backend",
      command: `${python} -m alembic upgrade head && ${python} -m app.manage bootstrap --test-reset && ${python} -m uvicorn app.main:create_app --factory --port 8001 --no-access-log`,
      url: `${backendOrigin}/api/health`,
      reuseExistingServer: false,
      timeout: 60000,
      env: {
        APP_ENV: "test",
        DATABASE_URL: database,
        DATABASE_SSL_CA: process.env.E2E_DATABASE_SSL_CA || "",
        SECRET_KEY: randomBytes(48).toString("hex"),
        CORS_ORIGINS: `${browserOrigin},${backendOrigin}`,
        EMAIL_ENABLED: "false",
        SMS_ENABLED: "false",
        DOCTOR_INITIAL_PASSWORD: doctorPassword,
        ADMIN_MOBILE: "9000000099",
        ADMIN_INITIAL_PASSWORD: doctorPassword,
      },
    },
    {
      command: "npm run dev -- --host localhost --port 5174 --strictPort",
      url: browserOrigin,
      reuseExistingServer: false,
      timeout: 60000,
      env: { VITE_API_BASE_URL: `${backendOrigin}/api` },
    },
  ],
});
