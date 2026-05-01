# Known Bugs

Outstanding defects identified during Phase 1–2 development and design review.
Bugs that were fixed in the same session they were found are not listed here.
Each entry notes the affected file(s), the incorrect behaviour, the correct
behaviour and the phase in which it should be fixed.

---

## BUG-01: Single-band toggle not disabled for per-channel presets

**Phase to fix:** Phase 3  
**Affected files:** `src/enhancement.ts`

**Incorrect behaviour.** The single-band radio buttons (Off / R / G / B) are
rendered in all states, regardless of which image style is active. Selecting
a single-band option while a per-channel (Local contrast) preset is active
produces inconsistent results. The Local contrast presets (`s2-alltide-local`,
`s2-lowtide-local`) apply independent black and white points to each colour
channel, and combining this with single-band greyscale output is not a
meaningful or intended mode.

**Correct behaviour.** When the active preset has `mode: 'per-channel'` (as
defined in `MapViewer.PRESETS`), the single-band radio buttons should be
disabled and visually indicated as unavailable (e.g. greyed out). The current
single-band selection should be forced back to `0` (Off) when switching to a
per-channel preset if a band was previously selected. When switching away from
a per-channel preset to a sync preset, single-band controls should be
re-enabled.

**Implementation note.** `EnhancementControls.syncFromMap()` is already called
whenever the active preset changes (via the style radio list in `app.ts`). The
fix is to add a check in `syncFromMap()`: read the current preset's `mode` from
`MapViewer.PRESETS[activePreset]`, and toggle the `disabled` attribute on the
single-band radio inputs accordingly.

---

## BUG-02: Video page Continue button uses section string as question index

**Phase to fix:** Phase 4  
**Affected files:** `src/app.ts` (`renderVideo`)

**Incorrect behaviour.** The current stub implementation navigates to
`#/q/${seed}/${section}` on Continue, passing the section identifier directly
as a question index. For section `"1"` this navigates to question index 1,
which is coincidentally close to correct for the first section break. For later
sections the index will be wrong.

**Correct behaviour.** Under the URL-hash sequencing design
(`09-design-question-sequencing.md`), the Continue button must advance to the
first question of the next section. The video page receives a section number,
and the question index of the first question in the following section must be
computed from the decoded question list (i.e. find the first question index
whose type differs from the previous section's type).

**Note.** This bug will be partially superseded by the session URL changes in
Phase 3 (the `seed` parameter will be replaced by the encoded question list).
The full fix should be implemented in Phase 4 when video pages are built.
