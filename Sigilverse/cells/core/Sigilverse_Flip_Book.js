/**
 * @fileoverview Sigilverse/cells/Sigilverse_Flip_Book.js - Minimal, Snappy Read-Only Turn Flip Book
 * @description Reuses TurnLogManager's compact board/sigil/disease/arch/stat snapshots to let
 * players step backward/forward through completed turns with Polyeris-parity sidebar controls:
 * Return (-1), Back 6, Skip 6, Start/End (SPC), Next (ENT). Entered via Return only after all
 * current-turn UndoManager actions have been reverted.
 */

(function(global) {
  'use strict';

  function parseChangedCoords(prevSnap, nextSnap, limit = 12) {
    const prevMap = new Map();
    const nextMap = new Map();
    (prevSnap?.components || []).forEach(c => {
      if (c?.k) prevMap.set(c.k, `${c.color || ''}|${c.locked ? 1 : 0}|${c.burned ? 1 : 0}|${c.phased ? 1 : 0}|${c.woven ? 1 : 0}|${c.plagueId || ''}`);
    });
    (nextSnap?.components || []).forEach(c => {
      if (c?.k) nextMap.set(c.k, `${c.color || ''}|${c.locked ? 1 : 0}|${c.burned ? 1 : 0}|${c.phased ? 1 : 0}|${c.woven ? 1 : 0}|${c.plagueId || ''}`);
    });
    const keys = new Set([...prevMap.keys(), ...nextMap.keys()]);
    const coords = [];
    for (const k of keys) {
      if (prevMap.get(k) !== nextMap.get(k)) {
        const parts = k.split(',');
        const q = Number(parts[0]), r = Number(parts[1]);
        if (Number.isFinite(q) && Number.isFinite(r)) {
          coords.push({ q, r });
          if (coords.length >= limit) break;
        }
      }
    }
    return coords;
  }

  class SigilverseFlipBookClass {
    constructor() {
      this.active = false;
      this.frameIdx = -1;
      this._frames = [];
      this._liveSnap = null;
      this._liveWildMap = null;
      this._liveIsMatSel = false;
      this._lastAppliedSnap = null;
    }

    isOpen() {
      return !!this.active;
    }

    _buildFrames() {
      const tlm = global.TurnLogManager;
      if (!tlm) return [];
      const frames = [];
      if (tlm.baseSnap) frames.push(tlm.baseSnap);
      const log = Array.isArray(tlm.hostLog) ? tlm.hostLog : [];
      const maxViewed = Number(tlm.lastViewedSeq) || 0;
      const hasPending = !!tlm.hasPendingEntries?.();
      for (let i = 0; i < log.length; i++) {
        const e = log[i];
        if (hasPending && typeof e?.seq === 'number' && e.seq > maxViewed) continue;
        const snap = e?.postEnd || e?.preEnd;
        if (snap) frames.push(snap);
      }
      return frames;
    }

    _hasBlockingMode() {
      const g = global.GameState;
      if (!g) return true;
      if (
        global.StatCanvas?.isOpen?.() || global.GameSettingsCanvas?.isOpen?.() ||
        global.CanvasHub?.isOpen?.() || global.SigilNookCanvas?.isOpen?.() ||
        global.SigilEmblemStudio?.isOpen?.() || global.RoomStatCanvas?.isOpen?.() ||
        global.TurnConfirmPopup?.isOpen?.() || global.GameSettingsRenamePopup?.isOpen?.() ||
        (global.HexUIEngine?.studioOverlay && global.HexUIEngine.studioOverlay.visible)
      ) return true;
      if (global.UISidebarDeck?.state?.rightSidebarActiveCol > 0) return true;
      if (
        g.inSigilStage || g.inWarpMode || g.inChargeMode || g.inShiftMode ||
        g.inArchMode || g.inStoreMode || g.inFormMode || g.inSeekMode ||
        g.inSpellOverflow || global.SpellShift?.inShiftMode || global.SpellWarp?.inWarpMode ||
        global.SpellCharge?.isMimicking ||
        (g.activeMaterialMod === 'weave' && ((g.weaveStep || 0) > 0 || (global.SpellWeave?.placedTiles?.length || 0) > 0))
      ) return true;
      return false;
    }

    hasHistory() {
      const tlm = global.TurnLogManager;
      if (!tlm || !Array.isArray(tlm.hostLog) || tlm.hostLog.length === 0) return false;
      if (!tlm.hasPendingEntries?.()) return true;
      const maxViewed = Number(tlm.lastViewedSeq) || 0;
      return tlm.hostLog.some(e => e && (typeof e.seq !== 'number' || e.seq <= maxViewed));
    }

    canEnter() {
      const g = global.GameState;
      const tlm = global.TurnLogManager;
      if (this.active || !g || !tlm) return false;
      if (!g.matchStarted || g.isMatchStarting || g.isMatchEnding || g.isSequentialPlacing) return false;
      if (global.TurnManager?.isEndingTurn || global.TurnManager?.isStartingTurn) return false;
      if (global.TurnLogPlayer?.active) return false;
      if (global.SpellManager?.isTurnTransitionBusy?.()) return false;
      if (this._hasBlockingMode()) return false;
      if (global.UndoManager?.getUndoNavState?.()?.active) return false;
      if (!this.hasHistory()) return false;
      const frames = this._buildFrames();
      return frames.length > 0;
    }

    canStepBackward() {
      if (!this.active) return this.canEnter();
      return this.frameIdx > 0;
    }

    _triggerDiffRipple(prevSnap, nextSnap) {
      if (!prevSnap || !nextSnap || !global.BoardRippleRenderer?.triggerPlacementRipple) return;
      const coords = parseChangedCoords(prevSnap, nextSnap, 10);
      if (coords.length > 0) {
        global.BoardRippleRenderer.triggerPlacementRipple(coords, '#38bdf8', {
          profile: 'single',
          bands: 1,
          maxRadius: 180
        });
      }
    }

    _applyFrame(targetIdx, silent = false) {
      if (!this.active || !this._frames.length) return false;
      const clamped = Math.max(0, Math.min(this._frames.length - 1, Math.floor(Number(targetIdx) || 0)));
      const prev = this._lastAppliedSnap;
      const snap = this._frames[clamped];
      if (!snap) return false;

      this.frameIdx = clamped;
      this._lastAppliedSnap = snap;
      global.TurnLogManager?.applyLogSnapshot?.(snap, { skipRender: true });
      if (!silent && prev) this._triggerDiffRipple(prev, snap);
      if (!silent) global.AudioSynth?.playClick?.();
      global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
      global.BoardRenderer?.render?.();
      return true;
    }

    stepBackward() {
      const tlm = global.TurnLogManager;
      if (!tlm) return false;

      if (!this.active) {
        if (!this.canEnter()) return false;
        const liveSnap = tlm.captureLogSnapshot('LIVE');
        const frames = this._buildFrames();
        while (frames.length > 0 && tlm.areSnapshotsEqual?.(frames[frames.length - 1], liveSnap)) {
          frames.pop();
        }
        if (frames.length === 0) return false;

        const sr = global.SigilResolver;
        this._liveSnap = liveSnap;
        this._liveWildMap = sr?.savedWildSelections
          ? new Map(Array.from(sr.savedWildSelections.entries()).map(([k, v]) => [k, { ...v }]))
          : null;
        this._liveIsMatSel = !!global.GameState?.isMaterialSelected;
        this._frames = frames;
        this._lastAppliedSnap = liveSnap;
        this.active = true;
        return this._applyFrame(frames.length - 1, false);
      }

      if (this.frameIdx <= 0) return false;
      return this._applyFrame(this.frameIdx - 1, false);
    }

    stepForward() {
      if (!this.active) return false;
      if (this.frameIdx + 1 < this._frames.length) {
        return this._applyFrame(this.frameIdx + 1, false);
      }
      return this.exit(false);
    }

    stepBackwardBy(steps = 6) {
      if (!this.active || this.frameIdx <= 0) return false;
      const n = Math.max(1, Math.round(steps) || 1);
      const target = Math.max(0, this.frameIdx - n);
      if (target === this.frameIdx) return false;
      return this._applyFrame(target, false);
    }

    stepForwardBy(steps = 6) {
      if (!this.active) return false;
      const n = Math.max(1, Math.round(steps) || 1);
      const target = this.frameIdx + n;
      if (target >= this._frames.length) {
        return this.exit(false);
      }
      return this._applyFrame(target, false);
    }

    jumpStartOrEnd() {
      if (!this.active) return false;
      if (this.frameIdx <= 0) {
        return this.exit(false);
      }
      return this._applyFrame(0, false);
    }

    exit(silent = false) {
      if (!this.active) return false;
      const prev = this._lastAppliedSnap;
      const live = this._liveSnap;
      const wildMap = this._liveWildMap;
      const wasMatSel = this._liveIsMatSel;

      this.active = false;
      this.frameIdx = -1;
      this._frames = [];
      this._liveSnap = null;
      this._liveWildMap = null;
      this._lastAppliedSnap = null;

      if (global.SigilResolver && wildMap) {
        global.SigilResolver.savedWildSelections = wildMap;
      }
      if (live) {
        global.TurnLogManager?.applyLogSnapshot?.(live, { skipStats: true, skipRender: true });
      }
      if (global.GameState) {
        global.GameState.isMaterialSelected = wasMatSel;
      }
      if (!silent && prev && live) {
        this._triggerDiffRipple(prev, live);
      }
      global.UIDeckSync?.syncNativeStatPodWithGameState?.();
      global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
      global.BoardRenderer?.render?.();
      if (!silent) global.AudioSynth?.playClick?.();
      return true;
    }
  }

  const instance = new SigilverseFlipBookClass();
  global.SigilverseFlipBookClass = SigilverseFlipBookClass;
  global.SigilverseFlipBook = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Sigilverse_Flip_Book', instance);
})(typeof window !== 'undefined' ? window : this);
