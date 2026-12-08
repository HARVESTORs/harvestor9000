const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const base = process.argv[2] || 'http://127.0.0.1:8080';
const providers = ['RECAPTCHA', 'HCAPTCHA', 'TURNSTILE', 'FRIENDLY', 'GEETEST', 'YANDEX'];

const widgetFixture = `
function checkbox(container, callback) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Complete test widget';
    button.onclick = callback;
    container.append(button);
    return 0;
}
`;

const sdkFixtures = {
    'www.google.com': widgetFixture + `
        window.grecaptcha = {render: (element, options) => checkbox(element, () => options.callback('fixture-token')), reset() {}};
        harvestorGoogleReady();
    `,
    'js.hcaptcha.com': widgetFixture + `
        window.hcaptcha = {render: (element, options) => checkbox(element, () => options.callback('fixture-token')), remove() {}};
        harvestorHcaptchaReady();
    `,
    'challenges.cloudflare.com': widgetFixture + `
        window.turnstile = {render: (element, options) => checkbox(element, () => options.callback('fixture-token')), remove() {}};
        harvestorTurnstileReady();
    `,
    'cdn.jsdelivr.net': widgetFixture + `
        export class FriendlyCaptchaSDK {
            createWidget(options) {
                checkbox(options.element, () => options.element.dispatchEvent(new CustomEvent('frc:widget.complete', {detail: {response: 'fixture-token'}})));
                return {destroy() {}};
            }
        }
    `,
    'static.geetest.com': widgetFixture + `
        window.initGeetest4 = (options, callback) => {
            const handle = {
                appendTo(element) { checkbox(element, () => this.success()); return this; },
                onSuccess(success) { this.success = success; return this; },
                onError() { return this; },
                getValidate() { return {lot_number: 'lot', captcha_output: 'output', pass_token: 'pass', gen_time: '42'}; },
                destroy() {}
            };
            callback(handle);
        };
    `,
    'smartcaptcha.cloud.yandex.ru': widgetFixture + `
        window.smartCaptcha = {
            render: (element, options) => checkbox(element, () => options.callback('fixture-token')),
            subscribe() { return () => {}; }, destroy() {}
        };
        harvestorYandexReady();
    `
};

async function main() {
    const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
    try {
        const page = await browser.newPage();
        const errors = [];
        const loaded = [];
        const verified = [];
        let failures = 0;
        let cancelCount = 0;
        let completed = 0;
        let line;
        let count = 0;
        const id = 'fixture-captcha-run';

        const progress = () => ({
            id, verified: count, total: providers.length,
            next: count === providers.length ? null : {
                provider: providers[count], label: providers[count], siteKey: 'fixture-public-key'
            }
        });
        page.on('pageerror', e => errors.push(e.message));
        await page.addInitScript(() => { Math.random = () => 0; });

        // these routes are browser test fixtures, not real provider challenges or a production bypass
        await page.route(/^https:\/\//, async route => {
            const url = new URL(route.request().url());
            const script = sdkFixtures[url.hostname];
            assert.ok(script, 'Unexpected external network request: ' + url.hostname);
            if (url.hostname === 'js.hcaptcha.com') {
                assert.equal(url.searchParams.get('recaptchacompat'), 'off');
            }
            loaded.push(url.hostname);
            await route.fulfill({status: 200, contentType: 'application/javascript',
                headers: {'Access-Control-Allow-Origin': '*'}, body: script});
        });
        await page.route('**/api/captcha/providers', route => route.fulfill({json: providers}));
        await page.route('**/api/captcha/start/*', route => {
            line = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop());
            count = 0;
            return route.fulfill({json: progress()});
        });
        await page.route('**/api/captcha/' + id + '/cancel', route => {
            cancelCount++;
            return route.fulfill({status: 204});
        });
        await page.route('**/api/captcha/' + id + '/verify', route => {
            const proof = route.request().postDataJSON();
            assert.equal(proof.provider, providers[count]);
            if (proof.provider === 'GEETEST') {
                assert.deepEqual(proof, {provider: 'GEETEST', lotNumber: 'lot', captchaOutput: 'output', passToken: 'pass', genTime: '42'});
            } else {
                assert.equal(proof.token, 'fixture-token');
            }
            if (count === 0 && failures++ === 0) {
                return route.fulfill({status: 422, json: {message: 'Fixture rejection'}});
            }
            verified.push(proof.provider);
            count++;
            return route.fulfill({json: progress()});
        });
        await page.route('**/api/captcha/' + id + '/complete', async route => {
            assert.equal(count, providers.length);
            completed++;
            const response = await page.request.delete(base + '/api/cart/items/' + encodeURIComponent(line), {
                headers: {Authorization: route.request().headers().authorization, 'Idempotency-Key': id}
            });
            await route.fulfill({response});
        });

        await page.goto(base + '/index.html');
        await page.locator('[data-add="phone-emperor"]').click();
        await page.waitForFunction(() => document.getElementById('cartCount').textContent === '1');
        await page.locator('#cartBtn').click();

        async function localStages() {
            await page.locator('[data-remove-captcha]').click();
            await page.getByRole('button', {name: 'Verify', exact: true}).click();
            await page.locator('#captcha-stage img[alt="Gorilla"]').click();
            await page.getByRole('button', {name: 'Verify', exact: true}).click();
            await page.locator('#captcha-stage input').fill('2001');
            await page.getByRole('button', {name: 'Verify', exact: true}).click();
            await page.getByRole('button', {name: 'Start online challenges'}).waitFor();
        }

        await localStages();
        assert.equal(loaded.length, 0);
        await page.getByRole('button', {name: 'Start online challenges'}).click();
        await page.getByRole('button', {name: 'Complete test widget'}).waitFor();
        await page.locator('#captcha-cancel-button').click();
        await page.locator('#cartDrawer.open').waitFor();
        assert.equal(await page.locator('#cartCount').textContent(), '1');
        await page.waitForFunction(() => document.querySelector('#apiLog').textContent.includes('/cancel'));
        assert.equal(cancelCount, 1);

        await localStages();
        await page.getByRole('button', {name: 'Start online challenges'}).click();
        await page.getByRole('button', {name: 'Complete test widget'}).click();
        await page.getByRole('button', {name: 'Retry challenge'}).click();
        for (const [index, provider] of providers.entries()) {
            await page.waitForFunction(label => document.getElementById('captcha-title').textContent === label, provider);
            await page.getByRole('button', {name: 'Complete test widget'}).click();
            await page.waitForFunction(([expected, n]) => {
                const title = document.getElementById('captcha-title').textContent;
                const current = document.getElementById('captcha-progress').textContent;
                return n === 6 ? title === 'Verification complete' : current === 'Online challenge ' + (n + 1) + ' / 6';
            }, [provider, index + 1]);
        }
        assert.deepEqual(verified, providers);
        assert.equal(loaded.length, 6);
        assert.equal(completed, 0);
        await page.getByRole('button', {name: 'Confirm removal'}).click();
        await page.waitForFunction(() => document.getElementById('cartCount').textContent === '0');
        assert.equal(completed, 1);
        const token = await page.evaluate(() => sessionStorage.getItem('eviltech_token'));
        const ledger = await page.request.get(base + '/api/ledger', {headers: {Authorization: 'Bearer ' + token}});
        assert.equal((await ledger.json()).entries.length, 1);
        assert.deepEqual(errors, []);
        console.log('six-provider browser fixture passed');
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
