(() => {
    const {originals, galleries, snow} = CaptchaData;
    const imagePath = file => 'captcha/images/' + file;

    function shuffled(items) {
        const result = [...items];
        for (let i = result.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [result[i], result[j]] = [result[j], result[i]];
        }
        return result;
    }

    function imagePuzzle(container, image, prompt) {
        const selected = new Set();
        const grid = document.createElement('div');
        grid.className = 'captcha-tile-grid';
        grid.dataset.captchaFile = image.file;
        grid.style.backgroundImage = 'url("' + imagePath(image.file) + '")';
        grid.setAttribute('role', 'group');
        grid.setAttribute('aria-label', prompt);
        for (let i = 0; i < 36; i++) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'captcha-tile';
            button.setAttribute('aria-label', 'Row ' + (Math.floor(i / 6) + 1) + ', column ' + (i % 6 + 1));
            button.setAttribute('aria-pressed', 'false');
            button.onclick = () => {
                if (selected.has(i)) {
                    selected.delete(i);
                } else {
                    selected.add(i);
                }
                button.setAttribute('aria-pressed', String(selected.has(i)));
            };
            grid.append(button);
        }
        container.replaceChildren(grid);
        return () => selected.size === image.solution.length && image.solution.every(i => selected.has(i));
    }

    function photoPuzzle(container, images, answers, single) {
        const selected = new Set();
        const grid = document.createElement('div');
        grid.className = 'captcha-photos';
        for (const image of shuffled(images)) {
            const button = document.createElement('button');
            const photo = document.createElement('img');
            button.type = 'button';
            button.dataset.captchaFile = image.file;
            button.setAttribute('aria-pressed', 'false');
            photo.src = imagePath(image.file);
            photo.alt = image.label;
            button.append(photo);
            button.onclick = () => {
                const wasSelected = selected.has(image.file);
                if (single) {
                    selected.clear();
                }
                if (wasSelected) {
                    selected.delete(image.file);
                } else {
                    selected.add(image.file);
                }
                for (const other of grid.children) {
                    other.setAttribute('aria-pressed', String(selected.has(other.dataset.captchaFile)));
                }
            };
            grid.append(button);
        }
        container.replaceChildren(grid);
        return () => selected.size === answers.length && answers.every(file => selected.has(file));
    }

    function historyPuzzle(container) {
        const scene = document.createElement('div');
        scene.className = 'captcha-history-scene';
        const photo = document.createElement('img');
        photo.src = imagePath('september-11.svg');
        photo.alt = 'Illustration of the Twin Towers in remembrance of September 11';
        photo.className = 'captcha-history-image';
        const plane = document.createElement('img');
        plane.src = imagePath('plane.svg');
        plane.alt = '';
        plane.className = 'captcha-plane';
        scene.append(photo, plane);
        const label = document.createElement('label');
        label.textContent = 'Year of the September 11 attacks ';
        const input = document.createElement('input');
        input.type = 'text';
        input.inputMode = 'numeric';
        input.maxLength = 4;
        input.autocomplete = 'off';
        input.placeholder = 'YYYY';
        label.append(input);
        container.replaceChildren(scene, label);
        return () => input.value.trim() === '2001';
    }

    async function playHistoryAnimation(container) {
        const plane = container.querySelector('.captcha-plane');
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            return;
        }
        plane.classList.add('flight');
        await new Promise(resolve => setTimeout(resolve, 1200));
    }

    function localDeck() {
        const deck = [];
        const snowImages = shuffled(snow);
        const pools = galleries.map(category => ({
            category, yes: shuffled(category.yes), no: shuffled(category.no)
        }));

        // three shuffled rounds, rotating the image pools to avoid identical grids
        for (let round = 0; round < 3; round++) {
            const stages = pools.map(({category, yes, no}) => {
                const accepted = [yes[round % yes.length], yes[(round + 1) % yes.length]];
                const rejected = [no[round % no.length], no[(round + 1) % no.length]];
                return {
                    kind: category.kind, title: category.title, prompt: category.prompt,
                    render: container => photoPuzzle(container, [...accepted, ...rejected],
                        accepted.map(image => image.file), false)
                };
            });
            const image = snowImages[round];
            const prompt = 'Find the added, fictional winter-camouflaged figure. Select tiles containing it; if there is none, select nothing.';
            stages.push({
                kind: 'sniper', title: 'Sniper check', prompt,
                render: container => imagePuzzle(container, image, prompt)
            });
            deck.push(...shuffled(stages));
        }

        const traffic = originals[Math.floor(Math.random() * originals.length)];
        const prompt = 'Select all tiles containing traffic signal lamps or their hoods. If there are none, select nothing.';
        deck.push({
            kind: 'traffic-tiles', title: 'One more traffic light check', prompt,
            render: container => imagePuzzle(container, traffic, prompt)
        }, {
            kind: 'harambe', title: 'Harambe memorial check',
            prompt: 'Select the gorilla (Harambe’s species). The photo is illustrative.',
            render: container => photoPuzzle(container, originals, ['gorilla.jpeg'], true)
        }, {
            kind: 'history', title: '9/11 history check',
            prompt: 'Enter the year of the September 11 attacks.', render: historyPuzzle
        });
        return deck;
    }

    const scripts = new Map();

    function loadScript(name, url, ready, callback) {
        if (ready()) {
            return Promise.resolve();
        }
        if (scripts.has(name)) {
            return scripts.get(name);
        }
        const promise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            let timer;
            const finish = error => {
                clearTimeout(timer);
                if (error) {
                    script.remove();
                    reject(error);
                } else {
                    resolve();
                }
            };
            const onReady = () => {
                if (ready()) {
                    finish();
                } else {
                    finish(new Error('Verification SDK not ready'));
                }
            };
            if (callback) {
                window[callback] = onReady;
            } else {
                script.onload = onReady;
            }
            script.onerror = () => finish(new Error('Verification SDK failed to load'));
            script.async = true;
            script.src = url;
            timer = setTimeout(() => finish(new Error('Verification SDK timed out')), 15000);
            document.head.append(script);
        });
        scripts.set(name, promise);
        promise.catch(() => scripts.delete(name));
        return promise;
    }

    let friendlySdk;
    async function mount(widget, container, success, failure) {
        const mountNode = document.createElement('div');
        container.replaceChildren(mountNode);
        const sitekey = widget.siteKey;
        const token = value => {
            if (mountNode.isConnected && typeof value === 'string' && value) {
                success({provider: widget.provider, token: value});
            }
        };
        const failed = () => {
            if (mountNode.isConnected) {
                failure('Challenge expired or unavailable. Retry this stage.');
            }
        };
        // every SDK loads only after the student opts in to external services
        switch (widget.provider) {
            case 'RECAPTCHA': {
                await loadScript('google',
                    'https://www.google.com/recaptcha/api.js?onload=harvestorGoogleReady&render=explicit',
                    () => typeof window.grecaptcha?.render === 'function', 'harvestorGoogleReady');
                if (!mountNode.isConnected) { return () => {}; }
                const id = grecaptcha.render(mountNode, {
                    sitekey, callback: token, 'expired-callback': failed, 'error-callback': failed
                });
                return () => grecaptcha.reset(id);
            }
            case 'HCAPTCHA': {
                await loadScript('hcaptcha',
                    'https://js.hcaptcha.com/1/api.js?onload=harvestorHcaptchaReady&render=explicit&recaptchacompat=off',
                    () => typeof window.hcaptcha?.render === 'function', 'harvestorHcaptchaReady');
                if (!mountNode.isConnected) { return () => {}; }
                const id = hcaptcha.render(mountNode, {
                    sitekey, callback: token, 'expired-callback': failed, 'error-callback': failed
                });
                return () => hcaptcha.remove(id);
            }
            case 'TURNSTILE': {
                await loadScript('turnstile',
                    'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=harvestorTurnstileReady',
                    () => typeof window.turnstile?.render === 'function', 'harvestorTurnstileReady');
                if (!mountNode.isConnected) { return () => {}; }
                const id = turnstile.render(mountNode, {
                    sitekey, action: 'cart_remove', callback: token,
                    'expired-callback': failed, 'error-callback': failed
                });
                return () => turnstile.remove(id);
            }
            case 'FRIENDLY': {
                if (!friendlySdk) {
                    let timer;
                    try {
                        const {FriendlyCaptchaSDK} = await Promise.race([
                            import('https://cdn.jsdelivr.net/npm/@friendlycaptcha/sdk@1.1.5/sdk.js'),
                            new Promise((_, reject) => {
                                timer = setTimeout(() => reject(new Error('Verification SDK timed out')), 15000);
                            })
                        ]);
                        friendlySdk = new FriendlyCaptchaSDK();
                    } finally {
                        clearTimeout(timer);
                    }
                }
                if (!mountNode.isConnected) { return () => {}; }
                mountNode.addEventListener('frc:widget.complete', event => token(event.detail.response));
                mountNode.addEventListener('frc:widget.error', failed);
                mountNode.addEventListener('frc:widget.expire', failed);
                const handle = friendlySdk.createWidget({element: mountNode, sitekey, startMode: 'none'});
                return () => handle.destroy();
            }
            case 'GEETEST': {
                await loadScript('geetest', 'https://static.geetest.com/v4/gt4.js',
                    () => typeof window.initGeetest4 === 'function');
                if (!mountNode.isConnected) { return () => {}; }
                let handle;
                window.initGeetest4({captchaId: sitekey, product: 'popup', protocol: 'https://'}, instance => {
                    handle = instance;
                    if (!mountNode.isConnected) {
                        instance.destroy();
                        return;
                    }
                    instance.appendTo(mountNode).onSuccess(() => {
                        if (!mountNode.isConnected) { return; }
                        const proof = instance.getValidate();
                        if (!proof) { failed(); return; }
                        success({provider: widget.provider, lotNumber: proof.lot_number,
                            captchaOutput: proof.captcha_output, passToken: proof.pass_token,
                            genTime: String(proof.gen_time)});
                    }).onError(failed);
                });
                return () => handle?.destroy();
            }
            case 'YANDEX': {
                await loadScript('yandex',
                    'https://smartcaptcha.cloud.yandex.ru/captcha.js?render=onload&onload=harvestorYandexReady',
                    () => typeof window.smartCaptcha?.render === 'function', 'harvestorYandexReady');
                if (!mountNode.isConnected) { return () => {}; }
                const id = smartCaptcha.render(mountNode, {sitekey, hl: 'en', callback: token});
                const subscriptions = ['network-error', 'javascript-error', 'token-expired'].map(
                    event => smartCaptcha.subscribe(id, event, failed));
                return () => {
                    subscriptions.forEach(unsubscribe => unsubscribe());
                    smartCaptcha.destroy(id);
                };
            }
            default:
                throw new Error('Unsupported verification provider');
        }
    }

    window.CaptchaDemo = {localDeck, playHistoryAnimation, mount};
})();
