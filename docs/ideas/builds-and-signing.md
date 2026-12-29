# Automatic checks, builds and Windows signing

Two ideas that belong together: having GitHub test and build Lapstream, and signing the Windows installer so that
Windows can say who it came from. Free signing for open-source projects needs an automatic build, so the
builds come first.

**Nothing here is decided or built.** The only automatic check now is that a pull request's commits are signed off
(`.github/workflows/dco.yml`), and releases are built by hand on the maintainer's computer, once on Windows and once on Linux.

## GitHub Actions

GitHub Actions runs commands on a fresh, temporary computer when something happens in the repository. A
**workflow** is a file in `.github/workflows/` that says when to run and what to do. The computer is a **runner**, with
Windows, Linux or macOS on it, and is wiped afterwards. The standard ones are
[free for public repositories](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

### First: check each pull request

Run lint and the unit tests on each pull request, on Windows and on Linux.

- **It can't affect a release,** so it is the safe one to start with.
- **Linux comes almost free,** and would show what fails there before anyone tries the app on it.
- **The browser tests stay out at first.** They take longer, and the overlays' golden images compare pixels, which can
  differ from one computer to another.

### Then: build each release

Pushing a version tag would build the installer, run `npm run test:packaged` on it, and put it in a **draft** release.

- **A person still publishes it.** Nobody else sees a draft, so it can be downloaded and tried first.
- **Each system's package is built on its own runner,** so the Windows installer and the Linux AppImage join the same draft.
- **Anyone can see what a release was built from,** which a build on somebody's own computer can't show.

It doesn't replace trying a release by hand: a runner has no OBS, no timer and nobody watching the screen.

### Keeping it safe

A workflow can be allowed to change the repository or use its secrets, so:

- each gets only the access it needs: reading the code is enough to test it, and only the release build can write;
- a pull request's code never runs with a secret or with write access;
- other people's actions are kept few, and pinned to an exact commit.

## Signing the Windows installer

The installer isn't signed, so Windows SmartScreen warns about an unknown publisher and people have to click
**More info**, then **Run anyway**.

**Signing doesn't stop the warning straight away.** It puts a checked publisher's name on the installer, and SmartScreen
comes to trust that name as people download releases signed with it. The dearer EV certificates used to skip the wait, and
[no longer do](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options).

| Option | Cost | Publisher shown | The catch |
|---|---|---|---|
| [SignPath Foundation](https://signpath.org/terms.html) | Free | SignPath Foundation | They choose which projects to accept |
| Certum's open-source certificate | About €49 | The developer's own name | An identity check; for individuals only |
| An ordinary (OV) certificate | $150 to $300 a year | The person or company | The key has to be on a hardware token or in a cloud service |
| Azure Artifact Signing | About $10 a month | The person or company | Individuals only in the US and Canada; organisations there, in the EU and in the UK |
| Microsoft Store, as an MSIX package | Free | The Store account's name | No warning at all, but a second kind of package to build and test |

Prices and rules change, so check them before choosing. Certum's price is from
[a comparison](https://dawloom.com/blog/code-signing-certificate-cost/), not from Certum.

**SignPath looks the best fit,** being free and tied to no one person, with Certum if they say no. It is probably too early to
apply, as they look for a project that is already known.

What SignPath asks for:

- **An automatic build from the public repository,** as above.
- **A person's approval** for each release that is signed.
- **A code signing policy** on the project's home page: who the authors, reviewers and approvers are, and what the app
  sends to other computers.
- **An open-source licence on every part.**

## Open questions

- Can one person be SignPath's author, reviewer and approver? Their terms don't say.
- Does the user guide's licence, CC BY 4.0, count as open source to SignPath? The guide ships inside the app.
- Would the app work as an MSIX package? It runs a server that other devices on the network reach, and keeps its data
  outside the install folder.
- Which browser tests, if any, are worth running on each pull request?
