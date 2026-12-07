import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import katex from "katex";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getMathAnalysis } from "./mathDiagnostics.js";
import { Discussion } from "./views.js";
import { useState } from "react";
import type { FeedFilters } from "../app/routes.js";

vi.mock("../app/useConfirm.js", () => ({
  useConfirm: () => (request: string | { message: string }) =>
    Promise.resolve(
      window.confirm(typeof request === "string" ? request : request.message),
    ),
}));

// Staff open merged duplicates from the Duplicates entry in the sidebar's
// Show section; pressing it again returns to the posts feed.
const DUPLICATES = { name: /^Duplicates/ };

// These tests own their mocked requests; the live session lists have their own tests.
vi.mock("../sessions/LiveSessionLists.js", () => ({
  YourLiveSessions: () => null,
}));

Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

const course = {
  id: "course-1",
  name: "Physics",
  status: "active" as const,
  organizationId: "org-1",
  joinCode: null,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
  version: 1,
  allowAnonymousPosting: true,
  allowPrivatePosting: true,
  allowFollowupResolution: true,
};
const post = (id: string, title: string) => ({
  id,
  courseId: course.id,
  type: "question",
  deleted: false,
  title,
  bodyMarkdown: "A useful explanation about cutoffs and deadlines.",
  author: {
    userId: null,
    displayName: "Anonymous",
    anonymous: true,
    deleted: false,
  },
  anonymous: true,
  tags: [],
  createdAt: "2026-01-01",
  lastActivityAt: "2026-01-01",
});
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const page = (posts: unknown[], cursor: string | null = null) =>
  json({ data: posts, page: { nextCursor: cursor, hasMore: !!cursor } });
function stubFetch(
  implementation: (url: string, init?: RequestInit) => Promise<Response>,
) {
  let version = 0;
  let content: unknown = null;
  const draftResponse = () =>
    new Response(
      JSON.stringify({
        data: {
          courseId: course.id,
          content,
          updatedAt: "2026-01-01",
          version,
        },
      }),
      {
        headers: { "Content-Type": "application/json", ETag: `"v${version}"` },
      },
    );
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) =>
      url.endsWith("/post-draft")
        ? Promise.resolve(
            (() => {
              if (init?.method === "PUT") {
                content = JSON.parse(String(init.body)).content;
                version++;
              }
              if (init?.method === "DELETE") {
                content = null;
                version++;
              }
              return draftResponse();
            })(),
          )
        : implementation(url, init),
    ),
  );
}
beforeEach(() => {
  class AnalysisWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    postMessage({ version, source }: { version: number; source: string }) {
      queueMicrotask(() =>
        this.onmessage?.({ data: { version, ...getMathAnalysis(source) } }),
      );
    }
    terminate() {}
  }
  vi.stubGlobal("Worker", AnalysisWorker);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function mockDesktopViewport(initial = true) {
  let matches = initial;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    media: query,
    get matches() {
      return matches;
    },
    addEventListener: (
      _type: string,
      listener: (event: MediaQueryListEvent) => void,
    ) => listeners.add(listener),
    removeEventListener: (
      _type: string,
      listener: (event: MediaQueryListEvent) => void,
    ) => listeners.delete(listener),
  }));
  return (next: boolean) => {
    matches = next;
    act(() => {
      for (const listener of listeners)
        listener({ matches: next } as MediaQueryListEvent);
    });
  };
}

it("omits disallowed anonymous and private choices from the new-post composer", async () => {
  mockDesktopViewport();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => page([])),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={{
        ...course,
        allowAnonymousPosting: false,
        allowPrivatePosting: false,
      }}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  expect(
    screen.queryByRole("checkbox", { name: "Post anonymously" }),
  ).toBeNull();
  expect(
    screen.queryByRole("option", {
      name: "Private — only you and current instructors/TAs",
    }),
  ).toBeNull();
});

it("lets an open anonymous draft switch to named if policy changes", async () => {
  mockDesktopViewport();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => page([])),
  );
  const user = userEvent.setup();
  const { rerender } = renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.click(screen.getByRole("checkbox", { name: "Post anonymously" }));
  rerender(
    <Discussion
      courseId={course.id}
      course={{ ...course, allowAnonymousPosting: false }}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    screen.getByRole("button", { name: "Switch to named post" }),
  );
  expect(
    screen.queryByRole("button", { name: "Switch to named post" }),
  ).toBeNull();
});

/** Existing filter scenarios start after the member explicitly expands the panel. */
function renderWithFilters(ui: Parameters<typeof render>[0]) {
  const view = render(ui);
  const toggle = screen.queryByRole("button", { name: "Filters" });
  if (toggle) fireEvent.click(toggle);
  return view;
}

type FilterSection = "Show" | "Sort by";
/** The single-choice group inside an open sidebar section. */
function openFilters() {
  const trigger = screen.getByRole("button", { name: "Filters" });
  if (trigger.getAttribute("aria-expanded") === "false")
    fireEvent.click(trigger);
}
async function findDuplicateChoice() {
  openFilters();
  return screen.findByRole("button", DUPLICATES);
}
function duplicateChoice() {
  openFilters();
  return screen.getByRole("button", DUPLICATES);
}
function filterSection(name: FilterSection) {
  const trigger = screen.getByRole("button", { name: "Filters" });
  if (trigger.getAttribute("aria-expanded") === "false")
    fireEvent.click(trigger);
  return screen.getByRole("group", { name });
}
function filterChoices(name: FilterSection) {
  return within(filterSection(name)).getAllByRole(
    "radio",
  ) as HTMLInputElement[];
}
function filterChoice(name: FilterSection, value: string) {
  const choice = filterChoices(name).find((input) => input.value === value);
  if (!choice) throw new Error(`${name} has no ${value} choice`);
  return choice;
}
function chosenFilter(name: FilterSection) {
  return filterChoices(name).find((input) => input.checked)?.value;
}
const choiceLabels = (name: FilterSection) =>
  filterChoices(name).map((input) => input.closest("label")?.textContent);

it("collapses desktop filters with an accessible boundary control without fetching", async () => {
  mockDesktopViewport();
  const fetchMock = vi.fn(async () => page([post("p1", "First post")]));
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText("First post");
  const sidebar = document.querySelector(".discussion-sidebar")!;
  const toggle = screen.getByRole("button", { name: "Filters" });
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(toggle.getAttribute("aria-controls")).toBe("post-filters");
  expect(sidebar.hasAttribute("inert")).toBe(false);
  const requests = fetchMock.mock.calls.length;
  await user.click(toggle);
  expect(screen.getByRole("button", { name: "Filters" })).toBe(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(sidebar.hasAttribute("inert")).toBe(true);
  expect(fetchMock.mock.calls.length).toBe(requests);
  toggle.focus();
  await user.keyboard("{Enter}");
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(sidebar.hasAttribute("inert")).toBe(false);
});

it("keeps the selected filter and post detail while desktop filters collapse", async () => {
  mockDesktopViewport();
  const note = { ...post("p1", "Kept note"), type: "note" };
  const fetchMock = vi.fn(async (url: string) =>
    url.endsWith("/posts/p1") ? json({ data: note }) : page([note]),
  );
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  const noteChoice = filterChoice("Show", "note");
  await user.click(noteChoice);
  await waitFor(() =>
    expect(feedRequests(fetchMock).at(-1)?.searchParams.get("type")).toBe(
      "note",
    ),
  );
  await screen.findByRole("heading", { name: "Kept note" });
  const requests = fetchMock.mock.calls.length;
  await user.click(screen.getByRole("button", { name: "Filters" }));
  expect(noteChoice.checked).toBe(true);
  expect(screen.getByRole("heading", { name: "Kept note" })).toBeTruthy();
  expect(fetchMock.mock.calls.length).toBe(requests);
  await user.click(screen.getByRole("button", { name: "Filters" }));
  expect(noteChoice.checked).toBe(true);
});

it("can leave the Filters toggle when matchMedia is unavailable", async () => {
  vi.stubGlobal("matchMedia", undefined);
  stubFetch(vi.fn(async () => page([])));
  const errors: unknown[] = [];
  const captureError = (event: ErrorEvent) => {
    errors.push(event.error);
    event.preventDefault();
  };
  window.addEventListener("error", captureError);
  try {
    render(
      <Discussion
        courseId={course.id}
        course={course}
        csrfToken="csrf"
        onNavigate={vi.fn()}
      />,
    );
    const toggle = screen.getByRole("button", { name: "Filters" });
    fireEvent.focus(toggle);
    fireEvent.blur(toggle);
    expect(errors).toEqual([]);
  } finally {
    window.removeEventListener("error", captureError);
  }
});

it("keeps collapse state across desktop/mobile breakpoint changes", async () => {
  const resize = mockDesktopViewport();
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Filters" }));
  resize(false);
  expect(screen.getByRole("button", { name: "Filters" })).toBeTruthy();
  expect(document.getElementById("post-filters")?.hasAttribute("hidden")).toBe(
    true,
  );
  await user.click(screen.getByRole("button", { name: "Filters" }));
  resize(true);
  expect(screen.getByRole("button", { name: "Filters" })).toBeTruthy();
});

it("closes filters when a post route changes without focusing its hidden trigger", async () => {
  stubFetch(
    vi.fn(async (url: string) =>
      url.endsWith("/posts/p1")
        ? json({ data: post("p1", "First post") })
        : page([post("p1", "First post")]),
    ),
  );
  const props = {
    courseId: course.id,
    course,
    csrfToken: "csrf",
    onNavigate: vi.fn(),
  };
  const { rerender } = render(<Discussion {...props} />);
  const toggle = screen.getByRole("button", { name: "Filters" });
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  screen.getByRole("button", { name: "Close filters" }).focus();
  rerender(<Discussion {...props} postId="p1" />);
  await screen.findByRole("heading", { name: "First post" });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(document.getElementById("post-filters")?.hidden).toBe(true);
  expect(document.activeElement).not.toBe(toggle);
  rerender(<Discussion {...props} />);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
});

it("offers formatting controls and previews the unsent post body", async () => {
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "Equation",
  );
  await user.click(screen.getByRole("button", { name: "Bold" }));
  expect(
    screen.getByRole("textbox", { name: "Post body" }).textContent,
  ).toContain("****");
  await user.keyboard("$x^2$");
  await user.click(screen.getByRole("button", { name: "Preview" }));
  expect(
    screen
      .getByRole("region", { name: "Post body preview" })
      .querySelector("strong .katex"),
  ).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Write" }));
  expect(screen.getByRole("textbox", { name: "Post title" })).toHaveProperty(
    "value",
    "Equation",
  );
});

it.each([
  ["Bold", "**ptr**"],
  ["Italic", "*ptr*"],
  ["Inline code", "`ptr`"],
  ["Inline math", "$ptr$"],
])("wraps a real editor selection with %s syntax", async (button, expected) => {
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "ptr");
  await user.keyboard(`{Shift>}${"{ArrowLeft}".repeat(3)}{/Shift}`);
  await user.click(screen.getByRole("button", { name: button }));
  expect(body.textContent).toBe(expected);
  expect(document.activeElement).toBe(body);
});

it("places the link destination under the caret for immediate typing", async () => {
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "notes");
  await user.keyboard(`{Shift>}${"{ArrowLeft}".repeat(5)}{/Shift}`);
  await user.click(screen.getByRole("button", { name: "Link" }));
  expect(body.textContent).toBe("[notes](url)");
  await user.keyboard("https://example.edu");
  expect(body.textContent).toBe("[notes](https://example.edu)");
});

it.each([
  ["Heading", "### one\n### two"],
  ["Bulleted list", "- one\n- two"],
  ["Numbered list", "1. one\n2. two"],
  ["Block math", "$$\none\ntwo\n$$"],
])("formats selected lines with %s in the editor", async (button, expected) => {
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "one{enter}two");
  await user.keyboard(`{Shift>}${"{ArrowLeft}".repeat(7)}{/Shift}`);
  await user.click(screen.getByRole("button", { name: button }));
  expect(
    Array.from(
      body.querySelectorAll(".cm-line"),
      (line) => line.textContent,
    ).join("\n"),
  ).toBe(expected);
  expect(document.activeElement).toBe(body);
});

it("inserts math at the editor caret and removes a live LaTeX error when corrected", async () => {
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.click(screen.getByRole("button", { name: "Inline math" }));
  const body = screen.getByRole("textbox", { name: "Post body" });
  expect(document.activeElement).toBe(body);
  await user.keyboard("\\badcommand");
  expect(body.textContent).toBe("$\\badcommand$");
  expect(screen.getByLabelText("LaTeX diagnostics").textContent).toContain(
    "LaTeX at position",
  );
  expect(body.querySelector(".invalid-math")).toBeTruthy();
  await user.keyboard(`{Shift>}${"{ArrowLeft}".repeat(11)}{/Shift}x^2`);
  expect(body.textContent).toBe("$x^2$");
  expect(screen.getByLabelText("LaTeX diagnostics").textContent).toBe("");
  expect(body.querySelector(".invalid-math")).toBeNull();
});

it("renders complete inline math in the editable body and reveals source on activation", async () => {
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "$x^2$ tail");
  await waitFor(() =>
    expect(body.querySelector(".post-editor-math .katex")).toBeTruthy(),
  );
  await user.click(body.querySelector(".post-editor-math")!);
  expect(body.querySelector(".post-editor-math")).toBeNull();
  expect(body.textContent).toContain("$x^2$ tail");
  expect(document.activeElement).toBe(body);
});

it("renders standalone block math and reveals its source when a selection reaches it", async () => {
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "$${enter}x^2{enter}$${enter}tail");
  await waitFor(() =>
    expect(body.querySelector(".post-editor-math .katex-display")).toBeTruthy(),
  );
  await user.keyboard("{Control>}{a}{/Control}");
  expect(body.querySelector(".post-editor-math")).toBeNull();
  expect(body.textContent).toContain("$$");
});

it("reveals inline source when the keyboard caret reaches either formula boundary", async () => {
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "a $x^2$ z");
  await waitFor(() =>
    expect(body.querySelector(".post-editor-math")).toBeTruthy(),
  );
  await user.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}");
  expect(body.querySelector(".post-editor-math")).toBeNull();
  expect(body.textContent).toBe("a $x^2$ z");
});

it("shows source and an accessible error when rendered math becomes invalid, then rerenders after correction", async () => {
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "$x^2$ tail");
  await waitFor(() =>
    expect(body.querySelector(".post-editor-math")).toBeTruthy(),
  );
  await user.click(body.querySelector(".post-editor-math")!);
  await user.keyboard("{Control>}{a}{/Control}$\\badcommand$ tail");
  expect(body.querySelector(".post-editor-math")).toBeNull();
  await waitFor(() => expect(body.querySelector(".invalid-math")).toBeTruthy());
  expect(screen.getByLabelText("LaTeX diagnostics").textContent).toContain(
    "LaTeX at position",
  );
  await user.keyboard("{Control>}{a}{/Control}$x^2$ tail");
  await waitFor(() =>
    expect(body.querySelector(".post-editor-math")).toBeTruthy(),
  );
  expect(screen.getByLabelText("LaTeX diagnostics").textContent).toBe("");
});

it("submits the original math Markdown even while its formula is rendered in the editor", async () => {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "POST"
      ? json({ data: post("new-post", "Math question") }, 201)
      : page([]),
  );
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "Math question",
  );
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "$x^2$ tail");
  await waitFor(() =>
    expect(body.querySelector(".post-editor-math")).toBeTruthy(),
  );
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(([, init]) => init?.method === "POST"),
    ).toBe(true),
  );
  const create = fetchMock.mock.calls.find(
    ([, init]) => init?.method === "POST",
  )!;
  expect(JSON.parse(create[1]?.body as string).bodyMarkdown).toBe("$x^2$ tail");
});

it("publishes the exact indented Markdown body with trailing whitespace", async () => {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "POST"
      ? json({ data: post("new-post", "Code") }, 201)
      : page([]),
  );
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.type(screen.getByRole("textbox", { name: "Post title" }), "Code");
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "    code  ");
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(([, init]) => init?.method === "POST"),
    ).toBe(true),
  );
  const create = fetchMock.mock.calls.find(
    ([, init]) => init?.method === "POST",
  )!;
  expect(JSON.parse(create[1]?.body as string).bodyMarkdown).toBe("    code  ");
});

it("rejects a whitespace-only Markdown body", async () => {
  const fetchMock = vi.fn<typeof fetch>(async () => page([]));
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.type(screen.getByRole("textbox", { name: "Post title" }), "Code");
  await user.type(screen.getByRole("textbox", { name: "Post body" }), "    ");
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  expect(screen.getByRole("alert").textContent).toContain(
    "Post body must be between 1 and 100,000 characters.",
  );
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(
    false,
  );
});

it("copies, pastes, and undoes formula source rather than rendered math", async () => {
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "$x^2$ tail");
  await waitFor(() =>
    expect(body.querySelector(".post-editor-math")).toBeTruthy(),
  );
  await user.keyboard("{Control>}{a}{/Control}");
  const clipboard = await user.copy();
  expect(clipboard?.getData("text/plain")).toBe("$x^2$ tail");
  await user.keyboard("{ArrowRight}");
  await user.paste(" $y^2$");
  await user.keyboard("{Control>}{a}{/Control}");
  expect((await user.copy())?.getData("text/plain")).toBe("$x^2$ tail $y^2$");
  await user.keyboard("{Control>}{z}{/Control}");
  await user.keyboard("{Control>}{a}{/Control}");
  expect((await user.copy())?.getData("text/plain")).toBe("$x^2$ tail");
});

it("applies toolbar syntax at the raw caret after a rendered formula is opened", async () => {
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "$x^2$ tail");
  await waitFor(() =>
    expect(body.querySelector(".post-editor-math")).toBeTruthy(),
  );
  await user.click(screen.getByRole("button", { name: "Edit inline math" }));
  await user.click(screen.getByRole("button", { name: "Bold" }));
  expect(body.textContent).toBe("$****x^2$ tail");
  expect(document.activeElement).toBe(body);
});

it("ignores older worker diagnostics after the author edits the body again", async () => {
  type Reply = {
    version: number;
    diagnostics: { from: number; to: number; message: string }[];
    formulas?: {
      from: number;
      to: number;
      tex: string;
      displayMode: boolean;
    }[];
  };
  const messages: { version: number; source: string }[] = [];
  let emit: (event: { data: Reply }) => void = () => {};
  class FakeWorker {
    onmessage: ((event: { data: Reply }) => void) | null = null;
    postMessage(message: { version: number; source: string }) {
      messages.push(message);
      emit = (event) => this.onmessage?.(event);
    }
    terminate() {}
  }
  vi.stubGlobal("Worker", FakeWorker);
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "$\\badcommand$");
  const old = messages.at(-1)!;
  expect(messages).toHaveLength(old.source.length);
  await user.keyboard("x");
  const latest = messages.at(-1)!;
  expect(latest.version).toBeGreaterThan(old.version);
  emit({
    data: {
      version: old.version,
      diagnostics: [{ from: 0, to: old.source.length, message: "Old error" }],
    },
  });
  expect(screen.getByLabelText("LaTeX diagnostics").textContent).not.toContain(
    "Old error",
  );
  emit({ data: { version: latest.version, diagnostics: [] } });
  expect(body.querySelector(".invalid-math")).toBeNull();
  emit({
    data: {
      version: old.version,
      diagnostics: [],
      formulas: [{ from: 0, to: 5, tex: "x^2", displayMode: false }],
    },
  });
  expect(body.querySelector(".post-editor-math")).toBeNull();
});

it("keeps the post body editable if LaTeX checking fails", async () => {
  class BrokenWorker {
    postMessage() {
      throw new Error("worker unavailable");
    }
    terminate() {}
  }
  vi.stubGlobal("Worker", BrokenWorker);
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "Still editable");
  expect(body.textContent).toBe("Still editable");
  await user.keyboard("!");
  expect(body.textContent).toBe("Still editable!");
  await user.keyboard(" $x^2$ $\\badcommand$");
  expect(body.textContent).toBe("Still editable! $x^2$ $\\badcommand$");
  expect(body.querySelector(".post-editor-math, .invalid-math")).toBeNull();
  expect(screen.getByLabelText("LaTeX diagnostics").textContent).toContain(
    "unavailable",
  );
});

it("keeps raw Markdown editable when the math worker cannot be constructed", async () => {
  vi.stubGlobal(
    "Worker",
    class {
      constructor() {
        throw new Error("worker unavailable");
      }
    },
  );
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "$x^2$ $\\badcommand$");
  expect(body.textContent).toBe("$x^2$ $\\badcommand$");
  expect(body.querySelector(".post-editor-math, .invalid-math")).toBeNull();
  expect(screen.getByLabelText("LaTeX diagnostics").textContent).toContain(
    "unavailable",
  );
});

it("reveals previously rendered source if the math worker later fails", async () => {
  const workers: FakeWorker[] = [];
  class FakeWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: (() => void) | null = null;
    last: { version: number; source: string } | null = null;
    constructor() {
      workers.push(this);
    }
    postMessage(message: { version: number; source: string }) {
      this.last = message;
    }
    terminate() {}
  }
  vi.stubGlobal("Worker", FakeWorker);
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "$x^2$ tail");
  const activeWorker = workers.at(-1)!;
  activeWorker.onmessage?.({
    data: {
      version: activeWorker.last!.version,
      diagnostics: [],
      formulas: [{ from: 0, to: 5, tex: "x^2", displayMode: false }],
    },
  });
  expect(body.querySelector(".post-editor-math")).toBeTruthy();
  activeWorker.onerror?.();
  expect(body.querySelector(".post-editor-math")).toBeNull();
  expect(body.textContent).toBe("$x^2$ tail");
  activeWorker.onmessage?.({
    data: {
      version: activeWorker.last!.version,
      diagnostics: [],
      formulas: [{ from: 0, to: 5, tex: "x^2", displayMode: false }],
    },
  });
  expect(body.querySelector(".post-editor-math")).toBeNull();
  await waitFor(() =>
    expect(screen.getByLabelText("LaTeX diagnostics").textContent).toContain(
      "unavailable",
    ),
  );
  await user.keyboard("{End} $y^2$");
  expect(body.textContent).toBe("$x^2$ tail $y^2$");
  expect(body.querySelector(".post-editor-math, .invalid-math")).toBeNull();
});

it("reveals raw source when the external math renderer fails in the editor", async () => {
  vi.spyOn(katex, "render").mockImplementation(() => {
    throw new Error("DOM rendering unavailable");
  });
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const body = screen.getByRole("textbox", { name: "Post body" });
  await user.type(body, "$x^2$ tail");
  await waitFor(() => expect(body.textContent).toBe("$x^2$ tail"));
  expect(body.querySelector(".post-editor-math")).toBeNull();
});

it("keeps the controls above a focusable scroll region for posts and duplicates", async () => {
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/members/user-staff"))
        return json({ data: { role: "ta" } });
      if (url.includes("duplicateStatus=confirmed"))
        return page([
          {
            id: "merged-1",
            courseId: course.id,
            type: "question",
            title: "Old question",
            duplicateStatus: "confirmed",
            duplicateOfPostId: "canonical-1",
            canonicalTitle: "Canonical question",
            version: 2,
          },
        ]);
      return page([post("p1", "First")], "next");
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={vi.fn()}
    />,
  );
  const feed = screen.getByRole("region", { name: "Posts" });
  const listings = await screen.findByRole("region", { name: "Post listings" });
  expect(listings.getAttribute("tabindex")).toBe("0");
  expect(within(listings).getByText("First")).toBeTruthy();
  expect(
    within(listings).getByRole("button", { name: "Load more posts" }),
  ).toBeTruthy();
  expect(within(listings).queryByRole("searchbox")).toBeNull();
  expect(
    within(listings).queryByRole("button", {
      name: /^(?:Create post|New post)$/,
    }),
  ).toBeNull();
  expect(
    within(feed).getByRole("searchbox", { name: "Search posts" }),
  ).toBeTruthy();
  await findDuplicateChoice();
  expect(duplicateChoice().getAttribute("aria-pressed")).toBe("false");
  expect(duplicateChoice().getAttribute("aria-pressed")).toBe("false");
  await user.click(duplicateChoice());
  expect(duplicateChoice().getAttribute("aria-pressed")).toBe("true");
  expect(
    await within(listings).findByRole("button", { name: "Old question" }),
  ).toBeTruthy();
  duplicateChoice().focus();
  await user.keyboard("{Enter}");
  expect(duplicateChoice().getAttribute("aria-pressed")).toBe("false");
  expect(await within(listings).findByText("First")).toBeTruthy();
});

