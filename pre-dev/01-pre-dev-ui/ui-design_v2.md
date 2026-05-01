# UI Design v2: Reef Mapping Training Guide

Changes from v1: Added video pages between question sections. Resolved open
design questions. Added map/enhancement state persistence per question.
Restructured question sequencing into grouped sections with video breaks.

## 1. Flow Summary

```
[Landing] → [Configure] → [Section 1: Type A questions]
                                → [Video Page]
                           → [Section 2: Type B questions]
                                → [Video Page]
                           → [Section 3: Type C questions]
                                → ...
                           → [Results Summary] → [Review]
```

Tutorial mode: answers shown on demand, video pages between sections.
Test mode: answers revealed after completion, no video pages.

Two location pools: tutorial and test. URL seed makes any block shareable.

## 2. State Model

Each question record in localStorage:

```
{
  seed: "a3f7",
  questionIndex: 3,
  locationId: "RA-042",
  questionType: "classify-l2",
  userAnswer: { ... },
  score: 0.5,
  answered: true,
  mapState: {
    center: [146.2, -18.5],
    zoom: 14,
    activeStyle: "s2-lowtide",
    enhancements: {
      "s2-alltide": { blackR: 0, whiteR: 255, gamma: 1.0, ... },
      "s2-lowtide": { blackR: 10, whiteR: 170, gamma: 1.3, ... }
    }
  }
}
```

Map state (view centre, zoom, active style, per-style enhancement settings) is
saved when the user navigates away from a question. On return the view and
enhancements are restored exactly.

A test block is keyed by seed (encodes mode + length + difficulty + random).
All blocks persist in localStorage indefinitely. Landing page shows all blocks.

## 3. Question Sequencing

Questions are grouped by type within a block. A short (20 question) block:

```
Section 1:  Spot All Reefs        (4 questions)
            --- Video Page ---
Section 2:  Classify L2           (4 questions)
            --- Video Page ---
Section 3:  Classify L3 + Conf    (4 questions)
            --- Video Page ---
Section 4:  Boundary Placement    (4 questions)
            --- Video Page ---
Section 5:  Edge Accuracy         (4 questions)
            --- Results ---
```

Long block (40 questions): 8 per section, same structure.

Video pages appear only in tutorial mode. In test mode sections flow directly
into the next section without interruption.

Video selection is deterministic from the block seed. Each video page draws
from the geo-media dataset (HabitatRef=1, MediaType=Video) filtered to the
geographic region of the preceding questions where possible, falling back to
random selection.

## 4. Screen Designs

### 4.1 Landing Page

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
│  ── Your Sessions ──────────────────────────────────    │
│                                                         │
│  Tutorial · Short · Easy     12/20  ▓▓▓▓▓▓░░░░  [→]   │
│  Test · Long · Hard           Done  ▓▓▓▓▓▓▓▓▓▓  87%   │
│  Test · Short · Mixed        20/20  ▓▓▓▓▓▓▓▓▓▓  72%   │
│  Tutorial · Long · Medium     8/40  ▓▓░░░░░░░░  [→]   │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

All sessions are clickable. Incomplete: resume. Complete: view results and
review any question.

### 4.2 Configure

