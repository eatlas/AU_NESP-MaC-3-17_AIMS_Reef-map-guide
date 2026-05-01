# UI Design v1: Reef Mapping Training Guide

## 1. Flow Summary

```
[Landing Page] → [Configure Test] → [Question Loop] → [Results Summary]
                                          ↕
                                   [Review Mode]
```

Two modes: **Tutorial** (answers shown immediately) and **Test** (answers
revealed after completion). Both use the same question UI. The difference is
when the answer panel appears.

Two pools of curated locations: tutorial pool and test pool. A URL seed makes
any test configuration shareable and reproducible.

## 2. State Model

Each answered question is a record in localStorage:

```
{
  seed: "a3f7",
  questionIndex: 3,
  locationId: "RA-042",
  questionType: "classify-l2",
  userAnswer: { ... },
  score: 0.5,
  answered: true
}
```

A test block is a list of these records. Blocks persist in localStorage keyed
by seed + mode + length + difficulty. Users can resume or review any block.

## 3. Screen Designs

### 3.1 Landing Page

```
┌─────────────────────────────────────────────────────────┐
│                                                         │
│          🪸  Reef Boundary Mapping Guide                │
│                                                         │
│   Train your reef detection and classification skills   │
│   using satellite imagery from northern Australia.      │
│                                                         │
│  ┌─────────────┐  ┌─────────────┐                      │
│  │  Tutorial    │  │    Test     │                      │
│  │  (learn)     │  │  (scored)   │                      │
│  └─────────────┘  └─────────────┘                      │
│                                                         │
│  ── Previous Sessions ──────────────────────────────    │
│                                                         │
│  Tutorial · Short · Easy     12/20  ▓▓▓▓▓▓░░░░  [→]   │
│  Test · Long · Hard           Done  ▓▓▓▓▓▓▓▓▓▓  87%   │
│  Test · Short · Mixed         5/20  ▓▓░░░░░░░░  [→]   │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

Previous sessions show: mode, length, difficulty, progress bar, score (if
complete) or resume button (if partial). Sessions sorted most-recent first.

### 3.2 Configure Test

Appears after clicking Tutorial or Test on the landing page.

```
┌─────────────────────────────────────────────────────────┐
│  ← Back                          Tutorial Mode          │
│                                                         │
│  Length          ○ Short (20)    ● Long (40)            │
│                                                         │
│  Difficulty      ● Easy   ○ Medium   ○ Hard   ○ Mixed  │
│                                                         │
│  Seed (optional) [________]  (share this to give        │
│                               someone the same test)    │
│                                                         │
│              [ Start ]                                  │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

If seed is blank, one is generated and shown in the URL bar.

### 3.3 Question Screen — Layout

```
┌──────────────────────────────────────────────────────────────────────┐
│ Tutorial · Easy · Long          Q 7/40  ⬤⬤⬤⬤⬤⬤◉○○○...  [≡ Menu]  │
├────────────┬─────────────────────────────────────────────────────────┤
│            │                                                        │
│ IMAGE      │                                                        │
│ STYLES     │                                                        │
│            │                MAP VIEWER                               │
│ ● All Tide │               (satellite imagery)                      │
│ ○ Low Tide │                                                        │
│ ○ Infrared │           ┌───────────────────┐                        │
│ ○ LT Red   │           │   bounding box    │                        │
│ ○ AT Red   │           │                   │                        │
│ ○ AT Green │           └───────────────────┘                        │
│ ○ AT Local │                                                        │
│ ○ LT Local │                                                        │
│            │                                           [⟳ Reset]    │
│ OVERLAYS   ├────────────────────────────────────────────────────────┤
│ □ Outlines │  QUESTION PANEL                                        │
│ □ Labels   │                                                        │
│ □ Notes    │  Spot All Reefs  [?]                                   │
│            │  Click on the map to mark each reef you can see.       │
│ ▸ Enhance  │                                                        │
│   ▸ B/W pt │  Markers placed: 3          [ Clear All ]              │
│   ▸ Gamma  │                                                        │
│            │                 [ ◀ Prev ]  [ Next ▶ ]                 │
│            │                                                        │
└────────────┴────────────────────────────────────────────────────────┘
```

**Top bar:** Mode label, progress dots (filled = answered, ring = current,
hollow = unanswered), hamburger menu for exit/restart.

