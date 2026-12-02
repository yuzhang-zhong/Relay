(function (root) {
  "use strict";

  function createController(options = {}) {
    const motion = options.motion;
    const clock = options.now ?? (() => root.performance?.now() ?? Date.now());
    const delay = options.setTimeout ?? root.setTimeout.bind(root);
    const clearDelay = options.clearTimeout ?? root.clearTimeout.bind(root);
    const onSignal = options.onSignal;
    const records = new Map();
    const timers = new Set();
    const handoffs = new Set();
    const finishes = new Set();
    let scope = "";
    let generation = 0;
    let active = true;
    let reduced = false;
    let destroyed = false;

    function sign(value) {
      return Number(value) > 0 ? 1 : Number(value) < 0 ? -1 : 0;
    }

    function paintWait(record) {
      if (record.peer) {
        record.host.dataset.cooperation = "waiting";
        record.host.dataset.peer = record.peer;
      } else {
        delete record.host.dataset.cooperation;
        delete record.host.dataset.peer;
      }
      if (!record.event) record.host.style.setProperty("--coop-direction", String(record.direction));
    }

    function stopOwnedGesture(record) {
      if (!record.gesture) return;
      if (typeof motion?.cancelGesture === "function") motion.cancelGesture(record.id, record.gesture);
      else if (record.host.dataset.gesture === record.gesture) {
        delete record.host.dataset.gesture;
        delete record.host.dataset.gesturePriority;
      }
      record.gesture = null;
    }

    function clearEvent(record, stopGesture = false) {
      if (stopGesture) stopOwnedGesture(record);
      else record.gesture = null;
      record.event = null;
      delete record.host.dataset.cooperationEvent;
      delete record.host.dataset.cooperationRole;
      delete record.host.dataset.cooperationStep;
      delete record.host.dataset.cooperationPeer;
      paintWait(record);
    }

    function cancel() {
      generation++;
      for (const timer of timers) clearDelay(timer);
      timers.clear();
      for (const record of records.values()) clearEvent(record, true);
    }

    function schedule(callback, milliseconds) {
      const epoch = generation;
      const expectedScope = scope;
      const timer = delay(() => {
        timers.delete(timer);
        if (destroyed || epoch !== generation || expectedScope !== scope || !active || reduced) return;
        callback();
      }, milliseconds);
      timers.add(timer);
      return timer;
    }

    function eligible(record) {
      if (!record || records.get(record.id) !== record || record.host.hidden) return false;
      if (record.host.dataset.dotActive === "false" || record.host.dataset.motion === "reduced") return false;
      return !["dragging", "paused", "error", "review"].includes(record.host.dataset.mood);
    }

    function register(id, host) {
      if (destroyed) return false;
      if (!host?.dataset || !host?.style?.setProperty) throw new Error("Cooperation host needs a dataset and style.");
      if (records.get(id)?.host === host) return false;
      if (records.has(id)) unregister(id);
      records.set(id, {id, host, peer: null, direction: 0, event: null, gesture: null});
      return true;
    }

    function unregister(id) {
      const record = records.get(id);
      if (!record) return false;
      cancel();
      record.peer = null;
      paintWait(record);
      record.host.style.setProperty("--coop-direction", "0");
      records.delete(id);
      for (const other of records.values()) {
        if (other.peer !== id) continue;
        other.peer = null;
        other.direction = 0;
        paintWait(other);
      }
      return true;
    }

    function wait(id, peerId, direction) {
      const record = records.get(id);
      if (!record || destroyed) return false;
      const peer = peerId && peerId !== id ? String(peerId) : null;
      const facing = peer ? sign(direction) : 0;
      if (record.peer === peer && record.direction === facing) return false;
      record.peer = peer;
      record.direction = facing;
      paintWait(record);
      return true;
    }

    function setScope(key) {
      if (destroyed || scope === String(key ?? "")) return false;
      cancel();
      scope = String(key ?? "");
      handoffs.clear();
      finishes.clear();
      return true;
    }

    function event(record, kind, role, peer, direction) {
      record.event = kind;
      record.host.dataset.cooperationEvent = kind;
      record.host.dataset.cooperationRole = role;
      if (peer) record.host.dataset.cooperationPeer = peer;
      record.host.style.setProperty("--coop-direction", String(sign(direction)));
    }

    function play(record, gesture) {
      const accepted = motion?.play(record.id, gesture, 2);
      if (accepted !== false) record.gesture = gesture;
    }

    function handoff({from, to, direction = 0, key} = {}) {
      const sender = records.get(from);
      const receiver = records.get(to);
      if (destroyed || !sender || !receiver || sender === receiver) return false;
      const eventKey = String(key ?? from + ">" + to + "@" + clock());
      if (handoffs.has(eventKey)) return false;
      handoffs.add(eventKey);
      if (!active || reduced || !eligible(sender) || !eligible(receiver)) return false;
      cancel();
      const facing = sign(direction);
      event(sender, "handoff", "sender", to, facing);
      event(receiver, "handoff", "receiver", from, -facing);
      play(sender, "handoff");
      const epoch = generation;
      const expectedScope = scope;
      if (typeof onSignal === "function") onSignal({kind: "phone", from, to, duration: 2400, key: eventKey});
      if (epoch !== generation || expectedScope !== scope || !active || reduced) return true;
      schedule(() => {
        if (!eligible(sender) || !eligible(receiver)) {
          clearEvent(sender, true);
          clearEvent(receiver, true);
          return;
        }
        receiver.host.dataset.cooperationStep = "listen";
      }, 450);
      schedule(() => {
        if (!eligible(sender) || !eligible(receiver)) { clearEvent(sender,true); clearEvent(receiver,true); return; }
        receiver.host.dataset.cooperationStep = "think";
      }, 1000);
      schedule(() => {
        if (!eligible(sender) || !eligible(receiver)) { clearEvent(sender,true); clearEvent(receiver,true); return; }
        receiver.host.dataset.cooperationStep = "receive";
        play(receiver, "nod");
      }, 1600);
      schedule(() => {
        if (!eligible(sender) || !eligible(receiver)) { clearEvent(sender,true); clearEvent(receiver,true); return; }
        sender.host.dataset.cooperationStep = "lower";
        receiver.host.dataset.cooperationStep = "lower";
      }, 2150);
      schedule(() => {
        clearEvent(sender);
        clearEvent(receiver);
      }, 2400);
      return true;
    }

    function finish(ids, key) {
      if (destroyed) return false;
      const participants = [...new Set(ids ?? [])].map(id => records.get(id)).filter(Boolean);
      if (!participants.length) return false;
      const eventKey = String(key ?? "finish@" + clock());
      if (finishes.has(eventKey)) return false;
      finishes.add(eventKey);
      if (!active || reduced) return false;
      cancel();
      participants.forEach((record, index) => {
        const celebrate = () => {
          if (!eligible(record)) return;
          event(record, "finish", "participant", null, 0);
          play(record, "celebrate");
          schedule(() => clearEvent(record), 1100);
        };
        if (index === 0) celebrate();
        else schedule(celebrate, index * 140);
      });
      return true;
    }

    function setActive(value) {
      if (destroyed || active === Boolean(value)) return;
      active = Boolean(value);
      if (!active) cancel();
    }

    function setReducedMotion(value) {
      if (destroyed || reduced === Boolean(value)) return;
      reduced = Boolean(value);
      if (reduced) cancel();
    }

    function destroy() {
      if (destroyed) return;
      cancel();
      for (const record of records.values()) {
        record.peer = null;
        record.direction = 0;
        paintWait(record);
        record.host.style.setProperty("--coop-direction", "0");
      }
      records.clear();
      handoffs.clear();
      finishes.clear();
      destroyed = true;
    }

    return {register, unregister, setScope, wait, handoff, finish, setActive, setReducedMotion, cancel, destroy};
  }

  root.DotCooperation = {createController};
})(globalThis);
