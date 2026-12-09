/**
 * @fileoverview Nyx_Nox_Nott_1.0/cells/Nyx_Menu_Advanced_NPC.js - Advanced NPC Controls Page
 * @description Attaches renderAdvancedNpcColumn(slotIdx) onto NyxMenuAndHUDClass.prototype.
 * Renders the "Advanced NPC Controls" page opened from the right sub-pod of any Local Players
 * seat set to "Advanced #":
 *   1. Random, ON/OFF (top toggle; saves/restores all settings below)
 *   2. Level # (1..6 <-> Random)
 *   3. Defensive / Aggressive (-6..0..+6 <-> Random)
 *   4. Timid / Vengeful (-6..0..+6 <-> Random)
 *   5. Lurker / Enforcer (-6..0..+6 <-> Random)
 *   6. Builder / Hunter (-6..0..+6 <-> Random — swappable game-specific slot)
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const Proto = global.NyxMenuAndHUDClass
    ? global.NyxMenuAndHUDClass.prototype
    : (global.NyxMenuAndHUD ? Object.getPrototypeOf(global.NyxMenuAndHUD) : null);
  if (!Proto) return;

  Proto.openAdvancedNpcControls = function(slotIdx, originNode = null) {
    const nyx = global.NyxState;
    const pers = global.NyxNPCPersonality;
    if (!nyx || !pers) return;

    const idx = Math.max(0, Math.min(5, Number(slotIdx) || 0));
    const ro = !!this.isMatchReadOnly?.();
    if (!ro && nyx.roster[idx]) {
      nyx.roster[idx].npcConfig = pers.ensureConfig(nyx.roster[idx].npcConfig);
    }

    this._advancedNpcSlotIdx = idx;
    const originPos = originNode?.getWorldPosition?.() || null;
    this.pushColumn('Advanced NPC Controls', () => this.renderAdvancedNpcColumn(idx), originPos);
  };

  Proto.renderAdvancedNpcColumn = function(slotIdx) {
    const self = this;
    const nyx = global.NyxState;
    const pers = global.NyxNPCPersonality;
    if (!nyx || !pers) return;

    const idx = Math.max(0, Math.min(5, Number(slotIdx ?? this._advancedNpcSlotIdx) || 0));
    const ro = !!this.isMatchReadOnly?.();
    const armedSave = ro ? this.getArmedSavedMatch?.() : null;
    const savedRoster = (ro && armedSave)
      ? (Array.isArray(armedSave.roster) && armedSave.roster.length === 6 ? armedSave.roster : armedSave.snapshot?.roster)
      : null;

    const roster = savedRoster || nyx.roster;
    const slot = roster?.[idx];
    let resolvedPlayer = null;
    if (ro && slot?.active) {
      const players = armedSave?.snapshot?.players || (nyx.matchStarted ? nyx.players : null);
      if (Array.isArray(players)) {
        let activeIdx = 0;
        for (let i = 0; i < idx; i++) { if (roster[i]?.active) activeIdx++; }
        resolvedPlayer = players[activeIdx] || null;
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

    // 1. Top Card: Random, ON/OFF (default OFF)
    items.push({
      type: 'preset_name',
      id: 'adv-npc-random-all',
      title: 'Random',
      categoryIndexText: cfg.randomAll ? 'ON' : 'OFF',
      color: ro ? '#953ffd' : (cfg.randomAll ? '#ff9214' : '#64748b'),
      rightBorderColor: ro ? '#953ffd' : (cfg.randomAll ? '#ff9214' : '#94a3b8'),
      isRightSubDoubleOrange: !ro && cfg.randomAll,
      isLockedPurple: ro,
      isReadOnly: ro,
      onClick: () => {
        if (ro) return;
        pers.toggleRandomAll(cfg);
        refresh();
      }
    });

    // 2. Level # (1..6 <-> Random)
    const lvRand = cfg.level === 'random';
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

    // 3–6. Polarized Personality Traits (-6..0..+6 <-> Random; Builder/Hunter at bottom)
    const defs = pers.TRAIT_DEFS || [];
    for (let i = 0; i < defs.length; i++) {
      const def = defs[i];
      const val = cfg[def.key];
      const isRand = (val === 'random');
      items.push({
        type: 'half_stepper',
        id: `adv-npc-trait-${def.key}`,
        valText: pers.formatTraitLabel(def, val),
        color: ro ? '#953ffd' : (isRand ? '#ff9214' : '#10f000'),
        isLocked: !ro && isRand,
        isReadOnly: ro,
        onDelta: (d) => {
          if (ro) return;
          pers.stepTrait(cfg, def.key, d);
          refresh();
        }
      });
    }

    this.renderColumn('Advanced NPC Controls', items);
  };

  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_Menu_Advanced_NPC', global.NyxMenuAndHUD);
})(typeof window !== 'undefined' ? window : this);
