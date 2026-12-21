// The types of timer race control can run on, or will: the name of each, by its `type` in the
// settings (`raceControlTimers`, server/services/settings.js), a few words on it and a line on
// what it is, for the timer picker, and its drawing (frontend/public/assets/timers/, drawn for
// Lapstream). `later` marks one not offered yet (docs/design/timing-page.md, 13). In the picker's
// order.
export const TIMER_TYPES = {
  laprf: {
    name: "LapRF 8-Way",
    tag: "Eight receivers",
    about: "On your network, found by its address. Each timer slot is tuned and set from here.",
    art: "/assets/timers/laprf.svg",
  },
  fpvgate: {
    name: "FPVGate",
    tag: "Up to eight pilots",
    about: "An open timer you build from two small boards.",
    art: "/assets/timers/fpvgate.svg",
    later: true,
  },
  virtual: {
    name: "Virtual LapRF",
    tag: "No hardware",
    about: "Plays laps for the pilots in each race, so you can try race control with nothing plugged in.",
    art: "/assets/timers/virtual-laprf.svg",
  },
  rotorhazard: {
    name: "RotorHazard's receivers",
    tag: "One per channel",
    about: "Its nodes under Lapstream's race control, through a plugin on the timer.",
    art: "/assets/timers/rotorhazard.svg",
    later: true,
  },
};
