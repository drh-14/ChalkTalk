## MODIFIED Requirements

### Requirement: Members can filter and sort the course feed

The discussion route SHALL offer a labelled nonmodal dialog named "Post filters", opened by Filters as specified below. It SHALL contain a Show section and a Sort by section, always expanded, each introduced by a plain section heading.

Show SHALL present its choices as a single-choice group of wrapping chips. Sort by SHALL present its choices as a single-choice segmented control with equal-width options. Both SHALL be built on native radio inputs so keyboard arrow navigation and disabling work as usual. A selected chip SHALL use a filled accent background with light bold text; a selected segment SHALL use the raised surface with bold ink text and a shadow inside the sunken segmented track, so selection is not conveyed by hue alone. Both SHALL be identified as selected to assistive technology through the checked radio. Choosing a chip or segment SHALL apply it immediately. There SHALL be no section header buttons, collapsed summaries, or remembered open/closed state.

All posts SHALL come first in Show and be the default, with no filter parameter. Show SHALL offer these author filters:

- **My posts:** `authorId` set to the signed-in member; shown only when the signed-in member is known.
- **Instructor posts:** `authorRole=instructor`.
- **TA posts:** `authorRole=ta`.

The remaining choices SHALL be generated from the frontend's list of known post types. For the current types, the order SHALL be:

- **All posts**, **My posts** when signed in, **Instructor posts**, and **TA posts**.
- **Questions** (`type=question`).
- **Notes** (`type=note`).

A type SHALL be added to the list only once the API accepts it as a list filter. Sort by SHALL offer these options:

- **Last updated:** `sort=recent_activity`; the default when no search is applied, and then the browser omits `sort` from the request.
- **Newest:** `sort=newest`.
- **Oldest:** `sort=oldest`.
- **Best match:** `sort=relevance`; offered only while a search is applied, and the default then.

Selecting a tag chip on a card or in the post view SHALL add that tag to the active tags, alongside the active filter. Selecting a chip whose tag is already active SHALL remove it. Selecting a tag SHALL not close the selected post.

While any tag is active, the filter overlay SHALL show a Tags section listing each active tag as a removable chip, named "Remove tag filter {tag}", removable through the overlay's Clear all control. At most 10 tags SHALL be active at once. Selecting an inactive chip while 10 tags are active SHALL leave the tags and feed unchanged and SHALL announce that at most 10 tags can be combined.

The feed request SHALL send each active tag as a repeated `tag` parameter. While two or more tags are active, the Tags section SHALL show a Match control with Any and All choices. All SHALL be the default and send `tagMatch=all`, returning posts that carry every active tag. Any SHALL send `tagMatch=any`, returning posts that carry at least one active tag. With fewer than two active tags, the browser SHALL omit `tagMatch`.

A sort chosen during one applied search SHALL apply only to that query; a new or cleared search SHALL return to its default. Changing the filter, tags, tag match, or sort SHALL reset pagination and ignore stale responses exactly as a query change does. Load more SHALL keep the active filter, tags, tag match, and sort. In staff duplicate review, the filter and sort choices, tag chips, and Match control SHALL be disabled and SHALL not affect review requests.

On the course discussion and post routes, the active filter, tags, tag match, and chosen sort SHALL be stored in the URL beside `q`: `filter`, one `tag` parameter per active tag in the order they were added, `tagMatch=any` only when Any is chosen with two or more tags, and `sort`. They SHALL be updated by replacing the current history entry rather than adding one, restored when the page loads or the member navigates Back or Forward, and preserved on post links. Unknown or invalid values SHALL be ignored. Tags beyond the first 10 distinct values SHALL be ignored.

On screens at or below 850px, the Show and Sort by sections, and the Tags section while any tag is active, SHALL appear in the Filters overlay after it is opened. They SHALL be hidden while the overlay is closed or a post is selected.

#### Scenario: A member sees filters for each post type

- **WHEN** a signed-in member opens the discussion route
- **THEN** Show offers All posts, My posts, Instructor posts, TA posts, Questions, and Notes in that order, with All posts selected

