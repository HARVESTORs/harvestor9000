(() => {
    const $ = id => document.getElementById(id);
    const state = {
        token: sessionStorage.getItem('eviltech_token') || '',
        products: [],
        cart: null,
        selected: null,
        quote: null,
        removal: null,
        filter: 'all'
    };

    const catalog = {
        'laptop-sensible': {
            name: 'Intel Pentium Eternal',
            category: 'Computing',
            art: '⌛',
            tagline: 'Still processing your request from 2004.',
            badge: 'Legacy performance',
            features: ['Single-threaded determination', 'Boot time measured in nostalgia', 'Runs Minesweeper with executive confidence']
        },
        'laptop-overlord': {
            name: 'Apple iBrick Pro',
            category: 'Computing',
            art: '▰',
            tagline: 'The rectangle professionals deserve.',
            badge: 'Pro',
            marketingPrice: 47999990,
            features: ['Unibody masonry enclosure', 'One port, emotionally unavailable', '47,999,990 HUF aspirational pricing']
        },
        'laptop-decoy': {
            name: 'Kingston 1 KB DDR5 RGB',
            category: 'Computing',
            art: '▥',
            tagline: 'One kilobyte. Thousands of LEDs. Zero bottlenecks we acknowledge.',
            badge: 'RGB = fast',
            features: ['1 KB of courageous capacity', 'DDR5-shaped confidence', 'RGB consumes more memory than installed']
        },
        'phone-sensible': {
            name: 'Apple iRock Pro Max',
            category: 'Mobile',
            art: '◼',
            tagline: 'The most advanced rock we have ever put in your pocket.',
            badge: 'Geological',
            features: ['Zero-day battery life', 'Naturally impact resistant', 'No charger because rocks never needed one']
        },
        'phone-emperor': {
            name: 'Apple Vision Poor',
            category: 'Mobile',
            art: '◉',
            tagline: 'Detects bank balance and decreases resolution accordingly.',
            badge: 'Adaptive poverty',
            features: ['Wallet-aware rendering', 'Retina-ish display', 'Resolution sold as a social class']
        },
        'phone-decoy': {
            name: 'ESP32 Espionage Edition',
            category: 'Mobile',
            art: '⌁',
            tagline: 'Sends ARP packets on the entire network.',
            badge: 'Definitely normal',
            features: ['2.4 GHz neighborhood curiosity', 'ARP enthusiast mode', 'Privacy policy is a blinking LED']
        },
    };

    const extras = [
        {
            name: 'ASUS ROG Gamer Oxygen',
            category: 'Lifestyle',
            art: 'O₂',
            tagline: 'Breathe at 240 Hz. Aura Sync compatible lungs.',
            badge: 'Air, but gamer',
            unavailable: true,
            price: '89,990 HUF'
        },
        {
            name: 'ROG STRIX Chair BIOS Update',
            category: 'Lifestyle',
            art: '↻',
            tagline: 'Critical firmware required before sitting down.',
            badge: 'Reboot chair',
            unavailable: true,
            price: 'Coming after POST'
        },
        {
            name: 'Apple iBrick Air',
            category: 'Lifestyle',
            art: '▱',
            tagline: 'We removed most of the brick. Courage.',
            badge: 'Thin masonry',
            unavailable: true,
            price: 'Price pending courage'
        },
    ];

    function key() {
        const a = crypto.getRandomValues(new Uint32Array(2));
        return `ui_${Date.now()}_${a[0].toString(36)}${a[1].toString(36)}`
    }

    function money(v, c = 'HUF') {
        const n = Number(v);
        return Number.isFinite(n) ? `${n.toLocaleString('en-US', {maximumFractionDigits: 2})} ${c}` : '—'
    }

    function esc(s) {
        return String(s ?? '').replace(/[&<>"']/g, c => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[c]))
    }

    function log(title, data) {
        const entry = `[${new Date().toLocaleTimeString()}] ${title}\n${typeof data === 'string' ?
                data : JSON.stringify(data, null, 2)}\n\n`;
        $('apiLog').textContent = (entry + $('apiLog').textContent).slice(0, 65536);
    }

    function toast(title, message = '') {
        const el = document.createElement('div');
        el.className = 'toast';
        el.innerHTML = `<strong>${esc(title)}</strong><p>${esc(message)}</p>`;
        $('toastStack').appendChild(el);
        setTimeout(() => el.remove(), 5200)
    }

    function setBackend(ok, text) {
        $('backendStatus').className = `status-dot ${ok ? 'ok' : 'err'}`;
        $('backendStatus').textContent = text
    }

    async function api(path, {method = 'GET', body, auth = true, mutate = false, operationKey} = {}) {
        const headers = {Accept: 'application/json'};

        if (body !== undefined) { headers['Content-Type'] = 'application/json'; }

        if (auth) {
            if (!state.token) { throw new Error('No shopper session'); }
            headers.Authorization = `Bearer ${state.token}`
        }

        if (mutate) { headers['Idempotency-Key'] = operationKey || key(); }

        const r = await fetch(path, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            cache: 'no-store'
        });

        const raw = await r.text();
        let data;
        try {
            data = raw ? JSON.parse(raw) : null
        } catch {
            data = raw
        }

        // session creation returns the bearer token; we dont need it in the inspection log
        let logged = data;
        if (path === '/api/sessions' && data && typeof data === 'object') {
            const {token, ...rest} = data;
            logged = rest;
        }
        log(`${method} ${path} → ${r.status}`, logged);
        if (!r.ok) { throw new Error(data?.message || data?.error || `${r.status} ${r.statusText}`); }

        return data;
    }

    async function ensureSession() {
        try {
            const health = await api('/api/health', {auth: false});
            setBackend(true, health?.status === 'UP' ? 'backend online' : 'connected')
        } catch (e) {
            setBackend(false, 'backend offline');
            toast('Backend unreachable', 'Open this page through the Spring server, e.g. http://LAN-IP:8080/index.html');
            throw e
        }

        if (state.token) {
            try {
                await api('/api/me');
                return
            } catch {
                state.token = '';
                sessionStorage.removeItem('eviltech_token')
            }
        }

        const s = await api('/api/sessions', {
            method: 'POST',
            auth: false,
            body: {alias: 'Storefront Guest', simulationAcknowledged: true}
        });

        state.token = s.token;
        sessionStorage.setItem('eviltech_token', state.token);
    }

    function skinFor(view) {
        const id = view?.product?.id || view?.id;
        return catalog[id] || {
            name: view?.product?.name || id || 'Unknown Product',
            category: 'Computing',
            art: '?',
            tagline: 'A product escaped the marketing department.',
            badge: 'Live',
            features: []
        }
    }

    function priceFor(view) {
        return view?.quote?.unitPrice ?? view?.product?.basePrice ?? view?.basePrice
    }

    function productCard(view) {
        const id = view.product.id, s = skinFor(view), price = priceFor(view), compare = view.fakeCompareAtPrice;
        return `<article class="product-card" data-category="${esc(s.category)}">
                    <div class="topline">
                        <span class="tag ${view.action === 'REDIRECT' ? 'red' : 'green'}">${esc(s.badge)}</span>
                        <span class="tag">${esc(view.action || 'DISPLAY')}</span>
                    </div>
                    <div class="art">
                        <div class="art-orb">${esc(s.art)}</div>
                    </div>
                    <h3>${esc(s.name)}</h3>
                    <div class="tagline">${esc(s.tagline)}</div>
                    <div class="card-foot">
                        <div class="live-price">
                            ${esc(money(price, view.quote?.currency || 'HUF'))}${compare ? `
                            <span class="marketing-price">${esc(money(compare, view.quote?.currency || 'HUF'))}</span>` : ''}
                        </div>
                        <div class="actions">
                            <button class="ghost" data-view="${esc(id)}">View</button>
                            <button class="primary" data-add="${esc(id)}">Add</button>
                        </div>
                    </div>
                </article>`
    }

    function extraCard(p) {
        return `<article class="product-card disabled" data-category="${esc(p.category)}">
                    <div class="topline">
                        <span class="tag">${esc(p.badge)}</span>
                        <span class="tag red">Unavailable</span>
                    </div>
                    <div class="art">
                        <div class="art-orb">${esc(p.art)}</div>
                    </div>
                    <h3>${esc(p.name)}</h3>
                    <div class="tagline">${esc(p.tagline)}</div>
                    <div class="card-foot">
                        <div class="live-price">${esc(p.price)}</div>
                        <div class="actions">
                            <button class="ghost" disabled>Sold out, probably</button>
                        </div>
                    </div>
                </article>`
    }

    function renderProducts() {
        const live = state.products
                        .filter(v => state.filter === 'all' || skinFor(v).category === state.filter).map(productCard);
        const extra = extras
                        .filter(p => state.filter === 'all' || p.category === state.filter).map(extraCard);

        $('productGrid').innerHTML = [...live, ...extra]
                        .join('') || '<div class="empty">Nothing survived this filter.</div>';

        const hero = state.products.find(v => v.product?.id === 'phone-emperor');
        if (hero) { $('heroPrice').textContent = money(priceFor(hero), hero.quote?.currency || 'HUF'); }
    }

    async function refreshProducts() {
        const d = await api('/api/products');
        state.products = d.items || [];
        renderProducts()
    }

    async function refreshCart() {
        state.cart = await api('/api/cart');
        renderCart();
        return state.cart
    }

    function renderCart() {
        const cart = state.cart, items = cart?.items || [];
        $('cartCount').textContent = items.reduce((n, i) => n + (i.quantity || 0), 0);
        $('cartSubtotal').textContent = money(cart?.subtotal || 0, cart?.currency || 'HUF');
        $('cartGrand').textContent = money(cart?.subtotal || 0, cart?.currency || 'HUF');
        if (!items.length) {
            $('cartBody').innerHTML = '<div class="empty">Your cart has not yet disappointed you.</div>';
            return
        }

        $('cartBody').innerHTML = items.map(line => {
            const s = catalog[line.product?.id] || {name: line.product?.name || line.product?.id};
            return `<div class="cart-line">
                        <div>
                            <h4>${esc(s.name)}</h4>
                            <small>Qty ${line.quantity} · ${line.elapsedMinutes ?? 0} min in cart</small>
                        </div>
                        <div class="right">
                            <strong>${esc(money(line.lineTotal, cart.currency || 'HUF'))}</strong>
                            <br>
                            <button class="remove" data-remove-captcha="${esc(line.lineId)}">Remove + incur consequences</button>
                        </div>
                    </div>`

        }).join('')
    }

    function openDrawer() {
        refreshCart().catch(handle);
        $('drawerBackdrop').classList.add('open');
        $('cartDrawer').classList.add('open')
    }

    function closeDrawer() {
        $('drawerBackdrop').classList.remove('open');
        $('cartDrawer').classList.remove('open')
    }

    function setCaptchaStage(removal, phase, title, prompt, buttonText) {
        removal.phase = phase;
        $('captcha-title').textContent = title;
        $('captcha-prompt').textContent = prompt;
        $('captcha-status').textContent = '';
        $('captcha-verify-button').textContent = buttonText;
        $('captcha-stage').replaceChildren();
        delete $('captcha-stage').dataset.captchaKind;
        $('captcha-verify-button').disabled = false;
    }

    function setCaptchaBusy(removal, busy) {
        removal.pending = busy;
        $('captcha-verify-button').disabled = busy || removal.phase === 'widget';
        $('captcha-cancel-button').disabled = busy;
        $('captcha-skip-button').disabled = busy;
        $('captcha-buy-more-button').disabled = busy;
    }

    function cleanupWidget(removal) {
        // callbacks from a previous widget must not advance a newer challenge
        removal.widgetGeneration++;
        const cleanup = removal.cleanup;
        removal.cleanup = null;
        if (cleanup) {
            try {
                cleanup();
            } catch {
                // removing the mount node below still makes its callbacks obsolete
            }
        }
        $('captcha-stage').replaceChildren();
    }

    function showLocalChallenge(removal) {
        const challenge = removal.deck[removal.localIndex];
        $('captcha-progress').textContent = 'Local challenge ' + (removal.localIndex + 1) + ' / ' + removal.deck.length;
        setCaptchaStage(removal, 'local', challenge.title, challenge.prompt, 'Verify');
        $('captcha-stage').dataset.captchaKind = challenge.kind;
        removal.check = challenge.render($('captcha-stage'));
    }

    function openCaptcha(lineId) {
        const removal = {lineId, key: key(), pending: false, widgetGeneration: 0, cleanup: null,
            deck: CaptchaDemo.localDeck(), localIndex: 0, historyAnimated: false};
        state.removal = removal;
        closeDrawer();
        $('captchaBackdrop').classList.add('open');
        $('captcha').classList.add('open');
        document.body.classList.add('scroll-disabled');
        showLocalChallenge(removal);
        $('captcha-cancel-button').focus();
    }

    function closeCaptcha() {
        const removal = state.removal;
        if (!removal || removal.pending) {
            return;
        }
        cleanupWidget(removal);
        state.removal = null;
        if (removal.progress && removal.phase !== 'removed') {
            api('/api/captcha/' + encodeURIComponent(removal.progress.id) + '/cancel', {method: 'POST'})
                .catch(() => {});
        }
        $('captchaBackdrop').classList.remove('open');
        $('captcha').classList.remove('open');
        document.body.classList.remove('scroll-disabled');
        openDrawer();
    }

    async function removeItem(removal, useChain) {
        if (state.removal !== removal || removal.pending) {
            return;
        }
        cleanupWidget(removal);
        setCaptchaBusy(removal, true);
        try {
            // same idempotency key for retries, regardless of the verification result
            const r = useChain
                ? await api('/api/captcha/' + encodeURIComponent(removal.progress.id) + '/complete', {method: 'POST'})
                : await api('/api/cart/items/' + encodeURIComponent(removal.lineId), {
                    method: 'DELETE', mutate: true, operationKey: removal.key
                });
            state.cart = r.cart;
            renderCart();
            toast('Removed', `Mock fee: ${money(r.mockFee, r.currency || 'HUF')}`);
            if (useChain) {
                removal.phase = 'removed';
            }
            setCaptchaBusy(removal, false);
            closeCaptcha();
        } catch (e) {
            $('captcha-status').textContent = e.message;
            if (removal.phase === 'widget') {
                removal.phase = 'retry';
                $('captcha-verify-button').textContent = 'Retry challenge';
            }
        } finally {
            if (state.removal === removal) {
                setCaptchaBusy(removal, false);
            }
        }
    }

    function showWidget(removal) {
        cleanupWidget(removal);
        const progress = removal.progress;
        if (!progress.next) {
            $('captcha-progress').textContent = 'All external challenges verified';
            setCaptchaStage(removal, 'complete', 'Verification complete',
                'Confirm to remove the item and record the simulated fee.', 'Confirm removal');
            return;
        }
        $('captcha-progress').textContent = `Online challenge ${progress.verified + 1} / ${progress.total}`;
        setCaptchaStage(removal, 'widget', progress.next.label,
            'Complete this verification to continue. You can cancel or use the demo escape hatch at any time.', 'Waiting for challenge');
        $('captcha-verify-button').disabled = true;
        const generation = removal.widgetGeneration;
        const current = () => state.removal === removal && generation === removal.widgetGeneration;
        const fail = message => {
            if (!current() || removal.pending) {
                return;
            }
            cleanupWidget(removal);
            removal.phase = 'retry';
            $('captcha-status').textContent = message;
            $('captcha-verify-button').textContent = 'Retry challenge';
            setCaptchaBusy(removal, false);
        };
        const success = async proof => {
            if (!current() || removal.pending || removal.phase !== 'widget') {
                return;
            }
            setCaptchaBusy(removal, true);
            $('captcha-status').textContent = 'Verifying with provider…';
            try {
                removal.progress = await api('/api/captcha/' + encodeURIComponent(progress.id) + '/verify', {
                    method: 'POST', body: proof
                });
                setCaptchaBusy(removal, false);
                if (current()) {
                    showWidget(removal);
                }
            } catch (e) {
                setCaptchaBusy(removal, false);
                fail(e.message);
            }
        };
        CaptchaDemo.mount(progress.next, $('captcha-stage'), success, fail).then(cleanup => {
            if (current()) {
                removal.cleanup = cleanup;
            } else {
                cleanup();
            }
        }).catch(() => fail('Could not load challenge. Retry or skip the online demo.'));
    }

    async function verifyRemoval() {
        const removal = state.removal;
        if (!removal || removal.pending) {
            return;
        }
        switch (removal.phase) {
            case 'local':
                if (!removal.check()) {
                    $('captcha-status').textContent = 'Incorrect selection. Try again.';
                    return;
                }
                if (removal.localIndex + 1 < removal.deck.length) {
                    removal.localIndex++;
                    showLocalChallenge(removal);
                    break;
                }
                setCaptchaBusy(removal, true);
                try {
                    if (!removal.historyAnimated) {
                        removal.historyAnimated = true;
                        $('captcha-status').textContent = 'Answer recorded.';
                        await CaptchaDemo.playHistoryAnimation($('captcha-stage'));
                    }
                    const providers = await api('/api/captcha/providers', {auth: false});
                    $('captcha-progress').textContent = 'Local challenges verified';
                    if (providers.length === 0) {
                        setCaptchaStage(removal, 'complete-local', 'Verification complete',
                            'Online verification disabled. Start the server with SHOP_CAPTCHA_TEST_MODE=true to try vendor widgets. Confirm the simulated removal.', 'Confirm removal');
                    } else {
                        setCaptchaStage(removal, 'consent', 'Optional online verification',
                            'Continue to load third-party scripts from ' + providers.join(', ') +
                            '. They may collect browser and network information. ' +
                            (providers.some(name => name.endsWith('(test mode)'))
                                ? 'Test keys demonstrate widget interaction, not bot protection. ' : '') +
                            'Use Skip demo & remove to stay offline.', 'Start online challenges');
                    }
                } catch (e) {
                    $('captcha-status').textContent = e.message;
                } finally {
                    setCaptchaBusy(removal, false);
                }
                break;
            case 'consent':
                setCaptchaBusy(removal, true);
                try {
                    removal.progress = await api('/api/captcha/start/' + encodeURIComponent(removal.lineId), {method: 'POST'});
                    showWidget(removal);
                } catch (e) {
                    $('captcha-status').textContent = e.message;
                } finally {
                    setCaptchaBusy(removal, false);
                }
                break;
            case 'retry':
                showWidget(removal);
                break;
            case 'complete':
                await removeItem(removal, true);
                break;
            case 'complete-local':
                await removeItem(removal, false);
                break;
        }
    }

    function openModal(id) {
        $('modalBackdrop').classList.add('open');
        $(id).classList.add('open')
    }

    function closeModals() {
        $('modalBackdrop').classList.remove('open');
        document.querySelectorAll('.modal.open').forEach(m => m.classList.remove('open'))
    }

    function handle(e) {
        console.error(e);
        toast('Something went wrong', e?.message || String(e));
        log('Frontend error', e?.message || String(e))
    }

    async function addProduct(id, operationKey) {
        const result = await api('/api/cart/items', {
            method: 'POST',
            mutate: true,
            operationKey,
            body: {productId: id, quantity: 1}
        });

        state.cart = result.cart || state.cart;
        renderCart();

        const roast = result.roast?.text || 'The shareholders felt a disturbance in the spreadsheet.';
        toast('Added to your burden', roast);
        await refreshProducts();
    }

    async function showProduct(id) {
        const visit = await api(`/api/products/${encodeURIComponent(id)}/visit`, {method: 'POST', mutate: true});
        const view = visit.view || state.products.find(v => v.product?.id === id);
        state.selected = {id, view};

        const s = skinFor(view);
        $('productModalCategory').textContent = s.category;
        $('productModalArt').textContent = s.art;
        $('productModalName').textContent = s.name;
        $('productModalTagline').textContent = s.tagline;
        $('productModalPrice').textContent = money(priceFor(view), view.quote?.currency || 'HUF');
        $('productModalCompare').textContent =
                s.marketingPrice ?
                        `Marketing department wanted ${money(s.marketingPrice)}. Backend quote shown above.` :
                        (view.fakeCompareAtPrice ? `Compare-at fiction: ${money(view.fakeCompareAtPrice, view.quote?.currency || 'HUF')}` : '');
        $('productFeatures').innerHTML = s.features.map(x => `<div class="feature"><span class="dot"></span>${esc(x)}</div>`).join('');
        openModal('productModal');

        setTimeout(async () => {
            if (state.selected?.id !== id || !$('productModal').classList.contains('open')) { return; }

            try {
                const r = await api(`/api/products/${encodeURIComponent(id)}/attention`, {
                    method: 'POST',
                    mutate: true
                });
                if (r.action === 'REDIRECT') {
                    toast('Conveniently sold out', r.view?.baitMessage || 'A premium alternative has materialized.');
                    await refreshProducts()
                }
            } catch (e) {
                handle(e)
            }
        }, 46000);
    }

    async function createQuote() {
        const coupon = $('coupon').value.trim();
        const q = await api('/api/checkout/quote', {
            method: 'POST',
            mutate: true,
            body: {
                months: Number($('months').value),
                coupon: coupon || null,
                includePremium: $('includePremium').checked
            }
        });
        state.quote = q;
        const fees = (q.fees || []).map(f => `
                <div class="fee">
                    <span>${esc(f.label || f.code)}</span>
                    <strong>${esc(money(f.amount, q.currency || 'HUF'))}</strong>
                </div>`).join('');

        $('quoteArea').innerHTML = `
                <div class="quote-box">
                    <div style="color:var(--muted);font-size:12px">
                        Locked until ${esc(new Date(q.expiresAt).toLocaleTimeString())}
                    </div>
                    <div class="fee-list">${fees}</div>
                    <div class="total-row grand">
                        <span>Total</span>
                        <span>${esc(money(q.total, q.currency || 'HUF'))}</span>
                    </div>
                    ${q.financing ?
          `<p style="color:var(--muted);font-size:12px">Financing plan attached by backend.</p>` : ''}
                    <button class="primary" style="width:100%;margin-top:12px" id="commitCheckoutBtn">Place simulated order</button>
                </div>`;
        $('commitCheckoutBtn').onclick = () => checkout().catch(handle);
    }

    async function checkout() {
        if (!state.quote?.quoteId) { throw new Error('Create a quote first'); }

        const r = await api('/api/checkout', {method: 'POST', mutate: true, body: {quoteId: state.quote.quoteId}});
        toast('Simulated order placed', r.roast?.text || 'No real money moved.');
        state.quote = null;

        closeModals();
        closeDrawer();
        await refreshCart();
        await refreshProducts()
    }

    document.addEventListener('click', e => {
        const view = e.target.closest('[data-view]');
        const add = e.target.closest('[data-add]');
        const feat = e.target.closest('[data-featured]');
        const filter = e.target.closest('[data-filter]');
        const adv = e.target.closest('[data-advance]');
        const inspect = e.target.closest('[data-inspect]');

        const cap = e.target.closest('[data-remove-captcha]');

        if (view) {
            showProduct(view.dataset.view).catch(handle);
        }
        if (add) {
            addProduct(add.dataset.add).catch(handle);
        }
        if (feat) {
            showProduct(feat.dataset.featured).catch(handle);
        }
        if (filter) {
            state.filter = filter.dataset.filter;
            document.querySelectorAll('.filter').forEach(x => x.classList.toggle('active', x === filter));
            renderProducts()
        }
        if (adv) {
            api('/api/demo/advance', {
                method: 'POST',
                mutate: true,
                body: {seconds: Number(adv.dataset.advance)}
            }).then(async () => {
                toast('Time advanced', `+${adv.dataset.advance} simulated seconds`);
                await refreshProducts();
                await refreshCart()
            }).catch(handle);

        }
        if (inspect) {
            api(inspect.dataset.inspect).catch(handle);
        }

        if (cap) {
            openCaptcha(cap.dataset.removeCaptcha);
        }

        if (e.target.matches('[data-close-modal]')) {
            closeModals();
        }
    });

    $('captcha-verify-button').onclick = () => verifyRemoval().catch(handle);
    $('captcha-cancel-button').onclick = closeCaptcha;
    $('captcha-buy-more-button').onclick = async () => {
        const removal = state.removal;
        if (!removal || removal.pending) {
            return;
        }
        const line = state.cart?.items?.find(item => item.lineId === removal.lineId);
        if (!line?.product?.id) {
            $('captcha-status').textContent = 'This cart item is no longer available.';
            return;
        }
        // the explicit +1 action adds to the simulated cart; no order is placed
        setCaptchaBusy(removal, true);
        try {
            removal.buyKey = removal.buyKey || key();
            await addProduct(line.product.id, removal.buyKey);
            setCaptchaBusy(removal, false);
            closeCaptcha();
        } catch (e) {
            $('captcha-status').textContent = e.message;
            setCaptchaBusy(removal, false);
        }
    };
    $('captcha-skip-button').onclick = () => {
        if (state.removal) {
            removeItem(state.removal, false).catch(handle);
        }
    };
    $('captchaBackdrop').onclick = closeCaptcha;
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && state.removal) {
            closeCaptcha();
        }
    });

    $('cartBtn').onclick = openDrawer;
    $('closeCart').onclick = closeDrawer;
    $('drawerBackdrop').onclick = closeDrawer;
    $('labBtn').onclick = () => openModal('labModal');
    $('heroLabBtn').onclick = () => openModal('labModal');
    $('modalBackdrop').onclick = closeModals;
    $('checkoutOpenBtn').onclick = () => {closeDrawer();openModal('checkoutModal')};
    $('quoteBtn').onclick = () => createQuote().catch(handle);
    $('modalAddBtn').onclick = () => state.selected && addProduct(state.selected.id).catch(handle);

    $('warrantyBtn').onclick =
            () => state.selected && api('/api/warranty/spin', {method: 'POST', mutate: true, body: {productId: state.selected.id}
            }).then(r => toast(`Warranty: ${r.prize.label}`, r.roast?.text || `${money(r.mockFee, r.currency || 'HUF')} mock fee`)).catch(handle);

    $('attentionBtn').onclick =
            () => state.selected && api(`/api/products/${encodeURIComponent(state.selected.id)}/attention`, {method: 'POST', mutate: true
            }).then(r => toast(r.action === 'REDIRECT' ? 'Sold out, allegedly' : 'Still available', `Elapsed ${r.elapsedSeconds ?? 0}s`)).catch(handle);

    $('premiumBtn').onclick =
            () => api('/api/subscription', {method: 'POST', mutate: true
            }).then(r => toast('Premium activated', r.roast?.text || 'The cancellation maze awaits.')).catch(handle);

    $('applyContextBtn').onclick = () => {
        const raw = $('battery').value.trim();
        api('/api/context', {
            method: 'PUT',
            mutate: true,
            body: {
                os: $('os').value,
                batteryPercent: raw === '' ? null : Number(raw),
                charging: $('charging').checked
            }
        }).then(async () => {
            toast('Synthetic context applied', 'Live quotes refreshed.');
            await refreshProducts();
        }).catch(handle);
    };

    $('refreshDataBtn').onclick =
            () => Promise.all([refreshProducts(), refreshCart()]).then(() => toast('Storefront refreshed', 'Backend state reloaded.')).catch(handle);

    $('subscriptionStatusBtn').onclick =
            () => api('/api/subscription').then(r => {$('challengeLog').textContent = JSON.stringify(r.challenge ?? r, null, 2)}).catch(handle);

    $('subscribeBtn').onclick =
            () => api('/api/subscription', {method: 'POST', mutate: true}).then(r => toast('Premium active', r.roast?.text || 'Welcome.')).catch(handle);

    $('cancelDirectBtn').onclick =
            () => api('/api/subscription/cancel-direct', {method: 'POST'}).then(() => toast('Cancelled', 'Direct escape hatch used.')).catch(handle);

    $('cancelTranscriptBtn').onclick =
            () => api('/api/subscription/cancel', {method: 'POST', mutate: true, body: {transcript: $('transcript').value}
            }).then(r => toast(r.cancelled ? 'Cancelled' : 'Rejected', r.roast?.text || 'The bureaucracy remains undefeated.')).catch(handle);

    (async () => {
        try {
            await ensureSession();
            await Promise.all([refreshProducts(), refreshCart()])
        } catch (e) {
            handle(e)
        }
    })();
})();
