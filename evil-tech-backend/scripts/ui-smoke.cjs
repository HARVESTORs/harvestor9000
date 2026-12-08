const assert = require('node:assert/strict');
const { chromium } = require('playwright');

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

        // choose the gorilla asset for the deterministic offline puzzle fixture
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
        await page.locator('.captcha-tile').first().click();
        await page.locator('#captcha-verify-button').click();
        assert.match(await page.locator('#captcha-status').textContent(), /Incorrect/);
        assert.equal(deletes.length, 0);
        await page.locator('.captcha-tile').first().click();
        await page.locator('#captcha-verify-button').click();
        await page.locator('#captcha-stage img[alt="Gorilla"]').click();
        await page.locator('#captcha-verify-button').click();
        await page.locator('#captcha-stage input').fill('1999');
        await page.locator('#captcha-verify-button').click();
        assert.match(await page.locator('#captcha-status').textContent(), /Incorrect/);
        await page.locator('#captcha-stage input').fill('2001');
        await page.locator('#captcha-verify-button').click();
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