it("paginates duplicate posts with the active query and resets them after switching views", async () => {
  const merged = (id: string, title: string) => ({
    id,
    courseId: course.id,
    type: "question",
    title,
    duplicateStatus: "confirmed",
    duplicateOfPostId: "canonical-1",
    canonicalTitle: "Canonical question",
    version: 1,
  });
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/members/user-staff"))
      return json({ data: { role: "ta" } });
    const request = new URL(url, "https://example.edu");
    if (request.searchParams.get("duplicateStatus") === "confirmed") {
      if (request.searchParams.get("cursor") === "duplicate-next")
        return page([
          merged("merged-1", "First duplicate"),
          merged("merged-2", "Second duplicate"),
        ]);
      return page([merged("merged-1", "First duplicate")], "duplicate-next");
    }
    return page([post("active-1", "Active post")]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      query="cutoff"
      onNavigate={vi.fn()}
    />,
  );
  await findDuplicateChoice();
  const listings = screen.getByRole("region", { name: "Post listings" });
  await within(listings).findByText("Active post");
  await user.click(duplicateChoice());
  await within(listings).findByRole("button", { name: "First duplicate" });
  await user.click(
    within(listings).getByRole("button", { name: "Load more posts" }),
  );
  await within(listings).findByRole("button", { name: "Second duplicate" });
  const duplicateRequests = () =>
    feedRequests(fetchMock).filter(
      (request) => request.searchParams.get("duplicateStatus") === "confirmed",
    );
  expect(Object.fromEntries(duplicateRequests().at(-1)!.searchParams)).toEqual({
    duplicateStatus: "confirmed",
    q: "cutoff",
    sort: "relevance",
    cursor: "duplicate-next",
  });
  expect(
    within(listings).getAllByRole("button", { name: "First duplicate" }),
  ).toHaveLength(1);
  expect(
    within(listings)
      .getAllByRole("button", { name: /duplicate$/ })
      .map((button) => button.textContent),
  ).toEqual(["First duplicate", "Second duplicate"]);
  await user.click(duplicateChoice());
  await within(listings).findByText("Active post");
  expect(within(listings).queryByText("Second duplicate")).toBeNull();
  await user.click(duplicateChoice());
  await waitFor(() => expect(duplicateRequests()).toHaveLength(3));
  expect(duplicateRequests().at(-1)!.searchParams.has("cursor")).toBe(false);
  await within(listings).findByRole("button", { name: "First duplicate" });
  expect(within(listings).queryByText("Second duplicate")).toBeNull();
});

it("lets staff review merged posts without exposing their body and unmerge one", async () => {
  const calls: string[] = [];
  let isMerged = true;
  stubFetch(
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.endsWith("/members/user-staff"))
        return json({ data: { role: "ta" } });
      if (url.includes("duplicateStatus=confirmed"))
        return page(
          isMerged
            ? [
                {
                  id: "merged-existing",
                  courseId: course.id,
                  type: "question",
                  title: "Earlier duplicate",
                  duplicateStatus: "confirmed",
                  duplicateOfPostId: "canonical-1",
                  canonicalTitle: "Canonical question",
                  version: 1,
                },
                {
                  id: "merged-1",
                  courseId: course.id,
                  type: "question",
                  title: "Old question",
                  duplicateStatus: "confirmed",
                  duplicateOfPostId: "canonical-1",
                  canonicalTitle: "Canonical question",
                  version: 2,
                },
              ]
            : [
                {
                  id: "merged-existing",
                  courseId: course.id,
                  type: "question",
                  title: "Earlier duplicate",
                  duplicateStatus: "confirmed",
                  duplicateOfPostId: "canonical-1",
                  canonicalTitle: "Canonical question",
                  version: 1,
                },
              ],
        );
      if (url.endsWith("/posts/merged-1/duplicate-review"))
        return json({
          data: {
            ...post("merged-1", "Old question"),
            bodyMarkdown: "Private retained body",
            duplicateStatus: "confirmed",
            duplicateOfPostId: "canonical-1",
            version: 2,
          },
        });
      if (init?.method === "PATCH") {
        isMerged = false;
        return json({ data: post("merged-1", "Old question") });
      }
      return page(
        isMerged
          ? [
              post("canonical-1", "Canonical question"),
              post("unaffected-1", "Unaffected post"),
            ]
          : [
              post("canonical-1", "Canonical question"),
              post("merged-1", "Old question"),
              post("unaffected-1", "Unaffected post"),
            ],
      );
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(await findDuplicateChoice());
  expect(await screen.findByText("Old question")).toBeTruthy();
  const listings = screen.getByRole("region", { name: "Post listings" });
  expect(
    within(listings)
      .getAllByRole("button", { name: /Earlier duplicate|Old question/ })
      .map((button) => button.getAttribute("aria-label")),
  ).toEqual(["Earlier duplicate", "Old question"]);
  expect(
    within(listings).getAllByRole("link", { name: "Canonical question" }),
  ).toHaveLength(2);
  expect(screen.queryByText("Private retained body")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Old question" }));
  await waitFor(() =>
    expect(
      screen.getByRole("region", { name: "Post detail" }).textContent,
    ).toContain("Canonical question"),
  );
  await user.click(
    screen.getByRole("button", { name: "Unmerge Old question" }),
  );
  await waitFor(() =>
    expect(calls.some((call) => call === "PATCH /api/v1/posts/merged-1")).toBe(
      true,
    ),
  );
  expect(calls.some((call) => call.includes("duplicateStatus=confirmed"))).toBe(
    true,
  );
  await waitFor(() =>
    expect(
      within(listings).queryByRole("button", { name: "Old question" }),
    ).toBeNull(),
  );
  expect(
    within(listings)
      .getAllByRole("button", { name: /Earlier duplicate|Old question/ })
      .map((button) => button.getAttribute("aria-label")),
  ).toEqual(["Earlier duplicate"]);
  await user.click(await findDuplicateChoice());
  await within(listings).findByText("Old question");
  expect(
    within(listings)
      .getAllByRole("link")
      .map(
        (link) =>
          link.textContent?.match(
            /Canonical question|Old question|Unaffected post/,
          )?.[0],
      ),
  ).toEqual(["Canonical question", "Old question", "Unaffected post"]);
});

it("opens a duplicate card's canonical post in a new tab without replacing review", async () => {
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/members/user-staff"))
        return json({ data: { role: "ta" } });
      if (url.includes("duplicateStatus=confirmed"))
        return page([
          {
            id: "merged-1",
            courseId: course.id,
            type: "question",
            title: "Old question",
            duplicateStatus: "confirmed",
            duplicateOfPostId: "canonical-1",
            canonicalTitle: "Canonical question",
            version: 2,
          },
        ]);
      if (url.endsWith("/posts/merged-1/duplicate-review"))
        return json({
          data: {
            ...post("merged-1", "Old question"),
            bodyMarkdown: "Private retained body",
            duplicateStatus: "confirmed",
            duplicateOfPostId: "canonical-1",
            version: 2,
          },
        });
      return page([]);
    }),
  );
  const user = userEvent.setup();
  const onNavigate = vi.fn();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={onNavigate}
    />,
  );
  await user.click(await findDuplicateChoice());
  const canonicalLink = await screen.findByRole("link", {
    name: "Canonical question",
  });
  const card = canonicalLink.closest(".post-card");
  expect(card?.textContent?.replace(/\s+/g, " ").trim()).toBe(
    "Old questionMerged into Canonical question",
  );
  expect(card?.textContent).not.toContain("Merged duplicate");
  expect(card?.textContent).not.toContain("Private retained body");
  expect(canonicalLink.getAttribute("href")).toBe(
    "/courses/course-1/posts/canonical-1",
  );
  expect(canonicalLink.getAttribute("target")).toBe("_blank");
  expect(canonicalLink.getAttribute("rel")).toBe("noopener noreferrer");
  await user.click(screen.getByRole("button", { name: "Old question" }));
  expect(await screen.findByText("Private retained body")).toBeTruthy();
  await user.click(canonicalLink);
  expect(onNavigate).not.toHaveBeenCalled();
  expect(screen.getByText("Private retained body")).toBeTruthy();
});

it("shows the selected duplicate's retained detail instead of the canonical post", async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  stubFetch(
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/members/user-staff"))
        return json({ data: { role: "ta" } });
      if (url.includes("duplicateStatus=confirmed"))
        return page([
          {
            id: "merged-1",
            courseId: course.id,
            type: "question",
            title: "Old question",
            duplicateStatus: "confirmed",
            duplicateOfPostId: "canonical-1",
            canonicalTitle: "Canonical question",
            version: 2,
          },
        ]);
      if (url.endsWith("/posts/merged-1/duplicate-review"))
        return json({
          data: {
            ...post("merged-1", "Old question"),
            bodyMarkdown: "Private retained body with $x^2$",
            tags: ["cutoffs"],
            duplicateStatus: "confirmed",
            duplicateOfPostId: "canonical-1",
            version: 3,
          },
        });
      if (url.endsWith("/posts/merged-1") && init?.method === "PATCH")
        return json({ data: post("merged-1", "Old question") });
      return page([]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      postId="canonical-1"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(await findDuplicateChoice());
  await user.click(await screen.findByRole("button", { name: "Old question" }));
  const card = screen
    .getByRole("button", { name: "Old question" })
    .closest(".post-card");
  expect(card?.classList.contains("post-card")).toBe(true);
  expect(card?.classList.contains("selected")).toBe(true);
  const detail = screen.getByRole("region", { name: "Post detail" });
  expect(detail.textContent).toContain("Private retained body");
  expect(detail.querySelector(".katex")).toBeTruthy();
  expect(detail.textContent).toContain("cutoffs");
  expect(detail.textContent).toContain("Canonical question");
  expect(detail.textContent).not.toContain("Canonical body");
  expect(
    screen.queryByRole("button", { name: "Merge as duplicate" }),
  ).toBeNull();
  await user.click(
    screen.getByRole("button", { name: "Unmerge Old question" }),
  );
  await waitFor(() =>
    expect(
      calls.some(
        ({ url, init }) =>
          url === "/api/v1/posts/merged-1" &&
          init?.method === "PATCH" &&
          (init.headers as Record<string, string>)["If-Match"] === '"v3"',
      ),
    ).toBe(true),
  );
  await waitFor(() =>
    expect(detail.textContent).not.toContain("Private retained body"),
  );
});

it("does not show a late duplicate review after switching back to posts", async () => {
  let finishReview: ((response: Response) => void) | undefined;
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/members/user-staff"))
        return json({ data: { role: "ta" } });
      if (url.includes("duplicateStatus=confirmed"))
        return page([
          {
            id: "merged-1",
            courseId: course.id,
            type: "question",
            title: "Old question",
            duplicateStatus: "confirmed",
            duplicateOfPostId: "canonical-1",
            canonicalTitle: "Canonical question",
            version: 2,
          },
        ]);
      if (url.endsWith("/posts/merged-1/duplicate-review"))
        return new Promise<Response>((resolve) => {
          finishReview = resolve;
        });
      return page([]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={vi.fn()}
    />,
  );
  await findDuplicateChoice();
  await user.click(duplicateChoice());
  await user.click(await screen.findByRole("button", { name: "Old question" }));
  await waitFor(() => expect(finishReview).toBeDefined());
  await user.click(duplicateChoice());
  expect(duplicateChoice().getAttribute("aria-pressed")).toBe("false");
  finishReview!(
    json({
      data: {
        ...post("merged-1", "Old question"),
        bodyMarkdown: "Secret retained text",
      },
    }),
  );
  await screen.findByText("No posts yet.");
  expect(screen.queryByText("Secret retained text")).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Merge as duplicate" }),
  ).toBeNull();
});

it("does not offer merged-post review to students", async () => {
  stubFetch(
    vi.fn(async (url: string) =>
      url.endsWith("/members/user-student")
        ? json({ data: { role: "student" } })
        : page([]),
    ),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-student"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText("No posts yet.");
  expect(screen.queryByRole("button", DUPLICATES)).toBeNull();
});

it("only offers merging while staff are viewing posts", async () => {
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/members/user-staff"))
        return json({ data: { role: "ta" } });
      if (url.endsWith("/posts/source-1"))
        return json({
          data: { ...post("source-1", "Cutoff question"), version: 1 },
        });
      return page([]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      postId="source-1"
      onNavigate={vi.fn()}
    />,
  );
  expect(
    await screen.findByRole("button", { name: "Merge as duplicate" }),
  ).toBeTruthy();
  await findDuplicateChoice();
  await user.click(duplicateChoice());
  expect(
    screen.getByRole("heading", { name: "Select a duplicate post" }),
  ).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Merge as duplicate" }),
  ).toBeNull();
  await user.click(duplicateChoice());
  expect(
    screen.getByRole("button", { name: "Merge as duplicate" }),
  ).toBeTruthy();
});

it("navigates an old merged-post route to its canonical post", async () => {
  const redirected = json({ data: post("canonical-1", "Canonical question") });
  Object.defineProperties(redirected, {
    redirected: { value: true },
    url: { value: "https://app.example.edu/api/v1/posts/canonical-1" },
  });
  stubFetch(
    vi.fn(async (url: string) =>
      url.endsWith("/posts/merged-1") ? redirected : page([]),
    ),
  );
  const onNavigate = vi.fn();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      postId="merged-1"
      onNavigate={onNavigate}
    />,
  );
  await waitFor(() =>
    expect(onNavigate).toHaveBeenCalledWith(
      "/courses/course-1/posts/canonical-1",
    ),
  );
  expect(screen.queryByText("Old merged body")).toBeNull();
});

it("lets staff find a canonical post and confirm a merge from post detail", async () => {
  const source = { ...post("source-1", "Old cutoff question"), version: 1 };
  const target = { ...post("target-1", "Course cutoff guide"), version: 1 };
  const unaffected = post("unaffected-1", "Unaffected post");
  const calls: { url: string; init?: RequestInit }[] = [];
  let isMerged = false;
  stubFetch(
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/members/user-staff"))
        return json({ data: { role: "ta" } });
      if (url.endsWith("/posts/source-1") && init?.method === "PATCH") {
        isMerged = true;
        return json({
          data: {
            id: "source-1",
            courseId: course.id,
            duplicateStatus: "confirmed",
            duplicateOfPostId: "target-1",
            version: 2,
          },
        });
      }
      if (url.endsWith("/posts/source-1")) return json({ data: source });
      if (url.includes("duplicateStatus=confirmed"))
        return page(
          isMerged
            ? [
                {
                  id: "merged-existing",
                  courseId: course.id,
                  type: "question",
                  title: "Earlier duplicate",
                  duplicateStatus: "confirmed",
                  duplicateOfPostId: target.id,
                  canonicalTitle: target.title,
                  version: 1,
                },
                {
                  id: source.id,
                  courseId: course.id,
                  type: source.type,
                  title: source.title,
                  duplicateStatus: "confirmed",
                  duplicateOfPostId: target.id,
                  canonicalTitle: target.title,
                  version: 2,
                },
              ]
            : [
                {
                  id: "merged-existing",
                  courseId: course.id,
                  type: "question",
                  title: "Earlier duplicate",
                  duplicateStatus: "confirmed",
                  duplicateOfPostId: target.id,
                  canonicalTitle: target.title,
                  version: 1,
                },
              ],
        );
      if (url.includes("q=cutoff")) return page([source, target]);
      return page(
        isMerged ? [unaffected, target] : [source, unaffected, target],
      );
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      postId="source-1"
      onNavigate={vi.fn()}
    />,
  );
  const listings = screen.getByRole("region", { name: "Post listings" });
  await within(listings).findByText("Old cutoff question");
  expect(
    within(listings)
      .getAllByRole("link")
      .map(
        (link) =>
          link.textContent?.match(
            /Old cutoff question|Unaffected post|Course cutoff guide/,
          )?.[0],
      ),
  ).toEqual(["Old cutoff question", "Unaffected post", "Course cutoff guide"]);
  await user.click(
    await screen.findByRole("button", { name: "Merge as duplicate" }),
  );
  await user.type(
    screen.getByRole("searchbox", { name: "Find canonical post" }),
    "cutoff",
  );
  const candidateLink = await screen.findByRole("link", {
    name: "Course cutoff guide",
  });
  expect(candidateLink.getAttribute("href")).toBe(
    "/courses/course-1/posts/target-1",
  );
  expect(candidateLink.getAttribute("target")).toBe("_blank");
  expect(candidateLink.getAttribute("rel")).toBe("noopener noreferrer");
  await user.click(candidateLink);
  expect(screen.getByText("Merge into Course cutoff guide")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Confirm merge" }));
  await waitFor(() =>
    expect(
      calls.some(
        ({ url, init }) =>
          url.endsWith("/posts/source-1") &&
          init?.method === "PATCH" &&
          init.headers &&
          "If-Match" in init.headers &&
          init.headers["If-Match"] === '"v1"' &&
          init.body ===
            JSON.stringify({
              duplicateStatus: "confirmed",
              duplicateOfPostId: "target-1",
            }),
      ),
    ).toBe(true),
  );
  await waitFor(() =>
    expect(within(listings).queryByText("Old cutoff question")).toBeNull(),
  );
  expect(
    within(listings)
      .getAllByRole("link")
      .map(
        (link) =>
          link.textContent?.match(/Unaffected post|Course cutoff guide/)?.[0],
      ),
  ).toEqual(["Unaffected post", "Course cutoff guide"]);
  await user.click(await findDuplicateChoice());
  expect(
    await within(listings).findByRole("button", {
      name: "Old cutoff question",
    }),
  ).toBeTruthy();
  expect(
    within(listings)
      .getAllByRole("button", {
        name: /Earlier duplicate|Old cutoff question/,
      })
      .map((button) => button.getAttribute("aria-label")),
  ).toEqual(["Earlier duplicate", "Old cutoff question"]);
});

it("guards merge before discarding an unsaved edit or sending its mutation", async () => {
  const source = { ...post("source-1", "Source post"), version: 1 };
  const target = { ...post("target-1", "Canonical post"), version: 1 };
  const writes: RequestInit[] = [];
  stubFetch(
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/members/staff")) return json({ data: { role: "ta" } });
      if (url.endsWith("/posts/source-1") && init?.method === "PATCH") {
        writes.push(init);
        if (writes.length === 1)
          return json(
            { error: { code: "service_unavailable", message: "Merge failed" } },
            503,
          );
        return json({ data: { ...source, duplicateStatus: "confirmed" } });
      }
      if (url.endsWith("/posts/source-1")) return json({ data: source });
      if (url.includes("q=canonical")) return page([target]);
      return page([source, target]);
    }),
  );
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const onNavigate = vi.fn();
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="staff"
      postId="source-1"
      onNavigate={onNavigate}
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Edit post" }));
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    " draft",
  );
  await user.upload(
    screen.getByLabelText("Add files"),
    new File(["notes"], "notes.txt", { type: "text/plain" }),
  );
  await user.click(screen.getByRole("button", { name: "Merge as duplicate" }));
  await user.type(
    screen.getByRole("searchbox", { name: "Find canonical post" }),
    "canonical",
  );
  await user.click(await screen.findByRole("link", { name: "Canonical post" }));
  await user.click(screen.getByRole("button", { name: "Confirm merge" }));
  expect(confirm).toHaveBeenCalledWith("Discard your unsaved post edits?");
  expect(writes).toHaveLength(0);
  expect(onNavigate).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox", { name: "Post title" })).toHaveProperty(
    "value",
    "Source post draft",
  );
  expect(screen.getByText("notes.txt")).toBeTruthy();
  confirm.mockReturnValue(true);
  await user.click(screen.getByRole("button", { name: "Confirm merge" }));
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(await screen.findByText("Merge failed")).toBeTruthy();
  expect(screen.getByRole("textbox", { name: "Post title" })).toHaveProperty(
    "value",
    "Source post draft",
  );
  expect(screen.getByText("notes.txt")).toBeTruthy();
  expect(onNavigate).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Confirm merge" }));
  await waitFor(() => expect(writes).toHaveLength(2));
  expect(onNavigate).toHaveBeenCalledWith("/courses/course-1/posts/target-1");
});

it("blocks opening Edit while a merge request is pending", async () => {
  const source = { ...post("source-1", "Source post"), version: 1 };
  const target = { ...post("target-1", "Canonical post"), version: 1 };
  let finishMerge!: (response: Response) => void;
  const mergeResponse = new Promise<Response>((resolve) => {
    finishMerge = resolve;
  });
  const onNavigate = vi.fn();
  stubFetch(
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/members/staff")) return json({ data: { role: "ta" } });
      if (url.endsWith("/posts/source-1") && init?.method === "PATCH")
        return mergeResponse;
      if (url.endsWith("/posts/source-1")) return json({ data: source });
      if (url.includes("q=canonical")) return page([target]);
      return page([source, target]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="staff"
      postId="source-1"
      onNavigate={onNavigate}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: "Merge as duplicate" }),
  );
  await user.type(
    screen.getByRole("searchbox", { name: "Find canonical post" }),
    "canonical",
  );
  await user.click(await screen.findByRole("link", { name: "Canonical post" }));
  await user.click(screen.getByRole("button", { name: "Confirm merge" }));
  expect(screen.getByRole("button", { name: "Edit post" })).toHaveProperty(
    "disabled",
    true,
  );
  await user.click(screen.getByRole("button", { name: "Edit post" }));
  expect(screen.queryByRole("textbox", { name: "Post title" })).toBeNull();
  await act(async () =>
    finishMerge(json({ data: { ...source, duplicateStatus: "confirmed" } })),
  );
  expect(onNavigate).toHaveBeenCalledWith("/courses/course-1/posts/target-1");
});

it("does not start a merge while an edit Save is pending", async () => {
  const source = { ...post("source-1", "Source post"), version: 1 };
  const target = { ...post("target-1", "Canonical post"), version: 1 };
  let finishSave!: (response: Response) => void;
  const saveResponse = new Promise<Response>((resolve) => {
    finishSave = resolve;
  });
  const writes: unknown[] = [];
  stubFetch(
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/members/staff")) return json({ data: { role: "ta" } });
      if (url.endsWith("/posts/source-1") && init?.method === "PATCH") {
        const input = JSON.parse(init.body as string);
        if (input.duplicateStatus) {
          writes.push(input);
          return json({ data: source });
        }
        return saveResponse;
      }
      if (url.endsWith("/posts/source-1")) return json({ data: source });
      if (url.includes("q=canonical")) return page([target]);
      return page([source, target]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="staff"
      postId="source-1"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Edit post" }));
  await user.click(screen.getByRole("button", { name: "Merge as duplicate" }));
  await user.type(
    screen.getByRole("searchbox", { name: "Find canonical post" }),
    "canonical",
  );
  await user.click(await screen.findByRole("link", { name: "Canonical post" }));
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    " draft",
  );
  await user.click(screen.getByRole("button", { name: "Save post" }));
  await user.click(screen.getByRole("button", { name: "Confirm merge" }));
  expect(writes).toHaveLength(0);
  expect(screen.getByRole("textbox", { name: "Post title" })).toHaveProperty(
    "value",
    "Source post draft",
  );
  await act(async () =>
    finishSave(
      json({ data: { ...source, title: "Source post draft", version: 2 } }),
    ),
  );
});

it("keeps search syntax accessible without showing explanatory copy", async () => {
  stubFetch(
    vi.fn(async (url: string) =>
      url.endsWith("/courses/course-1") ? json({ data: course }) : page([]),
    ),
  );
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
  );
  await screen.findByRole("searchbox", { name: "Search posts" });
  expect(screen.queryByText("Questions and notes from your course")).toBeNull();
  const searchbox = screen.getByRole("searchbox", { name: "Search posts" });
  const description = document.getElementById(
    searchbox.getAttribute("aria-describedby") ?? "",
  );
  expect(description?.textContent).toBe(
    'Search words, "quoted phrases", OR, or -excluded terms.',
  );
  expect(description?.classList.contains("visually-hidden")).toBe(true);
});

it("searches live after 300 ms, preserves syntax, and removes the Search button", async () => {
  const calls: string[] = [];
  stubFetch(
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.includes("/posts?"))
        return page([
          post("p2", "Cutoffs for the course"),
          post("p1", "Other cutoff"),
        ]);
      return page([post("p1", "Other cutoff")]);
    }),
  );
  const replaceQuery = vi.fn();
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      query={undefined}
      postId={undefined}
      onNavigate={vi.fn()}
      onQueryChange={replaceQuery}
    />,
  );
  await screen.findByText("Other cutoff");
  expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
  await user.type(
    screen.getByRole("searchbox", { name: "Search posts" }),
    " A cutoff ",
  );
  expect(replaceQuery).not.toHaveBeenCalled();
  await waitFor(() => expect(replaceQuery).toHaveBeenCalledWith("A cutoff"));
  expect(calls.some((url) => url.includes("q=A+cutoff&sort=relevance"))).toBe(
    false,
  );
});

it("clears a live search immediately and retains the unfiltered feed", async () => {
  const replaceQuery = vi.fn();
  stubFetch(
    vi.fn(async (url: string) =>
      url.endsWith("/courses/course-1")
        ? json({ data: course })
        : page([post("p1", "Matched")]),
    ),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      query="cutoff"
      onNavigate={vi.fn()}
      onQueryChange={replaceQuery}
    />,
  );
  await screen.findByText("Matched");
  await user.clear(screen.getByRole("searchbox", { name: "Search posts" }));
  expect(replaceQuery).toHaveBeenCalledWith("");
});

