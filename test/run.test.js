const assert = require('node:assert/strict');
const { test } = require('node:test');
const run = require('../index.js');

const HOUR = 3600000;
const ago = (hours) => new Date(Date.now() - hours * HOUR).toISOString();
const base64 = (text) => ({
  encoding: 'base64',
  content: Buffer.from(text).toString('base64'),
});
const notFound = () => {
  throw Object.assign(new Error('Not Found'), { status: 404 });
};
const TEMPLATE = '- [ ] One\n- [ ] Two\n';
const REQUEST = '<!-- close-unattended: checkboxes -->\n…';
const request = (hours) => ({
  event: 'commented',
  user: { login: 'github-actions[bot]', type: 'Bot' },
  body: REQUEST,
  created_at: ago(hours),
});
const item = (number, overrides = {}) => ({
  number,
  user: { login: 'author', type: 'User' },
  author_association: 'NONE',
  state: 'open',
  created_at: ago(1),
  body: '',
  ...overrides,
});
const closedElsewhere = {
  repository_url: 'https://api.github.com/repos/a/b',
  html_url: 'https://github.com/a/b/pull/1',
  state: 'closed',
  created_at: ago(24),
  pull_request: { merged_at: null },
};

// Runs the action against a fake repository, o/r, and returns what it wrote.
async function guard({
  payload = {},
  prs = [],
  issues = [],
  others = {},
  timelines = {},
  requested = [],
  // Files of the default branch by commit.
  files = { main: {} },
  updates = [],
  authored = [],
  // Issues in trusted organizations found when looking for earlier activity.
  earlier = [],
  options = {},
  failure,
}) {
  const writes = [];
  const write =
    (name) =>
    async ({ issue_number, pull_number, body, labels }) => {
      if (failure) throw failure;
      writes.push([
        name,
        issue_number ?? pull_number,
        ...(body ? [body] : []),
        ...(labels ?? []),
      ]);
      return {};
    };
  const list = (data) => async (params) => ({
    data: typeof data === 'function' ? data(params) : data,
  });
  const blobs = Object.values(files).flatMap(Object.values);
  const summary = {
    addHeading: () => summary,
    addList: () => summary,
    addRaw: () => summary,
    write: async () => {},
  };
  const logs = [];
  const github = {
    paginate: async (method, params, map = ({ data }) => data) =>
      map(await method(params), () => {}),
    rest: {
      activity: { listPublicEventsForUser: list([]) },
      git: {
        getTree: async ({ tree_sha }) => ({
          data: {
            tree: Object.entries(files[tree_sha] ?? notFound()).map(
              ([path, text]) => ({
                type: 'blob',
                path,
                sha: blobs.indexOf(text),
              }),
            ),
          },
        }),
        getBlob: async ({ file_sha }) => ({ data: base64(blobs[file_sha]) }),
      },
      issues: {
        addLabels: write('label'),
        createComment: write('comment'),
        createLabel: async () => {},
        get: async ({ issue_number }) => ({ data: others[issue_number] }),
        listCommentsForRepo: list(
          requested.map((number) => ({
            ...request(0),
            issue_url: `https://api.github.com/repos/o/r/issues/${number}`,
          })),
        ),
        listEventsForTimeline: list(
          ({ owner, repo, issue_number }) =>
            timelines[
              owner === 'o' ? issue_number : `${owner}/${repo}#${issue_number}`
            ] ?? [],
        ),
        listForRepo: list([
          ...issues,
          ...prs.map((pr) => ({ ...pr, pull_request: {} })),
        ]),
        update: write('close issue'),
      },
      orgs: { checkPublicMembershipForUser: async () => notFound() },
      pulls: { list: list(prs), update: write('close PR') },
      repos: {
        get: async () => ({ data: { default_branch: 'main' } }),
        listActivities: list(updates),
      },
      search: {
        issuesAndPullRequests: async ({ q }) => {
          const items = q.includes('commenter:')
            ? q.includes('type:issue')
              ? earlier
              : []
            : q.includes('is:merged')
              ? []
              : authored;
          return { data: { items, total_count: items.length } };
        },
      },
    },
  };
  await run(
    {
      github,
      context: {
        repo: { owner: 'o', repo: 'r' },
        serverUrl: 'https://github.com',
        payload,
      },
      core: {
        info: (message) => logs.push(message),
        warning: (message) => logs.push(message),
        summary,
      },
    },
    { trustedOrgs: ['t'], trustedUsers: [], label: 'unattended', ...options },
  );
  return { writes, logs: logs.join('\n') };
}

