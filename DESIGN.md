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
| page | `#ffffff`; sidebar, code and table heads `#f5f7fb`; rules `#e2e7f0` | site background |
| text | `#1b2138`, headings `#0b1433`, secondary `#5a6380` | site text |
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

- The site is laid out like a GitBook docs space: a sticky white header, a filled sidebar of
  pages in groups on the left, the page in a 768px column, and "On this page" on the right with
  the section being read marked in gold. Every page, the landing page included, uses it.
- The site allows two soft effects GitBook has and nothing more: a faint gold wash at the top of
  each page and a blurred, see-through header. The visualizer stays solid (see below).
- Corners are 8px on buttons, code blocks, tables, hints and cards, 12px on the sidebar panel and
  the video. Code blocks are light, with a title bar and a copy button.
- Hints are tinted boxes with an icon: blue for a note, gold for a warning, green for good news.
- Each docs page ends with Previous and Next cards, built from the page order in `site.js`.
- The landing page leads with real footage of the robot. Prefer real photos, video and
  screenshots to drawings.
- On the site, labels are ordinary words in the text font; small line icons may sit beside them. The visualizer uses
  icons as well; see below.

## The visualizer

The visualizer should look calm to someone opening it for the first time: a few roomy panels,
big controls, and nothing advanced on screen until it is asked for.

- Three rounded panels on the navy background with 12px between them: the steps on the left,
  the field with the playback bar under it in the middle, the properties of the selected step
  on the right. Panels are navy 2 with a thin border and 12px corners; controls have 8px
  corners. Colours stay solid (no gradients, glows or blur); menus and dialogs may cast a
  plain shadow.
- Room: controls are 36px tall and never under 34px, list rows are 48px or more, panels are
  padded 16px, and groups inside a panel are 14-16px apart.
- First screen: steps, field, playback, properties, and that is all. Charts open from the
  "Charts" button on the playback bar. Follower gains, the robot profile and the lab tools
  open from Settings. A warnings indicator appears in the top bar only when there is a
  warning, and the robot connection opens from "Robot". A new feature goes behind one of
  these, not into the first screen.
- The visualizer is for drawing paths, not for sequencing an autonomous. "Add step" offers
  Path and Turn. Waits, events and markers stay behind the "Sequencing steps" switch in
  Settings, off by default, because teams sequence their subsystems in their own code.
- Icons are small line icons drawn for Treadline in `visualizer/js/ui/icons.js`: a 24 unit
  grid, 1.75 stroke, round ends, the current text colour. No icon library and no emoji. Every
  icon-only button has a tooltip and an accessible name. Buttons that matter keep a word next
  to the icon: File, Share, Export, Robot, Add step, Charts.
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
- Chart series: left wheel blue `#4a90f0`, right wheel orange `#ff9e57`, speed white,
  cross-track error gold.
- A replayed log is orange `#ff9e57` (dashed in the charts). The real robot, live from the Robot panel, is
  green `#5fd08a`: a filled outline labelled "robot (live)", its driven trail a solid green
  line and the path it is following a dotted green line. The simulated robot stays white.

## Words

- Say "mecanum", not "holonomic".
- Treadline is described on its own terms. Don't say it copies or is modelled on another library.