it("does not replace newer typing with an earlier debounced URL update", async () => {
  const replaceQuery = vi.fn();
  stubFetch(
    vi.fn(async (url: string) =>
      url.endsWith("/courses/course-1") ? json({ data: course }) : page([]),
    ),
  );
  const view = renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      onNavigate={vi.fn()}
      onQueryChange={replaceQuery}
    />,
  );
  const search = screen.getByRole("searchbox", { name: "Search posts" });
  fireEvent.change(search, { target: { value: "cutoff" } });
  await waitFor(() => expect(replaceQuery).toHaveBeenCalledWith("cutoff"));
  fireEvent.change(search, { target: { value: "cutoffs" } });
  view.rerender(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      query="cutoff"
      onNavigate={vi.fn()}
      onQueryChange={replaceQuery}
    />,
  );
  expect(search).toHaveProperty("value", "cutoffs");
});

it("does not replace new typing after a clear with the delayed empty URL query", async () => {
  const replaceQuery = vi.fn();
  stubFetch(
    vi.fn(async (url: string) =>
      url.endsWith("/courses/course-1") ? json({ data: course }) : page([]),
    ),
  );
  const view = renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      query="old"
      onNavigate={vi.fn()}
      onQueryChange={replaceQuery}
    />,
  );
  const search = screen.getByRole("searchbox", { name: "Search posts" });
  fireEvent.change(search, { target: { value: "" } });
  expect(replaceQuery).toHaveBeenCalledWith("");
  fireEvent.change(search, { target: { value: "new" } });
  view.rerender(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      onNavigate={vi.fn()}
      onQueryChange={replaceQuery}
    />,
  );
  expect(search).toHaveProperty("value", "new");
});

it("bounds the live query to 500 characters", async () => {
  const replaceQuery = vi.fn();
  stubFetch(
    vi.fn(async (url: string) =>
      url.endsWith("/courses/course-1") ? json({ data: course }) : page([]),
    ),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      onNavigate={vi.fn()}
      onQueryChange={replaceQuery}
    />,
  );
  await screen.findByRole("searchbox", { name: "Search posts" });
  fireEvent.change(screen.getByRole("searchbox", { name: "Search posts" }), {
    target: { value: "x".repeat(501) },
  });
  expect(
    (
      screen.getByRole("searchbox", {
        name: "Search posts",
      }) as HTMLInputElement
    ).value.length,
  ).toBeLessThanOrEqual(500);
  await waitFor(() => expect(replaceQuery).toHaveBeenCalled());
  expect(replaceQuery.mock.lastCall?.[0].length).toBe(500);
});

it("retains first-page cards and retries the same cursor without duplicates", async () => {
  let next = 0;
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.includes("cursor=next"))
        return ++next === 1
          ? json({ error: { message: "Later unavailable" } }, 503)
          : page([post("p1", "First"), post("p2", "Second")]);
      return page([post("p1", "First")], "next");
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
  );
  await screen.findByText("First");
  await user.click(screen.getByRole("button", { name: "Load more posts" }));
  await screen.findByText("Later unavailable");
  await user.click(screen.getByRole("button", { name: "Retry loading posts" }));
  await screen.findByText("Second");
  expect(screen.getAllByText("First")).toHaveLength(1);
});

it("restarts a stale semantic page from the first lexical page with search filters", async () => {
  let filteredFirstPages = 0;
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/courses/course-1")) return json({ data: course });
    const params = new URL(url, "https://example.edu").searchParams;
    if (params.get("type") !== "question") return page([]);
    if (params.get("cursor"))
      return json(
        {
          error: { code: "search_restart_required", message: "Restart search" },
        },
        409,
      );
    filteredFirstPages++;
    return filteredFirstPages === 1
      ? page([post("semantic", "Semantic first")], "semantic-next")
      : page([post("lexical", "Lexical first")]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      query="spectrometer"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(filterChoice("Show", "question"));
  await screen.findByText("Semantic first");
  await user.click(screen.getByRole("button", { name: "Load more posts" }));
  await screen.findByText("Lexical first");
  expect(screen.queryByText("Semantic first")).toBeNull();
  const filtered = feedRequests(fetchMock).filter(
    (request) => request.searchParams.get("type") === "question",
  );
  expect(filtered.map((request) => request.searchParams.get("cursor"))).toEqual(
    [null, "semantic-next", null],
  );
  expect(
    filtered.every(
      (request) =>
        request.searchParams.get("q") === "spectrometer" &&
        request.searchParams.get("sort") === "relevance",
    ),
  ).toBe(true);
});

it("discards an old cursor response when a new live query begins", async () => {
  let releaseOld!: (response: Response) => void;
  const oldPage = new Promise<Response>((resolve) => {
    releaseOld = resolve;
  });
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.includes("cursor=old-cursor")) return oldPage;
      if (url.includes("q=new")) return page([post("new", "New result")]);
      return page([post("old", "Old result")], "old-cursor");
    }),
  );
  const user = userEvent.setup();
  const view = renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      query="old"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText("Old result");
  await user.click(screen.getByRole("button", { name: "Load more posts" }));
  view.rerender(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      query="new"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText("New result");
  releaseOld(page([post("late", "Late old result")]));
  await waitFor(() => expect(screen.queryByText("Late old result")).toBeNull());
  expect(
    screen.queryByRole("button", { name: "Loading more posts…" }),
  ).toBeNull();
  expect(screen.queryByRole("button", { name: "Load more posts" })).toBeNull();
});

it("offers retry after an initial feed error", async () => {
  let attempts = 0;
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.endsWith("/post-folders")) return json({ data: [] });
      return ++attempts === 1
        ? json({ error: { message: "Feed unavailable" } }, 503)
        : page([post("p1", "Recovered")]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
  );
  await screen.findByText("Feed unavailable");
  await user.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("Recovered");
});

it("opens the composer in the detail panel and restores the selected post when closed empty", async () => {
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.endsWith("/posts/p1"))
        return json({ data: post("p1", "Selected question") });
      return page([post("p1", "Selected question")]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  const detail = screen.getByRole("region", { name: "Post detail" });
  await screen.findByRole("heading", { name: "Selected question" });
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  expect(
    detail.contains(screen.getByRole("textbox", { name: "Post title" })),
  ).toBe(true);
  expect(
    screen.queryByRole("heading", { name: "Selected question" }),
  ).toBeNull();
  await user.click(screen.getByRole("button", { name: "Close composer" }));
  expect(
    screen.getByRole("heading", { name: "Selected question" }),
  ).toBeTruthy();
});

it("saves the latest draft before navigating to another post", async () => {
  stubFetch(
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/courses/course-1") && !init?.method)
        return json({ data: course });
      if (url.endsWith("/post-drafts") && init?.method === "POST")
        return new Response(
          JSON.stringify({
            data: {
              id: "draft-navigation",
              courseId: course.id,
              content: JSON.parse(String(init.body)).content,
              createdAt: "2026-01-01",
              updatedAt: "2026-01-01",
              version: 1,
            },
          }),
          {
            status: 201,
            headers: { "Content-Type": "application/json", ETag: '"v1"' },
          },
        );
      if (url.endsWith("/post-drafts")) return json({ data: [] });
      return page([post("p1", "First question")]);
    }),
  );
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const navigate = vi.fn();
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={navigate} />,
  );
  await screen.findByText("First question");
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.type(screen.getByRole("textbox", { name: "Post title" }), "Draft");
  await user.click(screen.getByRole("link", { name: /First question/ }));
  expect(confirm).not.toHaveBeenCalled();
  expect(navigate).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox", { name: "Post title" })).toHaveProperty(
    "value",
    "Draft",
  );
  await screen.findByText("Draft saved.");
  await user.click(screen.getByRole("link", { name: /First question/ }));
  expect(navigate).toHaveBeenCalledWith("/courses/course-1/posts/p1");
  expect(screen.queryByRole("textbox", { name: "Post title" })).toBeNull();
  expect(confirm).not.toHaveBeenCalled();
});

it("shows a mobile Back to posts action that waits for draft autosave", async () => {
  stubFetch(
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/courses/course-1") && !init?.method)
        return json({ data: course });
      if (url.endsWith("/post-drafts") && init?.method === "POST")
        return new Response(
          JSON.stringify({
            data: {
              id: "draft-back",
              courseId: course.id,
              content: JSON.parse(String(init.body)).content,
              createdAt: "2026-01-01",
              updatedAt: "2026-01-01",
              version: 1,
            },
          }),
          {
            status: 201,
            headers: { "Content-Type": "application/json", ETag: '"v1"' },
          },
        );
      if (url.endsWith("/post-drafts")) return json({ data: [] });
      return page([]);
    }),
  );
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
  );
  await screen.findByRole("button", { name: /^(?:Create post|New post)$/ });
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  expect(
    document
      .querySelector(".discussion-columns")
      ?.classList.contains("has-selection"),
  ).toBe(true);
  await user.type(
    screen.getByRole("textbox", { name: "Post body" }),
    "Draft body",
  );
  await user.click(screen.getByRole("button", { name: /Back to posts/ }));
  expect(confirm).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox", { name: "Post body" }).textContent).toBe(
    "Draft body",
  );
  await screen.findByText("Draft saved.");
  await user.click(screen.getByRole("button", { name: /Back to posts/ }));
  expect(screen.queryByRole("textbox", { name: "Post body" })).toBeNull();
});

it("keeps a failed creation draft and navigates to the returned post after retry", async () => {
  let creates = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/courses/course-1") && init?.method !== "POST")
      return json({ data: course });
    if (init?.method === "POST")
      return ++creates === 1
        ? json({ error: { message: "Try again" } }, 503)
        : json({ data: post("new-post", "My question") }, 201);
    return page([]);
  });
  stubFetch(fetchMock);
  const navigate = vi.fn();
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={navigate} />,
  );
  await screen.findByRole("button", { name: /^(?:Create post|New post)$/ });
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "My question",
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post body" }),
    "Please explain it",
  );
  await user.keyboard(" ");
  await user.click(screen.getByRole("button", { name: "Inline math" }));
  await user.keyboard("x^2");
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  await screen.findByText("Try again");
  expect(
    (screen.getByRole("textbox", { name: "Post title" }) as HTMLInputElement)
      .value,
  ).toBe("My question");
  expect(screen.getByRole("textbox", { name: "Post body" }).textContent).toBe(
    "Please explain it $x^2$",
  );
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith("/courses/course-1/posts/new-post"),
  );
  const posts = fetchMock.mock.calls.filter(
    ([, init]) => init?.method === "POST",
  );
  expect(JSON.parse(posts[0]?.[1]?.body as string).bodyMarkdown).toBe(
    "Please explain it $x^2$",
  );
  expect(posts[0]?.[1]?.headers).toMatchObject({
    "X-CSRF-Token": "csrf",
    "Idempotency-Key": expect.any(String),
  });
  expect(posts[0]?.[1]?.headers).toEqual(posts[1]?.[1]?.headers);
});

it("prevents a second create while the first request is pending", async () => {
  let complete!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    complete = resolve;
  });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/courses/course-1") && init?.method !== "POST")
      return json({ data: course });
    if (init?.method === "POST") return pending;
    return page([]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
  );
  await screen.findByRole("button", { name: /^(?:Create post|New post)$/ });
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "Waiting",
  );
  await user.type(screen.getByRole("textbox", { name: "Post body" }), "Body");
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  expect(
    (screen.getByRole("button", { name: "Publishing…" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(1);
  complete(json({ data: post("p1", "Waiting") }, 201));
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Publishing…" })).toBeNull(),
  );
});

it("uses submitted search text and server relevance order without parsing syntax", async () => {
  const urls: string[] = [];
  stubFetch(
    vi.fn(async (url: string) => {
      urls.push(url);
      return url.endsWith("/courses/course-1")
        ? json({ data: course })
        : page([post("p2", "Second result"), post("p1", "First result")]);
    }),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      query={'"office hours" OR cutoff -friday'}
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText("Second result");
  const cards = screen
    .getAllByRole("link")
    .filter((link) => link.className.includes("post-card"));
  expect(cards.map((card) => card.textContent)).toEqual([
    expect.stringContaining("Second result"),
    expect.stringContaining("First result"),
  ]);
  expect(
    new URL(
      urls.find((url) => url.includes("/posts?"))!,
      "https://example.edu",
    ).searchParams.get("q"),
  ).toBe('"office hours" OR cutoff -friday');
  expect(urls.some((url) => url.includes("sort=relevance"))).toBe(true);
});

it("renders Markdown and LaTeX in feed cards without nested links", async () => {
  stubFetch(
    vi.fn(async (url: string) =>
      url.endsWith("/courses/course-1")
        ? json({ data: course })
        : page([
            {
              ...post("p1", "Formatted question"),
              bodyMarkdown:
                "**cutoff** is $x^2$; see [notes](https://example.edu/notes) and ![diagram](https://example.edu/diagram.png)",
            },
          ]),
    ),
  );
  const onNavigate = vi.fn();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      onNavigate={onNavigate}
    />,
  );
  const card = await screen.findByRole("link", { name: /Formatted question/ });
  expect(card.querySelector(".post-card-preview strong")?.textContent).toBe(
    "cutoff",
  );
  expect(card.querySelector(".post-card-preview .katex")).toBeTruthy();
  expect(card.querySelector(".post-card-preview")?.textContent).toContain(
    "notes",
  );
  expect(card.querySelector(".post-card-preview a")).toBeNull();
  expect(card.querySelector(".post-card-preview img")).toBeNull();
  expect(card.querySelector(".post-card-preview")?.textContent).toContain(
    "diagram",
  );
  await userEvent.setup().click(card);
  expect(onNavigate).toHaveBeenCalledWith("/courses/course-1/posts/p1");
});

it("renders Markdown and LaTeX in related questions without nested links", async () => {
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.includes("type=question"))
        return page([
          {
            ...post("p1", "Related formula"),
            bodyMarkdown:
              "**cutoff** is $x^2$; see [notes](https://example.edu/notes) and ![diagram](https://example.edu/diagram.png)",
          },
        ]);
      return page([]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "Formula cutoff",
  );
  const card = await screen.findByRole("link", { name: /Related formula/ });
  expect(card.querySelector(".post-card-preview strong")?.textContent).toBe(
    "cutoff",
  );
  expect(card.querySelector(".post-card-preview .katex")).toBeTruthy();
  expect(card.querySelector(".post-card-preview a")).toBeNull();
  expect(card.querySelector(".post-card-preview img")).toBeNull();
});

it("shows a direct post with viewer-projected author and blocks hostile Markdown HTML", async () => {
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.endsWith("/posts/p1"))
        return json({
          data: {
            ...post("p1", "Safe post"),
            bodyMarkdown:
              "<script>alert(1)</script>\n\n[bad](javascript:alert(1)) **good** and $x^2$",
          },
        });
      return page([]);
    }),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByRole("heading", { name: "Safe post" });
  expect(screen.getByText("Anonymous")).toBeTruthy();
  expect(document.querySelector("script")).toBeNull();
  expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
  expect(screen.getByText("good")).toBeTruthy();
  expect(
    screen.getByRole("region", { name: "Post detail" }).querySelector(".katex"),
  ).toBeTruthy();
});

it("bounds debounced related-question requests to ten results while title and body both contribute", async () => {
  const urls: string[] = [];
  stubFetch(
    vi.fn(async (url: string) => {
      urls.push(url);
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.includes("type=question"))
        return page(
          Array.from({ length: 12 }, (_, index) =>
            post(`p${index}`, `Related ${index}`),
          ),
        );
      return page([]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
  );
  await screen.findByRole("button", { name: /^(?:Create post|New post)$/ });
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "A cutoff for the course",
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post body" }),
    "Deadline on Friday",
  );
  await screen.findByText("Related 0", {}, { timeout: 2000 });
  expect(screen.queryByText("Related 10")).toBeNull();
  const suggestionUrl = new URL(
    urls.filter((url) => url.includes("type=question")).at(-1)!,
    "https://example.edu",
  );
  const q = suggestionUrl.searchParams.get("q")!;
  expect(q).toContain("cutoff");
  expect(q).toContain("course");
  expect(q).toContain("friday");
  expect(q.length).toBeLessThanOrEqual(500);
  const semanticQuery = suggestionUrl.searchParams.get("semanticQuery")!;
  expect(semanticQuery).toContain("A cutoff for the course");
  expect(semanticQuery).toContain("Deadline on Friday");
  expect(semanticQuery).not.toContain(" OR ");
  expect(semanticQuery.length).toBeLessThanOrEqual(500);
  expect(suggestionUrl.searchParams.get("limit")).toBe("10");
  expect(suggestionUrl.searchParams.get("sort")).toBe("relevance");
  expect(
    screen.getByRole("link", { name: /Related 0/ }).getAttribute("target"),
  ).toBe("_blank");
});

it.each([
  ["beta", "alpha beta beta beta beta", "beta OR alpha"],
  [
    "topic",
    "alpha beta gamma delta epsilon alpha",
    "topic OR gamma OR delta OR epsilon OR alpha",
  ],
])(
  "includes recent distinct body words in the request for %s",
  async (title, body, expectedQuery) => {
    const urls: string[] = [];
    stubFetch(
      vi.fn(async (url: string) => {
        urls.push(url);
        return url.endsWith("/courses/course-1")
          ? json({ data: course })
          : page([]);
      }),
    );
    const user = userEvent.setup();
    renderWithFilters(
      <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
    );
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ });
    await user.click(
      screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
    );
    await user.type(screen.getByRole("textbox", { name: "Post title" }), title);
    fireEvent.paste(screen.getByRole("textbox", { name: "Post body" }), {
      clipboardData: { getData: () => body },
    });
    await waitFor(
      () =>
        expect(
          urls
            .filter((url) => url.includes("type=question"))
            .map((url) =>
              new URL(url, "https://example.edu").searchParams.get("q"),
            )
            .at(-1),
        ).toBe(expectedQuery),
      { timeout: 2000 },
    );
  },
);

it("does not show an obsolete feed response after the submitted query changes", async () => {
  let releaseOld!: (response: Response) => void;
  const oldPage = new Promise<Response>((resolve) => {
    releaseOld = resolve;
  });
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.includes("q=old")) return oldPage;
      return page([post("new", "New result")]);
    }),
  );
  const navigate = vi.fn();
  const view = renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      query="old"
      onNavigate={navigate}
    />,
  );
  view.rerender(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      query="new"
      onNavigate={navigate}
    />,
  );
  await screen.findByText("New result");
  releaseOld(page([post("old", "Old result")]));
  await waitFor(() => expect(screen.queryByText("Old result")).toBeNull());
});

it("shows deleted and wrong-course details without previous identity or content", async () => {
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.endsWith("/posts/deleted"))
        return json({
          data: { id: "deleted", courseId: "course-1", deleted: true },
        });
      if (url.endsWith("/posts/other"))
        return json({
          data: { ...post("other", "Secret"), courseId: "other-course" },
        });
      return page([]);
    }),
  );
  const navigate = vi.fn();
  const view = renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      postId="deleted"
      onNavigate={navigate}
    />,
  );
  await screen.findByText("This post was deleted.");
  view.rerender(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      postId="other"
      onNavigate={navigate}
    />,
  );
  await screen.findByText("This post is unavailable.");
  expect(screen.queryByText("Secret")).toBeNull();
  expect(screen.queryByText("Anonymous")).toBeNull();
});

it("shows an unavailable state for a hidden post returned as 404", async () => {
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.endsWith("/posts/hidden"))
        return json(
          { error: { code: "not_found", message: "Not found" } },
          404,
        );
      return page([]);
    }),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      postId="hidden"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText("This post is unavailable.");
  expect(screen.queryByText("Anonymous")).toBeNull();
});

it("rejects blank composer fields and caps title length before creation", async () => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") throw new Error("Unexpected create request");
    return url.endsWith("/courses/course-1")
      ? json({ data: course })
      : page([]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
  );
  await screen.findByRole("button", { name: /^(?:Create post|New post)$/ });
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  expect(screen.getByRole("alert").textContent).toContain("Post title");
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "x".repeat(201),
  );
  expect(screen.getByRole("textbox", { name: "Post title" })).toHaveProperty(
    "value",
    "x".repeat(200),
  );
  expect(
    fetchMock.mock.calls.every(([, init]) => init?.method !== "POST"),
  ).toBe(true);
});

it("keeps related questions visible after pointer exit, focus departure, and Escape", async () => {
  stubFetch(
    vi.fn(async (url: string) =>
      url.endsWith("/courses/course-1")
        ? json({ data: course })
        : page([post("related-1", "Related cutoff question")]),
    ),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
  );
  await screen.findByRole("button", { name: /^(?:Create post|New post)$/ });
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "Question title",
  );
  const related = await screen.findByRole("link", {
    name: /Related cutoff question/,
  });
  const panel = screen.getByRole("heading", { name: "Related questions" })
    .parentElement!.parentElement!;
  fireEvent.mouseLeave(panel);
  expect(
    screen.getByRole("heading", { name: "Related questions" }),
  ).toBeTruthy();
  related.focus();
  fireEvent.blur(related, {
    relatedTarget: screen.getByRole("textbox", { name: "Post title" }),
  });
  expect(
    screen.getByRole("heading", { name: "Related questions" }),
  ).toBeTruthy();
  related.focus();
  await user.keyboard("{Escape}");
  expect(
    screen.getByRole("heading", { name: "Related questions" }),
  ).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Close related questions" }),
  ).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Show related questions" }),
  ).toBeNull();
});

it("rejects an overlong body before sending creation", async () => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") throw new Error("Unexpected create request");
    return url.endsWith("/courses/course-1")
      ? json({ data: course })
      : page([]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
  );
  await screen.findByRole("button", { name: /^(?:Create post|New post)$/ });
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "Question title",
  );
  fireEvent.paste(screen.getByRole("textbox", { name: "Post body" }), {
    clipboardData: { getData: () => "b".repeat(100001) },
  });
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  expect(screen.getByRole("alert").textContent).toContain("100,000 characters");
  expect(
    fetchMock.mock.calls.every(([, init]) => init?.method !== "POST"),
  ).toBe(true);
});

it("ignores an older related-question response after the draft changes", async () => {
  let releaseOld!: (response: Response) => void;
  const oldPage = new Promise<Response>((resolve) => {
    releaseOld = resolve;
  });
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/courses/course-1")) return json({ data: course });
    if (url.includes("type=question"))
      return url.includes("q=cutoff")
        ? oldPage
        : page([post("new", "New suggestion")]);
    return page([]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
  );
  await screen.findByRole("button", { name: /^(?:Create post|New post)$/ });
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "cutoff",
  );
  await waitFor(
    () =>
      expect(
        fetchMock.mock.calls.some(([url]) => url.includes("q=cutoff")),
      ).toBe(true),
    { timeout: 2000 },
  );
  await user.clear(screen.getByRole("textbox", { name: "Post title" }));
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "deadline",
  );
  await screen.findByText("New suggestion", {}, { timeout: 2000 });
  releaseOld(page([post("old", "Old suggestion")]));
  await waitFor(() => expect(screen.queryByText("Old suggestion")).toBeNull());
});

it("creates a note without requesting related questions", async () => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/courses/course-1") && init?.method !== "POST")
      return json({ data: course });
    if (init?.method === "POST")
      return json(
        { data: { ...post("note-1", "Lecture note"), type: "note" } },
        201,
      );
    return page([]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  const navigate = vi.fn();
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={navigate} />,
  );
  await screen.findByRole("button", { name: /^(?:Create post|New post)$/ });
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.selectOptions(screen.getByLabelText("Post type"), "note");
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "Lecture note",
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post body" }),
    "Summary of class",
  );
  expect(
    fetchMock.mock.calls.some(([url]) => url.includes("type=question")),
  ).toBe(false);
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith("/courses/course-1/posts/note-1"),
  );
  expect(
    JSON.parse(
      String(
        fetchMock.mock.calls.find(([, init]) => init?.method === "POST")?.[1]
          ?.body,
      ),
    ),
  ).toMatchObject({
    type: "note",
    title: "Lecture note",
    bodyMarkdown: "Summary of class",
  });
});