#### Scenario: A member shows questions

- **WHEN** a member selects Questions
- **THEN** the browser requests the course feed with `type=question`, marks Questions as selected in Show, keeps Show open, and replaces the list with the returned questions

#### Scenario: A member shows posts by instructors or TAs

- **WHEN** a member selects Instructor posts, then TA posts
- **THEN** the browser requests the course feed with `authorRole=instructor`, then with `authorRole=ta`

#### Scenario: A member shows notes

- **WHEN** a member selects Notes
- **THEN** the browser requests the course feed with `type=note` and marks Notes as selected in Show

#### Scenario: A member sorts oldest first

- **WHEN** a member chooses Oldest
- **THEN** the browser requests the course feed with `sort=oldest`

#### Scenario: A member closes and reopens a section

- **WHEN** a member on a wide screen selects the Questions chip, closes Filters and reopens it
- **THEN** no section header button exists, every Show chip remains visible with Questions selected, and no feed request is sent solely by closing or reopening

#### Scenario: Sections start closed on a phone

- **WHEN** a member opens the discussion route on a screen 850px wide or less and then opens Filters
- **THEN** Show and Sort by are both visible immediately as chips and a segmented control, without any expand/collapse header, with All posts and Last updated selected

#### Scenario: A member loads more filtered posts

- **WHEN** a member loads the next page while a filter is active
- **THEN** the next request carries the cursor together with the same filter and sort

#### Scenario: Best match is offered only while searching

- **WHEN** a member with no applied search opens the Sort by section
- **THEN** only Last updated, Newest, and Oldest are offered, and Best match appears and becomes selected once a search is applied

#### Scenario: Staff review duplicates

- **WHEN** a TA or instructor turns on Duplicates
- **THEN** the filter overlay's sort choices, tag chips, and Match control are disabled, and the Show choices stay enabled with none selected and the Duplicates chip shows as pressed

#### Scenario: A member filters by a tag

- **WHEN** a member selects the `midterm` chip on a card while viewing a post, then removes it from the filter overlay
- **THEN** the feed is requested with `tag=midterm` while the post stays open, and then requested again without `tag`

#### Scenario: A member combines tags

- **WHEN** a member selects the `recursion` chip, then the `exam-2` chip
- **THEN** the feed is requested with `tag=recursion`, then with `tag=recursion&tag=exam-2&tagMatch=all`, the Tags section shows both chips with All selected, and the URL reads `?tag=recursion&tag=exam-2`

#### Scenario: A member matches any tag

- **WHEN** a member with `recursion` and `exam-2` active chooses Any
- **THEN** the feed is requested with `tagMatch=any`, and the URL adds `tagMatch=any`

#### Scenario: A member toggles or clears tags

- **WHEN** a member selects an already active tag chip on a card, and later chooses Clear all
- **THEN** that tag is removed from the feed request and URL, and the overlay's Clear all removes every remaining tag, `tagMatch`, the Tags section, any Show filter and any folder selection, while keeping sort and search

#### Scenario: A member reaches the tag limit

- **WHEN** a member with 10 active tags selects another tag chip
- **THEN** the active tags and feed are unchanged and the page announces that at most 10 tags can be combined

#### Scenario: A member shares a filtered view

- **WHEN** a member selects Questions and Newest, then opens a post
- **THEN** the URL reads `?filter=question&sort=newest` without new history entries, the post link keeps those parameters, and Questions stays selected

### Requirement: Course filters open as a bounded overlay

The actual current ChalkTalk UI SHALL be the style source of truth. Existing typography, palette, spacing conventions, icons, control appearance, content and role visibility SHALL be preserved except for the requested layout/interaction changes. Mockups SHALL NOT introduce alternate styling or invented content.

