# Design: Batch-Based Question Sequencing and Pool Separation

This document specifies the question sequencing strategy for the reef boundary
mapping training guide. The current approach uses pre-allocated fixed batches
rather than client-side random selection.

## 1. Motivation

Earlier approaches generated random sessions from a seed or encoded question
lists in the URL. These had problems with reproducibility across dataset
versions and pool separation. The current approach uses deterministic,
hash-based pool allocation performed once by the pipeline, producing fixed
numbered batches with stable composition.

## 2. Current Approach

Question sequences are fully pre-allocated by
`scripts/03-oneoff-allocate-reefids-to-batches.py` and stored in the
allocation GeoPackage. The build script exports these as batch JSON files.
Each batch contains a fixed ordered list of 25 questions (5 per question
type). The user selects a numbered batch from the landing page and progresses
through the fixed sequence.

There is no client-side random selection, no configure screen, and no
length/difficulty parameters to choose. Batch composition is determined
entirely at allocation time.

## 3. URL Structure

```
#/pool/{mode}
#/q/{mode}/{batch}/{index}
#/video/{mode}/{batch}/{section}
#/results/{mode}/{batch}
#/review/{mode}/{batch}/{index}
```

Where:
- `mode`: `tutorial` or `test`
- `batch`: 1-based batch number
- `index`: 0-based question index within the batch
- `section`: question type section index (for video pages between type
  groups in tutorial mode)

The landing page (`#/`) shows Tutorial and Test buttons. Clicking one
navigates to the pool page (`#/pool/{mode}`) which displays a description
and the batch tile grid. Selecting a batch navigates to the first
unanswered question.

## 4. localStorage Key

Sessions are keyed by `{mode}-{batch:02d}` (e.g. `tutorial-01`, `test-03`).
This simple key replaces the previous encoded question-list string.

## 5. Tutorial and Test Pool Separation

### 5.1 Hash-Based Partitioning

Pool separation is guaranteed by the hash-based allocation algorithm
(see `14-design-pool-allocation.md` Section 2). Each reef feature is
assigned to exactly one pool (test, tutorial, or validation) based on
SHA-256 of its ReefID. This ensures mutual exclusivity by construction.

### 5.2 Single Allocation GeoPackage

All pools are stored in a single file:
```
data/{version}/in/batch-allocations.gpkg
```

Pool membership is determined by the `Pool` attribute on each reference area,
not by directory placement. The build script reads this single file and
exports separate batch JSON files per pool.

## 6. Question Order Within a Batch

Questions within a batch are ordered by type in the fixed sequence:
SAR → L2 → L3 → BPP → EAE. Within each type group, questions are ordered
by their allocation sequence number. For SAR questions, the enabled entries
(4 reef + 1 no-reef) are shuffled using a deterministic seed from the pool
and batch number during batch JSON export so no-reef questions appear at
unpredictable positions.

The order is deterministic for a given allocation, but can change when
Enabled or QType edits modify which entries are included in a batch.

## 7. Video Page Insertion

In tutorial mode, one video page is inserted between each question type
section (4 video pages per batch). Video selection uses the batch number
as a seed for deterministic selection from the geo-media dataset:
seed string = `{mode}-{batchNumber}:video:{section}`.

## 8. Handling Missing Locations

When the reef dataset is updated, a ReefID in the allocation GeoPackage may
no longer exist. The build script skips such reference areas with a warning.
The affected batch will have fewer than 25 questions. The application handles
short batches gracefully (progress dots reflect actual question count).