**Left panel:** Image style radio list (always visible). Overlay toggles.
Collapsible enhancement controls.

**Centre:** Map viewer. Bounding box outline. Reset view button.

**Bottom panel:** Question type label with [?] help icon (shows explanation
overlay). Question-specific controls. Prev/Next navigation.

### 3.4 Question Panel Variants

Each question type has a compact control layout in the bottom panel.

**Spot All Reefs:**
```
Spot All Reefs  [?]
Click on the map to mark each reef you can see.
Markers placed: 3                     [ Clear All ]
```

**Classify L2:**
```
Classify Reef Type  [?]         Feature 2 of 3  [◀][▶]
○ Coral Reef   ○ Rocky Reef   ○ Sand Bank   ○ Other
```

**Classify L3 + Confidence:**
```
Classify Feature Type  [?]      Feature 1 of 1  [◀][▶]
Type:  [ Coral Reef ▾ ]
Confidence:  ○ Very Low  ○ Low  ○ Medium  ○ High
```

**Boundary Point Placement:**
```
Boundary Placement  [?]         Feature 2 of 5  [◀][▶]
Drag the 4 markers to the reef boundary.
```

**Edge Accuracy:**
```
Edge Accuracy  [?]              Feature 1 of 2  [◀][▶]
Use the ruler to measure boundary uncertainty.
Estimate (m): [____]   [ Ruler Tool 📏 ]
```

### 3.5 Question Type Help Overlay

Triggered by [?] icon. Slides over the question panel, does not cover the map.

```
┌────────────────────────────────────────────────────────┐
│  Spot All Reefs                              [ ✕ ]     │
│                                                        │
│  Scan the satellite imagery within the bounding box    │
│  and click once on each reef feature you can find.     │
│  Switch between image styles to check for features     │
│  that are hard to see in true colour.                  │
│                                                        │
│  There may be zero reefs present.                      │
│                                                        │
│  Scoring: +1 per reef found, -1 per false marker,     │
│  -0.5 for double-marking the same reef.                │
│                                                        │
└────────────────────────────────────────────────────────┘
```

### 3.6 Tutorial Mode — Answer Reveal

In tutorial mode a [Show Answer] button appears below the question controls.
Clicking it expands the answer section in place.

```
┌────────────────────────────────────────────────────────┐
│  Spot All Reefs  [?]                                   │
│  Markers placed: 2                    [ Clear All ]    │
│                                                        │
│  [ Show Answer ]                                       │
│  ─────────────────────────────────────                 │
│  ✓ 3 reef features present                             │
│  Your score: 0.67                                      │
│                                                        │
│  Commentary: The third reef is a low-relief feature    │
│  visible only in the red-band enhancement. Switch to   │
│  AT Red to see the faint circular outline at the       │
│  southern edge of the bounding box.                    │
│                                                        │
│                     [ ◀ Prev ]  [ Next ▶ ]             │
└────────────────────────────────────────────────────────┘
```

Overlays (outlines, labels, annotation points) are toggled on automatically
when the answer is revealed.

### 3.7 Test Mode — During Test

No answer reveal. The bottom panel shows only the question controls and
navigation. An answered indicator appears on each question dot in the progress
bar.

```
┌────────────────────────────────────────────────────────┐
│  Classify Reef Type  [?]      Feature 1 of 2  [◀][▶]  │
│  ● Coral Reef  ○ Rocky Reef  ○ Sand Bank  ○ Other     │
│                                                        │
│                     [ ◀ Prev ]  [ Next ▶ ]             │
│                                                        │
│            Answered: 18/20     [ Finish Test ]         │
└────────────────────────────────────────────────────────┘
```

[Finish Test] becomes active once all questions are answered. The user can also
finish early (with a confirmation prompt).

### 3.8 Results Summary

Shown after completing a test. Also accessible from the landing page for any
completed block.

