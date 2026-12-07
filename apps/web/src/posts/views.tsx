import { useFilterOverlay } from "./useFilterOverlay.js";
import { useConfirm } from "../app/useConfirm.js";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { ApiError } from "../auth/client.js";
import { PostBody } from "./PostBody.js";
import { MarkdownEditorField } from "./MarkdownEditorField.js";
import { MentionContext, mentionSuggestions } from "./mentions.js";
import { AnchorBlock, AnchorChip } from "../slides/AnchorViews.js";
import { QuestionResponses } from "../answers/views.js";
import {
  AttachmentManager,
  AttachmentSelection,
} from "../attachments/views.js";
import { deleteAttachment } from "../attachments/client.js";
import { useAttachmentQueue } from "../attachments/queue.js";
import { getCourse, getMembership, type Course } from "../courses/client.js";
import {
  confirmMergePost,
  createPost,
  deletePostDraft,
  getPostDraft,
  deletePost,
  getDuplicateReview,
  getPost,
  countNewPosts,
  listMergedPosts,
  listPosts,
  listPostFolders,
  createPostFolder,
  renamePostFolder,
  deletePostFolder,
  makePostPublic,
  setPostSchedule,
  markCourseRead,
  setFollowing,
  setPostPinned,
  setPostDiscussionLocked,
  unmergePost,
  updatePost,
  updatePostDraft,
  type CreatePostInput,
  type PostAnchorInput,
  type MergedPost,
  type Post,
  type PostDetail,
  type PostDraftContent,
  type DraftRevision,
  type PostListOptions,
  type PostSort,
  type PostFolder,
} from "./client.js";
import {
  feedSearch,
  MAX_FEED_FOLDERS,
  hasFilters,
  hasTag,
  MAX_FEED_TAGS,
  type FeedFilters,
} from "../app/routes.js";
import { formatPostTime } from "./time.js";
import { PollCard } from "./PollCard.js";
import { ActionIcon } from "./ActionIcon.js";
import {
  feedFilters,
  postStatuses,
  postTypeOf,
  type FeedFilter,
  type PostStatus,
} from "./types.js";
import { EmptyState } from "../app/EmptyState.js";
import { FeedSkeleton, PostSkeleton } from "../app/Loading.js";

/** Builds the course feed request; a search always sends its sort, otherwise only a non-default one. */
function feedOptions(
  query: string | undefined,
  filter: FeedFilter | undefined,
  sort: PostSort,
  tags: string[],
  tagMatch: "any" | undefined,
  folders: string[] | undefined,
): PostListOptions {
  return {
    ...(query
      ? { q: query, sort }
      : sort !== "recent_activity"
        ? { sort }
        : {}),
    ...filter?.options,
    ...(tags.length ? { tags, ...(tagMatch ? { tagMatch } : {}) } : {}),
    ...(folders?.length ? { folders } : {}),
  };
}

function PostTypeBadge({ type }: { type: string }) {
  const config = postTypeOf(type);
  return (
    <span className={`post-type-badge ${config.tone}`}>{config.label}</span>
  );
}

const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
const validCloseDate = (value: string) => {
  const date = value.slice(0, 10);
  const parsed = Date.parse(`${date}T00:00:00Z`);
  return (
    Number.isFinite(parsed) &&
    new Date(parsed).toISOString().slice(0, 10) === date
  );
};
const discussionPath = (courseId: string, search = "") =>
  `/courses/${encodeURIComponent(courseId)}${search}`;
const postPath = (courseId: string, postId: string, search = "") =>
  `/courses/${encodeURIComponent(courseId)}/posts/${encodeURIComponent(postId)}${search}`;

function PostByline({ post }: { post: Post }) {
  const time = formatPostTime(post.createdAt);
  return (
    <>
      {post.author.displayName}
      {time && (
        <>
          {" "}
          <time
            className="post-time"
            dateTime={time.dateTime}
            title={time.title}
          >
            {time.label}
          </time>
        </>
      )}
    </>
  );
}

