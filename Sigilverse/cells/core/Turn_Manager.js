/**
 * @fileoverview Sigilverse/cells/core/Turn_Manager.js - End Turn Detonations & Spell Forging Pipeline
 * @description Consolidated Turn Manager (Step 1 unplaced scatter, Step 2 Arch finalization, Step 3 Burn/Phase destruction,
 *   Step 4 resonant sigil detonations & point cascade swarms, and Step 5 spellbook forging & overflow routing).
 */

(function(global) {
  'use strict';

  class TurnManagerClass {
    constructor() {
      this.isEndingTurn = false;
      this.isStartingTurn = false;
    }

    /**
     * Executes the End Turn sequence:
     * 0. 1 H-Beat pause after confirm (congruent with confirm popup collapse).
     * 1. Unplaced Material Scatter (if turn ended without piece placement).
     * 2. Arch Zone Finalization.
     * 3. Burn & Phase Disease Destruction (sequential, one disease body at a time).
     * 4. Resonant Detonations & Point Cascade.
     * 5. Spell Forging & Recharging.
     * 6. Off-Board Damage & Last Breath Survival.
     * 7. Round Advancement and player rotation.
     */
    endTurn() {
      const state = global.GameState;
      if (!state || state.gameOver || this.isEndingTurn || this.isStartingTurn || state.turnPhase === 'START_TURN') return false;
      this.isEndingTurn = true;
      state.turnPhase = 'END_TURN';
      state.isSequentialPlacing = true;
      global.TurnLogManager?.beginLocalEndTurn?.();
      state.syncUI();
      global.UICardsDeck?.syncSpellbookColumnWithGameState?.();

      const startEndTurnSteps = () => {
        // Step 2: Finalize Arch spell if placed
        if (state.inArchMode && global.SpellArch?.isPlaced) {
          global.SpellArch.finalizeArch();
        }

        // Step 3: Burn & Phase Disease Destruction, then non-disease Burns
        this.resolveStep3DiseaseAndBurn(state, () => {
          // Steps 4+: Resonant Detonations, Spell Forging, Damage & Last Breath
          this.resolveStep4AndTurnCompletion(state);
        });
      };

      const h1Ms = (global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768)) * 1000;
      setTimeout(() => {
        state.isSequentialPlacing = false;
        if (state.gameOver) { this.isEndingTurn = false; return; }
        // Step 1: Unplaced Material Scatter
        if (!state.placedThisTurn && global.MatchOrchestrator?.scatterUnplacedMaterial) {
          global.MatchOrchestrator.scatterUnplacedMaterial(state, startEndTurnSteps);
        } else {
          startEndTurnSteps();
        }
      }, h1Ms);
    }

    /**
     * Step 3: Burn & Phase Disease Destruction.
     * 1. Identifies all disease tokens under a Burn or Phase tile (pending destruction).
     * 2. Sorts by lowest tile position first, allowing strictly one entry per disease body.
     * 3. Plays sequential destruction animation per disease body (one at a time).
     * 4. Finalizes non-disease Burns and Burn-enhanced Arch zones before proceeding.
     */
    resolveStep3DiseaseAndBurn(state, onComplete) {
      if (!state || !state.board) {
        if (typeof onComplete === 'function') onComplete();
        return;
      }

      const hexMath = global.HexMath;
      const candidates = [];

      // Synchronize resonance state before querying Phase / Phase-Arch hits
      global.SigilResolver?.syncBoardSigilTiles?.(state.board);
      const resonantSigilIds = global.SigilResolver?.resonantSigils || new Set();
      const resonantArchZoneIds = global.SigilResolver?.resonantArchZoneIds || global.SigilEngine?.lastResonantArchZoneIds || new Set();
      const resonantPhaseTileKeys = new Set();
      if (resonantSigilIds.size > 0 && global.SigilResolver?.activeSigils) {
        global.SigilResolver.activeSigils.forEach(s => {
          if (resonantSigilIds.has(s.id) && Array.isArray(s.tiles)) {
            s.tiles.forEach(tk => resonantPhaseTileKeys.add(tk));
          }
        });
      }

      // 1. Query board tiles with Burn or resonant-sigil Phase covering disease
      for (const [tk, tile] of state.board.entries()) {
        if (!tile) continue;
        const isBurn = !!tile.burned;
        const isPhase = !!tile.phased && resonantPhaseTileKeys.has(tk);
        if (!isBurn && !isPhase) continue;

        const under = tile.underneath;
        const isDiseaseUnder = !!(under && (under.color === 'disease' || under.plagueId));
        const isDirectDisease = (tile.color === 'disease');

        if (isDiseaseUnder || isDirectDisease) {
          const parts = tk.split(',');
          const q = parseInt(parts[0], 10);
          const r = parseInt(parts[1], 10);
          const tileId = (hexMath?.getTileId ? hexMath.getTileId(q, r) : null) ?? 999999;

          let pId = under?.plagueId || tile.plagueId || null;
          if (!pId && global.ComponentDisease?.shapes) {
            const found = Array.from(global.ComponentDisease.shapes.values()).find(s =>
              s.components && s.components.some(c => c.key === tk)
            );
            if (found) pId = found.id;
          }
          const shapeId = pId || `solo_${tk}`;
          const shape = pId ? global.ComponentDisease?.shapes?.get(pId) : null;

          candidates.push({
            tk,
            q,
            r,
            tileId,
            type: isBurn ? 'burn' : 'phase',
            pId,
            shapeId,
            shape: shape || { id: shapeId, components: [{ q, r, key: tk }] }
          });
        }
      }

      // Query Arch zones with Burn or resonant Phase covering disease
      if (state.archZones && state.archZones.length > 0) {
        global.SpellArch?.syncArchZones?.(state.archZones);
        state.archZones.forEach(z => {
          const zKey = `${z.center?.q},${z.center?.r}`;
          const isBurnArch = (z.enchantment === 'burn');
          const isPhaseArch = (z.enchantment === 'phase') && (resonantArchZoneIds.has(z.id) || resonantArchZoneIds.has(zKey));
          if (isBurnArch || isPhaseArch) {
            (z.flowerTiles || []).forEach(tk => {
              const t = state.board.get(tk);
              if (t && (t.color === 'disease' || t.plagueId)) {
                const parts = tk.split(',');
                const q = parseInt(parts[0], 10);
                const r = parseInt(parts[1], 10);
                const tileId = (hexMath?.getTileId ? hexMath.getTileId(q, r) : null) ?? 999999;
                let pId = t.plagueId;
                if (!pId && global.ComponentDisease?.shapes) {
                  const found = Array.from(global.ComponentDisease.shapes.values()).find(s =>
                    s.components && s.components.some(c => c.key === tk)
                  );
                  if (found) pId = found.id;
                }
                const shapeId = pId || `solo_${tk}`;
                const shape = pId ? global.ComponentDisease?.shapes?.get(pId) : null;
                candidates.push({
                  tk,
                  q,
                  r,
                  tileId,
                  type: isBurnArch ? 'burn' : 'phase',
                  pId,
                  shapeId,
                  shape: shape || { id: shapeId, components: [{ q, r, key: tk }] }
                });
              }
            });
          }
        });
      }

      // Sort candidate hits by lowest tile position first
      candidates.sort((a, b) => a.tileId - b.tileId);

      // Deduplicate: allow strictly one entry per disease body
      const seenBodies = new Set();
      const destructionQueue = [];
      for (const cand of candidates) {
        if (!seenBodies.has(cand.shapeId)) {
          seenBodies.add(cand.shapeId);
          destructionQueue.push(cand);
        }
      }

      const finishStep3 = () => {
        const rr = global.BoardRippleRenderer;
        const hasPersisted = rr && Array.isArray(rr.persistentPreTokens) && rr.persistentPreTokens.length > 0;
        const doneStep3 = () => {
          this.finalizeStep3Burns(state, () => {
            if (typeof onComplete === 'function') onComplete();
          });
        };

        if (hasPersisted && rr.startPreTokensDrift) {
          // Lock zoom and pan functions during the 2 H-Beat pause and drift
          state.cameraLocked = true;
          const beatMs = global.H_TIMING?.TWO_BEATS_MS ?? (2000 * Math.pow(12, 8) / 1420405751.768);
          setTimeout(() => {
            rr.startPreTokensDrift(() => {
              state.cameraLocked = false;
              doneStep3();
            });
          }, beatMs);
        } else {
          doneStep3();
        }
      };

      if (destructionQueue.length === 0) {
        finishStep3();
        return;
      }

      // Process each disease body destruction using Resonance stagger cadence (3 H-Beats base, 12 H-Beats max span)
      const count = destructionQueue.length;
      const h1Sec = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
      const h3Sec = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * h1Sec);
      const stepBeats = count <= 1 ? 0 : (((count - 1) * 3 > 12) ? (12 / (count - 1)) : 3);
      const stepMs = stepBeats * h1Sec * 1000;
      let completedCount = 0;
      state.isSequentialPlacing = true;

      destructionQueue.forEach((entry, i) => {
        const launch = () => {
          const hasRippleAnim = !!global.BoardRippleRenderer?.playDiseaseDestructionAnimation;
          const onBodyDestroyed = () => {
            if (entry.pId && global.ComponentDisease?.destroyPlagueShape) {
              global.ComponentDisease.destroyPlagueShape(entry.pId, entry.type, entry.tk, { deferScore: hasRippleAnim });
            }
            const clearedKeys = new Set();
            const directTile = state.board.get(entry.tk);
            if (directTile) {
              directTile.underneath = null;
              directTile.plagueId = null;
              if (entry.type === 'burn') {
                directTile.color = null; directTile.sigilId = null; directTile.coveredComponent = null;
                clearedKeys.add(entry.tk);
              } else if (!directTile.phased) {
                if (directTile.coveredComponent) {
                  directTile.color = directTile.coveredComponent.color;
                  directTile.sigilId = directTile.coveredComponent.sigilId || null;
                  directTile.locked = directTile.coveredComponent.locked || false;
                  directTile.lockOwner = directTile.coveredComponent.lockOwner || null;
                  directTile.coveredComponent = null;
                } else {
                  directTile.color = null; directTile.sigilId = null;
                  clearedKeys.add(entry.tk);
                }
              }
            }
            if (entry.shape?.components) {
              entry.shape.components.forEach(comp => {
                const ct = state.board.get(comp.key);
                if (ct) {
                  if (ct.underneath && (ct.underneath.plagueId === entry.pId || ct.underneath.color === 'disease')) ct.underneath = null;
                  if (ct.burned && comp.key !== entry.tk) { ct.underneath = null; ct.color = null; ct.sigilId = null; clearedKeys.add(comp.key); }
                }
              });
            }
            if (clearedKeys.size > 0) this.pruneDestroyedSigils(state, clearedKeys);
            if (global.AudioSynth?.playDiseaseDestroy) global.AudioSynth.playDiseaseDestroy();
            else global.AudioSynth?.playDetonate?.();
            if (++completedCount >= count) {
              state.isSequentialPlacing = false;
              finishStep3();
            }
          };

          if (global.BoardRippleRenderer?.playDiseaseDestructionAnimation) {
            global.BoardRippleRenderer.playDiseaseDestructionAnimation(entry, onBodyDestroyed, 4 * h1Sec);
          } else {
            onBodyDestroyed();
          }
        };
        if (i === 0) launch();
        else setTimeout(launch, i * stepMs);
      });
    }

    /**
     * Finalizes non-disease Burns and Burn-enhanced Arch zones with red despawn animations.
     */
    finalizeStep3Burns(state, onComplete) {
      if (!state || !state.board) {
        if (typeof onComplete === 'function') onComplete();
        return;
      }
      let burnedAny = false;
      let burnedDisease = false;
      const burnTargets = [];
      const seenKeys = new Set();

      // 1. Burn-Enhanced Arch Detonation
      if (state.archZones?.length > 0) {
        global.SpellArch?.syncArchZones?.(state.archZones);
        const burnZones = state.archZones.filter(z => z.enchantment === 'burn');
        burnZones.forEach(bz => {
          (bz.flowerTiles || []).forEach(tk => {
            const t = state.board.get(tk);
            if (!t || t.color === null || seenKeys.has(tk)) return;
            if (t.color === 'disease' || t.plagueId) {
              seenKeys.add(tk); burnedDisease = true;
              burnTargets.push({ q: t.q, r: t.r, key: tk, apply: () => {
                const pId = t.plagueId || (global.ComponentDisease?.shapes ? Array.from(global.ComponentDisease.shapes.values()).find(s => s.components.some(c => c.key === tk))?.id : null);
                if (pId && global.ComponentDisease?.destroyPlagueShape) global.ComponentDisease.destroyPlagueShape(pId, 'burn', tk);
                t.color = null; t.plagueId = null;
              }});
            } else if (!t.locked) {
              seenKeys.add(tk); burnedAny = true;
              burnTargets.push({ q: t.q, r: t.r, key: tk, apply: () => { t.color = null; t.sigilId = null; } });
            }
          });
        });
        if (burnZones.length > 0) {
          const bIds = new Set(burnZones.map(bz => bz.id || `${bz.center?.q},${bz.center?.r}`));
          state.archZones = state.archZones.filter(z => !bIds.has(z.id) && !bIds.has(`${z.center?.q},${z.center?.r}`));
        }
      }

      // 2. Single-Tile Burn Destruction (leaves empty red tile active until Phase C expiration)
      for (const [tk, tile] of state.board.entries()) {
        if (!tile || !tile.burned) continue;
        const under = tile.underneath;
        if (under) {
          if (under.locked) {
            tile.color = under.color; tile.sigilId = under.sigilId || null; tile.locked = true; tile.lockOwner = under.lockOwner || null; tile.underneath = null;
            tile.burned = false; tile.burnOwner = null;
          } else if (!seenKeys.has(tk)) {
            seenKeys.add(tk);
            if (under.color === 'disease' || under.plagueId) burnedDisease = true;
            else burnedAny = true;
            burnTargets.push({ q: tile.q, r: tile.r, key: tk, apply: () => {
              if (under.color === 'disease' || under.plagueId) {
                const pId = under.plagueId || (global.ComponentDisease?.shapes ? Array.from(global.ComponentDisease.shapes.values()).find(s => s.components.some(c => c.key === tk))?.id : null);
                if (pId && global.ComponentDisease?.destroyPlagueShape) global.ComponentDisease.destroyPlagueShape(pId, 'burn', tk);
              }
              tile.underneath = null; tile.color = null; tile.sigilId = null;
            }});
          }
        } else if (tile.color !== null && !seenKeys.has(tk)) {
          seenKeys.add(tk); burnedAny = true;
          burnTargets.push({ q: tile.q, r: tile.r, key: tk, apply: () => { tile.color = null; tile.sigilId = null; } });
        }
      }

      const finishBurns = () => {
        burnTargets.forEach(bt => bt.apply());
        if (seenKeys.size > 0) this.pruneDestroyedSigils(state, seenKeys);
        if (burnedDisease && global.AudioSynth?.playDiseaseDestroy) global.AudioSynth.playDiseaseDestroy();
        if (burnedAny && global.AudioSynth?.playDetonate) global.AudioSynth.playDetonate();
        if (typeof onComplete === 'function') onComplete();
      };

      if (burnTargets.length > 0 && global.BoardRippleRenderer?.playBurnDespawnAnimation) {
        const h3Sec = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * Math.pow(12, 8) / 1420405751.768);
        global.BoardRippleRenderer.playBurnDespawnAnimation(burnTargets, finishBurns, h3Sec);
      } else {
        finishBurns();
      }
    }

    /**
     * Removes sigils invalidated by destroyed Burn tiles so emblems do not pop back before Phase D.
     */
    pruneDestroyedSigils(state, clearedTileKeys) {
      const resolver = global.SigilResolver;
      if (!resolver || !clearedTileKeys?.size) return;
      const deadIds = new Set();
      if (Array.isArray(resolver.allCandidates)) {
        resolver.allCandidates = resolver.allCandidates.filter(cand => {
          const dead = Array.isArray(cand.tiles) && cand.tiles.some(tk => clearedTileKeys.has(tk) || !state?.board?.get(tk)?.color);
          if (dead && cand.id) deadIds.add(cand.id);
          return !dead;
        });
      }
      if (deadIds.size === 0) return;
      deadIds.forEach(id => {
        resolver.activeSigilIds?.delete(id);
        resolver.dormantSigilIds?.delete(id);
        resolver.savedWildSelections?.delete(id);
        resolver.resonantSigils?.delete(id);
        resolver.overlapsMap?.delete(id);
      });
      if (Array.isArray(resolver.activeSigils)) {
        resolver.activeSigils = resolver.activeSigils.filter(s => !deadIds.has(s.id));
      }
      if (Array.isArray(resolver.resonantPairs)) {
        resolver.resonantPairs = resolver.resonantPairs.filter(([a, b]) => !deadIds.has(a?.id) && !deadIds.has(b?.id));
      }
      if (resolver.overlapsMap) {
        for (const set of resolver.overlapsMap.values()) {
          deadIds.forEach(id => set.delete(id));
        }
      }
      if (state?.board) {
        for (const tile of state.board.values()) {
          if (tile && deadIds.has(tile.sigilId)) tile.sigilId = null;
        }
        global.ComponentEther?.syncBoardEtherActiveColors?.(state.board, resolver.allCandidates, resolver.activeSigilIds);
      }
    }
  }

  const turnManagerInstance = new TurnManagerClass();
  global.TurnManagerClass = TurnManagerClass;
  global.TurnManager = turnManagerInstance;

  // Register with global Roll Call

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';

  const proto = global.TurnManagerClass?.prototype;
  if (!proto) {
    console.error('[Turn_Manager_1.1] TurnManagerClass is not defined. Ensure Turn_Manager_1.0.js is loaded first.');
    return;
  }

  /**
   * Step 4: Resonant Detonations, Point Cascade, and handoff to Spell Forging.
   */
  proto.resolveStep4AndTurnCompletion = function(state) {
    const resolver = global.SigilResolver;
    const engine = global.SigilEngine;

    // Ensure resonance and board sigils are freshly synchronized
    if (resolver && state.board) {
      resolver.syncBoardSigilTiles(state.board);
    }

    // Check for Resonant Detonations
    const resonantPairs = resolver?.resonantPairs || [];
    const resonantSigilIds = resolver?.resonantSigils || new Set();
    const resonantArchZoneIds = resolver?.resonantArchZoneIds || global.SigilEngine?.lastResonantArchZoneIds || new Set();
    const newlyForgedSpells = [];

    if ((resonantSigilIds.size > 0 || resonantArchZoneIds.size > 0) && resolver) {
      // Collect resonant sigils
      const resonantSigils = resolver.activeSigils.filter(s => resonantSigilIds.has(s.id));

      // Calculate points (credited +1 per arriving particle / token at the Score pod)
      const turnPoints = engine ? engine.calculateTotalPoints() : 0;
      state._creditedOverflowPts = 0;

      // Forge spells from formulas
      resonantSigils.forEach(sigil => {
        const spellDef = global.MaterialsData?.ELEMENTAL_SPELLS[sigil.formula];
        if (spellDef) {
          newlyForgedSpells.push({
            formula: sigil.formula,
            element: spellDef.element,
            name: spellDef.name,
            desc: spellDef.desc,
            color: global.MaterialsData?.COLOR_MAP?.[sigil.formula[0]]?.hex || '#38bdf8'
          });
        }
      });

      // Sort resonant sigils according to concentric Vertex Registry and tag drift destination
      const math = global.HexMath, tempCharges = new Map();
      (state.spellbook || []).forEach(s => tempCharges.set(s.formula || s.name, s.charges ?? 0));
      let curBookLen = (state.spellbook || []).length;
      const maxCap = state.spellbookCapacity || 6;
      resonantSigils.forEach(s => {
        if (!s.vertex && math?.findVertexForTiles) s.vertex = math.findVertexForTiles(s.tiles);
        s.vertexId = (s.vertex && math?.getVertexId) ? (math.getVertexId(s.vertex) || 999999) : 999999;
        const k = s.formula;
        if (tempCharges.has(k)) {
          const c = tempCharges.get(k);
          if (c < 3) { tempCharges.set(k, c + 1); s.targetDestination = 'spellbook'; }
          else { s.targetDestination = 'score'; }
        } else if (curBookLen < maxCap) {
          tempCharges.set(k, 1); curBookLen++; s.targetDestination = 'spellbook';
        } else {
          s.targetDestination = 'score';
        }
      });
      const clusterSigilPoints = new Map();
      const clusters = engine?.getClusters ? engine.getClusters() : [];
      clusters.forEach(cl => {
        (cl?.sigils || []).slice().sort((a, b) => a.vertexId - b.vertexId).forEach((s, idx) => {
          clusterSigilPoints.set(s.id, idx + 1);
        });
      });
      resonantSigils.sort((a, b) => a.vertexId - b.vertexId);
      resonantSigils.forEach((s, i) => { s.detonationIndex = i; s.pointValue = clusterSigilPoints.get(s.id) ?? (i + 1); });

      const onAllDetonationsComplete = () => {
        resonantSigilIds.forEach(id => {
          resolver.activeSigilIds.delete(id); resolver.dormantSigilIds.delete(id); resolver.savedWildSelections?.delete(id);
        });

        // Remove resonant Arch pseudo-sigils from the board (resonant Phase-Arch disease is already handled in Step 3)
        if (resonantArchZoneIds.size > 0 && state.archZones) {
          state.archZones = state.archZones.filter(z => !resonantArchZoneIds.has(z.id) && !resonantArchZoneIds.has(`${z.center?.q},${z.center?.r}`));
        }

        const archCount = resonantArchZoneIds.size;
        const sigilMsg = `${resonantSigilIds.size} resonant sigil${resonantSigilIds.size !== 1 ? 's' : ''}`;
        const archMsg = archCount > 0 ? ` & ${archCount} arch flower${archCount !== 1 ? 's' : ''}` : '';
        state.showToast(`💥 +${turnPoints} PTS! Detonated ${sigilMsg}${archMsg}.`);

        const proceedToTokens = () => {
          const rr = global.BoardRippleRenderer;
          const hasTokens = rr && Array.isArray(rr.persistentSpellTokens) && rr.persistentSpellTokens.length > 0;
          if (global.LastBreathManager?.evaluateAndHoldResonantHeals) {
            global.LastBreathManager.evaluateAndHoldResonantHeals(state, rr?.persistentSpellTokens, newlyForgedSpells);
          }
          if (hasTokens && rr.startSpellTokensDrift) {
            state.cameraLocked = true;
            rr.startSpellTokensDrift('spellbook', () => {
              this.applySpellbookAdditions(state, newlyForgedSpells);
              rr.startSpellTokensDrift('score', () => {
                state.cameraLocked = false;
                this.processForgedSpellsAndCompletion(state, newlyForgedSpells);
              });
            });
          } else {
            this.processForgedSpellsAndCompletion(state, newlyForgedSpells);
          }
        };

        const opr = global.OrbitParticleRenderer;
        if (opr?.hasParticles?.()) {
          state.cameraLocked = true;
          setTimeout(() => opr.startScoreFunnel(() => proceedToTokens(), undefined, turnPoints), 500);
        } else {
          if (turnPoints > 0) {
            if (global.NativeStatPod?.awardArrivedScorePoint) global.NativeStatPod.awardArrivedScorePoint(turnPoints);
            else state.score += turnPoints;
          }
          proceedToTokens();
        }
      };

      // Adaptive overlapping cascade: base spacing 3 H-Beats, max start-to-last-start 12 H-Beats (6 H-Beats per sigil)
      const h1Sec = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
      const h6Sec = global.H_TIMING?.SIX_BEATS_SEC ?? (6 * h1Sec);
      const count = resonantSigils.length;
      const stepBeats = count <= 1 ? 0 : (((count - 1) * 3 > 12) ? (12 / (count - 1)) : 3);
      const stepMs = stepBeats * h1Sec * 1000;
      let completedCount = 0;

      const startDetonationCascade = () => {
        if (count === 0) {
          onAllDetonationsComplete();
          return;
        }
        resonantSigils.forEach((sigil, i) => {
          const launch = () => {
            const onDone = () => {
              this.clearDetonatedSigilTiles(state, sigil.tiles);
              sigil.detonated = true;
              resolver?.activeSigilIds?.delete(sigil.id); resolver?.dormantSigilIds?.delete(sigil.id); resolver?.savedWildSelections?.delete(sigil.id);
              resolver?.resonantSigils?.delete(sigil.id); state?.resonantSigils?.delete?.(sigil.id);
              if (++completedCount >= count) onAllDetonationsComplete();
            };
            if (global.BoardRippleRenderer?.playResonantSigilDetonation) global.BoardRippleRenderer.playResonantSigilDetonation(sigil, onDone, h6Sec);
            else onDone();
          };
          if (i === 0) launch();
          else setTimeout(launch, i * stepMs);
        });
      };

      if (global.BoardRippleRenderer?.fadeConnectedDormantEmblems) {
        global.BoardRippleRenderer.fadeConnectedDormantEmblems(resonantSigils, resonantArchZoneIds, startDetonationCascade, h1Sec);
      } else {
        startDetonationCascade();
      }
    } else if (state.inSigilStage && global.BoardRippleRenderer?.fadeConnectedDormantEmblems) {
      const h1Sec = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
      global.BoardRippleRenderer.fadeConnectedDormantEmblems([], null, () => {
        this.processForgedSpellsAndCompletion(state, newlyForgedSpells);
      }, h1Sec);
    } else {
      this.processForgedSpellsAndCompletion(state, newlyForgedSpells);
    }
  };

  /**
   * Cleans board tiles affected by a detonating sigil.
   */
  proto.clearDetonatedSigilTiles = function(state, tileKeys) {
    if (!state?.board || !tileKeys) return;
    tileKeys.forEach(tk => {
      const tile = state.board.get(tk);
      if (!tile) return;
      if (tile.phased && tile.underneath) {
        const under = tile.underneath;
        if (under.color === 'disease' || under.plagueId) {
          const pId = under.plagueId || (global.ComponentDisease?.shapes ? Array.from(global.ComponentDisease.shapes.values()).find(s => s.components.some(c => c.key === tk))?.id : null);
          if (pId && global.ComponentDisease?.destroyPlagueShape) {
            global.ComponentDisease.destroyPlagueShape(pId, 'phase', tk);
            global.AudioSynth?.playDiseaseDestroy?.();
          }
        } else if (under.color) {
          tile.color = under.color; tile.sigilId = under.sigilId || null; tile.locked = under.locked || false;
          tile.lockOwner = under.lockOwner || null; tile.underneath = null; tile.phased = false; tile.phaseOwner = null;
          return;
        }
      }
      tile.color = null; tile.sigilId = null; tile.locked = false; tile.lockOwner = null; tile.woven = false; tile.weaveOwner = null; tile.burned = false; tile.burnOwner = null; tile.phased = false; tile.phaseOwner = null; tile.underneath = null;
    });
  };

  /**
   * Step 5: Forged spells added to spellbook slots or recharged.
   */
  proto.applySpellbookAdditions = function(state, newlyForgedSpells) {
    if (!newlyForgedSpells) return;
    newlyForgedSpells.forEach(spell => {
      if (spell._heldForLastBreath) return;
      const existing = state.spellbook.find(s => s.formula === spell.formula || s.name?.toLowerCase() === spell.name?.toLowerCase());
      if (existing) {
        const maxC = existing.maxCharges || 3;
        if ((existing.charges ?? 0) < maxC) {
          existing.charges = (existing.charges ?? 0) + 1;
          state.showToast(`⚡ Recharged ${existing.name}! (${existing.charges}/${maxC} CHG)`);
          spell._addedToBook = true;
        }
      } else if (state.spellbook.length < state.spellbookCapacity) {
        state.spellbook.push({ ...spell, charges: 1, maxCharges: 3, usableRound: state.round, permanent: true });
        state.showToast(`📖 Unlocked ${spell.name} (1/3 CHG)!`);
        spell._addedToBook = true;
      }
    });
    global.UISidebars?.renderSpellbookUI?.();
    global.UISidebarDeck?.syncSpellbookColumnWithGameState?.();
  };

  /**
   * Routes un-added surplus spells to Overflow and transitions immediately to Damage Phase.
   */
  proto.processForgedSpellsAndCompletion = function(state, newlyForgedSpells) {
    if (newlyForgedSpells?.some(s => !s._addedToBook)) this.applySpellbookAdditions(state, newlyForgedSpells);
    state.overflowSpells = state.overflowSpells || [];
    newlyForgedSpells.forEach(spell => {
      if (!spell._addedToBook && !spell._heldForLastBreath) {
        state.overflowSpells.push({ ...spell });
        state.showToast(`⚡ Surplus ${spell.name} added to Overflow.`);
      }
    });

    if (typeof this.startDamagePhase === 'function') this.startDamagePhase(newlyForgedSpells);
    else if (this.resolveLastBreathAndDamage(newlyForgedSpells)) this.completeRoundAdvancement();
  };

  // Register with global Roll Call

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Turn_Manager', global.TurnManager);
})(typeof window !== 'undefined' ? window : this);
