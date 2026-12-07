/* global console */
import { URL } from "node:url";
import { createServer } from "vite";
import { resolve } from "node:path";
let archived = false;
const baseCourse = {
  id: "course-1",
  organizationId: "org-1",
  name: "Physics",
  status: "active",
  joinCode: "ABCDEFGH",
  allowAnonymousPosting: true,
  allowPrivatePosting: true,
  allowFollowupResolution: true,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
  version: 1,
};
const post = {
  id: "post-1",
  courseId: "course-1",
  type: "question",
  deleted: false,
  title: "How does light bend?",
  bodyMarkdown: "Explain refraction.",
  author: {
    userId: "user-1",
    displayName: "Alex",
    anonymous: false,
    deleted: false,
  },
  anonymous: false,
  private: false,
  tags: [],
  attachments: [],
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
  lastActivityAt: "2026-10-01T00:00:00Z",
  version: 1,
};
const followup = {
  id: "followup-1",
  postId: "post-1",
  parentId: null,
  author: { id: "user-1", displayName: "Alex" },
  anonymous: false,
  bodyMarkdown: "I figured it out.",
  deleted: false,
  resolved: true,
  canResolve: false,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
  version: 1,
  canEdit: true,
  upvoteCount: 0,
  viewerUpvoted: false,
  replyCount: 0,
  attachments: [],
};
async function mockApi(
  page,
  { role = "student", restricted = false, rejectPost = false } = {},
) {
  let course = {
    ...baseCourse,
    status: archived ? "archived" : "active",
    joinCode: role === "instructor" ? baseCourse.joinCode : null,
    ...(restricted
      ? {
          allowAnonymousPosting: false,
          allowPrivatePosting: false,
          allowFollowupResolution: false,
        }
      : {}),
  };
  const patches = [];
  const member = {
    id: "membership-1",
    courseId: course.id,
    user: { id: "user-1", displayName: "Alex" },
    role,
    createdAt: course.createdAt,
    updatedAt: course.updatedAt,
    version: 1,
  };
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    const respond = (data, status = 200, headers = {}) =>
      route.fulfill({ status, json: { data }, headers });
    if (path === "/api/v1/sessions/current")
      return respond({
        id: "session-1",
        user: { id: "user-1", displayName: "Alex", email: "alex@example.edu" },
        csrfToken: "csrf",
        expiresAt: "2090-01-01T00:00:00Z",
      });
    if (path === "/api/v1/courses/course-1" && method === "PATCH") {
      patches.push({
        input: req.postDataJSON(),
        etag: req.headers()["if-match"],
      });
      course = {
        ...course,
        ...req.postDataJSON(),
        version: course.version + 1,
      };
      return respond(course, 200, { ETag: `"v${course.version}"` });
    }
    if (path === "/api/v1/courses/course-1")
      return respond(course, 200, { ETag: `"v${course.version}"` });
    if (path === "/api/v1/courses/course-1/members/user-1")
      return respond(member, 200, { ETag: '"v1"' });
    if (path === "/api/v1/courses/course-1/members")
      return route.fulfill({
        json: { data: [member], page: { hasMore: false, nextCursor: null } },
      });
    if (path === "/api/v1/courses")
      return route.fulfill({
        json: { data: [course], page: { hasMore: false, nextCursor: null } },
      });
    if (path === "/api/v1/courses/course-1/posts" && method === "POST") {
      if (rejectPost)
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "anonymous_posting_disabled",
              message: "Anonymous posting is disabled for this course",
            },
          },
        });
      return respond({ ...post, ...req.postDataJSON(), id: "post-2" }, 201);
    }
    if (path === "/api/v1/courses/course-1/posts")
      return route.fulfill({
        json: { data: [post], page: { hasMore: false, nextCursor: null } },
      });
    if (path === "/api/v1/posts/post-1")
      return respond(post, 200, { ETag: '"v1"' });
    if (path === "/api/v1/posts/post-1/answers") return respond([]);
    if (path === "/api/v1/posts/post-1/followups")
      return route.fulfill({
        json: { data: [followup], meta: { total: 1, nextCursor: null } },
      });
    if (path === "/api/v1/followups/followup-1/replies")
      return route.fulfill({
        json: { data: [], meta: { total: 0, nextCursor: null } },
      });
    if (path.endsWith("/notifications/count")) return respond({ unread: 0 });
    if (path.endsWith("/notifications"))
      return route.fulfill({
        json: { data: [], page: { hasMore: false, nextCursor: null } },
      });
    if (path.endsWith("/collaboration-sessions"))
      return route.fulfill({
        json: { data: [], page: { hasMore: false, nextCursor: null } },
      });
    return route.fulfill({
      status: 404,
      json: { error: { code: "not_found", message: "Not found" } },
    });
  });
  return { patches };
}

let handler;
await mockApi({
  route: async (pattern, callback) => {
    handler = callback;
  },
});
const server = await createServer({
  root: resolve("apps/web"),
  server: { host: "127.0.0.1", port: 5198, strictPort: true },
  plugins: [
    {
      name: "design-only-mocked-api",
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (req.url.startsWith("/__design/state")) {
            archived = new URL(req.url, "http://x").searchParams.has(
              "archived",
            );
            await mockApi({
              route: async (p, cb) => {
                handler = cb;
              },
            });
            res.end("ok");
            return;
          }
          if (!req.url.startsWith("/api/v1/")) return next();
          await handler({
            request: () => ({
              url: () => `http://127.0.0.1:5198${req.url}`,
              method: () => req.method,
              headers: () => req.headers,
            }),
            fulfill: async ({ status = 200, json, headers = {} }) => {
              res.writeHead(status, {
                "Content-Type": "application/json",
                ...headers,
              });
              res.end(JSON.stringify(json));
            },
          });
        });
      },
    },
  ],
});
await server.listen();
console.log("Design-only mocked app: http://127.0.0.1:5198");
