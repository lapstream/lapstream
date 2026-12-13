import { inputClass } from "../ui/input";
import PadsCheck from "./PadsCheck";

// Race control's timer, the first of its timers (race control runs on one for now): the virtual
// LapRF, for trying race control with no hardware, or a LapRF 8-Way at its address, and the active
// event's pads check. Each receiver's gain, default threshold and background are in the timer setup
// panel below the source (TimerSetupPanel.jsx), as they change while race control runs.
export default function RaceControlSourceSettings({ settings, edit, save, locked }) {
  const [timer] = settings.raceControlTimers;
  const type = timer?.type ?? "none";
  const setTimer = (next) => edit("raceControlTimers", [next]);
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      <p className="text-xs text-faint-foreground md:col-span-2">
        Runs the races in the active session's running order, with the buttons in the race bar on every page.
      </p>
      <div className="space-y-1">
        <label className="font-medium" htmlFor="race-control-timer">
          Timer
        </label>
        <select
          id="race-control-timer"
          value={type}
          onChange={(e) => {
            const next = e.target.value === "laprf" ? { type: "laprf", address: "" } : { type: e.target.value };
            setTimer(next);
            save({ raceControlTimers: [next] });
          }}
          disabled={locked}
          className={inputClass}
        >
          <option value="none" disabled>
            Not chosen yet
          </option>
          <option value="virtual">Virtual LapRF (no hardware)</option>
          <option value="laprf">LapRF 8-Way</option>
        </select>
        <p className="text-xs text-faint-foreground">
          {type === "laprf"
            ? "Never connect to a timer another timing system is using: the timer serves only its newest connection."
            : type === "virtual"
              ? "Flies a made-up pilot on each of the race's channels."
              : "Choose the timer on the start/finish line."}
        </p>
      </div>
      {type === "laprf" && (
        <div className="space-y-1">
          <label className="font-medium" htmlFor="laprf-address">
            Timer's address
          </label>
          <input
            id="laprf-address"
            type="text"
            placeholder="192.168.1.10"
            value={timer.address}
            onChange={(e) => setTimer({ ...timer, address: e.target.value })}
            onBlur={() => save({ raceControlTimers: [timer] })}
            disabled={locked}
            className={inputClass}
          />
          <p className="text-xs text-faint-foreground">
            As set on the timer's own screen. On a cable straight to this computer, give the computer a fixed address on
            the same network.
          </p>
        </div>
      )}
      <PadsCheck />
    </div>
  );
}
