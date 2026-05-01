# UI Design v3: Reef Mapping Training Guide

Changes from v2: Swapped video/map positions on video page. Added resizable
split with quick-swap. Resolved all open questions. Clarified enhancement state
as global (persistent across questions, saved on submit, restored on review).

## 1. Flow Summary

```
[Landing] → [Configure] → [Section 1: Type A questions]
                                → [Video Page]
                           → [Section 2: Type B questions]
                                → [Video Page]
                           → ...
                           → [Results Summary] → [Review]
```

Tutorial: answers on demand, one video page between each section.
Test: answers after completion, no video pages.

Two location pools (tutorial, test). URL seed makes blocks shareable.

## 2. State Model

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
    activeStyle: "s2-lowtide"
  }
}
```

**Enhancement settings are global**, not per-question. A single set of per-style
enhancement values persists across the entire session. When the user tweaks
contrast on one question it carries forward to the next. On submit, the current
global enhancement state is snapshotted into the question record so it can be
restored during review.

Block-level record:
```
{
  seed: "a3f7",
  mode: "tutorial",
  length: 20,
  difficulty: "easy",
  currentIndex: 7,
  completed: false,
  enhancementState: { ... },  // current global settings
  questions: [ ... ]
}
```

Sessions persist in localStorage indefinitely. Users can delete individual
sessions from the landing page.

## 3. Question Sequencing

Grouped by type, one video break between sections.

Short block (20 questions):
```
Spot All Reefs (4) → Video → Classify L2 (4) → Video →
Classify L3 (4) → Video → Boundary (4) → Video → Edge Accuracy (4) → Results
```

Long block (40 questions): 8 per section, same structure.

Videos drawn randomly from the geo-media pool (HabitatRef=1, MediaType=Video),
deterministic from seed. No geographic constraint.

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
│  Tutorial · Short · Easy     12/20  ▓▓▓▓▓▓░░░░  [→][✕]│
│  Test · Long · Hard           Done  ▓▓▓▓▓▓▓▓▓▓  87% [✕]│
│  Test · Short · Mixed        20/20  ▓▓▓▓▓▓▓▓▓▓  72% [✕]│
│  Tutorial · Long · Medium     8/40  ▓▓░░░░░░░░  [→][✕]│
│                                                         │
└─────────────────────────────────────────────────────────┘
```

[✕] deletes a session (with confirmation). All sessions kept forever.
Incomplete: [→] resumes. Complete: click row to view results.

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

Enhancement sliders always visible in left panel. [Reset] returns current
style to presets. Enhancement values carry across questions (global state).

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
│  AT Red to see the faint circular outline.             │
│                                                        │
│                     [ ◀ Prev ]  [ Next ▶ ]             │
└────────────────────────────────────────────────────────┘
```

### 4.6 Video Page (Tutorial Only)

Map on left (with controls), video on right. Resizable split.

```
┌──────────────────────────────────────────────────────────────────────┐
│ Tutorial · Easy          🎬 Field Reference              [≡ Menu]    │
├────────────┬─────────────────────┬┬──────────────────────────────────┤
│            │                     ││                                  │
│ IMAGE      │                     ││                                  │
│ STYLES     │    MAP VIEWER       ││     EMBEDDED YOUTUBE             │
│            │                     ││       VIDEO PLAYER               │
│ ● All Tide │                     ││                                  │
│ ○ Low Tide │  ┌──────────┐       ││  ┌────────────────────────┐     │
│ ○ Infrared │  │  video   │       ││  │                        │     │
│ ○ LT Red   │  │  polygon │       ││  │                        │     │
│ ○ AT Red   │  │(highlight)│      ││  │                        │     │
│ ○ AT Green │  └──────────┘       ││  └────────────────────────┘     │
│ ○ AT Local │                     ││                                  │
│ ○ LT Local │                     ││  [ ⛶ Fullscreen ]               │
│            │                     ││                                  │
│ □ Outlines │                     ││                                  │
│            │                     ││                                  │
│ B/W [■■░]  │              [◀ ║ ▶]                                   │
│ Wht [■■■]  │           (divider with                                │
│ Gam [■░░]  │            step arrows)                                │
├────────────┴─────────────────────┴┴──────────────────────────────────┤
│                                                                      │
│  Oyster Stacks, Ningaloo Reef                                        │
│  This video shows dense coral cover on the shallow reef flat.        │
│  Highlight: Ningaloo backreef coral · Author: Ocean Wanderer         │
│                                                                      │
│                                                  [ Continue → ]       │
│                                                                      │
└──────────────────────────────────────────────────────────────────────┘
```

**Split controls:** The divider bar between map and video has two small arrow
buttons (◀ ▶) centred vertically on it. Clicking steps through three split
levels: 25/75 → 50/50 → 75/25. The divider is also draggable for fine
adjustment. Default: 25% map / 75% video.

**Left side:** Map with full layer controls in the same left panel as the
question screen. Video polygon highlighted on the map. All image styles and
enhancements available.

**Right side:** YouTube embed (iframe, timecoded). Fullscreen button expands
video only (browser native fullscreen on iframe).

**Bottom strip:** Location name, notes, highlight category, author. [Continue →]
proceeds to next question section.

**Collapsing controls:** The left panel (styles, overlays, sliders) can be
collapsed to a narrow icon strip (~40px) by clicking a toggle arrow at the
panel edge. This gives maximum space to the map and video when controls are not
needed. The panel state (expanded/collapsed) persists across the session.

### 4.7 Test Mode — During Test

No answer reveal. No video pages.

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

### 4.8 Results Summary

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
│  ...                                                    │
│                                                         │
│  [ Copy Summary ]   [ Review All ]   [ Home ]          │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

### 4.9 Review Mode

Map state restored from snapshot saved at submit time (centre, zoom, active
style). Global enhancement settings also restored so the reviewer sees exactly
what the user was looking at.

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
│  in the low-tide red band.                             │
│                                                        │
│             [ ◀ Prev ]  [ Next ▶ ]  [ Results ]        │
└────────────────────────────────────────────────────────┘
```

