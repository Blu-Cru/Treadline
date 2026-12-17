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
| gold | `#f5c200` | primary button, the bar beside the current page and section, the planned path |
| site background | `#080e2b`, panels `#0d1638` | the docs site |
| site text | `#f4f6fb`, secondary `#aab6d6` | the docs site |
| site blue | links `#7fb0ff`, current page `#9cc4ff` on `#142a63`, hover borders `#4a90f0` | the docs site |
| red | `#d8402f` (on dark `#ff7a66`) | red alliance, errors |
| green | `#5fd08a` | visualizer only: the real robot when one is connected, "no problems" |

On the site, blue is the theme colour (links, the current page) and gold the highlight (primary
buttons, the bars beside the current page and section). In the visualizer gold is the accent: it
marks the one thing to press or the thing that is selected, and it is the colour of the path the
user draws. Text on gold is navy. Red and blue on the field mean alliance.

## Type

- Site: Inter for text and headings, falling back to the system UI font. Headings are bold and
  in sentence case. The only small capitals are the group labels in the sidebar and
  "On this page".
- Code and numbers that are data (coordinates, times, gains): JetBrains Mono, falling back to
  the system monospace font.
- The visualizer loads no web fonts, because it has to work offline. It uses the fallbacks.
- In the visualizer, text is 14px and secondary text 13px. Nothing is under 12px, and that
  includes labels drawn on the field and the charts. Mono is for numbers and code names only.

## The site

The site is laid out like a documentation site, not a marketing page.

- Dark: navy background `#080e2b`, panels `#0d1638` with a thin `#1e2c5e` border, white text,
  blue links.
- A top bar with the duck and "Treadline Docs" on the left and three buttons on the right
  (Visualizer in gold, GitHub, Blu Cru).
- Three columns: every page listed in groups in a rounded panel on the left, the page itself
  768px wide in the middle, and "On this page" on the right. The current page is blue on a blue tint
  with a gold bar; the current section is blue with a gold bar.
- The front page ("Welcome" in the sidebar) is the one page allowed to show off. It leads with
  the headline, a small drawing of a tank robot driving a gold path once (the trail fills in
  behind it, the planned path stays faint ahead), and two buttons, Open the visualizer and Get
  started. Then the match video, a card for each part (library, visualizer, tuner), where it
  comes from, and links.
- Each page ends with Previous / Next cards.
- Search is the magnifier in the top bar (or `/`, or Ctrl/Cmd+K). It reads the docs pages in the
  browser, so there is no index to build; it needs the site served over http.
- Motion is small and always says something: the search icon unrolls into a field and pushes
  the buttons aside; the gold bar in "On this page" and the pill under the pointer in the
  sidebar glide to the next item, the edge in front first; the gold buttons lean toward the
  pointer and their label leans a little further; the match video waits behind a shimmer, and
  that shimmer uncovers the player; search results and the phone menu grow out of what opened
  them; the switches in the diagrams squash as they flip; Copy fills like a bar, then drains
  back. With reduced motion turned on, all of it holds still.
- Solid colours. No gradients, glows or blurred panels, except the shimmer that stands in for
  the video while it loads. Corners are 8-12px.
- Prefer real footage, photos and screenshots to drawings.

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
- The first time, it opens on 6417's example path on the BIOBUZZ field (ExamplePath). After
  that it opens on whatever was there last. The other examples are under File.
- Top bar: wordmark, File, the name, undo and redo, then Export, Robot and Settings. Share is
  in the File menu and Help is in Settings (and on the `?` key). A warnings indicator appears
  only when there is a warning.
- Steps: one line each. "Start" with its x, y and heading, then each path's name with its
  simulated time in small muted mono. No icons, no second line. A path driven in reverse gets
  a small "rev" tag; a step with a problem gets a small dot that says why in its tooltip, red
  for a collision or an error and gold for a warning. "Add step" is the last row.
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
- Motion only where it helps someone work: menus grow out of the button that opened them; the
  chosen option of a segmented control glides to a new choice; a long job shows its progress in
  its own button ("Run auto-tune" turns into "Stop · 45%" with a gold bar, "Send this path to
  the robot" into "Sending…"), then the button turns back; deleting a file on the robot, which
  cannot be undone, is a button you hold until it fills, instead of a dialog. Nothing moves
  just to look good.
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
- Collisions, while "Collision detection" under the field is on: the stretch of path where the
  robot hits a field element or the wall is red with a dark edge, a dashed red outline shows
  the robot where it first touches, the robot is outlined red while it is touching, and the
  timeline shows each collision as a red stretch. Warnings name the path, for example
  "Collision · spikeMiddle1".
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
