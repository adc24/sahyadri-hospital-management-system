import { expect } from "@playwright/test";
import type { APIRequestContext, Page } from "@playwright/test";
import type { Booking } from "../src/data";
import { addDays } from "../src/data";

export const browserOrigin = "http://localhost:5174";
export const backendOrigin = "http://localhost:8001";
export const doctorPassword = "E2E-only-Sahyadri-Password-47";

export async function loginDoctor(page: Page, mobile = "9000000001") {
  await page.goto("/#/doctor");
  await page.getByLabel("Registered mobile number").fill(mobile);
  await page.getByLabel("Password", { exact: true }).fill(doctorPassword);
  await page.getByRole("button", { name: "Log in to your workspace" }).click();
  await expect(
    page.getByRole("tab", { name: "Overview", exact: true }),
  ).toBeVisible();
}

export async function fixtureBooking(
  request: APIRequestContext,
  index: number,
  name: string,
  doctorId = "d01",
): Promise<Booking> {
  const response = await request.post(
    `${backendOrigin}/api/patients/register`,
    {
      data: {
        name,
        age: 37,
        mobile: `880000${String(index).padStart(4, "0")}`,
        email: `fixture-${index}@example.com`,
        address: "112 Fictional Road, Pune 411001",
        gender: "Female",
        consent: true,
        appointment: {
          doctorId,
          date: addDays(4 + (index % 30)),
          time: "09:30",
          reason: "Fictional assessment visit",
        },
      },
    },
  );
  expect(response.status(), await response.text()).toBe(201);
  return response.json();
}
