/* Pure helper functions (no Phaser). Works in the browser and in Node tests. */
(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else root.Rules = mod;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const TAU = Math.PI * 2;

  function wrap(a) {
    while (a > Math.PI) a -= TAU;
    while (a < -Math.PI) a += TAU;
    return a;
  }

  return {
    clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),

    // Smallest absolute difference between two angles (radians).
    angleDiff: (a, b) => Math.abs(wrap(a - b)),

    lerpAngle: (a, b, t) => a + wrap(b - a) * t,

    // Armour-scaled damage: never zero, never negative.
    damage: (atk, atkMod, def, defMod) => (atk * atkMod * 100) / (100 + def * defMod),

    startMorale: (leadership, r) => r.baseMorale + leadership / r.leadershipMoraleDiv,

    // leadership === null -> enemy squad (no leadership bonus)
    routAt: (leadership, r) =>
      leadership == null ? r.routBase : r.routBase - leadership / r.routLeadershipDiv,

    // Morale state machine with hysteresis: ok <-> waver, and rout needs a gap to recover.
    nextState(state, morale, routAt, r) {
      let s = state;
      if (s === 'rout') {
        if (morale >= routAt + r.routRecoverGap) s = 'ok';
      } else if (morale <= routAt) {
        s = 'rout';
      }
      if (s !== 'rout') s = morale < r.waverBelow ? 'waver' : 'ok';
      return s;
    },

    // How far (px) a soldier will leave its slot to chase an enemy.
    aggroFor(order, team) {
      switch (order) {
        case 'retreat': return 0;
        case 'hold': return 140;
        case 'move': return 50;
        default: return team === 'enemy' ? 400 : 320; // follow / attack
      }
    },

    // Local offset of a slot: lx = forward, ly = sideways (squad facing).
    slotOffset(shape, slot, n) {
      const u = slot - (n - 1) / 2;
      switch (shape) {
        case 'shield_wall': return { lx: 0, ly: u * 28 };
        case 'wedge': { const ly = u * 36; return { lx: -Math.abs(ly) * 0.9, ly }; }
        case 'ranged_line': return { lx: -50, ly: u * 60 };
        case 'encirclement': { const ly = u * 85; return { lx: -60 + Math.abs(ly) * 0.45, ly }; }
        default: return { lx: -Math.floor(slot / 3) * 40, ly: ((slot % 3) - 1) * 45 }; // standard
      }
    },

    slotWorld(ax, ay, facing, off) {
      const c = Math.cos(facing), s = Math.sin(facing);
      return { x: ax + off.lx * c - off.ly * s, y: ay + off.lx * s + off.ly * c };
    },
  };
});
