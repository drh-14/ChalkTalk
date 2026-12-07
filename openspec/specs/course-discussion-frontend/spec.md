# course-discussion-frontend Specification

## Purpose

Define the browser experience for course-scoped question and note discussions, including search, creation, related-question suggestions, shareable detail, identity-safe display, and access to course settings.

## Requirements

### Requirement: Course members can browse a discussion-first post feed

The protected `/courses/{courseId}` route SHALL show question and note post cards in a left-hand feed with title and compact rendered body preview, with post detail beside the feed on wide screens. The feed SHALL preserve API order and show loading, empty, error, and retry states. Existing member and course-management controls SHALL remain available from a clearly labeled `/courses/{courseId}/settings` route. On narrow screens, feed and selected detail SHALL remain navigable without relying on hover.

#### Scenario: A member opens a course with posts

- **WHEN** a signed-in course member opens the course discussion route
- **THEN** the browser lists server-returned post cards in server order and provides an accessible Create post control above them

#### Scenario: A member opens Course settings

- **WHEN** a member follows the Course settings navigation
- **THEN** the existing roster and role-appropriate course actions remain reachable

### Requirement: Desktop post listings scroll independently

On screens wider than 850px, the discussion route SHALL fill the viewport below the course header with two full-height columns (the post list and the post detail pane), separated by single dividers and without enclosing rounded panels. The page itself SHALL not scroll on this route. The left-hand post cards SHALL occupy a visibly scrollable region. The search field and New post button SHALL remain above that region. The region SHALL have an accessible name and be keyboard-focusable. The same structure SHALL apply to normal posts and staff duplicate review cards. The right-hand detail pane SHALL scroll independently of the post list, SHALL keep its accessible name, and SHALL be keyboard-focusable so its content can be scrolled without a pointer. Scrolling either column SHALL not move the other. On screens at or below 850px, the cards and the detail pane SHALL use natural page scrolling rather than nested scroll areas.

#### Scenario: A member browses a long post list

- **WHEN** a member scrolls the desktop post list
- **THEN** post cards move within the post list column while its controls remain available above the list, and the post detail pane do not move

#### Scenario: A member reads a long post

- **WHEN** a member scrolls a selected post whose content is taller than the desktop window
- **THEN** only the detail pane scrolls, the post list and course header stay in place, and the page itself does not scroll

#### Scenario: A keyboard user scrolls the post detail

- **WHEN** a keyboard user moves focus to the desktop post detail pane
- **THEN** the pane is focusable by its accessible name and scrolls with the keyboard

#### Scenario: Staff switch to duplicate posts

- **WHEN** a TA or instructor selects Duplicates
- **THEN** duplicate review cards use the same keyboard-accessible scroll region

### Requirement: Post detail is shareable and viewer-safe

The browser SHALL support `/courses/{courseId}/posts/{postId}` as a direct link, fetch the post independently of the current feed page, and display the API's viewer-projected author. It SHALL render Markdown without raw HTML execution or unsafe links. A tombstone SHALL show a deleted state without old content; an absent, hidden, or wrong-course result SHALL show an unavailable state without stale identity or body content. Browser Back/Forward SHALL restore selection and the current URL-backed search query without adding a history entry for every live query edit.

#### Scenario: A member opens a post directly

- **WHEN** a member loads a post URL whose post is not in the first feed page
- **THEN** the browser fetches and displays that post without requiring a card to be loaded first

#### Scenario: A selected post is deleted or hidden

- **WHEN** detail retrieval returns a tombstone or `404`
- **THEN** the browser displays the appropriate deleted or unavailable state and does not retain the previous post's content or author

### Requirement: Pagination is isolated to the current course and query

The feed SHALL append subsequent cursor pages without duplicate cards and SHALL not mix pages or stale responses from another course or applied live query. A later-page failure SHALL retain previously visible cards and allow a retry using the same cursor, except that `409 search_restart_required` on a semantic relevance cursor SHALL restart at page one without a cursor, preserving the current query, sort, and filters and replacing the stale page. Loading and retry controls SHALL prevent duplicate concurrent page requests. A new applied live query SHALL clear the old page and cursor before showing its results.

#### Scenario: A later page fails and is retried

- **WHEN** loading more posts fails after an initial page succeeded
- **THEN** the first page remains visible and a retry can load the next page without duplicate cards

#### Scenario: Semantic ranking becomes unhealthy between pages

- **WHEN** the API rejects a semantic relevance cursor with `409 search_restart_required`
- **THEN** the feed restarts from page one with the same query, sort, and filters and displays the fresh lexical/fuzzy results without duplicates

#### Scenario: An old search response arrives late

- **WHEN** a previous query resolves after a newer live query
- **THEN** the old response does not replace or append to the newer query's results

### Requirement: A member can create a question or note

The accessible create control SHALL open a composer for type, title, Markdown body, anonymity, optional tags, and an explicit Visibility choice for questions and ordinary notes. Visibility SHALL default to **Public — everyone in course** and SHALL offer **Private — only you and current instructors/TAs** when the course permits private posting. Selecting Private SHALL send the existing `private: true` create field; Public SHALL not set it. Polls and announcements SHALL be public-only. The browser SHALL require a trimmed nonempty title of at most 200 characters and a trimmed nonempty body of at most 100,000 characters, matching the existing API limits. It SHALL submit JSON with credentials, CSRF token, and an idempotency key, disable repeat submission while pending, preserve the draft on failure, and navigate to the server-returned post on success. It SHALL reuse a key only for a retry of the same payload. Creation SHALL not be enabled for an archived or deleting course.

#### Scenario: A member creates a question

- **WHEN** a member submits a valid question from the course page with Public visibility
- **THEN** the browser sends the documented create request without `private: true` and opens the created post using the ID returned by the server

#### Scenario: A member asks staff privately

- **WHEN** a member selects Private visibility and submits a question or ordinary note
- **THEN** the browser sends the documented create request with `private: true` and identifies the intended readers as the author and current course instructors/TAs

#### Scenario: A poll or announcement cannot be private

- **WHEN** a staff member composes a poll or an announcement
- **THEN** the composer permits only public posting

#### Scenario: Creation fails

- **WHEN** the API rejects a create request
- **THEN** the browser shows the error, retains the entered draft, and permits a deliberate retry without duplicate submission

#### Scenario: The draft exceeds a documented limit

- **WHEN** a member enters a title longer than 200 characters or a body longer than 100,000 characters
- **THEN** the composer identifies the invalid field and does not send a create request

### Requirement: Question drafts offer bounded related-question suggestions

While a question is being composed, changes to either its title or body SHALL trigger a debounced search after approximately 300 ms. The browser SHALL use the existing course-scoped posts list endpoint with `type=question`, `sort=relevance`, and `limit=10`, and SHALL display at most ten server-returned questions in a scrollable Related questions panel below the draft. Its generated `q` SHALL include every distinct searchable word from the full title, plus up to four distinct recent body words, as an `OR`-joined candidate query no longer than the API's 500-character limit. Searchable words are case-normalized Unicode letter/digit tokens of at least two code units; draft punctuation and typed search operators SHALL not become executable search syntax. At least one eligible body word SHALL be included when present. The browser SHALL also send a separate `semanticQuery` of at most 500 characters, containing the trimmed title and a bounded sample from the start of the body. It SHALL leave the `OR` expression in `q` unchanged, and SHALL not send the body wholesale. A note draft or a question draft with no eligible query term SHALL not request suggestions. The API's returned relevance order SHALL be preserved.

