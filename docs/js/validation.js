"use strict";
/**
 * validation.ts — Validation landing page renderer.
 *
 * Renders the #/pool/validate route with tabs, metadata fields,
 * batch table, download/load controls.
 */
function renderValidationLanding() {
    const app = document.getElementById('app');
    const store = ValidationState.load();
    const tab = ValidationState.getActiveTab(store);
    app.innerHTML = buildValidationPage(store);
    wireValidationPage(store);
}
function buildValidationPage(store) {
    const tab = ValidationState.getActiveTab(store);
    // Tab strip
    let tabsHtml = '';
    for (let i = 0; i < store.tabs.length; i++) {
        const t = store.tabs[i];
        const activeClass = i === store.activeTab ? ' active' : '';
        const label = t.name || 'Unnamed';
        const closeBtn = t.closeable
            ? `<span class="val-tab-close" data-tab-idx="${i}" title="Close tab">&times;</span>`
            : '';
        tabsHtml += `<span class="val-tab${activeClass}" data-tab-idx="${i}">${escapeHtmlVal(label)}${closeBtn}</span>`;
    }
    // Lock icon
    const lockIcon = tab.locked ? '&#128274;' : '&#128275;';
    const lockTitle = tab.locked ? 'Locked (click to unlock)' : 'Unlocked (click to lock)';
    // Action buttons
    const downloadDisabled = !tab.name ? ' disabled' : '';
    let html = '<div class="validation-landing">';
    html += '<div class="pool-header">';
    html += '<button class="back-btn" id="val-back">&larr; Back</button>';
    html += '<h1>Validation</h1>';
    html += '</div>';
    // Introduction
    html += '<div class="pool-intro">';
    html += '<p>Validation exercises measure inter-operator agreement on reef boundary mapping. ';
    html += 'Each batch presents 25 locations to digitise independently. Your boundary point placements ';
    html += 'and classifications are compared against the reference mapping to quantify consistency.</p>';
    html += '</div>';
    // Tab strip + actions
    html += '<div class="val-tab-strip">';
    html += '<div class="val-tabs">' + tabsHtml + '</div>';
    html += '<div class="val-tab-actions">';
    html += `<span class="val-lock-icon" id="val-lock" title="${lockTitle}">${lockIcon}</span>`;
    html += `<button class="val-action-btn" id="val-download"${downloadDisabled}>Download</button>`;
    html += '<button class="val-action-btn" id="val-load">Load</button>';
    html += '</div>';
    html += '</div>';
    // Tab content: metadata + batch table
    html += '<div class="val-tab-content">';
    // Metadata fields
    const nameDisabled = tab.locked ? ' disabled' : '';
    const expertiseDisabled = tab.locked ? ' disabled' : '';
    html += '<div class="val-metadata">';
    html += '<div class="val-field">';
    html += '<label for="val-name">Name</label>';
    html += `<input type="text" id="val-name" value="${escapeHtmlVal(tab.name)}" placeholder="Enter your name to begin"${nameDisabled}>`;
    html += '</div>';
    html += '<div class="val-field">';
    html += '<label>Expertise</label>';
    html += '<div class="val-radio-group">';
    html += `<label><input type="radio" name="val-expertise" value="Expert"${tab.expertise === 'Expert' ? ' checked' : ''}${expertiseDisabled}> Expert</label>`;
    html += `<label><input type="radio" name="val-expertise" value="Novice"${tab.expertise === 'Novice' ? ' checked' : ''}${expertiseDisabled}> Novice</label>`;
    html += '</div>';
    html += '</div>';
    html += '</div>';
    // Batch table (hidden if no name)
    if (!tab.name) {
        html += '<p class="val-prompt">Enter your name above to begin validating.</p>';
    }
    else {
        html += '<div id="val-batch-table-container">';
        html += '<p class="loading">Loading batches...</p>';
        html += '</div>';
    }
    html += '</div>'; // val-tab-content
    html += '<input type="file" id="val-file-input" accept=".geojson,.json" style="display:none">';
    html += '</div>'; // validation-landing
    return html;
}
function buildBatchTable(store, batches) {
    const tab = ValidationState.getActiveTab(store);
    if (batches.length === 0) {
        return '<p class="val-warning">Validation data not available. Run the data pipeline to generate validation batches.</p>';
    }
    let html = '<table class="val-batch-table">';
    html += '<thead><tr>';
    html += '<th>Batch</th><th>Progress</th><th>Action</th><th>Notes</th><th>Time</th>';
    html += '<th>False Reefs</th><th>Boundary p50</th><th>L2 match</th><th>Confidence</th><th>Attachment</th><th>DepthCat</th>';
    html += '</tr></thead><tbody>';
    for (const b of batches) {
        const batchNum = b.batchNumber;
        const total = b.questions.length;
        const progress = ValidationState.getBatchProgress(tab, batchNum);
        const answered = progress.answered;
        const isComplete = ValidationState.isBatchComplete(tab, batchNum, total);
        const rowClass = isComplete ? ' class="batch-complete"' : '';
        const pct = total > 0 ? Math.round((answered / total) * 100) : 0;
        const actionLabel = tab.locked ? 'View' : (answered > 0 ? 'Resume' : 'Start');
        const actionDisabled = '';
        // Count notes and sum time
        let noteCount = 0;
        let totalTime = 0;
        const batchRecords = tab.batches[batchNum];
        if (batchRecords) {
            for (const rec of batchRecords) {
                if (rec.note)
                    noteCount++;
                if (rec.timeSeconds)
                    totalTime += rec.timeSeconds;
            }
        }
        const timeLabel = totalTime > 0 ? Math.round(totalTime / 60) + ' min' : '';
        html += `<tr${rowClass}>`;
        html += `<td>${batchNum}</td>`;
        html += `<td><div class="val-progress-cell"><div class="batch-progress"><div class="batch-progress-fill" style="width:${pct}%"></div></div><span>${answered}/${total}</span></div></td>`;
        html += `<td><button class="val-batch-action" data-batch="${batchNum}"${actionDisabled}>${actionLabel}</button></td>`;
        html += `<td>${noteCount > 0 ? noteCount : ''}</td>`;
        html += `<td>${timeLabel}</td>`;
        // Metric columns (blank if incomplete)
        if (isComplete && typeof ValidationMetrics !== 'undefined') {
            const metrics = ValidationMetrics.computeBatchMetrics(tab, batchNum);
            html += `<td>${metrics.falseReefCount > 0 ? metrics.falseReefCount : ''}</td>`;
            html += `<td>${metrics.boundaryP50 != null ? metrics.boundaryP50.toFixed(0) + ' m' : ''}</td>`;
            html += `<td>${metrics.l2Match != null ? Math.round(metrics.l2Match * 100) + '%' : ''}</td>`;
            html += `<td>${metrics.confidenceMeanDiff != null ? metrics.confidenceMeanDiff.toFixed(2) : ''}</td>`;
            html += `<td>${metrics.attachmentMatch != null ? Math.round(metrics.attachmentMatch * 100) + '%' : ''}</td>`;
            html += `<td>${metrics.depthCatMeanDiff != null ? metrics.depthCatMeanDiff.toFixed(2) : ''}</td>`;
        }
        else {
            html += '<td></td><td></td><td></td><td></td><td></td><td></td>';
        }
        html += '</tr>';
    }
    html += '</tbody></table>';
    return html;
}
function wireValidationPage(store) {
    // Back button
    document.getElementById('val-back').addEventListener('click', () => {
        App.navigate('#/');
    });
    // Tab clicks
    document.querySelectorAll('.val-tab').forEach(el => {
        el.addEventListener('click', (e) => {
            const target = e.target;
            // Don't switch tab if close button was clicked
            if (target.classList.contains('val-tab-close'))
                return;
            const idx = parseInt(el.dataset.tabIdx, 10);
            if (idx !== store.activeTab) {
                store.activeTab = idx;
                ValidationState.save(store);
                renderValidationLanding();
            }
        });
    });
    // Tab close buttons
    document.querySelectorAll('.val-tab-close').forEach(el => {
        el.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = parseInt(el.dataset.tabIdx, 10);
            // Delete associated AppState blocks for batches in this tab
            const closingTab = store.tabs[idx];
            if (closingTab && closingTab.batches) {
                for (const batchKey of Object.keys(closingTab.batches)) {
                    const sessionKey = AppState.sessionKey('validate', parseInt(batchKey, 10));
                    AppState.deleteBlock(sessionKey);
                }
            }
            ValidationState.removeTab(store, idx);
            ValidationState.save(store);
            renderValidationLanding();
        });
    });
    // Lock toggle
    document.getElementById('val-lock').addEventListener('click', () => {
        const tab = ValidationState.getActiveTab(store);
        tab.locked = !tab.locked;
        ValidationState.save(store);
        renderValidationLanding();
    });
    // Name input
    const nameInput = document.getElementById('val-name');
    if (nameInput) {
        nameInput.addEventListener('input', () => {
            const tab = ValidationState.getActiveTab(store);
            tab.name = nameInput.value.trim();
            ValidationState.save(store);
            // Update tab label
            const activeTabEl = document.querySelector('.val-tab.active');
            if (activeTabEl) {
                const closeBtn = activeTabEl.querySelector('.val-tab-close');
                const closeBtnHtml = closeBtn ? closeBtn.outerHTML : '';
                activeTabEl.innerHTML = escapeHtmlVal(tab.name || 'Unnamed') + closeBtnHtml;
            }
            // Show batch table if name was just entered
            if (tab.name && !document.querySelector('.val-batch-table')) {
                loadAndRenderBatchTable(store);
            }
        });
    }
    // Expertise radios
    document.querySelectorAll('input[name="val-expertise"]').forEach(radio => {
        radio.addEventListener('change', () => {
            const tab = ValidationState.getActiveTab(store);
            tab.expertise = radio.value;
            ValidationState.save(store);
        });
    });
    // Download button
    document.getElementById('val-download').addEventListener('click', () => {
        const tab = ValidationState.getActiveTab(store);
        if (!tab.name)
            return;
        // Compute centroids for export
        updateExportCentroids(tab);
        const geojson = ValidationState.exportGeoJSON(tab);
        const now = new Date();
        const dateStr = now.getFullYear() + '-' +
            String(now.getMonth() + 1).padStart(2, '0') + '-' +
            String(now.getDate()).padStart(2, '0');
        const filename = `validation-${tab.name.replace(/[^a-zA-Z0-9]/g, '-')}-${dateStr}.geojson`;
        const blob = new Blob([JSON.stringify(geojson, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    });
    // Load button
    document.getElementById('val-load').addEventListener('click', () => {
        const fileInput = document.getElementById('val-file-input');
        fileInput.click();
    });
    // File input change
    const fileInput = document.getElementById('val-file-input');
    fileInput.addEventListener('change', () => {
        var _a;
        const file = (_a = fileInput.files) === null || _a === void 0 ? void 0 : _a[0];
        if (!file)
            return;
        const reader = new FileReader();
        reader.onload = () => {
            var _a;
            try {
                const geojson = JSON.parse(reader.result);
                if (!geojson || geojson.type !== 'FeatureCollection') {
                    alert('Invalid file: expected a GeoJSON FeatureCollection.');
                    return;
                }
                const importName = ((_a = geojson.metadata) === null || _a === void 0 ? void 0 : _a.validator) || 'Imported';
                // Check for existing tab with same name
                let existingIdx = -1;
                for (let i = 0; i < store.tabs.length; i++) {
                    if (store.tabs[i].name === importName) {
                        existingIdx = i;
                        break;
                    }
                }
                if (existingIdx >= 0) {
                    if (!confirm(`Replace existing data for '${importName}'?`)) {
                        return;
                    }
                }
                const result = ValidationState.importGeoJSON(geojson, store);
                store.activeTab = result.tabIndex;
                ValidationState.save(store);
                renderValidationLanding();
            }
            catch (_b) {
                alert('Could not parse file as valid GeoJSON.');
            }
        };
        reader.readAsText(file);
        // Reset input so the same file can be loaded again
        fileInput.value = '';
    });
    // Load batch table if name is set
    const tab = ValidationState.getActiveTab(store);
    if (tab.name) {
        loadAndRenderBatchTable(store);
    }
}
function loadAndRenderBatchTable(store) {
    const container = document.getElementById('val-batch-table-container');
    if (!container) {
        // Container may not exist if name not entered yet; add it
        const prompt = document.querySelector('.val-prompt');
        if (prompt) {
            const div = document.createElement('div');
            div.id = 'val-batch-table-container';
            div.innerHTML = '<p class="loading">Loading batches...</p>';
            prompt.replaceWith(div);
        }
        else {
            return;
        }
    }
    const tableContainer = document.getElementById('val-batch-table-container');
    TrainingData.loadBatches('validate').then(batches => {
        tableContainer.innerHTML = buildBatchTable(store, batches);
        wireBatchActions(store);
    }).catch(() => {
        tableContainer.innerHTML = '<p class="val-warning">Validation data not available. Run the data pipeline to generate validation batches.</p>';
    });
}
function wireBatchActions(store) {
    const tab = ValidationState.getActiveTab(store);
    document.querySelectorAll('.val-batch-action').forEach(btn => {
        btn.addEventListener('click', () => {
            const batchNum = parseInt(btn.dataset.batch, 10);
            // Find first unassessed feature in this batch
            let resumeIndex = 0;
            const records = tab.batches[batchNum];
            if (records) {
                for (let i = 0; i < records.length; i++) {
                    if (!records[i] || !records[i].answered) {
                        resumeIndex = i;
                        break;
                    }
                    if (i === records.length - 1)
                        resumeIndex = i;
                }
            }
            App.navigate('#/q/validate/' + batchNum + '/' + resumeIndex);
        });
    });
}
function updateExportCentroids(tab) {
    // Update centroid coordinates in the export by looking up answer features
    // This is done lazily at export time if TrainingData is loaded
    if (!TrainingData.isLoaded())
        return;
    for (const batchKey of Object.keys(tab.batches)) {
        const records = tab.batches[parseInt(batchKey, 10)];
        if (!records)
            continue;
        // Centroids will be computed during exportGeoJSON from answer features
        // For now we leave them at [0,0] — post-processing handles this
    }
}
/** Escape HTML for safe insertion into the DOM. */
function escapeHtmlVal(text) {
    const div = document.createElement('div');
    div.appendChild(document.createTextNode(text));
    return div.innerHTML;
}
//# sourceMappingURL=validation.js.map