const names = ({ writes }) => writes.map(([name, number]) => [name, number]);
const withTemplate = {
  main: {
    '.github/pull_request_template.md': TEMPLATE,
    '.github/ISSUE_TEMPLATE/bug.md': TEMPLATE,
  },
};

test('issues are closed for the activity of their author', async () => {
  for (const setup of [
    { payload: { issue: item(1) } },
    { issues: [item(1)] },
  ]) {
    const { writes } = await guard({ ...setup, authored: [closedElsewhere] });
    assert.deepEqual(writes, [
      ['label', 1, 'unattended'],
      ['close issue', 1],
    ]);
  }
});

test('missing permissions fail without retrying', async () => {
  const failure = Object.assign(
    new Error('Resource not accessible by integration'),
    { status: 403 },
  );
  await assert.rejects(
    guard({ issues: [item(1)], files: withTemplate, failure }),
    /issues: write/,
  );
});

test('exempt authors and attended issues are left alone', async () => {
  const setup = { authored: [closedElsewhere], files: withTemplate };
  for (const overrides of [
    { author_association: 'MEMBER' },
    { author_association: 'COLLABORATOR' },
    { user: { login: 'app[bot]', type: 'Bot' } },
    { user: { login: 'Friend', type: 'User' } },
  ]) {
    const { writes } = await guard({
      ...setup,
      issues: [item(1, overrides)],
      options: { trustedUsers: ['friend'] },
    });
    assert.deepEqual(writes, []);
  }
  for (const event of [
    { event: 'reopened', actor: { login: 'maintainer' } },
    { event: 'commented', user: { login: 'maintainer', type: 'User' } },
  ]) {
    const { writes } = await guard({
      ...setup,
      issues: [item(1)],
      timelines: { 1: [event] },
    });
    assert.deepEqual(writes, []);
  }
});

test('authors cannot exempt themselves by reopening', async () => {
  const result = await guard({
    issues: [item(1)],
    timelines: { 1: [{ event: 'reopened', actor: { login: 'author' } }] },
    authored: [closedElsewhere],
  });
  assert.deepEqual(names(result), [
    ['label', 1],
    ['close issue', 1],
  ]);
});

test('missing checkboxes are asked for once', async () => {
  for (const [payload, noun] of [
    [{ issue: item(1, { body: '- [x] One' }) }, 'issue'],
    [{ pull_request: item(1, { body: '- [x] One' }) }, 'pull request'],
  ]) {
    const { writes } = await guard({ payload, files: withTemplate });
    assert.equal(writes.length, 1);
    const [name, , body] = writes[0];
    assert.equal(name, 'comment');
    assert.match(body, /has 2 checkbox\(es\)/);
    assert.match(body, new RegExp(`this ${noun} has 1 ticked`));
    assert.match(body, /- \[ \] One\n- \[ \] Two\n/);
    assert.match(body, /AI agents:\*\* ask your user/);
    const again = await guard({
      payload,
      files: withTemplate,
      timelines: { 1: [request(48)] },
    });
    assert.deepEqual(again.writes, []);
  }
});

test('reworded checkboxes count', async () => {
  const body = 'Text\n- [x] First\n- [X] Second';
  const result = await guard({
    issues: [item(1, { body })],
    files: withTemplate,
  });
  assert.deepEqual(result.writes, []);
});

test('unticked checkboxes close after the grace period', async () => {
  const setup = {
    prs: [item(1)],
    issues: [item(2)],
    files: withTemplate,
  };
  const timelines = (hours) => ({ 1: [request(hours)], 2: [request(hours)] });
  assert.deepEqual(
    names(await guard({ ...setup, timelines: timelines(23) })),
    [],
  );
  assert.deepEqual(names(await guard({ ...setup, timelines: timelines(25) })), [
    ['close PR', 1],
    ['close issue', 2],
  ]);
});

test('only requests by the workflow start the grace period', async () => {
  const forged = { ...request(25), user: { login: 'author', type: 'User' } };
  const result = await guard({
    issues: [item(1)],
    files: withTemplate,
    timelines: { 1: [forged] },
  });
  assert.deepEqual(names(result), [['comment', 1]]);
});

test('requests are followed up after the recheck window', async () => {
  const old = { created_at: ago(96) };
  const result = await guard({
    requested: [1, 2, 3, 4],
    others: {
      1: item(1, old),
      2: item(2, { ...old, pull_request: {} }),
      3: item(3, { ...old, state: 'closed' }),
      4: item(4, { ...old, body: '- [x] a\n- [x] b' }),
    },
    timelines: { 1: [request(25)], 2: [request(25)] },
    files: withTemplate,
    // Activity is not scored again after the recheck window.
    authored: [closedElsewhere],
  });
  assert.deepEqual(names(result), [
    ['close issue', 1],
    ['close PR', 2],
  ]);
});

