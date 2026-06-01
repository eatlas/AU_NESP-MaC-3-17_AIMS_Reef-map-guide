# Design: UI and Interaction Specification

This document specifies the user interface layout, navigation flow, state
management and interaction patterns for the reef boundary mapping training
guide web application. It is a companion to 02-design-reef-map-guide.md which
covers data pipeline, question scoring and map technology.

## 1. Application Modes

Two modes share a common question interface.

**Tutorial.** Answers available on demand via a Show Answer button. One video
page is inserted between each question type section. Draws from the tutorial
location pool.

**Test.** Answers hidden until the user finishes all questions. No video pages.
Draws from the test location pool. After completion the user can review all
questions with answers revealed.

## 2. Application Flow

Landing Page, Pool Page, Question Loop, Video Page (tutorial only), Results
Summary, Review Mode.

The user selects Tutorial or Test on the landing page, which navigates to the
pool page showing available batches. The user selects a numbered batch, then
proceeds through questions grouped by type with optional video breaks (tutorial
mode), ending at a results summary. Batch progress is shown on the pool page.

## 3. Batch Structure

| Setting | Values |
|---|---|
| Mode | Tutorial, Test |
| Batch size | 25 questions (5 per type) |
| Difficulty | Easy (tutorial batches 1–10), Mixed (tutorial batches 11–40, all test batches) |

Batch composition is fixed at allocation time. Questions within each batch
are ordered by type in the sequence: SAR → L2 → L3 → BPP → EAE.

## 4. Question Sequencing

Questions are grouped by type in a fixed order, with one video page between
each section (tutorial only).

Order: Spot All Reefs, Classify L2, Classify L3 + Confidence, Boundary Point
Placement, Edge Accuracy Estimation.

Each batch: 5 questions, video, 5 questions, video, 5 questions,
video, 5 questions, video, 5 questions, results.

## 5. Screen Layout

### 5.1 Landing Page

The landing page content is defined as static HTML in `src/index.html` and
copied to `docs/index.html` by the build script. This ensures the page is
visible to search engines, web archivers (e.g. the Wayback Machine) and link
preview generators without requiring JavaScript. The HTML includes `<meta>`
description and Open Graph tags for discoverability.

The static HTML contains: hero banner image with semi-transparent overlay,
title, tagline, introductory text with a link to the NESP MaC 3.17 project
page, and a batch sections container. A `<noscript>` block provides a fallback
message.

JavaScript enhances the static page rather than replacing it. On load, the
application caches the static HTML content and populates the batch sections
container with two buttons: **Tutorial** and **Test**. When navigating back
to the landing page from another route, the cached static HTML is restored
and the buttons are re-rendered. Clicking either button navigates to the
pool page for that mode (`#/pool/tutorial` or `#/pool/test`).

### 5.1.1 Pool Page

Each pool mode has a dedicated pool page (`#/pool/{mode}`) that displays a
back button, the pool title, a description paragraph explaining the mode,
and the batch tile grid.

The description text is mode-specific:

- **Tutorial:** Explains that exercises have a Show Answer button with
  correct answers, reference overlays and curator commentary.
- **Test:** Explains that questions are scored automatically in the browser
  with a per-type score breakdown that can be copied as a summary.

The batch grid is grouped by difficulty when both easy and mixed batches
are present (tutorial mode). For tutorial batches, two subsections are shown:

1. **Easy:** Batches with difficulty "easy" (e.g. batches 1–10).
2. **Mixed:** Batches with difficulty other than "easy" (e.g. batches 11–40).

For test batches (where all share the same difficulty), the grid is shown
without subsection headings.

Each tile shows the batch number, difficulty label and a progress indicator
(fraction of questions answered, derived from localStorage). Completed
batches and started-but-incomplete batches receive distinct visual styling.
Clicking a tile navigates to the first unanswered question in that batch
(or the last question if all are answered).

### 5.2 Question Screen

Four zones arranged as left panel, centre column (map + bottom bar), and right
panel.

