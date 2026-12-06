import { expect, test } from "@playwright/test";

test("home page loads in a mobile viewport", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("body")).toBeVisible();
  await expect(page.locator("h1")).toBeVisible();
});