On desktop, a Filters button immediately right of the full Search field SHALL open a labelled nonmodal filter overlay over the interface without moving or resizing feed/detail content. Filters SHALL start closed on a fresh course discussion mount. The overlay SHALL reuse existing immediate filter, sort, folder, tag and staff-only controls, retaining selected filters/post detail across closing and reopening, without requesting feed data solely for opening or closing. Existing URL/filter persistence SHALL remain unchanged. No left filter column, mobile height panel, collapse strip, resize handle or saved dimension read/write SHALL remain. The overlay SHALL align its left and right edges with the discussion toolbar (Search through New post) when the viewport allows, use the raised surface color, and present folders as wrapping chips that show the first six folders plus any selected ones, followed, only while some folders are hidden or all are revealed, by a control naming how many more exist that reveals the rest and can hide them again. Its header SHALL offer Clear all, enabled only while any Show filter, folder selection or tag is active, and an icon Close button named Close filters. The Filters trigger SHALL show a numeric badge of active filters (one for a Show filter, one for a folder selection, plus one per active tag) only when that count is positive; the badge SHALL be hidden from the trigger's accessible name and the count SHALL be exposed as its description. The overlay SHALL remain inside the viewport with a reachable close header and internally scrollable contents on 320px mobile, landscape and desktop, without horizontal page overflow. Opening SHALL focus a usable filter control. Explicit close or Escape SHALL close and return focus to Filters; outside pointer SHALL close without stealing focus from the clicked target. The trigger SHALL expose expanded state and controlled panel identity, and closed contents SHALL not remain keyboard- or assistive-technology reachable.

#### Scenario: Filters overlay does not shift content

- **WHEN** a member opens or closes Filters beside Search on desktop or mobile
- **THEN** the overlay changes visibility, feed/detail geometry remains unchanged, and no layout-only feed request occurs

#### Scenario: Filter changes take effect immediately

- **WHEN** a member selects an existing filter in the overlay and closes then reopens it
- **THEN** the feed applies the existing filter behavior immediately without Apply/Save and the selection is retained

#### Scenario: Small-screen filters remain reachable

- **WHEN** the overlay opens at 320px or after orientation/viewport changes
- **THEN** it remains viewport-bounded, the close control stays reachable and internal scrolling reaches lower folders/tags

#### Scenario: Keyboard and outside dismissal

- **WHEN** a member opens by keyboard and presses Escape or activates Close
- **THEN** the overlay closes and focus returns to Filters; outside pointer dismissal instead preserves the intended clicked target's focus

#### Scenario: Overlay lines up with the toolbar

- **WHEN** a member opens Filters on desktop at 1280px
- **THEN** the overlay's left and right edges match the toolbar within 1px and it does not extend over the detail pane

#### Scenario: Active filter count and Clear all

- **WHEN** a member selects Questions, one folder and two tags, then activates Clear all
- **THEN** the Filters badge shows 4 before clearing; afterward the feed shows All posts with no folders or tags, the badge is hidden, sort is unchanged and Clear all is disabled

#### Scenario: Many folders stay compact

- **WHEN** a course has 20 folders and a member opens Filters
- **THEN** six folder chips plus a "14 more folders" control appear, activating it reveals every folder, and a selected folder beyond the first six is always visible

#### Scenario: Legacy dimensions do not affect overlays

- **WHEN** old desktop/mobile dimension preferences exist or storage is unavailable
- **THEN** overlay sizing follows the viewport, no resize control appears and existing filter interaction remains usable

### Requirement: Mobile discussion tools share a compact toolbar

At 850px or narrower, the discussion toolbar SHALL show the existing labelled New post button, the text Filters button with its existing active-filter count, and the icon-only Search button in that left-to-right order, with Search immediately to the right of Filters. DOM and sequential keyboard order SHALL match this visual order. New post SHALL take the remaining first-column width. All three controls SHALL remain on one row and each SHALL have a target at least 44 CSS pixels wide and high, with no overlap or horizontal page overflow. The archived action SHALL retain its visible View saved draft wording and plus icon; where necessary its text SHALL wrap within its button and the toolbar row SHALL grow instead of clipping text/icon or shrinking targets.