The panel SHALL have loading, empty, and error states; superseded responses SHALL not replace newer suggestions. While the question draft has eligible query terms, the panel SHALL remain visible regardless of pointer exit, focus departure, or Escape, and SHALL not have separate close or reopen controls. It MAY disappear when the draft changes to a note, no eligible query terms remain, or the composer closes. A suggestion SHALL link to its shareable post in a new tab with safe link attributes, preserving the unsent draft. Suggestions SHALL never block creation.

#### Scenario: Title and body edits update suggestions

- **WHEN** a member edits the full title and then the body of a question draft
- **THEN** each edit updates the debounced course-scoped question search without exceeding 500 characters of `q`, each request sets `limit=10`, and the panel shows no more than 10 results

#### Scenario: A question draft supplies a separate semantic query

- **WHEN** a member types a question title and body
- **THEN** each eligible debounced request sends both the existing `OR` expression in `q` and a bounded natural-language `semanticQuery`, while a note draft sends neither

#### Scenario: A member inspects a related question

- **WHEN** the member opens a related-question result
- **THEN** the post opens in a new tab and the current draft remains available

#### Scenario: Related questions persist while composing

- **WHEN** a member moves the pointer away, moves focus elsewhere, or presses Escape while a question draft has eligible query terms
- **THEN** the Related questions panel remains visible without a separate close or reopen control

### Requirement: Tests exercise UI behavior and real lexical search

Rendered React interaction tests SHALL cover feed cards, creation and field limits, related-question debounce/query bounds/persistence, live-search debounce/request syntax/URL replacement/clear behavior, pagination/retry, stale-response isolation, and detail states. PostgreSQL-backed HTTP tests SHALL verify that a query `A cutoff` matches a post containing `Cutoffs for the course`, along with a body-only match, quoted phrase match, and excluded-term nonmatch. Tests SHALL not assert a reverse match when the `course` term is absent or substitute a mocked browser search algorithm for database behavior.

#### Scenario: English full-text stemming and stop words apply

- **WHEN** a course member searches for `A cutoff` after a post titled `Cutoffs for the course` exists
- **THEN** the HTTP API includes that post in the search results

### Requirement: Live search uses the documented course search interface

Search SHALL update after approximately 300 ms without input changes, with no Search button or Enter submission requirement. The browser SHALL trim a nonempty query at its edges, limit it to the API's 500-character `q` maximum, store the applied query as `q` in the URL by replacing the current history entry, and send it to the course posts API with `sort=relevance` unless the member has chosen a different sort for the current applied query. Clearing the input SHALL immediately remove `q` and restore the unfiltered feed. The browser SHALL pass PostgreSQL web-search syntax through without its own parser, preserve API result order, and reset pagination when the applied query changes. Live search SHALL not close a selected post or composer, discard an unsent draft, or trigger draft-discard confirmation. Search controls SHALL describe words, quoted phrases, `OR`, and excluded terms to assistive technology.

#### Scenario: A member types a search

- **WHEN** a member enters `A cutoff` and pauses for approximately 300 ms
- **THEN** the browser requests encoded `q=A cutoff` with `sort=relevance`, replaces the URL query, and displays the posts returned by the API without a Search-button click

#### Scenario: A member sorts search results by newest

- **WHEN** a member with an applied search chooses Newest
- **THEN** the browser requests the same `q` with `sort=newest` and displays the results in the returned order

#### Scenario: A member clears the search

- **WHEN** a member clears a nonempty live search field
- **THEN** the browser immediately removes `q`, resets pagination, and loads the unfiltered feed

#### Scenario: A member searches with a draft open

- **WHEN** a member changes the live search while an unsent post composer or selected post is open
- **THEN** only the left feed and its URL query change; the composer draft or selected post remains available without a discard prompt

### Requirement: Course discussion and settings share a stable frame

The protected course routes for the same course SHALL render one persistent course header in the app bar. On desktop, the breadcrumb retains the ChalkTalk logo and course name order; on mobile, the logo shares its row with notifications and avatar and the course name occupies the following row; the course name SHALL be the page's top-level heading, and a course that is not active SHALL also show its status. The course name and a chevron SHALL together form one "Switch course" control: activating anywhere on the name opens the switcher. It SHALL load the member's courses only when first opened, mark the current course, link to each course, and close on Escape or an outside click. The All courses button SHALL be removed; the ChalkTalk logo SHALL link to `/home` at every width with the existing draft guard. Course tab placement SHALL follow the [responsive course navigation](../responsive-course-ui/spec.md). Switching between course routes SHALL use same-document navigation, not reload the application or re-run session restoration. The active section SHALL be identifiable visually and to assistive technology. Desktop SHALL retain all existing section links inline beside the course identity on the ChalkTalk logo row, compacting header spacing and control presentation as needed without unreadable labels or horizontal overflow. The section dropdown SHALL be mobile-only. On screens 850px or narrower, a compact current-section button SHALL open a dropdown of the same available section links instead of displaying the full tab list. Nested course-resource routes SHALL indicate Course resources and course-session routes SHALL indicate Collaboration. Thread unread counts and existing role visibility SHALL be preserved. The dropdown SHALL close on selection, outside pointer or Escape; Escape SHALL return focus to its trigger. All navigation paths SHALL retain same-document navigation, draft-discard guards and modified-link behavior. When the route changes, focus SHALL move to the course heading for screen-reader announcement without a visible focus ring. Following a tab, the logo, a course in the switcher, or Sign out SHALL ask before discarding an unsent post draft. Desktop navigation SHALL remain on the logo row with every section link visible. At 850px or narrower, the ChalkTalk logo SHALL share its row with notifications and avatar, while the course name/switcher and current-section dropdown share the following row. Controls and switcher lists SHALL fit 320px and 390px viewports without horizontal overflow or hidden navigation. The bar SHALL show the member's account as an avatar button that opens a menu with their name and email, Account settings, and Sign out, closing on Escape or an outside click.

#### Scenario: A member opens Course settings from Discussion

- **WHEN** a signed-in member activates the Course settings tab
- **THEN** the course header remains visible, the URL changes to `/courses/{courseId}/settings` without a document reload, and the settings content replaces the discussion content

#### Scenario: A member returns to Discussion

- **WHEN** a member activates Discussion from Course settings or uses browser Back
- **THEN** the shared header remains, the discussion content returns, and the Discussion tab is active

#### Scenario: A member opens Course resources

- **WHEN** a member activates the Course resources tab
- **THEN** the same header heading remains, the URL changes to `/courses/{courseId}/resources`, and the Course resources tab is active

#### Scenario: A member leaves with an unsent draft

- **WHEN** a member with an unsent post draft follows a tab, the logo, or Sign out and declines the discard prompt
- **THEN** the draft, route, and session remain unchanged

#### Scenario: A member switches course

- **WHEN** a member opens the course switcher and selects another course
- **THEN** the member's courses load only at that point with the current course marked, and the browser navigates to the chosen course

#### Scenario: The switcher lists only courses

- **WHEN** a member opens the course switcher
- **THEN** the panel lists the member's courses and offers no All courses link, while the ChalkTalk logo remains the guarded home link and no All courses button is shown

#### Scenario: A member with a draft declines to switch course

- **WHEN** a member with an unsent post draft selects another course in the switcher and declines the discard prompt
- **THEN** the course, route, and draft remain unchanged

#### Scenario: A member opens the account menu

