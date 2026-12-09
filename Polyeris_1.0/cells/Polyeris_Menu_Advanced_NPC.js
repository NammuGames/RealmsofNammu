/**
 * @fileoverview Polyeris_1.0/cells/Polyeris_Menu_Advanced_NPC.js - Advanced NPC Controls Page
 * @description Attaches openAdvancedNpcControls(slotIdx) and renderAdvancedNpcColumn(slotIdx)
 * onto PolyerisMenuAndHUDClass.prototype.
 * Renders the "Advanced NPC Controls" page opened from the right sub-pod of any Local Players
 * seat set to "Advanced #":
 *   1. Level # half-stepper (Level 1..6 <-> Level Random) at the top
 *   2. 7 mutually exclusive ON/OFF personality buttons:
 *      Random, Phalanx, Blitz, Swarm, Assassin, Economist, Ironclad
 *      (All OFF by default = pure Standard Set_87 base AI)
 * Supports read-only purple inspection mode for started/saved matches.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const Proto = global.PolyerisMenuAndHUDClass
    ? global.PolyerisMenuAndHUDClass.prototype
    : (global.PolyerisMenuAndHUD ? Object.getPrototypeOf(global.PolyerisMenuAndHUD) : null);
  if (!Proto) return;

  Proto.openAdvancedNpcControls = function(slotIdx, originNode = null) {
    const st = global.PolyerisState;
    const pers = global.PolyerisNPCPersonality;
    if (!st || !pers) return;

    const idx = Math.max(0, Math.min(5, Number(slotIdx) || 0));
    const ro = !!this.isMatchReadOnly?.();
    if (!ro && st.roster[idx]) {
      st.roster[idx].npcConfig = pers.ensureConfig(st.roster[idx].npcConfig);
    }

    this._advancedNpcSlotIdx = idx;
    this.pushColumn('Advanced NPC Controls', () => this.renderAdvancedNpcColumn(idx), { slotIdx: idx }, originNode);
  };

  Proto.renderAdvancedNpcColumn = function(slotIdx) {
    const self = this;
    const st = global.PolyerisState;
    const pers = global.PolyerisNPCPersonality;
    if (!st || !pers) return;

    const idx = Math.max(0, Math.min(5, Number(slotIdx ?? this._advancedNpcSlotIdx) || 0));
    const ro = !!this.isMatchReadOnly?.();
    const armedSave = ro ? this.getArmedSavedMatch?.() : null;
    const savedRoster = (ro && armedSave)
      ? (Array.isArray(armedSave.roster) && armedSave.roster.length === 6 ? armedSave.roster : armedSave.snapshot?.roster)
      : null;

    const roster = savedRoster || st.roster;
    const slot = roster?.[idx];
    let resolvedPlayer = null;
    if (ro && slot?.active) {
      const players = armedSave?.snapshot?.players || (st.gameStarted ? st.players : null);
      if (Array.isArray(players)) {
        resolvedPlayer = players.find(p => p && p.slotIdx === idx) || null;
      }
    }

    const cfg = ro ? pers.getResolvedDisplayConfig(slot, resolvedPlayer) : pers.ensureConfig(slot?.npcConfig);
    if (!ro && slot) slot.npcConfig = cfg;

    const refresh = () => {
      global.AudioSynth?.playClick?.();
      self.buildScene();
      self.syncAll();
    };

    const items = [];

    // 1. Top Card: Main Level half-stepper (Level 1..6 <-> Level Random)
    const lvRand = (cfg.level === 'random');
    items.push({
      type: 'half_stepper',
      id: 'adv-npc-level',
      valText: pers.formatLevelLabel(cfg.level),
      color: ro ? '#953ffd' : (lvRand ? '#ff9214' : '#10f000'),
      isLocked: !ro && lvRand,
      isReadOnly: ro,
      onDelta: (d) => {
        if (ro) return;
        pers.stepLevel(cfg, d);
        refresh();
      }
    });

    // 2–8. Mutually Exclusive Personality ON/OFF Cards (all OFF = Standard Set_87)
    const defs = pers.PERSONALITY_DEFS || [];
    for (let i = 0; i < defs.length; i++) {
      const def = defs[i];
      const isOn = (cfg.personality === def.key);
      const onCol = def.isRandom ? '#ff9214' : '#10f000';
      items.push({
        type: 'preset_name',
        id: `adv-npc-pers-${def.key}`,
        title: def.label,
        categoryIndexText: isOn ? 'ON' : 'OFF',
        color: ro ? '#953ffd' : (isOn ? onCol : '#64748b'),
        rightBorderColor: ro ? '#953ffd' : (isOn ? onCol : '#94a3b8'),
        isDoubleBorder: isOn,
        isRightSubDoubleOrange: !ro && isOn && def.isRandom,
        isLockedPurple: ro,
        isReadOnly: ro,
        onClick: () => {
          if (ro) return;
          pers.togglePersonality(cfg, def.key);
          refresh();
        }
      });
    }

    this.renderColumn('Advanced NPC Controls', items);
  };

  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Menu_Advanced_NPC', global.PolyerisMenuAndHUD);
})(typeof window !== 'undefined' ? window : this);
