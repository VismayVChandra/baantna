// E2E tests for authentication flow
// These tests require a running dev server with a Supabase backend

describe('Authentication flow', () => {
  it('should show signup page', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/Baantna/);
  });

  it('should navigate to signup', async ({ page }) => {
    await page.goto('/signup');
    await expect(page.locator('h1')).toContainText('Create account');
  });
});