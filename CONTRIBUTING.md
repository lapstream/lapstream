# Contributing

A fuller guide to setting up, running the tests and the project's conventions is still to come.
Until then, `AGENTS.md` holds the conventions and how to run the tests.

## Signing off your commits

Every commit in a pull request must be signed off under the
[Developer Certificate of Origin](https://developercertificate.org/) (DCO). Signing off says you
wrote the change, or otherwise have the right to submit it, under the project's licence (see
`NOTICE.md`). You keep the copyright on your changes; nobody is asked to sign an agreement.

To sign off, commit with `-s`:

```
git commit -s -m "What the change does"
```

which adds a line with your name and email to the end of the message:

```
Signed-off-by: Your Name <you@example.com>
```

A check on each pull request looks for that line on every commit, with the same email as the
commit's author. To sign off commits you have already made, `git rebase --signoff master` and push
again.
