import test from "node:test";
import assert from "node:assert/strict";
import { ForgeService, ServerForgeAdapter, memoryForgeSettings } from "../dist/index.js";

const GITEA = "https://git.example.net";
const GITHUB = "https://github.com";

function summary(origin, owner, name, number, updatedAt, extra = {}) {
  return {
    reference: { kind: "pullRequest", origin, owner, name, number },
    title: `PR ${number}`,
    url: `${origin}/${owner}/${name}/pulls/${number}`,
    state: "open",
    author: "octo",
    labels: [],
    comments: 0,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt,
    pullRequest: { headBranch: `b${number}`, baseBranch: "main", headOwner: owner, headName: name },
    ...extra,
  };
}

/** A fake manager: two sources, scripted pages, call log. */
function fakeHosts({ pages = {}, accounts, fail = new Set(), details = {} } = {}) {
  const calls = [];
  const contributionListeners = new Set();
  const eventListeners = new Set();
  let entries = [
    { extensionId: "gitea", contribution: { id: "gitea/forge", displayName: "Gitea", kinds: ["pullRequest", "issue"], allReach: "readable" } },
    { extensionId: "github", contribution: { id: "github/forge", displayName: "GitHub", kinds: ["pullRequest", "issue"], allReach: "owners" } },
  ];
  const accountList = accounts ?? {
    "gitea/forge": [{ origin: GITEA, login: "me", credentialSource: "cli-config", state: "ready", owners: ["me", "acme"] }],
    "github/forge": [{ origin: GITHUB, login: "me", credentialSource: "cli", state: "ready", owners: ["me"] }],
  };
  const hosts = {
    calls,
    forgeSourceContributions: () => entries,
    setEntries(next) {
      entries = next;
      for (const listener of contributionListeners) listener();
    },
    emit(event) {
      for (const listener of eventListeners) listener(event);
    },
    async forgeSourceAccounts(sourceId) {
      calls.push(["accounts", sourceId]);
      return accountList[sourceId] ?? [];
    },
    async claimForgeRemote(sourceId, remote) {
      calls.push(["claim", sourceId, remote.url]);
      if (sourceId === "gitea/forge" && remote.url.includes("git.example.net")) {
        if (remote.url.includes("terminay-probe")) return { origin: GITEA, owner: "terminay-probe", name: "terminay-probe" };
        const [, owner, name] = /[:/]([^/:]+)\/([^/]+?)(\.git)?$/.exec(remote.url);
        return { origin: GITEA, owner, name };
      }
      if (sourceId === "github/forge" && remote.url.includes("github.com")) {
        const [, owner, name] = /[:/]([^/:]+)\/([^/]+?)(\.git)?$/.exec(remote.url);
        return { origin: GITHUB, owner, name };
      }
      return null;
    },
    async queryForgeSource(sourceId, query) {
      calls.push(["query", sourceId, query]);
      if (fail.has(sourceId)) throw new Error(`${sourceId} timed out`);
      const script = pages[sourceId] ?? [];
      const index = query.cursor === undefined ? 0 : Number(query.cursor);
      const page = script[index] ?? { items: [] };
      return {
        page: {
          items: page.items,
          ...(index + 1 < script.length ? { nextCursor: String(index + 1) } : {}),
          ...(page.totalCount === undefined ? {} : { totalCount: page.totalCount }),
        },
        dropped: 0,
      };
    },
    async forgeSourceDetail(sourceId, reference) {
      calls.push(["detail", sourceId, reference.number]);
      return details[reference.number] ?? { summary: summary(reference.origin, reference.owner, reference.name, reference.number, "2026-11-10T00:00:00Z"), body: "body", comments: [] };
    },
    onContributionsChanged(listener) {
      contributionListeners.add(listener);
      return () => contributionListeners.delete(listener);
    },
    onForgeSourceEvent(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },
  };
  return hosts;
}

