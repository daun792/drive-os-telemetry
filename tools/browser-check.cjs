// Isolated browser QA; no live user accounts or external API calls.
const { chromium } = require(process.env.PJT5_PLAYWRIGHT_PATH || process.argv[2] || 'playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'docs', 'screenshots');
fs.mkdirSync(output, { recursive: true });
const base = process.env.PJT5_TEST_URL || process.argv[4] || 'http://127.0.0.1:5173';

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PJT5_BROWSER_PATH || process.argv[3] || undefined });
  try {
    const context = await browser.newContext({ viewport: { width: 1500, height: 1000 }, locale: 'ko-KR' });
    await context.route('**/config.js', (route) => route.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(root, 'config.example.js'), 'utf8') }));
    // QA is deliberately offline for APIs; app's own no-config/error states stay real.
    await context.route('https://**', (route) => route.abort());
    const page = await context.newPage();
    const errors = [];
    const consoleErrors = [];
    const failedRequests = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
    page.on('requestfailed', (request) => failedRequests.push({ url: request.url(), failure: request.failure() }));
    await page.goto(base);
    if (process.argv.includes('--diagnose')) {
      await page.waitForTimeout(1000);
      console.log(JSON.stringify({ url: page.url(), title: await page.title(), errors, consoleErrors, failedRequests, body: (await page.locator('body').innerText()).slice(0, 1000) }, null, 2));
      await page.screenshot({ path: path.join(root, 'tmp', 'production-diagnostic.png') });
      return;
    }
    await page.getByRole('heading', { name: /오늘도 기분 좋은 주행/ }).waitFor();
    await page.screenshot({ path: path.join(output, '01-home.png') });

    await page.goto(`${base}/#/logs`);
    await page.getByRole('heading', { name: /주행 데이터 시각화/ }).waitFor();
    await page.locator('.result-caption').filter({ hasText: '144' }).waitFor();
    assert.equal(await page.locator('canvas').count(), 4);
    await page.screenshot({ path: path.join(output, '02-visualization.png') });
    await page.getByLabel('사용자', { exact: true }).selectOption('demo_daeun');
    await page.getByLabel('시작일', { exact: true }).fill('2026-10-15');
    await page.getByLabel('종료일', { exact: true }).fill('2026-10-15');
    await page.locator('.result-caption').filter({ hasText: '24' }).waitFor();
    assert.match(await page.locator('.result-caption').innerText(), /사용자 1명/);
    await page.getByLabel('로그 레벨', { exact: true }).selectOption('ERROR');
    await page.locator('.result-caption').filter({ hasText: '조회 1건' }).waitFor();
    await page.screenshot({ path: path.join(output, '03-filters.png') });
    await page.locator('.analysis-card').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(output, '04-anomaly.png') });
    await page.getByLabel('시작일', { exact: true }).fill('2026-10-16');
    await page.getByText('종료일은 시작일보다 빠를 수 없습니다.').waitFor();
    assert.match(await page.locator('.result-caption').innerText(), /조회 0건/);
    await page.getByLabel('필터 초기화').click();
    await page.getByLabel('데이터 소스').selectOption('sample');
    await page.locator('.result-caption').filter({ hasText: '2,665' }).waitFor();
    assert.match(await page.locator('.metric-card').nth(1).innerText(), /데이터 없음/);
    assert.match(await page.locator('.metric-card').nth(3).innerText(), /데이터 없음/);
    await page.locator('#mainContent').evaluate((element) => { element.scrollTop = 0; });
    await page.screenshot({ path: path.join(output, '05-pjt4-sample.png') });
    await page.getByLabel('데이터 소스').selectOption('local');
    await page.getByText('아직 저장된 로그가 없습니다. 로그를 업로드하거나 데이터 소스를 선택하세요.').waitFor();
    const upload = '[2026-10-15 09:00:00 | qa_driver | WARN | Speed=101 km/h Accel=3.1 m/s² EngineTemp=111 °C\n[2026-10-15 09:01:00 | qa_driver | INFO | Speed=0 km/h Accel=0 m/s²\n[2026-02-30 12:00:00 | qa_driver | INFO | Speed=200 km/h';
    await page.getByLabel('주행 로그 파일').setInputFiles({ name: 'qa-driving.txt', mimeType: 'text/plain', buffer: Buffer.from(upload) });
    await page.getByRole('button', { name: '검사한 로그 저장' }).click();
    await page.locator('.result-caption').filter({ hasText: '조회 2건' }).waitFor();
    assert.match(await page.locator('.metric-card').first().innerText(), /101/);
    await page.locator('.excluded-records summary').filter({ hasText: '1건' }).waitFor();
    await page.screenshot({ path: path.join(output, '06-local-upload.png') });
    await page.reload();
    await page.locator('.result-caption').filter({ hasText: '조회 2건' }).waitFor();
    await page.getByLabel('데이터 소스').selectOption('demo');
    await page.locator('.result-caption').filter({ hasText: '144' }).waitFor();
    await page.locator('.log-list').scrollIntoViewIfNeeded();
    await page.locator('.detail-button').first().click();
    await page.getByRole('heading', { name: '로그 원문 상세' }).waitFor();
    await page.screenshot({ path: path.join(output, '07-raw-log-detail.png') });
    await page.getByLabel('로그 상세 닫기').click();

    for (const [route, title, filename] of [
      ['report', '기록에서 찾는 운전 습관', '08-report.png'],
      ['profiles', /누가 운전하시나요/, '09-profiles.png'],
      ['login', /다시 만나 반가워요/, '10-login.png'],
      ['signup', /새 드라이버 프로필/, '11-signup.png'],
      ['navigation', /어디로 떠날까요/, '12-navigation.png'],
      ['weather', /날씨/, '13-weather.png'],
    ]) {
      await page.goto(`${base}/#/${route}`);
      await page.getByRole('heading', { name: typeof title === 'string' ? new RegExp(title) : title }).first().waitFor();
      assert.match(await page.locator('.app-content h1').first().innerText(), typeof title === 'string' ? new RegExp(title) : title);
      await page.screenshot({ path: path.join(output, filename) });
    }
    await page.goto(`${base}/#/chat`);
    await page.waitForURL('**/#/profiles');
    await page.screenshot({ path: path.join(output, '14-chat-guest-guard.png') });
    await page.goto(`${base}/#/admin`);
    await page.waitForURL('**/#/settings');
    await page.getByRole('button', { name: '화면·지도' }).click();
    await page.getByRole('combobox').filter({ has: page.locator('option[value="light"]') }).selectOption('light');
    await page.locator('.tablet[data-theme="light"]').waitFor();
    await page.screenshot({ path: path.join(output, '15-settings-light.png') });
    await page.goto(`${base}/#/logs`);
    await page.locator('canvas').first().waitFor();
    await page.screenshot({ path: path.join(output, '16-visualization-light.png') });

    await page.setViewportSize({ width: 430, height: 932 });
    await page.goto(`${base}/#/settings`);
    await page.getByRole('button', { name: '화면·지도' }).click();
    await page.getByRole('combobox').filter({ has: page.locator('option[value="dark"]') }).selectOption('dark');
    await page.goto(`${base}/#/logs`);
    await page.locator('canvas').first().waitFor();
    await page.locator('.toast-message').waitFor({ state: 'hidden', timeout: 7000 });
    await page.screenshot({ path: path.join(output, '17-mobile-visualization.png') });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.goto(`${base}/#/profiles`);
    await page.locator('.app-content h1').first().waitFor();
    await page.screenshot({ path: path.join(output, '18-mobile-profiles.png') });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.goto(`${base}/#/logs`);
    await page.locator('.chart-card').first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(output, '19-mobile-charts.png') });
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ status: 'PASS', browser: 'Edge / Chromium', assertions: 'All routes, four Chart.js canvases, composed filters, KST invalid range, missing sensors, invalid source time excluded, IndexedDB upload/reload, raw detail, guest/admin guards, theme, responsive width', pageErrors: errors, screenshots: 19 }, null, 2));
    await context.close();
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
