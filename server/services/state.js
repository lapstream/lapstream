let latest = null;

module.exports = {
  setLatest(data) { latest = data; },
  getLatest() { return latest; }
};
