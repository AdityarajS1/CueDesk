import { strict as assert } from 'node:assert';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { DEMO_PIN } from '../shared/examples.js';
import { createApp } from '../server/app.js';
import { temporaryMongo } from '../server/temporary.js';
import { openStore } from '../server/store.js';

const mongo = await temporaryMongo({ sampleData: true });
const store = await openStore(mongo.uri);
const app = createApp({ store, pin: DEMO_PIN, demo: true });
let browser;

const button = (page, name) => page.getByRole('button', { name, exact: true });
const poolOne = page => page.locator('[data-table="pool-1"]');
const dialog = page => page.getByRole('dialog');
async function screenshot(page, name) {
  if (process.env.UPDATE_SCREENSHOTS !== '1') return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: 'docs/' + name + '.png', fullPage: name !== 'staff', animations: 'disabled' });
}

try {
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const customer = await browser.newPage({ viewport: { width: 1380, height: 940 } });
  const staffContext = await browser.newContext({ viewport: { width: 1300, height: 1030 } });
  const staff = await staffContext.newPage();
  const errors = [];
  for (const page of [customer, staff]) {
    page.setDefaultTimeout(12000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    await page.getByText('Live', { exact: true }).waitFor();
    assert.equal(await page.locator('[data-table]').count(), 6);
  }
  await screenshot(customer, 'board');
  await customer.setViewportSize({ width: 390, height: 844 });
  await screenshot(customer, 'mobile');
  assert.ok(await customer.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await customer.getByRole('switch').click();
  assert.equal(await customer.locator('[data-table]').count(), 3);
  await customer.getByRole('button', { name: /^Snooker 3/ }).click();
  assert.equal(await customer.locator('[data-table]').count(), 1);
  await button(customer, 'List view').click();
  await customer.getByRole('button', { name: /^All tables 6/ }).click();
  await customer.getByRole('switch').click();
  await button(customer, 'Grid view').click();
  await poolOne(customer).click();
  await dialog(customer).getByText(/walk-ins/).waitFor();
  await button(customer, 'Back to board').click();
  console.log('PASS: customer filters, table details, list and mobile layout');

  await button(staff, 'Staff login').click();
  await staff.getByLabel('Staff PIN', { exact: true }).fill('123456');
  await button(staff, 'Sign in').click();
  await dialog(staff).getByText(/Incorrect/).waitFor();
  await staff.getByLabel('Staff PIN', { exact: true }).fill(DEMO_PIN);
  await button(staff, 'Sign in').click();
  await button(staff, 'Sign out').waitFor();
  const other = await staffContext.newPage();
  await other.goto(origin);
  await poolOne(other).click();
  await poolOne(staff).click();
  await dialog(staff).getByText('Expected duration').waitFor();
  await screenshot(staff, 'staff');
  await button(staff, 'Custom').click();
  await staff.getByLabel('Minutes', { exact: true }).fill('4');
  assert.ok(await button(dialog(staff), 'Start session').isDisabled());
  await staff.getByLabel('Minutes', { exact: true }).fill('45');
  await button(dialog(staff), 'Start session').click();
  await poolOne(customer).getByText('In play').waitFor();
  await dialog(other).getByText('Table updated').waitFor();
  await button(other, 'View current status').click();
  await button(other, 'End session').waitFor();
  await other.close();
  console.log('PASS: login, custom duration, live second client and stale staff tab');

  await poolOne(staff).click();
  await button(staff, '+15 min').click();
  await dialog(staff).waitFor({ state: 'hidden' });
  const record = (await store.active()).find(row => row.tableId === 'pool-1');
  assert.equal(record.expectedEndAt - record.startedAt, 60 * 60000);
  await customer.context().setOffline(true);
  await customer.getByText(/Live updates paused/).waitFor();
  await poolOne(staff).click();
  await button(staff, 'End session').click();
  await button(staff, 'Confirm end').click();
  await dialog(staff).getByText('Session complete').waitFor();
  await button(staff, 'Done').click();
  await customer.context().setOffline(false);
  await poolOne(customer).getByText('Available', { exact: true }).waitFor();
  await customer.getByText('Live', { exact: true }).waitFor({ timeout: 35000 });
  await button(staff, 'Session history').click();
  await staff.locator('tbody tr').first().waitFor();
  assert.equal(await staff.locator('tbody tr').count(), 6);
  await screenshot(staff, 'history');
  await button(staff, 'Sign out').click();
  await button(staff, 'Staff login').waitFor();
  assert.equal(await staff.locator('tbody').count(), 0);
  assert.deepEqual(errors, []);
  console.log('PASS: extension, checkout, offline recovery, history and logout');
} finally {
  await browser?.close();
  await app.close();
  await store.close();
  await mongo.stop();
}
