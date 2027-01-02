import { expect, test } from '@playwright/test';
import { rpcError, stubApp } from './helpers/api';

const LINKED = { username: 'ada', inServer: true, roles: ['Baron', '1400–1799', 'Knight', 'Grinder'], announce: true };

test('Connect Discord leaves for the approval screen and comes back connected', async ({ page }) => {
  let linked = false;
  await stubApp(page, { rpc: { 'discord.status': () => (linked ? LINKED : null) } });
  await page.route('**/api/discord/connect', (r) => {
    linked = true;
    return r.fulfill({ status: 302, headers: { Location: '/profile?discord=connected#discord' } });
  });
  await page.goto('/profile');
  const card = page.getByTestId('discord-connection');
  await card.getByRole('button', { name: 'Connect' }).click();
  await expect(card).toContainText('Discord connected.');
  await expect(card).toContainText('@ada');
  await expect(card).toContainText('Your roles: Baron, 1400–1799, Knight, Grinder');
  expect(page.url()).not.toContain('discord=connected');
});

test('a failed disconnect keeps the account and says so; a good one clears it', async ({ page }) => {
  let down = true;
  await stubApp(page, { rpc: { 'discord.status': () => LINKED, 'discord.disconnect': () => (down ? rpcError(502) : { ok: true }) } });
  await page.goto('/profile');
  const card = page.getByTestId('discord-connection');
  await card.getByRole('button', { name: 'Disconnect' }).click();
  await expect(card.getByRole('alert')).toContainText("Couldn't reach Discord");
  await expect(card).toContainText('@ada');
  down = false;
  await card.getByRole('button', { name: 'Disconnect' }).click();
  await expect(card.getByRole('button', { name: 'Connect' })).toBeVisible();
});

test('an account connected elsewhere is explained', async ({ page }) => {
  await stubApp(page, {});
  await page.goto('/profile?discord=taken#discord');
  await expect(page.getByTestId('discord-connection').getByRole('alert')).toContainText('another PatternChess account');
});

test('rank posts can be switched off, and a failed save flips it back', async ({ page }) => {
  let down = true;
  const sent: unknown[] = [];
  await stubApp(page, {
    rpc: {
      'discord.status': () => LINKED,
      'discord.setAnnounce': (args: unknown) => {
        sent.push(args);
        return down ? rpcError(500) : { ok: true };
      },
    },
  });
  await page.goto('/profile');
  const card = page.getByTestId('discord-connection');
  const box = card.getByRole('checkbox', { name: 'Post my new ranks in the server' });
  await expect(box).toBeChecked();
  await box.click();
  await expect(card.getByRole('alert')).toContainText("Couldn't save that");
  await expect(box).toBeChecked();
  down = false;
  await box.click();
  await expect(box).not.toBeChecked();
  expect(sent).toEqual([{ announce: false }, { announce: false }]);
});
