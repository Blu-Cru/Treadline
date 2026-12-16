# Treadline design guide

Treadline is a Blu Cru project, so it wears Blu Cru's colours: navy, blue and gold, the same
values blucruftc.org uses. The site and the visualizer share them.

## Colour

| token | value | use |
|---|---|---|
| navy | `#070d2a` | visualizer background |
| navy 2 | `#0b1437` | code blocks, visualizer panels, diagram background |
| blue 700 | `#0d3070` | headings that need colour |
| blue 500 | `#1a6be8` | links, outline buttons, blue alliance |
| blue 300 | `#4a90f0` | links and accents on dark, the robot in diagrams |
| gold | `#f5c200` | primary button, current page, the planned path |
| page | `#070d2a` (navy); sidebar, code and table heads `#0e1840`; rules `#1d2a5a` | site background (the site is dark) |
| text | `#d3dbef`, headings `#f4f6fb`, secondary `#96a4c9` | site text |
| red | `#d8402f` (on dark `#ff7a66`) | red alliance, errors |
| green | `#5fd08a` | visualizer only: the real robot when one is connected, "no problems" |

Gold is the accent. It marks the one thing to press or the thing that is selected, and it is the
colour of the path the user draws. Text on gold is navy. Red and blue on the field mean alliance.

## Type

- Site text and headings: Inter, falling back to the system UI font. Headings are semibold to
  bold and in sentence case. No all-caps headlines; the small sidebar group labels are the one
  place letters are capitals.
- Code and numbers that are data (coordinates, times, gains): JetBrains Mono, falling back to
  the system monospace font.
- The visualizer loads no web fonts, because it has to work offline. It uses the fallbacks.
- In the visualizer, text is 14px and secondary text 13px. Nothing is under 12px, and that
  includes labels drawn on the field and the charts. Mono is for numbers and code names only.

## Layout

- The site is laid out like a GitBook docs space: a sticky header the same navy as the page, with a thin rule under it,
  a filled sidebar of pages in groups on the left, the page in a 768px column, and "On this page"
  on the right. Every page, the landing page included, uses it.
- The site is dark, with a blue and yellow theme. The page is navy and the text light. Blue is the
  theme colour: links (`#7fb0ff` on dark), and the blue tint behind the current page.
  Code blocks are dark, coloured like the old site's.
  Yellow (gold) is the highlight: primary buttons (Visualizer, Get started), the bar beside the
  current page, and the line beside the section being read. Text on gold is navy.
- Solid colours, no gradients or blur, on the site and in the visualizer.
- Corners are 8px on buttons, code blocks, tables, hints and cards, 12px on the sidebar panel and
  the video. Code blocks are light, with a title bar and a copy button.
- Hints are tinted boxes with an icon: blue for a note, gold for a warning, green for good news.
- Each docs page ends with Previous and Next cards, built from the page order in `site.js`.
- The landing page leads with real footage of the robot. Prefer real photos, video and
  screenshots to drawings.
- On the site, labels are ordinary words in the text font; small line icons may sit beside them. The visualizer uses
  icons as well; see below.

## The visualizer

The visualizer is for drawing paths quickly, so it should look calm: an almost bare field, a
list of names, a handful of plain controls, and nothing advanced on screen until it is asked
for. When in doubt, leave it off the screen and put it in a tooltip, a "More" group, a menu or
Settings.

- Three rounded panels on the navy background with 12px between them: the steps on the left,
  the field with the playback bar along its foot in the middle, the properties of the selected
  step on the right. Panels are navy 2 with a thin border and 12px corners; controls have 8px
  corners. Colours stay solid (no gradients, glows or blur); menus and dialogs may cast a
  plain shadow.
- Only the panels have an outline. Inside a panel, things are set apart by space, not by rules,
  boxes or nested cards. Inputs are a filled shape with no border until they are pointed at.
- Room: controls are 36px tall and never under 34px, list rows are 36px, panels are padded
  16px, and groups inside a panel are 16px apart.
- It opens on an empty BIOBUZZ field with the robot at its start and a few quiet words in the
  steps panel ("Click the field to add a point."). No example is loaded; the examples are
  under File.
