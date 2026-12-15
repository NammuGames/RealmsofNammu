/**
 * @fileoverview Sigilverse/cells/core/Turn_Phases.js - Damage, Last Breath, End-Turn Settlement & Start-Turn Pipeline
 * @description Extends TurnManagerClass.prototype with overhang damage, Last Breath auto-heal resolution,
 *   End-Turn settlement, and Start-Turn phases (disease growth, playfield spawns, expirations, tray refill).
 */

(function(global) {
  'use strict';

  const proto = global.TurnManagerClass?.prototype;
  if (!proto) {
    console.error('[Turn_Manager_1.2] TurnManagerClass is not defined. Ensure Turn_Manager_1.0.js is loaded first.');
    return;
  }

  /**
   * Resolves pending off-board overhang damage and Last Breath mode at End of Turn.
   * If damage would reduce HP <= 0, auto-casts available Heal spells (PPB)
   * from newly forged spells and the existing spellbook until HP > 0.
   * If insufficient Heal spells exist, triggers Game Over immediately.
   * @param {Array<Object>} newlyForgedSpells - Spells forged during this turn's alignments
   * @param {number|null} [explicitDamage=null] - Precomputed damage from sequential damage phase
   * @returns {boolean} True if player survived, false if Game Over
   */
  proto.resolveLastBreathAndDamage = function(newlyForgedSpells = [], explicitDamage = null) {
    const state = global.GameState;
    if (!state) return false;

    let totalDamage = 0;
    if (explicitDamage !== null && explicitDamage !== undefined) {
      totalDamage = explicitDamage;
    } else {
      const damageTiles = state.activeDamageTiles ? [...state.activeDamageTiles] : [];
      const offBoardPlacedPlagues = damageTiles.filter(t => !t.plagueShapeId && (t.isPlacedPlague || t.color === 'disease'));
      offBoardPlacedPlagues.forEach(() => {
        global.MatchOrchestrator?.spawnComponentRandomly?.(state, 'disease', state.round);
      });
      const playerOverhangTiles = damageTiles.filter(t => !t.plagueShapeId && !t.isPlacedPlague && t.color !== 'disease');
      const offBoardCount = playerOverhangTiles.length;

      // 1. Covered Normal Components: Deal 1 damage each and remove the covered component
      let coveredCount = 0;
      if (state.board) {
        for (const tile of state.board.values()) {
          if (tile && tile.coveredComponent) {
            coveredCount++;
            tile.coveredComponent = null;
          }
        }
      }

      // 2. Off-Board Plague Shapes (persist off-board across turns until purged or slithered back on-board)
      let offBoardPlagueDamage = 0;
      if (global.ComponentDisease && global.ComponentDisease.shapes) {
        for (const shape of global.ComponentDisease.shapes.values()) {
          if (shape.offBoard) offBoardPlagueDamage += 1;
        }
      }
      totalDamage = offBoardCount + coveredCount + offBoardPlagueDamage;
    }
    // Keep persistent off-board plague segments; clear player overhang & already-teleported placed-plague entries
    state.activeDamageTiles = (state.activeDamageTiles || []).filter(d => !!d.plagueShapeId);
    const pendingHeal = state.pendingHeal || 0;
    state.pendingHeal = 0; // Clear staged pending heal as it resolves into net vitality
    let netHp = state.hp + pendingHeal - totalDamage;

    const overflow = state.overflowSpells || [];
    if (netHp <= 0) {
      // Last Breath triggered! Auto-cast available Heal spells (Overflow FIRST, then Spellbook)
      let autoHealCount = 0;

      // 1. Consume overflow Heal spells first
      while (netHp <= 0) {
        const ofIdx = overflow.findIndex(s => s.formula === 'PPB' || s.name?.toLowerCase() === 'heal');
        if (ofIdx === -1) break;
        overflow.splice(ofIdx, 1); netHp += 4; autoHealCount++;
      }

      // 2. Then consume permanent spellbook Heal charges if still <= 0
      if (netHp <= 0) {
        const bookHeal = state.spellbook.find(s => s.formula === 'PPB' || s.name?.toLowerCase() === 'heal');
        while (netHp <= 0 && bookHeal && (bookHeal.charges || 0) > 0) { bookHeal.charges--; netHp += 4; autoHealCount++; }
      }

      if (netHp <= 0) {
        state.hp = 0;
        global.MatchOrchestrator?.saveActivePlayerFromState?.(state);
        global.AudioSynth?.playClick?.();
        const pName = state.getActivePlayer?.()?.name || `Player ${state.currentPlayerId || 1}`;
        state.showToast(`💀 ${pName} vitality depleted (0 HP)!`);
      } else {
        // Survived via Last Breath
        state.hp = Math.min(state.maxHp, netHp);
        global.AudioSynth?.playDetonate?.();
        state.showToast(`🛡️ LAST BREATH SURVIVED! Auto-cast ${autoHealCount} Heal spell(s). HP restored to ${state.hp}.`);
      }
    } else {
      state.hp = Math.min(state.maxHp, netHp);
    }

    // Convert all remaining overflow spells to 1 bonus point each
    const remainingOverflow = overflow.length;
    const creditedOverflow = state._creditedOverflowPts || 0;
    const uncreditedOverflow = Math.max(0, remainingOverflow - creditedOverflow);
    state._creditedOverflowPts = 0;
    if (remainingOverflow > 0) {
      if (uncreditedOverflow > 0) {
        if (global.NativeStatPod?.awardArrivedScorePoint) global.NativeStatPod.awardArrivedScorePoint(uncreditedOverflow);
        else state.score += uncreditedOverflow;
      }
      state.roundBonusPoints = (state.roundBonusPoints || 0) + remainingOverflow;
      state.showToast(`✨ Overflow Bonus: +${remainingOverflow} PTS from ${remainingOverflow} surplus spell(s)!`);
      state.overflowSpells = [];
    }

    global.MatchOrchestrator?.saveActivePlayerFromState?.(state);
    state.syncUI();
    return true;
  };

  /**
   * Orchestrates the multi-stage Damage Step animations at End of Turn:
   * 1-3. Covered normal components, off-board disease shapes, and off-board normal components
   *      sorted together by tile ID and launched with Resonance stagger cadence (3 H-Beats base,
   *      12 H-Beats max start span), each spawning a floating Damage Token.
   * 4. Placed off-board disease tokens despawn and respawn onto the board with disease slither animation.
   * 5. All floating Damage Tokens drift simultaneously to the center of the HP Sub-Pod.
   * 6. Damage is applied, Last Breath is evaluated, and round advances.
   */
  proto.startDamagePhase = function(newlyForgedSpells = []) {
    const state = global.GameState;
    if (!state) return;
    const rr = global.BoardRippleRenderer;

    // Collect all Damage-Token-spawning events into one unified, tileId-sorted set
    const damageEvents = [];
    if (state.board) {
      for (const tile of state.board.values()) {
        const covered = tile?.coveredComponent || (tile?.underneath?.color && tile.underneath.color !== 'disease' ? tile.underneath : null);
        if (tile && tile.color === 'disease' && covered) {
          const tileId = global.HexMath?.getTileId?.(tile.q, tile.r) ?? 9999;
          damageEvents.push({ kind: 'cover', tileId, entry: { tile, q: tile.q, r: tile.r, tileId, covered } });
        }
      }
    }

    if (global.ComponentDisease?.shapes) {
      for (const shape of global.ComponentDisease.shapes.values()) {
        if (shape.offBoard) {
          const firstC = shape.components?.[0];
          const tileId = firstC ? (global.HexMath?.getTileId?.(firstC.q, firstC.r) ?? 9999) : 9999;
          damageEvents.push({ kind: 'offBoardShape', tileId, shape });
        }
      }
    }

    const damageTiles = state.activeDamageTiles ? [...state.activeDamageTiles] : [];
    const offBoardNormals = damageTiles.filter(t => !t.plagueShapeId && !t.isPlacedPlague && t.color !== 'disease');
    offBoardNormals.forEach(t => {
      const tileId = global.HexMath?.getTileId?.(t.q, t.r) ?? 9999;
      t.tileId = tileId;
      damageEvents.push({ kind: 'offBoardNormal', tileId, entry: t });
    });
    damageEvents.sort((a, b) => a.tileId - b.tileId);

    // 4. Placed off-board disease tokens (slither onto board, no damage token)
    const offBoardPlacedPlagues = damageTiles.filter(t => !t.plagueShapeId && (t.isPlacedPlague || t.color === 'disease'));

    const totalDamageCount = damageEvents.length;
    const totalSteps = totalDamageCount + offBoardPlacedPlagues.length;

    if (totalSteps === 0) {
      const survived = this.resolveLastBreathAndDamage(newlyForgedSpells, 0);
      if (survived) this.completeRoundAdvancement();
      return;
    }

    state.cameraLocked = true;

    // STEPS 1-3: Unified Damage Token spawn set with Resonance stagger cadence (3 H-Beats base, 12 H-Beats max span)
    const runDamageEvents = (onDone) => {
      const count = damageEvents.length;
      if (count === 0) {
        onDone();
        return;
      }
      const h1Sec = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
      const stepBeats = count <= 1 ? 0 : (((count - 1) * 3 > 12) ? (12 / (count - 1)) : 3);
      const stepMs = stepBeats * h1Sec * 1000;
      let completedCount = 0;
      const finishOne = () => { if (++completedCount >= count) onDone(); };

      damageEvents.forEach((ev, i) => {
        const launch = () => {
          if (ev.kind === 'cover') {
            const entry = ev.entry;
            if (rr?.playCoverDamageAnimation) {
              rr.playCoverDamageAnimation(entry, () => {
                if (entry.tile) entry.tile.coveredComponent = null;
                finishOne();
              });
            } else {
              if (entry.tile) entry.tile.coveredComponent = null;
              finishOne();
            }
          } else if (ev.kind === 'offBoardShape') {
            const shape = ev.shape;
            if (rr?.playOffBoardDiseaseDamageAnimation) {
              rr.playOffBoardDiseaseDamageAnimation(shape, () => {
                finishOne();
              });
            } else {
              finishOne();
            }
          } else {
            const entry = ev.entry;
            if (rr?.playOffBoardComponentDamageAnimation) {
              rr.playOffBoardComponentDamageAnimation(entry, () => {
                state.activeDamageTiles = (state.activeDamageTiles || []).filter(d => !(d.q === entry.q && d.r === entry.r));
                finishOne();
              });
            } else {
              state.activeDamageTiles = (state.activeDamageTiles || []).filter(d => !(d.q === entry.q && d.r === entry.r));
              finishOne();
            }
          }
        };
        if (i === 0) launch();
        else setTimeout(launch, i * stepMs);
      });
    };

    // STEP 4: Placed Plagues Slither onto Board
    let pIdx = 0;
    const runPlacedPlagues = (onDone) => {
      if (pIdx < offBoardPlacedPlagues.length) {
        const plague = offBoardPlacedPlagues[pIdx++];
        const vacant = global.MatchOrchestrator?.getVacantBoardTiles ? global.MatchOrchestrator.getVacantBoardTiles(state) : [];
        if (vacant.length > 0 && rr?.playSlitherAnimation) {
          const target = vacant[Math.floor(Math.random() * vacant.length)];
          rr.playSlitherAnimation(
            { q: plague.q, r: plague.r },
            { q: target.q, r: target.r },
            'disease',
            () => {
              global.ComponentDisease?.initPlagueShape?.(target.q, target.r, true, state.round);
              if (target.tile) { target.tile.color = 'disease'; target.tile.sigilId = null; }
              state.activeDamageTiles = (state.activeDamageTiles || []).filter(d => !(d.q === plague.q && d.r === plague.r));
              if (global.AudioSynth?.playDiseaseGrow) global.AudioSynth.playDiseaseGrow();
              runPlacedPlagues(onDone);
            },
            () => {
              state.activeDamageTiles = (state.activeDamageTiles || []).filter(d => !(d.q === plague.q && d.r === plague.r));
            }
          );
        } else {
          global.MatchOrchestrator?.spawnComponentRandomly?.(state, 'disease', state.round);
          state.activeDamageTiles = (state.activeDamageTiles || []).filter(d => !(d.q === plague.q && d.r === plague.r));
          runPlacedPlagues(onDone);
        }
      } else {
        onDone();
      }
    };

    // STEP 5: Damage Tokens Drift
    const runDamageDrift = () => {
      const hasDmg = Array.isArray(rr?.persistentDamageTokens) && rr.persistentDamageTokens.length > 0;
      if (global.LastBreathManager?.isLastBreathActive?.(state, totalDamageCount)) {
        global.LastBreathManager.executeLastBreathSequence(state, newlyForgedSpells, () => {
          this.completeRoundAdvancement();
        });
        return;
      }
      if (hasDmg && rr?.startDamageTokensDrift) {
        const beatMs = global.H_TIMING?.TWO_BEATS_MS ?? (2000 * Math.pow(12, 8) / 1420405751.768);
        setTimeout(() => {
          rr.startDamageTokensDrift((appliedDamage = 0) => {
            state.cameraLocked = false;
            const remainingDamage = Math.max(0, totalDamageCount - (appliedDamage || 0));
            const survived = this.resolveLastBreathAndDamage(newlyForgedSpells, remainingDamage);
            if (survived) this.completeRoundAdvancement();
          });
        }, beatMs);
      } else {
        state.cameraLocked = false;
        const survived = this.resolveLastBreathAndDamage(newlyForgedSpells, totalDamageCount);
        if (survived) this.completeRoundAdvancement();
      }
    };

    runDamageEvents(() => {
      runPlacedPlagues(() => {
        runDamageDrift();
      });
    });
  };

  // Register with global Roll Call

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';

  const proto = global.TurnManagerClass?.prototype;
  if (!proto) {
    console.error('[Turn_Manager_1.3] TurnManagerClass is not defined. Ensure Turn_Manager_1.0.js is loaded first.');
    return;
  }

  /**
   * Finalizes the outgoing player's End-Turn (replenishes tray, rotates active player/round,
   * clears turn modifiers) and stops cleanly before the next player's Start-Turn.
   */
  proto.completeRoundAdvancement = function() {
    const state = global.GameState;
    if (!state) return;

    // Clear undo history and capture settled Post-End board + stats before rotating active player/round
    global.UndoManager?.clearTurnHistory?.();
    global.TurnLogManager?.capturePostEndSnapshot?.();

    const finalizeAdvancement = () => {
      if (!state.matchStarted && !state.gameOver) return;

      // Replenish queue, advance active player in roster, and increment round when wrapping to Player 1
      if (global.MatchOrchestrator?.advanceTurnAndRound) {
        const res = global.MatchOrchestrator.advanceTurnAndRound(state);
        if (res.matchEnded) {
          if (!state.isMatchEnding) this.isEndingTurn = false;
          this.isStartingTurn = false;
          state.turnPhase = 'MID_TURN';
          global.TurnLogManager?.finishLocalEndTurn?.({ nextPlayerIndex: state.activePlayerIndex, nextRound: state.round });
          global.NetworkP2PManager?.onTurnAdvancementComplete?.();
          state.syncUI();
          global.BoardRenderer?.render?.();
          return;
        }
      } else {
        state.round++;
        state.refillTray();
      }

      global.TurnLogManager?.finishLocalEndTurn?.({ nextPlayerIndex: state.activePlayerIndex, nextRound: state.round });

      // Lock mid-turn inputs at settled Post-End state until the active player runs startPlayerTurn()
      this.isEndingTurn = false;
      state.turnPhase = 'START_TURN';
      state.placedThisTurn = true;
      state.isMaterialSelected = false;
      state.selectedTrayIndex = 0;
      state.selectedRotation = 0;
      state.upDownAxisState = 0;
      state.placementCursor = { q: 0, r: 0 };
      state.inSigilStage = false;
      state.activeMaterialMod = null;
      state.roundBonusPoints = 0;
      state.pendingHeal = 0;

      // Retain un-resonated Arch pseudo-sigil zones on the board until they resonate
      if (global.SpellArch) { global.SpellArch.isPlaced = false; global.SpellArch.placedCenter = null; global.SpellArch.inArchMode = false; }
      global.SpellWeave?.reset?.();

      const net = global.NetworkP2PManager;
      const isOnline = !!net?.isConnected?.();
      const isLocalTurnNow = !isOnline || net.isLocalPlayersTurn();

      if (!isLocalTurnNow) {
        // Outgoing player stops at their settled Post-End board; incoming player runs Start-Turn on their device
        global.POVManager?.onTurnStarted?.(state.activePlayerIndex || 0);
        net.onTurnAdvancementComplete?.();
        state.syncUI();
        global.UICardsDeck?.syncMaterialsQueueColumn?.();
        global.UICardsDeck?.syncSpellbookColumn?.();
        global.BoardRenderer?.render?.();
        return;
      }

      // Local / same-device multi-seat: immediately run this player's Start-Turn phase
      this.startPlayerTurn();
    };

    finalizeAdvancement();
  };

  /**
   * Executes the active player's Start-Turn phase (Phases B through E):
   * Disease growth, playfield spawns, enchantment expirations, sigil re-evaluation,
   * tray unlock, and active material spawn animation.
   */
  proto.startPlayerTurn = function() {
    const state = global.GameState;
    const resolver = global.SigilResolver;
    if (!state || state.gameOver || this.isStartingTurn) return;
    if (global.TurnLogManager?.hasPendingEntries?.() || global.TurnLogPlayer?.active) return;

    this.isEndingTurn = false;
    this.isStartingTurn = true;
    state.turnPhase = 'START_TURN';
    state.placedThisTurn = true;
    state.isMaterialSelected = false;
    state.syncUI();
    global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
    global.BoardRenderer?.render?.();

    const onSpawnsAndGrowthFinished = () => {
      const currentPl = state.currentPlayerId || 1, expiringTiles = [];
      if (state.board) {
        for (const tile of state.board.values()) {
          if (tile.locked && (!tile.lockOwner || tile.lockOwner === currentPl)) expiringTiles.push({ q: tile.q, r: tile.r, color: '#c084fc', type: 'lock' });
          if (tile.burned && (!tile.burnOwner || tile.burnOwner === currentPl)) expiringTiles.push({ q: tile.q, r: tile.r, color: '#ef4444', type: 'burn' });
          if (tile.woven && (!tile.weaveOwner || tile.weaveOwner === currentPl)) expiringTiles.push({ q: tile.q, r: tile.r, color: '#fde047', type: 'weave' });
          if (tile.phased && (!tile.phaseOwner || tile.phaseOwner === currentPl)) expiringTiles.push({ q: tile.q, r: tile.r, color: '#2563eb', type: 'phase' });
        }
      }

      // Phase C: Commit tile modifier resets
      const commitPhaseC = () => {
        if (state.board) {
          for (const tile of state.board.values()) {
            if (tile.locked && (!tile.lockOwner || tile.lockOwner === currentPl)) { tile.locked = false; tile.lockOwner = null; }
            tile.weaveStep = null;
            if (tile.burned && (!tile.burnOwner || tile.burnOwner === currentPl)) { tile.burned = false; tile.burnOwner = null; }
            if (tile.woven && (!tile.weaveOwner || tile.weaveOwner === currentPl)) { tile.woven = false; tile.weaveOwner = null; }
            if (tile.phased && (!tile.phaseOwner || tile.phaseOwner === currentPl)) {
              if (tile.underneath) {
                tile.color = tile.underneath.color; tile.sigilId = tile.underneath.sigilId || null;
                tile.locked = tile.underneath.locked || false; tile.lockOwner = tile.underneath.lockOwner || null;
                if (tile.underneath.plagueId) tile.plagueId = tile.underneath.plagueId;
                tile.underneath = null;
              } else { tile.color = null; tile.sigilId = null; }
              tile.phased = false; tile.phaseOwner = null;
            }
          }
        }
        state.lockedTiles?.clear?.();
        if (state.board) {
          for (const [key, t] of state.board.entries()) { if (t.locked) state.lockedTiles?.add(key); }
        }
        state.weaveStep = 0; state.weavePlacedTiles = [];
        runPhaseD();
      };

      // Phase D: Re-evaluate sigils on refreshed board
      const runPhaseD = () => {
        const h3Sec = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * Math.pow(12, 8) / 1420405751.768);
        if (resolver && state.board) {
          resolver.evaluateSigils(state.board);
          resolver.resolveInitialSigils(state.board, { onComplete: runPhaseE, durationSec: h3Sec });
        } else {
          runPhaseE();
        }
      };

      // Phase E: Refill tray, unlock controls into MID_TURN, and spawn active material for its owner
      const runPhaseE = () => {
        this.isStartingTurn = false;
        this.isEndingTurn = false;
        state.turnPhase = 'MID_TURN';
        state.refillTray();
        state.placedThisTurn = false;
        state.isMaterialSelected = true;
        state.selectedTrayIndex = 0;
        state.selectedRotation = 0;
        state.upDownAxisState = 0;
        state.placementCursor = { q: 0, r: 0 };
        global.POVManager?.onTurnStarted?.(state.activePlayerIndex || 0);

        const activeMat = state.getActiveMaterial ? state.getActiveMaterial() : null;
        if (activeMat && activeMat.activeCoords && global.BoardRippleRenderer?.playMaterialSpawnPulse) {
          const coordsWithColors = activeMat.activeCoords.map(([dq, dr], idx) => ({
            q: (state.placementCursor?.q || 0) + dq,
            r: (state.placementCursor?.r || 0) + dr,
            color: activeMat.colors[idx] || 'blue'
          }));
          const h3Sec = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * Math.pow(12, 8) / 1420405751.768);
          global.BoardRippleRenderer.playMaterialSpawnPulse(coordsWithColors, () => {
            global.AudioSynth?.playMaterialBurst?.(4, 0, 0.5);
            state.syncUI();
            global.UICardsDeck?.syncSpellbookColumnWithGameState?.();
            global.BoardRenderer?.render?.();
          }, h3Sec);
        } else if (activeMat) {
          global.AudioSynth?.playMaterialBurst?.(4, 0, 0.5);
        }

        const pLabel = (state.playerCount > 1) ? `Player ${state.currentPlayerId || 1} • ` : '';
        state.showToast(`${pLabel}Round ${state.round} Begins`);
        state.syncUI();
        global.UICardsDeck?.syncMaterialsQueueColumn?.();
        global.UICardsDeck?.syncSpellbookColumn?.();
        global.UISidebars?.renderTrayUI?.();
        global.BoardRenderer?.render?.();
      };

      if (expiringTiles.length > 0 && global.BoardRippleRenderer?.playEnchantmentExpiration) {
        global.BoardRippleRenderer.playEnchantmentExpiration(expiringTiles, commitPhaseC);
      } else {
        commitPhaseC();
      }
    };

    // Phase B: Plague growth + Scheduled Playfield Blight & Luck
    const diseaseWave = global.ComponentDisease?.prepareTurnGrowth
      ? global.ComponentDisease.prepareTurnGrowth(state)
      : null;
    const spawnWave = (state.matchConfig && global.MatchOrchestrator?.prepareRoundSpawnsWave)
      ? global.MatchOrchestrator.prepareRoundSpawnsWave(state, state.round)
      : null;

    if (diseaseWave || spawnWave) {
      const combinedTasks = [...(diseaseWave?.tasks || []), ...(spawnWave?.tasks || [])];
      const finalizeWave = () => {
        diseaseWave?.finish?.();
        spawnWave?.finish?.();
        if (!state.matchConfig && global.ComponentDisease?.spawnBoardPlagueIfDue) {
          global.ComponentDisease.spawnBoardPlagueIfDue(state);
        }
        onSpawnsAndGrowthFinished();
      };
      if (combinedTasks.length > 0 && global.BoardRippleRenderer?.runStaggeredWave) {
        global.BoardRippleRenderer.runStaggeredWave(combinedTasks, finalizeWave);
      } else {
        combinedTasks.forEach(t => t(() => {}));
        finalizeWave();
      }
      return;
    }

    const runPlayfieldSpawns = () => {
      if (state.matchConfig && global.MatchOrchestrator) {
        global.MatchOrchestrator.spawnPlayfieldForRound(state, state.round, () => onSpawnsAndGrowthFinished());
      } else if (global.ComponentDisease?.spawnBoardPlagueIfDue) {
        global.ComponentDisease.spawnBoardPlagueIfDue(state);
        onSpawnsAndGrowthFinished();
      } else {
        onSpawnsAndGrowthFinished();
      }
    };

    if (global.ComponentDisease?.advanceTurnGrowth) {
      global.ComponentDisease.advanceTurnGrowth(state, () => runPlayfieldSpawns());
    } else {
      runPlayfieldSpawns();
    }
  };

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Turn_Phases', global.TurnManager);
})(typeof window !== 'undefined' ? window : this);
