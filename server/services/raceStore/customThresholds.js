// Custom thresholds (migration 99, docs/design/timing-page.md, "Custom thresholds"): a pilot's own threshold in a profile, kept
// as services/timing/customThresholds.js works it out, and whether it is on. It goes with its pilot or its profile.
module.exports = (ctx) => {
  const { run, query } = ctx.db;

  const listCustomThresholds = (profileId) =>
    query("SELECT pilotId, ofDefault, isOn FROM custom_thresholds WHERE profileId = @profileId ORDER BY pilotId", { profileId }).map(({ pilotId, ofDefault, isOn }) => ({ pilotId, ofDefault, on: isOn === 1 }));

  // Keeps `custom` ({ ofDefault, on }) for a pilot, or, when null, takes theirs away.
  function saveCustomThreshold(profileId, pilotId, custom) {
    if (custom === null) run("DELETE FROM custom_thresholds WHERE profileId = @profileId AND pilotId = @pilotId", { profileId, pilotId });
    else {
      run(
        `INSERT INTO custom_thresholds (profileId, pilotId, ofDefault, isOn) VALUES (@profileId, @pilotId, @ofDefault, @isOn)
         ON CONFLICT (profileId, pilotId) DO UPDATE SET ofDefault = excluded.ofDefault, isOn = excluded.isOn`,
        { profileId, pilotId, ofDefault: custom.ofDefault, isOn: custom.on ? 1 : 0 }
      );
    }
  }

  const copyCustomThresholds = (from, to) => listCustomThresholds(from).forEach(({ pilotId, ...custom }) => saveCustomThreshold(to, pilotId, custom));

  return { listCustomThresholds, saveCustomThreshold, copyCustomThresholds };
};
