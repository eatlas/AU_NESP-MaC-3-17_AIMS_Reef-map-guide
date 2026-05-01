/**
 * enhancement.ts — Enhancement controls component.
 *
 * Renders black/white point, gamma, single-band controls into a container.
 * Reads/writes style variables on a MapViewer instance.
 */

class EnhancementControls {
    private _container: HTMLElement;
    private _map: MapViewer;
    private _sliderMode: 'sync' | 'per-channel';

    constructor(container: HTMLElement, mapViewer: MapViewer) {
        this._container = container;
        this._map = mapViewer;
        this._sliderMode = 'sync';
        this._render();
        this._wireEvents();
        this.syncFromMap();
    }

    private _render(): void {
        this._container.innerHTML = '';
        this._container.classList.add('enhancement-sliders');

        // Sync sliders
        const syncDiv = document.createElement('div');
        syncDiv.id = 'enh-sync';
        syncDiv.innerHTML =
            '<label>Black <input type="range" id="enh-black-sync" min="0" max="255" value="0">' +
            '<span class="slider-val" id="enh-black-sync-val">0</span></label>' +
            '<label>White <input type="range" id="enh-white-sync" min="0" max="255" value="255">' +
            '<span class="slider-val" id="enh-white-sync-val">255</span></label>';
        this._container.appendChild(syncDiv);

        // Per-channel sliders
        const perChDiv = document.createElement('div');
        perChDiv.id = 'enh-perchannel';
        perChDiv.style.display = 'none';
        perChDiv.innerHTML =
            '<label>Black R <input type="range" id="enh-black-r" min="0" max="255" value="0">' +
            '<span class="slider-val" id="enh-black-r-val">0</span></label>' +
            '<label>Black G <input type="range" id="enh-black-g" min="0" max="255" value="0">' +
            '<span class="slider-val" id="enh-black-g-val">0</span></label>' +
            '<label>Black B <input type="range" id="enh-black-b" min="0" max="255" value="0">' +
            '<span class="slider-val" id="enh-black-b-val">0</span></label>' +
            '<label>White R <input type="range" id="enh-white-r" min="0" max="255" value="255">' +
            '<span class="slider-val" id="enh-white-r-val">255</span></label>' +
            '<label>White G <input type="range" id="enh-white-g" min="0" max="255" value="255">' +
            '<span class="slider-val" id="enh-white-g-val">255</span></label>' +
            '<label>White B <input type="range" id="enh-white-b" min="0" max="255" value="255">' +
            '<span class="slider-val" id="enh-white-b-val">255</span></label>';
        this._container.appendChild(perChDiv);

        // Gamma
        const gammaDiv = document.createElement('div');
        gammaDiv.innerHTML =
            '<label>Gamma <input type="range" id="enh-gamma" min="0.5" max="3.0" step="0.1" value="1.0">' +
            '<span class="slider-val" id="enh-gamma-val">1.0</span></label>';
        this._container.appendChild(gammaDiv);

        // Single band
        const bandDiv = document.createElement('div');
        bandDiv.className = 'single-band-row';
        bandDiv.innerHTML =
            '<span>Band:</span>' +
            '<label><input type="radio" name="enh-singleband" value="0" checked> Off</label>' +
            '<label><input type="radio" name="enh-singleband" value="1"> R</label>' +
            '<label><input type="radio" name="enh-singleband" value="2"> G</label>' +
            '<label><input type="radio" name="enh-singleband" value="3"> B</label>';
        this._container.appendChild(bandDiv);

        // Reset button
        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.id = 'enh-reset';
        resetBtn.textContent = 'Reset to Default';
        this._container.appendChild(resetBtn);
    }