it("uses the whole long title and caps body-derived suggestion terms", async () => {
  const urls: string[] = [];
  stubFetch(
    vi.fn(async (url: string) => {
      urls.push(url);
      return url.endsWith("/courses/course-1")
        ? json({ data: course })
        : page([]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
  );
  await screen.findByRole("button", { name: /^(?:Create post|New post)$/ });
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const title = `alpha ${"x".repeat(184)} tail`;
  fireEvent.change(screen.getByRole("textbox", { name: "Post title" }), {
    target: { value: title },
  });
  fireEvent.paste(screen.getByRole("textbox", { name: "Post body" }), {
    clipboardData: { getData: () => `bodyterm ${"z".repeat(99990)}` },
  });
  await waitFor(
    () => expect(urls.some((url) => url.includes("type=question"))).toBe(true),
    { timeout: 2000 },
  );
  const q = new URL(
    urls.find((url) => url.includes("type=question"))!,
    "https://example.edu",
  ).searchParams.get("q")!;
  expect(q).toContain("alpha");
  expect(q).toContain("tail");
  expect(q).toContain("bodyterm");
  expect(q.length).toBeLessThanOrEqual(500);
});

const now = new Date("2026-09-28T12:00:00Z");
const timeIn = (element: Element) => element.querySelector("time");

it("shows each post's creation time beside its author in the feed and detail", async () => {
  vi.setSystemTime(now);
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.endsWith("/posts/p2"))
        return json({
          data: {
            ...post("p2", "Older"),
            createdAt: "2026-09-10T12:00:00Z",
            updatedAt: "2026-09-27T12:00:00Z",
          },
        });
      return page([
        {
          ...post("p1", "Recent"),
          author: {
            userId: "user-maya",
            displayName: "Maya Chen",
            anonymous: false,
            deleted: false,
          },
          anonymous: false,
          createdAt: "2026-09-28T09:00:00Z",
          updatedAt: "2026-09-28T11:00:00Z",
          lastActivityAt: "2026-09-28T11:00:00Z",
        },
      ]);
    }),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      postId="p2"
      onNavigate={vi.fn()}
    />,
  );
  const listings = await screen.findByRole("region", { name: "Post listings" });
  const card = (await within(listings).findByText("Recent")).closest("a")!;
  expect(within(card).getByText("Maya Chen")).toBeTruthy();
  const cardTime = timeIn(card)!;
  expect(cardTime.textContent).toBe("3 hours ago");
  expect(cardTime.getAttribute("dateTime")).toBe("2026-09-28T09:00:00Z");
  expect(cardTime.getAttribute("title")).toContain("2026");
  expect(card.textContent).not.toMatch(/edited|updated/i);

  await screen.findByRole("heading", { name: "Older" });
  const detail = screen.getByRole("region", { name: "Post detail" });
  const detailTime = timeIn(detail)!;
  expect(detailTime.textContent).toMatch(/^Sep \d+$/);
  expect(detailTime.getAttribute("dateTime")).toBe("2026-09-10T12:00:00Z");
  expect(detailTime.getAttribute("title")).toContain("2026");
  expect(detail.textContent).not.toMatch(/edited|updated/i);
});

it("shows an anonymous post's time without identifying its author", async () => {
  vi.setSystemTime(now);
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.endsWith("/posts/p1"))
        return json({
          data: {
            ...post("p1", "Hidden author"),
            createdAt: now.toISOString(),
          },
        });
      return page([]);
    }),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      userId="user-student"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByRole("heading", { name: "Hidden author" });
  const byline = screen.getByText("Anonymous");
  expect(byline.textContent).toBe("Anonymous just now");
  expect(timeIn(byline)?.getAttribute("dateTime")).toBe(now.toISOString());
});

it("shows a duplicate's time in staff review detail but not on its review card", async () => {
  vi.setSystemTime(now);
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/members/user-staff"))
        return json({ data: { role: "ta" } });
      if (url.includes("duplicateStatus=confirmed"))
        return page([
          {
            id: "merged-1",
            courseId: course.id,
            type: "question",
            title: "Old question",
            duplicateStatus: "confirmed",
            duplicateOfPostId: "canonical-1",
            canonicalTitle: "Canonical question",
            version: 2,
          },
        ]);
      if (url.endsWith("/posts/merged-1/duplicate-review"))
        return json({
          data: {
            ...post("merged-1", "Old question"),
            createdAt: "2026-09-28T10:00:00Z",
            duplicateStatus: "confirmed",
            duplicateOfPostId: "canonical-1",
            version: 2,
          },
        });
      return page([]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(await findDuplicateChoice());
  await user.click(await screen.findByRole("button", { name: "Old question" }));
  const detail = screen.getByRole("region", { name: "Post detail" });
  await waitFor(() => expect(timeIn(detail)?.textContent).toBe("2 hours ago"));
  const card = screen
    .getByRole("button", { name: "Old question" })
    .closest(".post-card")!;
  expect(timeIn(card)).toBeNull();
});

it("shows no time for a deleted post or a related-question suggestion", async () => {
  vi.setSystemTime(now);
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.endsWith("/posts/deleted"))
        return json({
          data: {
            id: "deleted",
            courseId: "course-1",
            type: "question",
            deleted: true,
            createdAt: "2026-09-28T09:00:00Z",
            updatedAt: "2026-09-28T11:00:00Z",
            version: 2,
          },
        });
      if (url.includes("type=question"))
        return page([post("related", "Related cutoff")]);
      return page([]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      postId="deleted"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText("This post was deleted.");
  const detail = screen.getByRole("region", { name: "Post detail" });
  expect(timeIn(detail)).toBeNull();
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "A cutoff question",
  );
  const suggestion = await screen.findByRole(
    "link",
    { name: /Related cutoff/ },
    { timeout: 2000 },
  );
  expect(timeIn(suggestion)).toBeNull();
});

it("makes the post detail a focusable region beside the post listings and marks only the selected row", async () => {
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.endsWith("/posts/p2"))
        return json({ data: post("p2", "Second") });
      return page([post("p1", "First"), post("p2", "Second")]);
    }),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      postId="p2"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByRole("heading", { name: "Second" });
  const detail = screen.getByRole("region", { name: "Post detail" });
  expect(detail.getAttribute("tabindex")).toBe("0");
  const listings = screen.getByRole("region", { name: "Post listings" });
  expect(listings.getAttribute("tabindex")).toBe("0");
  const current = within(listings)
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page");
  expect(current).toHaveLength(1);
  expect(current[0]!.textContent).toContain("Second");
});

it("shows shared answer areas for questions and hides them for notes and tombstones", async () => {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/courses/course-1")) return json({ data: course });
    if (url.endsWith("/members/user-student"))
      return json({ data: { role: "student" } });
    if (url.endsWith("/posts/q1")) return json({ data: post("q1", "Ask") });
    if (url.endsWith("/posts/n1"))
      return json({ data: { ...post("n1", "Notice"), type: "note" } });
    if (url.endsWith("/posts/d1"))
      return json({
        data: {
          id: "d1",
          courseId: "course-1",
          type: "question",
          deleted: true,
        },
      });
    if (url.endsWith("/answers")) return json({ data: [] });
    if (url.endsWith("/followups"))
      return json({ data: [], meta: { total: 0, nextCursor: null } });
    return page([]);
  });
  stubFetch(fetchMock);
  const view = renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-student"
      postId="q1"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByRole("heading", { name: "Ask" });
  const detail = screen.getByRole("region", { name: "Post detail" });
  expect(
    within(detail).getByText(
      "A useful explanation about cutoffs and deadlines.",
    ),
  ).toBeTruthy();
  expect(
    await within(detail).findByRole("region", { name: "Students' answer" }),
  ).toBeTruthy();
  expect(
    within(detail).getByRole("region", { name: "Instructors' answer" }),
  ).toBeTruthy();
  expect(
    fetchMock.mock.calls.some(([url]) => String(url).endsWith("/answers")),
  ).toBe(true);
  for (const [postId, ready] of [
    ["n1", () => screen.findByRole("heading", { name: "Notice" })],
    ["d1", () => screen.findByText("This post was deleted.")],
  ] as const) {
    view.rerender(
      <Discussion
        courseId={course.id}
        course={course}
        csrfToken="csrf"
        userId="user-student"
        postId={postId}
        onNavigate={vi.fn()}
      />,
    );
    await ready();
    expect(
      screen.queryByRole("region", { name: "Students' answer" }),
    ).toBeNull();
    // Notes keep followup discussions, as on Piazza; tombstones show none.
    if (postId === "n1")
      expect(
        await screen.findByRole("heading", { name: /Followup Discussions/ }),
      ).toBeTruthy();
    else
      expect(
        screen.queryByRole("heading", { name: /Followup Discussions/ }),
      ).toBeNull();
  }
});

function feedRequests(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls
    .map(([url]) => new URL(String(url), "https://example.edu"))
    .filter((url) => url.pathname === "/api/v1/courses/course-1/posts");
}

it("maps every Show option to its exact feed request parameters", async () => {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/courses/course-1")) return json({ data: course });
    if (url.endsWith("/members/user-me"))
      return json({ data: { role: "student" } });
    return page([]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      userId="user-me"
      onNavigate={vi.fn()}
    />,
  );
  const cases = [
    ["all", {}],
    ["mine", { authorId: "user-me" }],
    ["instructors", { authorRole: "instructor" }],
    ["tas", { authorRole: "ta" }],
    ["question", { type: "question" }],
    ["note", { type: "note" }],
    ["all", {}],
  ] as const;
  for (const [key, expected] of cases) {
    if (chosenFilter("Show") !== key)
      await user.click(filterChoice("Show", key));
    await waitFor(() =>
      expect(
        Object.fromEntries(feedRequests(fetchMock).at(-1)?.searchParams ?? []),
      ).toEqual(expected),
    );
    expect(chosenFilter("Show")).toBe(key);
  }
});

it("filters the feed from the sidebar and keeps the filter when loading more", async () => {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/courses/course-1")) return json({ data: course });
    if (url.endsWith("/members/user-me"))
      return json({ data: { role: "student" } });
    const params = new URL(url, "https://example.edu").searchParams;
    if (params.get("cursor")) return page([post("p9", "Later question")]);
    return page(
      [post(`p-${params.toString() || "all"}`, `Feed ${params}`)],
      "next",
    );
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      userId="user-me"
      onNavigate={vi.fn()}
    />,
  );
  const sidebar = await screen.findByRole("complementary", {
    name: "Filter choices",
  });
  expect(within(sidebar).getByRole("group", { name: "Show" })).toBeTruthy();
  expect(choiceLabels("Show")).toEqual([
    "All posts",
    "My posts",
    "Instructor posts",
    "TA posts",
    "Announcements",
    "Private",
    "Questions",
    "Notes",
    "Polls",
  ]);
  expect(chosenFilter("Show")).toBe("all");
  await screen.findByText("Feed");
  expect(feedRequests(fetchMock).at(-1)!.search).toBe("");

  await user.click(filterChoice("Show", "question"));
  await screen.findByText("Feed type=question");
  expect(chosenFilter("Show")).toBe("question");
  await user.click(filterChoice("Show", "note"));
  await screen.findByText("Feed type=note");
  expect(screen.queryByText("Feed type=question")).toBeNull();
  await user.click(filterChoice("Show", "mine"));
  await screen.findByText("Feed authorId=user-me");
  await user.click(filterChoice("Show", "instructors"));
  await screen.findByText("Feed authorRole=instructor");
  await user.click(filterChoice("Show", "tas"));
  await screen.findByText("Feed authorRole=ta");
  await user.click(filterChoice("Show", "question"));
  await screen.findByText("Feed type=question");
  await user.click(screen.getByRole("button", { name: "Load more posts" }));
  await screen.findByText("Later question");
  const more = feedRequests(fetchMock).at(-1)!.searchParams;
  expect(more.get("cursor")).toBe("next");
  expect(more.get("type")).toBe("question");
  await user.click(filterChoice("Show", "all"));
  await screen.findByText("Feed");
  expect(chosenFilter("Show")).toBe("all");
});

it("retains a type filter on pagination and resets the cursor when Show changes", async () => {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/courses/course-1")) return json({ data: course });
    const params = new URL(url, "https://example.edu").searchParams;
    if (params.get("cursor")) return page([post("p2", "Second question")]);
    return page([post("p1", "First question")], "next");
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
  );
  await screen.findByText("First question");
  await user.click(filterChoice("Show", "question"));
  await waitFor(() =>
    expect(
      Object.fromEntries(feedRequests(fetchMock).at(-1)!.searchParams),
    ).toEqual({
      type: "question",
    }),
  );
  await user.click(screen.getByRole("button", { name: "Load more posts" }));
  await screen.findByText("Second question");
  expect(
    Object.fromEntries(feedRequests(fetchMock).at(-1)!.searchParams),
  ).toEqual({
    type: "question",
    cursor: "next",
  });
  await user.click(filterChoice("Show", "note"));
  await waitFor(() =>
    expect(
      Object.fromEntries(feedRequests(fetchMock).at(-1)!.searchParams),
    ).toEqual({
      type: "note",
    }),
  );
  expect(screen.queryByText("Second question")).toBeNull();
});

it("sorts the feed and offers best match only while searching", async () => {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/courses/course-1")) return json({ data: course });
    return page([]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  const view = renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
  );
  expect(choiceLabels("Show")).not.toContain("My posts");
  expect(chosenFilter("Sort by")).toBe("recent_activity");
  expect(filterChoices("Sort by").map((input) => input.value)).toEqual([
    "recent_activity",
    "newest",
    "oldest",
  ]);
  await user.click(filterChoice("Sort by", "oldest"));
  await waitFor(() =>
    expect(feedRequests(fetchMock).at(-1)!.searchParams.get("sort")).toBe(
      "oldest",
    ),
  );
  await user.click(filterChoice("Sort by", "newest"));
  await waitFor(() =>
    expect(feedRequests(fetchMock).at(-1)!.searchParams.get("sort")).toBe(
      "newest",
    ),
  );

  await user.click(filterChoice("Sort by", "recent_activity"));
  view.rerender(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      query="cutoff"
      onNavigate={vi.fn()}
    />,
  );
  await waitFor(() =>
    expect(feedRequests(fetchMock).at(-1)!.searchParams.get("q")).toBe(
      "cutoff",
    ),
  );
  await waitFor(() => expect(chosenFilter("Sort by")).toBe("relevance"));
  expect(choiceLabels("Sort by")).toEqual([
    "Best match",
    "Last updated",
    "Newest",
    "Oldest",
  ]);
  expect(feedRequests(fetchMock).at(-1)!.searchParams.get("sort")).toBe(
    "relevance",
  );
  await user.click(filterChoice("Sort by", "newest"));
  await waitFor(() => {
    const params = feedRequests(fetchMock).at(-1)!.searchParams;
    expect(params.get("q")).toBe("cutoff");
    expect(params.get("sort")).toBe("newest");
  });
});

it("keeps the newest selected sort and cursor when an older sort request finishes late", async () => {
  let releaseNewest!: (response: Response) => void;
  const newestPage = new Promise<Response>((resolve) => {
    releaseNewest = resolve;
  });
  const fetchMock = vi.fn(async (url: string) => {
    const params = new URL(url, "https://example.edu").searchParams;
    if (params.get("sort") === "newest") return newestPage;
    if (params.get("sort") === "oldest")
      return params.get("cursor") === "oldest-next"
        ? page([post("old-3", "Third oldest")])
        : page(
            [post("old-1", "First oldest"), post("old-2", "Second oldest")],
            "oldest-next",
          );
    return page([post("baseline", "Baseline")]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  const listings = screen.getByRole("region", { name: "Post listings" });
  await within(listings).findByText("Baseline");
  await user.click(filterChoice("Sort by", "newest"));
  await waitFor(() =>
    expect(
      feedRequests(fetchMock).some(
        (request) => request.searchParams.get("sort") === "newest",
      ),
    ).toBe(true),
  );
  await user.click(filterChoice("Sort by", "oldest"));
  await within(listings).findByText("Second oldest");
  await act(async () => {
    releaseNewest(page([post("late", "Late newest")], "newest-next"));
  });
  const titles = () =>
    within(listings)
      .getAllByRole("link")
      .map((link) => link.textContent ?? "");
  expect(
    titles().map((title) => title.match(/First oldest|Second oldest/)?.[0]),
  ).toEqual(["First oldest", "Second oldest"]);
  expect(within(listings).queryByText("Late newest")).toBeNull();
  await user.click(
    within(listings).getByRole("button", { name: "Load more posts" }),
  );
  await within(listings).findByText("Third oldest");
  expect(
    Object.fromEntries(feedRequests(fetchMock).at(-1)!.searchParams),
  ).toEqual({ sort: "oldest", cursor: "oldest-next" });
});

it("shows filter sections without accordion headers and keeps choices across closing", async () => {
  mockDesktopViewport();
  const fetchMock = vi.fn(async () => page([]));
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText("No posts yet.");
  openFilters();
  expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Sort by/ })).toBeNull();
  expect(screen.getByRole("heading", { name: "Show" })).toBeTruthy();
  await user.click(filterChoice("Show", "question"));
  await waitFor(() =>
    expect(feedRequests(fetchMock).at(-1)?.searchParams.get("type")).toBe(
      "question",
    ),
  );
  const requests = fetchMock.mock.calls.length;
  await user.click(screen.getByRole("button", { name: "Close filters" }));
  openFilters();
  expect(chosenFilter("Show")).toBe("question");
  expect(chosenFilter("Sort by")).toBe("recent_activity");
  expect(fetchMock.mock.calls.length).toBe(requests);
});

it("shows every filter section immediately on wide screens and without media queries", async () => {
  stubFetch(vi.fn(async () => page([])));
  const props = {
    courseId: course.id,
    course,
    csrfToken: "csrf",
    onNavigate: vi.fn(),
  };
  const view = renderWithFilters(<Discussion {...props} />);
  await screen.findByText("No posts yet.");
  expect(filterSection("Show")).toBeTruthy();
  expect(filterSection("Sort by")).toBeTruthy();
  view.unmount();
  mockDesktopViewport();
  renderWithFilters(<Discussion {...props} />);
  await screen.findByText("No posts yet.");
  expect(filterSection("Show")).toBeTruthy();
  expect(filterSection("Sort by")).toBeTruthy();
});

it("shows Show and Sort by choices immediately on phones", async () => {
  mockDesktopViewport(false);
  stubFetch(vi.fn(async () => page([])));
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText("No posts yet.");
  expect(chosenFilter("Show")).toBe("all");
  expect(chosenFilter("Sort by")).toBe("recent_activity");
  expect(screen.queryByRole("button", { name: /^Show ·/ })).toBeNull();
});

function ControlledDiscussion({ initial }: { initial: FeedFilters }) {
  const [filters, setFilters] = useState<FeedFilters>(initial);
  return (
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      filters={filters}
      onFiltersChange={setFilters}
      onNavigate={vi.fn()}
    />
  );
}

it("counts active filters on the trigger and clears them all while keeping sort", async () => {
  mockDesktopViewport();
  const folders = Array.from({ length: 3 }, (_, index) => ({
    id: `f${index}`,
    name: `Week ${index + 1}`,
  }));
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/post-folders")) return json({ data: folders });
    return page([]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <ControlledDiscussion initial={{ tags: ["a", "b"], sort: "newest" }} />,
  );
  await screen.findByRole("button", { name: "Filters" });
  const trigger = screen.getByRole("button", { name: "Filters" });
  openFilters();
  await user.click(filterChoice("Show", "question"));
  await user.click(await screen.findByRole("checkbox", { name: "Week 2" }));
  await waitFor(() =>
    expect(
      document.getElementById(trigger.getAttribute("aria-describedby")!)
        ?.textContent,
    ).toBe("4 active filters"),
  );
  expect(trigger.querySelector(".filter-count")?.textContent).toBe("4");
  await user.click(screen.getByRole("button", { name: "Clear all" }));
  await waitFor(() => {
    const params = feedRequests(fetchMock).at(-1)!.searchParams;
    expect(params.has("type")).toBe(false);
    expect(params.has("tag")).toBe(false);
    expect(params.has("folder")).toBe(false);
    expect(params.get("sort")).toBe("newest");
  });
  expect(trigger.querySelector(".filter-count")).toBeNull();
  expect(
    screen.getByRole("button", { name: "Clear all" }).matches(":disabled"),
  ).toBe(true);
});

it("shows six folders with a control revealing the rest and keeps selected folders visible", async () => {
  mockDesktopViewport();
  const folders = Array.from({ length: 20 }, (_, index) => ({
    id: `f${index}`,
    name: `Week ${index + 1}`,
  }));
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/post-folders")) return json({ data: folders });
      return page([]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(<ControlledDiscussion initial={{ folders: ["f19"] }} />);
  await screen.findByRole("button", { name: "Filters" });
  openFilters();
  const group = within(
    await screen.findByRole("group", { name: "Filter by folder" }),
  );
  await group.findByRole("checkbox", { name: "Week 20" });
  expect(group.queryByRole("checkbox", { name: "Week 7" })).toBeNull();
  expect(group.getAllByRole("checkbox")).toHaveLength(1 + 6 + 1);
  await user.click(screen.getByRole("button", { name: "13 more folders" }));
  expect(group.getAllByRole("checkbox")).toHaveLength(21);
  await user.click(screen.getByRole("button", { name: "Show fewer folders" }));
  expect(group.queryByRole("checkbox", { name: "Week 7" })).toBeNull();
});

it("names a single hidden folder in the singular", async () => {
  mockDesktopViewport();
  const folders = Array.from({ length: 7 }, (_, index) => ({
    id: `f${index}`,
    name: `Week ${index + 1}`,
  }));
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/post-folders")) return json({ data: folders });
      return page([]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(<ControlledDiscussion initial={{}} />);
  await screen.findByRole("button", { name: "Filters" });
  openFilters();
  const group = within(
    await screen.findByRole("group", { name: "Filter by folder" }),
  );
  await group.findByRole("checkbox", { name: "Week 6" });
  expect(group.queryByRole("checkbox", { name: "Week 7" })).toBeNull();
  await user.click(
    await screen.findByRole("button", { name: "1 more folder" }),
  );
  expect(group.getByRole("checkbox", { name: "Week 7" })).toBeTruthy();
});

it("hides the more-folders control when the only extra folder is selected", async () => {
  mockDesktopViewport();
  const folders = Array.from({ length: 7 }, (_, index) => ({
    id: `f${index}`,
    name: `Week ${index + 1}`,
  }));
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/post-folders")) return json({ data: folders });
      return page([]);
    }),
  );
  renderWithFilters(<ControlledDiscussion initial={{ folders: ["f6"] }} />);
  await screen.findByRole("button", { name: "Filters" });
  openFilters();
  const group = within(
    await screen.findByRole("group", { name: "Filter by folder" }),
  );
  await group.findByRole("checkbox", { name: "Week 7" });
  expect(group.getAllByRole("checkbox")).toHaveLength(1 + 7);
  expect(screen.queryByRole("button", { name: /more folders/ })).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Show fewer folders" }),
  ).toBeNull();
});

it("falls back to All posts for an unknown Show filter", async () => {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/courses/course-1")) return json({ data: course });
    return page([]);
  });
  stubFetch(fetchMock);
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      filters={{ filter: "future:unknown" }}
      onFiltersChange={vi.fn()}
      onNavigate={vi.fn()}
    />,
  );
  expect(chosenFilter("Show")).toBe("all");
  expect(filterChoices("Show").some((input) => input.value === "mine")).toBe(
    false,
  );
  await waitFor(() => expect(feedRequests(fetchMock)).not.toHaveLength(0));
  expect(
    Object.fromEntries(feedRequests(fetchMock).at(-1)!.searchParams),
  ).toEqual({});
});

it("disables the sidebar filters in the staff duplicate view", async () => {
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/members/user-staff"))
        return json({ data: { role: "ta" } });
      return page([]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(await findDuplicateChoice());
  const sidebar = screen.getByRole("complementary", { name: "Filter choices" });
  // Show stays usable, with nothing chosen, so picking a filter leaves review.
  expect(
    filterChoices("Show").every(
      (input) => !input.matches(":disabled") && !input.checked,
    ),
  ).toBe(true);
  expect(
    filterChoices("Sort by").every((input) => input.matches(":disabled")),
  ).toBe(true);
  for (const section of ["Show", "Sort by"] as const)
    expect(
      within(sidebar).getByRole("heading", { name: section }),
    ).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Clear all" }).matches(":disabled"),
  ).toBe(true);
});

it("lays out each card with a type badge, status, preview, and byline from the post type list", async () => {
  vi.setSystemTime(new Date("2026-09-28T12:00:00Z"));
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      return page([
        {
          ...post("q1", "Open question"),
          answered: false,
          createdAt: "2026-09-28T10:00:00Z",
        },
        {
          ...post("q2", "Settled question"),
          answered: true,
          pinned: true,
        },
        { ...post("n1", "Office hours"), type: "note" },
        { ...post("x1", "Future kind"), type: "survey" },
      ]);
    }),
  );
  renderWithFilters(
    <Discussion courseId={course.id} csrfToken="csrf" onNavigate={vi.fn()} />,
  );
  const listings = await screen.findByRole("region", { name: "Post listings" });
  const card = async (title: string) =>
    within((await within(listings).findByText(title)).closest("a")!);
  const open = await card("Open question");
  expect(open.getByText("Question")).toBeTruthy();
  expect(
    open.getByText("Question").closest(".post-type-badge")?.textContent,
  ).toBe("Question");
  expect(
    open
      .getByText("Question")
      .closest(".post-type-badge")
      ?.classList.contains("question"),
  ).toBe(true);
  expect(open.getByText("Unanswered")).toBeTruthy();
  expect(open.getByText(/A useful explanation/)).toBeTruthy();
  expect(open.getByText("2 hours ago")).toBeTruthy();
  expect(open.getByText("Anonymous")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Select a post" })).toBeTruthy();
  const settled = await card("Settled question");
  expect(settled.getByText("Answered")).toBeTruthy();
  expect(settled.getByText("Pinned")).toBeTruthy();
  expect(
    settled
      .getByText("Pinned")
      .closest(".post-status.pin")
      ?.querySelector("svg"),
  ).toBeTruthy();
  const note = await card("Office hours");
  expect(note.getByText("Note")).toBeTruthy();
  expect(note.getByText("Note").closest(".post-type-badge")?.textContent).toBe(
    "Note",
  );
  expect(
    note
      .getByText("Note")
      .closest(".post-type-badge")
      ?.classList.contains("note"),
  ).toBe(true);
  expect(note.queryByText(/Answered|Unanswered/)).toBeNull();
  const unknown = await card("Future kind");
  expect(unknown.getByText("Post")).toBeTruthy();
  expect(
    unknown.getByText("Post").closest(".post-type-badge")?.textContent,
  ).toBe("Post");
  expect(
    unknown
      .getByText("Post")
      .closest(".post-type-badge")
      ?.classList.contains("other"),
  ).toBe(true);
  expect(unknown.queryByText(/Answered|Unanswered/)).toBeNull();
});

