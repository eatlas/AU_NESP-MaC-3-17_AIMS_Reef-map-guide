# Post-Implementation Documentation Update Checklist

Changes to apply to documents 02-11 after the pool allocation refactor
(14) and validation feature (12, 13) are implemented. Details are in
those design documents; this list is a reminder of what needs updating.

## Document 02 — Design: Reef Map Guide

- [ ] Remove KeyConcept from reference area schema, controlled vocabulary
      list, QAQC curation steps and diversity-weighted selection logic.
- [ ] Update pool JSON description (replaced by batch JSON files).
- [ ] Replace configure screen description with batch listing landing page.
- [ ] Update URL scheme from question-list encoding to batch-based routes.
- [ ] Update L2 options from four choices to three (Sediment replaces
      Sand Bank; Other removed).
- [ ] Replace l3ToL2 keyword heuristic description with lookup table
      reference.
- [ ] Remove edge accuracy lines from EAE question description.
- [ ] Update session state description (batch-keyed, no length field).
- [ ] Note removal of client-side random selection and diversity weighting.
- [ ] Update data pipeline section to reference new script structure
      (02-oneoff, 03-oneoff replacing 02-select-training-candidates).
- [ ] Update source dataset filter to include CS-Features pattern.

## Document 03 — Design: UI

- [ ] Replace configure screen wireframe/description with batch grid.
- [ ] Update landing page layout (no session list, batch tiles instead).
- [ ] Remove delete session button reference.
- [ ] Update progress dot description (derived from block.questions).

## Document 06 — Design: Data Pipeline

- [ ] Replace pipeline script table with new structure.
- [ ] Remove per-batch GeoPackage directory workflow; replace with single
      batch-allocations.gpkg.
- [ ] Remove edge accuracy line export step.
- [ ] Add batch JSON export step.
- [ ] Update build script description to reflect single-GeoPackage input.
- [ ] Add version.js generation step.

## Document 09 — Design: Question Sequencing

- [ ] Replace client-side random selection with pre-allocated fixed order.
- [ ] Remove length and difficulty parameters from session creation.
- [ ] Update video page insertion description (batch-based seed).
- [ ] Note that question order within a batch is fixed at allocation time.

## Document 11 — Implementation

- [ ] Update file list and script references.
- [ ] Update TypeScript interface definitions (ReferenceArea, BlockRecord).
- [ ] Remove references to encodeQuestionList/decodeQuestionList.
- [ ] Update router URL patterns.
- [ ] Remove configure screen implementation notes.
