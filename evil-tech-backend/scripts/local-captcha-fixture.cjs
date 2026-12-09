const assert = require('node:assert/strict');

// independent fixture answers for the bundled classroom photographs
const acceptedPhotos = new Set([
    'signal-nyc.jpg', 'signal-pigeons.jpg', 'signal-japan.jpg', 'signal-parking.jpg', 'signal-singapore.jpg',
    'bus-quebec.jpg', 'bus-school-van.jpg', 'bus-school-uk.jpg',
    'car-robin.jpg', 'car-morgan.jpg', 'car-isetta.jpg'
]);
const tileAnswers = {
    'gorilla.jpeg': [], 'beans.jpg': [], 'snipin.jpg': [],
    'traffic_terror.jpg': [1, 2, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 18, 19, 20, 21, 22, 24, 25],
    'snow-barn.jpg': [26], 'snow-forest.jpg': [27], 'snow-ice.jpg': [], 'snow-tatry.jpg': []
};

async function solveLocalStages(page, checkWrongAnswers = false) {
    const stage = page.locator('#captcha-stage');
    const verify = page.locator('#captcha-verify-button');
    const kinds = [];
    const galleries = new Set();
    const cards = new Set();

    for (let i = 1; i <= 15; i++) {
        assert.equal(await page.locator('#captcha-progress').textContent(), 'Local challenge ' + i + ' / 15');
        const kind = await stage.getAttribute('data-captcha-kind');
        kinds.push(kind);
        if (kind === 'history') {
            if (checkWrongAnswers) {
                await stage.locator('input').fill('1999');
                await verify.click();
                assert.match(await page.locator('#captcha-status').textContent(), /Incorrect/);
                assert.equal(await stage.locator('.captcha-plane.flight').count(), 0);
            }
            await stage.locator('input').fill('2001');
            await verify.click();
            await stage.locator('.captcha-plane.flight').waitFor();
            continue;
        }
        if (kind === 'sniper' || kind === 'traffic-tiles') {
            const file = await stage.locator('.captcha-tile-grid').getAttribute('data-captcha-file');
            assert.ok(file in tileAnswers);
            const tiles = stage.locator('.captcha-tile');
            assert.equal(await tiles.count(), 36);
            if (checkWrongAnswers) {
                const wrong = [...Array(36).keys()].find(index => !tileAnswers[file].includes(index));
                await tiles.nth(wrong).click();
                await verify.click();
                assert.match(await page.locator('#captcha-status').textContent(), /Incorrect/);
                await tiles.nth(wrong).click();
            }
            for (const index of tileAnswers[file]) {
                await tiles.nth(index).click();
            }
        } else {
            const photos = stage.locator('button[data-captcha-file]');
            const files = await photos.evaluateAll(buttons => buttons.map(button => button.dataset.captchaFile));
            assert.equal(files.length, 4);
            assert.equal(new Set(files).size, 4);
            await page.waitForFunction(() => [...document.querySelectorAll('#captcha-stage img')]
                .every(img => img.complete && img.naturalWidth > 0));
            if (kind !== 'harambe') {
                const fingerprint = kind + ':' + [...files].sort().join(',');
                assert.ok(!galleries.has(fingerprint), 'same gallery repeated');
                galleries.add(fingerprint);
                for (const file of files) {
                    cards.add(file);
                }
            }
            if (checkWrongAnswers) {
                await verify.click();
                assert.match(await page.locator('#captcha-status').textContent(), /Incorrect/);
            }
            const solutions = kind === 'harambe' ? ['gorilla.jpeg'] : files.filter(file => acceptedPhotos.has(file));
            assert.equal(solutions.length, kind === 'harambe' ? 1 : 2);
            for (const file of solutions) {
                await stage.locator('button[data-captcha-file="' + file + '"]').click();
            }
        }
        await verify.click();
    }
    for (let i = 0; i < 12; i += 4) {
        assert.deepEqual(kinds.slice(i, i + 4).sort(), ['bus', 'car', 'sniper', 'traffic']);
    }
    assert.deepEqual(kinds.slice(12), ['traffic-tiles', 'harambe', 'history']);
    assert.ok(cards.size >= 18, 'too little photo variety');
}

module.exports = {solveLocalStages};
