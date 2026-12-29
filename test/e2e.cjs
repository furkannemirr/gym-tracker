// Browser walkthrough. Needs Playwright: node test/e2e.cjs [screenshot folder]
const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), shots = process.argv[2];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { // same sub-folder layout as GitHub Pages
  let p = new URL(q.url, 'http://x').pathname.replace(/^\/gym-tracker\//, '/');
  if (p === '/') p = '/index.html';
  const f = path.join(root, p);
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(fs.readFileSync(f));
});
(async () => {
  await new Promise(r => server.listen(0, r));
  const url = `http://localhost:${server.address().port}/gym-tracker/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'], acceptDownloads: true });
  const errors = [];
  let page;
  const watch = async () => {
    page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => m.type() === 'error' && errors.push(m.text()));
    page.on('dialog', d => d.accept());
    await page.goto(url);
    await page.waitForSelector('h1');
  };
  const act = (a, extra = '') => page.locator(`[data-act="${a}"]${extra}`);
  const shot = async n => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }); };
  const fits = async n => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n} scrolls sideways`);
  const text = sel => page.locator(sel).first().innerText();
  try {
    await watch();
    assert.equal(await page.locator('.day').count(), 3);
    assert.match(await text('.day.next'), /Back & Chest/);
    await fits('home'); await shot('1-home');

    // log sets
    await act('start').first().click();
    await act('toggle-ex', '[data-id="bench-press"]').click();
    await act('log').click();
    assert.match(await page.locator('#toast').textContent(), /weight/);
    await page.fill('#f-w', '80,5');
    await page.fill('#f-r', '8');
    await act('step', '[data-for="f-w"][data-n="2.5"]').click();
    await act('rir', '[data-n="1"]').click();
    await act('log').click(); await act('log').click().catch(() => {}); // double tap logs once
    assert.equal(await page.locator('.sets li').count(), 1);
    assert.match(await text('.sets li'), /83 kg × 8[\s\S]*1 RIR/);
    assert.match(await text('#timer .clock'), /2:(30|29)/);
    await act('rest-add', '[data-n="15"]').click();
    assert.match(await text('#timer .clock'), /2:4/);
    await fits('logging'); await shot('2-logging');

    // app closed mid-workout
    await page.waitForTimeout(300);
    await page.close(); await watch();
    assert.match(await text('#timer .clock'), /2:/);
    await act('toggle-ex', '[data-id="bench-press"]').click();
    assert.equal(await page.locator('.sets li').count(), 1);

    // correct a set, then dismiss a sheet and keep logging
    await act('edit-set').click();
    await page.fill('#sheet #f-r', '0'); await act('save-set').click();
    assert.match(await page.locator('#sheet #toast').textContent(), /Reps/);
    await page.fill('#sheet #f-r', '9'); await shot('3-edit'); await act('save-set').click();
    assert.match(await text('.sets li'), /× 9/);
    await act('edit-set').click(); await act('close-sheet').click();
    await page.waitForSelector('main #f-w');
    await act('log').click();
    await page.waitForFunction(() => document.querySelectorAll('.sets li').length === 2);

    // assisted bodyweight
    await act('toggle-ex', '[data-id="pull-up"]').click();
    for (let i = 0; i < 4; i++) await act('step', '[data-for="f-w"][data-n="-2.5"]').click();
    await page.waitForTimeout(700);
    await act('log').click();
    assert.match(await text('.sets li'), /BW − 10 kg/);

    // timer reaching zero
    await page.evaluate(() => { const r = JSON.parse(localStorage['gym-tracker-rest']); r.endAt = Date.now() + 1200; localStorage['gym-tracker-rest'] = JSON.stringify(r); });
    await page.reload();
    await page.waitForSelector('#timer.done'); await shot('4-rest-over');
    await act('rest-stop').click();
    await act('finish').click();
    assert.match(await text('.day.next'), /Shoulders/);

    // offline: the app itself must open with no network
    await page.evaluate(() => navigator.serviceWorker.ready);
    await ctx.setOffline(true); server.closeAllConnections(); await new Promise(r => server.close(r));
    await page.close(); await watch();
    await act('start').first().click();
    await act('toggle-ex', '[data-id="bench-press"]').click();
    assert.match(await text('.last'), /83 kg × 9 @ 1/);
    assert.equal(await page.inputValue('#f-w'), '83');
    await shot('5-last-session');
    await page.waitForTimeout(700); await act('log').click();

    // new exercise during a workout
    await act('add-ex').click(); await act('new-ex').click();
    await page.fill('#e-name', '<b>Odd & "quoted"</b>'); await fits('exercise sheet'); await shot('6-exercise'); await act('save-ex').click();
    await page.waitForSelector('text=<b>Odd & "quoted"</b>');
    await act('finish').click();
    await page.waitForSelector('.day');

    // a realistic amount of history, imported through the real import button
    const L = await import('../logic.js'), d = L.defaultData(), now = Date.now();
    for (let w = 0; w < 10; w++) d.templates.forEach((t, k) => {
      const start = now - (10 - w) * 7 * L.DAY + k * 2 * L.DAY;
      d.sessions.push({ id: `s${w}-${k}`, templateId: t.id, name: t.name, start, end: start + 36e5, entries: t.exerciseIds.slice(0, 6).map(exId => ({ exId, sets: [0, 1, 2].map(i => ({ w: exId === 'pull-up' ? 5 : 70 + 2.5 * Math.floor(w * .8), r: 9 - i + w % 2, rir: 2 - Math.min(i, 1), t: start })) })) });
    });
    const file = path.join(shots || require('os').tmpdir(), 'backup-test.json');
    fs.writeFileSync(file, L.toBackup(d, now));
    await act('tab', '[data-tab="settings"]').click(); await fits('settings');
    await page.setInputFiles('#import-file', file);
    await page.waitForFunction(() => /restored/.test(document.querySelector('#toast').textContent));
    await act('tab', '[data-tab="history"]').click();
    assert.equal(await page.locator('.row').count(), 30); await shot('7-history');
    await act('tab', '[data-tab="progress"]').click();
    await page.selectOption('#pick-ex', 'bench-press');
    await page.locator('.chart svg').click({ position: { x: 200, y: 90 } });
    await page.waitForTimeout(3000);
    await fits('progress'); await shot('8-progress');
    await page.selectOption('#pick-ex', 'pull-up'); await act('metric', '[data-id="added"]').click();

    // a damaged file changes nothing; export gives back what was stored
    fs.writeFileSync(file, '{"app":"gym-tracker"}'); await page.setInputFiles('#import-file', file);
    await page.waitForTimeout(200);
    await act('tab', '[data-tab="settings"]').click();
    const [dl] = await Promise.all([page.waitForEvent('download'), act('export').click()]);
    assert.deepEqual(L.newestFirst(L.parseBackup(fs.readFileSync(await dl.path(), "utf8")).sessions), L.newestFirst(d.sessions));
    fs.unlinkSync(file);

    // edit a training day; delete from history; still there after reopening
    await act('open-template').first().click(); await shot('9-day');
    await act('move', '[data-i="0"][data-n="1"]').click();
    await act('remove-ex', '[data-i="11"]').click();
    await fits('day');
    await act('tab', '[data-tab="history"]').click(); await act('open-session').first().click(); await act('delete-session').click();
    await page.waitForTimeout(200);
    await page.close(); await watch();
    assert.match(await text('.day'), /11 exercises/);
    await act('tab', '[data-tab="history"]').click();
    assert.equal(await page.locator('.row').count(), 29);
    assert.deepEqual(errors, []);
    console.log('All browser checks passed');
  } catch (e) { await shot('failure'); console.error(e, errors); process.exitCode = 1; }
  await browser.close(); server.close();
})();