```
┌─────────────────────────────────────────────────────────┐
│  ← Back                          Tutorial Mode          │
│                                                         │
│  Length          ○ Short (20)    ● Long (40)            │
│                                                         │
│  Difficulty      ● Easy   ○ Medium   ○ Hard   ○ Mixed  │
│                                                         │
│  Seed (optional) [________]  (share to give someone     │
│                               the same questions)       │
│                                                         │
│              [ Start ]                                  │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

### 4.3 Question Screen — Layout

```
┌──────────────────────────────────────────────────────────────────────┐
│ Tutorial · Easy    Spot All Reefs  Q 3/4    ⬤⬤◉○  │⬤⬤○○│...  [≡]  │
├────────────┬─────────────────────────────────────────────────────────┤
│            │                                                        │
│ IMAGE      │                                                        │
│ STYLES     │                MAP VIEWER                               │
│            │                                                        │
│ ● All Tide │                                                        │
│ ○ Low Tide │           ┌───────────────────┐                        │
│ ○ Infrared │           │   bounding box    │                        │
│ ○ LT Red   │           │                   │                        │
│ ○ AT Red   │           └───────────────────┘                        │
│ ○ AT Green │                                                        │
│ ○ AT Local │                                           [⟳ Reset]    │
│ ○ LT Local │                                                        │
│            ├────────────────────────────────────────────────────────┤
│ OVERLAYS   │  QUESTION PANEL                                        │
│ □ Outlines │                                                        │
│ □ Labels   │  Spot All Reefs  [?]                                   │
│ □ Notes    │  Click on the map to mark each reef you can see.       │
│            │                                                        │
│ B/W POINTS │  Markers placed: 3          [ Clear All ]              │
│ Black [■■░]│                                                        │
│ White [■■■]│  [ Show Answer ]                                       │
│ Gamma [■░░]│                                                        │
│ [Reset]    │                 [ ◀ Prev ]  [ Next ▶ ]                 │
│            │                                                        │
└────────────┴────────────────────────────────────────────────────────┘
```

**Top bar:** Mode + difficulty, current question type, position within section,
progress dots grouped by section (separated by │). Sections fill left to right.

**Left panel:** Image styles (radio), overlay toggles, B/W point sliders and
gamma always visible (not collapsed). Reset button returns current style to
presets.

**Centre:** Map viewer with bounding box outline and reset view button.

**Bottom panel:** Variable height depending on question type. Question type
label with [?] help icon. Question controls. Navigation buttons.

### 4.4 Question Panel Variants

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

### 4.5 Tutorial Answer Reveal

Shown in-place after clicking [Show Answer]. Bottom panel expands.

```
┌────────────────────────────────────────────────────────┐
│  Spot All Reefs  [?]                                   │
│  Markers placed: 2                    [ Clear All ]    │
│                                                        │
│  ── Answer ──────────────────── Score: 0.67 ───────    │
│  ✓ 3 reef features present                             │
│                                                        │
│  Commentary: The third reef is a low-relief feature    │
│  visible only in the red-band enhancement. Switch to   │
│  AT Red to see the faint circular outline at the       │
│  southern edge of the bounding box.                    │
│                                                        │
│                     [ ◀ Prev ]  [ Next ▶ ]             │
└────────────────────────────────────────────────────────┘
```

Overlays toggle on automatically. Score flashes briefly: "+0.67 △".

### 4.6 Video Page (Tutorial Only)

Appears between question type sections. Full-width layout, no left panel.

```
┌──────────────────────────────────────────────────────────────────────┐
│ Tutorial · Easy          🎬 Field Reference           [≡ Menu]       │
├──────────────────────────────────┬───────────────────────────────────┤
│                                  │                                   │
│                                  │                                   │
│        EMBEDDED YOUTUBE          │         MAP VIEWER                │
│          VIDEO PLAYER            │    (same layer controls as        │
│                                  │     question screen, full         │
│                                  │     style switching and           │
│    ┌──────────────────────┐      │     enhancement)                  │
│    │                      │      │                                   │
│    │     advancement       │      │    ┌─────────────────┐           │
│    │                      │      │    │  video polygon   │           │
│    │                      │      │    │  (highlighted)   │           │
│    └──────────────────────┘      │    └─────────────────┘           │
│                                  │                                   │
│    [ ⛶ Fullscreen ]              │                                   │
│                                  │                                   │
├──────────────────────────────────┴───────────────────────────────────┤
│                                                                      │
│  Oyster Stacks, Ningaloo Reef                                        │
│  This video shows dense coral cover on the shallow reef flat.        │
│  Compare the dark tones in All Tide imagery with the live coral      │
│  visible in the underwater footage.                                  │
│                                                                      │
│  Highlight: Ningaloo backreef coral                                  │
│  Author: Ocean Wanderer                                              │
│                                                                      │
│                        [ Continue → ]                                 │
│                                                                      │
└──────────────────────────────────────────────────────────────────────┘
```

**Left half:** Embedded YouTube player (iframe) starting at the timecoded URL.
Fullscreen button expands player only.

**Right half:** Map viewer with the video's polygon geometry highlighted. All
image styles and enhancement controls available (via a compact toolbar or the
same left panel pattern used in questions).

**Bottom:** Location name, notes from the dataset, highlight category, author
attribution. [Continue →] proceeds to the next question section.

The map on the video page uses the same layer/enhancement system as the
question screen so the user can explore the satellite imagery at that location.

### 4.7 Test Mode — During Test

No answer reveal. No video pages. Sections flow directly.

```
┌────────────────────────────────────────────────────────┐
│  Classify Reef Type  [?]      Feature 1 of 2  [◀][▶]  │
│  ● Coral Reef  ○ Rocky Reef  ○ Sand Bank  ○ Other     │
│                                                        │
│                     [ ◀ Prev ]  [ Next ▶ ]             │
│                                                        │
│       Answered: 18/20            [ Finish Test ]       │
└────────────────────────────────────────────────────────┘
```

[Finish Test] active once all answered. Can finish early with confirmation.

### 4.8 Results Summary

Accessible from landing page for any completed block.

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
│  ── Questions ──────────────────────────────────────    │
│                                                         │
│  Q1  Spot All Reefs     RA-042  Easy   1.00  ✓  [→]   │
│  Q2  Spot All Reefs     RA-118  Easy   0.50  △  [→]   │
│  Q3  Spot All Reefs     RA-007  Easy   0.75  △  [→]   │
│  Q4  Spot All Reefs     RA-203  Easy   1.00  ✓  [→]   │
│  Q5  Classify L2        RA-055  Easy   0.50  △  [→]   │
│  ...                                                    │
│                                                         │
│  [ Copy Summary ]   [ Review All ]   [ Home ]          │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

[→] jumps to that question in review mode. [Review All] steps through
sequentially with answers shown.

### 4.9 Review Mode (Post-Test)

Same layout as question screen. User's answer and correct answer shown.
Map state restored to what the user had when they submitted.

```
┌────────────────────────────────────────────────────────┐
│  REVIEW · Q5 of 20                                     │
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
│             [ ◀ Prev ]  [ Next ▶ ]  [ Results ]        │
└────────────────────────────────────────────────────────┘
```

Map shows the bounding box with overlays toggled on. Enhancement settings
restored to what the user had at submission time so they can see exactly what
they were looking at.

## 5. Navigation Flow

```
Landing Page
  ├── [Tutorial] → Configure → Section 1 Questions → Video → Section 2 → ...
  │                                                           → Results
  ├── [Test]     → Configure → Section 1 → Section 2 → ... → Results
  │                                                              └── Review
  ├── [Resume]   → Question/Video (picks up where left off)
  └── [View]     → Results (any completed block, can review questions)
