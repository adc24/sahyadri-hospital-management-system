import { expect, test } from "@playwright/test";
import { backendOrigin, fixtureBooking, loginDoctor } from "./fixtures";

test("home, filters, empty states, and navigation work", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Expert care.The Sahyadri way.",
  );
  await expect(page.locator(".doctor-card")).toHaveCount(6);
  await page
    .getByRole("button", { name: "Doctors & fees", exact: true })
    .click();
  await page.getByRole("textbox", { name: "Search doctors" }).fill("Rajesh");
  await expect(page.locator(".doctor-card")).toHaveCount(1);
  await expect(page.locator(".doctor-card")).toContainText("Cardiology");
  await page
    .getByRole("textbox", { name: "Search doctors" })
    .fill("not-a-specialist");
  await expect(
    page.getByRole("heading", { name: "Let's find the right specialist" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Clear filters", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Filter by specialty" })
    .selectOption("ENT");
  await expect(page.locator(".doctor-card")).toHaveCount(1);
  await expect(page.locator(".doctor-card")).toContainText("Dr. Suresh Patil");
  await page
    .getByRole("combobox", { name: "Filter by specialty" })
    .selectOption("all");
  await page.getByRole("button", { name: "View all 10 specialists" }).click();
  await expect(page.locator(".doctor-card")).toHaveCount(10);
  await page
    .getByRole("button", {
      name: "Can I see the consultation fee before booking?",
    })
    .click();
  await expect(page.locator("#faq-answer-1")).toBeVisible();
  await page
    .getByRole("button", { name: "Patient support", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("patient can register, download, reschedule, persist, and cancel", async ({
  page,
}) => {
  await page.goto("/#/register?doctor=d01");
  await page.getByLabel("Full name").fill("Demo Patient");
  await page.getByRole("button", { name: "Age in years", exact: true }).click();
  await page.getByLabel("Age in years").fill("32");
  await expect(page.getByLabel("Estimated date of birth")).not.toHaveValue("");
  await page
    .getByRole("button", { name: "Date of birth", exact: true })
    .click();
  await expect(page.getByLabel("Calculated age")).toHaveValue("32 years");
  await page.getByLabel("Gender").selectOption("Female");
  await page.getByLabel("Mobile number").fill("9000000001");
  await page.getByLabel("Email address").fill("demo.patient@example.com");
  await page
    .getByLabel("Address", { exact: false })
    .last()
    .fill("532 Fictional Street, Pune 411001");
  await page.getByRole("button", { name: "Choose your appointment" }).click();
  await expect(
    page.getByRole("heading", { name: "The right care, at the right time." }),
  ).toBeVisible();
  await page.locator(".time-options button:not([disabled])").first().click();
  await page
    .getByLabel("Reason for your visit")
    .fill("Demo general consultation");
  await page
    .getByRole("button", { name: "Review appointment", exact: true })
    .click();
  await expect(page.locator(".review-grid")).toContainText([
    "Demo Patient",
    "Dr. Anjali Deshpande",
  ]);
  await page.getByRole("checkbox", { name: /I confirm/ }).check();
  await page
    .getByRole("button", { name: "Confirm appointment", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "You're all booked in." }),
  ).toBeVisible();
  const confirmationUrl = page.url();
  // Switched-off message channels are never shown to patients.
  await expect(
    page.getByRole("region", { name: "Confirmation messages" }),
  ).toHaveCount(0);
  const privateKey = await page.getByLabel("Booking access code").inputValue();
  const patientId = await page.locator(".patient-id").first().innerText();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download appointment slip" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^appointment-SH-.*\.pdf$/);
  expect(await download.failure()).toBeNull();
  await page.getByRole("button", { name: "Change appointment time" }).click();
  const newSlot = page
    .getByRole("dialog")
    .locator(".time-options button:not([disabled])")
    .last();
  const newTime = (await newSlot.innerText()).trim();
  await newSlot.click();
  await page.getByRole("button", { name: "Save new time" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "You're all booked in." }),
  ).toBeVisible();
  await expect(page.locator(".slip-details")).toContainText(newTime);
  await page
    .getByRole("button", { name: "Cancel appointment", exact: true })
    .click();
  await page.getByRole("button", { name: "Yes, cancel appointment" }).click();
  await expect(
    page.getByRole("heading", { name: "Your appointment is cancelled." }),
  ).toBeVisible();
  await page.goto(confirmationUrl);
  await expect(page.locator(".status-badge")).toHaveText("Cancelled");
  await page.context().clearCookies();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Open your booking privately" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Open my bookings", exact: true })
    .click();
  await page.getByLabel("Patient ID", { exact: true }).fill(patientId);
  await page.getByLabel("Booking access code").fill(privateKey);
  await page
    .getByRole("button", { name: "Open my bookings", exact: true })
    .click();
  await expect(page.locator(".appointments-table")).toContainText("Cancelled");
});

