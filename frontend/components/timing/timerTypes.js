// The types of timer race control can run on, or will: the name of each, by its `type` in the
// settings (`raceControlTimers`, server/services/settings.js), a few words on it and a line on
// what it is, for the timer picker, and its drawing (frontend/public/assets/timers/, drawn for
// Lapstream). `later` marks one not offered yet (docs/design/timing-page.md, 13), unless
// `choosable`: one that can be chosen while it says "Coming later", as its tests with a drone are
// still to run. In the picker's order. `address` is for a timer found by its address (14): what
// its address step and its address field say, and the address the step starts with.
export const TIMER_TYPES = {
  laprf: {
    name: "LapRF 8-Way",
    tag: "Eight receivers",
    about: "On your network, found by its address. Each timer slot is tuned and set from here.",
    art: "/assets/timers/laprf.svg",
    address: {
      called: "LapRF",
      line: "Lapstream finds the LapRF 8-Way by its address on your network.",
      example: "192.168.1.10",
      starting: "",
      where: "Enter the address shown on the timer's own screen. If the timer uses a port other than 5403, add it after a colon, as in 192.168.1.10:5404. If the timer is plugged straight into this computer, give the computer a fixed address on the same network.",
      caution: "Don't connect to a timer that another timing system is already using. The timer only talks to its newest connection, so the other system would stop hearing from it.",
      inCard: "This is the address shown on the timer's own screen.",
    },
  },
  fpvgate: {
    name: "FPVGate",
    tag: "Up to eight pilots",
    about: "An open timer you build from two small boards.",
    art: "/assets/timers/fpvgate.svg",
    later: true,
    choosable: true,
    // Most first set one up on a USB cable, where every FPVGate is at 192.168.7.1.
    address: {
      called: "FPVGate",
      line: "Lapstream finds the FPVGate by its address.",
      example: "192.168.7.1",
      starting: "192.168.7.1",
      where: "When connected by USB, an FPVGate always has the address 192.168.7.1. This means each computer can use only one FPVGate over USB, and only on Windows or Linux. If the FPVGate is on Ethernet or Wi-Fi, enter the address your network gave it.",
      caution: "Requires FPVGate firmware 1.9.1 or later.",
      guide: "https://github.com/LouisHitchcock/FPVGate/blob/v1.9.1-rc.1/docs/NETWORKING.md",
      inCard: "When connected by USB, this is 192.168.7.1. Otherwise, it's the address your network gave it.",
    },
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