- **WHEN** a signed-in member activates the avatar in the app bar
- **THEN** a menu shows their name and email with Account settings and Sign out, and Escape or an outside click closes it

#### Scenario: Desktop sections remain on the logo row

- **WHEN** a member opens a course on desktop or resizes the viewport
- **THEN** all existing section links remain visible on the logo row beside the course identity, using compact readable presentation without a desktop dropdown, horizontal overflow or lost keyboard focus

#### Scenario: Compact mobile section navigation

- **WHEN** a member opens a course at 320px or 390px and opens the section dropdown
- **THEN** its current section and existing available links/unread count are exposed, the logo links home without an All courses button, notifications/avatar remain reachable, and selecting a link respects draft guards

### Requirement: Settings load and fail inside the shared course frame

On the settings route, course-specific membership and administration data SHALL load within the settings content area while the shared course header remains visible. Loading and error states SHALL be announced accessibly and SHALL provide retry when appropriate. Existing role-based controls and membership behavior SHALL remain available after loading. The transition SHALL remain understandable with reduced-motion preferences and SHALL not require animation.

#### Scenario: Settings data is still loading

- **WHEN** a member navigates to Settings and its data request has not completed
- **THEN** the course header remains visible and only the settings content area shows an accessible loading state

#### Scenario: Settings data fails to load

- **WHEN** the settings data request fails for a recoverable reason
- **THEN** the shared header remains visible and the settings content presents an error and retry control

### Requirement: Staff can merge and review duplicate posts

The discussion page SHALL show TAs and instructors a canonical-post selection control for the current post and a **Duplicates** entry, marked as staff-only, at the end of the filter overlay's Show section. The entry SHALL be a toggle button that exposes whether duplicate review is on; pressing it again, or choosing any Show filter, SHALL return to the posts feed with that filter. While duplicate review is on, no Show filter SHALL be selected. Each staff review card SHALL show only the duplicate's title and “Merged into” followed by a link named for its canonical post, never the post type or retained source body. Selecting the card or its title SHALL be keyboard-accessible and show the retained source in the right pane, where staff see the source body, staff-visible author, tags, canonical target link, and unmerge action. Selecting the card's canonical link SHALL open the canonical post in a new tab and leave the duplicate review unchanged. The merge-as-duplicate control SHALL not appear in this mode. Students SHALL not see these controls. Following an old merged-post route SHALL navigate to the canonical post route.

#### Scenario: Staff review and unmerge

- **WHEN** a TA selects Duplicates and unmerges a source
- **THEN** the restricted review card disappears and the restored source is available in normal posts

#### Scenario: Staff confirm a merge

- **WHEN** a TA selects a different canonical post from course search and confirms
- **THEN** the client sends a conditional merge request and navigates to the canonical post

#### Scenario: Staff leave duplicate review from the filter overlay

- **WHEN** a TA reviewing duplicates chooses Questions in the Show section
- **THEN** the feed returns to posts filtered to questions and Duplicates is no longer pressed

### Requirement: The post composer provides selection-aware formatting controls

The post-body editor SHALL provide accessible controls for bold, italic, heading, link, bulleted list, numbered list, inline code, inline LaTeX, and block LaTeX above the body field. Bold, italic, inline code, and inline LaTeX SHALL surround selected text with `**`, `*`, backticks, and `$` respectively; with an empty selection they SHALL insert both delimiters and put the caret between them. Activating a control SHALL preserve the intended selection and return focus to the body editor, so subsequent typing occurs at the intended position. Controls SHALL insert syntax rather than toggle or parse existing formatting.

#### Scenario: An author formats selected text

- **WHEN** an author selects `ptr` in the body and activates Bold
- **THEN** the draft contains `**ptr**` at that position, with `ptr` between the bold delimiters and surrounding text unchanged

#### Scenario: An author inserts formatting at the caret

- **WHEN** an author activates Inline math with no selected text and then types `x^2`
- **THEN** the draft contains `$x^2$` at the insertion point, with the typed expression between the math delimiters

#### Scenario: An author inserts inline code or italic text

- **WHEN** an author selects body text and activates Inline code or Italic
- **THEN** only that selection is surrounded by the corresponding Markdown delimiters and remains between them

### Requirement: Line, link, and block controls produce valid source syntax

Heading SHALL prefix the current line, or each selected line, with `### `. Bulleted and numbered list controls SHALL prefix the current line or each selected line with valid Markdown list markers; numbered list markers SHALL increment from `1.` for a multiline selection. Link SHALL insert `[label](url)`, using selected text as `label` and placing the caret in `url`, or placing the caret inside an empty label when nothing is selected. Inline math SHALL use `$...$`; Block math SHALL place `$$` on separate lines around selected text or a blank interior line, with the caret inside the block when there is no selection. Line and block actions SHALL not overwrite neighboring text at document boundaries.

#### Scenario: An author formats multiple lines as a list

- **WHEN** an author selects three body lines and activates Numbered list
- **THEN** those lines begin with `1. `, `2. `, and `3. ` respectively, without altering unselected neighboring lines

#### Scenario: An author adds a link

- **WHEN** an author selects `notes` and activates Link
- **THEN** the draft contains `[notes](url)` and the caret is in the destination field

#### Scenario: An author adds display math

- **WHEN** an author selects an equation and activates Block math
- **THEN** the equation is between standalone `$$` delimiter lines and adjacent prose remains outside the math block

### Requirement: The composer previews the unsent formatted body

The composer SHALL offer Write and read-only Preview modes for the current body draft. Preview SHALL render the same supported Markdown and LaTeX as published post detail without changing the draft, other form fields, or the pending create request. Switching back to Write SHALL restore an editable body and preserve the intended caret or selection. Publishing SHALL submit the raw `bodyMarkdown` source through the existing creation flow; a failed request SHALL retain the formatted draft.

#### Scenario: An author checks a formula before publishing

- **WHEN** an author enters Markdown and `$x^2$`, switches to Preview, and returns to Write
- **THEN** Preview displays the formatted content and the source text and unsent form fields remain unchanged

#### Scenario: A formatted post fails to publish

- **WHEN** the create-post request fails after formatting was inserted
- **THEN** the composer retains the raw formatted body for a deliberate retry

### Requirement: Completed LaTeX errors are marked as the author types

After every body text edit, the editor SHALL parse the current Markdown and math source and validate each complete inline or block LaTeX expression. It SHALL place a red underline on the source range of any complete expression rejected by the LaTeX renderer, without changing the source or blocking publication. A diagnostic SHALL include concise text that keyboard and assistive-technology users can discover without relying on color or repeated alerts. Unclosed math delimiters SHALL remain neutral while typing; ordinary Markdown syntax that renders as literal text SHALL not be labeled erroneous. Escaped dollar signs and dollar signs inside code SHALL not be treated as math. When an expression is corrected or removed, its underline SHALL disappear in response to that edit, without waiting for a pause or explicit validation action. Older diagnostic results SHALL not replace results for newer text, and checking SHALL not prevent responsive editing of bodies within the existing length limit.

#### Scenario: An author completes an invalid inline expression

- **WHEN** an author types a closing `$` around LaTeX that the renderer rejects
- **THEN** the completed expression receives a red underline and a readable diagnostic after that edit

#### Scenario: An author corrects an expression

- **WHEN** the author changes a rejected expression into valid LaTeX or deletes it
- **THEN** the underline is removed in response to that edit without waiting for an idle timeout

#### Scenario: An author is still typing math

- **WHEN** an author has opened but not closed an inline or block math expression
- **THEN** the unfinished expression has no error underline