/** Tomorrow at 9:00 local time, as a datetime-local value. */
function defaultPublishAt() {
  const when = new Date();
  when.setDate(when.getDate() + 1);
  when.setHours(9, 0, 0, 0);
  return localInputValue(when);
}
/** A Date as the YYYY-MM-DDTHH:mm text a datetime-local input expects. */
const localInputValue = (when: Date) => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T${pad(when.getHours())}:${pad(when.getMinutes())}`;
};

/** Notice on a scheduled announcement, with Publish now and Reschedule for staff. */
function ScheduledNotice({
  post,
  canChange,
  csrfToken,
  onChanged,
}: {
  post: Post;
  canChange: boolean;
  csrfToken: string;
  onChanged: (post: Post) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const confirm = useConfirm();
  const [rescheduling, setRescheduling] = useState(false);
  const [when, setWhen] = useState(() =>
    localInputValue(new Date(post.scheduledFor!)),
  );
  const full = new Intl.DateTimeFormat(undefined, {
    dateStyle: "full",
    timeStyle: "short",
  }).format(new Date(post.scheduledFor!));
  async function change(scheduledFor: string | null) {
    if (pending) return;
    if (
      scheduledFor === null &&
      !(await confirm("Publish this announcement now and email the class?"))
    )
      return;
    setPending(true);
    setError("");
    try {
      onChanged(await setPostSchedule(post, scheduledFor, csrfToken));
      setRescheduling(false);
    } catch (caught) {
      setError(message(caught));
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="scheduled-notice" role="note">
      <span>
        Scheduled to publish {full}. Only staff can see it until then.
      </span>
      {canChange && !rescheduling && (
        <span className="scheduled-notice-actions">
          <button
            type="button"
            className="button secondary compact"
            disabled={pending}
            onClick={() => void change(null)}
          >
            Publish now
          </button>
          <button
            type="button"
            className="button secondary compact"
            disabled={pending}
            onClick={() => setRescheduling(true)}
          >
            Reschedule
          </button>
        </span>
      )}
      {rescheduling && (
        <form
          className="scheduled-notice-actions"
          onSubmit={(event) => {
            event.preventDefault();
            void change(new Date(when).toISOString());
          }}
        >
          <label>
            New time
            <input
              type="datetime-local"
              value={when}
              onChange={(event) => setWhen(event.target.value)}
              required
            />
          </label>
          <button
            type="submit"
            className="button secondary compact"
            disabled={pending}
          >
            Save
          </button>
          <button
            type="button"
            className="text-button"
            onClick={() => setRescheduling(false)}
          >
            Cancel
          </button>
        </form>
      )}
      {error && (
        <p className="form-message error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Notice on a private post, with Make public for its author and staff. */
function PrivateNotice({
  post,
  own,
  canPublish,
  csrfToken,
  onPublished,
}: {
  post: Post;
  /** Whether the viewer wrote the post. */
  own: boolean;
  canPublish: boolean;
  csrfToken: string;
  onPublished: (post: Post) => void;
}) {
  const confirm = useConfirm();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function publish() {
    if (
      pending ||
      !(await confirm(
        "Everyone in the course will be able to see this post. This cannot be undone.",
      ))
    )
      return;
    setPending(true);
    setError("");
    try {
      onPublished(await makePostPublic(post, csrfToken));
    } catch (caught) {
      setError(message(caught));
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="private-notice" role="note">
      <span>
        {own
          ? "Only you and course staff can see this."
          : "Only the author and course staff can see this."}
      </span>
      {canPublish && (
        <button
          type="button"
          className="button secondary compact"
          disabled={pending}
          onClick={() => void publish()}
        >
          {pending ? "Making public…" : "Make public"}
        </button>
      )}
      {error && (
        <p className="form-message error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Follow or unfollow a post to choose whether its activity notifies the viewer. */
function FollowButton({
  post,
  csrfToken,
  onChange,
}: {
  post: Post;
  csrfToken: string;
  onChange: (following: boolean) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const following = post.following ?? false;
  async function toggle() {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      onChange(await setFollowing(post.id, !following, csrfToken));
    } catch (caught) {
      setError(message(caught));
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className={`button secondary compact follow-button${following ? " following" : ""}`}
        aria-pressed={following}
        disabled={pending}
        onClick={() => void toggle()}
        title={
          following
            ? "You are notified of new answers, followups, and replies"
            : "Get notified of new answers, followups, and replies"
        }
      >
        <ActionIcon name="follow" />
        {following ? "Following" : "Follow"}
      </button>
      {error && (
        <p className="form-message error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

function PostStatusBadge({ status }: { status: PostStatus }) {
  if (status.icon === "pin")
    return (
      <span className="post-status pin" title={status.label}>
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
          <path
            d="M12 17v5M9 10.76V6H8a2 2 0 0 1 0-4h8a2 2 0 0 1 0 4h-1v4.76a2 2 0 0 0 1.11 1.79l1.78.9A2 2 0 0 1 19 15.24V17H5v-1.76a2 2 0 0 1 1.11-1.79l1.78-.9A2 2 0 0 0 9 10.76Z"
            fill="currentColor"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="visually-hidden">{status.label}</span>
      </span>
    );
  return <span className={`post-status ${status.tone}`}>{status.label}</span>;
}

function TagList({
  tags,
  active,
  onSelect,
}: {
  tags: string[];
  active?: string[];
  onSelect: (tag: string) => void;
}) {
  if (!tags.length) return null;
  return (
    <ul className="tag-list" aria-label="Tags">
      {tags.map((tag) => (
        <li key={tag}>
          <button
            type="button"
            className={`tag-chip${hasTag(active, tag) ? " active" : ""}`}
            aria-pressed={hasTag(active, tag)}
            aria-label={`Filter by tag ${tag}`}
            onClick={() => onSelect(tag)}
          >
            #{tag}
          </button>
        </li>
      ))}
    </ul>
  );
}

type FeedSection = { key: string; label: string; posts: Post[] };

/**
 * Splits a date-sorted feed into Piazza-style sections: a leading run of
 * pinned posts, then Today, Yesterday, Earlier this week, Last week, and one
 * section per older Sunday-to-Saturday week. Relevance results stay one list.
 */
function feedSections(
  posts: Post[],
  sort: PostSort,
  now = new Date(),
): FeedSection[] {
  if (sort === "relevance") return [{ key: "all", label: "", posts }];
  const day = 24 * 60 * 60 * 1000;
  const startOfDay = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const weekStart = (date: Date) => {
    const start = startOfDay(date);
    start.setDate(start.getDate() - start.getDay());
    return start;
  };
  const short = (date: Date) =>
    date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const today = startOfDay(now).getTime();
  const thisWeek = weekStart(now).getTime();
  const sections: FeedSection[] = [];
  for (const post of posts) {
    let key: string;
    let label: string;
    if (post.pinned && sections.every((section) => section.key === "pinned")) {
      key = "pinned";
      label = "Pinned";
    } else {
      const when = new Date(
        sort === "recent_activity" ? post.lastActivityAt : post.createdAt,
      );
      const date = startOfDay(when).getTime();
      if (date >= today) [key, label] = ["today", "Today"];
      else if (date >= today - day) [key, label] = ["yesterday", "Yesterday"];
      else if (date >= thisWeek)
        [key, label] = ["this-week", "Earlier this week"];
      else if (date >= thisWeek - 7 * day)
        [key, label] = ["last-week", "Last week"];
      else {
        const start = weekStart(when);
        const end = new Date(start.getTime() + 6 * day);
        const year =
          start.getFullYear() === now.getFullYear()
            ? ""
            : `, ${start.getFullYear()}`;
        key = `week-${start.getTime()}`;
        label = `Week of ${short(start)} – ${short(end)}${year}`;
      }
    }
    const last = sections.at(-1);
    if (last?.key === key) last.posts.push(post);
    else sections.push({ key, label, posts: [post] });
  }
  return sections;
}

const SORTS: readonly PostSort[] = [
  "relevance",
  "recent_activity",
  "newest",
  "oldest",
];
const SORT_LABELS: Record<PostSort, string> = {
  relevance: "Best match",
  recent_activity: "Last updated",
  newest: "Newest",
  oldest: "Oldest",
};

/** Folders shown before the "more folders" control; selected folders always show. */
const FOLDER_PREVIEW_COUNT = 6;

/** A filter overlay section: always shown, with a plain heading and optional heading action. */
function FilterSection({
  name,
  action,
  children,
}: {
  name: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="filter-section">
      <div className="filter-section-head">
        <h2 className="filter-section-heading">{name}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Single-choice chips or segments built on native radios, so arrow keys and disabling work as usual. */
function ChoiceGroup({
  name,
  value,
  choices,
  disabled,
  showLegend,
  className,
  variant = "chips",
  onChange,
}: {
  name: string;
  value: string;
  choices: { value: string; label: string; nested?: boolean }[];
  disabled?: boolean;
  showLegend?: boolean;
  className?: string;
  variant?: "chips" | "segmented";
  onChange: (value: string) => void;
}) {
  const inputName = useId();
  return (
    <fieldset
      className={`filter-choices ${variant}${className ? ` ${className}` : ""}`}
      disabled={disabled}
    >
      <legend className={showLegend ? undefined : "visually-hidden"}>
        {name}
      </legend>
      {choices.map((choice) => (
        <label key={choice.value} className="filter-choice">
          <input
            type="radio"
            className="visually-hidden"
            name={inputName}
            value={choice.value}
            checked={choice.value === value}
            onChange={() => onChange(choice.value)}
          />
          <span>{choice.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** The post view also shows when a post last had activity, if that came after its creation. */
function ActivityTime({ post }: { post: Post }) {
  const time = formatPostTime(post.lastActivityAt);
  if (!time || !(Date.parse(post.lastActivityAt) > Date.parse(post.createdAt)))
    return null;
  return (
    <>
      {" "}
      <time className="post-time" dateTime={time.dateTime} title={time.title}>
        active {time.label}
      </time>
    </>
  );
}

function relatedQuery(title: string, body: string): string {
  const words = (value: string) =>
    Array.from(
      value.toLowerCase().matchAll(/[\p{L}\p{N}]+/gu),
      (match) => match[0]!,
    ).filter((word) => word.length >= 2 && word !== "or");
  const titleWords = [...new Set(words(title))];
  const bodyWords = [
    ...new Set(
      words(body)
        .map((word) => word.slice(0, 40))
        .reverse(),
    ),
  ]
    .slice(0, 4)
    .reverse()
    .filter((word) => !titleWords.includes(word));
  const selected = [...titleWords];
  for (const word of bodyWords)
    if ([...selected, word].join(" OR ").length <= 500) selected.push(word);
  return selected.join(" OR ");
}

function relatedSemanticQuery(title: string, body: string): string {
  const heading = title.trim().slice(0, 200);
  const sample = body.trim().slice(0, 500 - heading.length - 1);
  return [heading, sample].filter(Boolean).join(" ");
}
const MAX_POLL_OPTIONS = 10;
const MAX_DRAFT_FIELD_LENGTH = 200;

function draftFingerprint(content: PostDraftContent) {
  return JSON.stringify({
    type: content.type,
    title: content.title,
    bodyMarkdown: content.bodyMarkdown,
    anonymous: content.anonymous,
    tags: content.tags,
    ...(content.type === "poll" ? { options: content.options ?? [] } : {}),
    ...(content.announcement ? { announcement: true } : {}),
    ...(content.private ? { private: true } : {}),
  });
}

function parseComposerTags(value: string): string[] {
  const result: string[] = [];
  let field = "";
  let quoted = false;
  let wasQuoted = false;
  let closedQuote = false;
  for (let index = 0; index < value.length; index++) {
    const character = value[index];
    if (character === "\\" && quoted && value[index + 1] === "\\") {
      field += "\\";
      index++;
    } else if (
      character === "\\" &&
      quoted &&
      value[index + 1] === "u" &&
      /^[0-9a-fA-F]{4}$/.test(value.slice(index + 2, index + 6))
    ) {
      field += String.fromCharCode(
        parseInt(value.slice(index + 2, index + 6), 16),
      );
      index += 5;
    } else if (character === '"' && quoted && value[index + 1] === '"') {
      field += '"';
      index++;
    } else if (character === '"' && quoted) {
      quoted = false;
      closedQuote = true;
    } else if (character === '"' && !field.trim()) {
      field = "";
      quoted = true;
      wasQuoted = true;
    } else if (character === "," && !quoted) {
      if (wasQuoted || field.trim())
        result.push(wasQuoted ? field : field.trim());
      field = "";
      wasQuoted = false;
      closedQuote = false;
    } else if (closedQuote && /\s/.test(character)) {
      continue;
    } else {
      field += character;
    }
  }
  if (wasQuoted || field.trim()) result.push(wasQuoted ? field : field.trim());
  return result;
}

function formatComposerTags(tags: string[]): string {
  return tags
    .map((tag) => {
      const quoted =
        tag === "" ||
        tag !== tag.trim() ||
        [...tag].some((character) => {
          const code = character.charCodeAt(0);
          return (
            character === "," || character === '"' || code < 32 || code === 127
          );
        });
      if (!quoted) return tag;
      const encoded = [...tag]
        .map((character) => {
          if (character === "\\") return "\\\\";
          if (character === '"') return '""';
          const code = character.charCodeAt(0);
          return code < 32 || code === 127
            ? `\\u${code.toString(16).padStart(4, "0")}`
            : character;
        })
        .join("");
      return `"${encoded}"`;
    })
    .join(", ");
}

function editDraftMetadataText(
  original: string,
  edited: string,
  caret: number,
): string {
  if (!original.includes("\r"))
    return edited.length <= MAX_DRAFT_FIELD_LENGTH ? edited : original;
  let displayed = "";
  const offsets = [0];
  for (let index = 0; index < original.length; index++) {
    if (original[index] === "\r") {
      if (original[index + 1] === "\n") index++;
      displayed += "\n";
    } else {
      displayed += original[index];
    }
    offsets.push(index + 1);
  }
  if (displayed === edited) return original;
  const prefixLimit = Math.max(
    0,
    caret - Math.max(0, edited.length - displayed.length),
  );
  let prefix = 0;
  while (
    prefix < prefixLimit &&
    prefix < displayed.length &&
    prefix < edited.length &&
    displayed[prefix] === edited[prefix]
  )
    prefix++;
  let suffix = 0;
  while (
    suffix < displayed.length - prefix &&
    suffix < edited.length - prefix &&
    displayed[displayed.length - suffix - 1] ===
      edited[edited.length - suffix - 1]
  )
    suffix++;
  const translated =
    original.slice(0, offsets[prefix]) +
    edited.slice(prefix, edited.length - suffix) +
    original.slice(offsets[displayed.length - suffix]);
  return translated.length <= MAX_DRAFT_FIELD_LENGTH ? translated : original;
}

export function Composer({
  courseId,
  csrfToken,
  staff: staffMember = false,
  folders,
  archived = false,
  allowAnonymousPosting = true,
  allowPrivatePosting = true,
  onCreated,
  onClose,
  onDiscardLocalChanges,
  onLeaveRequestChange,
  onStateChange,
  initialTitle = "",
  anchor,
  anchorPreview,
  onAnchorStale,
}: {
  courseId: string;
  csrfToken: string;
  /** TAs and instructors may post polls and announcements. */
  staff?: boolean;
  folders: PostFolder[];
  archived?: boolean;
  allowAnonymousPosting?: boolean;
  allowPrivatePosting?: boolean;
  onCreated: (post: Post) => void;
  onClose: () => void;
  onDiscardLocalChanges: () => void;
  onLeaveRequestChange: (guard: () => boolean) => void;
  onStateChange: (dirty: boolean, pending: boolean) => void;
  /** A starting title, such as a search the reader chose to ask as a question. */
  initialTitle?: string;
  /** Anchors the post to an area of a course PDF; only questions and notes. */
  anchor?: PostAnchorInput;
  /** Shown above the fields, such as a crop of the anchored area. */
  anchorPreview?: ReactNode;
  /** Called when the anchored slides were replaced before posting. */
  onAnchorStale?: () => void;
}) {
  // Polls and announcements can't be anchored, so an anchored composer offers
  // what a student's would.
  const staff = staffMember && !anchor;
  // Read by the stable draft-restore callback below.
  const anchored = useRef(false);
  anchored.current = Boolean(anchor);
  const confirm = useConfirm();
  const [type, setType] = useState<"question" | "note" | "poll">("question");
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [selectionMode, setSelectionMode] = useState<"single" | "multiple">(
    "single",
  );
  const [maxSelections, setMaxSelections] = useState(2);
  const [closesAt, setClosesAt] = useState("");
  const [releaseMode, setReleaseMode] = useState<
    "live" | "manual" | "automatic"
  >("live");
  const [explanation, setExplanation] = useState("");
  const [announcement, setAnnouncement] = useState(false);
  const [audience, setAudience] = useState<"course" | "staff">("course");
  const [publishLater, setPublishLater] = useState(false);
  const [publishAt, setPublishAt] = useState(defaultPublishAt);
  const [title, setTitle] = useState(initialTitle);
  const bodyField = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (initialTitle)
      bodyField.current?.querySelector<HTMLElement>(".cm-content")?.focus();
    // Focus moves once, when a search opens the composer with a title.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [body, setBody] = useState("");
  const [editorGeneration, setEditorGeneration] = useState(0);
  const [anonymous, setAnonymous] = useState(false);
  const [tags, setTags] = useState("");
  const [folderId, setFolderId] = useState("");
  const previousFolders = useRef(folders);
  useEffect(() => {
    if (
      previousFolders.current.some((folder) => folder.id === folderId) &&
      !folders.some((folder) => folder.id === folderId)
    )
      setFolderId("");
    previousFolders.current = folders;
  }, [folderId, folders]);
  const [pending, setPending] = useState(false);
  const [switchingDraft, setSwitchingDraft] = useState(false);
  const [error, setError] = useState("");
  const [loadingDraft, setLoadingDraft] = useState(true);
  const [draftLoadPending, setDraftLoadPending] = useState(true);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [draftStatus, setDraftStatus] = useState<
    "idle" | "saving" | "saved" | "error" | "conflict"
  >("idle");
  const [draftError, setDraftError] = useState("");
  const [leaveNotice, setLeaveNotice] = useState("");
  const [revision, setRevision] = useState<DraftRevision>();
  const revisionRef = useRef<DraftRevision | undefined>(undefined);
  const savePromise = useRef<Promise<boolean> | undefined>(undefined);
  const saveTimer = useRef<number | undefined>(undefined);
  const conflictRef = useRef(false);
  const [published, setPublished] = useState<Post>();
  const attachmentQueue = useAttachmentQueue();
  const [suggestions, setSuggestions] = useState<Post[]>([]);
  const [suggestionsState, setSuggestionsState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const lastAttempt = useRef<{ body: string; key: string } | undefined>(
    undefined,
  );
  const query = relatedQuery(title, body);
  const draftContent = useMemo<PostDraftContent>(
    () => ({
      type,
      title,
      bodyMarkdown: body,
      anonymous,
      tags: parseComposerTags(tags),
      ...(type === "poll" ? { options: pollOptions } : {}),
      ...(!anchor && type === "note" && announcement
        ? { announcement: true }
        : {}),
      ...(type !== "poll" && audience === "staff" ? { private: true } : {}),
    }),
    [
      type,
      title,
      body,
      anonymous,
      tags,
      pollOptions,
      announcement,
      audience,
      anchor,
    ],
  );
  const contentRef = useRef(draftContent);
  contentRef.current = draftContent;
  const savedContent = useRef(
    draftFingerprint({
      type: "question",
      title: "",
      bodyMarkdown: "",
      anonymous: false,
      tags: [],
    }),
  );
  const applyDraft = useCallback((next: DraftRevision) => {
    const content = next.draft.content;
    if (
      !next.draft ||
      !Number.isSafeInteger(next.draft.version) ||
      (content !== null &&
        (!["question", "note", "poll"].includes(content.type) ||
          typeof content.title !== "string" ||
          typeof content.bodyMarkdown !== "string" ||
          typeof content.anonymous !== "boolean" ||
          !Array.isArray(content.tags)))
    )
      throw new Error("Invalid saved draft response.");
    revisionRef.current = next;
    setRevision(next);
    if (content) {
      savedContent.current = draftFingerprint(content);
      setRestoredDraft(true);
      setType(
        anchored.current && content.type === "poll" ? "question" : content.type,
      );
      setTitle(content.title);
      setBody(content.bodyMarkdown);
      setEditorGeneration((generation) => generation + 1);
      setAnonymous(content.anonymous);
      setTags(formatComposerTags(content.tags));
      setPollOptions(content.options ?? ["", ""]);
      setAnnouncement(!anchored.current && Boolean(content.announcement));
      setAudience(content.private ? "staff" : "course");
    } else {
      savedContent.current = draftFingerprint({
        type: "question",
        title: "",
        bodyMarkdown: "",
        anonymous: false,
        tags: [],
      });
      setRestoredDraft(false);
    }
  }, []);
  const loadDraft = useCallback(
    async (isActive: () => boolean) => {
      setDraftLoadPending(true);
      try {
        const next = await getPostDraft(courseId);
        if (!isActive()) return;
        applyDraft(next);
        setDraftStatus(next.draft.content ? "saved" : "idle");
        setLoadingDraft(false);
        setDraftError("");
      } catch (caught) {
        if (isActive()) setDraftError(`Draft not loaded: ${message(caught)}`);
      } finally {
        if (isActive()) setDraftLoadPending(false);
      }
    },
    [applyDraft, courseId],
  );
  useEffect(() => {
    let active = true;
    void loadDraft(() => active);
    return () => {
      active = false;
    };
  }, [loadDraft]);

  const saveDraft = useCallback(async (): Promise<boolean> => {
    if (archived || loadingDraft || conflictRef.current || !revisionRef.current)
      return false;
    if (savePromise.current) return savePromise.current;
    const snapshot = draftFingerprint(contentRef.current);
    if (snapshot === savedContent.current) return true;
    setDraftStatus("saving");
    setDraftError("");
    const request = updatePostDraft(
      courseId,
      revisionRef.current.etag,
      contentRef.current,
      csrfToken,
    );
    const pendingSave = request
      .then((next) => {
        revisionRef.current = next;
        setRevision(next);
        savedContent.current = snapshot;
        const changedDuringSave =
          draftFingerprint(contentRef.current) !== snapshot;
        setDraftStatus(changedDuringSave ? "idle" : "saved");
        setLeaveNotice((current) =>
          current && !changedDuringSave
            ? "Draft saved. You can leave now."
            : current,
        );
        if (changedDuringSave) {
          window.clearTimeout(saveTimer.current);
          saveTimer.current = window.setTimeout(() => void saveDraft(), 700);
        }
        return true;
      })
      .catch((caught) => {
        if (caught instanceof ApiError && caught.status === 412) {
          conflictRef.current = true;
          setDraftStatus("conflict");
          setDraftError(
            "This draft changed elsewhere. Your local text is still here.",
          );
        } else {
          setDraftStatus("error");
          setDraftError(`Draft not saved: ${message(caught)}`);
        }
        setLeaveNotice((current) =>
          current
            ? "Draft was not saved. Retry or discard unsaved changes to leave."
            : current,
        );
        return false;
      })
      .finally(() => {
        savePromise.current = undefined;
      });
    savePromise.current = pendingSave;
    return pendingSave;
  }, [archived, courseId, csrfToken, loadingDraft]);

  useEffect(() => {
    if (
      archived ||
      published ||
      conflictRef.current ||
      loadingDraft ||
      switchingDraft
    )
      return;
    if (draftFingerprint(draftContent) === savedContent.current) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void saveDraft();
    }, 700);
    return () => window.clearTimeout(saveTimer.current);
  }, [
    archived,
    draftContent,
    published,
    saveDraft,
    loadingDraft,
    switchingDraft,
  ]);

  function prepareToLeave() {
    if (switchingDraft || loadingDraft) return false;
    if (archived || published) return true;
    if (savePromise.current) {
      setLeaveNotice(
        "Saving latest draft before leaving. Try again when saved.",
      );
      return false;
    }
    if (conflictRef.current) {
      setLeaveNotice(
        "This draft changed elsewhere. Reload or confirm overwrite before leaving.",
      );
      return false;
    }
    if (draftFingerprint(contentRef.current) === savedContent.current)
      return true;
    if (draftStatus === "error") {
      setLeaveNotice(
        "Draft was not saved. Retry or discard unsaved changes to leave.",
      );
      return false;
    }
    window.clearTimeout(saveTimer.current);
    setLeaveNotice("Saving latest draft before leaving. Try again when saved.");
    void saveDraft();
    return false;
  }
  useEffect(() => {
    onLeaveRequestChange(prepareToLeave);
  });

  async function reloadDraft() {
    if (switchingDraft || savePromise.current) return;
    if (!(await confirm("Replace local changes with the saved draft?"))) return;
    setSwitchingDraft(true);
    window.clearTimeout(saveTimer.current);
    try {
      const next = await getPostDraft(courseId);
      if (next.draft.content === null) {
        setType("question");
        setTitle("");
        setBody("");
        setEditorGeneration((generation) => generation + 1);
        setAnonymous(false);
        setTags("");
        setPollOptions(["", ""]);
        setAnnouncement(false);
        setAudience("course");
      }
      applyDraft(next);
      conflictRef.current = false;
      setDraftStatus(next.draft.content ? "saved" : "idle");
      setDraftError("");
    } catch (caught) {
      setDraftError(message(caught));
    } finally {
      setSwitchingDraft(false);
    }
  }

  async function overwriteDraft() {
    if (switchingDraft || savePromise.current) return;
    if (!(await confirm("Overwrite the saved draft with your local changes?")))
      return;
    setSwitchingDraft(true);
    const local = contentRef.current;
    const snapshot = draftFingerprint(local);
    try {
      const current = await getPostDraft(courseId);
      const next = await updatePostDraft(
        courseId,
        current.etag,
        local,
        csrfToken,
      );
      revisionRef.current = next;
      setRevision(next);
      savedContent.current = snapshot;
      conflictRef.current = false;
      setDraftStatus(
        draftFingerprint(contentRef.current) === snapshot ? "saved" : "idle",
      );
      setDraftError("");
    } catch (caught) {
      setDraftStatus("conflict");
      setDraftError(`Draft not saved: ${message(caught)}`);
    } finally {
      setSwitchingDraft(false);
    }
  }

  async function discardDraft() {
    if (!revisionRef.current || switchingDraft || savePromise.current) return;
    if (
      !(await confirm({
        title: "Discard draft",
        message: "Discard this saved draft?",
        confirmLabel: "Discard",
        destructive: true,
      }))
    )
      return;
    if (
      attachmentQueue.files.length > 0 &&
      !(await confirm("Queued attachments are not saved. Discard them too?"))
    )
      return;
    setSwitchingDraft(true);
    window.clearTimeout(saveTimer.current);
    try {
      const next = await deletePostDraft(
        courseId,
        revisionRef.current.etag,
        csrfToken,
      );
      attachmentQueue.files.forEach((item) => attachmentQueue.remove(item.key));
      revisionRef.current = next;
      setRevision(next);
      savedContent.current = draftFingerprint({
        type: "question",
        title: "",
        bodyMarkdown: "",
        anonymous: false,
        tags: [],
      });
      conflictRef.current = false;
      setRestoredDraft(false);
      setType("question");
      setTitle("");
      setBody("");
      setEditorGeneration((generation) => generation + 1);
      setAnonymous(false);
      setTags("");
      setPollOptions(["", ""]);
      setAnnouncement(false);
      setAudience("course");
      setDraftStatus("idle");
      setDraftError("");
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 412) {
        conflictRef.current = true;
        setDraftStatus("conflict");
        setDraftError(
          "This draft changed elsewhere. Your local text is still here.",
        );
      } else {
        setDraftError(message(caught));
      }
    } finally {
      setSwitchingDraft(false);
    }
  }
  const privately = type !== "poll" && audience === "staff";
  const announcing = !anchor && type === "note" && announcement && !privately;
  const submittedAnonymous = announcing ? false : anonymous;

  useEffect(() => {
    onStateChange(
      Boolean(attachmentQueue.files.length > 0 || published),
      pending || switchingDraft,
    );
  }, [
    onStateChange,
    pending,
    switchingDraft,
    attachmentQueue.files.length,
    published,
  ]);

  useEffect(() => {
    if (type !== "question" || !query) {
      setSuggestions([]);
      setSuggestionsState("idle");
      return;
    }
    let active = true;
    const controller = new AbortController();
    setSuggestions([]);
    setSuggestionsState("loading");
    const timer = window.setTimeout(() => {
      void listPosts(courseId, {
        q: query,
        semanticQuery: relatedSemanticQuery(title, body),
        sort: "relevance",
        type: "question",
        limit: 10,
        signal: controller.signal,
      })
        .then((page) => {
          if (active) {
            setSuggestions(page.data.slice(0, 10));
            setSuggestionsState("ready");
          }
        })
        .catch(() => {
          if (active) setSuggestionsState("error");
        });
    }, 300);
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [courseId, query, title, body, type]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || switchingDraft || loadingDraft || archived) return;
    if (published) {
      setPending(true);
      const complete = await attachmentQueue.upload(
        "post",
        published.id,
        csrfToken,
      );
      setPending(false);
      if (complete) onCreated(published);
      return;
    }
    if (submittedAnonymous && !allowAnonymousPosting) {
      setError(
        "Anonymous posting is disabled for this course. Choose a named post before publishing.",
      );
      return;
    }
    if (privately && !allowPrivatePosting) {
      setError(
        "Private posting is disabled for this course. Choose the entire class before publishing.",
      );
      return;
    }
    const labels = pollOptions.map((label) => label.trim());
    const input: CreatePostInput = {
      type,
      title: title.trim(),
      bodyMarkdown: body,
      anonymous: submittedAnonymous,
      tags: parseComposerTags(tags),
      folderId: folderId || null,
      ...(type === "poll"
        ? {
            options: labels.filter(Boolean).map((label) => ({ label })),
            selectionMode,
            ...(selectionMode === "multiple" ? { maxSelections } : {}),
            ...(closesAt &&
            validCloseDate(closesAt) &&
            !Number.isNaN(Date.parse(closesAt))
              ? { closesAt: new Date(closesAt).toISOString() }
              : {}),
            ...(releaseMode === "live" ? {} : { releaseMode }),
            ...(explanation.trim() ? { explanation: explanation.trim() } : {}),
          }
        : {}),
      ...(announcing ? { announcement: true } : {}),
      ...(privately ? { private: true } : {}),
      ...(anchor ? { anchor } : {}),
      ...(announcing && publishLater
        ? { scheduledFor: new Date(publishAt).toISOString() }
        : {}),
    };
    // Matches the published body below, so a retry keeps its original deadline.
    const payload = JSON.stringify({
      ...input,
      draftVersion: revisionRef.current?.draft.version,
    });
    if (type === "poll") {
      const filled = labels.filter(Boolean);
      if (filled.length < 2) {
        setError("A poll needs at least 2 options.");
        return;
      }
      if (filled.some((label) => label.length > 200)) {
        setError("Poll options must be at most 200 characters.");
        return;
      }
      if (
        new Set(filled.map((label) => label.toLowerCase())).size !==
        filled.length
      ) {
        setError("Poll options must be different from each other.");
        return;
      }
      if (
        selectionMode === "multiple" &&
        (!Number.isInteger(maxSelections) ||
          maxSelections < 2 ||
          maxSelections > filled.length)
      ) {
        setError(`Maximum selections must be between 2 and ${filled.length}.`);
        return;
      }
      if (
        closesAt &&
        (!validCloseDate(closesAt) ||
          Number.isNaN(Date.parse(closesAt)) ||
          (Date.parse(closesAt) <= Date.now() &&
            lastAttempt.current?.body !== payload))
      ) {
        setError("Choose a future poll close time.");
        return;
      }
    }
    if (!input.title || input.title.length > 200) {
      setError("Post title must be between 1 and 200 characters.");
      return;
    }
    if (!input.bodyMarkdown.trim() || input.bodyMarkdown.length > 100000) {
      setError("Post body must be between 1 and 100,000 characters.");
      return;
    }
    if (input.tags.length > 10 || input.tags.some((tag) => tag.length > 40)) {
      setError("Use at most 10 tags of 40 characters each.");
      return;
    }
    window.clearTimeout(saveTimer.current);
    setPending(true);
    setError("");
    let postCreated = false;
    try {
      if (savePromise.current && !(await savePromise.current)) return;
      if (draftFingerprint(contentRef.current) !== savedContent.current) {
        if (!(await saveDraft())) return;
      }
      if (conflictRef.current) return;
      input.draftVersion = revisionRef.current?.draft.version;
      const payload = JSON.stringify(input);
      const key =
        lastAttempt.current?.body === payload
          ? lastAttempt.current.key
          : crypto.randomUUID();
      lastAttempt.current = { body: payload, key };
      const created = await createPost(courseId, input, csrfToken, key);
      postCreated = true;
      setPublished(created);
      const complete = await attachmentQueue.upload(
        "post",
        created.id,
        csrfToken,
      );
      if (complete) onCreated(created);
    } catch (caught) {
      if (
        !postCreated &&
        caught instanceof ApiError &&
        caught.code === "resource_changed"
      ) {
        setError(message(caught));
        onAnchorStale?.();
      } else if (
        !postCreated &&
        caught instanceof ApiError &&
        caught.status === 412
      ) {
        conflictRef.current = true;
        setDraftStatus("conflict");
        setDraftError(
          "This draft changed elsewhere. Your local text is still here.",
        );
      } else {
        setError(message(caught));
      }
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="post-composer" aria-label="Create a post">
      {anchorPreview}
      <div className="section-title">
        <h2>Create a post</h2>
        <button type="button" className="text-button" onClick={onClose}>
          Close composer
        </button>
      </div>
      {restoredDraft && (
        <p role="status">Saved draft restored for this course.</p>
      )}
      {loadingDraft && (
        <p role="status" className="loading-line">
          Loading saved draft…
        </p>
      )}
      {loadingDraft && draftError && (
        <button
          type="button"
          className="text-button"
          disabled={draftLoadPending}
          onClick={() => void loadDraft(() => true)}
        >
          Retry loading draft
        </button>
      )}
      {!loadingDraft && revision?.draft.content && !published && (
        <button
          type="button"
          className="text-button"
          disabled={pending || switchingDraft}
          onClick={() => void discardDraft()}
        >
          Discard draft
        </button>
      )}
      {archived && (
        <p role="status">
          This course is archived. Drafts can be read or discarded, but not
          edited or published.
        </p>
      )}
      {draftStatus === "saving" && <p role="status">Saving draft…</p>}
      {draftStatus === "saved" && <p role="status">Draft saved.</p>}
      {leaveNotice && <p role="status">{leaveNotice}</p>}
      {draftError && (
        <p className="form-message error" role="alert">
          {draftError}
        </p>
      )}
      {draftStatus === "error" && (
        <button
          type="button"
          className="text-button"
          disabled={pending || switchingDraft}
          onClick={() => void saveDraft()}
        >
          Retry draft save
        </button>
      )}
      {(draftStatus === "error" || draftStatus === "conflict") && (
        <button
          type="button"
          className="text-button"
          disabled={pending || switchingDraft}
          onClick={onDiscardLocalChanges}
        >
          Discard unsaved changes and close
        </button>
      )}
      {draftStatus === "conflict" && (
        <div>
          <button
            type="button"
            className="text-button"
            disabled={pending || switchingDraft}
            onClick={() => void reloadDraft()}
          >
            Reload saved draft
          </button>
          <button
            type="button"
            className="text-button"
            disabled={pending || switchingDraft}
            onClick={() => void overwriteDraft()}
          >
            Overwrite saved draft
          </button>
        </div>
      )}
      <p>
        Attachments are not saved with drafts and will not return after a
        reload.
      </p>
      <form onSubmit={submit} noValidate>
        {published ? (
          <p role="status">
            Post published. Retry any failed attachments, or view the post now.
          </p>
        ) : (
          <>
            <label>
              Post type
              <select
                value={type}
                disabled={archived || pending || switchingDraft || loadingDraft}
                onChange={(event) =>
                  setType(event.target.value as "question" | "note" | "poll")
                }
              >
                <option value="question">Question</option>
                <option value="note">Note</option>
                {staff && <option value="poll">Poll</option>}
              </select>
            </label>
            <label>
              Post title
              <textarea
                aria-label="Post title"
                className="post-title-input"
                rows={1}
                disabled={archived || pending || switchingDraft || loadingDraft}
                value={title.replace(/\r\n?/g, "\n")}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  const caret = event.currentTarget.selectionStart;
                  setTitle((current) =>
                    editDraftMetadataText(current, value, caret),
                  );
                }}
                maxLength={
                  MAX_DRAFT_FIELD_LENGTH - (title.match(/\r\n/g)?.length ?? 0)
                }
                required
              />
            </label>
            <MarkdownEditorField
              key={editorGeneration}
              label="Post body"
              disabled={archived || pending || switchingDraft || loadingDraft}
              value={body}
              onChange={setBody}
              containerRef={bodyField}
            />
            {type === "poll" && (
              <fieldset className="poll-options-editor">
                <legend>Poll options</legend>
                {pollOptions.map((label, index) => (
                  <div key={index} className="poll-option-row">
                    <textarea
                      aria-label={`Option ${index + 1}`}
                      rows={1}
                      value={label.replace(/\r\n?/g, "\n")}
                      disabled={
                        archived || pending || switchingDraft || loadingDraft
                      }
                      maxLength={
                        MAX_DRAFT_FIELD_LENGTH -
                        (label.match(/\r\n/g)?.length ?? 0)
                      }
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        const caret = event.currentTarget.selectionStart;
                        setPollOptions((current) =>
                          current.map((option, position) =>
                            position === index
                              ? editDraftMetadataText(option, value, caret)
                              : option,
                          ),
                        );
                      }}
                    />
                    {pollOptions.length > 2 && (
                      <button
                        type="button"
                        className="text-button"
                        aria-label={`Remove option ${index + 1}`}
                        disabled={
                          archived || pending || switchingDraft || loadingDraft
                        }
                        onClick={() =>
                          setPollOptions((current) =>
                            current.filter((_, position) => position !== index),
                          )
                        }
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
                {pollOptions.length < MAX_POLL_OPTIONS && (
                  <button
                    type="button"
                    className="text-button"
                    disabled={
                      archived || pending || switchingDraft || loadingDraft
                    }
                    onClick={() =>
                      setPollOptions((current) => [...current, ""])
                    }
                  >
                    + Add option
                  </button>
                )}
              </fieldset>
            )}
            {type === "poll" && (
              <div className="poll-settings">
                <label>
                  Selection mode
                  <select
                    value={selectionMode}
                    onChange={(event) => {
                      const mode = event.target.value as "single" | "multiple";
                      setSelectionMode(mode);
                      if (mode === "multiple")
                        setReleaseMode((current) =>
                          current === "live" ? "manual" : current,
                        );
                    }}
                  >
                    <option value="single">Choose one</option>
                    <option value="multiple">Choose multiple</option>
                  </select>
                </label>
                {selectionMode === "multiple" && (
                  <label>
                    Maximum selections
                    <input
                      type="number"
                      min={2}
                      max={MAX_POLL_OPTIONS}
                      value={maxSelections}
                      onChange={(event) =>
                        setMaxSelections(Number(event.target.value))
                      }
                    />
                  </label>
                )}
                <label>
                  Close time (optional)
                  <input
                    type="datetime-local"
                    value={closesAt}
                    onChange={(event) => setClosesAt(event.target.value)}
                  />
                </label>
                <label>
                  Results release
                  <select
                    value={releaseMode}
                    onChange={(event) =>
                      setReleaseMode(
                        event.target.value as "live" | "manual" | "automatic",
                      )
                    }
                  >
                    {selectionMode === "single" && (
                      <option value="live">Live</option>
                    )}
                    <option value="manual">Staff release</option>
                    <option value="automatic">Automatically when closed</option>
                  </select>
                </label>
                <label>
                  Results explanation (optional)
                  <textarea
                    value={explanation}
                    onChange={(event) => setExplanation(event.target.value)}
                  />
                </label>
              </div>
            )}
            <label>
              Tags (comma-separated)
              <input
                value={tags}
                disabled={archived || pending || switchingDraft || loadingDraft}
                onChange={(event) => setTags(event.target.value)}
              />
            </label>
            <label>
              Post folder
              <select
                value={folderId}
                onChange={(event) => setFolderId(event.target.value)}
              >
                <option value="">No folder</option>
                {folders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {folder.name}
                  </option>
                ))}
              </select>
            </label>
            {type !== "poll" && (
              <label>
                Visibility
                <select
                  value={audience}
                  disabled={
                    archived || pending || switchingDraft || loadingDraft
                  }
                  onChange={(event) =>
                    setAudience(event.target.value as "course" | "staff")
                  }
                >
                  <option value="course">Public — everyone in course</option>
                  {allowPrivatePosting && (
                    <option value="staff">
                      Private — only you and current instructors/TAs
                    </option>
                  )}
                </select>
              </label>
            )}
            {staff && type === "note" && (
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={announcing}
                  disabled={archived || pending || switchingDraft || privately}
                  onChange={(event) => setAnnouncement(event.target.checked)}
                />
                Post as announcement (pinned; email sent to subscribers)
              </label>
            )}
            {allowAnonymousPosting && (
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={submittedAnonymous}
                  disabled={archived || pending || switchingDraft || announcing}
                  onChange={(event) => setAnonymous(event.target.checked)}
                />
                Post anonymously
              </label>
            )}
            {staff && announcing && (
              <fieldset className="publish-choice">
                <legend>Publish</legend>
                <label className="checkbox-label">
                  <input
                    type="radio"
                    name="publish-when"
                    checked={!publishLater}
                    disabled={archived || pending || switchingDraft}
                    onChange={() => setPublishLater(false)}
                  />
                  Now
                </label>
                <label className="checkbox-label">
                  <input
                    type="radio"
                    name="publish-when"
                    checked={publishLater}
                    disabled={archived || pending || switchingDraft}
                    onChange={() => setPublishLater(true)}
                  />
                  Later
                </label>
                {publishLater && (
                  <label>
                    Publish at
                    <input
                      type="datetime-local"
                      value={publishAt}
                      disabled={archived || pending || switchingDraft}
                      onChange={(event) => setPublishAt(event.target.value)}
                      required
                    />
                  </label>
                )}
              </fieldset>
            )}
          </>
        )}
        {!archived && (
          <AttachmentSelection
            queue={attachmentQueue}
            disabled={pending || switchingDraft}
          />
        )}
        {!allowAnonymousPosting && submittedAnonymous && !published && (
          <p className="form-message error">
            Anonymous posting is now disabled. Your draft is unchanged.{" "}
            <button
              type="button"
              className="text-button"
              onClick={() => setAnonymous(false)}
            >
              Switch to named post
            </button>
          </p>
        )}
        {!allowPrivatePosting && privately && !published && (
          <p className="form-message error">
            Private posting is now disabled. Your draft is unchanged.{" "}
            <button
              type="button"
              className="text-button"
              onClick={() => setAudience("course")}
            >
              Switch to entire class
            </button>
          </p>
        )}
        {error && (
          <p className="form-message error" role="alert">
            {error}
          </p>
        )}
        <button
          className="button primary"
          type="submit"
          disabled={
            pending || switchingDraft || archived || draftStatus === "conflict"
          }
        >
          {pending
            ? "Publishing…"
            : published
              ? "Retry attachments"
              : "Publish post"}
        </button>
        {published && (
          <button
            type="button"
            className="text-button"
            disabled={pending}
            onClick={() => onCreated(published)}
          >
            View published post
          </button>
        )}
      </form>
      {type === "question" && query && (
        <div className="related-questions">
          <div className="section-title">
            <h3>Related questions</h3>
          </div>
          {suggestionsState === "loading" && (
            <p role="status">Finding related questions…</p>
          )}
          {suggestionsState === "error" && (
            <p role="alert">Related questions are unavailable.</p>
          )}
          {suggestionsState === "ready" &&
            (suggestions.length ? (
              <ul>
                {suggestions.map((post) => (
                  <li key={post.id}>
                    <a
                      href={postPath(courseId, post.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <strong>{post.title}</strong>
                      <div className="post-card-preview post-markdown">
                        <PostBody bodyMarkdown={post.bodyMarkdown} inertLinks />
                      </div>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No related questions found.</p>
            ))}
        </div>
      )}
    </section>
  );
}

function MergeControl({
  source,
  courseId,
  csrfToken,
  onBeforeMerge,
  onPendingChange,
  onMerged,
}: {
  source: Post;
  courseId: string;
  csrfToken: string;
  onBeforeMerge: () => Promise<boolean>;
  onPendingChange: (pending: boolean) => void;
  onMerged: (targetId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [candidates, setCandidates] = useState<Post[]>([]);
  const [target, setTarget] = useState<Post>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open || !query.trim()) {
      setCandidates([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void listPosts(courseId, {
        q: query.trim(),
        sort: "relevance",
        limit: 10,
        signal: controller.signal,
      })
        .then((page) =>
          setCandidates(page.data.filter((post) => post.id !== source.id)),
        )
        .catch(() => {
          if (!controller.signal.aborted)
            setError("Could not search canonical posts.");
        });
    }, 300);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [courseId, open, query, source.id]);
  async function confirm() {
    if (!target || pending || !(await onBeforeMerge())) return;
    setPending(true);
    onPendingChange(true);
    setError("");
    try {
      await confirmMergePost(source, target.id, csrfToken);
      onMerged(target.id);
    } catch (caught) {
      setError(message(caught));
    } finally {
      setPending(false);
      onPendingChange(false);
    }
  }
  return (
    <div className="post-merge-control">
      <button
        type="button"
        className="button secondary compact"
        onClick={() => setOpen((value) => !value)}
      >
        <ActionIcon name="merge" />
        Merge as duplicate
      </button>
      {open && (
        <div>
          <label>
            Find canonical post
            <input
              type="search"
              aria-label="Find canonical post"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setTarget(undefined);
                setCandidates([]);
              }}
            />
          </label>
          {candidates.length > 0 && (
            <ul>
              {candidates.map((candidate) => (
                <li key={candidate.id}>
                  <a
                    href={postPath(courseId, candidate.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-button"
                    onClick={() => setTarget(candidate)}
                  >
                    {candidate.title}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {target && <p>Merge into {target.title}</p>}
          <button
            type="button"
            className="button primary"
            disabled={!target || pending}
            onClick={() => void confirm()}
          >
            Confirm merge
          </button>
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}

type DiscussionProps = {
  courseId: string;
  course?: Course;
  csrfToken: string;
  userId?: string;
  query?: string;
  postId?: string;
  onNavigate: (path: string) => void;
  onQueryChange?: (query: string) => void;
  /** Feed filters from the URL; without onFiltersChange the feed keeps its own. */
  filters?: FeedFilters;
  onFiltersChange?: (filters: FeedFilters) => void;
  onBeforeLeaveChange?: (guard: () => Promise<boolean>) => void;
  /** Whether the viewer is course staff, when the caller already knows. */
  staff?: boolean;
};

export function Discussion(props: DiscussionProps) {
  return <DiscussionContent key={props.courseId} {...props} />;
}

function PostEditor({
  post,
  csrfToken,
  folders,
  onClose,
  onChanged,
  onStateChange,
}: {
  post: Post;
  csrfToken: string;
  folders: PostFolder[];
  onClose: () => void;
  onChanged: (post: Post) => void;
  onStateChange: (dirty: boolean, pending: boolean) => void;
}) {
  const [title, setTitle] = useState(post.title);
  const [body, setBody] = useState(post.bodyMarkdown);
  const [tags, setTags] = useState(post.tags.join(", "));
  const [folderId, setFolderId] = useState(post.folder?.id ?? "");
  const revision = useRef(post);
  const previousFolders = useRef(folders);
  useEffect(() => {
    if (
      previousFolders.current.some((folder) => folder.id === folderId) &&
      !folders.some((folder) => folder.id === folderId)
    )
      setFolderId("");
    if (
      previousFolders.current.some(
        (folder) => folder.id === revision.current.folder?.id,
      ) &&
      !folders.some((folder) => folder.id === revision.current.folder?.id)
    )
      revision.current = {
        ...revision.current,
        folder: null,
        version: revision.current.version + 1,
      };
    previousFolders.current = folders;
  }, [folderId, folders]);
  const [anonymous, setAnonymous] = useState(post.anonymous);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const queue = useAttachmentQueue();
  const draft = {
    title: title.trim(),
    bodyMarkdown: body,
    anonymous,
    tags: tags
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean),
    folderId: folderId || null,
  };
  const payload = JSON.stringify(draft);
  const [savedPayload, setSavedPayload] = useState(payload);
  const latestPayload = useRef(payload);
  latestPayload.current = payload;
  const [conflict, setConflict] = useState(false);
  const [review, setReview] = useState<Post>();
  const [filesAttempted, setFilesAttempted] = useState(false);
  const dirty = payload !== savedPayload || queue.files.length > 0;
  useEffect(() => {
    onStateChange(dirty, pending);
  }, [dirty, pending, onStateChange]);

  async function refresh() {
    const next = await getPost(post.id);
    if (
      "redirectToPostId" in next ||
      next.deleted ||
      next.courseId !== post.courseId ||
      next.duplicateStatus === "confirmed"
    )
      throw new Error(
        "This post is no longer editable. Your draft has been retained.",
      );
    revision.current = next;
    onChanged(next);
    return next;
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || conflict) return;
    if (!draft.title || draft.title.length > 200) {
      setError("Post title must be between 1 and 200 characters.");
      return;
    }
    if (!draft.bodyMarkdown.trim() || draft.bodyMarkdown.length > 100000) {
      setError("Post body must be between 1 and 100,000 characters.");
      return;
    }
    if (draft.tags.length > 10 || draft.tags.some((tag) => tag.length > 40)) {
      setError("Use at most 10 tags of 40 characters each.");
      return;
    }
    setPending(true);
    setError("");
    setReview(undefined);
    try {
      if (payload !== savedPayload) {
        const saved = await updatePost(revision.current, draft, csrfToken);
        const savedFolderId = saved.folder?.id;
        if (
          savedFolderId &&
          !previousFolders.current.some((folder) => folder.id === savedFolderId)
        )
          await refresh();
        else {
          revision.current = saved;
          onChanged(saved);
        }
        setSavedPayload(payload);
      }
      setFilesAttempted(queue.files.length > 0);
      const complete = await queue.upload(
        "post",
        post.id,
        csrfToken,
        async () => {
          await refresh();
        },
      );
      if (complete && latestPayload.current === payload) onClose();
    } catch (caught) {
      setError(message(caught));
      if (caught instanceof ApiError && caught.status === 412)
        setConflict(true);
    } finally {
      setPending(false);
    }
  }
  async function removeFile(id: string) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await deleteAttachment(id, csrfToken);
      await refresh();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setPending(false);
    }
  }
  async function reviewLatest() {
    setPending(true);
    setError("");
    try {
      setReview(await refresh());
      setConflict(false);
    } catch (caught) {
      setError(message(caught));
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="post-composer" aria-label="Edit post">
      <h2>Edit post</h2>
      <form onSubmit={submit} noValidate>
        <label>
          Post title
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={201}
            required
          />
        </label>
        <MarkdownEditorField
          label="Post body"
          value={body}
          onChange={setBody}
        />
        <label>
          Tags (comma-separated)
          <input
            value={tags}
            onChange={(event) => setTags(event.target.value)}
          />
        </label>
        <label>
          Post folder
          <select
            value={folderId}
            onChange={(event) => setFolderId(event.target.value)}
          >
            <option value="">No folder</option>
            {folders.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.name}
              </option>
            ))}
          </select>
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={anonymous}
            onChange={(event) => setAnonymous(event.target.checked)}
          />
          Post anonymously
        </label>
        <AttachmentManager
          kind="post"
          parentId={post.id}
          attachments={post.attachments ?? []}
          canEdit={false}
          csrfToken={csrfToken}
          onChanged={() => {}}
        />
        {(post.attachments ?? []).map((file) => (
          <button
            key={file.id}
            type="button"
            className="text-button danger"
            disabled={pending}
            onClick={() => void removeFile(file.id)}
            aria-label={`Remove ${file.fileName}`}
          >
            Remove {file.fileName}
          </button>
        ))}
        <AttachmentSelection
          queue={queue}
          disabled={pending}
          existingCount={post.attachments?.length ?? 0}
        />
        {error && (
          <p className="form-message error" role="alert">
            {error}
          </p>
        )}
        {conflict && (
          <>
            <p>
              Your draft is intact. Review the latest post before saving again.
            </p>
            <button
              type="button"
              className="button secondary"
              disabled={pending}
              onClick={() => void reviewLatest()}
            >
              Review latest post
            </button>
          </>
        )}
        {review && (
          <section aria-label="Latest saved post">
            <h3>{review.title}</h3>
            <PostBody bodyMarkdown={review.bodyMarkdown} />
            <p>
              Tags: {review.tags.join(", ")} ·{" "}
              {review.anonymous ? "Anonymous" : "Named"}
            </p>
            <p>
              Latest saved version loaded. Compare it with your draft before
              saving again.
            </p>
          </section>
        )}
        <button
          type="submit"
          className="button primary"
          disabled={pending || conflict}
        >
          {pending
            ? "Saving…"
            : filesAttempted &&
                payload === savedPayload &&
                queue.files.length > 0
              ? "Retry attachments"
              : "Save post"}
        </button>
        <button
          type="button"
          className="text-button"
          disabled={pending}
          onClick={onClose}
        >
          Cancel editing
        </button>
      </form>
    </section>
  );
}

function FolderManager({
  courseId,
  csrfToken,
  folders,
  onChanged,
}: {
  courseId: string;
  csrfToken: string;
  folders: PostFolder[];
  onChanged: (deletedFolderId?: string) => void;
}) {
  const confirm = useConfirm();
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string>();
  const [editName, setEditName] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const nameTooLong = Array.from(name.trim()).length > 64;
  const editNameTooLong = Array.from(editName.trim()).length > 64;
  async function run(work: () => Promise<unknown>, deletedFolderId?: string) {
    setPending(true);
    setError("");
    try {
      await work();
      onChanged(deletedFolderId);
    } catch (caught) {
      setError(message(caught));
    } finally {
      setPending(false);
    }
  }
  return (
    <details className="folder-manager">
      <summary>Manage folders</summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            await createPostFolder(courseId, name, csrfToken);
            setName("");
          });
        }}
      >
        <label>
          New folder name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </label>
        {nameTooLong && (
          <p role="alert">Folder name must be at most 64 characters.</p>
        )}
        <button
          type="submit"
          className="text-button"
          disabled={pending || !name.trim() || nameTooLong}
        >
          Add folder
        </button>
      </form>
      <ul aria-label="Managed folders">
        {folders.map((folder) => (
          <li key={folder.id}>
            {editing === folder.id ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    await renamePostFolder(
                      courseId,
                      folder.id,
                      editName,
                      csrfToken,
                    );
                    setEditing(undefined);
                  });
                }}
              >
                <label>
                  Rename {folder.name}
                  <input
                    value={editName}
                    onChange={(event) => setEditName(event.target.value)}
                    required
                  />
                </label>
                {editNameTooLong && (
                  <p role="alert">Folder name must be at most 64 characters.</p>
                )}
                <button
                  type="submit"
                  className="text-button"
                  disabled={pending || !editName.trim() || editNameTooLong}
                >
                  Save name
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setEditing(undefined)}
                >
                  Cancel
                </button>
              </form>
            ) : (
              <>
                <span>{folder.name}</span>{" "}
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setEditing(folder.id);
                    setEditName(folder.name);
                  }}
                >
                  Rename
                </button>
                <button
                  type="button"
                  className="text-button danger"
                  disabled={pending}
                  onClick={async () => {
                    if (
                      await confirm({
                        title: "Delete folder",
                        message: `Delete ${folder.name}? Its posts will have no folder.`,
                        confirmLabel: "Delete",
                        destructive: true,
                      })
                    )
                      void run(
                        () => deletePostFolder(courseId, folder.id, csrfToken),
                        folder.id,
                      );
                  }}
                >
                  Delete
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}

function DiscussionContent({
  courseId,
  course: sharedCourse,
  csrfToken,
  userId,
  query,
  postId,
  onNavigate,
  onQueryChange,
  filters: routeFilters,
  onFiltersChange,
  onBeforeLeaveChange,
  staff: knownStaff,
}: DiscussionProps) {
  const confirm = useConfirm();
  const [localCourse, setCourse] = useState<Course>();
  const course = sharedCourse ?? localCourse;
  const [courseError, setCourseError] = useState("");
  const [draftQuery, setDraftQuery] = useState(query ?? "");
  const [items, setItems] = useState<Post[]>([]);
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(
    () => new Set(),
  );
  const [mergedItems, setMergedItems] = useState<MergedPost[]>([]);
  // Start from the caller's answer so staff-only filter entries do not pop in.
  const [staff, setStaff] = useState(knownStaff ?? false);
  const [folders, setFolders] = useState<PostFolder[]>([]);
  const [folderError, setFolderError] = useState("");
  const [folderCycle, setFolderCycle] = useState(0);
  const [role, setRole] = useState<"student" | "ta" | "instructor">();
  const [postView, setPostView] = useState<"posts" | "duplicates">("posts");
  const filterOverlay = useFilterOverlay(courseId, postId);
  const closeFilterOverlay = filterOverlay.close;
  const [tagLimitReached, setTagLimitReached] = useState(false);
  const [showAllFolders, setShowAllFolders] = useState(false);
  const [localFilters, setLocalFilters] = useState<FeedFilters>({});
  // Locally, a chosen sort belongs to the search it was chosen for; the URL drops it on a new search.
  const [localSortQuery, setLocalSortQuery] = useState<string>();
  const [pinPending, setPinPending] = useState(false);
  const [pinError, setPinError] = useState("");
  const [lockPending, setLockPending] = useState(false);
  const [lockError, setLockError] = useState("");
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [readError, setReadError] = useState("");
  const [detailCycle, setDetailCycle] = useState(0);
  const [reviewError, setReviewError] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedError, setFeedError] = useState("");
  const [pageError, setPageError] = useState("");
  const [pagePending, setPagePending] = useState(false);
  const [feedCycle, setFeedCycle] = useState(0);
  const [feedSnapshot, setFeedSnapshot] = useState<string | null>(null);
  const [newPostCount, setNewPostCount] = useState(0);
  const [composerOpen, setComposerOpen] = useState(false);
  const [detail, setDetail] = useState<PostDetail>();
  const [detailError, setDetailError] = useState("");
  const currentPostRoute = useRef({ courseId, postId });
  currentPostRoute.current = { courseId, postId };
  const canEditDetail =
    !!detail &&
    !detail.deleted &&
    course?.status === "active" &&
    !!role &&
    detail.duplicateStatus !== "confirmed" &&
    (staff || (!!userId && detail.author.userId === userId));
  const [editingPostId, setEditingPostId] = useState<string>();
  const [mergePending, setMergePending] = useState(false);
  const [selectedReviewId, setSelectedReviewId] = useState<string>();
  const detailRegion = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!postId && !selectedReviewId && !composerOpen) return;
    closeFilterOverlay();
    if (
      (typeof window.matchMedia !== "function" ||
        window.matchMedia("(max-width: 850px)").matches) &&
      document.activeElement?.closest(".discussion-feed, .filter-overlay")
    )
      detailRegion.current?.focus();
  }, [postId, selectedReviewId, composerOpen, closeFilterOverlay]);
  const [reviewDetail, setReviewDetail] = useState<Post>();
  const [reviewDetailError, setReviewDetailError] = useState("");
  const [composerSeed, setComposerSeed] = useState<{
    title: string;
    id: number;
  }>();
  const composerState = useRef({ dirty: false, pending: false });
  const composerLeaveRequest = useRef<() => boolean>(() => true);
  const editorState = useRef({ dirty: false, pending: false });
  const listScroll = useRef(0);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchClear = useRef<HTMLButtonElement>(null);
  const [desktopTools, setDesktopTools] = useState(
    () =>
      typeof window.matchMedia !== "function" ||
      window.matchMedia("(min-width: 851px)").matches,
  );
  const [searchExpanded, setSearchExpanded] = useState(!!query);
  const searchToggle = useRef<HTMLButtonElement>(null);
  const searchRegion = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (desktopTools || !searchExpanded) return;
    const dismissSearch = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !searchRegion.current?.contains(event.target) &&
        !searchToggle.current?.contains(event.target)
      )
        setSearchExpanded(false);
    };
    document.addEventListener("pointerdown", dismissSearch);
    return () => document.removeEventListener("pointerdown", dismissSearch);
  }, [desktopTools, searchExpanded]);
  const requestSearchFocus = useRef<"input" | "clear" | null>(null);
  const showSearch = useCallback(() => {
    if (desktopTools || searchExpanded) searchInput.current?.focus();
    else {
      requestSearchFocus.current = "input";
      setSearchExpanded(true);
    }
  }, [desktopTools, searchExpanded]);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(min-width: 851px)");
    const update = () => {
      if (document.activeElement === searchInput.current) {
        requestSearchFocus.current = "input";
        if (!media.matches) setSearchExpanded(true);
      } else if (document.activeElement === searchClear.current) {
        requestSearchFocus.current = "clear";
        if (!media.matches) setSearchExpanded(true);
      } else if (
        media.matches &&
        document.activeElement === searchToggle.current
      ) {
        requestSearchFocus.current = "input";
      }
      setDesktopTools(media.matches);
    };
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useLayoutEffect(() => {
    if (requestSearchFocus.current) {
      (requestSearchFocus.current === "clear"
        ? searchClear
        : searchInput
      ).current?.focus();
      requestSearchFocus.current = null;
    }
  }, [desktopTools, searchExpanded]);
  // "/" focuses search unless the reader is typing somewhere.
  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (
        event.key !== "/" ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      const target = event.target as HTMLElement | null;
      if (
        target?.isContentEditable ||
        target?.closest('[contenteditable="true"]') ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "")
      )
        return;
      event.preventDefault();
      showSearch();
    };
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, [showSearch]);
  const lastRequestedQuery = useRef<string | undefined>(undefined);
  const pageBusy = useRef(false);
  // Scrolling near the end of the feed loads the next page automatically.
  const feedEnd = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef<() => void>(() => {});
  const currentFeed = useRef(0);
  const activeFilters = onFiltersChange ? (routeFilters ?? {}) : localFilters;
  const activeFiltersRef = useRef(activeFilters);
  activeFiltersRef.current = activeFilters;
  const onFiltersChangeRef = useRef(onFiltersChange);
  onFiltersChangeRef.current = onFiltersChange;
  const changeFilters = useCallback((next: FeedFilters) => {
    activeFiltersRef.current = next;
    if (onFiltersChangeRef.current) onFiltersChangeRef.current(next);
    else setLocalFilters(next);
  }, []);
  const deletedPostIds = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    setFolderError("");
    void listPostFolders(courseId)
      .then((next) => {
        if (active) {
          setFolders(next);
          const currentFilters = activeFiltersRef.current;
          const selected = currentFilters.folders?.filter((id) =>
            next.some((folder) => folder.id === id),
          );
          if (
            currentFilters.folders?.some((id) => id !== "unfiled") &&
            selected?.length !== currentFilters.folders.length
          )
            changeFilters({
              ...currentFilters,
              folders: selected?.length ? selected : ["unfiled"],
            });
          if (folderCycle > 0)
            setDetail((current) => {
              if (!current || current.deleted || !current.folder)
                return current;
              const folder = next.find(
                (item) => item.id === current.folder?.id,
              );
              return folder?.name === current.folder.name
                ? current
                : {
                    ...current,
                    folder: folder ?? null,
                    version: current.version + (folder ? 0 : 1),
                  };
            });
        }
      })
      .catch((caught) => {
        if (active) setFolderError(message(caught));
      });
    return () => {
      active = false;
    };
  }, [changeFilters, courseId, folderCycle]);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    void getMembership(courseId, userId)
      .then(({ data }) => {
        if (!active) return;
        setRole(data.role);
        setStaff(data.role === "ta" || data.role === "instructor");
      })
      .catch(() => {
        if (active) setStaff(false);
      });
    return () => {
      active = false;
    };
  }, [courseId, userId]);

  useEffect(() => {
    if (sharedCourse) return;
    let active = true;
    setCourse(undefined);
    setCourseError("");
    void getCourse(courseId)
      .then((result) => {
        if (active) setCourse(result.data);
      })
      .catch((caught) => {
        if (active) setCourseError(message(caught));
      });
    return () => {
      active = false;
    };
  }, [courseId, sharedCourse]);
  useEffect(() => {
    const incoming = query ?? "";
    const ownUpdate = incoming === lastRequestedQuery.current;
    lastRequestedQuery.current = undefined;
    setDraftQuery((current) =>
      ownUpdate && current.trim() !== incoming ? current : incoming,
    );
  }, [query]);
  useEffect(() => {
    const next = draftQuery.trim();
    if (!next || next === (query ?? "")) return;
    const timer = window.setTimeout(() => {
      lastRequestedQuery.current = next;
      onQueryChange?.(next);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draftQuery, onQueryChange, query]);
  const filterOptions = feedFilters(userId, staff);
  const activeFilter = useMemo(
    () =>
      feedFilters(userId, staff).find(
        (item) => item.key === activeFilters.filter,
      ),
    [userId, staff, activeFilters.filter],
  );
  const filter = activeFilter?.key ?? "all";
  // Filters may arrive as fresh objects on each render, so tags keep their identity by content.
  const tagKey = JSON.stringify([
    activeFilters.tags ?? [],
    activeFilters.tagMatch ?? null,
  ]);
  const [tags, tagMatch] = useMemo(() => {
    const [list, match] = JSON.parse(tagKey) as [string[], "any" | null];
    return [list, match ?? undefined] as const;
  }, [tagKey]);
  const chosenSort =
    onFiltersChange || localSortQuery === query
      ? activeFilters.sort
      : undefined;
  const sort: PostSort =
    chosenSort && (query || chosenSort !== "relevance")
      ? chosenSort
      : query
        ? "relevance"
        : "recent_activity";
  const search = feedSearch(query, activeFilters);
  const activeFilterCount =
    (filter !== "all" ? 1 : 0) +
    (activeFilters.folders?.length ? 1 : 0) +
    tags.length;
  const selectedFolderIds = new Set(activeFilters.folders ?? []);
  const visibleFolders = showAllFolders
    ? folders
    : folders.filter(
        (folder, index) =>
          index < FOLDER_PREVIEW_COUNT || selectedFolderIds.has(folder.id),
      );
  function clearAllFilters() {
    const next = { ...activeFilters };
    delete next.filter;
    delete next.folders;
    delete next.tags;
    delete next.tagMatch;
    setTagLimitReached(false);
    changeFilters(next);
  }
  const searchRef = useRef(search);
  searchRef.current = search;
  function changeTags(nextTags: string[]) {
    const next = { ...activeFilters };
    if (nextTags.length) next.tags = nextTags;
    else delete next.tags;
    if (nextTags.length < 2) delete next.tagMatch;
    setTagLimitReached(false);
    changeFilters(next);
  }
  /** A tag chip adds its tag, or removes it when it is already active. */
  function selectTag(next: string) {
    if (hasTag(tags, next))
      changeTags(
        tags.filter((tag) => tag.toLowerCase() !== next.toLowerCase()),
      );
    else if (tags.length >= MAX_FEED_TAGS) setTagLimitReached(true);
    else changeTags([...tags, next]);
  }
  useEffect(() => {
    const generation = ++currentFeed.current;
    const controller = new AbortController();
    setItems([]);
    setMergedItems([]);
    setCursor(null);
    setFeedError("");
    setPageError("");
    setFeedSnapshot(null);
    setNewPostCount(0);
    setLoading(true);
    setPagePending(false);
    pageBusy.current = false;
    const options = {
      ...(postView === "duplicates"
        ? query
          ? { q: query, sort: "relevance" as const }
          : {}
        : feedOptions(
            query,
            // `filter` already falls back to all posts for students.
            feedFilters(userId, true).find((item) => item.key === filter),
            sort,
            tags,
            tagMatch,
            activeFilters.folders,
          )),
      signal: controller.signal,
    };
    void (
      postView === "duplicates"
        ? listMergedPosts(courseId, options)
        : listPosts(courseId, options)
    )
      .then((page) => {
        if (currentFeed.current !== generation) return;
        if (postView === "duplicates")
          setMergedItems(page.data as MergedPost[]);
        else {
          setItems(
            (page.data as Post[]).filter(
              (post) => !deletedPostIds.current.has(post.id),
            ),
          );
          setFeedSnapshot("snapshot" in page ? (page.snapshot ?? null) : null);
        }
        setCursor(page.page.nextCursor);
        setLoading(false);
      })
      .catch((caught) => {
        if (currentFeed.current !== generation) return;
        setFeedError(message(caught));
        setLoading(false);
      });
    return () => {
      controller.abort();
      if (currentFeed.current === generation)
        currentFeed.current = generation + 1;
    };
  }, [
    courseId,
    query,
    feedCycle,
    postView,
    filter,
    sort,
    tags,
    tagMatch,
    activeFilters.folders,
    userId,
  ]);
  useEffect(() => {
    if (!feedSnapshot || postView !== "posts" || loading) return;
    let active = true;
    let pending = false;
    const options = feedOptions(
      query,
      activeFilter,
      sort,
      tags,
      tagMatch,
      activeFilters.folders,
    );
    const check = () => {
      if (document.visibilityState === "hidden" || pending) return;
      pending = true;
      void countNewPosts(courseId, feedSnapshot, options)
        .then((count) => {
          if (active) setNewPostCount(count);
        })
        .catch(() => {
          /* Keep the current feed and last known count on polling failure. */
        })
        .finally(() => {
          pending = false;
        });
    };
    check();
    const timer = window.setInterval(check, 20_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [
    courseId,
    feedSnapshot,
    postView,
    loading,
    query,
    filter,
    activeFilter,
    sort,
    tags,
    tagMatch,
    activeFilters.folders,
  ]);
  useEffect(() => {
    if (!postId) {
      setDetail(undefined);
      setDetailError("");
      return;
    }
    let active = true;
    const controller = new AbortController();
    setDetail(undefined);
    setDetailError("");
    setDeleteError("");
    void getPost(postId, controller.signal)
      .then((next) => {
        if (active) {
          if ("redirectToPostId" in next)
            onNavigate(
              postPath(courseId, next.redirectToPostId, searchRef.current),
            );
          else if (next.courseId !== courseId)
            setDetailError("This post is unavailable.");
          else setDetail(next);
        }
      })
      .catch(() => {
        if (active) setDetailError("This post is unavailable.");
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [courseId, onNavigate, postId, detailCycle]);
  useEffect(() => {
    if (!listScroll.current) return;
    if (postId || composerOpen) window.scrollTo(0, 0);
    else {
      window.scrollTo(0, listScroll.current);
      listScroll.current = 0;
    }
  }, [postId, composerOpen]);

  useEffect(() => {
    if (postView !== "duplicates" || !selectedReviewId) return;
    let active = true;
    const controller = new AbortController();
    setReviewDetail(undefined);
    setReviewDetailError("");
    void getDuplicateReview(selectedReviewId, controller.signal)
      .then((next) => {
        if (active) {
          if (
            next.courseId === courseId &&
            next.duplicateStatus === "confirmed"
          )
            setReviewDetail(next);
          else setReviewDetailError("This duplicate is unavailable.");
        }
      })
      .catch(() => {
        if (active) setReviewDetailError("This duplicate is unavailable.");
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [courseId, postView, selectedReviewId]);

  useEffect(() => {
    const end = feedEnd.current;
    if (
      !end ||
      !cursor ||
      pageError ||
      typeof IntersectionObserver === "undefined"
    )
      return;
    // The feed scrolls inside its own pane on wide screens; on narrow ones
    // the page scrolls instead. Re-observing after every page re-checks a
    // still-visible end marker.
    const pane = end.closest<HTMLElement>(".post-list-scroll");
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting))
          loadMoreRef.current();
      },
      {
        root: pane && pane.scrollHeight > pane.clientHeight + 1 ? pane : null,
        rootMargin: "300px 0px",
      },
    );
    observer.observe(end);
    return () => observer.disconnect();
  }, [cursor, pageError, pagePending, loading]);
  loadMoreRef.current = loadMore;
  /** Switches between the feed and staff duplicate review, guarding drafts. */
  async function switchPostView(view: "posts" | "duplicates") {
    if (view === postView) return true;
    if (!(await leaveComposer())) return false;
    setSelectedReviewId(undefined);
    setReviewDetail(undefined);
    setReviewDetailError("");
    setPostView(view);
    return true;
  }
  function loadMore() {
    if (!cursor || pageBusy.current) return;
    pageBusy.current = true;
    setPagePending(true);
    setPageError("");
    const generation = currentFeed.current;
    const options = {
      ...(postView === "duplicates"
        ? query
          ? { q: query, sort: "relevance" as const }
          : {}
        : feedOptions(
            query,
            activeFilter,
            sort,
            tags,
            tagMatch,
            activeFilters.folders,
          )),
      cursor,
    };
    void (
      postView === "duplicates"
        ? listMergedPosts(courseId, options)
        : listPosts(courseId, options)
    )
      .then((page) => {
        if (generation !== currentFeed.current) return;
        if (postView === "duplicates")
          setMergedItems((prior) => {
            const known = new Set(prior.map((post) => post.id));
            return [
              ...prior,
              ...(page.data as MergedPost[]).filter(
                (post) => !known.has(post.id),
              ),
            ];
          });
        else
          setItems((prior) => {
            const known = new Set(prior.map((post) => post.id));
            return [
              ...prior,
              ...(page.data as Post[]).filter(
                (post) =>
                  !known.has(post.id) && !deletedPostIds.current.has(post.id),
              ),
            ];
          });
        setCursor(page.page.nextCursor);
      })
      .catch((caught) => {
        if (generation !== currentFeed.current) return;
        if (
          caught instanceof ApiError &&
          caught.status === 409 &&
          caught.code === "search_restart_required"
        )
          setFeedCycle((current) => current + 1);
        else setPageError(message(caught));
      })
      .finally(() => {
        if (generation === currentFeed.current) {
          pageBusy.current = false;
          setPagePending(false);
        }
      });
  }
  async function leaveComposer() {
    if (mergePending || deletePending) return false;
    if (editingPostId) {
      if (editorState.current.pending) return false;
      if (
        editorState.current.dirty &&
        !(await confirm("Discard your unsaved post edits?"))
      )
        return false;
      editorState.current = { dirty: false, pending: false };
      setEditingPostId(undefined);
    }
    if (!composerOpen) return true;
    if (composerState.current.pending) return false;
    if (!composerLeaveRequest.current()) return false;
    if (
      composerState.current.dirty &&
      !(await confirm("Discard queued attachments before leaving?"))
    )
      return false;
    composerState.current = { dirty: false, pending: false };
    setComposerOpen(false);
    return true;
  }
  async function beforeMerge() {
    if (
      deletePending ||
      editorState.current.pending ||
      composerState.current.pending
    )
      return false;
    if (editingPostId && editorState.current.dirty)
      return await confirm("Discard your unsaved post edits?");
    return true;
  }
  // The route shell consults the same guard used by post navigation.
  useEffect(() => {
    onBeforeLeaveChange?.(leaveComposer);
  });
  useEffect(
    () => () => onBeforeLeaveChange?.(async () => true),
    [onBeforeLeaveChange],
  );
  async function navigate(path: string) {
    if (await leaveComposer()) onNavigate(path);
  }
  async function deleteCurrentPost(post: Post) {
    if (
      deletePending ||
      mergePending ||
      editorState.current.pending ||
      !(await confirm({
        title: "Delete post",
        message: `Delete “${post.title}”? This cannot be undone.`,
        confirmLabel: "Delete",
        destructive: true,
      }))
    )
      return;
    setDeletePending(true);
    setDeleteError("");
    try {
      await deletePost(post, csrfToken);
      deletedPostIds.current.add(post.id);
      setItems((current) => current.filter((item) => item.id !== post.id));
      setDetail(undefined);
      setEditingPostId(undefined);
      editorState.current = { dirty: false, pending: false };
      onNavigate(discussionPath(courseId, search));
    } catch (caught) {
      setDeleteError(message(caught));
      if (caught instanceof ApiError && caught.status === 412) {
        try {
          const latest = await getPost(post.id);
          if (
            !("redirectToPostId" in latest) &&
            !latest.deleted &&
            latest.courseId === courseId
          ) {
            setDetail(latest);
            setItems((current) =>
              current.map((item) => (item.id === latest.id ? latest : item)),
            );
          }
        } catch {
          // Keep the API conflict visible and the unsaved editor mounted.
        }
      }
    } finally {
      setDeletePending(false);
    }
  }
  function openPost(id: string) {
    if (!postId && !composerOpen) listScroll.current = window.scrollY;
    setItems((current) =>
      current.map((item) =>
        item.id === id && item.unread ? { ...item, unread: false } : item,
      ),
    );
    navigate(postPath(courseId, id, search));
  }
  function clearQuery() {
    setDraftQuery("");
    if (query) {
      lastRequestedQuery.current = "";
      onQueryChange?.("");
    }
  }
  function clearSearch() {
    clearQuery();
    searchInput.current?.focus();
  }
  function clearSearchAndFilters() {
    clearQuery();
    changeFilters({});
  }
  async function openComposer(title?: string) {
    if (composerOpen && !title) return;
    if ((composerOpen || editingPostId) && !(await leaveComposer())) return;
    if (!postId && !composerOpen) listScroll.current = window.scrollY;
    setComposerSeed(title ? { title, id: Date.now() } : undefined);
    setComposerOpen(true);
  }
  const askOffer =
    query && postView === "posts" && course?.status === "active" ? (
      <button
        type="button"
        className="button secondary ask-button"
        onClick={() => openComposer(query.slice(0, 200))}
      >
        Ask “{query.length > 60 ? `${query.slice(0, 60)}…` : query}” as a new
        question
      </button>
    ) : null;
  // Answering or posting a followup follows the post unless the viewer
  // unfollowed it, and followup activity changes the unresolved count.
  async function refreshFollowing(id: string) {
    try {
      const next = await getPost(id);
      if ("redirectToPostId" in next || next.deleted) return;
      const state = {
        following: next.following,
        unresolvedFollowups: next.unresolvedFollowups,
      };
      setDetail((current) =>
        current?.id === id && !current.deleted
          ? { ...current, ...state }
          : current,
      );
      setItems((current) =>
        current.map((item) => (item.id === id ? { ...item, ...state } : item)),
      );
    } catch {
      // The button and count keep their last known state.
    }
  }
  const courseMentions = useCallback(
    (query: string) => mentionSuggestions(courseId, query),
    [courseId],
  );
  const postMentions = useCallback(
    (query: string) => mentionSuggestions(courseId, query, postId),
    [courseId, postId],
  );
  async function markAllRead() {
    setReadError("");
    try {
      await markCourseRead(courseId, csrfToken);
      setItems((current) =>
        current.map((item) =>
          item.unread ? { ...item, unread: false } : item,
        ),
      );
    } catch (caught) {
      setReadError(message(caught));
    }
  }
  async function togglePin(post: Post) {
    if (pinPending) return;
    setPinPending(true);
    setPinError("");
    try {
      const next = await setPostPinned(post, !post.pinned, csrfToken);
      setDetail(next);
      setFeedCycle((value) => value + 1);
    } catch (caught) {
      setPinError(message(caught));
      setDetailCycle((value) => value + 1);
    } finally {
      setPinPending(false);
    }
  }
  async function toggleDiscussionLock(post: Post) {
    if (lockPending) return;
    setLockPending(true);
    setLockError("");
    try {
      const next = await setPostDiscussionLocked(
        post,
        !post.discussionLocked,
        csrfToken,
      );
      setDetail((current) =>
        currentPostRoute.current.courseId === next.courseId &&
        currentPostRoute.current.postId === next.id &&
        current?.id === next.id &&
        !current.deleted &&
        current.version <= next.version
          ? {
              ...current,
              discussionLocked: next.discussionLocked,
              version: next.version,
            }
          : current,
      );
      setItems((current) =>
        current.map((item) =>
          item.id === next.id && item.version <= next.version
            ? {
                ...item,
                discussionLocked: next.discussionLocked,
                version: next.version,
              }
            : item,
        ),
      );
    } catch (caught) {
      if (
        currentPostRoute.current.courseId === post.courseId &&
        currentPostRoute.current.postId === post.id
      ) {
        setLockError(message(caught));
        setDetailCycle((value) => value + 1);
      }
    } finally {
      setLockPending(false);
    }
  }
  // One toolbar for every post action; while editing it follows the editor
  // and omits Edit, so merging and deleting stay available.
  function renderPostActions(post: Post, editing: boolean) {
    return (
      <div className="post-actions" role="group" aria-label="Post actions">
        {!editing && (
          <FollowButton
            post={post}
            csrfToken={csrfToken}
            onChange={(following) => {
              setDetail((current) =>
                current?.id === post.id && !current.deleted
                  ? { ...current, following }
                  : current,
              );
              setItems((current) =>
                current.map((item) =>
                  item.id === post.id ? { ...item, following } : item,
                ),
              );
            }}
          />
        )}
        {canEditDetail && !editing && (
          <button
            type="button"
            className="button secondary compact"
            disabled={mergePending || deletePending}
            onClick={() => setEditingPostId(post.id)}
          >
            <ActionIcon name="edit" />
            Edit post
          </button>
        )}
        {staff && postView === "posts" && (
          <div
            className="staff-actions"
            role="group"
            aria-label="Staff actions"
          >
            {course?.status === "active" && (
              <button
                type="button"
                className="button secondary compact"
                disabled={pinPending || deletePending}
                onClick={() => void togglePin(post)}
              >
                <ActionIcon name="pin" />
                {pinPending
                  ? post.pinned
                    ? "Unpinning…"
                    : "Pinning…"
                  : post.pinned
                    ? "Unpin"
                    : "Pin"}
              </button>
            )}
            {course?.status === "active" && post.type !== "note" && (
              <button
                type="button"
                className="button secondary compact"
                disabled={lockPending}
                aria-pressed={!!post.discussionLocked}
                onClick={() => void toggleDiscussionLock(post)}
              >
                <ActionIcon name={post.discussionLocked ? "unlock" : "lock"} />
                {lockPending
                  ? post.discussionLocked
                    ? "Unlocking…"
                    : "Locking…"
                  : post.discussionLocked
                    ? "Unlock discussion"
                    : "Lock discussion"}
              </button>
            )}
            {lockError && (
              <p className="form-message error" role="alert">
                {lockError}
              </p>
            )}
            {pinError && (
              <p className="form-message error" role="alert">
                {pinError}
              </p>
            )}
            <MergeControl
              source={post}
              courseId={courseId}
              csrfToken={csrfToken}
              onBeforeMerge={beforeMerge}
              onPendingChange={setMergePending}
              onMerged={(targetId) => {
                editorState.current = { dirty: false, pending: false };
                setEditingPostId(undefined);
                setFeedCycle((value) => value + 1);
                onNavigate(postPath(courseId, targetId, search));
              }}
            />
          </div>
        )}
        {canEditDetail && (
          <button
            type="button"
            className="button danger compact post-delete-button"
            disabled={mergePending || deletePending}
            onClick={() => void deleteCurrentPost(post)}
          >
            <ActionIcon name="delete" />
            {deletePending ? "Deleting…" : "Delete post"}
          </button>
        )}
        {deleteError && (
          <p className="form-message error" role="alert">
            {deleteError}
          </p>
        )}
      </div>
    );
  }
  async function unmerge(post: MergedPost) {
    setReviewError("");
    try {
      await unmergePost(
        reviewDetail?.id === post.id
          ? { ...post, version: reviewDetail.version }
          : post,
        csrfToken,
      );
      setMergedItems((prior) => prior.filter((item) => item.id !== post.id));
      if (selectedReviewId === post.id) {
        setSelectedReviewId(undefined);
        setReviewDetail(undefined);
      }
      setFeedCycle((value) => value + 1);
    } catch (caught) {
      setReviewError(message(caught));
    }
  }
  const createLabel =
    course?.status === "archived" ? "View saved draft" : "New post";
  const toolControls = {
    search: (
      <div
        key="search"
        ref={searchRegion}
        id="post-search-region"
        role="search"
        className="search-field"
        hidden={!desktopTools && !searchExpanded}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !desktopTools) {
            event.preventDefault();
            setSearchExpanded(false);
            searchToggle.current?.focus();
          }
        }}
      >
        <label className="visually-hidden" htmlFor="post-search">
          Search posts
        </label>
        <input
          ref={searchInput}
          id="post-search"
          type="search"
          aria-describedby="post-search-help"
          value={draftQuery}
          maxLength={500}
          onChange={(event) => {
            const next = event.target.value.slice(0, 500);
            setDraftQuery(next);
            if (!next.trim() && query) {
              lastRequestedQuery.current = "";
              onQueryChange?.("");
            }
          }}
          placeholder="Search posts"
        />
        {draftQuery && (
          <button
            ref={searchClear}
            type="button"
            className="search-clear"
            aria-label="Clear search"
            onClick={clearSearch}
          >
            <span aria-hidden="true">×</span>
          </button>
        )}
      </div>
    ),
    create: (
      <button
        key="create"
        type="button"
        className="button primary create-post"
        disabled={!course || course.status === "deleting"}
        onClick={() => openComposer()}
        aria-label={desktopTools ? createLabel : undefined}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
        {!desktopTools && <span>{createLabel}</span>}
      </button>
    ),
    filters: (
      <button
        key="filters"
        type="button"
        className="button secondary filter-overlay-trigger"
        ref={filterOverlay.trigger}
        aria-expanded={filterOverlay.open}
        aria-controls="post-filters"
        aria-describedby={activeFilterCount ? "post-filters-count" : undefined}
        onClick={() =>
          filterOverlay.open ? filterOverlay.close(true) : filterOverlay.show()
        }
      >
        Filters
        {activeFilterCount > 0 && (
          <span className="filter-count" aria-hidden="true">
            {activeFilterCount}
          </span>
        )}
      </button>
    ),
    toggle: (
      <button
        key="toggle"
        ref={searchToggle}
        type="button"
        className="button secondary mobile-search-toggle"
        aria-label="Search posts"
        aria-expanded={searchExpanded}
        aria-controls="post-search-region"
        onClick={() => {
          if (searchExpanded) {
            setSearchExpanded(false);
            searchToggle.current?.focus();
          } else showSearch();
        }}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m16 16 4 4" />
        </svg>
      </button>
    ),
  };
  return (
    <MentionContext.Provider value={postMentions}>
      <section
        className={sharedCourse ? "discussion-body" : "discussion-shell"}
      >
        {!sharedCourse && (
          <header className="discussion-header">
            <div>
              <button className="text-button" onClick={() => navigate("/home")}>
                ← All courses
              </button>
              <h1>{course?.name ?? "Course discussion"}</h1>
            </div>
            <nav aria-label="Course navigation">
              <a
                href={discussionPath(courseId)}
                aria-current="page"
                onClick={(event) => {
                  event.preventDefault();
                  void navigate(discussionPath(courseId));
                }}
              >
                Discussion
              </a>
              <a
                href={`/courses/${encodeURIComponent(courseId)}/settings`}
                onClick={(event) => {
                  event.preventDefault();
                  void navigate(
                    `/courses/${encodeURIComponent(courseId)}/settings`,
                  );
                }}
              >
                Course settings
              </a>
            </nav>
          </header>
        )}
        {courseError && <p role="alert">{courseError}</p>}
        <div
          className={`discussion-columns${postId || selectedReviewId || composerOpen ? " has-selection" : ""}`}
        >
          <div
            id="post-filters"
            ref={filterOverlay.panel}
            role="dialog"
            aria-label="Post filters"
            hidden={!filterOverlay.open}
            className="filter-overlay"
            style={filterOverlay.style}
          >
            <div className="filter-overlay-heading">
              <strong>Filters</strong>
              <div className="filter-overlay-actions">
                <button
                  type="button"
                  className="text-button"
                  disabled={!activeFilterCount || postView === "duplicates"}
                  onClick={clearAllFilters}
                >
                  Clear all
                </button>
                <button
                  type="button"
                  className="filter-overlay-close"
                  aria-label="Close filters"
                  onClick={() => filterOverlay.close(true)}
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  >
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </button>
              </div>
            </div>
            <aside
              className="discussion-sidebar filter-overlay-body"
              aria-label="Filter choices"
              inert={!filterOverlay.open}
            >
              <FilterSection name="Show">
                <ChoiceGroup
                  name="Show"
                  value={postView === "duplicates" ? "" : filter}
                  choices={filterOptions.map((item) => ({
                    value: item.key,
                    label: item.ariaLabel ?? item.label,
                  }))}
                  onChange={async (key) => {
                    if (!(await switchPostView("posts"))) return;
                    const next = { ...activeFilters };
                    if (key === "all") delete next.filter;
                    else next.filter = key;
                    changeFilters(next);
                  }}
                />
                {staff && (
                  <button
                    type="button"
                    className={`filter-choice chip-button review-choice${postView === "duplicates" ? " active" : ""}`}
                    aria-pressed={postView === "duplicates"}
                    onClick={() =>
                      switchPostView(
                        postView === "duplicates" ? "posts" : "duplicates",
                      )
                    }
                  >
                    <span>
                      Duplicates
                      <span className="visually-hidden"> (merged posts)</span>
                    </span>
                    <span className="review-choice-note" aria-hidden="true">
                      {" "}
                      · Staff
                    </span>
                  </button>
                )}
              </FilterSection>
              <FilterSection name="Sort by">
                <ChoiceGroup
                  name="Sort by"
                  variant="segmented"
                  value={sort}
                  disabled={postView === "duplicates"}
                  choices={(query ? SORTS : SORTS.slice(1)).map((value) => ({
                    value,
                    label: SORT_LABELS[value],
                  }))}
                  onChange={(value) => {
                    if (!onFiltersChange) setLocalSortQuery(query);
                    changeFilters({
                      ...activeFilters,
                      sort: value as PostSort,
                    });
                  }}
                />
              </FilterSection>
              <FilterSection name="Folders">
                <fieldset
                  className="folder-filter-label"
                  disabled={postView === "duplicates"}
                >
                  <legend>Filter by folder</legend>
                  <label className="folder-filter-choice">
                    <input
                      type="checkbox"
                      checked={!activeFilters.folders?.length}
                      onChange={(event) => {
                        const next = { ...activeFilters };
                        if (event.target.checked) delete next.folders;
                        else next.folders = ["unfiled"];
                        changeFilters(next);
                      }}
                    />
                    All posts
                  </label>
                  {visibleFolders.map((folder) => (
                    <label key={folder.id} className="folder-filter-choice">
                      <input
                        type="checkbox"
                        checked={
                          activeFilters.folders?.includes(folder.id) ?? false
                        }
                        disabled={
                          !(
                            activeFilters.folders?.includes(folder.id) ?? false
                          ) &&
                          (activeFilters.folders?.filter(
                            (id) => id !== "unfiled",
                          ).length ?? 0) >= MAX_FEED_FOLDERS
                        }
                        onChange={(event) => {
                          const selected = (activeFilters.folders ?? []).filter(
                            (id) => id !== "unfiled",
                          );
                          const nextFolders = event.target.checked
                            ? [...selected, folder.id]
                            : selected.filter((id) => id !== folder.id);
                          const next = { ...activeFilters };
                          next.folders = nextFolders.length
                            ? nextFolders
                            : ["unfiled"];
                          changeFilters(next);
                        }}
                      />
                      <span className="folder-filter-name">{folder.name}</span>
                    </label>
                  ))}
                  {(showAllFolders ||
                    visibleFolders.length < folders.length) && (
                    <button
                      type="button"
                      className="folder-filter-more"
                      aria-expanded={showAllFolders}
                      onClick={() => setShowAllFolders((value) => !value)}
                    >
                      {showAllFolders
                        ? "Show fewer folders"
                        : folders.length - visibleFolders.length === 1
                          ? "1 more folder"
                          : `${folders.length - visibleFolders.length} more folders`}
                    </button>
                  )}
                  {activeFilters.folders?.includes("unfiled") && (
                    <p className="folder-filter-hint" role="status">
                      Showing posts with no folder.
                    </p>
                  )}
                </fieldset>
                {folderError && (
                  <p role="alert">
                    Could not load folders: {folderError}{" "}
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setFolderCycle((value) => value + 1)}
                    >
                      Retry
                    </button>
                  </p>
                )}
                {staff && (
                  <FolderManager
                    courseId={courseId}
                    csrfToken={csrfToken}
                    folders={folders}
                    onChanged={(deletedFolderId) => {
                      const currentFilters = activeFiltersRef.current;
                      const remainingFolders = currentFilters.folders?.filter(
                        (id) => id !== deletedFolderId,
                      );
                      if (deletedFolderId) {
                        setFolders((current) =>
                          current.filter(
                            (folder) => folder.id !== deletedFolderId,
                          ),
                        );
                        setDetail((current) =>
                          current &&
                          !current.deleted &&
                          current.folder?.id === deletedFolderId
                            ? {
                                ...current,
                                folder: null,
                                version: current.version + 1,
                              }
                            : current,
                        );
                      }
                      if (
                        deletedFolderId &&
                        currentFilters.folders?.includes(deletedFolderId)
                      )
                        changeFilters({
                          ...currentFilters,
                          folders: remainingFolders?.length
                            ? remainingFolders
                            : ["unfiled"],
                        });
                      else setFeedCycle((value) => value + 1);
                      setFolderCycle((value) => value + 1);
                    }}
                  />
                )}
              </FilterSection>
              {tags.length > 0 && (
                <FilterSection name="Tags">
                  <ul className="active-tags" aria-label="Active tags">
                    {tags.map((tag) => (
                      <li key={tag}>
                        <button
                          type="button"
                          className="tag-chip active"
                          aria-label={`Remove tag filter ${tag}`}
                          disabled={postView === "duplicates"}
                          onClick={() =>
                            changeTags(tags.filter((item) => item !== tag))
                          }
                        >
                          #{tag}
                          <span aria-hidden="true"> ×</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {tags.length > 1 && (
                    <ChoiceGroup
                      name="Match"
                      showLegend
                      variant="segmented"
                      className="tag-match"
                      value={tagMatch ?? "all"}
                      disabled={postView === "duplicates"}
                      choices={[
                        { value: "any", label: "Any" },
                        { value: "all", label: "All" },
                      ]}
                      onChange={(value) => {
                        const next = { ...activeFilters };
                        if (value === "any") next.tagMatch = "any";
                        else delete next.tagMatch;
                        changeFilters(next);
                      }}
                    />
                  )}
                </FilterSection>
              )}
              <p role="status" className="tag-limit">
                {tagLimitReached
                  ? `At most ${MAX_FEED_TAGS} tags can be combined.`
                  : ""}
              </p>
            </aside>
          </div>
          <section className="discussion-feed" aria-label="Posts">
            <div
              className={`discussion-toolbar${desktopTools ? "" : " mobile-tools"}`}
            >
              {desktopTools
                ? [
                    toolControls.search,
                    toolControls.filters,
                    toolControls.create,
                  ]
                : [
                    toolControls.create,
                    toolControls.filters,
                    toolControls.toggle,
                    toolControls.search,
                  ]}
            </div>
            {activeFilterCount > 0 && (
              <p id="post-filters-count" className="visually-hidden">
                {activeFilterCount === 1
                  ? "1 active filter"
                  : `${activeFilterCount} active filters`}
              </p>
            )}
            <p id="post-search-help" className="visually-hidden">
              Search words, "quoted phrases", OR, or -excluded terms.
            </p>
            {reviewError && <p role="alert">{reviewError}</p>}
            <div className="new-posts-status-slot">
              {postView === "posts" &&
                !loading &&
                !feedError &&
                items.length > 0 &&
                (items.some((item) => item.unread && item.id !== postId) ? (
                  <div className="feed-read-bar">
                    <span>
                      {
                        items.filter(
                          (item) => item.unread && item.id !== postId,
                        ).length
                      }{" "}
                      unread
                    </span>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => void markAllRead()}
                    >
                      Mark all read
                    </button>
                  </div>
                ) : (
                  <p className="feed-caught-up">
                    <svg
                      viewBox="0 0 24 24"
                      width="14"
                      height="14"
                      aria-hidden="true"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                    All caught up
                  </p>
                ))}
              {newPostCount > 0 &&
                postView === "posts" &&
                !loading &&
                !feedError && (
                  <p
                    role="status"
                    className="new-posts-notice"
                    aria-label={`${newPostCount} new ${newPostCount === 1 ? "post" : "posts"}`}
                  >
                    {newPostCount} new {newPostCount === 1 ? "post" : "posts"}
                  </p>
                )}
            </div>
            <div
              className="post-list-scroll"
              role="region"
              aria-label="Post listings"
              tabIndex={0}
            >
              {loading ? (
                <FeedSkeleton />
              ) : feedError ? (
                <>
                  <p role="alert">{feedError}</p>
                  <button
                    className="text-button"
                    onClick={() => setFeedCycle((value) => value + 1)}
                  >
                    Try again
                  </button>
                </>
              ) : postView === "duplicates" ? (
                mergedItems.length ? (
                  <ul className="post-list">
                    {mergedItems.map((post) => (
                      <li key={post.id}>
                        <div
                          className={`post-card${post.id === selectedReviewId ? " selected" : ""}`}
                        >
                          <button
                            type="button"
                            className="post-card-title-button"
                            aria-label={post.title}
                            aria-current={
                              post.id === selectedReviewId ? "true" : undefined
                            }
                            onClick={() => {
                              setSelectedReviewId(post.id);
                              setReviewDetail(undefined);
                              setReviewDetailError("");
                            }}
                          >
                            <strong>{post.title}</strong>
                          </button>
                          <span>
                            Merged into{" "}
                            <a
                              href={postPath(courseId, post.duplicateOfPostId)}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {post.canonicalTitle}
                            </a>
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No duplicate posts found.</p>
                )
              ) : items.length ? (
                <>
                  {readError && (
                    <p className="form-message error" role="alert">
                      {readError}
                    </p>
                  )}
                  {feedSections(items, sort).map((section, index) => (
                    <div
                      key={`${section.key}-${index}`}
                      className="feed-section"
                    >
                      {section.label && (
                        <h3 className="feed-section-heading">
                          <button
                            type="button"
                            aria-expanded={!collapsedSections.has(section.key)}
                            onClick={() =>
                              setCollapsedSections((current) => {
                                const next = new Set(current);
                                if (!next.delete(section.key))
                                  next.add(section.key);
                                return next;
                              })
                            }
                          >
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 24 24"
                              width="14"
                              height="14"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="m6 9 6 6 6-6" />
                            </svg>
                            {section.label}
                            <span className="feed-section-count">
                              {section.posts.length}
                            </span>
                          </button>
                        </h3>
                      )}
                      {!collapsedSections.has(section.key) && (
                        <ul className="post-list">
                          {section.posts.map((post) => (
                            <li
                              key={post.id}
                              className={
                                post.id === postId ? "selected" : undefined
                              }
                            >
                              <a
                                className={`post-card${post.id === postId ? " selected" : ""}${post.unread && post.id !== postId ? " unread" : ""}`}
                                href={postPath(courseId, post.id, search)}
                                onClick={(event) => {
                                  event.preventDefault();
                                  openPost(post.id);
                                }}
                                aria-current={
                                  post.id === postId ? "page" : undefined
                                }
                              >
                                <span className="post-card-head">
                                  <span className="post-card-title">
                                    {post.unread && post.id !== postId && (
                                      <span className="unread-dot">
                                        <span className="visually-hidden">
                                          Unread:{" "}
                                        </span>
                                      </span>
                                    )}
                                    <PostTypeBadge type={post.type} />
                                    <strong>{post.title}</strong>
                                  </span>
                                  {postStatuses(post).length > 0 && (
                                    <span className="post-statuses">
                                      {postStatuses(post).map((status) => (
                                        <PostStatusBadge
                                          key={status.label}
                                          status={status}
                                        />
                                      ))}
                                    </span>
                                  )}
                                </span>
                                <div className="post-card-preview post-markdown">
                                  <PostBody
                                    bodyMarkdown={post.bodyMarkdown}
                                    inertLinks
                                  />
                                </div>
                                <span className="post-card-foot">
                                  <small>
                                    <PostByline post={post} />
                                  </small>
                                  {postTypeOf(post.type).extras?.(post) && (
                                    <span className="post-card-extras">
                                      {postTypeOf(post.type).extras?.(post)}
                                    </span>
                                  )}
                                  {post.folder && (
                                    <span
                                      className="post-card-extras post-card-folder"
                                      title={post.folder.name}
                                    >
                                      {post.folder.name}
                                    </span>
                                  )}
                                  {post.anchor && (
                                    <AnchorChip anchor={post.anchor} />
                                  )}
                                </span>
                              </a>
                              <TagList
                                tags={post.tags}
                                active={tags}
                                onSelect={selectTag}
                              />
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </>
              ) : query || hasFilters(activeFilters) ? (
                <div className="feed-empty">
                  <p>No posts found.</p>
                  <p>Nothing matches this search or these filters.</p>
                  {askOffer}
                  <button
                    type="button"
                    className="text-button"
                    onClick={clearSearchAndFilters}
                  >
                    Clear search and filters
                  </button>
                </div>
              ) : (
                <div className="feed-empty">
                  <p>No posts yet.</p>
                  <p>Start the discussion with a question or note.</p>
                </div>
              )}
              {cursor && !loading && (
                <>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={pagePending}
                    onClick={loadMore}
                  >
                    {pagePending
                      ? "Loading more posts…"
                      : pageError
                        ? "Retry loading posts"
                        : "Load more posts"}
                  </button>
                  {pageError && <p role="alert">{pageError}</p>}
                  <div ref={feedEnd} className="feed-end" aria-hidden="true" />
                </>
              )}
              {items.length > 0 && !loading && !feedError && askOffer && (
                <div className="ask-footer">
                  <p>Didn’t find what you need?</p>
                  {askOffer}
                </div>
              )}
            </div>
          </section>
          <section
            className="discussion-detail"
            aria-label="Post detail"
            tabIndex={0}
            ref={detailRegion}
          >
            <div className="discussion-detail-content">
              {composerOpen ? (
                <>
                  <button
                    type="button"
                    className="text-button narrow-back"
                    onClick={async () => {
                      if ((await leaveComposer()) && postId)
                        onNavigate(discussionPath(courseId, search));
                    }}
                  >
                    ← Back to posts
                  </button>
                  <MentionContext.Provider value={courseMentions}>
                    <Composer
                      key={composerSeed?.id ?? 0}
                      initialTitle={composerSeed?.title}
                      courseId={courseId}
                      csrfToken={csrfToken}
                      staff={staff}
                      folders={folders}
                      archived={course?.status !== "active"}
                      allowAnonymousPosting={course?.allowAnonymousPosting}
                      allowPrivatePosting={course?.allowPrivatePosting}
                      onClose={leaveComposer}
                      onDiscardLocalChanges={async () => {
                        if (
                          composerState.current.dirty &&
                          !(await confirm(
                            "Discard queued attachments before leaving?",
                          ))
                        )
                          return;
                        composerState.current = {
                          dirty: false,
                          pending: false,
                        };
                        composerLeaveRequest.current = () => true;
                        setComposerOpen(false);
                      }}
                      onLeaveRequestChange={(guard) => {
                        composerLeaveRequest.current = guard;
                      }}
                      onStateChange={(dirty, pending) => {
                        composerState.current = { dirty, pending };
                      }}
                      onCreated={(post) => {
                        composerState.current = {
                          dirty: false,
                          pending: false,
                        };
                        setComposerOpen(false);
                        setFeedCycle((value) => value + 1);
                        onNavigate(postPath(courseId, post.id, search));
                      }}
                    />
                  </MentionContext.Provider>
                </>
              ) : postView === "duplicates" ? (
                selectedReviewId ? (
                  reviewDetailError ? (
                    <p role="alert">{reviewDetailError}</p>
                  ) : !reviewDetail || reviewDetail.id !== selectedReviewId ? (
                    <PostSkeleton label="Loading duplicate…" />
                  ) : (
                    <article>
                      <p className="post-kind">
                        {postTypeOf(reviewDetail.type).label}
                      </p>
                      <h2>{reviewDetail.title}</h2>
                      <p className="post-author">
                        <PostByline post={reviewDetail} />
                      </p>
                      <div className="post-markdown">
                        <PostBody bodyMarkdown={reviewDetail.bodyMarkdown} />
                      </div>
                      {reviewDetail.tags.length > 0 && (
                        <p>Tags: {reviewDetail.tags.join(", ")}</p>
                      )}
                      <p>
                        Merged into{" "}
                        <a
                          href={postPath(
                            courseId,
                            reviewDetail.duplicateOfPostId!,
                          )}
                          onClick={(event) => {
                            event.preventDefault();
                            setSelectedReviewId(undefined);
                            setReviewDetail(undefined);
                            setPostView("posts");
                            navigate(
                              postPath(
                                courseId,
                                reviewDetail.duplicateOfPostId!,
                              ),
                            );
                          }}
                        >
                          {mergedItems.find(
                            (item) => item.id === selectedReviewId,
                          )?.canonicalTitle ?? "Canonical post"}
                        </a>
                      </p>
                      {mergedItems.find(
                        (item) => item.id === selectedReviewId,
                      ) && (
                        <button
                          type="button"
                          className="button secondary"
                          onClick={() =>
                            void unmerge(
                              mergedItems.find(
                                (item) => item.id === selectedReviewId,
                              )!,
                            )
                          }
                          aria-label={`Unmerge ${reviewDetail.title}`}
                        >
                          Unmerge
                        </button>
                      )}
                    </article>
                  )
                ) : (
                  <EmptyState art="posts" title="Select a duplicate post">
                    Choose a merged duplicate on the left to review it here.
                  </EmptyState>
                )
              ) : postId ? (
                <>
                  <button
                    className="text-button narrow-back"
                    onClick={() => navigate(discussionPath(courseId, search))}
                  >
                    ← Back to posts
                  </button>
                  {detailError ? (
                    <p role="alert">{detailError}</p>
                  ) : !detail ||
                    detail.id !== postId ||
                    detail.courseId !== courseId ? (
                    <PostSkeleton />
                  ) : detail.deleted ? (
                    <p>This post was deleted.</p>
                  ) : (
                    <article>
                      {canEditDetail && editingPostId === detail.id && (
                        <div inert={mergePending || deletePending}>
                          <PostEditor
                            key={detail.id}
                            post={detail}
                            csrfToken={csrfToken}
                            folders={folders}
                            onClose={() => setEditingPostId(undefined)}
                            onChanged={(next) => {
                              setDetail(next);
                              setItems((current) =>
                                current.map((item) =>
                                  item.id === next.id ? next : item,
                                ),
                              );
                            }}
                            onStateChange={(dirty, pending) => {
                              editorState.current = { dirty, pending };
                            }}
                          />
                        </div>
                      )}
                      {canEditDetail &&
                        editingPostId === detail.id &&
                        renderPostActions(detail, true)}
                      {(editingPostId !== detail.id || !canEditDetail) && (
                        <>
                          <p className="post-kind">
                            {postTypeOf(detail.type).label}
                          </p>
                          <h2>{detail.title}</h2>
                          {detail.folder && (
                            <p className="post-folder-label">
                              {detail.folder.name}
                            </p>
                          )}
                          {detail.discussionLocked && (
                            <p className="discussion-lock-notice" role="status">
                              Discussion locked. Existing content remains
                              available, but new replies and votes are closed.
                            </p>
                          )}
                          {detail.scheduledFor && (
                            <ScheduledNotice
                              post={detail}
                              canChange={staff && course?.status === "active"}
                              csrfToken={csrfToken}
                              onChanged={(next) => {
                                setDetail(next);
                                setItems((current) =>
                                  current.map((item) =>
                                    item.id === next.id ? next : item,
                                  ),
                                );
                              }}
                            />
                          )}
                          {detail.private && (
                            <PrivateNotice
                              post={detail}
                              own={detail.author.userId === userId}
                              canPublish={
                                course?.status === "active" &&
                                (staff || detail.author.userId === userId)
                              }
                              csrfToken={csrfToken}
                              onPublished={(next) => {
                                setDetail(next);
                                setItems((current) =>
                                  current.map((item) =>
                                    item.id === next.id ? next : item,
                                  ),
                                );
                              }}
                            />
                          )}
                          <p className="post-author">
                            <PostByline post={detail} />
                            <ActivityTime post={detail} />
                          </p>
                          <TagList
                            tags={detail.tags}
                            active={tags}
                            onSelect={selectTag}
                          />
                          {renderPostActions(detail, false)}
                          {detail.anchor && (
                            <AnchorBlock
                              courseId={courseId}
                              postId={detail.id}
                              anchor={detail.anchor}
                              onNavigate={async (path) => {
                                if (await leaveComposer()) onNavigate(path);
                              }}
                            />
                          )}
                          <div className="post-markdown">
                            <PostBody bodyMarkdown={detail.bodyMarkdown} />
                            {detail.type === "poll" && detail.options && (
                              <PollCard
                                key={detail.id}
                                postId={detail.id}
                                options={detail.options}
                                totalVotes={detail.totalVotes}
                                selectionMode={detail.selectionMode}
                                maxSelections={detail.maxSelections}
                                closesAt={detail.closesAt}
                                releaseMode={detail.releaseMode}
                                resultsReleased={detail.resultsReleased}
                                explanation={detail.explanation}
                                closed={
                                  course?.status !== "active" ||
                                  Boolean(detail.closed)
                                }
                                discussionLocked={detail.discussionLocked}
                                csrfToken={csrfToken}
                                staff={staff}
                                courseActive={course?.status === "active"}
                                version={detail.version}
                                onPostChange={(updated) => {
                                  setDetail(updated);
                                  setItems((current) =>
                                    current.map((item) =>
                                      item.id === updated.id ? updated : item,
                                    ),
                                  );
                                }}
                                onCloned={(created) => {
                                  setItems((current) => [created, ...current]);
                                  navigate(
                                    postPath(courseId, created.id, search),
                                  );
                                }}
                                onChange={(state) => {
                                  setDetail((current) =>
                                    current?.id === detail.id &&
                                    !current.deleted
                                      ? { ...current, ...state }
                                      : current,
                                  );
                                  setItems((current) =>
                                    current.map((item) =>
                                      item.id === detail.id
                                        ? { ...item, ...state }
                                        : item,
                                    ),
                                  );
                                }}
                              />
                            )}
                            <AttachmentManager
                              kind="post"
                              parentId={detail.id}
                              attachments={detail.attachments ?? []}
                              canEdit={false}
                              csrfToken={csrfToken}
                              onChanged={async () => {
                                const next = await getPost(detail.id);
                                if ("redirectToPostId" in next) {
                                  setDetailCycle((value) => value + 1);
                                  return;
                                }
                                if (next.courseId !== courseId)
                                  throw new Error("This post is unavailable.");
                                setDetail((current) =>
                                  current?.id === next.id &&
                                  (next.deleted ||
                                    current.deleted ||
                                    next.version >= current.version)
                                    ? next
                                    : current,
                                );
                              }}
                            />
                          </div>
                        </>
                      )}
                      {(detail.type === "question" ||
                        detail.type === "note") && (
                        <QuestionResponses
                          postId={detail.id}
                          role={role}
                          courseStatus={course?.status}
                          allowAnonymousPosting={course?.allowAnonymousPosting}
                          allowFollowupResolution={
                            course?.allowFollowupResolution
                          }
                          discussionLocked={detail.discussionLocked}
                          csrfToken={csrfToken}
                          onActivity={() => void refreshFollowing(detail.id)}
                          withAnswers={detail.type === "question"}
                        />
                      )}
                    </article>
                  )}
                </>
              ) : (
                <EmptyState
                  art="posts"
                  title="Select a post"
                  action={
                    course?.status === "active" && (
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => openComposer()}
                      >
                        Start a new post
                      </button>
                    )
                  }
                >
                  Pick a post on the left to read it and join the discussion, or
                  ask the class something new.
                </EmptyState>
              )}
            </div>
          </section>
        </div>
      </section>
    </MentionContext.Provider>
  );
}