function fakeProjects(list = []) {
  const listeners = new Set();
  return {
    list,
    repositoryContexts: () => list,
    changed(projectId) {
      for (const listener of listeners) listener(projectId);
    },
    onContextsChanged(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const project = (projectId, remotes, worktrees = []) => ({
  projectId,
  context: { id: `ctx-${projectId}`, repositoryRoot: `/src/${projectId}`, remotes, worktrees },
});

const unbound = { scope: "read" };
const home = (extra = {}) => ({ kind: "pullRequest", scope: "reviewRequested", state: "open", purpose: "home", ...extra });

// @covers forge-sources: Host forge service
test("two clients asking the same question within 60 s ask each source once per account", async () => {
  const hosts = fakeHosts({ pages: { "gitea/forge": [{ items: [summary(GITEA, "acme", "app", 1, "2026-11-10T00:00:00Z")] }] } });
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  await service.list(unbound, home());
  await service.list({ scope: "write" }, home());
  assert.equal(hosts.calls.filter(([kind]) => kind === "query").length, 2, "one per source");
});

// @covers forge-sources: Host forge service
test("an explicit refresh asks every source again", async () => {
  const hosts = fakeHosts();
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  await service.list(unbound, home());
  await service.list(unbound, home({ fresh: true }));
  assert.equal(hosts.calls.filter(([kind]) => kind === "query").length, 4);
});

// @covers forge-sources: Forge queries
test("one source failing keeps the other's items and names the failure", async () => {
  const hosts = fakeHosts({
    pages: { "gitea/forge": [{ items: [summary(GITEA, "acme", "app", 1, "2026-11-10T00:00:00Z")] }] },
    fail: new Set(["github/forge"]),
  });
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  const result = await service.list(unbound, home());
  assert.equal(result.items.length, 1);
  const github = result.sources.find((source) => source.sourceId === "github/forge");
  assert.equal(github.state, "failed");
  assert.match(github.error, /timed out/);
});

// @covers forge-sources: Host forge service
test("merging two sources holds an older item back until the newer source shows nothing newer remains", async () => {
  const hosts = fakeHosts({
    pages: {
      "github/forge": [
        { items: [summary(GITHUB, "me", "x", 1, "2026-11-10T10:00:00Z")] },
        { items: [summary(GITHUB, "me", "x", 2, "2026-11-10T08:00:00Z")] },
      ],
      "gitea/forge": [{ items: [summary(GITEA, "acme", "app", 3, "2026-11-10T09:00:00Z")] }],
    },
  });
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  const first = await service.list(unbound, home({ pageSize: 1 }));
  assert.deepEqual(first.items.map((item) => item.item.reference.number), [1]);
  assert.ok(first.nextCursor);
  const second = await service.list(unbound, home({ pageSize: 1, cursor: first.nextCursor }));
  assert.deepEqual(second.items.map((item) => item.item.reference.number), [3]);
  const third = await service.list(unbound, home({ pageSize: 1, cursor: second.nextCursor }));
  assert.deepEqual(third.items.map((item) => item.item.reference.number), [2]);
  assert.equal(third.nextCursor, undefined);
});

// @covers forge-sources: Forge queries
test("a short page with a cursor is followed, and source cursors never reach the client", async () => {
  const hosts = fakeHosts({
    pages: {
      "gitea/forge": [{ items: [] }, { items: [summary(GITEA, "acme", "app", 5, "2026-11-10T00:00:00Z")] }],
    },
    accounts: { "gitea/forge": [{ origin: GITEA, login: "me", credentialSource: "cli-config", state: "ready", owners: ["me"] }] },
  });
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  const result = await service.list(unbound, home());
  assert.equal(result.items.length, 1);
  assert.equal(result.nextCursor, undefined);
});

// @covers forge-sources: Forge queries
test("Repos of open projects with none open sends no query (fail closed)", async () => {
  const hosts = fakeHosts();
  const settings = memoryForgeSettings({ gitea: { repositories: "openProjects", owners: [], pullRequestsOnHome: true, issuesOnHome: true, projectTabs: true } });
  const service = new ForgeService({ hosts, projects: fakeProjects(), settings });
  await service.list(unbound, home());
  assert.ok(!hosts.calls.some(([kind, sourceId]) => kind === "query" && sourceId === "gitea/forge"));
});

// @covers forge-sources: Forge settings
test("Chosen owners with none switched on sends no query", async () => {
  const hosts = fakeHosts();
  const settings = memoryForgeSettings({ gitea: { repositories: "owners", owners: [], pullRequestsOnHome: true, issuesOnHome: true, projectTabs: true } });
  const service = new ForgeService({ hosts, projects: fakeProjects(), settings });
  await service.list(unbound, home());
  assert.ok(!hosts.calls.some(([kind, sourceId]) => kind === "query" && sourceId === "gitea/forge"));
});

// @covers forge-sources: Forge settings
test("Repos of open projects narrows to claimed repositories", async () => {
  const hosts = fakeHosts();
  const settings = memoryForgeSettings({ github: { repositories: "openProjects", owners: [], pullRequestsOnHome: true, issuesOnHome: true, projectTabs: true } });
  const projects = fakeProjects([project("p1", [{ name: "origin", url: "git@github.com:owner/app.git" }])]);
  const service = new ForgeService({ hosts, projects, settings });
  await service.list(unbound, home());
  const query = hosts.calls.find(([kind, sourceId]) => kind === "query" && sourceId === "github/forge")[2];
  assert.deepEqual(query.repositories, [{ owner: "owner", name: "app" }]);
});

test("an intersection that leaves nothing sends nothing", async () => {
  const hosts = fakeHosts();
  const projects = fakeProjects([project("p1", [{ name: "origin", url: "git@github.com:owner/app.git" }])]);
  const service = new ForgeService({ hosts, projects });
  await service.list(unbound, {
    kind: "pullRequest", scope: "all", state: "open", purpose: "project", projectId: "p1",
    repositories: [{ origin: GITHUB, owner: "other", name: "thing" }],
  });
  assert.ok(!hosts.calls.some(([kind]) => kind === "query"));
});

// @covers forge-sources: Forge settings
test("Issues on Home switched off sends no issue queries to that source", async () => {
  const hosts = fakeHosts();
  const settings = memoryForgeSettings({ gitea: { repositories: "all", owners: [], pullRequestsOnHome: true, issuesOnHome: false, projectTabs: true } });
  const service = new ForgeService({ hosts, projects: fakeProjects(), settings });
  await service.list(unbound, { kind: "issue", scope: "assigned", state: "open", purpose: "home" });
  assert.ok(!hosts.calls.some(([kind, sourceId]) => kind === "query" && sourceId === "gitea/forge"));
});

// @covers forge-sources: Forge authority
test("a project-bound client is narrowed to its project and refused Home and other repositories", async () => {
  const hosts = fakeHosts();
  const projects = fakeProjects([
    project("A", [{ name: "origin", url: "ssh://git@git.example.net:4222/acme/app.git" }]),
  ]);
  const service = new ForgeService({ hosts, projects });
  const bound = { scope: "read", projectId: "A" };
  await assert.rejects(service.list(bound, home()), /unbound/);
  await assert.rejects(service.accounts(bound), /unbound/);
  await service.list(bound, { kind: "pullRequest", scope: "all", state: "open", purpose: "project", projectId: "A" });
  const query = hosts.calls.find(([kind]) => kind === "query")[2];
  assert.deepEqual(query.repositories, [{ owner: "acme", name: "app" }]);
  await assert.rejects(
    service.list(bound, { kind: "issue", scope: "all", state: "open", purpose: "project", projectId: "B" }),
    /outside/,
  );
  await assert.rejects(
    service.detail(bound, "gitea/forge", { kind: "issue", origin: GITEA, owner: "acme", name: "secret", number: 1 }),
    /outside/,
  );
});

// @covers forge-sources: Forge authority
test("a cached detail of another repository is not returned to a project-bound client", async () => {
  const hosts = fakeHosts();
  const projects = fakeProjects([project("A", [{ name: "origin", url: "git@git.example.net:acme/app.git" }])]);
  const service = new ForgeService({ hosts, projects });
  const reference = { kind: "issue", origin: GITEA, owner: "acme", name: "secret", number: 7 };
  await service.detail(unbound, "gitea/forge", reference);
  await assert.rejects(service.detail({ scope: "read", projectId: "A" }, "gitea/forge", reference), /outside/);
  assert.equal(hosts.calls.filter(([kind]) => kind === "detail").length, 1);
});

// @covers forge-sources: Host forge service
test("disabling an extension clears its items and discards an in-flight result", async () => {
  let release;
  const hosts = fakeHosts({ pages: { "gitea/forge": [{ items: [summary(GITEA, "acme", "app", 1, "2026-11-10T00:00:00Z")] }] } });
  const original = hosts.queryForgeSource;
  hosts.queryForgeSource = async (sourceId, query) => {
    if (sourceId === "gitea/forge") await new Promise((resolve) => { release = resolve; });
    return original(sourceId, query);
  };
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  const pending = service.list(unbound, home());
  await new Promise((resolve) => setTimeout(resolve, 10));
  hosts.setEntries(hosts.forgeSourceContributions().filter((entry) => entry.extensionId !== "gitea"));
  release();
  const result = await pending;
  assert.equal(result.items.length, 0);
  const after = await service.list(unbound, home());
  assert.ok(after.sources.every((source) => source.sourceId !== "gitea/forge"));
});

// @covers forge-sources: On-demand freshness
test("an invalidation hint drops cached pages for that origin and announces a change", async () => {
  const changes = [];
  const hosts = fakeHosts();
  const service = new ForgeService({ hosts, projects: fakeProjects(), onChanged: (change) => changes.push(change) });
  await service.list(unbound, home());
  hosts.emit({ kind: "invalidate", extensionId: "gitea", sourceId: "gitea/forge", origin: GITEA });
  await service.list(unbound, home());
  assert.equal(hosts.calls.filter(([kind, sourceId]) => kind === "query" && sourceId === "gitea/forge").length, 2);
  assert.deepEqual(changes, [{ reason: "invalidate", origin: GITEA }]);
});

// @covers pull-requests-and-issues: Matching items to open projects and worktrees
test("the join matches the head branch or an upstream, and never a fork", async () => {
  const pages = {
    "gitea/forge": [{
      items: [
        summary(GITEA, "acme", "app", 88, "2026-11-10T03:00:00Z", { pullRequest: { headBranch: "change/13-events", baseBranch: "main", headOwner: "acme", headName: "app" } }),
        summary(GITEA, "acme", "app", 89, "2026-11-10T02:00:00Z", { pullRequest: { headBranch: "main", baseBranch: "main", headOwner: "forker", headName: "app" } }),
        summary(GITEA, "acme", "app", 90, "2026-11-10T01:00:00Z", { pullRequest: { headBranch: "feat", baseBranch: "main", headOwner: "acme", headName: "app" } }),
      ],
    }],
  };
  const hosts = fakeHosts({ pages });
  const remotes = [{ name: "origin", url: "git@git.example.net:ACME/App.git" }];
  const projects = fakeProjects([
    project("Forum", remotes, [
      { id: "w1", path: "/a", branch: "review-88", upstream: { remote: "origin", branch: "change/13-events" }, head: null },
      { id: "w2", path: "/b", branch: "main", upstream: { remote: "origin", branch: "main" }, head: null },
    ]),
    project("Forum2", remotes, [{ id: "w3", path: "/c", branch: "feat", upstream: null, head: null }]),
    project("Other", [{ name: "origin", url: "git@git.example.net:acme/other.git" }], [
      { id: "w4", path: "/d", branch: "feat", upstream: null, head: null },
    ]),
  ]);
  const service = new ForgeService({ hosts, projects });
  const result = await service.list(unbound, home({ scope: "all" }));
  const byNumber = Object.fromEntries(result.items.map((item) => [item.item.reference.number, item.worktrees.map(({ projectId, worktreeId, branch }) => ({ projectId, worktreeId, branch }))]));
  assert.equal(result.items.find((item) => item.item.reference.number === 88).worktrees[0].path, "/a");
  assert.deepEqual(byNumber[88], [{ projectId: "Forum", worktreeId: "w1", branch: "review-88" }]);
  assert.deepEqual(byNumber[89], [], "a fork's main never matches a local main");
  assert.deepEqual(byNumber[90], [{ projectId: "Forum2", worktreeId: "w3", branch: "feat" }]);
});

// @covers pull-requests-and-issues: Matching items to open projects and worktrees
test("one pull request can match two worktrees, including the same repository open twice", async () => {
  const pages = {
    "gitea/forge": [{
      items: [summary(GITEA, "acme", "app", 7, "2026-11-10T03:00:00Z", { pullRequest: { headBranch: "fix", baseBranch: "main", headOwner: "acme", headName: "app" } })],
    }],
  };
  const remotes = [{ name: "origin", url: "git@git.example.net:acme/app.git" }];
  const projects = fakeProjects([
    project("One", remotes, [{ id: "a", path: "/a", branch: "fix", upstream: null, head: null }]),
    project("Two", remotes, [{ id: "b", path: "/b", branch: "local-fix", upstream: { remote: "origin", branch: "fix" }, head: null }]),
  ]);
  const service = new ForgeService({ hosts: fakeHosts({ pages }), projects });
  const result = await service.list(unbound, home({ scope: "all" }));
  assert.deepEqual(result.items[0].worktrees.map((match) => match.projectId).sort(), ["One", "Two"]);
});

test("badge counts use page size 1 and the forge's total count", async () => {
  const hosts = fakeHosts({
    pages: {
      "gitea/forge": [{ items: [summary(GITEA, "acme", "app", 1, "2026-11-10T00:00:00Z")], totalCount: 2 }, { items: [] }],
      "github/forge": [{ items: [], totalCount: 0 }],
    },
  });
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  const counts = await service.counts(unbound);
  assert.equal(counts.pullRequests, 2);
  assert.ok(hosts.calls.filter(([kind]) => kind === "query").every(([, , query]) => query.pageSize === 1));
});

test("settings need admin scope, round-trip, and default on", async () => {
  const settings = memoryForgeSettings();
  const service = new ForgeService({ hosts: fakeHosts(), projects: fakeProjects(), settings });
  const sources = await service.sources(unbound);
  assert.deepEqual(sources[0].settings, { repositories: "all", owners: [], pullRequestsOnHome: true, issuesOnHome: true, projectTabs: true });
  await assert.rejects(service.setSettings({ scope: "write" }, "gitea", {}), /admin/);
  await service.setSettings({ scope: "admin" }, "gitea", { repositories: "owners", owners: ["acme"], pullRequestsOnHome: true, issuesOnHome: false, projectTabs: true });
  assert.equal(settings.saved.gitea.issuesOnHome, false);
  const reloaded = new ForgeService({ hosts: fakeHosts(), projects: fakeProjects(), settings });
  assert.deepEqual((await reloaded.settingsFor("gitea")).owners, ["acme"]);
  await assert.rejects(service.setSettings({ scope: "admin" }, "gitea", { repositories: "everything" }), /invalid/);
});

// @covers forge-sources: Forge accounts
test("adding an account checks the claim first and stores the token in the vault", async () => {
  const stored = [];
  const credentials = {
    hasToken: () => false,
    async storeToken(extensionId, origin) { stored.push([extensionId, origin]); },
    async removeToken() {},
  };
  const service = new ForgeService({ hosts: fakeHosts(), projects: fakeProjects(), credentials });
  await assert.rejects(service.addAccount({ scope: "admin" }, "gitea", "https://example.com", "t"), /not a Gitea server/);
  assert.equal(stored.length, 0);
  await service.addAccount({ scope: "admin" }, "gitea", GITEA, "t");
  assert.deepEqual(stored, [["gitea", GITEA]]);
  await assert.rejects(service.removeAccount({ scope: "admin" }, "gitea", GITEA), /cannot be removed/);
});

test("the adapter narrows by request context and never returns a token", async () => {
  const hosts = fakeHosts();
  const projects = fakeProjects([project("A", [{ name: "origin", url: "git@git.example.net:acme/app.git" }])]);
  const adapter = new ServerForgeAdapter(new ForgeService({ hosts, projects }));
  const operations = adapter.operations();
  const request = (payload, claims) => ({ envelope: { payload }, body: new Uint8Array(), context: { authScope: "read", clientId: "c", ...(claims ? { claims } : {}) } });
  const accounts = await operations.queries["forge.accounts"](request({}));
  assert.ok(!JSON.stringify(accounts).toLowerCase().includes("token"));
  await assert.rejects(
    operations.queries["forge.query"](request(home(), { projectId: "A" })),
    /unbound/,
  );
  const claims = await operations.queries["forge.claims"](request({ projectId: "A" }, { projectId: "A" }));
  assert.equal(claims.claims[0].owner, "acme");
});

// ── Account narrowing (filter-forge-lists-by-account) ───────────────────

const twoAccountPages = () => ({
  "gitea/forge": [{ items: [summary(GITEA, "acme", "app", 1, "2026-11-10T00:00:00Z"), summary(GITEA, "acme", "app", 2, "2026-11-08T00:00:00Z")] }],
  "github/forge": [{ items: [summary(GITHUB, "me", "lib", 3, "2026-11-09T00:00:00Z")] }],
});
const queried = (hosts) => hosts.calls.filter(([kind]) => kind === "query").map(([, sourceId]) => sourceId);
const discovered = (hosts) => hosts.calls.filter(([kind]) => kind === "accounts").map(([, sourceId]) => sourceId);

test("an account set asks only the named account for accounts and items", async () => {
  const hosts = fakeHosts({ pages: twoAccountPages() });
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  const result = await service.list(unbound, home({ accounts: [{ sourceId: "gitea/forge", origin: GITEA }] }));
  assert.deepEqual(result.items.map((entry) => entry.item.reference.number), [1, 2]);
  assert.deepEqual(result.sources.map((outcome) => outcome.origin), [GITEA]);
  assert.deepEqual(queried(hosts), ["gitea/forge"]);
  assert.deepEqual(discovered(hosts), ["gitea/forge"]);
  assert.equal(result.noAccounts, false);
});

test("no account set asks every account; a set naming both asks both", async () => {
  for (const accounts of [undefined, [{ sourceId: "gitea/forge", origin: GITEA }, { sourceId: "github/forge", origin: GITHUB }]]) {
    const hosts = fakeHosts({ pages: twoAccountPages() });
    const service = new ForgeService({ hosts, projects: fakeProjects() });
    const result = await service.list(unbound, home(accounts === undefined ? {} : { accounts }));
    assert.deepEqual(result.items.map((entry) => entry.item.reference.number), [1, 3, 2]);
    assert.deepEqual(queried(hosts).sort(), ["gitea/forge", "github/forge"]);
  }
});

test("an empty or unknown account set lists nothing and does not say no account is set up", async () => {
  for (const accounts of [[], [{ sourceId: "gitea/forge", origin: "https://elsewhere.example" }], [{ sourceId: "other/forge", origin: GITEA }]]) {
    const hosts = fakeHosts({ pages: twoAccountPages() });
    const service = new ForgeService({ hosts, projects: fakeProjects() });
    const result = await service.list(unbound, home({ accounts }));
    assert.deepEqual(result.items, []);
    assert.equal(result.noAccounts, false);
    assert.deepEqual(queried(hosts), []);
  }
});

test("a source left out of the account set is not asked, so its failure is not reported", async () => {
  const hosts = fakeHosts({ pages: twoAccountPages() });
  const original = hosts.forgeSourceAccounts;
  hosts.forgeSourceAccounts = async (sourceId) => {
    if (sourceId === "gitea/forge") throw new Error("gitea is down");
    return original(sourceId);
  };
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  const result = await service.list(unbound, home({ accounts: [{ sourceId: "github/forge", origin: GITHUB }] }));
  assert.deepEqual(result.items.map((entry) => entry.item.reference.number), [3]);
  assert.ok(result.sources.every((outcome) => outcome.state === "ok"));
});

test("one source with two origins narrows to the named origin", async () => {
  const OTHER = "https://code.example.org";
  const hosts = fakeHosts({
    accounts: {
      "gitea/forge": [
        { origin: GITEA, login: "me", credentialSource: "cli-config", state: "ready", owners: [] },
        { origin: OTHER, login: "me", credentialSource: "sign-in", state: "ready", owners: [] },
      ],
    },
  });
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  await service.list(unbound, home({ accounts: [{ sourceId: "gitea/forge", origin: OTHER }] }));
  const origins = hosts.calls.filter(([kind]) => kind === "query").map(([, , query]) => query.origin);
  assert.deepEqual(origins, [OTHER]);
});

test("settings still restrict a named account", async () => {
  const hosts = fakeHosts({ pages: twoAccountPages() });
  const settings = memoryForgeSettings({ gitea: { repositories: "openProjects", owners: [], pullRequestsOnHome: true, issuesOnHome: true, projectTabs: true } });
  const service = new ForgeService({ hosts, projects: fakeProjects(), settings });
  const result = await service.list(unbound, home({ accounts: [{ sourceId: "gitea/forge", origin: GITEA }] }));
  assert.deepEqual(result.items, []);
  assert.deepEqual(queried(hosts), []);
});

test("a cursor continues only a list with the same account set", async () => {
  const hosts = fakeHosts({ pages: twoAccountPages() });
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  const narrowed = { accounts: [{ sourceId: "gitea/forge", origin: GITEA }] };
  const first = await service.list(unbound, home({ pageSize: 1, ...narrowed }));
  assert.ok(first.nextCursor);
  await assert.rejects(service.list(unbound, home({ pageSize: 1, cursor: first.nextCursor })), /expired/);
  const again = await service.list(unbound, home({ pageSize: 1, ...narrowed }));
  const second = await service.list(unbound, home({ pageSize: 1, cursor: again.nextCursor, ...narrowed }));
  assert.deepEqual(second.items.map((entry) => entry.item.reference.number), [2]);
});

test("the adapter refuses a malformed account set instead of ignoring it", async () => {
  const hosts = fakeHosts({ pages: twoAccountPages() });
  const adapter = new ServerForgeAdapter(new ForgeService({ hosts, projects: fakeProjects() }));
  const query = adapter.operations().queries["forge.query"];
  const request = (payload) => ({ envelope: { payload }, body: new Uint8Array(), context: { authScope: "read", clientId: "c" } });
  const many = Array.from({ length: 17 }, (_, index) => ({ sourceId: "gitea/forge", origin: `https://h${index}.example` }));
  const plainHttp = GITEA.replace("https:", "http:");
  for (const accounts of [null, {}, "gitea/forge", [{ sourceId: "gitea/forge", origin: plainHttp }], [{ origin: GITEA }], [null], many])
    await assert.rejects(query(request(home({ accounts }))), /invalid/, JSON.stringify(accounts));
  assert.deepEqual(queried(hosts), []);
  const ok = await query(request(home({ accounts: [{ sourceId: "github/forge", origin: GITHUB }] })));
  assert.deepEqual(ok.items.map((entry) => entry.item.reference.number), [3]);
});

// ── Images an item refers to (ADR-0176) ─────────────────────────────────

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const ISSUE = { kind: "issue", origin: GITEA, owner: "acme", name: "app", number: 877 };
const ATTACHMENT = `${GITEA}/acme/app/attachments/943b`;

function imageHosts() {
  const hosts = fakeHosts({
    details: {
      877: {
        summary: summary(GITEA, "acme", "app", 877, "2026-11-10T00:00:00Z"),
        body: '<img width="1648" alt="shot.png" src="attachments/943b">',
        comments: [{ author: "octo", createdAt: "2026-11-10T00:00:00Z", body: "![also](/acme/app/attachments/c0)" }],
      },
    },
  });
  hosts.forgeSourceImage = async (sourceId, _reference, url) => {
    hosts.calls.push(["image", sourceId, url]);
    return { mediaType: "image/png", bytes: PNG };
  };
  return hosts;
}
const images = (hosts) => hosts.calls.filter(([kind]) => kind === "image");

// @covers forge-sources: Forge item images
// @covers pull-requests-and-issues: Images in an item body
test("an image the item refers to is fetched through its source", async () => {
  const hosts = imageHosts();
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  const image = await service.image(unbound, "gitea/forge", ISSUE, ATTACHMENT);
  assert.equal(image.mediaType, "image/png");
  assert.deepEqual([...image.bytes], [...PNG]);
  await service.image(unbound, "gitea/forge", ISSUE, `${GITEA}/acme/app/attachments/c0`);
  assert.deepEqual(images(hosts).map(([, , url]) => url), [ATTACHMENT, `${GITEA}/acme/app/attachments/c0`]);
  assert.equal(hosts.calls.filter(([kind]) => kind === "detail").length, 1, "the detail cache answers the check");
});

// @covers forge-sources: Forge item images
test("an image the item does not refer to, or on another origin, is refused before any source is asked", async () => {
  const hosts = imageHosts();
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  await assert.rejects(service.image(unbound, "gitea/forge", ISSUE, `${GITEA}/acme/secret/attachments/11aa`), /does not refer/);
  await assert.rejects(service.image(unbound, "gitea/forge", ISSUE, "https://evil.example/x.png"), /origin/);
  await assert.rejects(service.image(unbound, "gitea/forge", ISSUE, "javascript:alert(1)"), /HTTPS/);
  assert.equal(images(hosts).length, 0);
});

// @covers forge-sources: Forge authority
test("a project-bound client cannot fetch an image of another repository", async () => {
  const hosts = imageHosts();
  const projects = fakeProjects([project("A", [{ name: "origin", url: "git@git.example.net:acme/other.git" }])]);
  const service = new ForgeService({ hosts, projects });
  await assert.rejects(service.image({ scope: "read", projectId: "A" }, "gitea/forge", ISSUE, ATTACHMENT), /outside/);
  assert.equal(images(hosts).length, 0);
  assert.equal(hosts.calls.filter(([kind]) => kind === "detail").length, 0);
});

test("the adapter answers forge.image with its bytes as the binary body", async () => {
  const hosts = imageHosts();
  const adapter = new ServerForgeAdapter(new ForgeService({ hosts, projects: fakeProjects() }));
  const handler = adapter.operations().queries["forge.image"];
  const answer = await handler({
    envelope: { payload: { sourceId: "gitea/forge", reference: ISSUE, url: ATTACHMENT } },
    body: new Uint8Array(),
    context: { authScope: "read", clientId: "c" },
  });
  assert.deepEqual(answer.result, { mediaType: "image/png" });
  assert.deepEqual([...answer.body], [...PNG], "the bytes travel in the frame body, not the JSON header");
});

// @covers forge-sources: Forge source contribution and registration
test("a source that serves no images answers not-found, a failing one unavailable", async () => {
  const hosts = imageHosts();
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  hosts.forgeSourceImage = async () => {
    throw new Error("the forge source does not serve images");
  };
  await assert.rejects(service.image(unbound, "gitea/forge", ISSUE, ATTACHMENT), (error) => error.code === "not-found");
  hosts.forgeSourceImage = async () => {
    throw new Error("connection reset");
  };
  await assert.rejects(service.image(unbound, "gitea/forge", ISSUE, ATTACHMENT), (error) => error.code === "unavailable");
});

// ── Page byte budget (ADR-0179) ─────────────────────────────────────────

const { queryResultHeaderBytes } = await import("../dist/queryResultSize.js");
const { FORGE_PAGE_BUDGET_BYTES } = await import("../dist/index.js");

function bulkyPages(origin, owner, pageCount, perPage) {
  const pages = [];
  let n = 1;
  for (let p = 0; p < pageCount; p += 1) {
    const items = [];
    for (let i = 0; i < perPage; i += 1) {
      // Newest first within each account; the two accounts interleave in time.
      const minute = 10_000 - n * 2 - (origin === GITHUB ? 1 : 0);
      const updatedAt = new Date(Date.UTC(2026, 10, 1) + minute * 60_000).toISOString();
      items.push(summary(origin, owner, "app", n, updatedAt, {
        title: `PR ${n} ${"long title text ".repeat(28)}`,
        labels: Array.from({ length: 8 }, (_, l) => ({ name: `label-${l}-${"x".repeat(40)}`, color: "aabbcc" })),
      }));
      n += 1;
    }
    pages.push({ items });
  }
  return pages;
}

// @covers forge-sources: Host forge service
test("a merged page ends before its header exceeds the byte budget and paging returns every item once in order", async () => {
  const hosts = fakeHosts({
    pages: {
      "gitea/forge": bulkyPages(GITEA, "acme", 3, 30),
      "github/forge": bulkyPages(GITHUB, "me", 3, 30),
    },
  });
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  const seen = [];
  let cursor;
  let pages = 0;
  do {
    const result = await service.list(unbound, home(cursor === undefined ? {} : { cursor }));
    pages += 1;
    assert.ok(result.items.length >= 1);
    assert.ok(result.items.length <= 50);
    const bytes = queryResultHeaderBytes(result);
    assert.ok(bytes <= FORGE_PAGE_BUDGET_BYTES, `page ${pages} is ${bytes} bytes`);
    for (const item of result.items) seen.push(item.item);
    cursor = result.nextCursor;
  } while (cursor !== undefined && pages < 100);
  assert.equal(cursor, undefined);
  assert.ok(pages > 4, "the budget, not the page size, ended pages");
  assert.equal(seen.length, 180);
  const keys = seen.map((item) => `${item.reference.origin}#${item.reference.number}`);
  assert.equal(new Set(keys).size, 180, "no item repeats");
  for (let i = 1; i < seen.length; i += 1)
    assert.ok(Date.parse(seen[i - 1].updatedAt) >= Date.parse(seen[i].updatedAt), `order breaks at ${i}`);
});

// @covers forge-sources: Host forge service
test("an item larger than the budget comes back alone with a continuation", async () => {
  const huge = summary(GITEA, "acme", "app", 1, "2026-11-10T00:00:00Z", { title: "x".repeat(FORGE_PAGE_BUDGET_BYTES) });
  const next = summary(GITEA, "acme", "app", 2, "2026-11-09T00:00:00Z");
  const hosts = fakeHosts({ pages: { "gitea/forge": [{ items: [huge, next] }] } });
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  const first = await service.list(unbound, home());
  assert.deepEqual(first.items.map((item) => item.item.reference.number), [1]);
  assert.notEqual(first.nextCursor, undefined);
  const second = await service.list(unbound, home({ cursor: first.nextCursor }));
  assert.deepEqual(second.items.map((item) => item.item.reference.number), [2]);
  assert.equal(second.nextCursor, undefined);
});

test("an oversized last item held back after others is not stranded", async () => {
  const small = (n, day) => summary(GITEA, "acme", "app", n, `2026-11-${day}T00:00:00Z`);
  const huge = summary(GITEA, "acme", "app", 3, "2026-11-08T00:00:00Z", { title: "x".repeat(FORGE_PAGE_BUDGET_BYTES) });
  const hosts = fakeHosts({ pages: { "gitea/forge": [{ items: [small(1, 10), small(2, 9), huge] }] } });
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  const first = await service.list(unbound, home());
  assert.deepEqual(first.items.map((item) => item.item.reference.number), [1, 2]);
  assert.notEqual(first.nextCursor, undefined, "the held-back item keeps a continuation");
  const second = await service.list(unbound, home({ cursor: first.nextCursor }));
  assert.deepEqual(second.items.map((item) => item.item.reference.number), [3]);
  assert.equal(second.nextCursor, undefined);
});

/** A gitea/forge claim that answers through `answer(remote)`, counting calls. */
function scriptedClaim(hosts, answer) {
  const claim = hosts.claimForgeRemote;
  hosts.claimForgeRemote = async (sourceId, remote) => {
    if (sourceId !== "gitea/forge") return claim(sourceId, remote);
    hosts.calls.push(["claim", sourceId, remote.url]);
    return answer(remote);
  };
}

const giteaProject = () => fakeProjects([project("A", [{ name: "origin", url: `${GITEA}/acme/app.git` }])]);
const projectCaller = { scope: "read", projectId: "A" };

// @covers forge-sources: Claim answers are kept only while they hold
test("a remote first answered null while its forge was unreachable is claimed once the forge answers (#1070)", async () => {
  let now = 0;
  let reachable = false;
  const hosts = fakeHosts();
  // Before the VPN is up the extension's probe cannot reach the server.
  scriptedClaim(hosts, () => (reachable ? { origin: GITEA, owner: "acme", name: "app" } : null));
  const service = new ForgeService({ hosts, projects: giteaProject(), settings: memoryForgeSettings(), now: () => now });
  assert.deepEqual(await service.claims(projectCaller, "A"), []);
  reachable = true;
  now += 10 * 60_000;
  const claims = await service.claims(projectCaller, "A");
  assert.deepEqual(claims.map((entry) => [entry.sourceId, entry.owner, entry.name]), [["gitea/forge", "acme", "app"]]);
});

// @covers forge-sources: Claim answers are kept only while they hold
test("a null claim is reused within the cache window and asked again after it (#1070)", async () => {
  let now = 0;
  let answer = null;
  const hosts = fakeHosts();
  scriptedClaim(hosts, () => answer);
  const service = new ForgeService({ hosts, projects: giteaProject(), settings: memoryForgeSettings(), now: () => now });
  assert.deepEqual(await service.claims(projectCaller, "A"), []);
  answer = { origin: GITEA, owner: "acme", name: "app" };
  now += 1_000;
  assert.deepEqual(await service.claims(projectCaller, "A"), [], "a fresh answer is reused");
  now += 60_000;
  assert.equal((await service.claims(projectCaller, "A"))[0]?.name, "app");
});

const flush = () => new Promise((resolve) => setImmediate(resolve));
const claimCalls = (hosts) => hosts.calls.filter(([kind, sourceId]) => kind === "claim" && sourceId === "gitea/forge").length;
const unreachable = () => {
  throw new Error("could not reach https://git.example.net");
};

// @covers forge-sources: Unanswered claims are asked again
// @covers forge-sources: A claim answered on retry is announced
test("a claim that failed while the forge was unreachable is asked again on its own, and clients are told when it answers (#1070)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let reachable = false;
  const hosts = fakeHosts();
  scriptedClaim(hosts, () => (reachable ? { origin: GITEA, owner: "acme", name: "app" } : unreachable()));
  const changes = [];
  const service = new ForgeService({ hosts, projects: giteaProject(), settings: memoryForgeSettings(), onChanged: (change) => changes.push(change) });
  assert.deepEqual(await service.claims(projectCaller, "A"), []);
  const accountCalls = () => hosts.calls.filter(([kind, sourceId]) => kind === "accounts" && sourceId === "gitea/forge").length;
  await service.list(unbound, home());
  const accountsBefore = accountCalls();
  reachable = true;
  t.mock.timers.tick(59_999);
  await flush();
  assert.equal(claimCalls(hosts), 1, "not before a minute");
  t.mock.timers.tick(1);
  await flush();
  assert.equal(claimCalls(hosts), 2);
  assert.deepEqual(changes, [{ reason: "projects", projectId: "A" }]);
  assert.equal((await service.claims(projectCaller, "A"))[0]?.name, "app");
  assert.equal(claimCalls(hosts), 2, "the answer is kept");
  await service.list(unbound, home());
  assert.equal(accountCalls(), accountsBefore + 1, "the source's accounts are asked again");
  service.dispose();
});

// @covers forge-sources: Unanswered claims are asked again
test("a claim that keeps failing is asked again after 1, 2, 4, 8, 10 and 10 minutes, then only when a client asks (#1070)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const hosts = fakeHosts();
  scriptedClaim(hosts, unreachable);
  const changes = [];
  const service = new ForgeService({ hosts, projects: giteaProject(), settings: memoryForgeSettings(), onChanged: (change) => changes.push(change) });
  await service.claims(projectCaller, "A");
  assert.deepEqual(await service.claims(projectCaller, "A"), []);
  assert.equal(claimCalls(hosts), 1, "while a retry waits, a client's ask does not wait on the forge");
  const before = [];
  for (const minutes of [1, 2, 4, 8, 10, 10]) {
    t.mock.timers.tick(minutes * 60_000 - 1);
    await flush();
    before.push(claimCalls(hosts));
    t.mock.timers.tick(1);
    await flush();
  }
  assert.deepEqual(before, [1, 2, 3, 4, 5, 6], "each ask lands at the end of its wait, never before");
  assert.equal(claimCalls(hosts), 7);
  t.mock.timers.tick(60 * 60_000);
  await flush();
  assert.equal(claimCalls(hosts), 7, "six asks, then no more");
  await service.claims(projectCaller, "A");
  assert.equal(claimCalls(hosts), 8, "once the asks are spent, a client's ask asks the source again");
  t.mock.timers.tick(60_000);
  await flush();
  assert.equal(claimCalls(hosts), 9, "and a failure starts the asks again");
  assert.deepEqual(changes, []);
  service.dispose();
});

// @covers forge-sources: Unanswered claims are asked again
test("a retried claim that answers nothing ends the asking and tells clients nothing (#1070)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let answer = unreachable;
  const hosts = fakeHosts();
  scriptedClaim(hosts, () => answer());
  const changes = [];
  const service = new ForgeService({ hosts, projects: giteaProject(), settings: memoryForgeSettings(), onChanged: (change) => changes.push(change) });
  await service.claims(projectCaller, "A");
  answer = () => null;
  t.mock.timers.tick(60_000);
  await flush();
  t.mock.timers.tick(60 * 60_000);
  await flush();
  assert.equal(claimCalls(hosts), 2);
  assert.deepEqual(changes, []);
  service.dispose();
});