- Top bar: wordmark, File, the name, undo and redo, then Export, Robot and Settings. Share is
  in the File menu and Help is in Settings (and on the `?` key). A warnings indicator appears
  only when there is a warning.
- Steps: one line each. "Start" with its x, y and heading, then each path's name with its
  simulated time in small muted mono. No icons, no second line. A path driven in reverse gets
  a small "rev" tag; a step with a warning or a timeout gets a small red dot that says why in
  its tooltip. "Add step" is the last row.
- Properties: a label and a control, with no sentence underneath. What the sentence said is a
  tooltip on the label. A path shows Name, Direction, Corners and its waypoints as plain
  x / y rows (the remove button shows when the row is pointed at) with "Add point" under
  them. Its start point, timeout and max power are folded into "More". The step menu and
  Delete are in the panel header. Selecting "Start" edits the start pose here.
- Playback: one line. Play, the scrubber, the time as `0.0 / 23.0 s` (the total turns red past
  30 s), speed, Charts.
- Charts open from the "Charts" button. Follower gains, the robot profile, the lab tools and
  the help open from Settings. The robot connection opens from "Robot". A new feature goes
  behind one of these, not into the first screen.
- The visualizer is for drawing paths, not for sequencing an autonomous. "Add step" offers
  Path and Turn. Waits, events and markers stay behind the "Sequencing steps" switch in
  Settings, off by default, because teams sequence their subsystems in their own code.
- Icons are small line icons drawn for Treadline in `visualizer/js/ui/icons.js`: a 24 unit
  grid, 1.75 stroke, round ends, the current text colour. No icon library and no emoji. Every
  icon-only button has a tooltip and an accessible name. Buttons that matter keep a word next
  to the icon: File, Export, Robot, Add step, Add point, Charts.
- Gold: Export is the one gold button in the top bar, and a panel has at most one more
  (Connect, Send this path to the robot, Run auto-tune). The selected row has a gold bar down
  its left edge, the chosen option of a segmented control a gold underline, and a view tool
  that is switched on a gold icon.
- A choice between two or three things is a segmented control. Longer lists are menus.
- The connection dot next to "Robot": hollow grey when not connected, gold while connecting,
  blue when connected with no OpMode running, green when live, red when the connection drops.
- It holds together at 1280 x 800. Narrower than that, top-bar labels give way to their
  icons before anything else does, and both side panels can be collapsed to a rail.

## The field (visualizer canvas and site diagrams)

- Planned path: solid gold line, dashed where a segment is set to reverse.
- Waypoints: white dots, gold when selected.
- Simulated path: thin white line, dashed while reversing.
- Lookahead circle: thin dashed white line. Goal point: gold diamond (white dot in the site
  diagrams, where the path is already gold).
- Goals and loading zones use alliance blue and red. Artifacts keep their real purple and green.
- In the visualizer only the selected path is drawn at full strength, with its waypoint dots
  and numbers (and a small ring where it begins, which moves the end of the path before it).
  The other paths are a thin, dim gold line with nothing on it; clicking one selects it. With
  nothing selected every path is a plain medium line.
- At time zero with playback stopped the visualizer shows the robot at the start pose and
  nothing else from the simulation. Once it plays or the scrubber leaves zero it shows the
  robot, the trail driven so far, the lookahead circle and the goal point. Explain mode shows
  everything, including the trail still to come.
- No text is printed on the visualizer's field by default: no zone or structure names, no
  axis arrows, no wall coordinates, no path names, and no fine grid unless snap is 3 in or
  more. "Field labels" in the field's "more" menu brings them back. The cursor readout and
  the field picker sit under the field. The start pose is a white dot; its heading knob
  appears when the start is selected.
- Chart series: left wheel blue `#4a90f0`, right wheel orange `#ff9e57`, speed white,
  cross-track error gold.
- A replayed log is orange `#ff9e57` (dashed in the charts). The real robot, live from the Robot panel, is
  green `#5fd08a`: a filled outline labelled "robot (live)", its driven trail a solid green
  line and the path it is following a dotted green line. The simulated robot stays white.

## Words

- Say "mecanum", not "holonomic".
- Treadline is described on its own terms. Don't say it copies or is modelled on another library.