#### Scenario: Markdown and escaped syntax remain ordinary text

- **WHEN** a draft contains unmatched Markdown markers, escaped dollar signs, or dollars inside a code span
- **THEN** the editor does not invent LaTeX diagnostics for those ranges

### Requirement: Post bodies render Markdown and LaTeX consistently and safely

Composer Preview, ordinary post detail, staff duplicate review, feed cards, and Related questions SHALL use the same supported Markdown and LaTeX behavior, including `$...$` inline math and standalone `$$` display math. User-authored raw HTML, unsafe links, and untrusted LaTeX commands SHALL not execute or load external resources. Malformed or unsupported LaTeX SHALL leave readable content without blanking the entire post. Cards within the feed SHALL have equal compact fixed heights, and cards within Related questions SHALL have equal compact fixed heights, with long previews contained inside each card. Author-supplied links inside those previews SHALL display their labels without creating nested navigation targets, and images SHALL display their alt text without loading the image; activating the card SHALL navigate to the post.

#### Scenario: A member scans formatted post previews

- **WHEN** a feed card or Related questions item contains `**cutoff**`, `$x^2$`, a Markdown link, and an image
- **THEN** the preview displays bold text and rendered math, the link label appears as inert text inside a single card navigation link, and the image alt text appears without fetching the image

#### Scenario: Preview cards contain varied post lengths

- **WHEN** a feed or Related questions list includes short and long post bodies
- **THEN** cards in that list have equal compact heights, long content stays inside its card, and the full body is available in post detail

#### Scenario: A member reads a post containing formatted text and math

- **WHEN** a post body contains `**cutoff**`, `$x^2$`, and a standalone `$$` display expression
- **THEN** the full post displays bold text, inline math, and display math while retaining the same source text in storage

#### Scenario: Staff review a retained duplicate body

- **WHEN** a staff member opens a duplicate whose retained body contains Markdown and LaTeX
- **THEN** that body renders with the same formatting and safety behavior as ordinary post detail

#### Scenario: A post contains hostile or malformed formatting

- **WHEN** a post body contains raw HTML, an unsafe link, or malformed LaTeX
- **THEN** no author-supplied script or unsafe resource executes, the malformed expression remains readable, and the rest of the post remains visible

### Requirement: Valid math renders inside the editable post body without changing source

The post-body editor SHALL render complete valid `$...$` inline expressions and standalone multiline `$$` expressions inside the editable text box when the caret and selection do not touch their source ranges. The underlying editor document and submitted `bodyMarkdown` SHALL remain the exact raw Markdown. The same untrusted KaTeX policy used in Preview SHALL apply. Escaped dollars and math-looking text inside code SHALL not render as math.

#### Scenario: An author types valid math

- **WHEN** an author completes `$x^2$` or a standalone `$$` block and moves the caret outside its source range
- **THEN** the editor shows the formula as rendered math while preserving the exact source for submission, clipboard, and undo

#### Scenario: An author writes escaped or code text

- **WHEN** dollar signs are escaped or inside Markdown code
- **THEN** those characters remain source text and do not become rendered formula widgets

### Requirement: Editing a formula reveals its exact source

The editor SHALL show the raw delimiters and TeX whenever the caret touches either boundary or is inside a complete formula, whenever a selection intersects one, or when the author activates its rendered formula by pointer. It SHALL restore rendering after the caret leaves and the expression remains valid. Keyboard movement, replacement, toolbar insertion, copy/paste, undo/redo, and IME composition SHALL operate on the raw document; formula replacement ranges SHALL not be atomic. Clicking a widget SHALL reveal and focus its source for editing.

#### Scenario: An author edits rendered inline math

- **WHEN** the author moves the caret into or clicks a rendered `$x^2$` expression
- **THEN** the editor reveals `$x^2$` as editable source and does not alter the stored text

#### Scenario: A selection overlaps display math

- **WHEN** a selection intersects a rendered `$$` expression
- **THEN** its source is visible so the selection can be copied or replaced as raw Markdown

### Requirement: Invalid and unfinished math remains editable source

Invalid complete LaTeX SHALL remain source with its existing red underline and accessible diagnostic. Unfinished math SHALL remain source without an invented error. Results from prior document versions SHALL not render over newer edits. If analysis, worker delivery, or formula rendering fails, the author SHALL still be able to edit and submit raw text.

#### Scenario: A complete expression becomes invalid and is corrected

- **WHEN** an author changes valid math to rejected TeX and later fixes it
- **THEN** rendering gives way to visible underlined source while invalid, then returns after a valid result and the caret leaves

#### Scenario: The worker fails

- **WHEN** formula analysis is unavailable
- **THEN** raw text remains editable, and no stale formula covers it

### Requirement: Posts are listed as flat rows and read at full width

Post cards in the left-hand list, including staff duplicate review cards, SHALL appear as full-width rows separated by dividers rather than individually bordered, rounded boxes. The selected row SHALL be distinguished by a tinted background and a leading accent bar in addition to its existing current-item state, so selection is not conveyed by color alone. Hover and keyboard focus SHALL remain visible on every row. In the detail pane, post content and the post composer SHALL use the full width of the pane, apart from its padding. The home page and course settings route SHALL keep their existing presentation.

#### Scenario: A member selects a post

- **WHEN** a member selects a post in the desktop list
- **THEN** its row shows the tinted background and accent bar, is marked as the current item, and the other rows show no selection

#### Scenario: A member reads on a wide screen

- **WHEN** a member opens a post on a wide screen
- **THEN** the post text spans the full width of the detail pane rather than a narrower column

### Requirement: Members can filter and sort the course feed

The discussion route SHALL offer a labelled nonmodal dialog named "Post filters", opened by Filters as specified below. It SHALL contain a Show section and a Sort by section, each built as an accordion section.

Each section SHALL have a header button named for the section. The button SHALL expose whether its section is expanded and SHALL open or close the section. While a section is closed, its header SHALL show the section name with the current choice, such as "Show · Questions". While open, a section SHALL present its choices as a single-choice group of rows. The selected row SHALL be distinguished by accent-colored bold text and a leading accent bar, so selection is not conveyed by color alone, and SHALL be identified as selected to assistive technology. Section headers SHALL read as section labels, visually distinct from the rows they control. Choosing a row SHALL apply it without closing the section. Opening or closing a section SHALL not change any filter, sort, or tag, or send a feed request.

On screens wider than 850px, both sections SHALL start open. At 850px or less, both SHALL start closed. The starting state SHALL be chosen when the discussion view loads and SHALL not change when the window is later resized. Open or closed state SHALL not be remembered between visits.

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

While any tag is active, the filter overlay SHALL show a Tags section listing each active tag as a removable chip, named "Remove tag filter {tag}", with a Clear all control that removes every active tag. At most 10 tags SHALL be active at once. Selecting an inactive chip while 10 tags are active SHALL leave the tags and feed unchanged and SHALL announce that at most 10 tags can be combined.

The feed request SHALL send each active tag as a repeated `tag` parameter. While two or more tags are active, the Tags section SHALL show a Match control with Any and All choices. All SHALL be the default and send `tagMatch=all`, returning posts that carry every active tag. Any SHALL send `tagMatch=any`, returning posts that carry at least one active tag. With fewer than two active tags, the browser SHALL omit `tagMatch`.