// @covers forge-sources: Unanswered claims are asked again
test("closing the project stops the asking (#1070)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const hosts = fakeHosts();
  scriptedClaim(hosts, unreachable);
  const projects = giteaProject();
  const service = new ForgeService({ hosts, projects, settings: memoryForgeSettings() });
  await service.claims(projectCaller, "A");
  projects.list.length = 0;
  t.mock.timers.tick(60 * 60_000);
  await flush();
  assert.equal(claimCalls(hosts), 1);
  service.dispose();
});

// @covers forge-sources: Unanswered claims are asked again
test("disposing the service, or the source going away, stops the asking (#1070)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const end of ["dispose", "source"]) {
    const hosts = fakeHosts();
    scriptedClaim(hosts, unreachable);
    const service = new ForgeService({ hosts, projects: giteaProject(), settings: memoryForgeSettings() });
    await service.claims(projectCaller, "A");
    if (end === "dispose") service.dispose();
    else hosts.setEntries(hosts.forgeSourceContributions().filter((entry) => entry.extensionId !== "gitea"));
    t.mock.timers.tick(60 * 60_000);
    await flush();
    assert.equal(claimCalls(hosts), 1, end);
    service.dispose();
  }
});

// @covers forge-sources: Unanswered claims are asked again
test("closing the project clears its pending retry at once (#1070)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const hosts = fakeHosts();
  scriptedClaim(hosts, unreachable);
  const projects = giteaProject();
  const service = new ForgeService({ hosts, projects, settings: memoryForgeSettings() });
  await service.claims(projectCaller, "A");
  projects.list.length = 0;
  projects.changed("A");
  // The retry is gone, not merely skipped when it fires: reopening asks at once.
  projects.list.push(project("A", [{ name: "origin", url: `${GITEA}/acme/app.git` }]));
  await service.claims(projectCaller, "A");
  assert.equal(claimCalls(hosts), 2);
  service.dispose();
});