Activating Search SHALL reveal and focus a labelled full-width search field below the controls without changing existing query/filter semantics. Escape SHALL close the field and return focus to Search; closing and reopening SHALL retain its query. The slash shortcut SHALL reveal and focus mobile search. Search SHALL show its existing green border if and only if its input is open/aria-expanded true, even with an empty query. Outside pointer dismissal SHALL hide the input and remove this border without clearing the query or stealing outside-target focus. Input-region interactions including Clear SHALL NOT dismiss it. No yellow active treatment SHALL be used. Breakpoint changes SHALL NOT strand focus in hidden controls, including input and Clear focus.

Filters SHALL retain its active-count accessibility description, existing nonmodal Post filters dialog, focus/close behavior and viewport-bounded toolbar-aligned positioning. Composer, archived saved-draft access and deleting/loading disablement SHALL remain unchanged. At 851px or wider, desktop SHALL retain the full search field, Filters immediately to its right and the 44px icon-only New post button on the same row, in that DOM and visual order, without wrapping or horizontal overflow; desktop geometry and styling SHALL remain unchanged.

#### Scenario: A member traverses the mobile toolbar

- **WHEN** a member opens Discussion at 320, 390 or 850 CSS pixels and tabs through the controls
- **THEN** New post, Filters and Search appear and receive focus in that order on one row, each target is at least 44px in both dimensions, and the document does not overflow horizontally

#### Scenario: Archived label and active count fit on a narrow phone

- **WHEN** an archived course at 320px shows View saved draft and an active-filter count
- **THEN** the existing wording, plus icon, count and Search stay visible without overlap or clipping, the archived label may wrap within a taller first-row button, and every target remains at least 44px

#### Scenario: A member expands and closes mobile search

- **WHEN** a member activates Search, enters a query, closes with Escape and reopens
- **THEN** a labelled full-width field below the controls receives focus, Escape returns focus to Search, and reopening retains the query

#### Scenario: Search state and keyboard access remain intact

- **WHEN** a member uses slash, Clear, outside-pointer dismissal or crosses the 850/851 breakpoint while input or Clear is focused
- **THEN** slash reveals/focuses search, Clear does not close it, outside dismissal retains query without stealing focus, the green border follows expanded state, and focus is not stranded in a hidden control

#### Scenario: Filters retains its current interaction

- **WHEN** a member opens Filters after the reordered toolbar is displayed and closes it with Escape or Close
- **THEN** the existing nonmodal viewport-bounded Post filters dialog opens with focus inside, current filtering/count behavior is retained, and dismissal returns focus to Filters

#### Scenario: Desktop remains unchanged

- **WHEN** a member opens Discussion at 851px or wider
- **THEN** the full search field, Filters and icon-only 44px New post retain their current DOM order, appearance, geometry and behavior on one row without overflow, including existing archived saved-draft access and disablement

#### Scenario: A member searches on a phone

- **WHEN** a member opens Discussion at 320px or 390px and activates the Search icon
- **THEN** New post, Filters and Search remain on one row, a labelled search field opens below that row and receives focus, and existing searching/filtering behavior remains available

#### Scenario: A member closes mobile search

- **WHEN** a member presses Escape in mobile search and later reopens it
- **THEN** focus returns to the Search icon on close and the query remains intact on reopen

#### Scenario: Desktop discussion controls remain inline

- **WHEN** a member opens Discussion on desktop at 851px or wider
- **THEN** the full Search field, Filters and New post share one row, the search input remains usable, and no obsolete filter column or arrow appears

#### Scenario: Desktop plus opens the composer

- **WHEN** a member activates the desktop New post plus icon
- **THEN** the existing composer opens and the button is 44px with accessible name New post; deleting/loading disablement and archived saved-draft access remain unchanged

#### Scenario: Mobile search open state is explicit

- **WHEN** a member opens Search with an empty or populated query
- **THEN** its green border and aria-expanded true identify the open field, input/Clear interactions keep it open, and outside dismissal hides it/removes the border while retaining query and outside focus; reopening restores the border and query
