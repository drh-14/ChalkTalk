## MODIFIED Requirements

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