```

## 6. URL Scheme

```
#/                          Landing page
#/configure/tutorial        Configure tutorial
#/configure/test            Configure test
#/q/{seed}/{index}          Question screen
#/video/{seed}/{section}    Video page (tutorial)
#/results/{seed}            Results summary
#/review/{seed}/{index}     Review mode
```

Seed encodes: mode + length + difficulty + random. Sharing any URL gives the
recipient the same block.

## 7. State Persistence

Saved to localStorage on every [Next], [Prev], or [Show Answer]:

- **Per question:** user answer, score, answered flag, map state (centre, zoom,
  active style, per-style enhancement values).
- **Per block:** seed, mode, length, difficulty, current index, completion
  status, overall scores.

On resume: block state is read, user is placed at their last unanswered
question. On review: map state is restored from the saved record.

Save triggers: navigation away from a question (Next, Prev, Finish, or browser
close via `beforeunload`).

## 8. Gamification

- Progress dots fill per-section with │ separators showing section boundaries.
- Score flash on tutorial answer reveal.
- Per-type badges on results: "Perfect" for 100%.
- Session history on landing page with progress bars.
- No timers, no leaderboards.

## 9. Video Page Data Requirements

Source: `data/{version}/in-3p/Geo-media/AU_AIMS_NESP-3-17_Reef-map-geo-media.shp`

Filtered at build time:
- `HabitatRef = 1`
- `MediaType = "Video"`

Fields used by the web app:
- `RegionName` → location title
- `URL` → YouTube embed URL (timecoded)
- `Notes` → description text
- `Highlight` → category label
- `Author` → attribution
- Geometry (polygon) → map overlay

Build script converts filtered features to GeoJSON and includes in the site
data directory. Video assignment to sections is deterministic from the block
seed, preferring videos geographically near the preceding questions.

## 10. Resolved Design Decisions (from v1 Section 8)

1. **Bottom panel height:** Variable per question type and state (collapsed vs
   answer revealed). Map resizes accordingly.
2. **Progress indicator:** Dots grouped by section with │ separators.
3. **Enhancement controls:** B/W point sliders and gamma always visible in left
   panel (not collapsed). Frequently used.
4. **Question ordering:** Grouped by type. Sections in fixed order: Spot All
   Reefs → Classify L2 → Classify L3 → Boundary → Edge Accuracy.
5. **Answer saving:** State saved on Next/Prev/Submit navigation.

## 11. Open Design Questions

1. **Video page map controls.** Full left panel (same as questions) or a
   compact floating toolbar? The left panel is consistent but may crowd the
   split layout.
2. **Number of videos per block.** One between each section (4 per short block,
   4 per long block)? Or fewer to keep momentum?
3. **Video geographic matching.** Strict (must be near preceding questions) or
   relaxed (any from pool, preferring nearby)? Strict may not have enough
   coverage in all regions.
4. **Landing page session limit.** Show all sessions forever, or cap at N most
   recent with an "older" expandable section?
5. **Enhancement state scope.** Save per-style settings globally (carry across
   questions) or per-question only? Global means tweaks persist as defaults.
   Per-question means each starts fresh from presets.
