// The types of timer race control can run on: the name of each, by its `type` in the
// settings (`raceControlTimers`, server/services/settings.js), a few words on it and a line on
// what it is, for the timer picker (docs/design/timing-page.md, 13), and its drawing
// (frontend/public/assets/timers/, drawn for Lapstream).
// In the picker's order. `address` is for a timer found by its address (14): what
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
  rotorhazard: {
    name: "RotorHazard's receivers",
    tag: "Not tried on a timer yet",
    about: "An open timer with a receiver for each pilot. It needs Lapstream's plugin. Support for it is new, and hasn't timed a drone yet.",
    art: "/assets/timers/rotorhazard.svg",
    // The user guide's page has the plugin's steps, and is there at a venue with no internet.
    address: {
      called: "RotorHazard timer",
      line: "Lapstream finds the RotorHazard timer by its address on your network.",
      example: "192.168.1.20",
      starting: "",
      where: "Open RotorHazard's pages in a web browser. The timer's address is at the top of the browser, before :5000. If yours uses a different port, add it after a colon, as in 192.168.1.20:80.",
      caution: "Requires RotorHazard 4.4.0 or later, with Lapstream's plugin installed on it.",
      guide: { text: "how to install the plugin", href: "/guide/timer/rotorhazard.html#install" },
      inCard: "This is the address you open RotorHazard's pages at, without the :5000.",
    },
  },
  fpvgate: {
    name: "FPVGate",
    tag: "Up to eight pilots",
    about: "An open timer you build from two small boards.",
    art: "/assets/timers/fpvgate.svg",
    // Most first set one up on a USB cable, where every FPVGate is at 192.168.7.1.
    address: {
      called: "FPVGate",
      line: "Lapstream finds the FPVGate by its address.",
      example: "192.168.7.1",
      starting: "192.168.7.1",
      where: "When connected by USB, an FPVGate always has the address 192.168.7.1. This means each computer can use only one FPVGate over USB, and only on Windows or Linux. If the FPVGate is on Ethernet or Wi-Fi, enter the address your network gave it.",
      caution: "Requires FPVGate firmware 1.9.1 or later.",
      guide: { text: "FPVGate's networking guide", href: "https://github.com/LouisHitchcock/FPVGate/blob/v1.9.1-rc.3/docs/NETWORKING.md" },
      inCard: "When connected by USB, this is 192.168.7.1. Otherwise, it's the address your network gave it.",
    },
  },
  naetime: {
    name: "NaeTime",
    tag: "Not tried on a timer yet",
    about: "An open timer with up to eight receivers. Support for it is new, and hasn't timed a drone yet.",
    art: "/assets/timers/naetime.svg",
    // The address it has until one is set on its screen.
    address: {
      called: "NaeTime timer",
      line: "Lapstream finds the NaeTime timer by its address on your network.",
      example: "192.168.1.4",
      starting: "192.168.1.4",
      where: "A new NaeTime timer has the address 192.168.1.4. If yours has been changed, enter the address from the Network menu on the timer's own screen.",
      caution: "Requires NaeTime's timer firmware from 9 December 2026 or later. The timer talks to one program at a time, so close NaeTime's own app first.",
      inCard: "This is in the Network menu on the timer's own screen.",
    },
  },
  virtual: {
    name: "Virtual LapRF",
    tag: "No hardware",
    about: "Plays laps for the pilots in each race, so you can try race control with nothing plugged in.",
    art: "/assets/timers/virtual-laprf.svg",
  },
};

// A timer's name, as the server lists it: a virtual one after the first has its number.
export const timerName = ({ type, number }) => (number ? `${TIMER_TYPES[type].name} ${number}` : TIMER_TYPES[type].name);