test('the template is the one live at creation', async () => {
  const updates = [
    { timestamp: ago(1), before: 'b', after: 'c' },
    { timestamp: ago(10), before: 'a', after: 'b' },
  ];
  const files = { main: {}, b: withTemplate.main, a: {} };
  const asked = async (hours) =>
    names(
      await guard({
        issues: [item(1, { created_at: ago(hours) })],
        files,
        updates,
      }),
    ).length > 0;
  assert.equal(await asked(20), false);
  assert.equal(await asked(5), true);
  assert.equal(await asked(0.5), false);
});

test('the template with the fewest checkboxes applies', async () => {
  const issues = [item(1, { body: '- [x] One' })];
  const asked = async (templates) =>
    names(await guard({ issues, files: { main: templates } })).length > 0;
  const two = { '.github/ISSUE_TEMPLATE/a.md': TEMPLATE };
  assert.equal(await asked(two), true);
  assert.equal(
    await asked({ ...two, '.github/ISSUE_TEMPLATE/b.md': '- [ ] One' }),
    false,
  );
  assert.equal(
    await asked({ ...two, '.github/ISSUE_TEMPLATE/config.yml': 'a: b' }),
    true,
  );
  assert.equal(
    await asked({ '.github/pull_request_template.md': TEMPLATE }),
    false,
  );
});

test('earlier activity in trusted organizations exempts', async () => {
  const thread = (login) => ({
    number: 7,
    user: { login },
    repository_url: 'https://api.github.com/repos/t/x',
  });
  const comment = (login, created_at) => ({
    't/x#7': [
      { event: 'commented', user: { login, type: 'User' }, created_at },
    ],
  });
  const closes = async (setup, trustedBefore = '2026-01-01') =>
    (
      await guard({
        issues: [item(1)],
        authored: [closedElsewhere],
        options: { trustedBefore },
        ...setup,
      })
    ).writes.length > 0;
  assert.equal(await closes({ earlier: [thread('Author')] }), false);
  assert.equal(await closes({ earlier: [thread('Author')] }, ''), true);
  const earlier = [thread('other')];
  for (const [timelines, expected] of [
    [comment('author', '2025-12-31T23:59:59Z'), false],
    [comment('author', '2026-01-01T00:00:00Z'), true],
    [comment('other', '2025-01-01T00:00:00Z'), true],
  ]) {
    assert.equal(await closes({ earlier, timelines }), expected);
  }
});

test('invalid dates are rejected', async () => {
  for (const trustedBefore of ['2026', '2026-02-30', '01/01/2026', 'x']) {
    await assert.rejects(
      guard({ options: { trustedBefore } }),
      /trusted-before/,
    );
  }
});

const serve = (mock, status, text) =>
  mock.method(globalThis, 'fetch', async () => new Response(text, { status }));

test('trusted users can come from a URL', async ({ mock }) => {
  const fetched = serve(mock, 200, '# Team\nAuthor\n');
  const trustedUsersUrl = 'https://example.com/users.txt';
  const { writes, logs } = await guard({
    issues: [item(1)],
    authored: [closedElsewhere],
    options: { trustedUsersUrl },
  });
  assert.equal(fetched.mock.calls[0].arguments[0], trustedUsersUrl);
  assert.deepEqual(writes, []);
  assert.match(logs, /trusted user/);
});

test('nothing is read if trusted users cannot be', async ({ mock }) => {
  for (const [trustedUsersUrl, status, text, error] of [
    ['https://example.com/a', 404, 'missing', /responded with 404/],
    ['https://example.com/a', 200, '<!DOCTYPE html>', /not a username/],
    ['http://example.com/a', 200, 'author', /https:/],
  ]) {
    serve(mock, status, text);
    let listed = false;
    await assert.rejects(
      guard({
        updates: () => {
          listed = true;
          return [];
        },
        issues: [item(1)],
        options: { trustedUsersUrl },
      }),
      error,
    );
    assert.equal(listed, false);
  }
});

test('the checkbox check can be disabled', async () => {
  const result = await guard({
    issues: [item(1)],
    requested: [2],
    others: { 2: item(2, { created_at: ago(96) }) },
    timelines: { 1: [request(25)], 2: [request(25)] },
    files: withTemplate,
    options: { requireCheckboxes: false },
  });
  assert.deepEqual(result.writes, []);
});
