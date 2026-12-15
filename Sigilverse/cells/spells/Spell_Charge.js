/**
 * @fileoverview Sigilverse/cells/spells/Spell_Charge.js - Light Charge Spell (RRY)
 * @description Consolidated Light Charge spell (state, mimic lookup, sigil selection, mimic dispatch, cancel & undo).
 */

(function(global) {
  'use strict';

  class SpellChargeClass {
    constructor() {
      this.formula = 'RRY';
      this.element = 'Solar';
      this.name = 'Charge';
      this.fullName = 'Light Charge';

      this.stage = 'idle'; // 'idle' | 'select' (Stage 1) | 'mimic' (Stage 2)
      this.inChargeMode = false; this.chargeSpellIndex = null;
      this.activeMimicIndex = null; this.activeMimicSpell = null;
      this.castStartTime = null; this.isSelecting = false;
      this.selectionProgress = null; this.selectingSigilId = null;
    }

    /**
     * Checks if Charge is currently in Stage 2 running an active mimicked spell.
     * @returns {boolean}
     */
    get isMimicking() {
      const state = global.GameState;
      if (!state) return false;
      const hasMimicIndex = this.activeMimicIndex !== null && this.activeMimicIndex !== undefined;
      return (hasMimicIndex || !!state.activeChargeMimic) && this.stage === 'mimic' && this.isAnyMimickedSpellActive();
    }

    /**
     * Helper to verify if any interactive mimicked spell mode is currently active.
     * @returns {boolean}
     */
    isAnyMimickedSpellActive() {
      const state = global.GameState;
      if (!state) return false;
      return !!(
        state.inStoreMode ||
        state.inFormMode ||
        state.inWarpMode ||
        state.inShiftMode ||
        state.inArchMode ||
        state.inSeekMode ||
        (this.activeMimicSpell === 'heal' && global.StatCanvas?.isOpen?.())
      );
    }

    /**
     * Returns the active spell module for whichever mimicked spell is currently running.
     * @returns {Object|null}
     */
    getActiveMimicModule() {
      const state = global.GameState;
      if (!state) return null;
      if (state.inStoreMode && global.SpellStore) return global.SpellStore;
      if (state.inFormMode && global.SpellForm) return global.SpellForm;
      if (state.inWarpMode && global.SpellWarp) return global.SpellWarp;
      if (state.inShiftMode && global.SpellShift) return global.SpellShift;
      if (state.inArchMode && global.SpellArch) return global.SpellArch;
      if (state.inSeekMode && global.SpellSeek) return global.SpellSeek;

      if (this.activeMimicSpell) {
        const name = this.activeMimicSpell.toLowerCase();
        if (name === 'store' && global.SpellStore) return global.SpellStore;
        if (name === 'form' && global.SpellForm) return global.SpellForm;
        if (name === 'warp' && global.SpellWarp) return global.SpellWarp;
        if (name === 'shift' && global.SpellShift) return global.SpellShift;
        if (name === 'arch' && global.SpellArch) return global.SpellArch;
        if (name === 'seek' && global.SpellSeek) return global.SpellSeek;
        if (name === 'heal' && global.SpellHeal) return global.SpellHeal;
      }
      return null;
    }

    /**
     * Initiates Light Charge (RRY) sequence.
     * @param {number} spellIndex - Index in spellbook
     * @returns {boolean} True if started
     */
    start(spellIndex) {
      const state = global.GameState;
      if (!state || state.gameOver || state.inSpellOverflow) return false;

      const hasTargetable = (state.activeSigilIds && state.activeSigilIds.size > 0) ||
        (state.dormantSigilIds && state.dormantSigilIds.size > 0) ||
        (state.allCandidates && state.allCandidates.length > 0);
      if (!hasTargetable) {
        if (global.UISidebars) {
          global.UISidebars.showToast('⚠️ No active or dormant Sigils on board to mimic!');
        }
        return false;
      }

      this.stage = 'select';
      this.inChargeMode = true; state.inChargeMode = true;
      this.chargeSpellIndex = spellIndex; state.chargeSpellIndex = spellIndex;
      this.activeMimicIndex = null; this.activeMimicSpell = null;
      state.activeChargeMimic = false; state.isMaterialSelected = false;
      this.isSelecting = false; this.selectionProgress = null; this.selectingSigilId = null;
      this.castStartTime = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      state.chargeCastStartTime = this.castStartTime;

      // Position sigil cursor over first locked or dormant sigil if available
      if (!state.sigilCursorVertex) {
        const firstLocked = state.activeSigils ? state.activeSigils.find(s => state.activeSigilIds && state.activeSigilIds.has(s.id)) : null;
        let initialSigil = firstLocked;
        if (!initialSigil && state.allCandidates) {
          initialSigil = state.allCandidates.find(c => (state.dormantSigilIds && state.dormantSigilIds.has(c.id)) || (!state.activeSigilIds || !state.activeSigilIds.has(c.id)));
        }
        if (initialSigil && global.HexMath) {
          const v = global.HexMath.findVertexForTiles(initialSigil.tiles);
          if (v) state.sigilCursorVertex = v;
        }
      }

      if (global.UISidebars) {
        if (global.UISidebars.finishRotationInstantly) {
          global.UISidebars.finishRotationInstantly();
        }
        global.UISidebars.navigateTo('charge');
        global.UISidebars.syncNavState();
        global.UISidebars.showToast('⚡ CHARGE: Aim cursor over a sigil to mimic its spell!');
      }
      return true;
    }

    /**
     * Executes the mimicked spell function of the selected locked or dormant sigil under the cursor.
     */
    mimicSelectedSigil() {
      const state = global.GameState;
      if (!state || !this.inChargeMode || this.isSelecting) return false;

      let targetSigil = state.getTargetableSigilAtCursor ? state.getTargetableSigilAtCursor() : (state.getActiveSigilAtCursor ? state.getActiveSigilAtCursor() : null);
      if (!targetSigil) {
        global.AudioSynth?.playCancel?.();
        if (global.UISidebars) global.UISidebars.showToast('⚠️ Aim cursor over a Sigil first!');
        return false;
      }

      if (targetSigil.formula === 'RRY' || targetSigil.spell === 'Charge') {
        global.AudioSynth?.playCancel?.();
        if (global.UISidebars) global.UISidebars.showToast('⚠️ Cannot mimic Charge with Charge! Aim at a different sigil.');
        return false;
      }

      const formula = (targetSigil.formula || '').trim().toUpperCase();
      const spellName = (targetSigil.spell || targetSigil.name || '').trim().toLowerCase();

      // Lock (PPR), Weave (YYB), Phase (BBY), and Burn (RRP) pre-placement checks
      const isMaterialModSpell = ['PPR', 'YYB', 'BBY', 'RRP'].includes(formula) ||
        ['lock', 'lock', 'weave', 'phase', 'burn'].includes(spellName);
      if (isMaterialModSpell) {
        if (state.placedThisTurn) {
          global.AudioSynth?.playCancel?.();
          if (global.UISidebars) global.UISidebars.showToast(`⚠️ Cannot mimic ${targetSigil.spell}: Material already placed this turn! Pre-placement only.`);
          return false;
        }
        if (state.activeMaterialMod != null) {
          global.AudioSynth?.playCancel?.();
          if (global.UISidebars) global.UISidebars.showToast(`⚠️ Cannot mimic ${targetSigil.spell}: Material already modified with ${state.activeMaterialMod.toUpperCase()}!`);
          return false;
        }
      }

      // Validated: Start 3 H-Beats (~908ms) despawn sequence on chosen sigil
      this.isSelecting = true;
      this.selectionProgress = 0.0;
      this.selectingSigilId = targetSigil.id;

      const dur = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * Math.pow(12, 8) / 1420405751.768);
      const coords = (targetSigil.tiles || []).map(tk => {
        const [q, r] = tk.split(',').map(Number);
        return { q, r };
      });

      let rippleFired = false;
      const triggerRipple = () => {
        if (!rippleFired) {
          rippleFired = true;
          if (formula !== 'PPB' && spellName !== 'heal') {
            global.AudioSynth?.playConfirm?.(formula || spellName);
          }
          if (global.BoardRippleRenderer?.triggerPlacementRipple) {
            global.BoardRippleRenderer.triggerPlacementRipple(coords, '#eb66ff', { profile: 'material', bands: 4 });
          }
        }
      };

      const finishSelection = () => {
        this.isSelecting = false;
        this.selectionProgress = null;
        this.selectingSigilId = null;
        triggerRipple();
        this._executeMimic(targetSigil);
      };

      if (global.BoardRippleRenderer?.activeRipples) {
        global.BoardRippleRenderer.activeRipples.push({
          type: 'charge_selection_transition', coords: coords.slice(), color: '#eb66ff',
          elapsed: 0, duration: dur, maxRadius: 0, thickness: 0, bands: 0, alpha0: 0,
          onTick: (t) => {
            this.selectionProgress = Math.max(0.0, Math.min(1.0, t));
            if (t >= 1.0) triggerRipple();
            global.BoardRenderer?.render?.();
          },
          onComplete: finishSelection
        });
      } else {
        const start = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        const step = () => {
          const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
          const t = Math.min(1.0, (now - start) / (dur * 1000));
          this.selectionProgress = t;
          global.BoardRenderer?.render?.();
          if (t >= 1.0) triggerRipple();
          if (t < 1.0) requestAnimationFrame(step);
          else finishSelection();
        };
        requestAnimationFrame(step);
      }
      return true;
    }
  }

  const spellChargeInstance = new SpellChargeClass();

  global.SpellChargeClass = SpellChargeClass;
  global.SpellCharge = spellChargeInstance;
})(window);

