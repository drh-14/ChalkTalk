## ADDED Requirements

### Requirement: Statistics summary punctuation and heading spacing

The populated Course pulse summary SHALL display its dynamic question count, date range, and time zone without a trailing period. Statistics headings SHALL separate the title from the subtitle using the existing `--space-2` spacing token (0.5rem), without changing their wording or responsive layout. Courses with no questions SHALL retain the existing empty state without a count/date summary.

#### Scenario: Populated summary

- **WHEN** a member opens Course pulse with nine questions spanning Aug 24, 2026 to Nov 18, 2026 in America/New_York, using an English-US browser locale
- **THEN** the summary reads “9 questions from Aug 24, 2026 – Nov 18, 2026, shown in America/New York time” without a trailing period

#### Scenario: Other dynamic values

- **WHEN** the count, dates, or time zone differ, including a single question
- **THEN** the summary retains the existing singular/plural and date/time-zone formatting without a trailing period

#### Scenario: Heading spacing on desktop and mobile

- **WHEN** Course pulse or Activity is displayed on desktop or mobile
- **THEN** the subtitle starts 0.5rem below the title, the existing text remains unchanged, and the page remains usable without horizontal overflow

#### Scenario: Empty course

- **WHEN** Course pulse has no questions
- **THEN** the existing no-questions state appears without a count/date summary and with the same heading spacing
