## MODIFIED Requirements

### Requirement: Existing header behavior is preserved

The change SHALL preserve existing home header styling, accessible controls and menus, and SHALL NOT change course-page headers. Account settings SHALL share the home header's available-width alignment and existing 1.25rem horizontal outer padding, without altering its centered 64rem maximum-width main content or form behavior.

#### Scenario: Home account and notifications

- **WHEN** the user activates the notifications or labeled account button on desktop or mobile
- **THEN** the existing respective panel opens within the viewport and existing keyboard focus and dismissal behavior remains available

#### Scenario: Course header regression

- **WHEN** the user opens a course page at desktop or mobile width
- **THEN** its existing logo, course selector, tabs, account controls and responsive layout remain unchanged

#### Scenario: Account settings header regression

- **WHEN** the user opens /account at 1440px, 390px or 320px width with the default 16px root font size
- **THEN** its logo begins 20px from the left viewport edge and its account controls end 20px from the right edge, matching /home
- **AND** the existing header height, controls, focus order and menu dismissal behavior remain unchanged without horizontal page overflow
- **AND** its main content retains its centered 64rem maximum width and existing form layout and behavior