it("labels the post type in the detail pane from the post type list", async () => {
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.endsWith("/posts/n1"))
        return json({ data: { ...post("n1", "Office hours"), type: "note" } });
      return page([]);
    }),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      postId="n1"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByRole("heading", { name: "Office hours" });
  const detail = screen.getByRole("region", { name: "Post detail" });
  expect(within(detail).getByText("Note")).toBeTruthy();
});

it("restores filters from props and keeps them on post links", async () => {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/courses/course-1")) return json({ data: course });
    return page([post("p1", "Filtered")]);
  });
  stubFetch(fetchMock);
  const onFiltersChange = vi.fn();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      query="cutoff"
      filters={{
        filter: "question",
        tags: ["midterm"],
        sort: "oldest",
      }}
      onFiltersChange={onFiltersChange}
      onNavigate={vi.fn()}
    />,
  );
  const link = await screen.findByRole("link", { name: /Filtered/ });
  const params = feedRequests(fetchMock).at(-1)!.searchParams;
  expect(params.get("type")).toBe("question");
  expect(params.get("tag")).toBe("midterm");
  expect(params.get("sort")).toBe("oldest");
  expect(params.get("q")).toBe("cutoff");
  expect(link.getAttribute("href")).toBe(
    "/courses/course-1/posts/p1?q=cutoff&filter=question&tag=midterm&sort=oldest",
  );
  expect(chosenFilter("Show")).toBe("question");
  await userEvent.setup().click(filterChoice("Show", "note"));
  expect(onFiltersChange).toHaveBeenCalledWith({
    filter: "note",
    tags: ["midterm"],
    sort: "oldest",
  });
});

it("filters by a tag from a row or the post, keeps the selected post, and removes the tag", async () => {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/courses/course-1")) return json({ data: course });
    if (url === "/api/v1/posts/p1")
      return json({ data: { ...post("p1", "Selected"), tags: ["midterm"] } });
    return page([{ ...post("p1", "Selected"), tags: ["midterm"] }]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByRole("heading", { name: "Selected" });
  const detail = screen.getByRole("region", { name: "Post detail" });
  expect(
    within(detail).getByRole("button", { name: "Filter by tag midterm" }),
  ).toBeTruthy();
  const row = screen.getByRole("link", { name: /Selected/ }).closest("li")!;
  await user.click(
    within(row).getByRole("button", { name: "Filter by tag midterm" }),
  );
  await waitFor(() =>
    expect(feedRequests(fetchMock).at(-1)!.searchParams.get("tag")).toBe(
      "midterm",
    ),
  );
  expect(screen.getByRole("heading", { name: "Selected" })).toBeTruthy();
  openFilters();
  await user.click(
    screen.getByRole("button", { name: "Remove tag filter midterm" }),
  );
  await waitFor(() =>
    expect(feedRequests(fetchMock).at(-1)!.searchParams.has("tag")).toBe(false),
  );
  expect(
    screen.queryByRole("button", { name: "Remove tag filter midterm" }),
  ).toBeNull();
});

it("combines tags, matches all by default, and switches to any or clears them", async () => {
  const both = { ...post("p1", "Selected"), tags: ["recursion", "exam-2"] };
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/courses/course-1")) return json({ data: course });
    if (url === "/api/v1/posts/p1") return json({ data: both });
    const params = new URL(url, "https://example.edu").searchParams;
    if (params.get("cursor")) return page([post("p3", "Later tagged")]);
    return page([both], "next");
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByRole("heading", { name: "Selected" });
  const row = () =>
    screen.getByRole("link", { name: /Selected/ }).closest("li")!;
  const lastParams = () => feedRequests(fetchMock).at(-1)!.searchParams;
  await user.click(
    within(row()).getByRole("button", { name: "Filter by tag recursion" }),
  );
  await waitFor(() =>
    expect(lastParams().getAll("tag")).toEqual(["recursion"]),
  );
  expect(lastParams().has("tagMatch")).toBe(false);
  expect(screen.queryByRole("group", { name: "Match" })).toBeNull();
  await user.click(
    within(row()).getByRole("button", { name: "Filter by tag exam-2" }),
  );
  await waitFor(() =>
    expect(lastParams().getAll("tag")).toEqual(["recursion", "exam-2"]),
  );
  expect(lastParams().get("tagMatch")).toBe("all");
  openFilters();
  const match = screen.getByRole("group", { name: "Match" });
  expect(
    (within(match).getByRole("radio", { name: "All" }) as HTMLInputElement)
      .checked,
  ).toBe(true);
  expect(
    screen.getByRole("button", { name: "Remove tag filter recursion" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Remove tag filter exam-2" }),
  ).toBeTruthy();
  await user.click(within(match).getByRole("radio", { name: "Any" }));
  await waitFor(() => expect(lastParams().get("tagMatch")).toBe("any"));
  expect(
    screen.getByRole("link", { name: /Selected/ }).getAttribute("href"),
  ).toBe("/courses/course-1/posts/p1?tag=recursion&tag=exam-2&tagMatch=any");
  await user.click(screen.getByRole("button", { name: "Load more posts" }));
  await screen.findByText("Later tagged");
  expect(Object.fromEntries(lastParams())).toMatchObject({
    cursor: "next",
    tagMatch: "any",
  });
  expect(lastParams().getAll("tag")).toEqual(["recursion", "exam-2"]);
  const active = within(row()).getByRole("button", {
    name: "Filter by tag recursion",
  });
  expect(active.getAttribute("aria-pressed")).toBe("true");
  await user.click(active);
  await waitFor(() => expect(lastParams().getAll("tag")).toEqual(["exam-2"]));
  expect(lastParams().has("tagMatch")).toBe(false);
  expect(screen.queryByRole("group", { name: "Match" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Selected" })).toBeTruthy();
  openFilters();
  await user.click(screen.getByRole("button", { name: "Clear all" }));
  await waitFor(() => expect(lastParams().has("tag")).toBe(false));
  expect(screen.queryByRole("heading", { name: "Tags" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Selected" })).toBeTruthy();
});

it("announces the tag limit and leaves ten active tags unchanged", async () => {
  const tags = Array.from({ length: 10 }, (_, index) => `t${index}`);
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/courses/course-1")) return json({ data: course });
    return page([{ ...post("p1", "Eleventh"), tags: ["eleventh"] }]);
  });
  stubFetch(fetchMock);
  const onFiltersChange = vi.fn();
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      filters={{ tags }}
      onFiltersChange={onFiltersChange}
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByRole("link", { name: /Eleventh/ });
  openFilters();
  expect(screen.getByRole("heading", { name: "Tags" })).toBeTruthy();
  const requests = feedRequests(fetchMock).length;
  await user.click(
    screen.getByRole("button", { name: "Filter by tag eleventh" }),
  );
  expect(onFiltersChange).not.toHaveBeenCalled();
  openFilters();
  const limit = await screen.findByText("At most 10 tags can be combined.");
  expect(limit.getAttribute("role")).toBe("status");
  expect(feedRequests(fetchMock)).toHaveLength(requests);
  expect(
    screen.getAllByRole("button", { name: /^Remove tag filter/ }),
  ).toHaveLength(10);
  await user.click(screen.getByRole("button", { name: "Clear all" }));
  expect(onFiltersChange).toHaveBeenCalled();
  expect(screen.queryByText("At most 10 tags can be combined.")).toBeNull();
});

it("disables tag chips and the tag match in the staff duplicate view", async () => {
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/members/user-staff"))
        return json({ data: { role: "ta" } });
      return page([]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      filters={{ tags: ["a", "b"] }}
      onFiltersChange={vi.fn()}
      onNavigate={vi.fn()}
    />,
  );
  await user.click(await findDuplicateChoice());
  expect(
    screen
      .getByRole("button", { name: "Remove tag filter a" })
      .matches(":disabled"),
  ).toBe(true);
  expect(
    screen.getByRole("button", { name: "Clear all" }).matches(":disabled"),
  ).toBe(true);
  for (const radio of within(
    screen.getByRole("group", { name: "Match" }),
  ).getAllByRole("radio"))
    expect(radio.matches(":disabled")).toBe(true);
  expect(screen.getByRole("heading", { name: "Tags" })).toBeTruthy();
});

function pinFixture(options: {
  role?: "ta" | "student";
  status?: "active" | "archived";
  patch?: (init: RequestInit) => Promise<Response>;
}) {
  let version = 3;
  let pinned = false;
  const calls: { url: string; init?: RequestInit }[] = [];
  const current = () => ({ ...post("p1", "Pin me"), version, pinned });
  stubFetch(
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/members/user-1"))
        return json({ data: { role: options.role ?? "ta" } });
      if (url === "/api/v1/posts/p1" && init?.method === "PATCH") {
        if (options.patch) return options.patch(init);
        pinned = JSON.parse(String(init.body)).pinned;
        version += 1;
        return json({ data: current() });
      }
      if (url === "/api/v1/posts/p1") return json({ data: current() });
      if (url.endsWith("/answers")) return json({ data: [] });
      return page([current()]);
    }),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={{ ...course, status: options.status ?? "active" }}
      csrfToken="csrf"
      userId="user-1"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  return calls;
}

it("groups post actions in one toolbar between the tags and the body", async () => {
  pinFixture({});
  const title = await screen.findByRole("heading", { name: "Pin me" });
  const article = title.closest("article")!;
  const toolbar = within(article).getByRole("group", { name: "Post actions" });
  expect(toolbar.nextElementSibling?.classList.contains("post-markdown")).toBe(
    true,
  );
  expect(
    within(toolbar)
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual([
    "Follow",
    "Edit post",
    "Pin",
    "Lock discussion",
    "Merge as duplicate",
    "Delete post",
  ]);
  const staff = within(toolbar).getByRole("group", { name: "Staff actions" });
  expect(within(staff).getByRole("button", { name: "Pin" })).toBeTruthy();
  expect(
    within(staff).getByRole("button", { name: "Merge as duplicate" }),
  ).toBeTruthy();
  const icons = toolbar.querySelectorAll("svg");
  expect(icons.length).toBe(6);
  icons.forEach((icon) =>
    expect(icon.getAttribute("aria-hidden")).toBe("true"),
  );
  expect(
    article
      .querySelector(":scope > .post-markdown")
      ?.nextElementSibling?.classList.contains("question-responses"),
  ).toBe(true);
});

it("shows a student only Follow in the post actions toolbar", async () => {
  pinFixture({ role: "student" });
  const title = await screen.findByRole("heading", { name: "Pin me" });
  const toolbar = within(title.closest("article")!).getByRole("group", {
    name: "Post actions",
  });
  expect(
    within(toolbar)
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual(["Follow"]);
});

it("lets staff pin and unpin a post with conditional requests and updates its row", async () => {
  const calls = pinFixture({});
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Pin" }));
  await screen.findByRole("button", { name: "Unpin" });
  const patch = calls.find((call) => call.init?.method === "PATCH")!;
  expect(patch.init?.headers).toMatchObject({
    "X-CSRF-Token": "csrf",
    "If-Match": '"v3"',
  });
  expect(patch.init?.body).toBe(JSON.stringify({ pinned: true }));
  const row = screen.getByRole("link", { name: /Pin me/ }).closest("li")!;
  expect(within(row).getByText("Pinned")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Unpin" }));
  await screen.findByRole("button", { name: "Pin" });
  const patches = calls.filter((call) => call.init?.method === "PATCH");
  expect(patches[1]!.init?.headers).toMatchObject({ "If-Match": '"v4"' });
  const unpinned = screen.getByRole("link", { name: /Pin me/ }).closest("li")!;
  expect(within(unpinned).queryByText("Pinned")).toBeNull();
});

it.each(["oldest", "newest", "recent_activity", "relevance"] as const)(
  "reorders the %s feed after pin and unpin while retaining detail",
  async (sort) => {
    let pinned = false;
    let version = 3;
    let olderActivity = "2026-01-01T00:00:00.000Z";
    const older = () => ({
      ...post("p1", "Older question"),
      createdAt: "2026-01-01T00:00:00.000Z",
      lastActivityAt: olderActivity,
      pinned,
      version,
    });
    const newer = {
      ...post("p2", "Newer question"),
      createdAt: "2026-01-02T00:00:00.000Z",
      lastActivityAt: "2026-01-02T00:00:00.000Z",
      pinned: false,
      version: 1,
    };
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/members/user-1"))
        return json({ data: { role: "ta" } });
      if (url === "/api/v1/posts/p1" && init?.method === "PATCH") {
        pinned = JSON.parse(String(init.body)).pinned;
        version += 1;
        olderActivity = "2026-01-03T00:00:00.000Z";
        return json({ data: older() });
      }
      if (url === "/api/v1/posts/p1") return json({ data: older() });
      const mode = new URL(url, "https://example.edu").searchParams.get("sort");
      const posts = [older(), newer];
      posts.sort(
        (a, b) =>
          Number(b.pinned) - Number(a.pinned) ||
          (mode === "oldest"
            ? Date.parse(a.createdAt) - Date.parse(b.createdAt)
            : mode === "recent_activity" || !mode
              ? Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt)
              : mode === "relevance"
                ? b.id.localeCompare(a.id)
                : Date.parse(b.createdAt) - Date.parse(a.createdAt)),
      );
      return page(posts);
    });
    stubFetch(fetchMock);
    const user = userEvent.setup();
    renderWithFilters(
      <Discussion
        courseId={course.id}
        course={course}
        csrfToken="csrf"
        userId="user-1"
        postId="p1"
        query={sort === "relevance" ? "question" : undefined}
        filters={{ sort }}
        onFiltersChange={vi.fn()}
        onNavigate={vi.fn()}
      />,
    );
    const listings = await screen.findByRole("region", {
      name: "Post listings",
    });
    const order = () =>
      within(listings)
        .getAllByRole("link")
        .map((link) => link.querySelector("strong")?.textContent);
    await screen.findByRole("link", { name: /Older question/ });
    const originalOrder =
      sort === "oldest"
        ? ["Older question", "Newer question"]
        : ["Newer question", "Older question"];
    expect(order()).toEqual(originalOrder);
    const beforePin = feedRequests(fetchMock).length;
    await user.click(await screen.findByRole("button", { name: "Pin" }));
    await screen.findByRole("button", { name: "Unpin" });
    await waitFor(() =>
      expect(order()).toEqual(["Older question", "Newer question"]),
    );
    expect(feedRequests(fetchMock)).toHaveLength(beforePin + 1);
    const expectedRequest =
      sort === "recent_activity"
        ? {}
        : sort === "relevance"
          ? { q: "question", sort }
          : { sort };
    expect(
      Object.fromEntries(feedRequests(fetchMock).at(-1)!.searchParams),
    ).toEqual(expectedRequest);
    await user.click(screen.getByRole("button", { name: "Unpin" }));
    await screen.findByRole("button", { name: "Pin" });
    await waitFor(() =>
      expect(order()).toEqual(
        sort === "recent_activity"
          ? ["Older question", "Newer question"]
          : originalOrder,
      ),
    );
    expect(feedRequests(fetchMock)).toHaveLength(beforePin + 2);
    expect(
      Object.fromEntries(feedRequests(fetchMock).at(-1)!.searchParams),
    ).toEqual(expectedRequest);
    expect(
      screen.getByRole("heading", { name: "Older question" }),
    ).toBeTruthy();
  },
);

it("keeps an unpinned post in the Questions feed and retains its detail", async () => {
  let pinned = true;
  const current = () => ({
    ...post("p1", "Pinned post"),
    pinned,
    version: pinned ? 3 : 4,
  });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/user-1")) return json({ data: { role: "ta" } });
    if (url === "/api/v1/posts/p1" && init?.method === "PATCH") {
      pinned = false;
      return json({ data: current() });
    }
    if (url === "/api/v1/posts/p1") return json({ data: current() });
    return page([current()]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-1"
      postId="p1"
      filters={{ filter: "question" }}
      onFiltersChange={vi.fn()}
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByRole("link", { name: /Pinned post/ });
  await user.click(await screen.findByRole("button", { name: "Unpin" }));
  await screen.findByRole("button", { name: "Pin" });
  await waitFor(() =>
    expect(
      within(screen.getByRole("link", { name: /Pinned post/ })).queryByText(
        "Pinned",
      ),
    ).toBeNull(),
  );
  expect(screen.getByRole("heading", { name: "Pinned post" })).toBeTruthy();
});

it("keeps a newly pinned detail in the matching Questions feed", async () => {
  let pinned = false;
  const current = () => ({
    ...post("p1", "Matching question"),
    tags: ["midterm"],
    pinned,
    version: pinned ? 4 : 3,
  });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/user-1")) return json({ data: { role: "ta" } });
    if (url === "/api/v1/posts/p1" && init?.method === "PATCH") {
      pinned = true;
      return json({ data: current() });
    }
    if (url === "/api/v1/posts/p1") return json({ data: current() });
    const params = new URL(url, "https://example.edu").searchParams;
    return page(
      params.get("type") === "question" &&
        params.get("q") === "cutoff" &&
        params.get("tag") === "midterm"
        ? [current()]
        : [],
    );
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-1"
      postId="p1"
      query="cutoff"
      filters={{ filter: "question", tags: ["midterm"] }}
      onFiltersChange={vi.fn()}
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByRole("button", { name: "Pin" });
  await screen.findByRole("link", { name: /Matching question/ });
  await user.click(screen.getByRole("button", { name: "Pin" }));
  await screen.findByRole("button", { name: "Unpin" });
  const row = (
    await screen.findByRole("link", { name: /Matching question/ })
  ).closest("li")!;
  await waitFor(() => expect(within(row).getByText("Pinned")).toBeTruthy());
  const params = feedRequests(fetchMock).at(-1)!.searchParams;
  expect(params.get("type")).toBe("question");
  expect(params.get("q")).toBe("cutoff");
  expect(params.get("tag")).toBe("midterm");
});

it("keeps a newly pinned detail out of a Questions feed whose tag does not match", async () => {
  let pinned = false;
  const current = () => ({
    ...post("p1", "Other tag"),
    tags: ["midterm"],
    pinned,
    version: pinned ? 4 : 3,
  });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/user-1")) return json({ data: { role: "ta" } });
    if (url === "/api/v1/posts/p1" && init?.method === "PATCH") {
      pinned = true;
      return json({ data: current() });
    }
    if (url === "/api/v1/posts/p1") return json({ data: current() });
    return page([]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-1"
      postId="p1"
      filters={{ filter: "question", tags: ["different"] }}
      onFiltersChange={vi.fn()}
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByRole("button", { name: "Pin" });
  await waitFor(() => expect(feedRequests(fetchMock)).toHaveLength(1));
  await user.click(screen.getByRole("button", { name: "Pin" }));
  await screen.findByRole("button", { name: "Unpin" });
  await waitFor(() => expect(feedRequests(fetchMock)).toHaveLength(2));
  expect(screen.queryByRole("link", { name: /Other tag/ })).toBeNull();
  expect(screen.getByRole("heading", { name: "Other tag" })).toBeTruthy();
  expect(
    Object.fromEntries(feedRequests(fetchMock).at(-1)!.searchParams),
  ).toEqual({
    type: "question",
    tag: "different",
  });
});

it("disables pinning while pending and refetches after a stale revision", async () => {
  let reject!: () => void;
  const calls = pinFixture({
    patch: () =>
      new Promise<Response>((resolve) => {
        reject = () =>
          resolve(
            json(
              {
                error: {
                  code: "version_conflict",
                  message: "This post changed. Try again.",
                },
              },
              412,
            ),
          );
      }),
  });
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Pin" }));
  expect(
    (screen.getByRole("button", { name: "Pinning…" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  reject();
  expect((await screen.findByRole("alert")).textContent).toBe(
    "This post changed. Try again.",
  );
  await screen.findByRole("button", { name: "Pin" });
  expect(
    calls.filter(
      (call) => call.url === "/api/v1/posts/p1" && !call.init?.method,
    ),
  ).toHaveLength(2);
});

it("hides pinning from students and in archived courses", async () => {
  pinFixture({ role: "student" });
  await screen.findByRole("heading", { name: "Pin me" });
  expect(screen.queryByRole("group", { name: "Staff actions" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Pin" })).toBeNull();
  cleanup();
  pinFixture({ status: "archived" });
  await screen.findByRole("button", { name: "Merge as duplicate" });
  expect(screen.getByRole("group", { name: "Staff actions" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Pin" })).toBeNull();
});

it("shows the last activity time in the post view when it differs from the creation time", async () => {
  vi.setSystemTime(new Date("2026-09-28T12:00:00Z"));
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/courses/course-1")) return json({ data: course });
      if (url.endsWith("/posts/p1"))
        return json({
          data: {
            ...post("p1", "Active"),
            createdAt: "2026-09-28T06:00:00Z",
            lastActivityAt: "2026-09-28T11:00:00Z",
          },
        });
      if (url.endsWith("/posts/p2"))
        return json({
          data: {
            ...post("p2", "Quiet"),
            createdAt: "2026-09-28T06:00:00Z",
            lastActivityAt: "2026-09-28T06:00:00Z",
          },
        });
      return page([]);
    }),
  );
  const view = renderWithFilters(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByRole("heading", { name: "Active" });
  const detail = screen.getByRole("region", { name: "Post detail" });
  expect(within(detail).getByText("6 hours ago")).toBeTruthy();
  const activity = within(detail).getByText("active 1 hour ago");
  expect(activity.getAttribute("dateTime")).toBe("2026-09-28T11:00:00Z");
  view.rerender(
    <Discussion
      courseId={course.id}
      csrfToken="csrf"
      postId="p2"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByRole("heading", { name: "Quiet" });
  expect(within(detail).queryByText(/^active /)).toBeNull();
});

it("distinguishes an empty course from filters that match nothing and clears them", async () => {
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText("No posts yet.");
  expect(
    screen.queryByRole("button", { name: "Clear search and filters" }),
  ).toBeNull();
  await user.click(filterChoice("Show", "note"));
  await screen.findByText("Nothing matches this search or these filters.");
  await user.click(
    screen.getByRole("button", { name: "Clear search and filters" }),
  );
  await screen.findByText("No posts yet.");
  expect(chosenFilter("Show")).toBe("all");
});

it("returns from a post to the list with the same search and filters", async () => {
  stubFetch(
    vi.fn(async (url: string) =>
      url === "/api/v1/posts/p1"
        ? json({ data: post("p1", "Open post") })
        : page([post("p1", "Open post")]),
    ),
  );
  const navigate = vi.fn();
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      postId="p1"
      query="cutoff"
      filters={{ tags: ["midterm"] }}
      onFiltersChange={vi.fn()}
      onNavigate={navigate}
    />,
  );
  await screen.findByRole("heading", { name: "Open post" });
  await user.click(screen.getByRole("button", { name: /Back to posts/ }));
  expect(navigate).toHaveBeenCalledWith(
    "/courses/course-1?q=cutoff&tag=midterm",
  );
});

it("restores the page scroll position when returning from a post", async () => {
  stubFetch(
    vi.fn(async (url: string) =>
      url === "/api/v1/posts/p1"
        ? json({ data: post("p1", "Row") })
        : page([post("p1", "Row")]),
    ),
  );
  const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  Object.defineProperty(window, "scrollY", { configurable: true, value: 480 });
  try {
    const navigate = vi.fn();
    const user = userEvent.setup();
    const props = {
      courseId: course.id,
      course,
      csrfToken: "csrf",
      onNavigate: navigate,
    };
    const view = renderWithFilters(<Discussion {...props} />);
    await user.click(await screen.findByRole("link", { name: /Row/ }));
    expect(navigate).toHaveBeenCalledWith("/courses/course-1/posts/p1");
    view.rerender(<Discussion {...props} postId="p1" />);
    await screen.findByRole("heading", { name: "Row" });
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    view.rerender(<Discussion {...props} />);
    expect(scrollTo).toHaveBeenLastCalledWith(0, 480);
  } finally {
    Object.defineProperty(window, "scrollY", { configurable: true, value: 0 });
  }
});

it("clears an applied search with the Clear search control and refocuses the field", async () => {
  stubFetch(vi.fn(async () => page([post("p1", "Cutoff post")])));
  const onQueryChange = vi.fn();
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      query="cutoff"
      onQueryChange={onQueryChange}
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText("Cutoff post");
  expect(screen.getByText("Didn’t find what you need?")).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Ask “cutoff” as a new question" }),
  ).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Clear search" }));
  const searchbox = screen.getByRole("searchbox", { name: "Search posts" });
  expect(onQueryChange).toHaveBeenCalledWith("");
  expect((searchbox as HTMLInputElement).value).toBe("");
  expect(document.activeElement).toBe(searchbox);
  expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
});

it("focuses search on slash except while typing in a field", async () => {
  stubFetch(vi.fn(async () => page([post("p1", "Row")])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  const row = await screen.findByRole("link", { name: /Row/ });
  row.focus();
  await user.keyboard("/");
  const searchbox = screen.getByRole("searchbox", { name: "Search posts" });
  expect(document.activeElement).toBe(searchbox);
  expect((searchbox as HTMLInputElement).value).toBe("");
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const title = screen.getByRole("textbox", { name: "Post title" });
  await user.type(title, "a/b");
  expect(document.activeElement).toBe(title);
  expect((title as HTMLInputElement).value).toBe("a/b");
});

it("asks an unmatched search as a new question with the body focused", async () => {
  const urls: string[] = [];
  stubFetch(
    vi.fn(async (url: string, init?: RequestInit) => {
      urls.push(url);
      if (url.endsWith("/post-drafts") && init?.method === "POST")
        return new Response(
          JSON.stringify({
            data: {
              id: "draft-search",
              courseId: course.id,
              content: JSON.parse(String(init.body)).content,
              createdAt: "2026-01-01",
              updatedAt: "2026-01-01",
              version: 1,
            },
          }),
          {
            status: 201,
            headers: { "Content-Type": "application/json", ETag: '"v1"' },
          },
        );
      if (url.endsWith("/post-drafts")) return json({ data: [] });
      return page([]);
    }),
  );
  const confirm = vi.spyOn(window, "confirm");
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      query="integration by parts u choice"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", {
      name: "Ask “integration by parts u choice” as a new question",
    }),
  );
  expect(
    (screen.getByRole("textbox", { name: "Post title" }) as HTMLInputElement)
      .value,
  ).toBe("integration by parts u choice");
  expect(document.activeElement).toBe(
    screen.getByRole("textbox", { name: "Post body" }),
  );
  expect(screen.getByDisplayValue("Question").tagName).toBe("SELECT");
  await waitFor(() =>
    expect(
      urls.some(
        (url) =>
          url.includes("type=question") &&
          url.includes("limit=10") &&
          url.includes("q=integration+OR+by+OR+parts"),
      ),
    ).toBe(true),
  );
  await screen.findByText("Draft saved.");
  await user.click(screen.getByRole("button", { name: "Close composer" }));
  expect(confirm).not.toHaveBeenCalled();
  expect(screen.queryByRole("textbox", { name: "Post title" })).toBeNull();
});

it("prompts to choose or start a post when nothing is selected", async () => {
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  expect(
    await screen.findByRole("heading", { name: "Select a post" }),
  ).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Start a new post" }));
  expect(screen.getByRole("textbox", { name: "Post title" })).toBeTruthy();
});

it("renders Markdown previews without dropping ordinary punctuation", async () => {
  stubFetch(
    vi.fn(async () =>
      page([
        {
          ...post("p1", "Math"),
          bodyMarkdown:
            "# Setup\n\nIs sqrt(x^2 - 9) equal to |3 tan(t)| when p > 2? Yes!\n\n- **Bold** and _italic_ with `code`\n> quoted [a link](https://example.com) and ![a figure](https://example.com/f.png)\n1. snake_case stays",
        },
      ]),
    ),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  const link = await screen.findByRole("link", { name: /Math/ });
  expect(
    link
      .querySelector(".post-card-preview")
      ?.textContent?.replace(/\s+/g, " ")
      .trim(),
  ).toBe(
    "Setup Is sqrt(x^2 - 9) equal to |3 tan(t)| when p > 2? Yes! Bold and italic with code quoted a link and a figure snake_case stays",
  );
});

it("keeps a created note and retries only its failed attachment", async () => {
  let uploads = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/v1/courses/course-1/posts" && init?.method === "POST")
      return json({ data: post("new-note", "Lecture notes") }, 201);
    if (
      url === "/api/v1/posts/new-note/attachments" &&
      init?.method === "POST"
    ) {
      uploads++;
      return uploads === 1
        ? json(
            { error: { code: "storage_unavailable", message: "Try later" } },
            503,
          )
        : json(
            {
              data: {
                id: "attachment-1",
                fileName: "notes.pdf",
                mediaType: "application/pdf",
                sizeBytes: 4,
                createdAt: "2026-10-18T00:00:00Z",
                downloadUrl: "/api/v1/attachments/attachment-1/download",
              },
            },
            201,
          );
    }
    return page([]);
  });
  stubFetch(fetchMock);
  const navigate = vi.fn();
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={navigate}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Post type" }),
    "note",
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "Lecture notes",
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post body" }),
    "Summary",
  );
  await user.upload(
    screen.getByLabelText("Add files"),
    new File(["test"], "notes.pdf", { type: "application/pdf" }),
  );
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  expect(await screen.findByText(/notes.pdf: Try later/)).toBeTruthy();
  expect(navigate).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Retry attachments" }));
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith("/courses/course-1/posts/new-note"),
  );
  expect(
    fetchMock.mock.calls.filter(
      ([url, init]) =>
        url === "/api/v1/courses/course-1/posts" && init?.method === "POST",
    ),
  ).toHaveLength(1);
  expect(uploads).toBe(2);
});

it("retains an existing post's failed file after refreshing a successful sibling upload", async () => {
  const image = {
    id: "image-1",
    fileName: "diagram.png",
    mediaType: "image/png",
    sizeBytes: 3,
    createdAt: "2026-10-19T00:00:00Z",
    downloadUrl: "/api/v1/attachments/image-1/download",
  };
  const document = {
    ...image,
    id: "document-1",
    fileName: "notes.txt",
    mediaType: "text/plain",
    downloadUrl: "/api/v1/attachments/document-1/download",
  };
  let current = {
    ...post("p1", "Existing note"),
    type: "note",
    version: 1,
    attachments: [] as (typeof image)[],
  };
  let failSecond!: (value: Response) => void;
  const secondResponse = new Promise<Response>((resolve) => {
    failSecond = resolve;
  });
  let reads = 0;
  const uploads: { name: string; key: string }[] = [];
  stubFetch(
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/members/user-staff"))
        return json({ data: { role: "ta" } });
      if (url === "/api/v1/posts/p1/attachments" && init?.method === "POST") {
        const name = ((init.body as FormData).get("file") as File).name;
        uploads.push({
          name,
          key: (init.headers as Record<string, string>)["Idempotency-Key"],
        });
        if (uploads.length === 2) return secondResponse;
        current = {
          ...current,
          version: current.version + 1,
          attachments: [
            ...current.attachments,
            name === "diagram.png" ? image : document,
          ],
        };
        return json({ data: name === "diagram.png" ? image : document }, 201);
      }
      if (url === "/api/v1/posts/p1") {
        if (++reads > 1)
          await new Promise((resolve) => setTimeout(resolve, 25));
        return json({ data: current });
      }
      return page([current]);
    }),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Edit post" }));
  await user.upload(await screen.findByLabelText("Add files"), [
    new File(["x"], "diagram.png", { type: "image/png" }),
    new File(["y"], "notes.txt", { type: "text/plain" }),
  ]);
  await user.click(screen.getByRole("button", { name: "Save post" }));
  await screen.findByRole("img", { name: "diagram.png" });
  failSecond(
    json(
      { error: { code: "service_unavailable", message: "Retry second file" } },
      503,
    ),
  );
  expect(await screen.findByText(/notes.txt: Retry second file/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Retry attachments" }));
  expect(await screen.findByRole("link", { name: "notes.txt" })).toBeTruthy();
  expect(uploads.map((value) => value.name)).toEqual([
    "diagram.png",
    "notes.txt",
    "notes.txt",
  ]);
  expect(uploads[1].key).toBe(uploads[2].key);
});

it("shows post Edit for its author but keeps viewing attachments read-only", async () => {
  const current = {
    ...post("p1", "Editable note"),
    type: "note",
    version: 3,
    author: {
      userId: "author-1",
      displayName: "Ada",
      anonymous: false,
      deleted: false,
    },
  };
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/members/author-1"))
        return json({ data: { role: "student" } });
      if (url === "/api/v1/posts/p1") return json({ data: current });
      return page([current]);
    }),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="author-1"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByRole("heading", { name: "Editable note" });
  expect(screen.queryByLabelText("Add files")).toBeNull();
  await userEvent
    .setup()
    .click(await screen.findByRole("button", { name: "Edit post" }));
  expect(
    screen.getByRole("textbox", { name: "Post title" }).getAttribute("value"),
  ).toBe("Editable note");
  expect(screen.getByLabelText("Add files")).toBeTruthy();
  expect(screen.queryByRole("combobox", { name: "Post type" })).toBeNull();
});

it("keeps post edits local until Save, sends If-Match, and Cancel discards text", async () => {
  let current = {
    ...post("p1", "Original note"),
    type: "note",
    version: 3,
    author: {
      userId: "author-1",
      displayName: "Ada",
      anonymous: false,
      deleted: false,
    },
  };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/author-1"))
      return json({ data: { role: "student" } });
    if (url === "/api/v1/posts/p1") {
      if (init?.method === "PATCH")
        current = {
          ...current,
          ...JSON.parse(init.body as string),
          version: current.version + 1,
        };
      return json({ data: current });
    }
    return page([current]);
  });
  stubFetch(fetchMock);
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="author-1"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Edit post" }));
  await user.clear(screen.getByRole("textbox", { name: "Post title" }));
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "Discard me",
  );
  await user.click(screen.getByRole("button", { name: "Cancel editing" }));
  expect(current.title).toBe("Original note");
  await user.click(screen.getByRole("button", { name: "Edit post" }));
  expect(
    (screen.getByRole("textbox", { name: "Post title" }) as HTMLInputElement)
      .value,
  ).toBe("Original note");
  await user.clear(screen.getByRole("textbox", { name: "Post title" }));
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "Updated note",
  );
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH"),
  ).toHaveLength(0);
  await user.click(screen.getByRole("button", { name: "Save post" }));
  await screen.findByRole("heading", { name: "Updated note" });
  const writes = fetchMock.mock.calls.filter(
    ([, init]) => init?.method === "PATCH",
  );
  expect(writes).toHaveLength(1);
  expect(writes[0][1]?.headers).toMatchObject({
    "If-Match": '"v3"',
    "X-CSRF-Token": "csrf",
  });
  expect(JSON.parse(writes[0][1]?.body as string)).not.toHaveProperty("type");
  expect(screen.queryByLabelText("Add files")).toBeNull();
});

it("retains a failed post draft and requires explicit latest-version review after conflict", async () => {
  let current = { ...post("p1", "Original"), type: "note", version: 3 };
  let attempts = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/staff")) return json({ data: { role: "ta" } });
    if (url === "/api/v1/posts/p1") {
      if (init?.method === "PATCH") {
        attempts++;
        if (attempts === 1)
          return json(
            { error: { code: "network_failure", message: "Try again later" } },
            503,
          );
        if (attempts === 2) {
          current = { ...current, title: "Remote update", version: 4 };
          return json(
            {
              error: {
                code: "version_conflict",
                message: "Post version has changed",
              },
            },
            412,
          );
        }
        current = {
          ...current,
          ...JSON.parse(init.body as string),
          version: 5,
        };
      }
      return json({ data: current });
    }
    return page([current]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="staff"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Edit post" }));
  const title = screen.getByRole("textbox", { name: "Post title" });
  await user.clear(title);
  await user.click(screen.getByRole("button", { name: "Save post" }));
  expect(
    await screen.findByText("Post title must be between 1 and 200 characters."),
  ).toBeTruthy();
  expect(attempts).toBe(0);
  await user.type(title, "Local draft");
  await user.click(screen.getByRole("button", { name: "Save post" }));
  expect(await screen.findByText("Try again later")).toBeTruthy();
  expect((title as HTMLInputElement).value).toBe("Local draft");
  await user.click(screen.getByRole("button", { name: "Save post" }));
  await user.click(
    await screen.findByRole("button", { name: "Review latest post" }),
  );
  expect(
    await screen.findByRole("heading", { name: "Remote update" }),
  ).toBeTruthy();
  expect((title as HTMLInputElement).value).toBe("Local draft");
  await user.click(screen.getByRole("button", { name: "Save post" }));
  await screen.findByRole("heading", { name: "Local draft" });
  const writes = fetchMock.mock.calls.filter(
    ([, init]) => init?.method === "PATCH",
  );
  expect(
    writes.map(
      ([, init]) => (init?.headers as Record<string, string>)["If-Match"],
    ),
  ).toEqual(['"v3"', '"v3"', '"v4"']);
});

it.each([
  ["student", "active", "other", "none"],
  ["student", "active", null, "none"],
  ["ta", "archived", "author", "none"],
  ["instructor", "active", "author", "confirmed"],
])(
  "keeps post read-only for %s in %s with author %s and duplicate %s",
  async (role, status, authorId, duplicateStatus) => {
    const current = {
      ...post("p1", "Read-only note"),
      type: "note",
      version: 1,
      duplicateStatus,
      author: {
        userId: authorId,
        displayName: "Anonymous",
        anonymous: true,
        deleted: false,
      },
    };
    stubFetch(
      vi.fn(async (url: string) => {
        if (url.endsWith("/members/author")) return json({ data: { role } });
        if (url === "/api/v1/posts/p1") return json({ data: current });
        return page([current]);
      }),
    );
    renderWithFilters(
      <Discussion
        courseId={course.id}
        course={{ ...course, status: status as "active" | "archived" }}
        csrfToken="csrf"
        userId="author"
        postId="p1"
        onNavigate={vi.fn()}
      />,
    );
    await screen.findByRole("heading", { name: "Read-only note" });
    expect(screen.queryByRole("button", { name: "Edit post" })).toBeNull();
    expect(screen.queryByLabelText("Add files")).toBeNull();
  },
);

it("removes files only in Edit and overwrites remote text only on explicit Save", async () => {
  const file = {
    id: "file-1",
    fileName: "notes.txt",
    mediaType: "text/plain",
    sizeBytes: 3,
    createdAt: "2026-10-19",
    downloadUrl: "/file",
  };
  let current = {
    ...post("p1", "Note"),
    type: "note",
    version: 3,
    attachments: [file],
  };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/staff"))
      return json({ data: { role: "instructor" } });
    if (url === "/api/v1/attachments/file-1" && init?.method === "DELETE") {
      current = {
        ...current,
        title: "Remote edit",
        bodyMarkdown: "Remote body",
        version: 5,
        attachments: [],
      };
      return new Response(null, { status: 204 });
    }
    if (url === "/api/v1/posts/p1") {
      if (init?.method === "PATCH")
        current = {
          ...current,
          ...JSON.parse(init.body as string),
          version: 6,
        };
      return json({ data: current });
    }
    return page([current]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="staff"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByRole("link", { name: "notes.txt" });
  expect(screen.queryByRole("button", { name: "Remove notes.txt" })).toBeNull();
  await user.click(await screen.findByRole("button", { name: "Edit post" }));
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    " draft",
  );
  await user.click(screen.getByRole("button", { name: "Remove notes.txt" }));
  await waitFor(() =>
    expect(screen.queryByRole("link", { name: "notes.txt" })).toBeNull(),
  );
  expect(
    (screen.getByRole("textbox", { name: "Post title" }) as HTMLInputElement)
      .value,
  ).toBe("Note draft");
  expect(current.title).toBe("Remote edit");
  expect(current.bodyMarkdown).toBe("Remote body");
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH"),
  ).toHaveLength(0);
  expect(
    screen.queryByRole("button", { name: "Review latest post" }),
  ).toBeNull();
  await user.click(screen.getByRole("button", { name: "Save post" }));
  await screen.findByRole("heading", { name: "Note draft" });
  const write = fetchMock.mock.calls.find(
    ([, init]) => init?.method === "PATCH",
  );
  expect(write?.[1]?.headers).toMatchObject({ "If-Match": '"v5"' });
  expect(JSON.parse(write?.[1]?.body as string)).toMatchObject({
    title: "Note draft",
    bodyMarkdown: post("p1", "Note").bodyMarkdown,
  });
});

it("saves text before files and retains text typed during uploads for the next versioned Save", async () => {
  let current = {
    ...post("p1", "Original"),
    type: "note",
    version: 3,
    attachments: [] as {
      id: string;
      fileName: string;
      mediaType: string;
      sizeBytes: number;
      createdAt: string;
      downloadUrl: string;
    }[],
  };
  let finishUpload!: () => void;
  const uploading = new Promise<void>((resolve) => {
    finishUpload = resolve;
  });
  const writes: { version: string; title: string }[] = [];
  stubFetch(
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/members/staff")) return json({ data: { role: "ta" } });
      if (url === "/api/v1/posts/p1/attachments" && init?.method === "POST") {
        expect(current.title).toBe("First saved text");
        await uploading;
        const file = {
          id: "f1",
          fileName: "notes.txt",
          mediaType: "text/plain",
          sizeBytes: 2,
          createdAt: "2026-10-19",
          downloadUrl: "/file",
        };
        current = {
          ...current,
          version: current.version + 1,
          attachments: [file],
        };
        return json({ data: file }, 201);
      }
      if (url === "/api/v1/posts/p1") {
        if (init?.method === "PATCH") {
          const input = JSON.parse(init.body as string);
          writes.push({
            version: (init.headers as Record<string, string>)["If-Match"],
            title: input.title,
          });
          current = { ...current, ...input, version: current.version + 1 };
        }
        return json({ data: current });
      }
      return page([current]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="staff"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Edit post" }));
  const title = screen.getByRole("textbox", { name: "Post title" });
  await user.clear(title);
  await user.type(title, "First saved text");
  await user.upload(
    screen.getByLabelText("Add files"),
    new File(["hi"], "notes.txt", { type: "text/plain" }),
  );
  await user.click(screen.getByRole("button", { name: "Save post" }));
  await waitFor(() => expect(writes).toHaveLength(1));
  await user.clear(title);
  await user.type(title, "Typed during upload");
  await act(async () => finishUpload());
  await screen.findByRole("link", { name: "notes.txt" });
  expect((title as HTMLInputElement).value).toBe("Typed during upload");
  await user.click(screen.getByRole("button", { name: "Save post" }));
  await screen.findByRole("heading", { name: "Typed during upload" });
  expect(writes).toEqual([
    { version: '"v3"', title: "First saved text" },
    { version: '"v5"', title: "Typed during upload" },
  ]);
});

it("guards unsaved post edits when opening Create or switching duplicate views", async () => {
  const current = { ...post("p1", "Note"), type: "note", version: 1 };
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/members/staff")) return json({ data: { role: "ta" } });
      if (url === "/api/v1/posts/p1") return json({ data: current });
      return page([current]);
    }),
  );
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="staff"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Edit post" }));
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    " unsaved",
  );
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  expect(confirm).toHaveBeenCalledWith("Discard your unsaved post edits?");
  expect(
    (screen.getByRole("textbox", { name: "Post title" }) as HTMLInputElement)
      .value,
  ).toBe("Note unsaved");
  await user.click(duplicateChoice());
  expect(
    (screen.getByRole("textbox", { name: "Post title" }) as HTMLInputElement)
      .value,
  ).toBe("Note unsaved");
});

it("returns an active editor to read-only viewing when the course is archived", async () => {
  const current = { ...post("p1", "Archived note"), type: "note", version: 1 };
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/members/staff")) return json({ data: { role: "ta" } });
      if (url === "/api/v1/posts/p1") return json({ data: current });
      return page([current]);
    }),
  );
  const props = {
    courseId: course.id,
    csrfToken: "csrf",
    userId: "staff",
    postId: "p1",
    onNavigate: vi.fn(),
  };
  const view = renderWithFilters(<Discussion {...props} course={course} />);
  await userEvent
    .setup()
    .click(await screen.findByRole("button", { name: "Edit post" }));
  view.rerender(
    <Discussion {...props} course={{ ...course, status: "archived" }} />,
  );
  expect(
    await screen.findByRole("heading", { name: "Archived note" }),
  ).toBeTruthy();
  expect(screen.queryByRole("textbox", { name: "Post title" })).toBeNull();
  expect(screen.queryByLabelText("Add files")).toBeNull();
});

