// The ways another timing system's races reach Lapstream, each a source in the settings
// (`source`, server/services/settings.js): its name, a few words (`tag`), a line on what it is, how
// the Timing page's heading says its races arrive (`arrive`), and its icon's path. `later` marks
// one not offered yet. In the order the page offers them.
export const ARRIVALS = [
  {
    source: "race-frame-url",
    name: "Race frames from a URL",
    about: "Its race frames, read from a web address it serves, as often as you set.",
    arrive: "race frames from a URL",
    icon: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18",
  },
  {
    source: "race-frame-file",
    name: "Race frames from a file",
    about: "Its race frames, read from a file it writes on this computer or a shared folder.",
    arrive: "race frames from a file",
    icon: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4",
  },
  {
    source: "race-frame-replay",
    name: "Replay a recorded event",
    tag: "NDJSON",
    about: "An event recorded earlier, played back as if live: for rehearsing overlays and testing.",
    arrive: "a replay of a recorded event",
    icon: "M3 12a9 9 0 1 0 3-6.7M3 4v5h5M10 9l5 3-5 3z",
  },
  {
    source: "mock",
    name: "Mock race",
    tag: "Demo data",
    about: "Made-up races for the active session's running order, for trying the overlays with nothing connected.",
    arrive: "the mock race",
    icon: "M12 3l2.4 5 5.6.8-4 3.9.9 5.5L12 15.6 7.1 18.2l.9-5.5-4-3.9 5.6-.8z",
  },
  {
    source: "rotorhazard",
    name: "RotorHazard",
    about: "Reading the races RotorHazard runs, from its own server.",
    arrive: "RotorHazard",
    icon: "M4 20h16M6 20V10M10 20V7M14 20V9M18 20V5",
    later: true,
  },
];
