/**
 * @fileoverview Nyx_Nox_Nott/cells/Nyx_NPC.js - Evolved 6-Level Nyx AI (Set_42 Stepped_T2)
 * @description Implements the 11-Motive Epigenetic Single-Pass Scorer & Sharp 2-Ply Lookahead
 * evolved across 22 generations (~70,000 matches) in Evolution_Lab_1.0:
 *   OA, OC, DA, DC, R, P, T (1st place), T2 (2nd place), MP (fused 3-6P adapt), Fork, Gap.
 * Syncs live NyxState into a zero-GC padded flat Int8Array scratch board per turn so 2-ply
 * lookahead never mutates live game state. Strictly adheres to the 30 KB cell ceiling.
 */

(function(global) {
  'use strict';

  const PAD = 6, MP_REPLY_DECAY = 0.85;
  const PRIMARY_AXES = [[1, -1], [1, 0], [0, 1]];
  const ALL_AXES = [[1, -1], [1, 0], [0, 1], [1, 1], [2, -1], [-1, 2]];

  // Gen 22 Set_42 (Stepped_T2 — Classic Solo 95, All Solo 92, 0.030ms)
  const LEVEL_PROFILES = Object.freeze([
    { level: 1, OA: 0.75, OC: 0.75, DA: 0.55, DC: 0.00, R: 0.00, P: 0.65, T: 0.00, T2: 0.00, MP: 0.00, Fork: 0.00, Gap: 0.00, depth: 1, topK: 0, pool: 4, noise: 34.0, blkM: 0.50, capM: 0.40, rw: 0.60 },
    { level: 2, OA: 0.90, OC: 1.00, DA: 0.82, DC: 0.45, R: 0.35, P: 0.85, T: 0.00, T2: 0.00, MP: 0.60, Fork: 0.00, Gap: 0.00, depth: 1, topK: 0, pool: 3, noise: 13.5, blkM: 0.12, capM: 0.08, rw: 0.60 },
    { level: 3, OA: 1.00, OC: 1.12, DA: 0.92, DC: 0.70, R: 0.45, P: 1.00, T: 0.00, T2: 0.00, MP: 1.00, Fork: 0.00, Gap: 0.00, depth: 1, topK: 0, pool: 2, noise: 9.5,  blkM: 0.05, capM: 0.03, rw: 0.60 },
    { level: 4, OA: 1.12, OC: 1.25, DA: 1.00, DC: 0.80, R: 0.52, P: 1.10, T: 0.95, T2: 0.25, MP: 1.20, Fork: 0.95, Gap: 0.00, depth: 1, topK: 0, pool: 1, noise: 4.5,  blkM: 0.02, capM: 0.02, rw: 0.60 },
    { level: 5, OA: 1.20, OC: 1.42, DA: 1.08, DC: 0.88, R: 0.58, P: 1.15, T: 1.10, T2: 0.65, MP: 1.40, Fork: 1.20, Gap: 0.45, depth: 2, topK: 3, pool: 1, noise: 3.2,  blkM: 0.00, capM: 0.00, rw: 0.58 },
    { level: 6, OA: 1.32, OC: 1.90, DA: 1.18, DC: 0.80, R: 0.50, P: 1.22, T: 1.08, T2: 0.65, MP: 2.00, Fork: 1.55, Gap: 1.45, depth: 2, topK: 8, pool: 1, noise: 0.0,  blkM: 0.00, capM: 0.00, rw: 0.64 }
  ]);

  function hexDist(q, r) {
    return ((q >= 0 && r >= 0) || (q <= 0 && r <= 0)) ? (Math.abs(q) + Math.abs(r)) : Math.max(Math.abs(q), Math.abs(r));
  }

  class NyxNPCClass {
    constructor() {
      this._timerId = null; this.thinkDelayMs = 460;
      this._geoKey = ''; this._geo = null;
      this._candBuf = [new Int32Array(512), new Int32Array(512)];
      this._scoreBuf = new Float32Array(512);
      this._topIdx = new Int32Array(16); this._topScore = new Float32Array(16);
      this._targetMult = new Float32Array(7);
      this._captures = new Int16Array(7); this._stones = new Int16Array(7); this._movesPlayed = new Int16Array(7);
      this._capIdx = new Int32Array(24); this._capOwn = new Int8Array(24);
      this._lastOffense = 0; this._lastFlags = 0;
    }

    cancelScheduledTurn() {
      if (this._timerId !== null) { clearTimeout(this._timerId); this._timerId = null; }
    }

    _ensureGeometry(boardRadius, openingRadius, diagonals) {
      const key = `${boardRadius}|${openingRadius}|${diagonals ? 1 : 0}`;
      if (this._geoKey === key && this._geo) return this._geo;

      const R = Math.max(3, Math.min(12, Math.round(boardRadius || 6)));
      const O = Math.max(0, Math.min(R, Math.round(openingRadius ?? 2)));
      const origin = R + PAD, stride = (R + PAD) * 2 + 1, gridSize = stride * stride;
      const axes = diagonals ? ALL_AXES : PRIMARY_AXES, axisSteps = new Int32Array(axes.length);
      for (let i = 0; i < axes.length; i++) axisSteps[i] = axes[i][0] + axes[i][1] * stride;
      const cells = new Int8Array(gridSize); cells.fill(-1);
      const idxToQ = new Int8Array(gridSize), idxToR = new Int8Array(gridSize), posScore = new Float32Array(gridSize);
      const valid = [], opening = [];
      for (let q = -R; q <= R; q++) {
        for (let r = -R; r <= R; r++) {
          const d = hexDist(q, r);
          if (d > R) continue;
          const idx = (q + origin) + (r + origin) * stride;
          cells[idx] = 0; idxToQ[idx] = q; idxToR[idx] = r; valid.push(idx);
          if (d <= O) opening.push(idx);
        }
      }

      for (let i = 0; i < valid.length; i++) {
        const idx = valid[i], d = hexDist(idxToQ[idx], idxToR[idx]);
        let openRays = 0;
        for (let a = 0; a < axisSteps.length; a++) {
          const st = axisSteps[a];
          if (cells[idx + st] === 0) openRays++;
          if (cells[idx - st] === 0) openRays++;
        }
        posScore[idx] = ((R - d) / Math.max(1, R)) * 5.0 + (openRays / (axisSteps.length * 2)) * 3.0;
      }

      const reachOffsets = new Int32Array(gridSize + 1), reachFlat = [];
      const seen = new Int32Array(gridSize);
      let stamp = 1;
      for (let idx = 0; idx < gridSize; idx++) {
        reachOffsets[idx] = reachFlat.length;
        if (cells[idx] !== 0) continue;
        stamp++;
        for (let a = 0; a < axisSteps.length; a++) {
          const st = axisSteps[a];
          for (const mul of [1, -1, 2, -2]) {
            const ni = idx + st * mul;
            if (ni >= 0 && ni < gridSize && cells[ni] === 0 && seen[ni] !== stamp) {
              seen[ni] = stamp; reachFlat.push(ni);
            }
          }
        }
      }
      reachOffsets[gridSize] = reachFlat.length;

      this._geoKey = key;
      this._geo = {
        R, O, origin, stride, gridSize, axisSteps, cells, nearCount: new Int16Array(gridSize),
        idxToQ, idxToR, posScore, valid: new Int32Array(valid), opening: new Int32Array(opening),
        reachOffsets, reachFlat: new Int32Array(reachFlat)
      };
      return this._geo;
    }

    _bumpReach(geo, idx, delta) {
      const s = geo.reachOffsets[idx], e = geo.reachOffsets[idx + 1], flat = geo.reachFlat, near = geo.nearCount;
      for (let i = s; i < e; i++) near[flat[i]] += delta;
    }

    _syncFromState(state, geo) {
      const cells = geo.cells, near = geo.nearCount, valid = geo.valid;
      for (let i = 0; i < valid.length; i++) { const idx = valid[i]; cells[idx] = 0; near[idx] = 0; }
      this._captures.fill(0); this._stones.fill(0); this._movesPlayed.fill(0);

      const idToSlot = new Map(), players = state.players || [];
      for (let i = 0; i < players.length && i < 6; i++) {
        const pl = players[i], slot = i + 1;
        idToSlot.set(pl.id, slot);
        this._captures[slot] = pl.captures || 0;
        this._movesPlayed[slot] = pl.movesPlayed || 0;
      }
      for (const tile of state.board.values()) {
        if (tile.owner === null || tile.owner === undefined) continue;
        const slot = idToSlot.get(tile.owner);
        if (!slot) continue;
        const idx = (tile.q + geo.origin) + (tile.r + geo.origin) * geo.stride;
        if (cells[idx] === 0) { cells[idx] = slot; this._stones[slot]++; this._bumpReach(geo, idx, 1); }
      }
      return idToSlot;
    }

    _getCandidates(geo, slot, outMoves) {
      let count = 0;
      const cells = geo.cells;
      if (this._movesPlayed[slot] === 0) {
        const open = geo.opening;
        for (let i = 0; i < open.length; i++) { if (cells[open[i]] === 0) outMoves[count++] = open[i]; }
        if (count > 0) return count;
      }
      const valid = geo.valid, near = geo.nearCount;
      for (let i = 0; i < valid.length; i++) { if (cells[valid[i]] === 0 && near[valid[i]] > 0) outMoves[count++] = valid[i]; }
      if (count > 0) return count;
      for (let i = 0; i < valid.length; i++) { if (cells[valid[i]] === 0) outMoves[count++] = valid[i]; }
      return count;
    }

    _linePoints(len, openEnds, W, w1O2, w1O1, w2O2, w2O1) {
      if (len >= W) return 10000;
      if (openEnds <= 0) return 0;
      if (len === W - 1) return openEnds === 2 ? w1O2 : w1O1;
      if (len === W - 2 && len >= 2) return openEnds === 2 ? w2O2 : w2O1;
      if (len >= 2) return (openEnds === 2 ? 10 : 3) * (len / Math.max(3, W));
      return openEnds === 2 ? 1.5 : 0.4;
    }

    _prepareTargets(n, actor, pr, targetMod = null) {
      const mult = this._targetMult, nextOpp = (actor % n) + 1;
      const tNext = pr.T > 0 ? (1 + 0.25 * pr.T) : 1.0;
      const tLead = pr.T > 0 ? (1 + 0.15 * pr.T) : 1.0;
      const tSec = pr.T2 > 0 ? (1 + 0.15 * pr.T2) : 1.0;

      let leader = 0, bestM = -1, second = 0, secM = -1;
      for (let i = 1; i <= n; i++) {
        if (i === actor) continue;
        const m = this._captures[i] * 4 + this._stones[i];
        if (m > bestM) { secM = bestM; second = leader; bestM = m; leader = i; }
        else if (m > secM) { secM = m; second = i; }
      }
      for (let i = 1; i <= n; i++) {
        let k = 1.0;
        if (pr.T > 0) { if (i === nextOpp) k *= tNext; if (i === leader && bestM > 0) k *= tLead; }
        if (pr.T2 > 0 && n >= 3 && i === second && secM > 0) k *= tSec;
        if (targetMod && targetMod[i] > 0) k *= targetMod[i];
        mult[i] = k;
      }
    }

    _scoreTile(geo, idx, actor, n, W, capTarget, pr, skipBlk, skipOC) {
      const cells = geo.cells, steps = geo.axisSteps, tMult = this._targetMult;
      const selfCaps = this._captures[actor], selfLeft = Math.max(1, capTarget - selfCaps);
      const nextOpp = (actor % n) + 1, extraOpps = Math.max(0, n - 2);
      const mp = pr.MP, mpAdapt = mp > 0;

      const dcMp = (mp > 0 && extraOpps > 0) ? (1 / (1 + mp * extraOpps)) : 1;
      const daMp = (mp > 0 && extraOpps > 0) ? (1 / (1 + 0.35 * mp * extraOpps)) : 1;
      const rMp = (mp > 0 && extraOpps > 0) ? (1 / (1 + 0.55 * mp * extraOpps)) : 1;
      const ocBoost = (mp > 0 && extraOpps > 0) ? (1 + 0.22 * mp * extraOpps) : 1;
      const effGap = (mpAdapt && extraOpps > 0) ? (pr.Gap / (1 + 1.2 * Math.max(0.5, mp) * extraOpps)) : pr.Gap;
      const oa12 = 180 * pr.OA, oa11 = 45 * pr.OA, oa22 = 28 * pr.OA, oa21 = 8 * pr.OA;
      const da12 = 150 * pr.DA, da11 = 38 * pr.DA, da22 = 24 * pr.DA, ocPair = 35 * pr.OC, dcBlk = 26 * pr.DC, rExp = 22 * pr.R;
      const otherWt = mp > 0 ? 0.25 : 0.85;
      let oa = 0, oc = 0, da = 0, dc = 0, risk = 0, instantWin = false, flankPairs = 0, fourThreats = 0, threeOpen = 0;

      for (let a = 0; a < steps.length; a++) {
        const st = steps[a];
        const f1 = cells[idx + st], f2 = cells[idx + st * 2], f3 = cells[idx + st * 3];
        const b1 = cells[idx - st], b2 = cells[idx - st * 2], b3 = cells[idx - st * 3];

        // 1. OA + Gap
        let fSelf = 0, fOpen = 0, fEnd = idx + st;
        if (f1 === actor) {
          fSelf = 1; let pos = idx + st * 2;
          while (cells[pos] === actor && fSelf < W) { fSelf++; pos += st; }
          fEnd = pos; if (cells[pos] === 0) fOpen = 1;
        } else if (f1 === 0) fOpen = 1;

        let bSelf = 0, bOpen = 0, bEnd = idx - st;
        if (b1 === actor) {
          bSelf = 1; let pos = idx - st * 2;
          while (cells[pos] === actor && bSelf < W) { bSelf++; pos -= st; }
          bEnd = pos; if (cells[pos] === 0) bOpen = 1;
        } else if (b1 === 0) bOpen = 1;

        const selfLen = 1 + fSelf + bSelf, selfOpen = fOpen + bOpen;
        if (selfLen >= W) { instantWin = true; oa += 10000; }
        else if (pr.OA > 0) {
          oa += this._linePoints(selfLen, selfOpen, W, oa12, oa11, oa22, oa21);
          if (selfLen === W - 1 && selfOpen > 0) fourThreats += selfOpen;
          else if (selfLen === W - 2 && selfOpen === 2 && selfLen >= 2) threeOpen++;
          if (pr.Gap > 0) {
            if (fOpen && cells[fEnd + st] === actor) {
              let fj = 1, jp = fEnd + st * 2;
              while (cells[jp] === actor && fj < W) { fj++; jp += st; }
              const sp = selfLen + fj;
              if (sp >= W - 1) { oa += 32 * effGap * (cells[jp] === 0 || bOpen ? 1.25 : 0.7); if (extraOpps === 0) fourThreats++; }
              else if (sp === W - 2 && sp >= 3) oa += 14 * effGap;
            }
            if (bOpen && cells[bEnd - st] === actor) {
              let bj = 1, jp = bEnd - st * 2;
              while (cells[jp] === actor && bj < W) { bj++; jp -= st; }
              const sp = selfLen + bj;
              if (sp >= W - 1) { oa += 32 * effGap * (cells[jp] === 0 || fOpen ? 1.25 : 0.7); if (extraOpps === 0) fourThreats++; }
              else if (sp === W - 2 && sp >= 3) oa += 14 * effGap;
            }
          }
        }

        // 2. OC — Flanking captures
        if (!skipOC && pr.OC > 0) {
          if (f1 > 0 && f1 !== actor && f2 > 0 && f2 !== actor && f3 === actor) { flankPairs++; oc += ocPair * Math.max(tMult[f1], tMult[f2]); }
          if (b1 > 0 && b1 !== actor && b2 > 0 && b2 !== actor && b3 === actor) { flankPairs++; oc += ocPair * Math.max(tMult[b1], tMult[b2]); }
        }

        // 3. R — Capture exposure
        if (pr.R > 0) {
          if (f1 === actor && b1 !== actor && ((b1 > 0 && f2 === 0) || (f2 > 0 && f2 !== actor && b1 === 0))) {
            const to = b1 > 0 ? b1 : f2;
            risk += rExp * (capTarget - this._captures[to] <= 2 ? 1.6 : rMp) * tMult[to];
          }
          if (b1 === actor && f1 !== actor && ((f1 > 0 && b2 === 0) || (b2 > 0 && b2 !== actor && f1 === 0))) {
            const to = f1 > 0 ? f1 : b2;
            risk += rExp * (capTarget - this._captures[to] <= 2 ? 1.6 : rMp) * tMult[to];
          }
        }

        // 4. DA — Opponent line blocking
        if (!skipBlk && pr.DA > 0) {
          const fOpp = (f1 > 0 && f1 !== actor) ? f1 : 0, bOpp = (b1 > 0 && b1 !== actor) ? b1 : 0;
          if (fOpp && fOpp === bOpp) {
            let fc = 1, fp = idx + st * 2; while (cells[fp] === fOpp && fc < W) { fc++; fp += st; }
            let bc = 1, bp = idx - st * 2; while (cells[bp] === bOpp && bc < W) { bc++; bp -= st; }
            const ol = 1 + fc + bc, oo = (cells[fp] === 0 ? 1 : 0) + (cells[bp] === 0 ? 1 : 0);
            da += (ol >= W ? ((extraOpps >= 2 && fOpp !== nextOpp && mpAdapt) ? 3400 : 5000) : this._linePoints(ol, oo, W, da12, da11, da22, 4) * daMp) * tMult[fOpp];
          } else {
            if (fOpp) {
              let fc = 1, fp = idx + st * 2; while (cells[fp] === fOpp && fc < W) { fc++; fp += st; }
              const ol = 1 + fc, oo = (cells[fp] === 0 ? 1 : 0) + (b1 === 0 ? 1 : 0);
              da += (ol >= W ? ((extraOpps >= 2 && fOpp !== nextOpp && mpAdapt) ? 3400 : 5000) : this._linePoints(ol, oo, W, da12, da11, da22, 4) * daMp) * tMult[fOpp];
            }
            if (bOpp) {
              let bc = 1, bp = idx - st * 2; while (cells[bp] === bOpp && bc < W) { bc++; bp -= st; }
              const ol = 1 + bc, oo = (cells[bp] === 0 ? 1 : 0) + (f1 === 0 ? 1 : 0);
              da += (ol >= W ? ((extraOpps >= 2 && bOpp !== nextOpp && mpAdapt) ? 3400 : 5000) : this._linePoints(ol, oo, W, da12, da11, da22, 4) * daMp) * tMult[bOpp];
            }
          }
        }

        // 5. DC — Opponent capture blocking
        if (!skipBlk && pr.DC > 0) {
          if (f1 > 0 && f2 > 0 && f3 > 0 && f3 !== actor && f1 !== f3 && f2 !== f3) {
            const ol = Math.max(1, capTarget - this._captures[f3]);
            dc += (ol <= 1 ? ((extraOpps >= 2 && f3 !== nextOpp && mpAdapt) ? 3200 : 5000)
              : dcBlk * ((f1 === actor || f2 === actor) ? 1.35 : otherWt) * (ol <= 2 ? 1.65 : 1.0) * dcMp) * tMult[f3];
          }
          if (b1 > 0 && b2 > 0 && b3 > 0 && b3 !== actor && b1 !== b3 && b2 !== b3) {
            const ol = Math.max(1, capTarget - this._captures[b3]);
            dc += (ol <= 1 ? ((extraOpps >= 2 && b3 !== nextOpp && mpAdapt) ? 3200 : 5000)
              : dcBlk * ((b1 === actor || b2 === actor) ? 1.35 : otherWt) * (ol <= 2 ? 1.65 : 1.0) * dcMp) * tMult[b3];
          }
        }
      }

      if (flankPairs > 0) {
        if (selfCaps + flankPairs >= capTarget) { instantWin = true; oc += 10000; }
        else { oc *= ocBoost; if (selfLeft <= 2) oc *= (selfLeft === 1 ? 3.2 : 1.75); }
      }
      if (pr.Fork > 0) {
        if (fourThreats >= 2) oa += oa12 * 0.9 * pr.Fork;
        else if (threeOpen >= 2) oa += oa22 * 1.4 * pr.Fork;
      }

      const pos = pr.P > 0 ? (geo.posScore[idx] * pr.P) : 0;
      this._lastOffense = oa + oc;
      this._lastFlags = instantWin ? 1 : 0;
      return oa + oc + da + dc + pos - risk;
    }

    _extractTopK(cands, scores, count, K) {
      const limit = Math.min(count, K), outIdx = this._topIdx, outScore = this._topScore;
      let filled = 0;
      for (let i = 0; i < count; i++) {
        const s = scores[i], idx = cands[i];
        if (filled < limit) {
          let pos = filled++;
          while (pos > 0 && outScore[pos - 1] < s) { outScore[pos] = outScore[pos - 1]; outIdx[pos] = outIdx[pos - 1]; pos--; }
          outScore[pos] = s; outIdx[pos] = idx;
        } else if (s > outScore[limit - 1]) {
          let pos = limit - 1;
          while (pos > 0 && outScore[pos - 1] < s) { outScore[pos] = outScore[pos - 1]; outIdx[pos] = outIdx[pos - 1]; pos--; }
          outScore[pos] = s; outIdx[pos] = idx;
        }
      }
      return filled;
    }

    _applyScratchMove(geo, idx, actor, W, capTarget) {
      const cells = geo.cells, steps = geo.axisSteps;
      cells[idx] = actor; this._stones[actor]++; this._movesPlayed[actor]++; this._bumpReach(geo, idx, 1);

      let capCount = 0, pairs = 0;
      for (let a = 0; a < steps.length; a++) {
        const st = steps[a];
        for (const dir of [1, -1]) {
          const i1 = idx + st * dir, i2 = idx + st * dir * 2, i3 = idx + st * dir * 3;
          const o1 = cells[i1], o2 = cells[i2];
          if (o1 > 0 && o1 !== actor && o2 > 0 && o2 !== actor && cells[i3] === actor) {
            pairs++;
            this._capIdx[capCount] = i1; this._capOwn[capCount++] = o1;
            this._capIdx[capCount] = i2; this._capOwn[capCount++] = o2;
          }
        }
      }
      let cleared = 0;
      for (let i = 0; i < capCount; i++) {
        const ci = this._capIdx[i];
        if (cells[ci] > 0) {
          const own = cells[ci]; cells[ci] = 0; this._stones[own]--; this._bumpReach(geo, ci, -1);
          this._capIdx[cleared] = ci; this._capOwn[cleared++] = own;
        }
      }
      this._captures[actor] += pairs;

      let won = (this._captures[actor] >= capTarget);
      if (!won) {
        for (let a = 0; a < steps.length; a++) {
          const st = steps[a]; let len = 1, p = idx + st;
          while (cells[p] === actor) { len++; p += st; }
          p = idx - st;
          while (cells[p] === actor) { len++; p -= st; }
          if (len >= W) { won = true; break; }
        }
      }
      return { pairs, cleared, won };
    }

    _undoScratchMove(geo, idx, actor, rec) {
      const cells = geo.cells;
      this._captures[actor] -= rec.pairs;
      for (let i = 0; i < rec.cleared; i++) {
        const ci = this._capIdx[i], own = this._capOwn[i];
        cells[ci] = own; this._stones[own]++; this._bumpReach(geo, ci, 1);
      }
      cells[idx] = 0; this._stones[actor]--; this._movesPlayed[actor]--; this._bumpReach(geo, idx, -1);
    }

    _bestOppReply(geo, opp, n, W, capTarget, pr) {
      const cands = this._candBuf[1], count = this._getCandidates(geo, opp, cands);
      if (count === 0) return { bestOffense: 0, hasWin: false };
      this._prepareTargets(n, opp, pr);
      let bestScore = -1e9, bestOffense = 0;
      for (let i = 0; i < count; i++) {
        const s = this._scoreTile(geo, cands[i], opp, n, W, capTarget, pr, false, false);
        if ((this._lastFlags & 1) !== 0) return { bestOffense: this._lastOffense, hasWin: true };
        if (s > bestScore) { bestScore = s; bestOffense = this._lastOffense; }
      }
      return { bestOffense, hasWin: false };
    }

    chooseMove(state, player = null) {
      if (!state || !state.matchStarted || state.gameOver) return null;
      const actorObj = player || state.getActivePlayer();
      if (!actorObj) return null;

      const geo = this._ensureGeometry(state.boardRadius || 6, state.openingRadius ?? 2, state.diagonals !== false);
      const idToSlot = this._syncFromState(state, geo);
      const actor = idToSlot.get(actorObj.id);
      const n = Math.max(2, Math.min(6, (state.players || []).length));
      if (!actor) return null;

      const lv = Math.max(1, Math.min(6, Math.round(Number(actorObj.level) || 4)));
      const basePr = LEVEL_PROFILES[lv - 1];
      const W = Math.max(3, Math.min(12, Math.round(state.winLength || 5)));
      const capTarget = Math.max(1, state.effectiveCaptureTarget || state.getEffectiveCaptureTarget?.() || (3 + n));
      const eff = global.NyxNPCPersonality?.getEffectiveProfile?.(basePr, actorObj, state, n, this._captures, capTarget);
      const pr = eff?.profile || basePr, tMod = eff?.targetMod || null;

      const cands = this._candBuf[0], scores = this._scoreBuf;
      const count = this._getCandidates(geo, actor, cands);
      if (count === 0) return null;

      const toMove = (idx) => { const q = geo.idxToQ[idx], r = geo.idxToR[idx]; return { q, r, key: `${q},${r}` }; };
      if (count === 1) return toMove(cands[0]);

      this._prepareTargets(n, actor, pr, tMod);
      let winIdx = -1;
      for (let i = 0; i < count; i++) {
        const skipBlk = pr.blkM > 0 && Math.random() < pr.blkM;
        const skipOC = pr.capM > 0 && Math.random() < pr.capM;
        scores[i] = this._scoreTile(geo, cands[i], actor, n, W, capTarget, pr, skipBlk, skipOC);
        if ((this._lastFlags & 1) !== 0 && winIdx === -1) winIdx = cands[i];
      }
      if (winIdx !== -1) return toMove(winIdx);

      // 1-PLY PATH (L1-L4)
      if (pr.depth <= 1) {
        if (pr.noise > 0) for (let i = 0; i < count; i++) scores[i] += (Math.random() * 2 - 1) * pr.noise;
        const topN = this._extractTopK(cands, scores, count, Math.max(1, pr.pool));
        let chosen = this._topIdx[0];
        if (topN > 1) {
          const topScore = this._topScore[0], gapLim = Math.max(18, pr.noise * 2.2);
          let validPool = 1;
          for (let k = 1; k < topN; k++) { if (topScore - this._topScore[k] <= gapLim) validPool++; else break; }
          chosen = this._topIdx[Math.floor(Math.random() * validPool)];
        }
        return toMove(chosen);
      }

      // SHARP 2-PLY PATH (L5-L6)
      let rawTopK = pr.topK;
      if (pr.MP > 0 && n >= 5) rawTopK = Math.min(rawTopK, rawTopK >= 6 ? 3 : 2);
      else if (pr.MP > 0 && n === 4) rawTopK = Math.min(rawTopK, 4);
      const nTop = this._extractTopK(cands, scores, count, Math.max(2, rawTopK));
      const nextOpp = (actor % n) + 1, extraOpps = Math.max(0, n - 2);
      const baseRW = (pr.MP > 0 && n >= 4) ? Math.min(pr.rw, 0.56) : pr.rw;
      const replyWt = baseRW / (1 + MP_REPLY_DECAY * pr.MP * extraOpps);

      let bestIdx = this._topIdx[0], bestVal = -1e9;
      for (let k = 0; k < nTop; k++) {
        const mvIdx = this._topIdx[k], baseScore = this._topScore[k];
        const rec = this._applyScratchMove(geo, mvIdx, actor, W, capTarget);
        if (rec.won) { this._undoScratchMove(geo, mvIdx, actor, rec); return toMove(mvIdx); }
        const opp = this._bestOppReply(geo, nextOpp, n, W, capTarget, basePr);
        let val = opp.hasWin ? (baseScore - 9000) : (baseScore - opp.bestOffense * replyWt);
        this._undoScratchMove(geo, mvIdx, actor, rec);
        if (pr.noise > 0) val += (Math.random() * 2 - 1) * pr.noise;
        if (val > bestVal) { bestVal = val; bestIdx = mvIdx; }
      }
      return toMove(bestIdx);
    }

    scheduleTurnIfNeeded(state, onMoveApplied) {
      this.cancelScheduledTurn();
      if (!state || !state.matchStarted || state.gameOver || global.NyxRenderer?.isInFlipBook?.()) return false;
      const net = global.NetworkP2PManager;
      if (net?.isConnected?.() && net.role !== 'host') return false;
      const actor = state.getActivePlayer();
      if (!actor || actor.type !== 'npc') return false;

      const expectedTurn = state.turnNumber, expectedPlayerId = actor.id;
      this._timerId = setTimeout(() => {
        this._timerId = null;
        if (!state.matchStarted || state.gameOver || global.NyxTurnFX?.isBusy?.() || global.NyxRenderer?.isInFlipBook?.()) return;
        const cur = state.getActivePlayer();
        if (!cur || cur.id !== expectedPlayerId || state.turnNumber !== expectedTurn) return;
        const chosen = this.chooseMove(state, cur);
        if (!chosen) return;
        const ren = global.NyxRenderer;
        if (ren && typeof ren.playAnimatedNpcMove === 'function') { ren.playAnimatedNpcMove(chosen.q, chosen.r, cur); return; }
        const res = global.NyxRules?.applyMove?.(state, chosen.q, chosen.r, { skipUndoRecord: true });
        if (res?.ok && typeof onMoveApplied === 'function') onMoveApplied(res);
      }, this.thinkDelayMs);
      return true;
    }
  }

  const instance = new NyxNPCClass();
  global.NyxNPCClass = NyxNPCClass;
  global.NyxNPC = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_NPC', instance);
})(typeof window !== 'undefined' ? window : this);
