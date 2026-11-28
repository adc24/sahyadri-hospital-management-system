import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { fixtureBooking, loginDoctor } from "./fixtures";

async function checkAccessibility(page: Page) {
  await page.waitForTimeout(350);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

test("landing, registration, and login pass automated accessibility checks", async ({
  page,
}) => {
  await page.goto("/");
  for (const section of ["how-it-works", "specialists", "questions"]) {
    await page.locator(`#${section}`).scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
  }
  await checkAccessibility(page);
  await page.goto("/#/register?doctor=d01");
  await checkAccessibility(page);
  await page.goto("/#/doctor");
  await checkAccessibility(page);
});

test("appointment selection, review, and confirmation remain accessible", async ({
  page,
}) => {
  await page.goto("/#/register?doctor=d01");
  await page.getByLabel("Full name").fill("Accessibility Demo");
  await page.getByRole("button", { name: "Age in years", exact: true }).click();
  await page.getByLabel("Age in years").fill("35");
  await page.getByLabel("Gender").selectOption("Prefer not to say");
  await page.getByLabel("Mobile number").fill("9000000003");
  await page.getByLabel("Email address").fill("a11y@example.com");
  await page
    .getByLabel("Address")
    .last()
    .fill("100 Fictional Lane, Pune 411001");
  await page.getByRole("button", { name: "Choose your appointment" }).click();
  await page.locator(".time-options button:not([disabled])").first().click();
  await checkAccessibility(page);
  await page
    .getByRole("button", { name: "Review appointment", exact: true })
    .click();
  await checkAccessibility(page);
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Confirm appointment", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "You're all booked in." }),
  ).toBeVisible();
  await checkAccessibility(page);
  await page.getByRole("button", { name: "Change appointment time" }).click();
  await checkAccessibility(page);
});

test("doctor workspace tabs and patient dialogs remain accessible", async ({
  page,
}) => {
  await fixtureBooking(page.request, 7, "Accessible Test Patient");
  await loginDoctor(page);
  for (const tab of ["Appointments", "Availability & fees", "Reports"]) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await checkAccessibility(page);
  }
  await page.getByRole("tab", { name: "Appointments", exact: true }).click();
  await page
    .getByRole("button", { name: "Open record", exact: true })
    .first()
    .click();
  await checkAccessibility(page);
  await page.getByRole("tab", { name: "Prescription", exact: true }).click();
  await page.getByRole("button", { name: "Add medicine" }).click();
  await checkAccessibility(page);
});