A sort chosen during one applied search SHALL apply only to that query; a new or cleared search SHALL return to its default. Changing the filter, tags, tag match, or sort SHALL reset pagination and ignore stale responses exactly as a query change does. Load more SHALL keep the active filter, tags, tag match, and sort. In staff duplicate review, the filter and sort choices, tag chips, and Match control SHALL be disabled and SHALL not affect review requests; the section headers MAY still open and close.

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

- **WHEN** a member on a wide screen closes Show while Questions is selected, then reopens it
- **THEN** the closed header reads "Show · Questions" and is marked collapsed, no feed request is sent, and reopening shows the rows again with Questions still selected

#### Scenario: Sections start closed on a phone

- **WHEN** a member opens the discussion route on a screen 850px wide or less and then opens Filters
- **THEN** Show and Sort by appear in the overlay with their headers closed and showing "Show · All posts" and "Sort by · Last updated"

#### Scenario: A member loads more filtered posts

- **WHEN** a member loads the next page while a filter is active
- **THEN** the next request carries the cursor together with the same filter and sort

#### Scenario: Best match is offered only while searching

- **WHEN** a member with no applied search opens the Sort by section
- **THEN** only Last updated, Newest, and Oldest are offered, and Best match appears and becomes selected once a search is applied

#### Scenario: Staff review duplicates

- **WHEN** a TA or instructor turns on Duplicates
- **THEN** the filter overlay's sort choices, tag chips, and Match control are disabled, and the Show choices stay enabled with none selected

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
- **THEN** that tag is removed from the feed request and URL, and Clear all removes every remaining tag, `tagMatch`, and the Tags section

#### Scenario: A member reaches the tag limit

- **WHEN** a member with 10 active tags selects another tag chip
- **THEN** the active tags and feed are unchanged and the page announces that at most 10 tags can be combined

#### Scenario: A member shares a filtered view

- **WHEN** a member selects Questions and Newest, then opens a post
- **THEN** the URL reads `?filter=question&sort=newest` without new history entries, the post link keeps those parameters, and Questions stays selected

### Requirement: Course resources uses the shared course frame

The protected `/courses/{courseId}/resources` route SHALL render inside the shared course frame and use natural page scrolling rather than the full-height discussion layout. Its resource behavior is specified in the [course-files](../course-files/spec.md) and [course-resource-links](../course-resource-links/spec.md) specifications.

#### Scenario: A member opens Course resources

- **WHEN** a signed-in course member opens `/courses/{courseId}/resources`
- **THEN** the shared course header shows the course name with the Course resources tab active, and the page renders the flat resources interface

### Requirement: Question detail shows the students' and instructors' answers

When the detail pane shows an active question, it SHALL show exactly one Students' answer area in green and one Instructors' answer area in amber below the question, loaded from the documented answer list. Notes, deleted posts, and staff duplicate review SHALL not show answer areas. Each area SHALL show loading, retryable error, and empty states. A writable empty area SHALL initially show a compact click-to-start prompt rather than an expanded editor. Activating the prompt SHALL open the shared Markdown/LaTeX composer. Canceling a draft SHALL return to the prompt. Read-only empty areas SHALL state that no answer exists without a write prompt. A present answer SHALL safely render its Markdown and LaTeX immediately after creation or editing, creation or edit time, viewer-projected contributors, current endorsement, and an upvote control beneath its content. Anonymous contributors hidden by the API SHALL show "Anonymous"; no visible contributors SHALL show "Deleted user".

A member whose role matches an empty slot (student for student, TA or instructor for staff) SHALL be able to create its answer with optional anonymity through the shared Markdown/LaTeX composer. The composer SHALL require a trimmed nonempty body of at most 100,000 characters, send CSRF and an idempotency key, prevent duplicate submission, and retain the draft on failure. A `409 answer_kind_exists` response SHALL refresh the occupied slot while retaining the unfinished draft for comparison or copying. A present answer SHALL offer an independent local Markdown/LaTeX draft only when its server-projected `canEdit` is true. Typing SHALL have no server or peer effect until Save. A `412 version_conflict` SHALL keep the draft open, show the latest saved answer beside it, and offer explicit Continue editing, Discard my draft, and Overwrite with my draft actions. Overwrite SHALL be another conditional PATCH with the latest ETag; a further race SHALL repeat review. TAs and instructors SHALL be able to endorse an unendorsed answer and delete an unendorsed answer after confirmation, using its current ETag. A content edit SHALL update the visible rendered Markdown and may clear its current endorsement. Both student and staff answer attachments SHALL remain readable without mutation controls in view; authorized Edit and create composers SHALL expose file controls. Answer controls SHALL be unavailable in archived or deleting courses.

#### Scenario: Student starts an empty answer

- **WHEN** a student opens a question without a student answer and activates the student answer prompt
- **THEN** the student composer opens with Markdown and LaTeX formatting controls and the staff area remains read-only

#### Scenario: Student cancels an empty answer

- **WHEN** a student cancels the empty student answer composer
- **THEN** the compact click-to-start prompt returns and no answer is sent

#### Scenario: Member switches questions with an open draft

- **WHEN** a member navigates to another question while an answer draft is open
- **THEN** the new question starts with its own answer state and does not show the previous question's draft

#### Scenario: Populated answer

- **WHEN** a question has a student or staff answer
- **THEN** the matching colored area renders its answer, with its upvote control beneath the text

#### Scenario: A student answers an unanswered question

- **WHEN** a student opens a question with no students' answer and submits a valid answer
- **THEN** the browser sends the documented create request and shows the created answer in the Students' answer area without a composer

#### Scenario: Another student posted first

- **WHEN** a student submits an answer but the API returns `409 answer_kind_exists`
- **THEN** the browser reloads the occupied student slot and preserves the local draft

#### Scenario: A TA endorses an answer

- **WHEN** a TA endorses the students' answer
- **THEN** the browser sends a conditional endorsement request and shows the current endorsement; after a content edit clears it, staff may endorse again

#### Scenario: A student views a note

- **WHEN** a student opens a note
- **THEN** no answer areas or answer composers appear

#### Scenario: Stale answer edit

- **WHEN** an answer save receives `412 version_conflict`
- **THEN** the editor remains open with the local draft, displays the latest saved answer for comparison, and requires an explicit Overwrite before retrying with the latest ETag

#### Scenario: Member votes on an answer

- **WHEN** a member toggles an answer upvote
- **THEN** the count and viewer state beneath the answer update without changing the content version

### Requirement: Posts show when they were created

Each ordinary feed card, the post detail pane, and the staff duplicate-review detail pane SHALL show the post's server-returned `createdAt` beside the displayed author. The visible text SHALL be relative to the viewer's current time: "just now" under one minute, then English minutes, hours, and days ago, such as "3 hours ago", for up to seven days. Posts older than seven days SHALL show a short English calendar date such as "Sep 20", including the year only when it differs from the current year. Dates and hover text SHALL use the viewer's local time zone. Every displayed time SHALL be a semantic time element whose machine-readable value is the original `createdAt` and whose hover text gives the full local date and time. A `createdAt` in the future SHALL display as "just now". If `createdAt` cannot be parsed as a date, the browser SHALL omit the time rather than show invalid text.

The time SHALL be shown beside "Anonymous" and "Deleted user" without changing the viewer-projected author. In the post detail pane only, when the post's `lastActivityAt` is later than its `createdAt`, the browser SHALL also show that time, prefixed "active", using the same formatting and semantic time element. The browser SHALL not display `updatedAt`, SHALL not show `lastActivityAt` on feed cards, and SHALL not mark any post as edited. Staff duplicate-review cards, related-question suggestions, and deleted-post tombstones SHALL not gain a time.