// @covers forge-sources: Unanswered claims are asked again
// @covers forge-sources: A claim answered on retry is announced
test("two open projects with the same remote are both told when its claim answers, and one closing keeps the asking (#1070)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let reachable = false;
  const hosts = fakeHosts();
  scriptedClaim(hosts, () => (reachable ? { origin: GITEA, owner: "acme", name: "app" } : unreachable()));
  const remotes = [{ name: "origin", url: `${GITEA}/acme/app.git` }];
  const projects = fakeProjects([project("A", remotes), project("B", remotes), project("C", remotes)]);
  const changes = [];
  const service = new ForgeService({ hosts, projects, settings: memoryForgeSettings(), onChanged: (change) => changes.push(change) });
  await service.claims(projectCaller, "A");
  projects.list.splice(2, 1);
  projects.changed("C");
  changes.length = 0;
  reachable = true;
  t.mock.timers.tick(60_000);
  await flush();
  assert.deepEqual(changes, [{ reason: "projects", projectId: "A" }, { reason: "projects", projectId: "B" }]);
  service.dispose();
});

// @covers forge-sources: Claim answers are kept only while they hold
test("a repository claim is kept past the cache window (#1070)", async () => {
  let now = 0;
  const hosts = fakeHosts();
  scriptedClaim(hosts, () => ({ origin: GITEA, owner: "acme", name: "app" }));
  const service = new ForgeService({ hosts, projects: giteaProject(), settings: memoryForgeSettings(), now: () => now });
  await service.claims(projectCaller, "A");
  now += 60 * 60_000;
  assert.equal((await service.claims(projectCaller, "A"))[0]?.name, "app");
  assert.equal(claimCalls(hosts), 1);
});

