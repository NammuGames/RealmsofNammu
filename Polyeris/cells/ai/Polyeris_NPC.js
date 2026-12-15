/**
 * @fileoverview Polyeris/cells/Polyeris_NPC.js - Live Polyeris NPC Controller (Set_87 Era 4 Grand Champion)
 * @description Bridges live PolyerisState / PolyerisRules / PolyerisTurnFX to the evolved 18-gene
 * zero-GC PolyerisNPCScratch + PolyerisNPCAltGenes + PolyerisNPCBrain (Levels 1-6, all 10 engine fixes).
 * Bard pairing/splits, castling, promotions, home-zone recruiting, and 27-pt Emergency King Rescue.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const MODE_NAMES = Object.freeze(['single', 'pair', 'piece_only', 'bard_only']);

  class PolyerisNPCClass {
    constructor() {
      this._timer = null;
      this._busy = false;
      this._scratch = null;
      this._brain = null;
    }

    _ensureEngine() {
      if (!this._scratch && global.PolyerisNPCScratch?.PolyerisNPCScratchBoard) {
        this._scratch = new global.PolyerisNPCScratch.PolyerisNPCScratchBoard();
      }
      if (!this._brain && global.PolyerisNPCBrainClass) {
        this._brain = new global.PolyerisNPCBrainClass();
      }
      return !!(this._scratch && this._brain);
    }

    cancel() {
      if (this._timer) {
        clearTimeout(this._timer);
        this._timer = null;
      }
      this._busy = false;
    }

    scheduleIfNeeded(delayMs = 420) {
      this.cancel();
      const net = global.NetworkP2PManager;
      if (net?.isConnected?.() && net.role !== 'host') return false;
      const st = global.PolyerisState;
      const rules = global.PolyerisRules;
      if (!st || !rules || !st.gameStarted || st.gameOver) return false;
      if (global.PolyerisMenuAndHUD?.isOpen?.() || global.PolyerisRenderer?.isRotating?.() || global.PolyerisRenderer?.isInFlipBook?.()) return false;

      const cur = st.getCurrentPlayer();
      if (!cur || cur.eliminated || !cur.isNpc) return false;

      this._timer = setTimeout(() => {
        this._timer = null;
        this._executeTurnStep();
      }, Math.max(120, delayMs));
      return true;
    }

    _pickSafestHomeTile(validTiles, ownerSlot, state, rules) {
      if (!validTiles || !validTiles.length) return null;
      let best = validTiles[0], bestScore = -Infinity;
      for (let i = 0; i < validTiles.length; i++) {
        const k = validTiles[i], t = state.tiles.get(k);
        let sc = (t?.depth || 1) * 2;
        for (let p = 0; p < state.players.length; p++) {
          const pl = state.players[p];
          if (pl.slotIdx !== ownerSlot && !pl.eliminated && rules.isSquareAttackedBy(k, pl.slotIdx, state)) { sc -= 40; break; }
        }
        sc += Math.random() * 1.5;
        if (sc > bestScore) { bestScore = sc; best = k; }
      }
      return best;
    }

    _matchLiveMove(act, moves, geo) {
      if (!act || !moves.length || act.from < 0 || act.to < 0) return null;
      const fromKey = geo.idxToKey[act.from];
      const toKey = geo.idxToKey[act.to];
      const modeStr = MODE_NAMES[(act.meta >> 4) & 3] || 'single';
      const wantCastle = (act.meta & 512) !== 0;
      const wantJoin = (act.meta & 256) !== 0;
      const wantEP = (act.meta & 128) !== 0;

      // Pass 1: exact match on (fromKey, toKey, moveMode, flags)
      for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
        if (m.fromKey === fromKey && m.toKey === toKey && m.moveMode === modeStr &&
            !!m.isCastling === wantCastle && !!m.isJoin === wantJoin && !!m.isEnPassant === wantEP) {
          return m;
        }
      }
      // Pass 2: match on (fromKey, toKey, moveMode)
      for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
        if (m.fromKey === fromKey && m.toKey === toKey && m.moveMode === modeStr) return m;
      }
      // Pass 3: match on (fromKey, toKey)
      for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
        if (m.fromKey === fromKey && m.toKey === toKey) return m;
      }
      return null;
    }

    _commitRecruitAction(chosenType, placeKey, cur, isRescue, st, rules, fx) {
      const spec = { ownerSlot: cur.slotIdx, chosenType, tileKey: placeKey, isEmergencyRescue: isRescue };
      if (fx?.playRecruitCommit) {
        fx.playRecruitCommit(spec, () => {
          this._busy = false;
          rules.executeRecruit(chosenType, placeKey, st);
          this._finishNpcAction(false);
        }, { playFullSpawn: true });
        return true;
      }
      rules.executeRecruit(chosenType, placeKey, st);
      if (isRescue) global.AudioSynth?.playReward?.();
      else global.AudioSynth?.playConfirm?.();
      this._finishNpcAction(false);
      return false;
    }

    _executeTurnStep() {
      const st = global.PolyerisState;
      const rules = global.PolyerisRules;
      const ren = global.PolyerisRenderer;
      const fx = global.PolyerisTurnFX;
      if (!st || !rules || st.gameOver || this._busy) return;
      if (global.PolyerisMenuAndHUD?.isOpen?.() || fx?.isBusy?.() || ren?.isRotating?.() || ren?.isInFlipBook?.()) return;

      const cur = st.getCurrentPlayer();
      if (!cur || cur.eliminated || !cur.isNpc) return;

      this._busy = true;
      const level = Math.max(1, Math.min(6, cur.npcLevel || 3));
      const profileOverride = (cur.npcPersonality && global.PolyerisNPCPersonality)
        ? global.PolyerisNPCPersonality.getEffectiveProfile(level, cur.npcPersonality)
        : null;
      let asyncFX = false;

      try {
        // A. Pending Promotion Choice (promotes in place)
        if (st.pendingPromotion && st.pendingPromotion.ownerSlot === cur.slotIdx) {
          const pp = st.pendingPromotion;
          const sorted = [...pp.options].sort((a, b) => st.getPieceValue(b) - st.getPieceValue(a));
          rules.executePromotion(sorted[0], null, st);
          global.AudioSynth?.playReward?.();
          this._finishNpcAction(false);
          return;
        }

        // B. Emergency Succession: Direct King Spawn (27 pts, un-threatened open home tiles only)
        if (st.pendingEmergencyRescue && st.pendingEmergencyRescue.ownerSlot === cur.slotIdx) {
          const validTiles = st.pendingEmergencyRescue.validTiles || rules.getValidHomePlacementTiles('king', cur.slotIdx, st);
          let tile = null;
          if (this._ensureEngine()) {
            this._scratch.syncFromLiveState(st);
            const act = this._brain.chooseAction(this._scratch, cur.slotIdx, level, profileOverride);
            if (act && (act.meta & 4096) !== 0 && act.to >= 0) {
              const cand = this._scratch.geo.idxToKey[act.to];
              if (validTiles.includes(cand)) tile = cand;
            }
          }
          if (!tile) tile = this._pickSafestHomeTile(validTiles, cur.slotIdx, st, rules);
          if (tile) {
            asyncFX = this._commitRecruitAction('king', tile, cur, true, st, rules, fx);
            return;
          }
          rules.declineEmergencyRescue(st);
          this._finishNpcAction(false);
          return;
        }

        // C. Evolved Set_87 Decision (Sync live state -> Zero-GC Scratch -> 18-Gene Era 4 Brain)
        let chosenMove = null;
        let desiredPromo = null;
        let recruitChoice = null;

        if (this._ensureEngine()) {
          this._scratch.syncFromLiveState(st);
          const act = this._brain.chooseAction(this._scratch, cur.slotIdx, level, profileOverride);
          if (act) {
            const S = global.PolyerisNPCScratch;
            if ((act.meta & 2048) !== 0) {
              const pName = S.PIECE_NAMES[act.meta & 15];
              const tileKey = act.to >= 0 ? this._scratch.geo.idxToKey[act.to] : null;
              if (pName && tileKey) {
                const validTiles = rules.getValidHomePlacementTiles(pName, cur.slotIdx, st);
                if (validTiles.includes(tileKey)) {
                  recruitChoice = { type: pName, tileKey };
                } else if (validTiles.length > 0) {
                  recruitChoice = { type: pName, tileKey: this._pickSafestHomeTile(validTiles, cur.slotIdx, st, rules) };
                }
              }
            } else {
              const moves = rules.getAllLegalMoves(cur.slotIdx, st);
              chosenMove = this._matchLiveMove(act, moves, this._scratch.geo);
              const promoId = (act.meta >> 13) & 15;
              if (promoId > 0) desiredPromo = S.PIECE_NAMES[promoId] || null;
              if (!chosenMove && moves.length > 0) chosenMove = moves[0];
            }
          }
        }

        // Fallback safety if engine unavailable or returned null while legal actions exist
        if (!recruitChoice && !chosenMove) {
          const moves = rules.getAllLegalMoves(cur.slotIdx, st);
          if (moves.length > 0) {
            chosenMove = moves[0];
          } else {
            const recruits = rules.getRecruitableTypes(cur.slotIdx, st);
            if (recruits.length > 0) {
              const topType = [...recruits].sort((a, b) => st.getPieceValue(b) - st.getPieceValue(a))[0];
              const tiles = rules.getValidHomePlacementTiles(topType, cur.slotIdx, st);
              const placeKey = this._pickSafestHomeTile(tiles, cur.slotIdx, st, rules);
              if (placeKey) recruitChoice = { type: topType, tileKey: placeKey };
            }
          }
        }

        if (recruitChoice && recruitChoice.tileKey) {
          asyncFX = this._commitRecruitAction(recruitChoice.type, recruitChoice.tileKey, cur, false, st, rules, fx);
          return;
        }

        if (chosenMove) {
          const mv = chosenMove;
          const commitMove = () => {
            const res = rules.executeMove(mv, st);
            if (res?.migration) ren?.invalidateBackground?.();
            if (res?.status === 'pending_promotion' && st.pendingPromotion?.ownerSlot === cur.slotIdx) {
              const opts = st.pendingPromotion.options || [];
              const pick = (desiredPromo && opts.includes(desiredPromo))
                ? desiredPromo
                : [...opts].sort((a, b) => st.getPieceValue(b) - st.getPieceValue(a))[0];
              rules.executePromotion(pick, null, st);
              global.AudioSynth?.playReward?.();
            }
            this._finishNpcAction(false);
          };
          if (fx?.playMoveCommit) {
            asyncFX = true;
            fx.playMoveCommit(mv, () => {
              this._busy = false;
              commitMove();
            });
            return;
          }
          commitMove();
          return;
        }
      } finally {
        if (!asyncFX) this._busy = false;
      }
    }

    _finishNpcAction(fastFollowup = false) {
      const ren = global.PolyerisRenderer;
      const st = global.PolyerisState;
      const fx = global.PolyerisTurnFX;
      if (st?._pendingCheckmateCaptures?.length > 0 && fx?.playPendingCheckmates) {
        ren?.clearSelection?.();
        ren?.invalidateBackground?.();
        global.PolyerisMenuAndHUD?.syncAll?.();
        fx.playPendingCheckmates(st, () => this._finishNpcAction(fastFollowup));
        return;
      }
      ren?.clearSelection?.();
      ren?.invalidateBackground?.();
      ren?.syncCheckLockState?.();
      ren?.ensureValidCursor?.(true);
      ren?.syncViewToActivePlayer?.(false);
      global.PolyerisMenuAndHUD?.syncAll?.();
      if (st?.gameOver) {
        if (st.endReason === 'draw') global.AudioSynth?.playGameOver?.();
        else global.AudioSynth?.playReward?.();
        global.PolyerisEndMatch?.scheduleVictoryPopup?.();
        return;
      }
      this.scheduleIfNeeded(fastFollowup ? 260 : 460);
    }
  }

  const instance = new PolyerisNPCClass();
  global.PolyerisNPCClass = PolyerisNPCClass;
  global.PolyerisNPC = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_NPC', instance);
})(typeof window !== 'undefined' ? window : this);
