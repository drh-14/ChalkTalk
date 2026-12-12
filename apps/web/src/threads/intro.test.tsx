import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ConfirmProvider } from "../app/ConfirmDialog.js";
import { CourseThreads } from "./views.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([false, true])(
  "keeps the concise Threads intro and role-specific controls (staff=%s)",
  async (staff) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (url: string) =>
          new Response(
            JSON.stringify(
              url.includes("unread-count")
                ? { data: { unreadCount: 0 } }
                : { data: [], page: { nextCursor: null, hasMore: false } },
            ),
          ),
      ),
    );
    render(
      <ConfirmProvider>
        <CourseThreads
          courseId="course-1"
          locationTarget="/courses/course-1/threads"
          userId="user-1"
          staff={staff}
          active
          csrfToken="csrf"
          onNavigate={vi.fn()}
          signalVersion={0}
          onSignalSettled={vi.fn()}
          live={{ connected: false, typing: vi.fn(), stopTyping: vi.fn() }}
          typingNames={[]}
        />
      </ConfirmProvider>,
    );
    await screen.findByRole("heading", { name: "No threads yet" });
    expect(screen.getByRole("heading", { name: /^Threads$/ })).toBeTruthy();
    expect(
      screen.getByText(
        "Threads are quick, open conversations with the whole class. " +
          (staff
            ? "Create a thread for a topic, then anyone can start a conversation in it."
            : "Open a thread to read it or start a conversation."),
        { exact: true },
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/separate from Q&A posts/)).toBeNull();
    expect(Boolean(screen.queryByRole("button", { name: "New thread" }))).toBe(
      staff,
    );
    expect(screen.getByRole("button", { name: /^Refresh$/ })).toBeTruthy();
  },
);
