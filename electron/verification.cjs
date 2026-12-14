// Each shell owns a lease. Locking invalidates pending prompts and reads, including ones already awaiting disk.
function createGate({verify, changed = () => {}, ttl = 300000}) {
  const leases = new Map();
  function entry(owner) {
    if (!leases.has(owner)) leases.set(owner, {open:false, busy:false, timer:null});
    return leases.get(owner);
  }
  function lock(owner) {
    const lease = leases.get(owner);
    if (!lease) return;
    clearTimeout(lease.timer);
    leases.delete(owner);
    changed(owner, false);
  }
  function active(owner) { return leases.get(owner)?.open === true; }
  async function authorize(owner, action, fresh) {
    const lease = entry(owner);
    if (!fresh && !lease.open) throw Error('Unlock the vault first.');
    if (fresh) {
      if (lease.busy) throw Error('Finish the current verification first.');
      lease.busy = true;
      try {
        await verify(action, owner);
        if (leases.get(owner) !== lease) throw Error('The vault was locked.');
        const wasOpen = lease.open;
        lease.open = true;
        clearTimeout(lease.timer);
        lease.timer = setTimeout(() => lock(owner), ttl);
        lease.timer.unref?.();
        if (!wasOpen) changed(owner, true);
      } finally { lease.busy = false; }
    }
    return () => {
      if (leases.get(owner) !== lease || !lease.open) throw Error('The vault was locked.');
    };
  }
  return {active, authorize, lock, lockAll() { for (const owner of [...leases.keys()]) lock(owner); }};
}
module.exports = {createGate};