it.each(["question", "note"])(
  "places %s Edit in the post actions toolbar before the body",
  async (type) => {
    const current = { ...post("p1", "Readable post"), type, version: 1 };
    stubFetch(
      vi.fn(async (url: string) => {
        if (url.endsWith("/members/staff"))
          return json({ data: { role: "ta" } });
        if (url === "/api/v1/posts/p1") return json({ data: current });
        if (url.endsWith("/answers")) return json({ data: [] });
        if (url.endsWith("/followups"))
          return json({ data: [], meta: { total: 0, nextCursor: null } });
        return page([current]);
      }),
    );
    renderWithFilters(
      <Discussion
        courseId={course.id}
        course={course}
        csrfToken="csrf"
        userId="staff"
        postId="p1"
        onNavigate={vi.fn()}
      />,
    );
    const edit = await screen.findByRole("button", { name: "Edit post" });
    const article = edit.closest("article")!;
    const body = article.querySelector(".post-markdown")!;
    expect(edit.closest('[aria-label="Post actions"]')).toBeTruthy();
    expect(
      edit.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      edit.compareDocumentPosition(
        within(article).getByRole("group", { name: "Staff actions" }),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByLabelText("Add files")).toBeNull();
  },
);

it("lets staff compose a poll with its options", async () => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/user-staff"))
      return json({ data: { role: "ta" } });
    if (init?.method === "POST")
      return json(
        { data: { ...post("poll-1", "Review time"), type: "poll" } },
        201,
      );
    return page([]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  const onNavigate = vi.fn();
  const { rerender } = renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={onNavigate}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const type = screen.getByRole("combobox", { name: "Post type" });
  await waitFor(() =>
    expect(within(type).queryByRole("option", { name: "Poll" })).toBeTruthy(),
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Visibility" }),
    "staff",
  );
  await user.selectOptions(type, "poll");
  rerender(
    <Discussion
      courseId={course.id}
      course={{ ...course, allowPrivatePosting: false }}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={onNavigate}
    />,
  );
  expect(
    screen.queryByRole("button", { name: "Switch to entire class" }),
  ).toBeNull();
  await user.selectOptions(type, "note");
  expect(
    screen.getByRole("button", { name: "Switch to entire class" }),
  ).toBeTruthy();
  await user.selectOptions(type, "poll");
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "Review time",
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post body" }),
    "Pick one",
  );
  await user.type(screen.getByRole("textbox", { name: "Option 1" }), "Monday");
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  expect((await screen.findByRole("alert")).textContent).toBe(
    "A poll needs at least 2 options.",
  );
  await user.type(screen.getByRole("textbox", { name: "Option 2" }), "Tuesday");
  await user.click(screen.getByRole("button", { name: "+ Add option" }));
  await user.type(screen.getByRole("textbox", { name: "Option 3" }), "Friday");
  await user.click(screen.getByRole("button", { name: "Remove option 3" }));
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(([, init]) => init?.method === "POST"),
    ).toBe(true),
  );
  const create = fetchMock.mock.calls.find(
    ([, init]) => init?.method === "POST",
  )!;
  expect(JSON.parse(create[1]?.body as string)).toMatchObject({
    type: "poll",
    options: [{ label: "Monday" }, { label: "Tuesday" }],
  });
  expect(JSON.parse(create[1]?.body as string)).not.toHaveProperty("private");
}, 30_000);

it("sends advanced poll configuration from the staff composer", async () => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/user-staff"))
      return json({ data: { role: "ta" } });
    if (init?.method === "POST")
      return json({ data: { ...post("poll-2", "Review"), type: "poll" } }, 201);
    return page([]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const type = screen.getByRole("combobox", { name: "Post type" });
  await waitFor(() =>
    expect(within(type).queryByRole("option", { name: "Poll" })).toBeTruthy(),
  );
  await user.selectOptions(type, "poll");
  const release = screen.getByRole("combobox", { name: "Results release" });
  expect((release as HTMLSelectElement).value).toBe("live");
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Selection mode" }),
    "multiple",
  );
  expect((release as HTMLSelectElement).value).toBe("manual");
  expect(within(release).queryByRole("option", { name: "Live" })).toBeNull();
  await user.clear(
    screen.getByRole("spinbutton", { name: "Maximum selections" }),
  );
  await user.type(
    screen.getByRole("spinbutton", { name: "Maximum selections" }),
    "2",
  );
  await user.selectOptions(release, "automatic");
  await user.type(
    screen.getByRole("textbox", { name: "Results explanation (optional)" }),
    "After closing",
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "Review",
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post body" }),
    "Choose times",
  );
  await user.type(screen.getByRole("textbox", { name: "Option 1" }), "Monday");
  await user.type(screen.getByRole("textbox", { name: "Option 2" }), "Tuesday");
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(([, init]) => init?.method === "POST"),
    ).toBe(true),
  );
  const create = fetchMock.mock.calls.find(
    ([, init]) => init?.method === "POST",
  )!;
  expect(JSON.parse(create[1]?.body as string)).toMatchObject({
    selectionMode: "multiple",
    maxSelections: 2,
    releaseMode: "automatic",
    explanation: "After closing",
  });
}, 30_000);

