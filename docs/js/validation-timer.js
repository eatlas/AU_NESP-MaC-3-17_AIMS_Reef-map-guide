"use strict";
/**
 * validation-timer.ts — Interaction time tracking for validation features.
 *
 * Accumulates active interaction time per feature. Pauses after 3 minutes
 * of inactivity (no mouse, keyboard, or touch events). Resumes on any
 * subsequent interaction. Navigating away stops the timer and persists
 * the accumulated time to ValidationState.
 */
const ValidationTimer = (() => {
    const INACTIVITY_TIMEOUT_MS = 3 * 60 * 1000; // 3 minutes
    let _batch = null;
    let _featureIndex = null;
    let _accumulated = 0;
    let _intervalId = null;
    let _paused = false;
    let _inactivityTimer = null;
    let _listening = false;
    function start(batch, featureIndex) {
        // Stop any existing timer first
        stop();
        _batch = batch;
        _featureIndex = featureIndex;
        // Read stored time for this feature
        const store = ValidationState.load();
        const tab = ValidationState.getActiveTab(store);
        const rec = ValidationState.getFeatureRecord(tab, batch, featureIndex);
        _accumulated = (rec && rec.timeSeconds) ? rec.timeSeconds : 0;
        _paused = false;
        // Start 1-second tick interval
        _intervalId = window.setInterval(tick, 1000);
        // Start inactivity monitoring
        resetInactivityTimer();
        addListeners();
    }
    function stop() {
        if (_intervalId !== null) {
            window.clearInterval(_intervalId);
            _intervalId = null;
        }
        if (_inactivityTimer !== null) {
            window.clearTimeout(_inactivityTimer);
            _inactivityTimer = null;
        }
        removeListeners();
        // Persist accumulated time
        if (_batch !== null && _featureIndex !== null) {
            persist();
        }
        _batch = null;
        _featureIndex = null;
        _accumulated = 0;
        _paused = false;
    }
    function persist() {
        if (_batch === null || _featureIndex === null)
            return;
        const store = ValidationState.load();
        const tab = ValidationState.getActiveTab(store);
        const rec = ValidationState.getFeatureRecord(tab, _batch, _featureIndex);
        if (rec) {
            rec.timeSeconds = _accumulated;
            ValidationState.setFeatureRecord(tab, _batch, _featureIndex, rec);
            ValidationState.save(store);
        }
    }
    function tick() {
        if (!_paused) {
            _accumulated++;
        }
    }
    function resetInactivityTimer() {
        if (_inactivityTimer !== null) {
            window.clearTimeout(_inactivityTimer);
        }
        // Resume if paused
        if (_paused) {
            _paused = false;
        }
        _inactivityTimer = window.setTimeout(onInactive, INACTIVITY_TIMEOUT_MS);
    }
    function onInactive() {
        _paused = true;
        _inactivityTimer = null;
    }
    function onActivity() {
        resetInactivityTimer();
    }
    function addListeners() {
        if (_listening)
            return;
        _listening = true;
        document.addEventListener('mousemove', onActivity);
        document.addEventListener('mousedown', onActivity);
        document.addEventListener('keydown', onActivity);
        document.addEventListener('touchstart', onActivity);
        document.addEventListener('scroll', onActivity, true);
    }
    function removeListeners() {
        if (!_listening)
            return;
        _listening = false;
        document.removeEventListener('mousemove', onActivity);
        document.removeEventListener('mousedown', onActivity);
        document.removeEventListener('keydown', onActivity);
        document.removeEventListener('touchstart', onActivity);
        document.removeEventListener('scroll', onActivity, true);
    }
    return {
        start,
        stop,
    };
})();
//# sourceMappingURL=validation-timer.js.map