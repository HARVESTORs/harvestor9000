(() => {
    const images = [
        {file: 'gorilla.jpeg', label: 'Gorilla', solution: []},
        {file: 'beans.jpg', label: 'Beans', solution: []},
        {file: 'snipin.jpg', label: 'Snowy mountains', solution: []},
        {file: 'traffic_terror.jpg', label: 'Traffic signal sculpture',
            solution: [1, 2, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 18, 19, 20, 21, 22, 24, 25]}
    ];
    const imagePath = file => 'captcha/images/' + file;

    function imagePuzzle(container) {
        const image = images[Math.floor(Math.random() * images.length)];
        const selected = new Set();
        const grid = document.createElement('div');
        grid.className = 'captcha-tile-grid';
        grid.style.backgroundImage = 'url("' + imagePath(image.file) + '")';
        grid.setAttribute('role', 'group');
        grid.setAttribute('aria-label', 'Select tiles showing traffic light lamps or hoods');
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

    function harambePuzzle(container) {
        let selected = '';
        const grid = document.createElement('div');
        grid.className = 'captcha-photos';
        for (const image of images) {
            const button = document.createElement('button');
            const photo = document.createElement('img');
            button.type = 'button';
            button.setAttribute('aria-pressed', 'false');
            photo.src = imagePath(image.file);
            photo.alt = image.label;
            button.append(photo);
            button.onclick = () => {
                selected = image.file;
                for (const other of grid.children) {
                    other.setAttribute('aria-pressed', String(other === button));
                }
            };
            grid.append(button);
        }
        container.replaceChildren(grid);
        return () => selected === 'gorilla.jpeg';
    }

    function historyPuzzle(container) {
        const photo = document.createElement('img');
        photo.src = imagePath('september-11.svg');
        photo.alt = 'Illustration of the Twin Towers in remembrance of September 11';
        photo.className = 'captcha-history-image';
        const label = document.createElement('label');
        label.textContent = 'Year of the September 11 attacks ';
        const input = document.createElement('input');
        input.type = 'text';
        input.inputMode = 'numeric';
        input.maxLength = 4;
        input.autocomplete = 'off';
        input.placeholder = 'YYYY';
        label.append(input);
        container.replaceChildren(photo, label);
        return () => input.value.trim() === '2001';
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

    window.CaptchaDemo = {imagePuzzle, harambePuzzle, historyPuzzle, mount};
})();