// @covers forge-sources: Forge accounts
test("adding an origin whose claims fail says it could not be reached and stores nothing (#1070)", async () => {
  const hosts = fakeHosts();
  scriptedClaim(hosts, unreachable);
  const stored = [];
  const credentials = { hasToken: () => false, storeToken: async (...args) => stored.push(args), removeToken: async () => {} };
  const service = new ForgeService({ hosts, projects: fakeProjects(), settings: memoryForgeSettings(), credentials });
  await assert.rejects(
    service.addAccount({ scope: "admin" }, "gitea", GITEA, "token"),
    (error) => error.code === "unavailable" && /could not reach git\.example\.net/.test(error.message),
  );
  assert.deepEqual(stored, []);
});

// @covers forge-sources: Forge accounts
test("a source whose accounts cannot be listed is named failed, not reported as no account (#1469)", async () => {
  const hosts = fakeHosts({ accounts: {} });
  hosts.forgeSourceAccounts = async (sourceId) => {
    if (sourceId === "gitea/forge") throw new Error("the extension did not answer");
    return [];
  };
  const service = new ForgeService({ hosts, projects: fakeProjects() });
  const result = await service.list(unbound, home());
  assert.equal(result.noAccounts, false);
  assert.deepEqual(result.sources.map((source) => [source.sourceId, source.state]), [["gitea/forge", "failed"]]);
});