#### Scenario: A member browses the feed

- **WHEN** a course member views a feed card for a post created three hours earlier
- **THEN** the card shows the author followed by a relative time such as "3 hours ago", and hovering it shows the full local date and time

#### Scenario: A member opens an older post

- **WHEN** a member opens the detail pane for a post created more than seven days earlier
- **THEN** the pane shows a short calendar date beside the author instead of a relative time

#### Scenario: An anonymous post shows its time

- **WHEN** a student views another student's anonymous post
- **THEN** the byline shows "Anonymous" with the creation time and no identifying author information

#### Scenario: A staff member was the last to change a post

- **WHEN** staff pin or merge-review a post after it was created, so its `updatedAt` is later than its `createdAt`
- **THEN** the post still shows no edited or updated indicator

#### Scenario: A post had later activity

- **WHEN** a member opens a post created six hours ago whose last activity was one hour ago
- **THEN** the detail pane shows "6 hours ago" and "active 1 hour ago", and the feed card shows only "6 hours ago"

#### Scenario: Staff review a duplicate

- **WHEN** a TA selects a card in Duplicate posts
- **THEN** the right-hand review pane shows the source's creation time beside its staff-visible author, while the review card itself still shows only the title and merged-into link

### Requirement: Post cards separate type, title, preview, and byline

Each ordinary post card in the feed SHALL show these elements in this order:

- **Header row:** a type badge inline immediately before the title, the title wrapping to at most two lines that return to the card's leading edge and end in an ellipsis when cut, and any status pills at the trailing edge.
- **Preview:** a compact rendered Markdown and LaTeX excerpt whose paragraphs run together as text, limited to two lines and ending in an ellipsis when cut.
- **Footer:** the viewer-projected author and the post's creation time together, with an optional type-specific summary at the trailing edge.
- **Tags:** the post's tags as chips, when it has any, below the footer and outside the card's link, starting at the same leading edge as the card's text.

The title SHALL be the most prominent text on the card. The badge's label, icon, and color and the card's statuses SHALL come from the same post type list that generates the filter overlay filters. Questions SHALL show Answered or Unanswered from the API's `answered` value. Any pinned post SHALL show Pinned. Notes SHALL show no answer status. A post whose type is not in the list SHALL render with a neutral "Post" badge and no type-specific status instead of failing. The detail pane SHALL label a post's type from the same list and show the post's tag chips below the byline. When no post is selected, its prompt SHALL not name specific post types. Staff duplicate review cards keep their restricted title and merged-into content.

#### Scenario: A member scans an unanswered question

- **WHEN** the feed contains a question whose `answered` value is false
- **THEN** its card shows a Question badge beside the title, an Unanswered pill, a two-line preview, and the author with the creation time

#### Scenario: A member sees a pinned, answered question

- **WHEN** the feed contains a question that is answered and pinned
- **THEN** its card shows both Answered and Pinned pills

#### Scenario: A member sees a note

- **WHEN** the feed contains a note
- **THEN** its card shows a Note badge and no Answered or Unanswered pill

#### Scenario: The API returns a type the frontend does not know

- **WHEN** the feed contains a post whose type is not in the post type list
- **THEN** its card renders with a neutral Post badge and no type-specific status

#### Scenario: A tagged post is listed

- **WHEN** the feed contains a post tagged `midterm`
- **THEN** its card and its detail pane show a `#midterm` chip whose accessible name is "Filter by tag midterm"

#### Scenario: A long title and multi-paragraph body are listed

- **WHEN** the feed contains a post whose title and body are longer than the card
- **THEN** the badge sits on the title's first line, the title ends in an ellipsis within two lines, the preview joins the paragraphs and ends in an ellipsis within two lines, and the tag chips line up with the title

### Requirement: Staff can pin and unpin a post from the post view

When a TA or instructor views an ordinary post, the post action toolbar SHALL include a "Staff actions" group. It SHALL contain the existing Merge as duplicate control and, while the course is active, a Pin or Unpin button reflecting the post's `pinned` state. Activating it SHALL send the documented conditional post update with the post's current ETag and CSRF token, disable itself while pending, and update both the post view and that post's feed row on success. A failed update SHALL show the error and reload the post, so a stale revision is replaced. Students SHALL not see the Staff actions group, and no member SHALL see Pin or Unpin in an archived or deleting course.

#### Scenario: A TA pins a post

- **WHEN** a TA activates Pin on a post at version 3
- **THEN** the browser sends `pinned: true` with `If-Match: "v3"`, the button becomes Unpin, and the post's feed row shows Pinned

#### Scenario: A TA unpins a post in Last updated sort

- **WHEN** a TA unpins a post while the feed uses Last updated
- **THEN** the feed reloads without pin precedence, and the post follows its new update time

#### Scenario: A pin races another update

- **WHEN** the pin request returns `412 version_conflict`
- **THEN** the browser shows the error message and reloads the post

#### Scenario: A student views a post

- **WHEN** a student opens a post
- **THEN** no Staff actions group or Pin control appears

### Requirement: Question detail presents question-level followup discussions

The question detail SHALL show a root followup count and a prominent zero-followup compose prompt. Members SHALL create roots and nested replies using the shared Markdown/LaTeX composer and optional anonymity. The page SHALL list roots and direct replies with cursor-based loading, render bodyless deleted parent tombstones when children remain, and show vote controls beneath active followup content. Author and staff edit/delete controls SHALL follow server-projected `canEdit`; other members SHALL not see them. Existing root and reply bodies SHALL be edited only through the version-checked REST composer. Failed REST writes and version conflicts SHALL preserve draft text and offer explicit refresh. Saved root and reply content SHALL render Markdown and LaTeX immediately after creation or editing and SHALL support separately uploaded parent-scoped attachments with centered images and document links. Existing attachments SHALL remain readable in view without mutation controls. Upload and removal controls SHALL appear only in authorized create or Edit for root followups and replies, honoring current parent edit rights and active-course status; partial upload failures SHALL preserve committed text and retryable file selections.

#### Scenario: Empty followups

- **WHEN** a member opens a question with no followup roots
- **THEN** a zero count and prominent compose prompt are displayed

#### Scenario: Nested followup and tombstone

- **WHEN** a member opens a deleted parent with visible replies
- **THEN** the bodyless tombstone and nested replies remain navigable

#### Scenario: Followup vote and pagination

- **WHEN** a member votes on a followup and loads the next root page
- **THEN** the vote count updates beneath that followup and additional roots append without duplicate entries

### Requirement: Authorized members edit posts explicitly

The post detail SHALL provide Edit to the author or course TA/instructor only while the course is active and the visible post is not a confirmed duplicate. Anonymous display identity SHALL NOT grant ownership. Editing SHALL preserve immutable post type and use the existing title, Markdown/LaTeX, tags and anonymity authoring controls. Text changes SHALL stay local until Save. Cancel SHALL return to view without committing unsaved text. Existing Pin and Merge controls SHALL remain unchanged. A merge SHALL ask before discarding a dirty edit, retain the editor and failed-file queue if the merge fails, and prevent editing while the merge is pending. The post Edit button SHALL follow "Post actions share one toolbar". Edit buttons for answers, root followups and replies SHALL use slightly increased padding and corner radius without changing their existing colors.

#### Scenario: Author edits a question or note

- **WHEN** an authorized member selects Edit, changes the draft and saves
- **THEN** a version-checked update persists the changes and returns to rendered view