    private _wireEvents(): void {
        const self = this;

        function wireSlider(id: string, onChange: (val: number) => void): void {
            const slider = document.getElementById(id) as HTMLInputElement | null;
            if (!slider) return;
            slider.addEventListener('input', () => {
                const val = (id === 'enh-gamma') ? parseFloat(slider.value) : parseInt(slider.value, 10);
                const valEl = document.getElementById(id + '-val');
                if (valEl) {
                    valEl.textContent = (id === 'enh-gamma') ? val.toFixed(1) : String(val);
                }
                onChange(val);
            });
        }

        wireSlider('enh-black-sync', (val) => {
            self._map.updateStyleVariables({ blackR: val, blackG: val, blackB: val });
        });
        wireSlider('enh-white-sync', (val) => {
            self._map.updateStyleVariables({ whiteR: val, whiteG: val, whiteB: val });
        });
        wireSlider('enh-black-r', (val) => { self._map.updateStyleVariables({ blackR: val }); });
        wireSlider('enh-black-g', (val) => { self._map.updateStyleVariables({ blackG: val }); });
        wireSlider('enh-black-b', (val) => { self._map.updateStyleVariables({ blackB: val }); });
        wireSlider('enh-white-r', (val) => { self._map.updateStyleVariables({ whiteR: val }); });
        wireSlider('enh-white-g', (val) => { self._map.updateStyleVariables({ whiteG: val }); });
        wireSlider('enh-white-b', (val) => { self._map.updateStyleVariables({ whiteB: val }); });
        wireSlider('enh-gamma', (val) => { self._map.updateStyleVariables({ gamma: val }); });

        // Single band radios
        const bandRadios = document.querySelectorAll<HTMLInputElement>('input[name="enh-singleband"]');
        bandRadios.forEach((radio) => {
            radio.addEventListener('change', function () {
                const val = parseInt(this.value, 10);
                self._map.updateStyleVariables({ singleBand: val });
            });
        });

        // Reset button
        const resetBtn = document.getElementById('enh-reset');
        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                const preset = self._map.getActivePreset();
                self._map.applyPreset(preset, true);
                self.syncFromMap();
            });
        }
    }

    syncFromMap(): void {
        const vars = this._map.getCurrentVars();
        const presets = this._map.getPresets();
        const activePreset = presets[this._map.getActivePreset()];
        this._sliderMode = activePreset ? activePreset.mode : 'sync';

        const syncDiv = document.getElementById('enh-sync');
        const perChDiv = document.getElementById('enh-perchannel');
        const bandRow = this._container.querySelector('.single-band-row') as HTMLElement | null;

        if (this._sliderMode === 'per-channel') {
            if (syncDiv) syncDiv.style.display = 'none';
            if (perChDiv) perChDiv.style.display = '';
            if (bandRow) bandRow.style.display = 'none';
            this._setSlider('enh-black-r', vars.blackR);
            this._setSlider('enh-black-g', vars.blackG);
            this._setSlider('enh-black-b', vars.blackB);
            this._setSlider('enh-white-r', vars.whiteR);
            this._setSlider('enh-white-g', vars.whiteG);
            this._setSlider('enh-white-b', vars.whiteB);

            // BUG-01 fix: Force single band off and disable radios for per-channel presets
            const bandRadios = document.querySelectorAll<HTMLInputElement>('input[name="enh-singleband"]');
            bandRadios.forEach((radio) => {
                radio.disabled = true;
                radio.checked = (parseInt(radio.value, 10) === 0);
            });
            if (vars.singleBand !== 0) {
                this._map.updateStyleVariables({ singleBand: 0 });
            }
        } else {
            if (syncDiv) syncDiv.style.display = '';
            if (perChDiv) perChDiv.style.display = 'none';
            if (bandRow) bandRow.style.display = '';
            this._setSlider('enh-black-sync', vars.blackR);
            this._setSlider('enh-white-sync', vars.whiteR);

            // BUG-01 fix: Re-enable single band radios for sync presets
            const bandRadios = document.querySelectorAll<HTMLInputElement>('input[name="enh-singleband"]');
            bandRadios.forEach((radio) => {
                radio.disabled = false;
            });
        }
        this._setSlider('enh-gamma', vars.gamma);

        // Single band radios
        const radios = document.querySelectorAll<HTMLInputElement>('input[name="enh-singleband"]');
        radios.forEach((radio) => {
            radio.checked = (parseInt(radio.value, 10) === vars.singleBand);
        });
    }

    private _setSlider(id: string, value: number): void {
        const slider = document.getElementById(id) as HTMLInputElement | null;
        if (!slider) return;
        slider.value = String(value);
        const valEl = document.getElementById(id + '-val');
        if (valEl) {
            valEl.textContent = (id === 'enh-gamma') ? value.toFixed(1) : String(value);
        }
    }
}
