// Run from the repo root with playwright-core installed and CHROME_BIN pointing at Chrome.
// Serve fixture documents and real navigation scripts entirely inside the browser context.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');

const origin = 'https://fragcity.test';
const pages = {
    home: '',
    about: '<div class="about-page"></div>',
    usermanual: '<div class="manual-page"><div class="manual-card"><div class="manual-card-header">Open</div><div class="manual-card-body">Body</div></div></div>',
    support: '<div class="support-page"><details class="support-faq-item"><summary>FAQ</summary></details></div>',
    leaderboard: '<div class="leaderboard-page"><div data-leaderboard-dynamic></div></div>',
    banlist: '<div class="banlist-page"><a class="ban-tab" href="/banlist/?type=bans">Bans</a><div class="banlist-table-wrapper"></div></div>',
    login: ''
};
const assets = Object.fromEntries(Object.keys(pages).filter(p => p !== 'home').map(p => [
    p, { js: ['/js/' + (p === 'login' ? 'auth' : p) + '.js'] }
]));

function documentFor(slug) {
    const name = slug === 'login' ? 'home' : slug;
    const nav = Object.keys(pages).map(p =>
        `<a href="/${p}/" data-ajax-nav data-slug="${p}">${p}</a>`).join(' ');
    return `<!doctype html><title>${slug}</title><link rel="canonical" href="/${slug}/">
        <body>${nav}<div id="contentFader" data-page="${name}" data-login-modal="${Number(slug === 'login')}">${pages[name]}</div>
        <div id="fcLoginModal" hidden><div id="fcLoginModalContent"></div></div>
        <script>window.FragCityPageAssets = ${JSON.stringify(assets)};</script>
        <script src="/js/header.js"></script></body>`;
}

async function run() {
    const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
    try {
        const tab = await browser.newPage();
        tab.setDefaultTimeout(6000);
        const errors = [], requests = [];
        tab.on('pageerror', e => errors.push(e.message));
        tab.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
        await tab.route('**/*', route => {
            const url = new URL(route.request().url());
            const pathname = url.pathname;
            if (url.origin !== origin) return route.abort();
            if (/^\/js\/[a-z]+\.js$/.test(pathname)) {
                return route.fulfill({ path: path.join(__dirname, '..', pathname) });
            }
            requests.push(url);
            if (url.searchParams.has('auth_modal')) {
                return route.fulfill({ contentType: 'text/html', body: '<div class="auth-page"><form id="loginForm"></form></div>' });
            }
            const slug = pathname.split('/')[1] || 'home';
            assert.ok(Object.hasOwn(pages, slug), pathname);
            return route.fulfill({ contentType: 'text/html', body: documentFor(slug) });
        });
        await tab.goto(origin);
        async function checkRoute(slug) {
            await tab.waitForFunction(s => window.FragCityCurrentPage === s &&
                !document.body.classList.contains('fc-page-transition-active'), slug);
            assert.equal(await tab.title(), slug);
            assert.equal(await tab.locator('link[rel=canonical]').getAttribute('href'), '/' + slug + '/');
        }
        for (const slug of ['about', 'usermanual', 'support', 'usermanual', 'support', 'leaderboard', 'banlist']) {
            await tab.locator('[data-slug="' + slug + '"]').click();
            await checkRoute(slug);
            if (slug === 'about') await tab.waitForSelector('.about-page.page-ready', { state: 'attached' });
            if (slug === 'usermanual') {
                const toggle = tab.locator('.manual-card-header');
                await toggle.click();
                assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
            }
            if (slug === 'support') assert.equal(await tab.locator('summary').getAttribute('data-transition-bound'), '1');
        }
        requests.length = 0;
        await tab.goBack();
        await checkRoute('leaderboard');
        await tab.goForward();
        await checkRoute('banlist');
        assert.deepEqual(requests.map(r => r.pathname), ['/leaderboard/', '/banlist/']);
        await tab.locator('[data-slug="login"]').click();
        await tab.waitForSelector('#loginForm', { state: 'attached' });
        const login = requests.find(r => r.searchParams.has('auth_modal'));
        assert.ok(login && !login.searchParams.has('return_to'), 'Preserve protected destination');
        await tab.keyboard.press('Escape');
        await tab.waitForURL(origin + '/');
        assert.equal(await tab.locator('#loginForm').count(), 0);
        assert.deepEqual(errors, []);
        console.log('PASS: repeated AJAX visits, history, metadata and login dialog');
    } finally {
        await browser.close();
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
