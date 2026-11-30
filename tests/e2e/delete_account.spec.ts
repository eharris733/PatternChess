import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

/**
 * /profile#delete-account: type DELETE, then POST /api/account/delete
 * { confirm: "DELETE" } (the iOS Account sheet's endpoint). Success signs this
 * browser out and lands on `/?deleted=…`, whose notice confirms it; a failure
 * keeps the account and shows the server's message.
 */

const USER = { id: 'delete-user', email: 'delete@example.com', name: 'Delete Me' };
const PROFILE = { id: USER.id, display_name: 'Delete Me', created_at: '2026-01-01T00:00:00.000Z' };

async function stubDelete(page: Page, response: { status: number; body: unknown }) {
  const bodies: unknown[] = [];
  await page.route('**/api/account/delete', async (route) => {
    bodies.push(route.request().postDataJSON());
    await route.fulfill({ status: response.status, contentType: 'application/json', body: JSON.stringify(response.body) });
  });
  return bodies;
}

async function deleteFromProfile(page: Page) {
  await page.goto('/profile#delete-account');
  const section = page.getByTestId('delete-account');
  await section.getByTestId('delete-account-open').click();
  const confirm = section.getByTestId('delete-account-confirm');
  await expect(confirm).toBeDisabled();
  await section.getByTestId('delete-account-input').fill('delete');
  await expect(confirm).toBeDisabled();
  await section.getByTestId('delete-account-input').fill('DELETE');
  await confirm.click();
  return section;
}

test('typing DELETE deletes the account, signs out and confirms on the landing page', async ({ page }) => {
  await stubApp(page, { user: USER, profile: PROFILE });
  const sent = await stubDelete(page, {
    status: 200,
    body: { data: { deleted: true, stripeCanceled: false, appleSubscriptionActive: false } },
  });
  await deleteFromProfile(page);

  const notice = page.getByTestId('account-deleted-notice');
  await expect(notice).toContainText('Account deleted');
  await expect(notice).toContainText('Thanks for training with PatternChess.');
  expect(sent).toEqual([{ confirm: 'DELETE' }]);
  // The parameter is stripped, so a reload never shows it again.
  await expect(page).toHaveURL(/\/$/);
  await notice.getByRole('button', { name: 'Done' }).click();
  await expect(notice).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('account-deleted-notice')).toHaveCount(0);
});

test('an App Store subscription is called out after deleting', async ({ page }) => {
  await stubApp(page, { user: USER, profile: PROFILE });
  await stubDelete(page, {
    status: 200,
    body: { data: { deleted: true, stripeCanceled: false, appleSubscriptionActive: true } },
  });
  await deleteFromProfile(page);
  await expect(page.getByTestId('account-deleted-notice')).toContainText('Settings → Apple ID → Subscriptions');
});

test('a failure keeps the account and shows the server message', async ({ page }) => {
  await stubApp(page, { user: USER, profile: PROFILE });
  await stubDelete(page, {
    status: 502,
    body: { error: { code: 'delete_failed', message: "We couldn't delete your account. Nothing was removed." } },
  });
  const section = await deleteFromProfile(page);
  await expect(section.getByRole('alert')).toHaveText("We couldn't delete your account. Nothing was removed.");
  await expect(page).toHaveURL(/\/profile/);
  await expect(page.getByTestId('account-deleted-notice')).toHaveCount(0);
});