#### Scenario: Read-only member views a post

- **WHEN** a different student or a member of an archived course views the post
- **THEN** no Edit or post file mutation controls appear, while existing images and document links remain readable

#### Scenario: Cancel or save failure preserves the correct text

- **WHEN** an editor cancels an unsaved draft or Save fails validation or network checks
- **THEN** Cancel leaves persisted text unchanged and a failed Save retains the draft for correction or retry

#### Scenario: Stale draft needs explicit review

- **WHEN** Save receives a version conflict
- **THEN** the draft remains intact and the editor can load the latest post for review before explicitly retrying

### Requirement: Post file controls belong to authoring

Post view SHALL show only existing images and document links without upload, selection or removal controls. Create and Edit SHALL provide the existing five-file, 100 MiB, eight-format selection and independent upload behavior. Save SHALL persist text before new file uploads. Failed files SHALL remain retryable with stable keys without resaving text or recreating posts. Successful attachment mutations SHALL refresh the parent revision without replacing locally typed text or unmounting failed-file queues. A refreshed revision MAY include concurrent remote text changes; the editor SHALL retain its local draft and MAY overwrite that remote text only on the next explicit Save using the refreshed If-Match version, without requiring Review latest post first. A further version conflict SHALL still require explicit review. Cancel SHALL not undo already persisted independent file mutations.

#### Scenario: Editor retries a partial upload

- **WHEN** text saves and one selected file succeeds while another fails
- **THEN** saved text and successful attachments remain, and retry uploads only the failed file using its original key

#### Scenario: File mutation refreshes an active draft

- **WHEN** a file mutation refreshes the post revision and learns concurrent remote text changes while the editor has unsaved text
- **THEN** the local draft survives without a text PATCH until Save, and the next explicit Save uses the refreshed revision to replace the remote text

### Requirement: Response file controls belong to authoring

Both shared answer slots, root followups and nested replies SHALL show existing images and document links in view without file selection, upload or removal controls. Authorized Edit SHALL expose those controls using existing permission and active-course rules, while existing create composers retain uploads. Attachment queues SHALL stay mounted across text editing and partial file failures.

#### Scenario: Edit an answer or followup attachment

- **WHEN** an authorized member views an existing answer, root followup or reply and then selects Edit
- **THEN** file mutation controls are absent in view and available in Edit, with existing attachments readable throughout

#### Scenario: Read-only response attachment

- **WHEN** an unauthorized member or a member of an archived course views an answer, followup or reply
- **THEN** existing attachments remain readable without Edit or file mutation controls

### Requirement: Course policy is visible and controls future composers

Course settings SHALL show all three effective discussion switches to members; current instructors SHALL be able to change each one with the existing conditional update and conflict-refresh behavior. New post, answer, followup, and reply composers SHALL omit or disable anonymity controls when disallowed; the new-post composer SHALL not offer a private audience when private posting is disallowed. Existing content and edit controls SHALL remain visible according to their existing authorization. Resolution controls SHALL not offer marker mutation while disabled, while still displaying current marker state. Server rejection SHALL still be presented if policy changes while a composer is open.

#### Scenario: Student views restricted course

- **WHEN** a student opens a course where all three switches are disabled
- **THEN** settings show the effective policy without editable controls, new composers omit disallowed options, and a resolved discussion remains visibly resolved without a resolve action

#### Scenario: Instructor changes policy

- **WHEN** an instructor changes a switch in course settings
- **THEN** the setting saves conditionally and the page shows the server-confirmed value, or refreshes on an ETag conflict

### Requirement: New-post count is passive and does not interrupt the feed

While a member views the course feed, the browser SHALL periodically check for newly created posts matching the active filters against a server-issued snapshot. When the count is positive it SHALL show a passive accessible status whose text is exactly `1 new post` or `<count> new posts`. The status SHALL occupy a stable position above, not within, the scrolling card list and SHALL NOT be a button, link, or other refresh control. The existing cards, order, page cursor, selected detail, and unsent composer SHALL remain unchanged as the count changes. A normal browser refresh MAY load the new posts. Changing filters or course SHALL discard the old count and baseline. Failed checks SHALL not replace the visible feed or falsely report zero new posts.

#### Scenario: Matching new posts

- **WHEN** two new posts match the active filters while a member reads the feed
- **THEN** an accessible status reads exactly `2 new posts`, offers no click action, and the existing list and selected detail do not move

#### Scenario: Nonmatching new post

- **WHEN** a newly created post does not match the active filters
- **THEN** no new-post status appears

#### Scenario: Member refreshes the browser

- **WHEN** the member refreshes the browser normally after seeing a positive count
- **THEN** the feed retrieves a fresh first page under the current filters; the status itself does not perform this action

#### Scenario: Composer remains undisturbed

- **WHEN** the new-post count changes while a member has unsent composer text
- **THEN** the text remains intact and no navigation or feed reload occurs

### Requirement: Markdown bodies render GitHub-flavored Markdown

The browser SHALL render post, answer, followup, and composer-preview Markdown as GitHub-flavored Markdown, consistent with the digest email: pipe tables (with column alignment), strikethrough, task-list items as read-only checkboxes, and bare `http(s)` URLs and `www.` addresses as links. Rendering SHALL remain sanitized: raw HTML SHALL not execute, and links SHALL follow the existing safe-protocol and mention rules. A table wider than the post body SHALL scroll horizontally within the body rather than widening the page.

#### Scenario: A post contains a pipe table

- **WHEN** a member views a post whose body contains a GFM pipe table with a header row and data rows
- **THEN** the browser displays a table with header cells and data cells in their rows and columns

#### Scenario: A post contains a bare URL and strikethrough

- **WHEN** a body contains `https://example.edu/notes` and `~~old~~`
- **THEN** the URL is a link to that address and `old` is shown struck through

#### Scenario: A table is wider than the screen

- **WHEN** a member views a wide table on a narrow screen
- **THEN** the table scrolls horizontally inside the post body and the page does not scroll horizontally

### Requirement: Post actions share one toolbar

The post view SHALL present its actions in one "Post actions" group placed after the byline and tag chips and before the rendered body. The group SHALL contain, in order and only when each is otherwise offered: Follow or Following, Edit post, the Staff actions group, and Delete post. Delete post SHALL be last, set apart from the other actions, and keep its danger color. Each action SHALL be a button of the same height showing a decorative icon before its existing text label. Icons SHALL be hidden from assistive technology, so accessible names stay the visible labels. Expanded controls such as the merge search, and action error messages, SHALL appear on their own line within the group. Permissions, pending and disabled states, confirmations, and requests SHALL remain unchanged.

#### Scenario: Staff read a question

- **WHEN** a TA opens an active question
- **THEN** one toolbar after the tags shows Follow, Edit post, Pin, Lock discussion, Merge as duplicate, and then Delete post, and the body follows it

#### Scenario: A student reads someone else's post

- **WHEN** a student opens another member's post
- **THEN** the toolbar shows only Follow

### Requirement: Feed status row sits above the list

The feed SHALL show one status row above, not within, the scrolling card list. That row SHALL hold the unread count with **Mark all read** when loaded posts are unread, and the passive new-post status when there are new posts. The row SHALL keep a stable height whether either item is shown, so cards do not move when items appear or disappear.

#### Scenario: Unread and new posts together

- **WHEN** the feed has unread posts and a new post arrives
- **THEN** the row above the list shows the unread count with Mark all read and `1 new post`, and the cards keep their position

