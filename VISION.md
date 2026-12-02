# ChalkTalk vision

This is ChalkTalk's charter. The AI maintainer judges every suggestion and pull request against it, and contributors can cite it when they disagree with a decision. It changes only through a pull request reviewed by a founder; the AI maintainer can never edit it.

## What ChalkTalk is

ChalkTalk is a free, open-source course discussion platform for students, teaching assistants, and instructors. It turns a semester's questions and answers into a searchable, reusable course knowledge base. Any instructor can run a course on a hosted instance, and any school can host its own copy.

## Who it serves

1. **Students** asking questions, finding existing answers, and helping each other.
2. **Teaching assistants and instructors** answering, moderating, and understanding where the class is struggling.
3. **Schools and maintainers** who host it and need it to stay simple, private, and cheap to run.

When these conflict, protect students' privacy and learning first, then staff workload, then hosting convenience.

## In scope

- Asking, answering, and following up on course questions and notes, including collaborative and endorsed answers.
- Finding answers: search, tags, folders, similar-question suggestions, and course resources.
- Course communication: threads, polls, announcements, notifications, and digests.
- Live collaboration that supports learning, such as shared code and whiteboard sessions.
- Staff tools: moderation, roles, course settings, statistics, and imports from other course platforms.
- Accessibility, mobile usability, performance, reliability, security, and clearer documentation.
- Making ChalkTalk easier for instructors to adopt and for schools to host.

## Out of scope

- Features unrelated to course discussion and learning, such as games, social feeds, dating, or marketplaces.
- Grading, gradebooks, assignment submission, or proctoring; those belong to a school's learning management system.
- Advertising, tracking, selling data, or anything that monetizes students.
- Features that expose a student's private or anonymous activity to people who could not already see it.
- Features that require a paid third-party service to run a basic course.

## How decisions are made

- **Accept** a suggestion when it clearly serves the people above, fits the scope, and can be built and tested without weakening privacy, security, or accessibility.
- **Decline** it, with a short reason citing this document, when it is out of scope, duplicates existing behavior, or its cost outweighs its benefit for most courses.
- **Ask for detail** when the problem or the expected behavior is unclear.
- **Escalate to a founder** anything touching authentication, permissions, data deletion, privacy, database schema, deployment, dependencies, or this charter.
- Prefer small, focused changes that keep existing behavior working. Every change ships with tests.
- A decision can be appealed by replying on the issue with new reasons. Popularity alone does not change a decision; a better argument grounded in this charter does.

## How the project is maintained

- Anyone can suggest a change in GitHub Issues or open a pull request.
- The **maintainer agent** triages issues against this charter and builds accepted ones into pull requests.
- The **reviewer agent** reviews every pull request, from people and from the maintainer agent.
- A **deterministic merge gate** merges only pull requests the reviewer approved, with passing CI and no changes to locked areas. Everything else waits for a founder.
- Merged changes deploy to the project's hosted instance automatically; self-hosted instances update from `main` on their own schedule.

See [the AI maintainer guide](documentation/ai-maintainer.md) for how this runs and how to operate it.
