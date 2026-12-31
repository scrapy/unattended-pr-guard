# unattended-pr-guard

A GitHub action that closes issues and pull requests whose author’s public
activity suggests that an LLM is opening them unattended, or whose description
ignores the checkboxes of your template. It records the evidence in the
workflow run summary.

To overrule a decision, reopen the issue or pull request, and remove the
`unattended` label if it has it. Anything that a maintainer has reopened,
commented on or reviewed is never closed afterwards.

## Usage

```yaml
name: Close unattended issues and PRs
on:  # zizmor: ignore[dangerous-triggers]
  pull_request_target:
    types: [opened]
  issues:
    types: [opened]
  schedule:
    - cron: '23 * * * *'
  workflow_dispatch:
permissions:
  contents: read
  issues: write
  pull-requests: write
jobs:
  unattended-pr-guard:
    runs-on: ubuntu-latest
    steps:
      - uses: scrapy/unattended-pr-guard@2ea7eff575dd0912d03cf3e3ae7acf65052c6445 # 0.2.0
        with:
          trusted-orgs: scrapy,scrapy-plugins,scrapinghub,zytedata
```

Save it as `.github/workflows/close-unattended.yml`, the path that the
policies below expect. All 3 permissions are needed: without `issues: write`,
runs fail when they have to act on an issue.

Scheduled runs check issues and pull requests opened within the last 3 days
again, since the evidence builds up over time, and close those whose checkboxes
remain unticked.

Inputs:

- `trusted-orgs` (default: the owner of the repository): comma-separated
  organizations whose public members, and authors with 10 or more pull
  requests merged into them, are never checked.
- `trusted-before` (default: `2026-01-01`): authors who opened, commented on or
  reviewed an issue or pull request in `trusted-orgs` before this date are
  never checked. Set it to `''` to disable this.
- `trusted-users` (default: none): comma-separated GitHub usernames that are
  never checked, e.g. members of `trusted-orgs` whose membership is private.
- `trusted-users-url` (default: none): public `https://` URL of a text file
  with more of those usernames, to share them among repositories. It must have
  a username per line, and `#` starts a comment. If it cannot be read, the run
  fails without closing anything.
- `require-checkboxes` (default: `true`): whether to close issues and pull
  requests that do not have the [checkboxes of their
  template](#checkboxes-of-the-template) ticked.
- `label` (default: `unattended`): label added to what is closed because of the
  activity of its author. It is created if needed.

Members, owners and collaborators of the repository, and bots, are never
checked either.

## Allowing `pull_request_target`

GitHub [blocks `pull_request_target` by default][blocked] in public
repositories. It is safe here: the action only reads metadata and descriptions
through the API, it never checks out or runs pull request code. There are 2
ways around the block:

- Remove `pull_request_target` from the workflow. This needs no setup, but pull
  requests are only checked on scheduled runs, i.e. hourly in the example
  above. Mind that GitHub disables scheduled workflows in public repositories
  after 60 days without repository activity.
- Add an Actions policy that allows it for this workflow only. Import
  [`policies/organization.json`](policies/organization.json) in the settings of
  your organization, to cover all its repositories, or
  [`policies/repository.json`](policies/repository.json) in those of a single
  repository, under *Actions* > *Policies*. You can also use the
  [GitHub CLI](https://cli.github.com/) from a clone of this repository:

  ```
  gh api orgs/ORGANIZATION/actions/policies --input policies/organization.json
  gh api repos/OWNER/REPOSITORY/actions/policies --input policies/repository.json
  ```

[blocked]: https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2/

## How it decides

### Activity of the author

Any of these signals is enough to close. Each one abstains when the data it
needs is unavailable, so a missing signal never counts against an author.

- Rejection burst: pull requests of theirs closed unmerged elsewhere within the
  last 30 days. Absolute volume separates spraying from ordinary contribution
  far better than a merge ratio, which rewards merges into trivial
  repositories. In `trusted-orgs`, only pull requests labeled `spam`,
  `unattended` or the configured `label` count.
- Spray breadth: pull requests opened against more than 2 repositories they
  do not own in a single week. It catches an agent on its first day, and it
  comes from the event feed, so it also covers authors that search refuses to
  return.

Deliberately not used:

- Account age, fork age, follower count, total pull request count and
  cross-repository merge ratio. All of them were measured against hand-labeled
  pull requests and either failed to separate or, in the case of the merge
  ratio, inverted on held-out data.
- Comment style and agent prefixes in branch names. Out of 134 closed pull
  requests, they were the only signal in 3, and writing with AI is not a reason
  to close.

### Checkboxes of the template

The description must have at least as many ticked checkboxes as your issue or
pull request template. Their text is not compared, so authors may reword them.

If there are fewer, the action posts a comment that lists the checkboxes of the
template. If there still are fewer 24 hours later, the next scheduled run
closes the issue or pull request.

- The template is the one in the default branch when the issue or pull request
  was opened, so adding checkboxes does not affect earlier ones.
- With several templates, the one with the fewest checkboxes counts. If it has
  none, nothing is checked.
- In issue forms, only checkboxes with `required: true` count.
- Blank issues are checked as well. If your templates have checkboxes, set
  `blank_issues_enabled: false` in `.github/ISSUE_TEMPLATE/config.yml` so that
  nobody is offered one.
- Templates inherited from the `.github` repository of your organization are
  ignored.

## Development

```
node --test
pre-commit run --all-files
```

`test/fixtures/` holds snapshots of the public activity of real authors, with
their login replaced by `author`, sorted by whether their pull requests were
opened unattended.

To release, merge the release notes into `CHANGELOG.md` first, under a
`## X.Y.Z (unreleased)` heading. Then run `bump-my-version bump minor` (or
`major`, or `patch`), which commits the version bump, tags it, and commits the
README example pinned to that tag. Push `main` and the tag.
