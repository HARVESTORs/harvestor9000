const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const {solveLocalStages} = require('./local-captcha-fixture.cjs');

const base = process.argv[2] || 'http://127.0.0.1:8080';

async function main() {
    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || undefined
    });
    try {
        const page = await browser.newPage();
        const errors = [];
        const deletes = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('request', request => {
            if (request.method() === 'DELETE') {
                deletes.push(request.headers()['idempotency-key']);
            }
        });

        // use a deterministic randomized deck in the browser fixture
        await page.addInitScript(() => { Math.random = () => 0; });
        await page.goto(base + '/index.html');
        await page.locator('[data-add="phone-emperor"]').waitFor();
        assert.equal(await page.locator('[data-add]').count(), 6);

        const token = await page.evaluate(() => sessionStorage.getItem('eviltech_token'));
        assert.ok(token);
        assert.ok(!(await page.locator('#apiLog').textContent()).includes(token));

        await page.locator('[data-add="phone-emperor"]').click();
        await page.waitForFunction(() => document.getElementById('cartCount').textContent === '1');
        await page.locator('#cartBtn').click();
        await page.locator('[data-remove-captcha]').click();
        await page.locator('#captcha.open').waitFor();
        await page.locator('#captcha-cancel-button').click();
        await page.locator('#cartDrawer.open').waitFor();
        assert.equal(deletes.length, 0);
        assert.equal(await page.locator('#cartCount').textContent(), '1');

        await page.locator('[data-remove-captcha]').click();
        const buyKeys = [];
        await page.route('**/api/cart/items', async route => {
            if (route.request().method() !== 'POST') {
                return route.continue();
            }
            buyKeys.push(route.request().headers()['idempotency-key']);
            const response = await route.fetch();
            if (buyKeys.length === 1) {
                // the server applied the addition, but the client did not receive confirmation
                return route.fulfill({status: 503, json: {message: 'Fixture interrupted response'}});
            }
            return route.fulfill({response});
        });
        await page.locator('#captcha-buy-more-button').click();
        await page.waitForFunction(() => document.getElementById('captcha-status').textContent.includes('Fixture interrupted'));
        await page.locator('#captcha-buy-more-button').click();
        await page.waitForFunction(() => document.getElementById('cartCount').textContent === '2');
        assert.equal(buyKeys.length, 2);
        assert.equal(buyKeys[0], buyKeys[1]);
        await page.unroute('**/api/cart/items');
        await page.locator('#cartDrawer.open').waitFor();
        assert.equal(deletes.length, 0);
        const beforeRemoval = await page.request.get(base + '/api/ledger', {headers: {Authorization: 'Bearer ' + token}});
        assert.equal((await beforeRemoval.json()).entries.length, 0);

        await page.locator('[data-remove-captcha]').click();
        await solveLocalStages(page, true);
        assert.equal(deletes.length, 0);
        await page.getByRole('button', {name: 'Confirm removal'}).click();
        await page.waitForFunction(() => document.getElementById('cartCount').textContent === '0');
        await page.locator('#cartDrawer.open').waitFor();
        await page.locator('#captcha.open').waitFor({state: 'detached'});
        assert.equal(deletes.length, 1);
        assert.match(deletes[0], /^[A-Za-z0-9_-]{8,80}$/);
        assert.ok(await page.locator('body').evaluate(body => !body.classList.contains('scroll-disabled')));

        // we use the actual backend ledger to check that the mock removal fee was recorded once
        const ledger = await page.request.get(base + '/api/ledger', {headers: {Authorization: 'Bearer ' + token}});
        assert.ok(ledger.ok());
        const entries = (await ledger.json()).entries;
        assert.equal(entries.length, 1);
        assert.equal(entries[0].kind, 'DIGITAL_RESTOCKING_FEE');

        await page.locator('#closeCart').click();
        await page.locator('[data-view="phone-emperor"]').click();
        await page.locator('#productModal.open').waitFor();
        await page.locator('#modalAddBtn').click();
        await page.waitForFunction(() => document.getElementById('cartCount').textContent === '1');
        await page.locator('#productModal [data-close-modal]').click();
        await page.locator('#cartBtn').click();
        await page.locator('#checkoutOpenBtn').click();
        await page.locator('#includePremium').uncheck();
        await page.locator('#quoteBtn').click();
        await page.locator('#commitCheckoutBtn').click();
        await page.waitForFunction(() => document.getElementById('cartCount').textContent === '0');

        const orders = await page.request.get(base + '/api/orders', {headers: {Authorization: 'Bearer ' + token}});
        assert.ok(orders.ok());
        const receipts = (await orders.json()).orders;
        assert.equal(receipts.length, 1);
        assert.equal(receipts[0].status, 'SIMULATED_ORDER');
        assert.equal(receipts[0].quote.premiumSelected, false);
        assert.deepEqual(errors, []);
        await page.goto(base + '/solution_generator.html');
        await page.getByRole('button', {name: 'Tile 0', exact: true}).click();
        assert.equal(await page.locator('#solution').textContent(), '[0]');
        await page.locator('#image').selectOption('beans.jpg');
        assert.equal(await page.locator('#solution').textContent(), '[]');
        console.log('storefront smoke test passed');
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
