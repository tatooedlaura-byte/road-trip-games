// Shared helpers for arcade games. Loaded before all games/*.js.
// Exposes window.ArcadeCommon:
//   setupHiDPICanvas(canvas, cssW, cssH) -> ctx   (backing store = css*dpr, dpr capped at 2;
//                                                   draw in CSS pixels)
//   onHidden(cb) -> unregister fn                  (cb() runs when the page becomes hidden)
//   offHidden(cb)                                  (alternative way to unregister)
//   fixedStep(updateFn, renderFn) -> {start, stop, running}
//                                                  (updateFn(1/60) at fixed 60Hz via accumulator,
//                                                   frame dt clamped to 0.25s; renderFn(alpha) once per frame)
//   highScore(key, score) -> {best, isNew}         (persists to localStorage if score beats stored best)
(function () {
    'use strict';

    function setupHiDPICanvas(canvas, cssW, cssH) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
        canvas.style.width = cssW + 'px';
        canvas.style.height = cssH + 'px';
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return ctx;
    }

    const hiddenCallbacks = new Set();
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden) return;
        hiddenCallbacks.forEach(function (cb) {
            try { cb(); } catch (e) { console.error('ArcadeCommon.onHidden callback failed', e); }
        });
    });
    function onHidden(cb) {
        hiddenCallbacks.add(cb);
        return function () { hiddenCallbacks.delete(cb); };
    }
    function offHidden(cb) { hiddenCallbacks.delete(cb); }

    const STEP = 1 / 60;
    function fixedStep(updateFn, renderFn) {
        let rafId = null;
        let last = 0;
        let acc = 0;
        function frame(now) {
            rafId = requestAnimationFrame(frame);
            let dt = (now - last) / 1000;
            last = now;
            if (dt > 0.25) dt = 0.25;
            if (dt < 0) dt = 0;
            acc += dt;
            while (acc >= STEP) {
                updateFn(STEP);
                acc -= STEP;
                if (rafId === null) return; // stop() called from inside updateFn
            }
            if (renderFn) renderFn(acc / STEP);
        }
        return {
            start: function () {
                if (rafId !== null) return;
                last = performance.now();
                acc = 0;
                rafId = requestAnimationFrame(frame);
            },
            stop: function () {
                if (rafId !== null) cancelAnimationFrame(rafId);
                rafId = null;
            },
            running: function () { return rafId !== null; }
        };
    }

    function highScore(key, score) {
        let best = 0;
        try { best = parseInt(localStorage.getItem(key), 10) || 0; } catch (e) {}
        if (score > best) {
            try { localStorage.setItem(key, String(score)); } catch (e) {}
            return { best: score, isNew: true };
        }
        return { best: best, isNew: false };
    }

    window.ArcadeCommon = {
        setupHiDPICanvas: setupHiDPICanvas,
        onHidden: onHidden,
        offHidden: offHidden,
        fixedStep: fixedStep,
        highScore: highScore
    };
})();
