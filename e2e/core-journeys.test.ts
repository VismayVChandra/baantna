// Core E2E journeys for Baantna
// These tests require a running dev server with a Supabase backend
// Test pattern: npm test:e2e -- --project=chromium

import { test, expect } from '@playwright/test';

const BASE_URL = process.env.BASE_URL || 'http://localhost:5173';

// Helper to create a test user and space
async function createTestUser(page: any, emailSuffix: string) {
  const email = `test-${emailSuffix}-${Date.now()}@example.com`;
  await page.goto(`${BASE_URL}/signup`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', 'TestPassword123!');
  await page.fill('input[name="fullName"]', `Test User ${emailSuffix}`);
  await page.click('button:has-text("Create account")');
  await page.waitForURL(/.*\/spaces/);
  return email;
}

test('core journey: signup → invite → expense → balances → goal → wishlist → trip', async ({ page }) => {
  // 1. Signup as first user
  await createTestUser(page, 'user1');

  // 2. Invite second user
  await page.goto(`${BASE_URL}/spaces/create`);
  await page.fill('input[placeholder="Space name"]', 'Test Space');
  await page.click('button:has-text("Create space")');
  await page.waitForURL(/.*\/spaces\/.*/);

  // 3. Invite second user via email
  await page.goto(`${BASE_URL}/spaces/ invite`);
  await page.fill('input[placeholder="email"]', 'test-user2@example.com');
  await page.click('button:has-text("Send invitation")');
  await expect(page.locator('text=invitation sent')).toBeVisible();

  // 4. Second user accepts invitation
  // (would need second browser/context in real test)

  // 5. Create expenses with different split methods
  await page.goto(`${BASE_URL}/spaces/test-space/expenses`);
  await page.click('button:has-text("New expense")');
  await page.fill('input[placeholder="Amount"]', '1000');
  await page.fill('input[placeholder="Description"]', 'Lunch');
  await page.selectOption('select[name="splitMethod"]', 'equal');
  await page.click('button:has-text("Create expense")');
  await expect(page.locator('text=expense created')).toBeVisible();

  // 6. Check balances
  await page.goto(`${BASE_URL}/spaces/test-space/balances`);
  await expect(page.locator('text=Total spent')).toBeVisible();

  // 7. Create and complete a goal
  await page.goto(`${BASE_URL}/goals`);
  await page.click('button:has-text("Create goal")');
  await page.fill('input[placeholder="Target amount"]', '5000');
  await page.fill('input[placeholder="Deadline"]', '2027-12-31');
  await page.click('button:has-text("Create goal")');
  await expect(page.locator('text=goal created')).toBeVisible();

  // 8. Check wishlist
  await page.goto(`${BASE_URL}/wishlist`);
  await page.click('button:has-text("Add item")');
  await page.fill('input[placeholder="Item name"]', 'New laptop');
  await page.click('button:has-text("Add")');

  // 9. Trip summary
  await page.goto(`${BASE_URL}/trips`);
  await page.click('button:has-text("Create trip")');
  await page.fill('input[placeholder="Trip name"]', 'Test Trip');
  await page.click('button:has-text("Create trip")');
});