## 5. Navigation Flow

```
Landing Page
  ├── [Tutorial] → Configure → Questions → Video → Questions → ... → Results
  ├── [Test]     → Configure → Questions → Questions → ... → Results → Review
  ├── [Resume]   → Picks up at last position
  ├── [View]     → Results → Review
  └── [✕ Delete] → Confirm → Remove from localStorage
```

## 6. URL Scheme

```
#/                          Landing page
#/configure/tutorial        Configure tutorial
#/configure/test            Configure test
#/q/{seed}/{index}          Question screen
#/video/{seed}/{section}    Video page
#/results/{seed}            Results summary
#/review/{seed}/{index}     Review mode
```

## 7. Enhancement State Lifecycle

1. Session starts with preset defaults for each style.
2. User adjusts sliders → global state updates immediately.
3. User clicks Next/Prev → current global enhancement state is snapshotted
   into the departing question's record alongside map centre/zoom/active style.
4. Next question loads → map pans to new bbox, but enhancement settings remain
   (global state unchanged).
5. [Reset] button resets current style to presets (affects global state).
6. On review: global enhancement state is replaced with the snapshot from the
   selected question record, restoring what the user saw at submit time.

## 8. Left Panel Collapse

The left panel has two states:

**Expanded (~180px):** Full text labels for styles, overlay checkboxes, sliders.

**Collapsed (~40px):** Icon-only strip. Style radio buttons become small colour
squares. Overlays become icon toggles. Sliders hidden (click to expand a
floating popover).

Toggle via a ◀/▶ arrow at the panel edge. State persists in session.

On the video page, collapsing the panel gives more space to the map/video split.

## 9. Gamification

- Progress dots grouped by section (│ separators).
- Score flash on tutorial answer reveal.
- Per-type "Perfect" badge on results.
- Session history on landing with progress bars.
- No timers, no leaderboards.

## 10. Resolved Design Decisions

| # | Decision |
|---|---|
| 1 | Video page: map on left with controls, video on right. Resizable split with 3 presets (75/25, 50/50, 25/75) plus drag divider. |
| 2 | One video between each question section (4 videos per block). |
| 3 | Videos drawn randomly from pool, no geographic constraint. |
| 4 | Sessions kept forever. Delete button per session with confirmation. |
| 5 | Enhancement settings are global (persist across questions). Snapshotted per-question on submit for review restoration. |
| 6 | Bottom panel height variable per question type. |
| 7 | Progress shown as dots grouped by section. |
| 8 | Enhancement sliders always visible (not collapsed by default). Left panel collapsible for video page. |
| 9 | Questions grouped by type in fixed order. |
| 10 | State saved on Next/Prev/Submit navigation. |
| 11 | Video page: left panel collapsed by default, split defaults to 25% map / 75% video. |
| 12 | No skip button on video page. User can immediately click [Continue →] without watching. |
| 13 | Question type help [?] dismissed for the section once closed. Re-openable via the [?] icon. |

## 11. Open Design Questions

All resolved. No outstanding design questions.
