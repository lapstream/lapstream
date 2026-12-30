# Security

## Reporting a problem

Please report a security problem privately, not in a public issue:
[**report it here**](https://github.com/lapstream/lapstream/security/advisories/new). You need a
GitHub account, and only you and the maintainer can see the report.

It helps to say:

- which version of Lapstream you have, and whether it runs on Windows or Linux
- what someone could do with the problem, and where they would have to be: on the same network, or
  signed in as a judge, for example
- the steps to make it happen

Please test on your own copy, never at someone else's event, and leave out real pilots' details.

Lapstream is a small project and can't promise a reply by a set time, or pay for reports. Once a
fix is released, the report can be published, with credit to you if you'd like it.

## Which versions get fixes

Only the [latest release](https://github.com/lapstream/lapstream/releases/latest). Lapstream is in
beta, and fixes go into the next version rather than back into older ones.

## What is already known

Lapstream is made to run on an event's own network, not to be reached from the internet. These are
deliberate, so they need no report, though a way to do more than they describe does:

- **The overlays, and the live feed they read, are open** to anyone on the network, pilots' names
  included. OBS never signs in.
- **There is no HTTPS,** so passwords cross the network unencrypted.

[Your network and passwords](guide/event/network.md) suggests ways to keep other people off the
race's network. The reasons for both are in [`docs/design/logins.md`](docs/design/logins.md).