(function(global) {
  'use strict';

  const SpellChargeClass = global.SpellChargeClass;
  if (!SpellChargeClass) return;

  const proto = SpellChargeClass.prototype;

  proto._executeMimic = function(targetSigil) {
    const state = global.GameState;
    if (!state) return false;

    // Auto-lock dormant sigil if selected
    const isDormant = (state.dormantSigilIds && state.dormantSigilIds.has(targetSigil.id)) ||
      (state.allCandidates && (!state.activeSigilIds || !state.activeSigilIds.has(targetSigil.id)));
    if (isDormant) {
      if (global.SigilResolver && global.SigilResolver.placeDormantSigil) {
        global.SigilResolver.placeDormantSigil(targetSigil.id, state.board);
      } else {
        state.dormantSigilIds?.delete(targetSigil.id);
        state.activeSigilIds?.add(targetSigil.id);
      }
    }

    let chargeIdx = this.chargeSpellIndex !== null ? this.chargeSpellIndex : state.chargeSpellIndex;
    if (chargeIdx === null || chargeIdx === undefined || chargeIdx < 0 || chargeIdx >= state.spellbook.length) {
      chargeIdx = state.spellbook.findIndex(s => s.formula === 'RRY');
      if (chargeIdx === -1) chargeIdx = null;
    }
    if (chargeIdx !== null && chargeIdx < state.spellbook.length) {
      state.spellbook[chargeIdx].name = 'Charge';
    }

    const formula = (targetSigil.formula || '').trim().toUpperCase();
    const spellName = (targetSigil.spell || targetSigil.name || '').trim().toLowerCase();

    // Switch Charge to Stage 2: Mimic execution
    this.stage = 'mimic';
    this.inChargeMode = false; state.inChargeMode = false;
    this.activeMimicIndex = chargeIdx;
    this.activeMimicSpell = spellName || formula;
    state.activeChargeMimic = true;
    this.chargeSpellIndex = null; state.chargeSpellIndex = null;
    this.castStartTime = null; state.chargeCastStartTime = null;

    let castSuccess = false;

    switch (formula) {
      case 'PPB': if (global.SpellHeal) { const fn = global.SpellHeal.cast || global.SpellHeal.start; if (typeof fn === 'function') castSuccess = fn.call(global.SpellHeal, chargeIdx); } break;
      case 'YYR': if (global.SpellSeek) { const fn = global.SpellSeek.start || global.SpellSeek.cast; if (typeof fn === 'function') castSuccess = fn.call(global.SpellSeek, chargeIdx); } break;
      case 'BBP': if (global.SpellWarp) { const fn = global.SpellWarp.start || global.SpellWarp.cast; if (typeof fn === 'function') castSuccess = fn.call(global.SpellWarp, chargeIdx); } break;
      case 'PPY': if (global.SpellShift) { const fn = global.SpellShift.start || global.SpellShift.cast; if (typeof fn === 'function') castSuccess = fn.call(global.SpellShift, chargeIdx); } break;
      case 'YYP': if (global.SpellArch) { const fn = global.SpellArch.start || global.SpellArch.cast; if (typeof fn === 'function') castSuccess = fn.call(global.SpellArch, chargeIdx); } break;
      case 'BBR': if (global.SpellStore) { const fn = global.SpellStore.start || global.SpellStore.cast; if (typeof fn === 'function') castSuccess = fn.call(global.SpellStore, chargeIdx); } break;
      case 'RRB': if (global.SpellForm) { const fn = global.SpellForm.start || global.SpellForm.cast; if (typeof fn === 'function') castSuccess = fn.call(global.SpellForm, chargeIdx); } break;
      case 'PPR': if (global.SpellLock) { const fn = global.SpellLock.cast || global.SpellLock.start; if (typeof fn === 'function') castSuccess = fn.call(global.SpellLock, chargeIdx); } break;
      case 'YYB': if (global.SpellWeave) { const fn = global.SpellWeave.cast || global.SpellWeave.start; if (typeof fn === 'function') castSuccess = fn.call(global.SpellWeave, chargeIdx); } break;
      case 'BBY': if (global.SpellPhase) { const fn = global.SpellPhase.cast || global.SpellPhase.start; if (typeof fn === 'function') castSuccess = fn.call(global.SpellPhase, chargeIdx); } break;
      case 'RRP': if (global.SpellBurn) { const fn = global.SpellBurn.cast || global.SpellBurn.start; if (typeof fn === 'function') castSuccess = fn.call(global.SpellBurn, chargeIdx); } break;
      default:
        if (spellName === 'heal' && global.SpellHeal) {
          castSuccess = (global.SpellHeal.cast || global.SpellHeal.start).call(global.SpellHeal, chargeIdx);
        } else if ((spellName === 'seek' || spellName === 'seek') && global.SpellSeek) {
          castSuccess = (global.SpellSeek.start || global.SpellSeek.cast).call(global.SpellSeek, chargeIdx);
        } else if ((spellName === 'warp' || spellName === 'warp') && global.SpellWarp) {
          castSuccess = (global.SpellWarp.start || global.SpellWarp.cast).call(global.SpellWarp, chargeIdx);
        } else if (spellName === 'shift' && global.SpellShift) {
          castSuccess = (global.SpellShift.start || global.SpellShift.cast).call(global.SpellShift, chargeIdx);
        } else if (spellName === 'arch' && global.SpellArch) {
          castSuccess = (global.SpellArch.start || global.SpellArch.cast).call(global.SpellArch, chargeIdx);
        } else if ((spellName === 'store' || spellName === 'store') && global.SpellStore) {
          castSuccess = (global.SpellStore.start || global.SpellStore.cast).call(global.SpellStore, chargeIdx);
        } else if ((spellName === 'form' || spellName === 'form') && global.SpellForm) {
          castSuccess = (global.SpellForm.start || global.SpellForm.cast).call(global.SpellForm, chargeIdx);
        } else if ((spellName === 'lock' || spellName === 'lock') && global.SpellLock) {
          castSuccess = (global.SpellLock.cast || global.SpellLock.start).call(global.SpellLock, chargeIdx);
        } else if (spellName === 'weave' && global.SpellWeave) {
          castSuccess = (global.SpellWeave.cast || global.SpellWeave.start).call(global.SpellWeave, chargeIdx);
        } else if (spellName === 'phase' && global.SpellPhase) {
          castSuccess = (global.SpellPhase.cast || global.SpellPhase.start).call(global.SpellPhase, chargeIdx);
        } else if (spellName === 'burn' && global.SpellBurn) {
          castSuccess = (global.SpellBurn.cast || global.SpellBurn.start).call(global.SpellBurn, chargeIdx);
        }
        break;
    }

    if (!castSuccess) {
      this.stage = 'select';
      this.activeMimicIndex = null;
      this.activeMimicSpell = null;
      if (state) state.activeChargeMimic = false;
      this.inChargeMode = true;
      state.inChargeMode = true;
      this.chargeSpellIndex = chargeIdx;
      state.chargeSpellIndex = chargeIdx;
      if (chargeIdx !== null && chargeIdx < state.spellbook.length) {
        state.spellbook[chargeIdx].name = 'Charge';
      }
      global.AudioSynth?.playCancel?.();
      if (global.UISidebars) {
        global.UISidebars.showToast(`⚠️ Cannot cast mimicked ${targetSigil.spell}: Preconditions not met!`);
      }
      return false;
    }

    if (!this.isAnyMimickedSpellActive()) {
      // Immediate cast completed (Fortify, Weave, Phase, Burn)
      this.finishMimic();
    }

    if (global.UISidebars) {
      global.UISidebars.showToast(`⚡ CHARGE ➔ ${targetSigil.spell.toUpperCase()}: Cast mimicked ${targetSigil.element} spell!`);
    }
    return true;
  };

  /**
   * Resets Charge module to fully idle state once a mimicked spell completes.
   */
  proto.finishMimic = function() {
    this.stage = 'idle';
    this.inChargeMode = false;
    this.chargeSpellIndex = null;
    this.activeMimicIndex = null;
    this.activeMimicSpell = null;
    this.castStartTime = null;
    this.isSelecting = false;
    this.selectionProgress = null;
    this.selectingSigilId = null;
    if (global.GameState) {
      global.GameState.activeChargeMimic = false;
      global.GameState.chargeCastStartTime = null;
    }
  };

  /**
   * Reverts active mimicked spell and returns to Charge sigil selection stage.
   */
  proto.returnToChargeSelection = function() {
    const idx = this.activeMimicIndex !== null ? this.activeMimicIndex : this.chargeSpellIndex;
    this.activeMimicIndex = null;
    this.activeMimicSpell = null;
    this.stage = 'select';
    if (global.GameState) global.GameState.activeChargeMimic = false;

    // Cleanly close any slide-out columns child spells may have opened
    global.UISidebarDeck?.closeComponentsColumn?.();
    global.UISidebarDeck?.closeMaterialsColumn?.();
    global.UISidebarDeck?.closeSpellbookColumn?.();

    if (global.UISidebars) global.UISidebars.showToast('⚡ CHARGE: Aim cursor over a sigil to mimic its spell!');
    return this.start(idx);
  };

  /**
   * Cancels Charge mode, preserves Charge spell, and returns to spellbook.
   */
  proto.cancel = function() {
    const state = global.GameState;
    if (!state || (!this.inChargeMode && !this.isMimicking && this.stage !== 'select')) return false;

    // If in Stage 2, cancel the child spell first if still active
    if (this.isMimicking) {
      const mod = this.getActiveMimicModule();
      if (mod && typeof mod.cancel === 'function') mod.cancel();
    }

    this.finishMimic();
    if (state && !state.placedThisTurn) state.isMaterialSelected = true;

    // Cleanly close any child columns
    global.UISidebarDeck?.closeComponentsColumn?.();
    global.UISidebarDeck?.closeMaterialsColumn?.();

    if (global.AudioSynth) global.AudioSynth.playClick();
    if (global.UISidebars) {
      global.UISidebars.showToast('Charge Cancelled: Spell Preserved');
      global.UISidebars.syncNavState();
      global.UISidebars.updateTelemetry();
    }
    global.UISidebarDeck?.openSpellbookColumn(false);
    if (global.BoardRenderer) global.BoardRenderer.render();
    return true;
  };

  /**
   * Dispatches multi-stage undo:
   * - Stage 2 (mimicking): lets the child spell step backward; if child cancels out of its initial
   *   stage, returns Charge to Stage 1 (sigil selection).
   * - Stage 1 (selecting): cancels Charge mode completely.
   */
  proto.handleUndo = function() {
    const state = global.GameState;
    if (!state) return false;

    // Stage 2: If we are currently running an interactive mimicked spell
    if (this.isMimicking || this.stage === 'mimic') {
      const mod = this.getActiveMimicModule();
      if (mod) {
        if (typeof mod.handleUndo === 'function') {
          mod.handleUndo();
        } else if (typeof mod.cancel === 'function') {
          mod.cancel();
        }
      }

      // If after undoing, the mimicked spell has stepped back out of its initial stage / cancelled,
      // transition Charge from Stage 2 back to Stage 1 (sigil selection).
      if (!this.isAnyMimickedSpellActive()) {
        return this.returnToChargeSelection();
      }
      return true;
    }

    // Stage 1: Cancel Charge mode completely
    return this.cancel();
  };

  /**
   * Undoes a generic spell cast or Charge cast.
   * @param {Object} entry - Spell undo entry
   * @returns {boolean}
   */
  proto.undo = function(entry) {
    const state = global.GameState;
    if (!state || !entry) return false;

    if (entry.spell) {
      const insertIdx = Math.min(entry.spellIndex !== undefined ? entry.spellIndex : 0, state.spellbook.length);
      state.spellbook.splice(insertIdx, 0, entry.spell);
    }

    if (global.AudioSynth) global.AudioSynth.playClick();
    if (global.UISidebars) {
      global.UISidebars.showToast(`↶ Undid ${entry.name}: Restored to Spellbook`);
      global.UISidebars.renderTrayUI();
      global.UISidebars.renderSpellbookUI();
      global.UISidebars.updateTelemetry();
      global.UISidebars.syncNavState();
    }
    return true;
  };

  proto.renderFace = function() {
    // Native Canvas 2D scene graph handles visual feedback
  };

})(window);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Spell_Charge', global.SpellCharge);
})(typeof window !== 'undefined' ? window : this);