it("retries the same poll create after its deadline with its original key", async () => {
  let creates = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/user-staff"))
      return json({ data: { role: "ta" } });
    if (init?.method === "POST") {
      creates += 1;
      return creates === 1
        ? json(
            { error: { code: "service_unavailable", message: "Retry" } },
            503,
          )
        : json(
            { data: { ...post("poll-retry", "Review"), type: "poll" } },
            201,
          );
    }
    return page([]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const type = screen.getByRole("combobox", { name: "Post type" });
  await waitFor(() =>
    expect(within(type).queryByRole("option", { name: "Poll" })).toBeTruthy(),
  );
  await user.selectOptions(type, "poll");
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "Review",
  );
  await user.type(screen.getByRole("textbox", { name: "Post body" }), "Choose");
  await user.type(screen.getByRole("textbox", { name: "Option 1" }), "A");
  await user.type(screen.getByRole("textbox", { name: "Option 2" }), "B");
  fireEvent.change(screen.getByLabelText("Close time (optional)"), {
    target: { value: "2099-01-01T12:00" },
  });
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  await screen.findByRole("alert");
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2100-01-01T00:00:00Z"));
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  await waitFor(() => expect(creates).toBe(2));
  const posts = fetchMock.mock.calls.filter(
    ([, init]) => init?.method === "POST",
  );
  expect(posts[1]![1]?.body).toBe(posts[0]![1]?.body);
  expect(
    (posts[1]![1]?.headers as Record<string, string>)["Idempotency-Key"],
  ).toBe((posts[0]![1]?.headers as Record<string, string>)["Idempotency-Key"]);
}, 30_000);

it("lets staff post a note as a non-anonymous announcement", async () => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/user-staff"))
      return json({ data: { role: "ta" } });
    if (init?.method === "POST")
      return json({ data: { ...post("a-1", "Moved"), type: "note" } }, 201);
    return page([]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  const onNavigate = vi.fn();
  const { rerender } = renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={onNavigate}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Post type" }),
    "note",
  );
  const anonymous = screen.getByRole("checkbox", { name: "Post anonymously" });
  await user.click(anonymous);
  const announce = await screen.findByRole("checkbox", {
    name: "Post as announcement (pinned; email sent to subscribers)",
  });
  await user.click(announce);
  expect((anonymous as HTMLInputElement).disabled).toBe(true);
  expect((anonymous as HTMLInputElement).checked).toBe(false);
  rerender(
    <Discussion
      courseId={course.id}
      course={{ ...course, allowAnonymousPosting: false }}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={onNavigate}
    />,
  );
  expect(
    screen.queryByRole("button", { name: "Switch to named post" }),
  ).toBeNull();
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Post type" }),
    "question",
  );
  expect(
    screen.getByRole("button", { name: "Switch to named post" }),
  ).toBeTruthy();
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Post type" }),
    "note",
  );
  await user.type(screen.getByRole("textbox", { name: "Post title" }), "Moved");
  await user.type(
    screen.getByRole("textbox", { name: "Post body" }),
    "Thursday",
  );
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(([, init]) => init?.method === "POST"),
    ).toBe(true),
  );
  const create = fetchMock.mock.calls.find(
    ([, init]) => init?.method === "POST",
  )!;
  expect(JSON.parse(create[1]?.body as string)).toMatchObject({
    type: "note",
    announcement: true,
    anonymous: false,
  });
}, 30_000);

it("offers students neither polls nor announcements, and badges announcements", async () => {
  stubFetch(
    vi.fn(async () =>
      page([
        {
          ...post("a-1", "Office hours moved"),
          type: "note",
          announcement: true,
          pinned: true,
        },
      ]),
    ),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  const card = (await screen.findByText("Office hours moved")).closest(
    "li, article, a",
  )!;
  expect(card.textContent).toContain("Announcement");
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const type = screen.getByRole("combobox", { name: "Post type" });
  expect(within(type).queryByRole("option", { name: "Poll" })).toBeNull();
  await user.selectOptions(type, "note");
  expect(
    screen.queryByRole("checkbox", {
      name: "Post as announcement (pinned; email sent to subscribers)",
    }),
  ).toBeNull();
});

it("follows and unfollows a post from its detail", async () => {
  let following = false;
  const calls: { url: string; init?: RequestInit }[] = [];
  stubFetch(
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url === "/api/v1/posts/p1/follow") {
        following = init?.method === "PUT";
        return json({ data: { following } });
      }
      if (url === "/api/v1/posts/p1")
        return json({ data: { ...post("p1", "Follow me"), following } });
      if (url.endsWith("/answers")) return json({ data: [] });
      return page([{ ...post("p1", "Follow me"), following }]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      postId="p1"
      onNavigate={vi.fn()}
    />,
  );
  const follow = await screen.findByRole("button", { name: "Follow" });
  expect(follow.getAttribute("aria-pressed")).toBe("false");
  await user.click(follow);
  const followed = await screen.findByRole("button", { name: "Following" });
  expect(followed.getAttribute("aria-pressed")).toBe("true");
  const put = calls.find((call) => call.init?.method === "PUT")!;
  expect(put.url).toBe("/api/v1/posts/p1/follow");
  expect(put.init?.headers).toMatchObject({ "X-CSRF-Token": "csrf" });
  await user.click(followed);
  await screen.findByRole("button", { name: "Follow" });
  expect(calls.some((call) => call.init?.method === "DELETE")).toBe(true);
});

it("marks unread posts in the feed, clears one on opening, and marks all read", async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  stubFetch(
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/read-marks"))
        return new Response(null, { status: 204 });
      return page([
        { ...post("p1", "Fresh answer"), unread: true },
        { ...post("p2", "Also new"), unread: true },
        { ...post("p3", "Seen already"), unread: false },
      ]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  const link = (title: string) =>
    screen.getByRole("link", { name: new RegExp(title) });
  await screen.findByText("Fresh answer");
  expect(link("Fresh answer").textContent).toContain("Unread:");
  expect(link("Seen already").textContent).not.toContain("Unread:");
  expect(screen.getByText("2 unread")).toBeTruthy();
  // The unread summary sits in the status row above, not within, the list.
  expect(
    within(screen.getByRole("region", { name: "Post listings" })).queryByRole(
      "button",
      { name: "Mark all read" },
    ),
  ).toBeNull();

  await user.click(link("Fresh answer"));
  expect(link("Fresh answer").textContent).not.toContain("Unread:");
  expect(link("Also new").textContent).toContain("Unread:");

  await user.click(screen.getByRole("button", { name: "Mark all read" }));
  await waitFor(() =>
    expect(link("Also new").textContent).not.toContain("Unread:"),
  );
  expect(screen.queryByRole("button", { name: "Mark all read" })).toBeNull();
  const mark = calls.find((call) => call.url.endsWith("/read-marks"))!;
  expect(mark.url).toBe(`/api/v1/courses/${course.id}/read-marks`);
  expect(mark.init).toMatchObject({
    method: "POST",
    headers: expect.objectContaining({ "X-CSRF-Token": "csrf" }),
  });
});

it("posts privately to staff and turns off the announcement option meanwhile", async () => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/user-staff"))
      return json({ data: { role: "ta" } });
    if (init?.method === "POST")
      return json(
        { data: { ...post("x-1", "Grade"), type: "note", private: true } },
        201,
      );
    return page([]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Post type" }),
    "note",
  );
  const announce = await screen.findByRole("checkbox", {
    name: "Post as announcement (pinned; email sent to subscribers)",
  });
  await user.click(announce);
  const visibility = screen.getByRole("combobox", { name: "Visibility" });
  expect((visibility as HTMLSelectElement).value).toBe("course");
  expect(
    screen.getByRole("option", { name: "Public — everyone in course" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("option", {
      name: "Private — only you and current instructors/TAs",
    }),
  ).toBeTruthy();
  await user.selectOptions(visibility, "staff");
  expect((announce as HTMLInputElement).disabled).toBe(true);
  expect((announce as HTMLInputElement).checked).toBe(false);
  await user.type(screen.getByRole("textbox", { name: "Post title" }), "Grade");
  await user.type(screen.getByRole("textbox", { name: "Post body" }), "Lab 3");
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(([, init]) => init?.method === "POST"),
    ).toBe(true),
  );
  const create = fetchMock.mock.calls.find(
    ([, init]) => init?.method === "POST",
  )!;
  const body = JSON.parse(create[1]?.body as string);
  expect(body).toMatchObject({ type: "note", private: true });
  expect(body).not.toHaveProperty("announcement");
}, 30_000);

it("offers no private visibility choice for polls", async () => {
  stubFetch(
    vi.fn(async (url: string) =>
      url.endsWith("/members/user-staff")
        ? json({ data: { role: "ta" } })
        : page([]),
    ),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  expect(screen.getByRole("combobox", { name: "Visibility" })).toBeTruthy();
  await user.selectOptions(
    await screen.findByRole("combobox", { name: "Post type" }),
    "poll",
  );
  expect(screen.queryByRole("combobox", { name: "Visibility" })).toBeNull();
});

it("badges private posts and lists them with the Private filter", async () => {
  const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () =>
    page([{ ...post("x-1", "Regrade please"), private: true }]),
  );
  stubFetch(fetchMock);
  const user = userEvent.setup();
  mockDesktopViewport();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  const card = (await screen.findByText("Regrade please")).closest("a")!;
  expect(within(card).getByText("Private")).toBeTruthy();
  await user.click(filterChoice("Show", "private"));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).includes("private=true"),
      ),
    ).toBe(true),
  );
});

it("shows the private notice and lets the author make the post public after confirming", async () => {
  let isPrivate = true;
  let version = 2;
  const calls: { url: string; init?: RequestInit }[] = [];
  const current = () => ({
    ...post("x-1", "Regrade please"),
    author: {
      userId: "user-1",
      displayName: "Ada",
      anonymous: false,
      deleted: false,
    },
    anonymous: false,
    private: isPrivate,
    version,
  });
  stubFetch(
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/members/user-1"))
        return json({ data: { role: "student" } });
      if (url === "/api/v1/posts/x-1" && init?.method === "PATCH") {
        isPrivate = false;
        version += 1;
        return json({ data: current() });
      }
      if (url === "/api/v1/posts/x-1") return json({ data: current() });
      if (url.endsWith("/answers")) return json({ data: [] });
      return page([current()]);
    }),
  );
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-1"
      postId="x-1"
      onNavigate={vi.fn()}
    />,
  );
  expect(
    await screen.findByText("Only you and course staff can see this."),
  ).toBeTruthy();
  const publish = screen.getByRole("button", { name: "Make public" });
  await user.click(publish);
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(calls.some((call) => call.init?.method === "PATCH")).toBe(false);
  confirm.mockReturnValue(true);
  await user.click(publish);
  await waitFor(() =>
    expect(
      screen.queryByText("Only you and course staff can see this."),
    ).toBeNull(),
  );
  const patch = calls.find((call) => call.init?.method === "PATCH")!;
  expect(patch.init?.headers).toMatchObject({
    "If-Match": '"v2"',
    "X-CSRF-Token": "csrf",
  });
  expect(patch.init?.body).toBe(JSON.stringify({ private: false }));
  const row = screen.getByRole("link", { name: /Regrade please/ });
  expect(within(row).queryByText("Private")).toBeNull();
});

it("hides Make public from a student who is not the author", async () => {
  stubFetch(
    vi.fn(async (url: string) => {
      if (url.endsWith("/members/user-2"))
        return json({ data: { role: "student" } });
      // Staff and the author are the only readers, so this is defensive only.
      if (url === "/api/v1/posts/x-1")
        return json({
          data: { ...post("x-1", "Regrade please"), private: true },
        });
      if (url.endsWith("/answers")) return json({ data: [] });
      return page([]);
    }),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-2"
      postId="x-1"
      onNavigate={vi.fn()}
    />,
  );
  expect(
    await screen.findByText("Only the author and course staff can see this."),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Make public" })).toBeNull();
});

it("shows the unresolved count on question cards and gives staff an Unresolved filter", async () => {
  const fetchMock = vi.fn<(url: string) => Promise<Response>>(async (url) =>
    url.endsWith("/members/user-staff")
      ? json({ data: { role: "ta" } })
      : page([{ ...post("q-1", "Needs replies"), unresolvedFollowups: 2 }]),
  );
  stubFetch(fetchMock);
  mockDesktopViewport();
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={vi.fn()}
    />,
  );
  const card = (await screen.findByText("Needs replies")).closest("a")!;
  expect(within(card).getByText("2 unresolved")).toBeTruthy();
  await waitFor(() => expect(choiceLabels("Show")).toContain("Unresolved"));
  await user.click(filterChoice("Show", "unresolved"));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).includes("unresolvedFollowups=true"),
      ),
    ).toBe(true),
  );
});

it("offers students no Unresolved filter and shows no badge without unresolved discussions", async () => {
  stubFetch(
    vi.fn(async () =>
      page([{ ...post("q-1", "All settled"), unresolvedFollowups: 0 }]),
    ),
  );
  mockDesktopViewport();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  const card = (await screen.findByText("All settled")).closest("a")!;
  expect(card.textContent).not.toContain("unresolved");
  expect(choiceLabels("Show")).not.toContain("Unresolved");
});

it("automatically restores the one saved draft over a suggested search title", async () => {
  const saved = {
    courseId: course.id,
    content: {
      type: "question",
      title: "Saved question",
      bodyMarkdown: "Saved body",
      anonymous: false,
      tags: ["physics"],
    },
    updatedAt: "2026-01-01",
    version: 3,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/post-draft"))
        return new Response(JSON.stringify({ data: saved }), {
          headers: { "Content-Type": "application/json", ETag: '"v3"' },
        });
      return page([]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      query="Search title"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText(/No posts/);
  await user.click(screen.getByRole("button", { name: /Ask.*question/i }));
  expect(
    await screen.findByText("Saved draft restored for this course."),
  ).toBeTruthy();
  expect(screen.getByRole("textbox", { name: "Post title" })).toHaveProperty(
    "value",
    "Saved question",
  );
  expect(
    screen.getByRole("textbox", { name: "Post body" }).textContent,
  ).toContain("Saved body");
});

it("keeps a failed initial draft load locked until retry restores the draft", async () => {
  let reads = 0;
  let resolveRetry!: (response: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (!url.endsWith("/post-draft")) return page([]);
      reads++;
      if (reads === 1)
        return json({ error: { message: "Temporarily unavailable" } }, 503);
      return new Promise<Response>((resolve) => {
        resolveRetry = resolve;
      });
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText(/No posts/);
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  const retry = await screen.findByRole("button", {
    name: "Retry loading draft",
  });
  expect(retry).toHaveProperty("disabled", false);
  expect(screen.getByRole("textbox", { name: "Post title" })).toHaveProperty(
    "disabled",
    true,
  );
  await user.click(retry);
  expect(retry).toHaveProperty("disabled", true);
  fireEvent.click(retry);
  expect(reads).toBe(2);
  expect(screen.getByRole("textbox", { name: "Post title" })).toHaveProperty(
    "disabled",
    true,
  );
  await act(async () => {
    resolveRetry(
      new Response(
        JSON.stringify({
          data: {
            courseId: course.id,
            content: {
              type: "question",
              title: "Saved title",
              bodyMarkdown: "Saved body",
              anonymous: false,
              tags: [],
            },
            updatedAt: "2026-01-01",
            version: 2,
          },
        }),
        { headers: { "Content-Type": "application/json", ETag: '"v2"' } },
      ),
    );
  });
  await screen.findByText("Saved draft restored for this course.");
  expect(screen.getByRole("textbox", { name: "Post title" })).toHaveProperty(
    "value",
    "Saved title",
  );
  expect(screen.getByRole("textbox", { name: "Post title" })).toHaveProperty(
    "disabled",
    false,
  );
  expect(reads).toBe(2);
});

it.each(["GET", "PUT"])(
  "retains conflict recovery and local text after overwrite %s fails",
  async (failedMethod) => {
    let writes = 0;
    let reads = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (!url.endsWith("/post-draft")) return page([]);
        if (!init?.method || init.method === "GET") {
          reads++;
          if (failedMethod === "GET" && reads === 2)
            return json({ error: { message: "Temporarily unavailable" } }, 503);
          return new Response(
            JSON.stringify({
              data: {
                courseId: course.id,
                content: null,
                updatedAt: null,
                version: 1,
              },
            }),
            { headers: { "Content-Type": "application/json", ETag: '"v1"' } },
          );
        }
        writes++;
        if (writes === 1)
          return json({ error: { message: "Changed elsewhere" } }, 412);
        if (failedMethod === "PUT" && writes === 2)
          return json({ error: { message: "Temporarily unavailable" } }, 503);
        expect(init.headers).toMatchObject({ "If-Match": '"v1"' });
        return new Response(
          JSON.stringify({
            data: {
              courseId: course.id,
              content: JSON.parse(String(init.body)).content,
              updatedAt: "2026-01-01",
              version: 2,
            },
          }),
          { headers: { "Content-Type": "application/json", ETag: '"v2"' } },
        );
      }),
    );
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = userEvent.setup();
    renderWithFilters(
      <Discussion
        courseId={course.id}
        course={course}
        csrfToken="csrf"
        onNavigate={vi.fn()}
      />,
    );
    await screen.findByText(/No posts/);
    await user.click(
      screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
    );
    const title = screen.getByRole("textbox", { name: "Post title" });
    await user.type(title, "Local title");
    await screen.findByText(/This draft changed elsewhere/);
    await user.click(
      screen.getByRole("button", { name: "Overwrite saved draft" }),
    );
    await screen.findByText(/Draft not saved: Temporarily unavailable/);
    expect(title).toHaveProperty("value", "Local title");
    expect(
      screen.getByRole("button", { name: "Overwrite saved draft" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Reload saved draft" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Retry draft save" }),
    ).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Overwrite saved draft" }),
    );
    await screen.findByText("Draft saved.");
    expect(title).toHaveProperty("value", "Local title");
    expect(writes).toBe(failedMethod === "PUT" ? 3 : 2);
  },
);

it("offers draft conflict recovery when publishing with a stale version", async () => {
  const content = {
    type: "question",
    title: "Local title",
    bodyMarkdown: "Local body",
    anonymous: false,
    tags: [],
  };
  let publishes = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/post-draft"))
        return new Response(
          JSON.stringify({
            data: {
              courseId: course.id,
              content,
              updatedAt: "2026-01-01",
              version: 2,
            },
          }),
          { headers: { "Content-Type": "application/json", ETag: '"v2"' } },
        );
      if (url.endsWith("/posts") && init?.method === "POST") {
        publishes++;
        expect(JSON.parse(String(init.body)).draftVersion).toBe(2);
        return json({ error: { message: "Draft changed elsewhere" } }, 412);
      }
      return page([]);
    }),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText(/No posts/);
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await screen.findByText("Saved draft restored for this course.");
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  await screen.findByText(/This draft changed elsewhere/);
  expect(screen.getByRole("textbox", { name: "Post title" })).toHaveProperty(
    "value",
    "Local title",
  );
  expect(
    screen.getByRole("button", { name: "Reload saved draft" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Overwrite saved draft" }),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: "Publish post" })).toHaveProperty(
    "disabled",
    true,
  );
  expect(publishes).toBe(1);
});

it("offers draft conflict recovery when discard uses a stale version", async () => {
  const content = {
    type: "question",
    title: "Local title",
    bodyMarkdown: "Local body",
    anonymous: false,
    tags: [],
  };
  let deletes = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/post-draft")) {
        if (init?.method === "DELETE") {
          deletes++;
          expect(init.headers).toMatchObject({ "If-Match": '"v2"' });
          return json({ error: { message: "Draft changed elsewhere" } }, 412);
        }
        return new Response(
          JSON.stringify({
            data: {
              courseId: course.id,
              content,
              updatedAt: "2026-01-01",
              version: 2,
            },
          }),
          { headers: { "Content-Type": "application/json", ETag: '"v2"' } },
        );
      }
      return page([]);
    }),
  );
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText(/No posts/);
  await user.click(
    screen.getByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await screen.findByText("Saved draft restored for this course.");
  await user.click(screen.getByRole("button", { name: "Discard draft" }));
  await screen.findByText(/This draft changed elsewhere/);
  expect(screen.getByRole("textbox", { name: "Post title" })).toHaveProperty(
    "value",
    "Local title",
  );
  expect(
    screen.getByRole("button", { name: "Reload saved draft" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Overwrite saved draft" }),
  ).toBeTruthy();
  expect(deletes).toBe(1);
});

it.each([
  ["question", false, true],
  ["poll", false, true],
  ["note", false, false],
  ["note", true, false],
])(
  "shows a staff lock control for %s announcement=%s only when eligible",
  async (type, announcement, canLock) => {
    const current = {
      ...post("a", "Post detail"),
      type,
      announcement,
      discussionLocked: false,
      version: 1,
      ...(type === "poll" ? { options: [], totalVotes: 0 } : {}),
    };
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/members/staff")) return json({ data: { role: "ta" } });
      if (url === "/api/v1/posts/a") return json({ data: current });
      if (url.endsWith("/answers")) return json({ data: [] });
      return page([current]);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderWithFilters(
      <Discussion
        courseId={course.id}
        course={course}
        csrfToken="csrf"
        userId="staff"
        postId="a"
        onNavigate={vi.fn()}
      />,
    );
    await screen.findByRole("heading", { name: "Post detail" });
    await screen.findByRole("button", { name: "Pin" });
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Lock discussion" }) !== null,
      ).toBe(canLock),
    );
  },
);

it.each(["success", "failure"])(
  "keeps the new post visible when a pending discussion lock finishes with %s",
  async (outcome) => {
    let finishLock!: (response: Response) => void;
    const pendingLock = new Promise<Response>((resolve) => {
      finishLock = resolve;
    });
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/members/staff")) return json({ data: { role: "ta" } });
      if (url === "/api/v1/posts/a/discussion-lock" && init?.method === "PUT")
        return pendingLock;
      if (url === "/api/v1/posts/a")
        return json({ data: { ...post("a", "First post"), version: 1 } });
      if (url === "/api/v1/posts/b")
        return json({ data: { ...post("b", "Second post"), version: 1 } });
      if (url.endsWith("/answers")) return json({ data: [] });
      return page([
        { ...post("a", "First post"), version: 1 },
        { ...post("b", "Second post"), version: 1 },
      ]);
    });
    vi.stubGlobal("fetch", fetchMock);
    const props = {
      courseId: course.id,
      course,
      csrfToken: "csrf",
      userId: "staff",
      onNavigate: vi.fn(),
    };
    const user = userEvent.setup();
    const view = renderWithFilters(<Discussion {...props} postId="a" />);
    await screen.findByRole("heading", { name: "First post" });
    await user.click(
      await screen.findByRole("button", { name: "Lock discussion" }),
    );
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            url === "/api/v1/posts/a/discussion-lock" && init?.method === "PUT",
        ),
      ).toBe(true),
    );
    view.rerender(<Discussion {...props} postId="b" />);
    await screen.findByRole("heading", { name: "Second post" });
    await act(async () => {
      finishLock(
        outcome === "success"
          ? json({
              data: {
                ...post("a", "First post"),
                version: 2,
                discussionLocked: true,
              },
            })
          : json({ error: { message: "Version conflict" } }, 412),
      );
    });
    expect(screen.getByRole("heading", { name: "Second post" })).toBeTruthy();
    expect(screen.queryByText("Loading post…")).toBeNull();
    expect(screen.queryByText("Version conflict")).toBeNull();
    expect(
      fetchMock.mock.calls.filter(([url]) => url === "/api/v1/posts/b"),
    ).toHaveLength(1);
    const cards = screen
      .getAllByRole("link")
      .filter((link) => link.classList.contains("post-card"));
    expect(
      cards.map((card) => card.querySelector("strong")?.textContent),
    ).toEqual(["First post", "Second post"]);
    expect(!!within(cards[0]).queryByText("Discussion locked")).toBe(
      outcome === "success",
    );
  },
);

it("preserves following and unread state when a lock response arrives", async () => {
  let finishLock!: (response: Response) => void;
  const pendingLock = new Promise<Response>((resolve) => {
    finishLock = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/members/staff")) return json({ data: { role: "ta" } });
      if (url === "/api/v1/posts/a/discussion-lock") return pendingLock;
      if (url === "/api/v1/posts/a/follow" && init?.method === "PUT")
        return json({ data: { following: true } });
      if (url === "/api/v1/posts/a")
        return json({ data: { ...post("a", "Follow this post"), version: 1 } });
      if (url.endsWith("/answers")) return json({ data: [] });
      return page([
        { ...post("a", "Follow this post"), version: 1, unread: true },
      ]);
    }),
  );
  const props = {
    courseId: course.id,
    course,
    csrfToken: "csrf",
    userId: "staff",
    onNavigate: vi.fn(),
  };
  const user = userEvent.setup();
  const view = renderWithFilters(<Discussion {...props} postId="a" />);
  await user.click(
    await screen.findByRole("button", { name: "Lock discussion" }),
  );
  await user.click(screen.getByRole("button", { name: "Follow" }));
  await screen.findByRole("button", { name: "Following" });
  await act(async () => {
    finishLock(
      json({
        data: {
          ...post("a", "Follow this post"),
          version: 2,
          discussionLocked: true,
          following: false,
        },
      }),
    );
  });
  expect(screen.getByRole("button", { name: "Following" })).toBeTruthy();
  expect(screen.getByText(/Discussion locked\. Existing content/)).toBeTruthy();
  view.rerender(<Discussion {...props} />);
  const card = await screen.findByRole("link", { name: /Follow this post/ });
  expect(within(card).getByText("Discussion locked")).toBeTruthy();
  expect(within(card).getByText(/Unread:/)).toBeTruthy();
});