test("doctor can save notes, prescriptions, revisions, fees, and reports", async ({
  page,
}) => {
  const fixture = await fixtureBooking(page.request, 11, "Priya Sharma");
  await loginDoctor(page);
  await page.getByRole("tab", { name: "Appointments", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Welcome back, Dr. Anjali." }),
  ).toBeVisible();
  await page
    .getByRole("textbox", { name: "Search patients" })
    .fill(fixture.appointment.patientId);
  await expect(page.locator(".appointments-table tbody tr")).toHaveCount(1);
  await page
    .locator(".appointments-table tbody tr")
    .filter({ hasText: "Priya Sharma" })
    .getByRole("button", { name: "Open record" })
    .click();
  await page
    .getByLabel("Symptoms & examination")
    .fill("Sample consultation findings");
  await page
    .getByLabel("Diagnosis", { exact: true })
    .fill("Demonstration record only");
  await page
    .getByLabel("Treatment & clinical notes")
    .fill("Sample follow-up plan");
  await page.getByRole("tab", { name: "Prescription", exact: true }).click();
  await page.getByRole("button", { name: "Add medicine" }).click();
  await page.getByLabel("Medicine name", { exact: true }).fill("Demo medicine");
  await page.getByLabel("Dosage", { exact: true }).fill("Demo dosage");
  await page.getByLabel("Frequency", { exact: true }).fill("Demo frequency");
  await page.getByLabel("Duration", { exact: true }).fill("Demo duration");
  await page
    .getByRole("button", { name: "Save prescription", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Patient record saved." }),
  ).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("tab", { name: "Consultation notes" })
    .click();
  await page
    .getByLabel("Treatment & clinical notes")
    .fill("Updated demo follow-up plan");
  await page.getByRole("button", { name: "Save & complete visit" }).click();
  await expect(page.getByRole("dialog").locator(".status-badge")).toHaveText(
    "Completed",
  );
  await page.getByRole("tab", { name: "Revision history" }).click();
  await expect(page.getByRole("dialog")).toContainText("Previous version 1");
  const pdfPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Saved PDF" }).click();
  const pdf = await pdfPromise;
  expect(pdf.suggestedFilename()).toMatch(/^prescription-.*\.pdf$/);
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("tab", { name: "Availability & fees" }).click();
  await page.getByLabel("Consultation fee (INR)").fill("725");
  await page.getByRole("button", { name: "Save availability" }).click();
  await expect(page.getByText("Changes saved", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Reports", exact: true }).click();
  await expect(page.locator(".report-metrics")).toContainText("650");
  await page.getByLabel("Filter by medicine").fill("Demo medicine");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(
    page.locator(".clinical-report-table [data-report-row]"),
  ).toHaveCount(1);
  const reportPDF = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF", exact: true }).click();
  expect((await reportPDF).suggestedFilename()).toMatch(/report\.pdf$/);
  const csvPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export for Excel (.csv)" }).click();
  const csv = await csvPromise;
  expect(csv.suggestedFilename()).toMatch(/\.csv$/);
  await page.getByRole("tab", { name: "My patients" }).click();
  await page
    .getByRole("textbox", { name: "Search patients" })
    .fill("8800000011");
  await page
    .getByRole("button", { name: "Open patient profile", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("112 Fictional Road");
  const historyPDF = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download history PDF" }).click();
  expect((await historyPDF).suggestedFilename()).toMatch(
    /^medical-history-SH-/,
  );
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page
    .getByRole("button", { name: "Log out of doctor workspace" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Welcome back, doctor." }),
  ).toBeVisible();
  await page.goto("/");
  await expect(page.locator(".doctor-card").first()).toContainText("725");
});

test("mobile navigation, registration, and layout stay usable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page
    .locator("#mobile-navigation")
    .getByRole("button", { name: "Patient registration" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Let's take care of you." }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByLabel("Full name").fill("Mobile Demo");
  await page.getByRole("button", { name: "Age in years", exact: true }).click();
  await page.getByLabel("Age in years").fill("25");
  await page.getByLabel("Gender").selectOption("Male");
  await page.getByLabel("Mobile number").fill("9000000002");
  await page.getByLabel("Email address").fill("mobile@example.com");
  await page
    .getByLabel("Address", { exact: false })
    .last()
    .fill("276 Fictional Street, Pune 411001");
  await page.getByRole("button", { name: "Choose your appointment" }).click();
  await page.getByLabel("Choose a specialist").selectOption("d02");
  await page.locator(".time-options button:not([disabled])").first().click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Review appointment", exact: true })
    .click();
  await page.getByRole("checkbox", { name: /I confirm/ }).check();
  await page
    .getByRole("button", { name: "Confirm appointment", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "You're all booked in." }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("unauthorized clinicians cannot retrieve another specialist's record", async ({
  page,
}) => {
  const booking = await fixtureBooking(
    page.request,
    19,
    "Other Specialist Patient",
    "d02",
  );
  await loginDoctor(page);
  const forbidden = await page.request.get(
    `${backendOrigin}/api/notes/${booking.appointment.id}`,
  );
  expect(forbidden.status()).toBe(404);
  await page.getByRole("tab", { name: "My patients" }).click();
  await page
    .getByRole("textbox", { name: "Search patients" })
    .fill(booking.appointment.patientId);
  await expect(
    page.getByRole("heading", { name: "No patients found" }),
  ).toBeVisible();
});

test("administrator can filter hospital-wide reports by assigned doctor", async ({
  page,
}) => {
  const record = await fixtureBooking(
    page.request,
    36,
    "Admin Filter Patient",
    "d02",
  );
  await loginDoctor(page, "9000000099");
  await page.getByRole("tab", { name: "Reports", exact: true }).click();
  await page.getByLabel("Filter by doctor").selectOption("d02");
  await page.getByLabel("Search by patient").fill(record.appointment.patientId);
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.locator("[data-report-row]")).toHaveCount(1);
  await expect(page.locator("[data-report-row]")).toContainText(
    "Dr. Rajesh Kulkarni",
  );
  await page.getByRole("button", { name: "View patient report" }).click();
  await expect(page.getByRole("dialog")).toContainText("Admin Filter Patient");
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Book follow-up" }),
  ).toHaveCount(0);
});
