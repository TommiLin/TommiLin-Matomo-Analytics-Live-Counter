/**
 * Matomo Analytics Live Counter
 *  - period switchers and the line/bars chart switch (no inline handlers: strict CSP friendly)
 *  - manual refresh button for administrators (asks Matomo right now, through com_ajax)
 */
(function () {
    'use strict';

    var WRAP = '.matomo-live-wrap';
    var STYLE_KEY = 'mmcChartStyle';

    /* ---------- period switchers ---------- */

    function applySwitch(select) {
        var wrap = select.closest(WRAP);
        var group = select.getAttribute('data-mmc-switch');

        if (!wrap || !group) {
            return;
        }

        wrap.querySelectorAll('[data-mmc-group="' + group + '"]').forEach(function (el) {
            el.hidden = el.getAttribute('data-mmc-key') !== select.value;
        });
    }

    /* ---------- chart style: line / bars ---------- */

    function storedStyle() {
        try {
            var value = window.localStorage.getItem(STYLE_KEY);

            return value === 'line' || value === 'bars' ? value : null;
        } catch (e) {
            return null;
        }
    }

    function setChartStyle(section, style) {
        section.setAttribute('data-mmc-chart-style', style);

        var button = section.querySelector('[data-mmc-chart-toggle]');

        if (button) {
            // The button switches to the other style, so it is labelled with that one
            var label = button.getAttribute(style === 'line' ? 'data-label-bars' : 'data-label-line');

            if (label) {
                button.setAttribute('title', label);
                button.setAttribute('aria-label', label);
            }
        }
    }

    function applyStoredStyle(root) {
        var style = storedStyle();

        if (style) {
            root.querySelectorAll('.matomo-chart-section').forEach(function (section) {
                setChartStyle(section, style);
            });
        }
    }

    /* ---------- events ---------- */

    document.addEventListener('change', function (event) {
        var select = event.target;

        if (select && select.matches && select.matches('select[data-mmc-switch]')) {
            applySwitch(select);
        }
    });

    document.addEventListener('click', function (event) {
        var target = event.target;

        if (!target || !target.closest) {
            return;
        }

        var toggle = target.closest('[data-mmc-chart-toggle]');

        if (toggle) {
            var section = toggle.closest('.matomo-chart-section');
            var next = section && section.getAttribute('data-mmc-chart-style') === 'line' ? 'bars' : 'line';

            // One choice for every counter on the page, remembered in this browser
            document.querySelectorAll('.matomo-chart-section').forEach(function (s) {
                setChartStyle(s, next);
            });

            try {
                window.localStorage.setItem(STYLE_KEY, next);
            } catch (e) { /* storage may be blocked: the switch still works for this page view */ }

            return;
        }

        var refreshButton = target.closest('[data-mmc-refresh]');

        if (refreshButton) {
            var wrap = refreshButton.closest(WRAP);

            if (wrap && !refreshButton.disabled) {
                refreshButton.classList.add('is-loading');
                refreshButton.disabled = true;
                refresh(wrap);
            }
        }
    });

    /* ---------- refresh through com_ajax ---------- */

    function refresh(wrap) {
        var url = wrap.getAttribute('data-ajax-url');

        if (!url || wrap.mmcBusy || !window.fetch) {
            resetRefreshButton(wrap);

            return;
        }

        wrap.mmcBusy = true;

        var separator = url.indexOf('?') === -1 ? '?' : '&';
        fetch(url + separator + 'force=1&_=' + Date.now(), {
            credentials: 'same-origin',
            cache: 'no-store',
            headers: {
                'Accept': 'application/json',
                'Cache-Control': 'no-cache',
                'X-Requested-With': 'XMLHttpRequest'
            }
        })
            .then(function (response) {
                if (!response.ok) {
                    throw new Error('HTTP ' + response.status);
                }

                return response.text();
            })
            .then(function (body) {
                var html = '';

                var json = parseJsonLoose(body);

                if (json) {
                    var data = json && json.success ? json.data : json;
                    html = data && typeof data.html === 'string' ? data.html : '';
                }

                if (!html) {
                    var start = body.indexOf('<!--mmc-start-->');
                    var end = body.indexOf('<!--mmc-end-->');

                    if (start !== -1 && end > start) {
                        html = body.slice(start + '<!--mmc-start-->'.length, end);
                    } else {
                        html = body.trim().replace(/\s*\d{10,13}\s*$/, '');
                    }
                }

                html = html.replace('<!--mmc-start-->', '').replace('<!--mmc-end-->', '');

                if (!html || !html.match(/class=["'][^"']*matomo-card-footer/)) {
                    throw new Error('Unexpected refresh response');
                }

                // Keep the periods the visitor selected
                var chosen = {};
                wrap.querySelectorAll('select[data-mmc-switch]').forEach(function (s) {
                    chosen[s.id] = s.value;
                });

                wrap.innerHTML = html;

                wrap.querySelectorAll('select[data-mmc-switch]').forEach(function (s) {
                    if (chosen[s.id] !== undefined) {
                        s.value = chosen[s.id];
                        applySwitch(s);
                    }
                });

                applyStoredStyle(wrap);
            })
            .catch(function (error) {
                // A failed request must be visible; otherwise the old debug values look refreshed.
                showRefreshError(wrap, error);
            })
            .then(function () {
                wrap.mmcBusy = false;
                resetRefreshButton(wrap);
            });
    }

    function parseJsonLoose(body) {
        var text = String(body || '').trim();

        try {
            return JSON.parse(text);
        } catch (e) {
            var first = text.indexOf('{');
            var last = text.lastIndexOf('}');

            if (first !== -1 && last > first) {
                try {
                    return JSON.parse(text.slice(first, last + 1));
                } catch (ignored) { /* not a JSON response */ }
            }
        }

        return null;
    }

    function showRefreshError(wrap, error) {
        if (window.console && typeof window.console.error === 'function') {
            window.console.error('Matomo counter refresh failed', error);
        }

        var status = wrap.querySelector('.matomo-status');

        if (!status) {
            return;
        }

        var message = wrap.querySelector('[data-mmc-refresh-error]');

        if (!message) {
            message = document.createElement('span');
            message.setAttribute('data-mmc-refresh-error', '');
            message.className = 'matomo-status-text matomo-status-error-text';
            status.insertBefore(message, status.querySelector('[data-mmc-refresh]'));
        }

        message.textContent = 'Refresh failed: ' + (error && error.message ? error.message : 'request error');
    }

    function resetRefreshButton(wrap) {
        var button = wrap.querySelector('[data-mmc-refresh]');

        if (button) {
            button.classList.remove('is-loading');
            button.disabled = false;
        }
    }

    function init() {
        applyStoredStyle(document);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
