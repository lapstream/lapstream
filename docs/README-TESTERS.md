Lapstream - Tester Guide (Windows)
=======================================

To install Lapstream and get it running, follow the user guide's tutorial (under Guide in the
app, or guide/tutorial/ in the repository): it goes from the installer to a raced heat on the
demo with no timing hardware, then an event of your own. Use the demo, or an event made for
testing, as every race is saved to the event like a real one.

What to test
------------
- The Dashboard loads without errors.
- Signing in at each level shows only that level's pages, and signing out works: the admin
  sees every page, a head judge Judging and the Judge Panel, a judge the Judge Panel. The
  admin sets the judges' passwords from Passwords, in the account menu at the right of the
  top bar. Overlays need no sign-in.
- The admin password works on the computer that runs Lapstream and is refused
  on any other device, until "Let an admin sign in from other devices" is ticked in Passwords.
- Each source on the Timing page starts and stops: race control on the virtual LapRF or a
  LapRF 8-Way, race frames from a file or a URL, a replay of a recorded event (NDJSON), and
  the mock race. Race control and the mock race need a format, as they race the running order.
- Overlays render and update (Leaderboard, Timing Tower, Pace Cards, Pilot Grid).
- The Roster's Aliases tab shows unmatched aliases for review (race-frame sources only; the
  mock races real pilot records, so it never produces aliases). Each can be assigned to a
  pilot or deleted, and one goes by itself when a pilot is saved with that nickname.

Troubleshooting
---------------
- If the Dashboard does not open, ports 3000 or 3001 may be in use.
- Windows Firewall may prompt on first run; allow access for local network use.
- If a race frame or replay file is not found, re-check the path.
- If you install a new build and see startup errors, uninstall the old app first:
  1) Windows Settings > Apps > uninstall "Lapstream".
  2) When it asks whether to delete the app's data, choose Yes. This deletes your database,
     settings, headshots and logos, so choose No if you want to keep them.
  3) Delete `C:\Users\<you>\AppData\Local\Programs\lapstream-electron` if it is still there.

Feedback to send
----------------
- What you were doing when a problem happened.
- Screenshots, if possible.
- Any error text shown in the app or browser console.
