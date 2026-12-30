// E2E tests for space and expense flow
// These tests require a running dev server with a Supabase backend

describe('Space and expense flow', () => {
  it('should show spaces page', async ({ page }) => {
    await page.goto('/spaces');
    await expect(page.locator('h1')).toContainText('Spaces');
  });

  it('should show create space form', async ({ page }) => {
    await page.goto('/spaces/create');
    await expect(page.locator('h1')).toContainText('Create a space');
  });
});