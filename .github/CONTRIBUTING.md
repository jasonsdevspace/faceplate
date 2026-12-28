# Contributing

Faceplate is a portfolio project, and it is held to the checks below whoever opens a pull request.
Everyone taking part follows the [code of
conduct](https://github.com/jasonsdevspace/.github/blob/main/CODE_OF_CONDUCT.md).

## Setting up and running the checks

[Dev setup](../README.md#dev-setup) in the README says how to install and what each check covers.
Before a pull request, run the checks, which CI runs too:

```bash
npm run verify
```

## The workflows

- **CI** runs `npm run verify`'s checks in its "Lint, test and build" job, on every pull request and
  on every push to main. Its "Browser tests" job runs `npm run e2e`, and its "Lighthouse audits" job
  `npm run lighthouse`. Its "Real values" job reads the list of the test devices' real values from a
  repository secret, and installs nothing before it runs the check. GitHub hands no secret to a pull
  request from a fork, so that job fails on one.
- **Pull request message** holds a pull request's title and body to the commit message check, when a
  pull request opens, each time its title or body changes, and on each push.

Every job of both is required before a pull request can merge.

## Writing

Every file is held to one style, which the prose check enforces: no em dashes, no semicolons joining
clauses, American spelling, no issue numbers in comments, and no notes about the process, such as a
list of what is left to do, in anything a reader sees. A commit message says what changed and why in
plain sentences, with no em dash or semicolon, and names the work rather than whatever tool wrote
it, which the prose check's `check-commit-message` command enforces. `npm run prepare` sets that
check up as a hook on each commit, beside one that lints and formats the staged files, and the Pull
request message workflow runs it on a pull request's title and body.

## Issues

Issues follow the repository's templates, for a piece of work, a parent issue that holds several,
and a bug. Each piece of work says what is wrong or missing, what is already settled, and criteria a
test or a look can check. A bug says what happens, what should happen, how to see it and where.

## Pull requests

A pull request follows the template. Pull requests are squashed, so the title becomes the commit on
main, and the title and the body both pass the commit message check. The body opens with "Closes
#N", or "Part of #N" when the issue has more to do, then says what changed and why, with no counts,
no checklist and no notes to the reviewer. "Closes" is repeated before each issue a pull request
finishes, since GitHub reads only the first otherwise. Every check in CI passes before a pull
request is merged.

## Security

Report a security issue privately, as the [security policy](SECURITY.md) says, not in a public
issue.