```
┌─────────────────────────────────────────────────────────┐
│  Test Results · Short · Easy · Seed: a3f7               │
│                                                         │
│  Overall Score: 78%   ████████░░                        │
│                                                         │
│  Spot All Reefs        4/4    100%  ████████████        │
│  Classify L2           3/4     75%  █████████░░░        │
│  Classify L3+Conf      2/4     63%  ████████░░░░        │
│  Boundary Placement    3/4     75%  █████████░░░        │
│  Edge Accuracy         3/4     69%  ████████░░░░        │
│                                                         │
│  ── Question Review ────────────────────────────────    │
│                                                         │
│  Q1  Spot All Reefs     RA-042  Easy   1.00  ✓  [→]   │
│  Q2  Classify L2        RA-118  Easy   0.50  △  [→]   │
│  Q3  Classify L3+Conf   RA-007  Easy   0.75  △  [→]   │
│  Q4  Boundary Place.    RA-203  Easy   1.00  ✓  [→]   │
│  ...                                                    │
│                                                         │
│  [ Copy Summary ]   [ Review Questions ]   [ Home ]    │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

[→] opens the question in review mode (same as tutorial: answer overlay shown).
[Copy Summary] generates a markdown text block with the results.
[Review Questions] enters a sequential walkthrough of all questions with
answers revealed.

### 3.9 Review Mode (Post-Test)

Identical to tutorial answer-reveal layout. The user's submitted answer is
shown alongside the correct answer. Prev/Next navigate through the test.

```
┌────────────────────────────────────────────────────────┐
│  REVIEW · Q2 of 20                                     │
│                                                        │
│  Classify Reef Type  [?]      Feature 1 of 2  [◀][▶]  │
│                                                        │
│  Your answer:   Rocky Reef  ✗                          │
│  Correct:       Coral Reef                             │
│                                                        │
│  Commentary: This feature has visible coral structure   │
│  in the low-tide red band. The dark tone in true       │
│  colour is from live coral cover, not rock substrate.  │
│                                                        │
│                 [ ◀ Prev ]  [ Next ▶ ]  [ Results ]    │
└────────────────────────────────────────────────────────┘
```

## 4. Navigation Flow

```
Landing Page
  ├── [Tutorial] → Configure → Question Loop (answers on demand)
  │                                └── Next question or → Results Summary
  ├── [Test]     → Configure → Question Loop (no answers)
  │                                └── [Finish Test] → Results Summary
  │                                                        └── [Review]
  └── [Resume]   → Question Loop (picks up where left off)
      [View]     → Results Summary (for completed blocks)
```

All state in localStorage. Closing the browser mid-test is safe. The landing
page always shows current blocks.

## 5. URL Scheme

```
#/                          Landing page
#/configure/tutorial        Configure tutorial
#/configure/test            Configure test
#/q/{seed}/{index}          Question screen
#/results/{seed}            Results summary
#/review/{seed}/{index}     Review mode
```

The seed encodes mode + length + difficulty + random component. Sharing the
URL `#/q/a3f7/1` gives someone an identical test.

## 6. Gamification Elements

These are lightweight. The application is professional but should feel
rewarding.

- **Progress dots** in the top bar fill as questions are answered.
- **Score flash** on answer reveal (tutorial): "+1.0 ✓" or "0.5 △" briefly
  animates.
- **Per-type badges** on the results page: "Perfect" for 100% on a type.
- **Streak counter** (optional): consecutive correct answers shown subtly.
- **Session history** on landing page gives a sense of progression.

No leaderboards, no timers, no penalties for retaking tests.

## 7. Responsive Considerations

Primary target: desktop with large monitor (matching QGIS workflow). The map
needs maximum space.

On narrower screens the left panel collapses to icons and the bottom panel
becomes a slide-up drawer. Not a priority for v1 but the layout should not
prevent it.

## 8. Open Design Questions

1. **Bottom panel height.** Should the question panel be a fixed height or
   resize per question type? Fixed height avoids map jumps. Resize gives more
   map space for simple questions.
2. **Progress dots vs progress bar.** Dots show per-question status but take
   horizontal space. A compact progress bar with fraction text is an
   alternative.
3. **Left panel width.** Eight image style names need ~140px. Enhancement
   sliders need ~200px. Should sliders be in a popout instead?
4. **Question ordering within a block.** Grouped by type (all detection, then
   all L2, etc.) or interleaved? Grouped is easier to get into a rhythm.
   Interleaved is more realistic.
5. **Partial answer saving.** Should unanswered questions save partial state
   (e.g., 2 of 3 features classified)? Or only save on explicit Next/Submit?
