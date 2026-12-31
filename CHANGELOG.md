# Release notes

## 0.3.0 (unreleased)

To upgrade, add `issues: write` to the permissions of your workflow. Scheduled
runs now cover issues, and fail without it when they have to act on one. To
check issues as soon as they are opened, add the `issues` trigger as well.

- Issues are now checked like pull requests.

- Issues and pull requests whose description has fewer ticked checkboxes than
  your template now get a comment that asks for them, and are closed if that is
  still the case 24 hours later. Set `require-checkboxes: false` to disable
  this.

- Authors who were active in `trusted-orgs` before 2026 are no longer checked.
  Use the new `trusted-before` input to change the date, or set it to `''` to
  check them again.

- Added a `trusted-users-url` input, to share a list of trusted users among
  repositories.

- Pull requests closed unmerged in `trusted-orgs` now only count against their
  author if labeled `spam`, `unattended` or the configured `label`.

- Removed the comment style and branch name signals, which were rarely the only
  reason to close a pull request.

- Authors can no longer prevent their pull requests from being closed by
  closing and reopening them.

- Runs whose workflow lacks a permission now fail right away with an error that
  lists the permissions needed.

- Added Actions policies that you can import to allow `pull_request_target`,
  which GitHub blocks by default in public repositories since December 2026.
  See the README.

## 0.2.0 (2026-10-06)

Added a `trusted-users` input to never score pull requests from specific
authors, e.g. members of `trusted-orgs` whose membership is private.

## 0.1.0 (2026-10-03)

Initial release.
