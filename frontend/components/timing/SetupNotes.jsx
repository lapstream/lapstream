// One note, on the setting or button `about` names as the page does.
function Note({ about, children }) {
  return (
    <div>
      <dt className="font-semibold text-muted-foreground">{about}</dt>
      <dd>{children}</dd>
    </div>
  );
}

// What each level does. A timer with an exit level (`exit`) starts a pass at its enter level, and one
// without counts it at its threshold, `threshold` being whichever it has.
function LevelNotes({ threshold, exit }) {
  return (
    <>
      <Note about={threshold.label}>
        {exit ? "A pass begins when a pilot's signal rises to this level." : "The timer counts a pass when a pilot's signal rises this far above the background."} If laps are being missed, lower it. If
        pilots are given laps they didn&apos;t fly, raise it. Every race starts with the level set here. On the Race control page, you can change it for one race.
      </Note>
      {exit && <Note about={exit.label}>A pass ends when the signal has dropped this far below the enter level. If one pass is sometimes counted twice, raise it.</Note>}
    </>
  );
}

// The notes beside a `timer`'s settings (TimerSetupPanel.jsx), each on what the timer has: `automatic` is
// whether it is left to set its own levels, null when it can't, and `isSplit` whether it is a split timer,
// on which a pilot can't be moved for one race.
export default function SetupNotes({ timer, automatic, isSplit }) {
  const virtual = timer.type === "virtual";
  return (
    <dl className="flex max-w-[560px] flex-[1_1_320px] flex-col gap-2.5 text-[13px] leading-normal text-faint-foreground">
      {virtual && <Note about="A timer for trying things out">There is no real timer here. Lapstream makes up the laps, so you can leave all of these settings as they are.</Note>}
      {automatic === null || (
        <Note about="Levels">
          On automatic, the timer works out its own levels for every race, from each pilot&apos;s signal. If it misses laps, or counts too many, choose manual and set the levels yourself.
        </Note>
      )}
      {automatic || <LevelNotes threshold={timer.timerSlotFields.find(({ name }) => name === "threshold")} exit={timer.timerFields.find(({ name }) => name === "exitBelowPercent")} />}
      <Note about="In use">
        If a timer slot keeps missing laps, whichever pilot is on it, untick it. Lapstream will then put pilots on the other timer slots.
        {!isSplit && " To move one pilot for one race, use their lane on the Race control page before the race starts."}
      </Note>
      {!virtual && timer.receiverFields.some(({ name }) => name === "gain") && (
        <Note about="Gain">
          This is how much the timer amplifies the signals it hears. Leave it empty to keep the timer&apos;s own setting. To go back to that after saving a gain, empty the box, click Save, then switch the
          timer off and on.
        </Note>
      )}
      {virtual || (
        <Note about="Measure backgrounds">
          The background is what the timer hears when no drone is near it. Switch off every drone before you measure, and measure again whenever you move the timer. If a drone is switched on while you are
          measuring, Lapstream tells you and keeps the old figures.
        </Note>
      )}
      <Note about="When you can change these settings">
        You can change them at any time except while a race is counting down or being flown. If the next race is already waiting to start, it will use your new settings.
      </Note>
    </dl>
  );
}