it("ignores a stale lock response after newer detail and feed versions load", async () => {
  let finishLock!: (response: Response) => void;
  const pendingLock = new Promise<Response>((resolve) => {
    finishLock = resolve;
  });
  let detailLoads = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/members/staff")) return json({ data: { role: "ta" } });
      if (url === "/api/v1/posts/a/discussion-lock") return pendingLock;
      if (url === "/api/v1/posts/a") {
        detailLoads += 1;
        return json({
          data:
            detailLoads === 1
              ? { ...post("a", "Old title"), version: 1 }
              : { ...post("a", "New title"), version: 3 },
        });
      }
      if (url === "/api/v1/posts/b")
        return json({ data: { ...post("b", "Other post"), version: 1 } });
      if (url.endsWith("/answers")) return json({ data: [] });
      return url.includes("q=new")
        ? page([{ ...post("a", "New title"), version: 3 }])
        : page([{ ...post("a", "Old title"), version: 1 }]);
    }),
  );
  const props = {
    courseId: course.id,
    course,
    csrfToken: "csrf",
    userId: "staff",
    onNavigate: vi.fn(),
  };
  const user = userEvent.setup();
  const view = renderWithFilters(<Discussion {...props} postId="a" />);
  await user.click(
    await screen.findByRole("button", { name: "Lock discussion" }),
  );
  view.rerender(<Discussion {...props} postId="b" />);
  await screen.findByRole("heading", { name: "Other post" });
  view.rerender(<Discussion {...props} postId="a" query="new" />);
  await screen.findByRole("heading", { name: "New title" });
  await screen.findByRole("link", { name: /New title/ });
  await act(async () => {
    finishLock(
      json({
        data: {
          ...post("a", "Old title"),
          version: 2,
          discussionLocked: true,
        },
      }),
    );
  });
  expect(screen.getByRole("heading", { name: "New title" })).toBeTruthy();
  const card = screen.getByRole("link", { name: /New title/ });
  expect(within(card).queryByText("Discussion locked")).toBeNull();
  expect(screen.queryByText(/Discussion locked\. Existing content/)).toBeNull();
  expect(screen.getByRole("button", { name: "Lock discussion" })).toBeTruthy();
});

it("lets readable staff confirm post deletion and leaves the discussion list", async () => {
  const target = { ...post("post-1", "Post to moderate"), version: 3 };
  const survivor = { ...post("post-2", "Keep me"), version: 1 };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/staff")) return json({ data: { role: "ta" } });
    if (url.endsWith("/posts/post-1") && init?.method === "DELETE")
      return new Response(null, { status: 204 });
    if (url.endsWith("/posts/post-1")) return json({ data: target });
    return page([target, survivor]);
  });
  vi.stubGlobal("fetch", fetchMock);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const onNavigate = vi.fn();
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="staff"
      postId="post-1"
      onNavigate={onNavigate}
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Delete post" }));
  expect(confirm).toHaveBeenCalled();
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          url.endsWith("/posts/post-1") && init?.method === "DELETE",
      ),
    ).toBe(true),
  );
  expect(onNavigate).toHaveBeenCalledWith("/courses/course-1");
  expect(screen.queryByRole("link", { name: /Post to moderate/ })).toBeNull();
  expect(screen.getByRole("link", { name: /Keep me/ })).toBeTruthy();
});

it("does not restore a deleted post from an in-flight initial feed", async () => {
  const target = { ...post("post-1", "Deleted post"), version: 1 };
  const survivor = post("post-2", "Remaining post");
  let releaseFeed!: (response: Response) => void;
  const pendingFeed = new Promise<Response>((resolve) => {
    releaseFeed = resolve;
  });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/staff")) return json({ data: { role: "ta" } });
    if (url.endsWith("/post-folders")) return json({ data: [] });
    if (url.endsWith("/posts/post-1") && init?.method === "DELETE")
      return new Response(null, { status: 204 });
    if (url.endsWith("/posts/post-1")) return json({ data: target });
    return pendingFeed;
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const user = userEvent.setup();
  const onNavigate = vi.fn();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="staff"
      postId="post-1"
      onNavigate={onNavigate}
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Delete post" }));
  await waitFor(() =>
    expect(onNavigate).toHaveBeenCalledWith("/courses/course-1"),
  );
  expect(
    fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE"),
  ).toBe(true);
  releaseFeed(page([target, survivor]));
  await screen.findByRole("link", { name: /Remaining post/ });
  expect(screen.queryByRole("link", { name: /Deleted post/ })).toBeNull();
});

it("does not restore a deleted post from an in-flight Load more page", async () => {
  const target = { ...post("post-1", "Deleted post"), version: 1 };
  const survivor = post("post-2", "Remaining post");
  let releasePage!: (response: Response) => void;
  const pendingPage = new Promise<Response>((resolve) => {
    releasePage = resolve;
  });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/staff")) return json({ data: { role: "ta" } });
    if (url.endsWith("/posts/post-1") && init?.method === "DELETE")
      return new Response(null, { status: 204 });
    if (url.endsWith("/posts/post-1")) return json({ data: target });
    if (url.includes("cursor=next")) return pendingPage;
    return page([target], "next");
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const user = userEvent.setup();
  const onNavigate = vi.fn();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="staff"
      postId="post-1"
      onNavigate={onNavigate}
    />,
  );
  await screen.findByRole("link", { name: /Deleted post/ });
  await user.click(screen.getByRole("button", { name: "Load more posts" }));
  await user.click(await screen.findByRole("button", { name: "Delete post" }));
  await waitFor(() =>
    expect(onNavigate).toHaveBeenCalledWith("/courses/course-1"),
  );
  expect(
    fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE"),
  ).toBe(true);
  releasePage(page([target, survivor]));
  await screen.findByRole("link", { name: /Remaining post/ });
  expect(screen.queryByRole("link", { name: /Deleted post/ })).toBeNull();
});

it("does not delete when the author cancels confirmation", async () => {
  const target = {
    ...post("post-1", "Do not delete"),
    version: 1,
    author: {
      userId: "author",
      displayName: "Ada",
      anonymous: false,
      deleted: false,
    },
  };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "DELETE") throw new Error("Unexpected deletion");
    return url.endsWith("/members/author")
      ? json({ data: { role: "student" } })
      : url.endsWith("/posts/post-1")
        ? json({ data: target })
        : page([target]);
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(window, "confirm").mockReturnValue(false);
  const onNavigate = vi.fn();
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="author"
      postId="post-1"
      onNavigate={onNavigate}
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Delete post" }));
  expect(
    fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE"),
  ).toBe(false);
  expect(screen.getByRole("heading", { name: "Do not delete" })).toBeTruthy();
  expect(onNavigate).not.toHaveBeenCalled();
});

it("offers post deletion to its author but not to another student or in an archived course", async () => {
  const target = {
    ...post("post-1", "Owner post"),
    version: 2,
    author: {
      userId: "author",
      displayName: "Ada",
      anonymous: false,
      deleted: false,
    },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.endsWith("/members/author") || url.endsWith("/members/other")
        ? json({ data: { role: "student" } })
        : url.endsWith("/posts/post-1")
          ? json({ data: target })
          : page([target]),
    ),
  );
  const props = {
    courseId: course.id,
    course,
    csrfToken: "csrf",
    postId: "post-1",
    onNavigate: vi.fn(),
  };
  const view = renderWithFilters(<Discussion {...props} userId="author" />);
  expect(
    await screen.findByRole("button", { name: "Delete post" }),
  ).toBeTruthy();
  view.unmount();
  renderWithFilters(<Discussion {...props} userId="other" />);
  await screen.findByRole("heading", { name: "Owner post" });
  expect(screen.queryByRole("button", { name: "Delete post" })).toBeNull();
  cleanup();
  renderWithFilters(
    <Discussion
      {...props}
      course={{ ...course, status: "archived" }}
      userId="author"
    />,
  );
  await screen.findByRole("heading", { name: "Owner post" });
  expect(screen.queryByRole("button", { name: "Delete post" })).toBeNull();
});

it("keeps an unsaved edit through a delete conflict and refreshes the version on 412", async () => {
  const target = {
    ...post("post-1", "Original"),
    version: 1,
    author: {
      userId: "author",
      displayName: "Ada",
      anonymous: false,
      deleted: false,
    },
  };
  let current = target;
  let attempts = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/author"))
      return json({ data: { role: "student" } });
    if (url.endsWith("/posts/post-1") && init?.method === "DELETE") {
      attempts++;
      if (attempts === 1) {
        current = { ...target, version: 2 };
        return json(
          { error: { code: "version_conflict", message: "Post changed" } },
          412,
        );
      }
      return json(
        {
          error: { code: "canonical_has_duplicates", message: "Unmerge first" },
        },
        409,
      );
    }
    if (url.endsWith("/posts/post-1")) return json({ data: current });
    return page([target]);
  });
  vi.stubGlobal("fetch", fetchMock);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const user = userEvent.setup();
  const onNavigate = vi.fn();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="author"
      postId="post-1"
      onNavigate={onNavigate}
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Edit post" }));
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    " draft",
  );
  await user.click(screen.getByRole("button", { name: "Delete post" }));
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    "Post changed",
  );
  expect(screen.getByRole("textbox", { name: "Post title" })).toHaveProperty(
    "value",
    "Original draft",
  );
  await user.click(screen.getByRole("button", { name: "Delete post" }));
  expect(await screen.findByText("Unmerge first")).toBeTruthy();
  expect(
    fetchMock.mock.calls
      .filter(
        ([url, init]) =>
          url.endsWith("/posts/post-1") && init?.method === "DELETE",
      )
      .map(([, init]) => new Headers(init?.headers).get("If-Match")),
  ).toEqual(['"v1"', '"v2"']);
  expect(onNavigate).not.toHaveBeenCalled();
  expect(confirm).toHaveBeenCalledTimes(2);
});

it("shows a passive matching new-post status without personal-state filters", async () => {
  let feedLoads = 0;
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url.endsWith("/posts/snapshot"))
        return json({ data: { snapshot: "snap" } });
      if (url.includes("/posts/new-count?"))
        return json({ data: { count: 1 } });
      if (url.includes("/courses/course-1/posts")) {
        feedLoads++;
        return new Response(
          JSON.stringify({
            data:
              feedLoads === 1
                ? [post("p1", "Old post")]
                : [post("p2", "New post"), post("p1", "Old post")],
            page: { nextCursor: null, hasMore: false },
          }),
          {
            headers: {
              "Content-Type": "application/json",
              "X-Feed-Snapshot": "snap",
            },
          },
        );
      }
      return page([]);
    }),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText("Old post");
  const show = within(screen.getByRole("group", { name: "Show" }));
  expect(show.queryByText("Saved")).toBeNull();
  expect(show.queryByText("Unread")).toBeNull();
  expect(show.queryByText("Following")).toBeNull();
  const notice = await screen.findByRole("status", { name: "1 new post" });
  expect(notice.textContent).toBe("1 new post");
  expect(screen.queryByRole("button", { name: /refresh feed/i })).toBeNull();
  expect(screen.queryByText("New post")).toBeNull();
  expect(feedLoads).toBe(1);
  expect(calls.some((url) => url.includes("/posts/new-count?"))).toBe(true);
});

it("does not replace a newer new-post count with a stalled poll", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  let resolveFirst: ((response: Response) => void) | undefined;
  let countRequests = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/posts/new-count?")) {
        countRequests++;
        if (countRequests === 1)
          return new Promise<Response>((resolve) => {
            resolveFirst = resolve;
          });
        return json({ data: { count: 2 } });
      }
      if (url.includes("/courses/course-1/posts"))
        return new Response(
          JSON.stringify({
            data: [post("p1", "Old post")],
            page: { nextCursor: null, hasMore: false },
          }),
          {
            headers: {
              "Content-Type": "application/json",
              "X-Feed-Snapshot": "snap",
            },
          },
        );
      return page([]);
    }),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText("Old post");
  // Testing Library's waitFor polls with the faked setInterval, so it would
  // only re-check on DOM changes; vi.waitFor advances the fake timers itself.
  await vi.waitFor(() => expect(countRequests).toBe(1));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(40_000);
  });
  expect(countRequests).toBe(1);
  await act(async () => {
    resolveFirst!(json({ data: { count: 1 } }));
  });
  expect(screen.getByRole("status", { name: "1 new post" })).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(20_000);
  });
  expect(countRequests).toBe(2);
  expect(screen.getByRole("status", { name: /2 new posts/i })).toBeTruthy();
});

it("schedules an announcement for a local time", async () => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/members/user-staff"))
      return json({ data: { role: "ta" } });
    if (init?.method === "POST")
      return json(
        {
          data: {
            ...post("s-1", "Exam room"),
            type: "note",
            announcement: true,
            scheduledFor: "2030-01-15T14:30:00.000Z",
          },
        },
        201,
      );
    return page([]);
  });
  stubFetch(fetchMock);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      onNavigate={vi.fn()}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: /^(?:Create post|New post)$/ }),
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Post type" }),
    "note",
  );
  expect(screen.queryByRole("group", { name: "Publish" })).toBeNull();
  await user.click(
    await screen.findByRole("checkbox", {
      name: "Post as announcement (pinned; email sent to subscribers)",
    }),
  );
  const publish = screen.getByRole("group", { name: "Publish" });
  expect(
    (within(publish).getByRole("radio", { name: "Now" }) as HTMLInputElement)
      .checked,
  ).toBe(true);
  await user.click(within(publish).getByRole("radio", { name: "Later" }));
  const when = screen.getByLabelText("Publish at");
  fireEvent.change(when, { target: { value: "2030-01-15T09:30" } });
  await user.type(
    screen.getByRole("textbox", { name: "Post title" }),
    "Exam room",
  );
  await user.type(
    screen.getByRole("textbox", { name: "Post body" }),
    "Room 204",
  );
  await user.click(screen.getByRole("button", { name: "Publish post" }));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(([, init]) => init?.method === "POST"),
    ).toBe(true),
  );
  const create = fetchMock.mock.calls.find(
    ([, init]) => init?.method === "POST",
  )!;
  expect(JSON.parse(create[1]?.body as string)).toMatchObject({
    announcement: true,
    scheduledFor: new Date("2030-01-15T09:30").toISOString(),
  });
}, 30_000);

it("badges a scheduled announcement and lets staff publish it now or reschedule", async () => {
  let scheduledFor: string | null = "2030-01-15T14:30:00.000Z";
  let version = 1;
  const calls: { url: string; init?: RequestInit }[] = [];
  const current = () => ({
    ...post("s-1", "Exam room"),
    type: "note",
    announcement: true,
    pinned: true,
    scheduledFor,
    version,
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/members/user-staff"))
        return json({ data: { role: "instructor" } });
      if (url === "/api/v1/posts/s-1" && init?.method === "PATCH") {
        scheduledFor = JSON.parse(String(init.body)).scheduledFor;
        version += 1;
        return json({ data: current() });
      }
      if (url === "/api/v1/posts/s-1") return json({ data: current() });
      return page([current()]);
    }),
  );
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      userId="user-staff"
      postId="s-1"
      onNavigate={vi.fn()}
    />,
  );
  const notice = await screen.findByText(/Scheduled to publish/);
  expect(notice.textContent).toContain("Only staff can see it until then.");
  const row = screen.getByRole("link", { name: /Exam room/ });
  expect(within(row).getByText(/^Scheduled · /)).toBeTruthy();

  await user.click(await screen.findByRole("button", { name: "Reschedule" }));
  fireEvent.change(screen.getByLabelText("New time"), {
    target: { value: "2030-02-01T08:00" },
  });
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(scheduledFor).toBe(new Date("2030-02-01T08:00").toISOString()),
  );
  expect(
    calls.find((call) => call.init?.method === "PATCH")!.init?.headers,
  ).toMatchObject({
    "If-Match": '"v1"',
  });

  await user.click(await screen.findByRole("button", { name: "Publish now" }));
  expect(confirm).toHaveBeenCalled();
  await waitFor(() =>
    expect(screen.queryByText(/Scheduled to publish/)).toBeNull(),
  );
  expect(within(row).queryByText(/^Scheduled · /)).toBeNull();
  const patches = calls.filter((call) => call.init?.method === "PATCH");
  expect(patches[1]!.init?.body).toBe(JSON.stringify({ scheduledFor: null }));
});

it("groups the date-sorted feed into collapsible pinned and week sections", async () => {
  vi.setSystemTime(new Date("2026-11-05T12:00:00"));
  stubFetch(
    vi.fn(async () =>
      page([
        {
          ...post("p1", "Course rules"),
          pinned: true,
          lastActivityAt: "2026-10-01T12:00:00",
        },
        { ...post("t1", "Fresh today"), lastActivityAt: "2026-11-05T09:00:00" },
        {
          ...post("y1", "From yesterday"),
          lastActivityAt: "2026-11-04T09:00:00",
        },
        { ...post("w1", "Monday post"), lastActivityAt: "2026-11-02T09:00:00" },
        {
          ...post("l1", "Last week post"),
          lastActivityAt: "2026-10-27T09:00:00",
        },
        { ...post("o1", "Older post"), lastActivityAt: "2026-10-14T09:00:00" },
      ]),
    ),
  );
  const user = userEvent.setup();
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText("Older post");
  const sections = () =>
    [...document.querySelectorAll(".feed-section-heading button")].map(
      (button) => button.textContent,
    );
  expect(sections()).toEqual([
    "Pinned1",
    "Today1",
    "Yesterday1",
    "Earlier this week1",
    "Last week1",
    "Week of Oct 11 – Oct 171",
  ]);
  const lastWeek = screen.getByRole("button", { name: /^Last week/ });
  await user.click(lastWeek);
  expect(lastWeek.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByText("Last week post")).toBeNull();
  expect(screen.getByText("Older post")).toBeTruthy();
  await user.click(lastWeek);
  expect(screen.getByText("Last week post")).toBeTruthy();
});

it("keeps search results in one ranked list without date sections", async () => {
  stubFetch(
    vi.fn(async () =>
      page([
        { ...post("a1", "Cutoff policy"), lastActivityAt: "2026-11-05" },
        { ...post("a2", "Cutoff extension"), lastActivityAt: "2026-09-01" },
      ]),
    ),
  );
  renderWithFilters(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      query="cutoff"
      onNavigate={vi.fn()}
    />,
  );
  await screen.findByText("Cutoff extension");
  expect(document.querySelector(".feed-section-heading")).toBeNull();
});

it.each([true, false])(
  "opens a nonmodal Filters overlay without fetching (desktop=%s)",
  async (desktop) => {
    mockDesktopViewport(desktop);
    const reads = vi.fn<(key: string) => string>(() => "9999");
    const writes = vi.fn<(key: string, value: string) => void>(() => {});
    vi.stubGlobal("localStorage", { getItem: reads, setItem: writes });
    const fetchMock = vi.fn(async () => page([]));
    stubFetch(fetchMock);
    const user = userEvent.setup();
    const props = {
      courseId: course.id,
      course,
      csrfToken: "csrf",
      onNavigate: vi.fn(),
    };
    const view = render(<Discussion {...props} />);
    await screen.findByText("No posts yet.");
    const trigger = screen.getByRole("button", {
      name: "Filters",
    });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("dialog", { name: "Post filters" })).toBeNull();
    const requests = fetchMock.mock.calls.length;
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Post filters" });
    expect(trigger.getAttribute("aria-controls")).toBe(dialog.id);
    expect(dialog.getAttribute("aria-modal")).not.toBe("true");
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(
      screen.queryByRole("separator", { name: "Resize filters" }),
    ).toBeNull();
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(trigger);
    expect(screen.queryByRole("dialog", { name: "Post filters" })).toBeNull();
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Close filters" }));
    expect(document.activeElement).toBe(trigger);
    if (!desktop)
      await user.click(screen.getByRole("button", { name: "Search posts" }));
    await user.click(trigger);
    if (!desktop) {
      expect(screen.queryByRole("searchbox")).toBeNull();
      await user.click(screen.getByRole("button", { name: "Search posts" }));
    }
    const search = screen.getByRole("searchbox");
    await user.click(search);
    expect(document.activeElement).toBe(search);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(fetchMock.mock.calls.length).toBe(requests);
    expect(
      reads.mock.calls.some(([key]) =>
        String(key).startsWith("chalktalk:filters:"),
      ),
    ).toBe(false);
    expect(
      writes.mock.calls.some(([key]) =>
        String(key).startsWith("chalktalk:filters:"),
      ),
    ).toBe(false);
    view.unmount();
    render(<Discussion {...props} />);
    expect(screen.queryByRole("dialog", { name: "Post filters" })).toBeNull();
  },
);

it("labels the stretched mobile New post button with visible text", async () => {
  const resize = mockDesktopViewport(false);
  stubFetch(vi.fn(async () => page([])));
  render(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  const create = screen.getByRole("button", { name: "New post" });
  expect(create.textContent).toBe("New post");
  expect(create.classList.contains("create-post")).toBe(true);
  resize(true);
  const desktop = screen.getByRole("button", { name: "New post" });
  expect(desktop.textContent).toBe("");
});

it("shows View saved draft as the mobile create button text in an archived course", async () => {
  const resize = mockDesktopViewport(false);
  stubFetch(vi.fn(async () => page([])));
  render(
    <Discussion
      courseId={course.id}
      course={{ ...course, status: "archived" }}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  const create = screen.getByRole("button", { name: "View saved draft" });
  expect(create.textContent).toBe("View saved draft");
  expect(create.hasAttribute("aria-label")).toBe(false);
  resize(true);
  const desktop = screen.getByRole("button", { name: "View saved draft" });
  expect(desktop.textContent).toBe("");
});

it("expands mobile search below its icon toolbar and retains query and focus", async () => {
  const resize = mockDesktopViewport(false);
  stubFetch(vi.fn(async () => page([])));
  const user = userEvent.setup();
  render(
    <Discussion
      courseId={course.id}
      course={course}
      csrfToken="csrf"
      onNavigate={vi.fn()}
    />,
  );
  const toggle = screen.getByRole("button", { name: "Search posts" });
  expect(screen.queryByRole("searchbox", { name: "Search posts" })).toBeNull();
  await user.click(toggle);
  const input = screen.getByRole("searchbox", { name: "Search posts" });
  expect(document.activeElement).toBe(input);
  await user.type(input, "office hours");
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(toggle);
  expect(screen.queryByRole("searchbox")).toBeNull();
  await user.click(toggle);
  expect(input).toHaveProperty("value", "office hours");
  resize(true);
  expect(document.activeElement).toBe(input);
  resize(false);
  expect(document.activeElement).toBe(input);
  await user.keyboard("{Escape}");
  await user.keyboard("/");
  expect(document.activeElement).toBe(input);
});

it.each(["active", "archived"] as const)(
  "keeps %s mobile toolbar DOM and keyboard order aligned after resizing",
  async (status) => {
    const resize = mockDesktopViewport(false);
    stubFetch(vi.fn(async () => page([])));
    const user = userEvent.setup();
    const view = render(
      <Discussion
        courseId={course.id}
        course={{ ...course, status }}
        csrfToken="csrf"
        onNavigate={vi.fn()}
      />,
    );
    const label = status === "archived" ? "View saved draft" : "New post";
    const toolbar = view.container.querySelector(".discussion-toolbar")!;
    const mobileOrder = () =>
      Array.from(toolbar.querySelectorAll(":scope > button")).map(
        (button) => button.getAttribute("aria-label") ?? button.textContent,
      );
    expect(mobileOrder()).toEqual([label, "Filters", "Search posts"]);
    screen.getByRole("button", { name: label }).focus();
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Filters" }),
    );
    await user.tab();
    const toggle = screen.getByRole("button", { name: "Search posts" });
    expect(document.activeElement).toBe(toggle);
    await user.keyboard("{Enter}");
    const input = screen.getByRole("searchbox", { name: "Search posts" });
    expect(document.activeElement).toBe(input);
    await user.type(input, "optics");
    const clear = screen.getByRole("button", { name: "Clear search" });
    clear.focus();
    resize(true);
    expect(document.activeElement).toBe(clear);
    expect(Array.from(toolbar.children)).toEqual([
      screen.getByRole("search"),
      screen.getByRole("button", { name: "Filters" }),
      screen.getByRole("button", { name: label }),
    ]);
    resize(false);
    expect(mobileOrder()).toEqual([label, "Filters", "Search posts"]);
    expect(document.activeElement).toBe(clear);
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Search posts" }),
    );
    await user.keyboard("/");
    expect(document.activeElement).toBe(input);
    expect(input).toHaveProperty("value", "optics");
  },
);
