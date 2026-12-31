// Migration 98's conversion of an event's timing, and of one from an old settings file, kept apart from the timing as
// it is now, which goes on changing.

// A timer's `setup` in two: the `levels`, for a profile, and what stays with the event (`here`): which timer slots are
// in use, and their backgrounds. Only an FPVGate has one receiver for all its timer slots, and its gain moves its
// backgrounds, so they are taken as measured at the gain it had.
function halvesOf({ timerSlots = [], receivers = [], ...wholeTimer }) {
  const measured = receivers.length === 1 && timerSlots.some(({ background }) => Number.isFinite(background));
  return {
    levels: { timerSlots: timerSlots.map(({ inUse: _inUse, background: _background, measuredAtMs: _at, ...levels }) => levels), receivers, ...wholeTimer },
    here: {
      timerSlots: timerSlots.map(({ inUse, background = null, measuredAtMs = null }) => ({ inUse, background, measuredAtMs })),
      ...(measured ? { measuredGain: receivers[0].gain ?? null } : {}),
    },
  };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The event `name`'s `timing` with its timers' levels moved to a profile, which it then names. `profiles` are those there
// are, each `{ id, name, levels }`, the first the one events start on, and `save({ id, name, levels })` keeps one,
// answering with its id, a new one's having none yet. The event joins the first where none of its levels differ from those there, then one with just
// the levels it has, or else has a profile of its own, named after it, so that nobody's numbers are lost.
function withProfile(timing, name, profiles, save) {
  const halves = Object.entries(timing.raceControlTimerSetups ?? {}).map(([key, setup]) => [key, halvesOf(setup ?? {})]);
  const levels = Object.fromEntries(halves.map(([key, half]) => [key, half.levels]));
  const [first] = profiles;
  const clashes = Object.keys(levels).some((key) => first.levels[key] && !same(first.levels[key], levels[key]));
  let profile = clashes ? profiles.find((other) => same(other.levels, levels)) : first;
  if (!profile) {
    const taken = (wanted) => profiles.some((other) => other.name.toLowerCase() === wanted.toLowerCase());
    let number = 1;
    const called = () => (number === 1 ? name : `${name} ${number}`);
    while (taken(called())) number += 1;
    profile = { name: called(), levels };
    profile.id = save(profile);
    profiles.push(profile);
  } else if (!clashes && halves.length) {
    profile.levels = { ...levels, ...profile.levels };
    save(profile);
  }
  return { ...timing, raceControlProfile: profile.id, raceControlTimerSetups: Object.fromEntries(halves.map(([key, half]) => [key, half.here])) };
}

module.exports = { withProfile };
