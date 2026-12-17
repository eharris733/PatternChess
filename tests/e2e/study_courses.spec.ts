import { expect, test, type Page } from '@playwright/test';
import { E2E_USER, stubApp } from './helpers/api';
import { ADMIN_EMAILS } from '../../src/auth/admin';

// The /learn library became the "Studies" on /courses (2026-12-16). Study
// courses are unreleased (src/lib/features.ts `studies`): admins only.

test('/learn opens /courses', async ({ page }) => {
  await stubApp(page, { user: E2E_USER });
  await page.goto('/learn?tab=endgames');
  await expect(page).toHaveURL(/\/courses$/);
  await expect(page.getByTestId('courses-page')).toBeVisible();
});

test('an old study link moves to /courses/study, which regular players cannot open yet', async ({ page }) => {
  await stubApp(page, { user: E2E_USER });
  await page.goto('/learn/caro-kann-for-black/ch1');
  await expect(page).toHaveURL(/\/dashboard$/);
});

test('admins: an unknown study goes back to /courses', async ({ page }) => {
  await stubApp(page, { user: { ...E2E_USER, email: ADMIN_EMAILS[0] } });
  await page.goto('/learn/does-not-exist/ch1');
  await expect(page).toHaveURL(/\/courses$/);
  await page.goto('/courses/study/does-not-exist');
  await expect(page).toHaveURL(/\/courses$/);
  await expect(page.getByTestId('courses-page')).toBeVisible();
});

// No study has its author's permission yet, so the built catalog is empty:
// serve one through the bundled index to check the listing.
const STUDY = {
  slug: 'fixture-study',
  studyId: 'FIXTURE1',
  title: 'Fixture study',
  category: 'strategy',
  openingFamilies: [],
  color: null,
  level: 'beginner',
  author: 'FixtureAuthor',
  authorUrl: 'https://lichess.org/@/FixtureAuthor',
  studyUrl: 'https://lichess.org/study/FIXTURE1',
  description: 'Plans behind good middlegame moves.',
  permissionNote: '',
  chapters: [
    { id: 'c1', name: 'One' },
    { id: 'c2', name: 'Two' },
  ],
};

async function withStudy(page: Page) {
  await page.route(/\/src\/generated\/learnCatalog\.json/, (route) =>
    route.fulfill({ contentType: 'text/javascript', body: `export default ${JSON.stringify({ version: 1, studies: [STUDY] })};` }),
  );
  await page.addInitScript(() => localStorage.setItem('pc.learn.done.fixture-study', JSON.stringify(['c1', 'gone'])));
}

test('admins see the studies on /courses with author and progress', async ({ page }) => {
  await withStudy(page);
  await stubApp(page, { user: { ...E2E_USER, email: ADMIN_EMAILS[0] } });
  await page.goto('/courses');
  const card = page.getByTestId('course-studies').getByTestId('study-card');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('Study by FixtureAuthor · 2 chapters');
  // Only chapters the study still has count.
  await expect(card).toContainText('1/2 done');
  await expect(card.getByTestId('study-open')).toHaveAttribute('href', '/courses/study/fixture-study');
});

test('regular players get no Studies section while study courses are unreleased', async ({ page }) => {
  await withStudy(page);
  await stubApp(page, { user: E2E_USER });
  await page.goto('/courses');
  await expect(page.getByTestId('courses-page')).toBeVisible();
  await expect(page.getByTestId('course-studies')).toHaveCount(0);
});