**Top bar.** Spans the full width. Contains: home button (returns to landing
page), pool back button (labelled with the pool name, e.g. "← Tutorial" or
"← Validation", navigates to `#/pool/{mode}`), mode and batch label, current
question type name and region, overall position (e.g. Q 12 of 25), progress
dots. Progress dots are grouped by section
(one group per question type, derived from the batch's question list).
Each dot is clickable and navigates directly to that question index. Dots are
filled (answered), ring (current) or hollow (unanswered). Clicking any dot
saves the current partial answer state before navigating.

In tutorial mode, section separators are small clickable play-triangle markers
(▶) that navigate to the corresponding video page. In test mode (which has
no video pages), separators remain as non-interactive vertical bars.

Clicking a dot skips any intervening video pages. Video pages are only shown
when the user explicitly clicks a video marker or reaches them via the linear
Next button flow at section boundaries.

**Left panel (~180px).** Contains in order from top: image style radio list
(8 styles, always visible, single-click switching), Hide Overlays toggle
button, overlay toggle checkboxes (Outlines, Labels, Notes), black point
slider, white point slider, gamma slider, Reset to Defaults button. The
sliders are always visible (not collapsed) because they are frequently used.
The panel can be collapsed to a narrow icon strip (~40px) via a toggle arrow
at the panel edge. Collapsed state: style radio buttons become small squares,
overlays become icons, sliders hidden behind a floating popover on click.
Collapse state persists in the session.

**Centre column.** Map viewer filling the remaining horizontal space between
the left and right panels. Bounding box outline drawn on the map (stroke only,
transparent fill to avoid visual interference). Reset View button returns to
the question bounding box extent. Zoom and pan via scroll wheel or buttons. Below the map is a narrow bottom bar containing the answer
reveal area (hidden until Show Answer is clicked) and navigation buttons.
In tutorial mode the bottom bar shows Prev and Show Answer. Clicking Show
Answer reveals the answer and replaces the Show Answer button with Next (or
Finish on the last question). In test mode the bottom bar shows, from left to
right: Prev, Finish Test (deemphasised, allows early exit with confirmation),
answered count, and Next (primary action, on the far right). The Next button
starts uncoloured and turns blue when all question fields are complete. On the
last question, Finish Test replaces Next on the right and follows the same
completion-based colouring.

**Right panel (~280px).** Contains the question type label with a help icon
and all question-specific controls (see Section 5.4). The panel scrolls
vertically when content exceeds the viewport height. For multi-feature
question types (L2, L3) all features are displayed simultaneously as
stacked cards rather than behind a feature switcher, so the user can see
and answer every feature without navigating away from the current view.

At the bottom of the right panel, a small muted text block displays the
reference area ID (RA_ID) and primary reef ID (ReefID) for the current
question. This aids debugging and cross-referencing with the source data.

### 5.4 Question Type Controls (Right Panel)

**Spot All Reefs.** Instruction text. Marker count. Clear All button. User
clicks on the map to place point markers (deletable, not draggable).

**Classify L2.** All features displayed simultaneously as stacked feature
cards in the right panel. Each card shows a header ("Feature N") and three
radio buttons: Coral Reef, Rocky Reef, Sediment. Clicking a card
highlights the corresponding feature on the map. The active card has a blue
border with a subtle shadow.

**Classify L3 + Confidence.** All features displayed as stacked feature cards.
Each card contains a dropdown for RB_Type_L3 and four radio buttons for
TypeConf: Very Low, Low, Medium, High. Clicking a card highlights the
corresponding feature on the map.

**Boundary Point Placement.** No feature navigation; targets the primary
feature only. Instruction text. Four draggable point markers (5 px radius) on
the map with leash circles. On answer reveal, snap lines are drawn from each
placed point to the nearest point on the reef boundary, with distances labelled.
Indicator point markers also use 5 px radius.

**Edge Accuracy Estimation.** All features displayed as stacked feature cards
(same pattern as L2 and L3). Each card has a numeric input field for an estimate
in metres. Ruler tool button (click two points on map to measure geodesic
distance).

### 5.5 Question Type Help Overlay

Triggered by the help icon next to the question type label in the right panel.
Expands inline within the right panel without covering the map. Contains a
brief explanation of the task and scoring. Dismissed on close and stays
dismissed for the remainder of the current section. The icon remains available
to re-open it.

### 5.6 Tutorial Answer Reveal

Clicking Show Answer reveals the answer in the bottom bar: correct answer
summary, score for this question (with a brief animation flash), curated
commentary text. Overlays (outlines, labels, annotation points) toggle on
automatically. The user can still interact with the map and switch layers.
For L2 and L3 questions, per-feature feedback (correct/incorrect indicator)
also appears on each feature card in the right panel. Once the answer is
revealed the Show Answer button is replaced by Next (or Finish on the last
question), so the user must see the answer before advancing.

### 5.7 Test Mode Completion

On non-last questions, Finish Test is deemphasised on the left as an early-exit
option. Clicking it triggers a confirmation prompt showing how many questions
have been answered. On the last question, Finish Test moves to the right
(replacing Next) and gains primary styling once the question is fully answered.
On finish the application navigates to the results summary.

### 5.8 Results Summary

Displays: block metadata (mode, batch number, difficulty), overall percentage
score with bar, per-type score breakdown (count correct, percentage, bar),
scrollable question list showing: index, type, location ID, difficulty, score,
pass/partial/fail indicator, review link.

Actions: Copy Summary (generates markdown text), Review All (sequential
walkthrough), Home (return to landing page).

### 5.9 Review Mode

Same layout as the question screen. The bottom bar shows: the correct answer
summary, score and curated commentary. The right panel shows the user's
submitted answers alongside the correct answers with per-feature feedback.
Overlays are toggled on. Map state (centre, zoom, active style) and
enhancement settings are restored from the snapshot saved at submission time.
Navigation: Prev, Next, and a Results button to return to the summary.

### 5.10 Video Page (Tutorial Only)

Full-width layout. A top bar spans the full width, followed by a body row
containing the left panel (map controls, collapsed by default), map viewer on
the left side of the content area, and embedded YouTube video on the right
side.

**Top bar.** Same component as the question screen top bar. Contains: home
button (returns to landing page), mode and batch label, context label
("Video — after {section name}"), and progress dots showing answered state for
all questions grouped by section. No position counter is shown because the
video page is not a question.

**Instruction banner.** A narrow banner sits above the video iframe within the
video pane. It contains the title "Satellite vs In-Situ Comparison", a one
sentence instruction ("Compare the satellite imagery on the left with the
in-water video to learn how reef features appear from above."), and a help
icon. Clicking the help icon expands a brief paragraph below the title
explaining that the video starts at the relevant timecode and only a short
portion is relevant, so the user should continue once the scene changes. The
banner ensures users understand this is an observation activity, not a question
to answer.

**Map (left content area).** Shows the video location polygon highlighted.
Full layer switching and enhancement controls available via the left panel.

**Video (right content area).** YouTube iframe embed starting at the timecoded
URL from the geo-media dataset. Browser-native fullscreen button on the iframe.

**Divider.** A vertical divider bar between map and video with two small arrow
buttons (up/down or left/right) centred on it. Clicking the arrows steps
through three split ratios: 25/75 (default, map small, video large), 50/50,
75/25.

**Bottom strip.** Location name (RegionName), description (Notes), highlight
category, author attribution. Continue button proceeds to the next question
section. The user does not need to watch the video and can click Continue
immediately.

**Video selection.** Videos are drawn randomly (deterministic from the batch
number and section index, e.g. hash `{mode}-{batchNumber}:video:{section}` to
derive a selection index) from the geo-media dataset filtered to HabitatMap=1
and MediaType=Video. No geographic constraint relative to question locations.
One video per section break (4 per batch).

### 5.11 Hide Overlays Toggle

A toggle button labelled "Hide Overlays" is placed in the left panel above the
individual overlay checkboxes. When active, all vector overlays are hidden
(bounding box, reef outlines, labels, annotation points, indicator points,
leash circles, BPP markers). Only the satellite imagery raster remains visible.

The toggle remembers the prior visibility state of each layer. Deactivating the
toggle restores all layers to their previous state. The toggle state resets on
each question load (not persisted across navigation).

## 6. State Management

### 6.1 localStorage Structure

All application state lives in browser localStorage. No server-side storage.

**Block record** (keyed by `{mode}-{batch:02d}`, e.g. `tutorial-01`):
- sessionKey, mode, batch number, difficulty
- currentIndex (for resume)
- completed flag
- enhancementState (current global per-style settings)
- questions array (ordered list of question records)

**Question record:**
- questionIndex, locationId, questionType
- userAnswer (type-specific payload)
- score, answered flag
- mapState: centre coordinates, zoom level, active style name

### 6.2 Enhancement Settings Lifecycle

Each image style maintains its own independent enhancement settings (black
point, white point, gamma, single band). When the user adjusts a slider it
modifies only the active style. Switching to another style restores that
style's settings; switching back restores the previously modified values.
Settings persist across questions within a session.

On navigation away from a question (Next, Prev, Finish, or browser close via
beforeunload), the full set of per-style settings is snapshotted into the
departing question record.

On review, the per-style settings are restored from that snapshot so the
reviewer sees the imagery as it appeared at submission time.

The Reset button returns only the active style to its preset values.

### 6.3 Save Triggers

State is persisted to localStorage on: Next button, Prev button, Show Answer,
Finish Test, and beforeunload event. Partial answers within a question (e.g. 2
of 3 features classified) are not saved until navigation.

### 6.4 Session Persistence

Sessions are kept indefinitely. Batch progress is not deletable by users
(batches are predefined; a batch is either started or not). Closing and
reopening the browser resumes where the user left off.

## 7. URL Scheme

Hash-based routing (single page application).

| Route | Screen |
|---|---|
| `#/` | Landing page |
| `#/pool/{mode}` | Pool page (batch listing for tutorial or test) |
| `#/q/{mode}/{batch}/{index}` | Question screen |
| `#/video/{mode}/{batch}/{section}` | Video page |
| `#/results/{mode}/{batch}` | Results summary |
| `#/review/{mode}/{batch}/{index}` | Review mode |

Where `mode` is 'tutorial' or 'test', `batch` is the 1-based batch number,
`index` is the 0-based question index within the batch, and `section` is the
question type section index (for video pages between type groups).

Sharing any URL gives the recipient an identical batch configuration. Their
answers are stored separately in their own localStorage.

## 8. Gamification

Lightweight, professional. No timers, no leaderboards, no penalties for
retaking.

- Progress dots fill as questions are answered, grouped by section. Dots are
  clickable for random-access navigation between questions.
- Video markers (▶) between sections in tutorial mode provide quick access to
  video pages without requiring linear traversal.
- Score flash animation on answer reveal in tutorial mode.
- Per-type "Perfect" badge shown on results page for 100% in a category.
- Batch tiles on landing page with progress indicators give sense of
  progression.

## 9. Responsive Behaviour

Primary target: desktop with large monitor. The map needs maximum space.

On narrow screens the left panel collapses to icon mode and the bottom panel
becomes a slide-up drawer. Not a priority for initial implementation but the
layout structure should not prevent future adaptation.

## 10. Video Page Data Source

Source file: `data/{version}/in-3p/Geo-media/AU_AIMS_NESP-3-17_Reef-map-geo-media.shp`

Build-time filtering: HabitatMap = 1, MediaType = "Video".

Fields consumed by the web application: RegionName (title), URL (timecoded
YouTube link for iframe embed), Notes (description), Highlight (category
label), Author (attribution), geometry (polygon for map overlay).

The build script exports filtered features to GeoJSON included in the site
data directory.
