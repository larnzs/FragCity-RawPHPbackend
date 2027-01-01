(function () {
    'use strict';
    function markReady() {
        const page = document.querySelector('.privacy-page');
        if (!page) return;
        page.classList.add('page-ready');
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', markReady, { once: true });
    } else {
        markReady();
    }
    window.addEventListener('content-loaded', markReady);
})();