### Requirement: Course tabs share one content width

The Threads, Collaboration, Course resources, Course settings, and Statistics tabs SHALL center their content in one shared maximum width, so switching tabs keeps the same left edge. The discussion tab keeps its full-width column layout.

#### Scenario: A member switches tabs

- **WHEN** a member on a wide screen moves between those tabs
- **THEN** each tab's content starts at the same left edge and has the same width

### Requirement: Date-sorted feeds group posts into sections

When the feed is sorted by Last updated, Newest, or Oldest, the browser SHALL group the loaded posts into sections in feed order: a leading run of pinned posts as **Pinned**, then **Today**, **Yesterday**, **Earlier this week**, **Last week**, and one section per older Sunday-to-Saturday week labeled `Week of <Mon d> – <Mon d>`, with the year when it differs from the current year. Sections SHALL use last activity for Last updated and creation time otherwise. Each section heading SHALL show its post count, be a button that collapses and expands its posts with `aria-expanded`, and stay visible while its posts scroll. Search results sorted by relevance SHALL remain one list without sections. Loading more posts SHALL extend the sections.

#### Scenario: A member scans a semester of posts

- **WHEN** a member opens a course feed whose posts span several weeks, including pinned posts
- **THEN** the feed shows Pinned first, then date sections from newest to oldest, each with its post count

#### Scenario: A member collapses a week

- **WHEN** a member activates a section heading
- **THEN** that section's posts are hidden and the heading reports collapsed, while other sections remain

#### Scenario: A member searches

- **WHEN** a member searches the feed
- **THEN** results appear in one relevance-ranked list without date sections

### Requirement: Course pages share one page frame

The Threads, Collaboration, Course resources (Course information, Staff, and Resources), Course settings, and Statistics pages SHALL each show a page title and a one-line description in one shared style, with the page's primary action at the trailing edge of the header, inside the shared content width. Card and section titles SHALL share one style. Page-header and row actions SHALL use one compact button size, and form submissions one standard size. When there is nothing to show, the discussion detail (no post or duplicate selected), Threads (no threads), and Collaboration (no sessions) SHALL show an empty state in a card: a decorative illustration hidden from assistive technology, a heading, a short explanation, and any available action.

#### Scenario: A member moves between course tabs

- **WHEN** a member switches between Threads, Collaboration, Course resources, Course settings, and Statistics
- **THEN** each page's title, description, and content start at the same position in the same style

#### Scenario: A course has no threads

- **WHEN** a member opens Threads in a course without threads
- **THEN** an empty state explains what threads are for, and staff in an active course see Create thread in the page header

### Requirement: The feed loads more posts as the reader scrolls

When the loaded feed has a further cursor page, the browser SHALL request it automatically once the reader scrolls within about 300 pixels of the end of the post list, without requiring a Load more click. It SHALL observe the post list's own scroll region on wide screens and the page on narrow screens. It SHALL not request a page while one is loading, after a failed page until retry, or while the first page is loading. The Load more button SHALL remain available as a keyboard and fallback control, and the same rules SHALL apply to staff duplicate review.

#### Scenario: A member reaches the end of the loaded posts

- **WHEN** a member scrolls to the bottom of a feed with 25 loaded posts and a next cursor
- **THEN** the next page is requested once and its cards are appended below the existing ones

#### Scenario: A later page fails

- **WHEN** an automatic later-page request fails
- **THEN** no further automatic request is sent and the retry control remains available

### Requirement: The feed status row confirms when everything is read

When the loaded feed has posts and none of them other than the open post is unread, the feed status row SHALL show a check mark with **All caught up** instead of the unread count. It SHALL use the row's existing stable height.

#### Scenario: Every loaded post is read

- **WHEN** a member opens a course whose loaded posts are all read
- **THEN** the status row above the list shows All caught up and no Mark all read control

### Requirement: Loading states hold the page layout

While course data loads, the browser SHALL show placeholders in the place and shape of the content they stand for, so content does not move when it arrives:

- the feed SHALL show placeholder post cards, and an opening post SHALL show placeholders for its kind, title, byline, actions, and body;
- answer areas and followups SHALL show placeholder lines inside their already-drawn sections;
- Course pulse SHALL show its tiles, heatmap grid, weekly chart, topics, and helpers frames with their real titles and placeholder values;
- other course pages SHALL show one loading message where their content will appear, below the page heading, never centered in the window or above content that is already shown.

The course header SHALL show a placeholder for the course name, and the course tabs and staff-only controls SHALL appear together once both the course and the viewer's role are known, so tabs do not shift and staff-only entries do not appear later. Placeholders and loading messages SHALL become visible only after about 150 milliseconds, so fast loads show no placeholder. Each placeholder SHALL announce what is loading to assistive technology while its shapes stay hidden from it. Shimmer and fade-in animation SHALL be disabled when the viewer prefers reduced motion.

#### Scenario: A slow feed

- **WHEN** the first feed page takes a second to load
- **THEN** placeholder post cards appear in the list, the status announces "Loading posts…", and the cards replace them without moving the search row or filter overlay

#### Scenario: A fast load

- **WHEN** a page's data arrives within 150 milliseconds
- **THEN** no placeholder or loading message becomes visible

#### Scenario: A staff member reloads the discussion

- **WHEN** a TA reloads a course page
- **THEN** the course tabs, Statistics tab, and the Duplicates entry appear together with the course name, and nothing in the header or overlay shifts afterward

### Requirement: The course header stays in view

On screens wider than 700px, the course header SHALL stay at the top of the window while the page scrolls, and in-page anchor targets SHALL scroll into view below it.

#### Scenario: A member scrolls a long settings page

- **WHEN** a member scrolls course settings on a wide screen
- **THEN** the course header and tabs remain visible at the top

### Requirement: Note detail presents followup discussions

A note's detail SHALL show the same followup discussion section as a question's, with its root count, compose prompt, roots, replies, votes, and edit rules, so discussions imported from Piazza or started in ChalkTalk are visible on notes. A note SHALL still show no students' or instructors' answer areas.

#### Scenario: An imported note with followups

- **WHEN** a member opens a note that has two followup discussions, each with an instructor reply
- **THEN** the detail shows both discussions with their replies, and no answer areas

### Requirement: Course filters open as a bounded overlay

The actual current ChalkTalk UI SHALL be the style source of truth. Existing typography, palette, spacing conventions, icons, control appearance, content and role visibility SHALL be preserved except for the requested layout/interaction changes. Mockups SHALL NOT introduce alternate styling or invented content.

On desktop, a Filters button immediately right of the full Search field SHALL open a labelled nonmodal filter overlay over the interface without moving or resizing feed/detail content. Filters SHALL start closed on a fresh course discussion mount. The overlay SHALL reuse existing immediate filter, sort, folder, tag and staff-only controls, retaining selected filters/post detail across closing and reopening, without requesting feed data solely for opening or closing. Existing URL/filter persistence SHALL remain unchanged. No left filter column, mobile height panel, collapse strip, resize handle or saved dimension read/write SHALL remain. The overlay SHALL remain inside the viewport with a reachable close header and internally scrollable contents on 320px mobile, landscape and desktop, without horizontal page overflow. Opening SHALL focus a usable filter control. Explicit close or Escape SHALL close and return focus to Filters; outside pointer SHALL close without stealing focus from the clicked target. The trigger SHALL expose expanded state and controlled panel identity, and closed contents SHALL not remain keyboard- or assistive-technology reachable.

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
