/**
 * @fileoverview Polyeris/cells/Polyeris_Match_Log_Lab.js - Live Match Move Log & Export Tab
 * @description Wires #tab-match-log in the Tuning Drawer to decode PolyerisState.flipBook into a
 * clean, human- & AI-readable turn-by-turn move transcript (with rules, player levels, recruits,
 * captures, promotions, castling, king migrations & eliminations) plus 1-click Copy Moves & JSON export.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const PSHORT = Object.freeze({
    pawn: 'P', bard: 'B', knight: 'N', lance: 'L',
    rook: 'R', witch: 'W', mage: 'M', queen: 'Q', king: 'K'
  });

  function pCode(type) { return PSHORT[type] || (type ? String(type)[0].toUpperCase() : '?'); }

  function computeBoardMat(state) {
    const mat = {};
    if (!state?.board) return mat;
    const vals = state.PIECE_VALUES || { pawn: 1, bard: 2, knight: 3, lance: 4, rook: 5, witch: 6, mage: 7, queen: 8, king: 9 };
    state.board.forEach((cell) => {
      if (!cell?.piece || cell.piece.tombStone) return;
      const sl = cell.piece.owner;
      mat[sl] = (mat[sl] || 0) + (vals[cell.piece.type] || 0) + (cell.bard && !cell.bard.tombStone ? 3 : 0);
    });
    return mat;
  }

  function decodeMatchLog(state) {
    if (!state || !state.gameStarted) {
      return {
        ok: false,
        turns: 0,
        text: 'No active Polyeris match yet.\nStart or finish a Polyeris match, then click Refresh or Copy Moves.',
        json: ''
      };
    }

    const s = state.settings || {};
    const players = Array.isArray(state.players) ? state.players : [];
    const bySlot = new Map();
    players.forEach((p) => bySlot.set(p.slotIdx, p));
    const slotTag = (sl) => {
      const p = bySlot.get(sl);
      if (!p) return `S${sl}`;
      return `S${sl}(${p.isNpc ? `L${p.npcLevel || 3}` : 'HUM'})`;
    };

    const fb = state.flipBook || { base: null, entries: [] };
    const baseList = Array.isArray(fb.base?.b) ? fb.base.b : [];
    const entries = Array.isArray(fb.entries) ? fb.entries : [];

    // Reconstruct board state cleanly on a scratch Map (never mutates live PolyerisState)
    const board = new Map();
    const zones = new Map();
    const pts = {};
    players.forEach((p) => { pts[p.slotIdx] = 0; });
    for (let i = 0; i < baseList.length; i++) {
      const row = baseList[i];
      if (!Array.isArray(row) || row.length < 3) continue;
      if (row[2] === 'zone') zones.set(row[0], row[1]);
      else board.set(row[0], { owner: row[1], type: row[2], bard: !!row[3] });
    }

    const stats = {};
    players.forEach((p) => {
      stats[p.slotIdx] = { moves: 0, caps: 0, promos: 0, recruits: {} };
    });

    const moveLines = [];
    const order = Array.isArray(state.turnOrder) ? state.turnOrder : [];

    for (let ti = 0; ti < entries.length; ti++) {
      const ent = entries[ti];
      const tNum = ti + 1;
      if (!ent || (!(ent.m && ent.m.length) && !(ent.p && ent.p.length) && !(ent.s && ent.s.length))) {
        moveLines.push(`T${tNum}: (skip)`);
        continue;
      }

      const mList = Array.isArray(ent.m) ? ent.m : [];
      const pList = Array.isArray(ent.p) ? ent.p : [];
      const sList = Array.isArray(ent.s) ? ent.s : [];

      const zoneEvents = [];
      const remPieces = [];
      const addPieces = [];
      const scoreDeltas = [];

      for (let i = 0; i < sList.length; i++) {
        const [sl, newP] = sList[i];
        const delta = newP - (pts[sl] || 0);
        scoreDeltas.push({ slot: sl, newPts: newP, delta });
      }
      for (let i = 0; i < mList.length; i++) {
        const k = mList[i];
        if (zones.has(k)) {
          zoneEvents.push({ key: k, prevOwner: zones.get(k), newOwner: null });
        } else if (board.has(k)) {
          remPieces.push(Object.assign({ key: k }, board.get(k)));
        }
      }
      for (let i = 0; i < pList.length; i++) {
        const row = pList[i];
        if (!Array.isArray(row) || row.length < 3) continue;
        const [k, own, tp, brd] = row;
        if (tp === 'ep') continue;
        if (tp === 'zone') {
          zoneEvents.push({ key: k, prevOwner: zones.has(k) ? zones.get(k) : null, newOwner: own });
        } else {
          const prev = board.get(k) || null;
          addPieces.push({ key: k, owner: own, type: tp, bard: !!brd, prev });
        }
      }

      // Identify actor
      let actor = -1;
      const spend = scoreDeltas.find((d) => d.delta < 0);
      if (spend) actor = spend.slot;
      if (actor < 0) {
        const movedOwn = remPieces.find((r) => addPieces.some((a) => a.owner === r.owner));
        if (movedOwn) actor = movedOwn.owner;
      }
      if (actor < 0 && addPieces.length > 0) actor = addPieces[0].owner;
      if (actor < 0 && order.length > 0) actor = order[ti % order.length];

      const stSlot = stats[actor] || (stats[actor] = { moves: 0, caps: 0, promos: 0, recruits: {} });
      stSlot.moves++;

      const myRem = remPieces.filter((r) => r.owner === actor);
      const myAdd = addPieces.filter((a) => a.owner === actor);
      const tags = [];
      let desc = '';

      // 1. Castling (King + Rook moved simultaneously)
      const remK = myRem.find((r) => r.type === 'king'), remR = myRem.find((r) => r.type === 'rook');
      const addK = myAdd.find((a) => a.type === 'king'), addR = myAdd.find((a) => a.type === 'rook');
      if (remK && remR && addK && addR) {
        desc = `O-O K(${remK.key}->${addK.key}) R(${remR.key}->${addR.key})`;
      } else if (spend && myRem.length === 0 && myAdd.length >= 1) {
        // 2. Recruit or Emergency Rescue
        const a = myAdd[0];
        const isPairSpawn = a.prev && a.prev.owner === actor && !a.prev.bard && a.bard;
        const recType = isPairSpawn ? 'bard' : a.type;
        stSlot.recruits[recType] = (stSlot.recruits[recType] || 0) + 1;
        desc = isPairSpawn
          ? `REC B+@(${a.key}) [${spend.delta}pts]`
          : `REC ${pCode(recType)}@(${a.key}) [${spend.delta}pts]`;
      } else if (myAdd.length >= 1) {
        // 3. Standard Move, Capture, Promotion, Bard Split/Join
        let dst = myAdd.find((a) => !a.prev || a.prev.owner !== actor || a.prev.type !== a.type) || myAdd[0];
        let src = myRem[0] || myAdd.find((a) => a !== dst && a.prev && a.prev.owner === actor && a.prev.bard && !a.bard);
        const srcKey = src ? src.key : '?';
        const srcType = src ? (src.prev && src.prev.bard && !src.bard ? 'bard' : src.type) : dst.type;
        const isCap = !!(dst.prev && dst.prev.owner !== actor);
        const epRem = !isCap ? remPieces.find((r) => r.owner !== actor && r.type !== 'king') : null;
        if (isCap) {
          stSlot.caps++;
          desc = `${pCode(srcType)}x${pCode(dst.prev.type)} (${srcKey})x(${dst.key})`;
        } else if (epRem) {
          stSlot.caps++;
          desc = `${pCode(srcType)}x${pCode(epRem.type)} (${srcKey})->(${dst.key})[EP@${epRem.key}]`;
        } else if (dst.prev && dst.prev.owner === actor && !dst.prev.bard && dst.bard) {
          desc = `${pCode(srcType)}+${pCode(dst.prev.type)} (${srcKey})->(${dst.key})[JOIN]`;
        } else {
          desc = `${pCode(srcType)} (${srcKey})->(${dst.key})`;
        }
        if (src && dst.type !== srcType && !(dst.prev && dst.prev.owner === actor)) {
          stSlot.promos++;
          desc += `=${pCode(dst.type)}`;
        }
      } else {
        desc = '(state update)';
      }

      // Check eliminations, queen succession, zone conquers & point gains
      const remOppKings = remPieces.filter((r) => r.owner !== actor && r.type === 'king');
      for (let i = 0; i < remOppKings.length; i++) {
        const rk = remOppKings[i];
        const succ = addPieces.some((a) => a.owner === rk.owner && a.type === 'king');
        tags.push(succ ? `Q-SUCC:${slotTag(rk.owner)}` : `ELIM:${slotTag(rk.owner)}`);
      }
      for (let i = 0; i < zoneEvents.length; i++) {
        const ze = zoneEvents[i];
        if (ze.newOwner === actor) tags.push(ze.prevOwner !== null ? `CONQUER:${ze.key}` : `MIGRATE:${ze.key}`);
      }
      const gain = scoreDeltas.find((d) => d.slot === actor && d.delta > 0);
      if (gain) tags.push(`+${gain.delta}pts`);

      moveLines.push(`T${tNum} ${slotTag(actor)}: ${desc}${tags.length ? ` [${tags.join(', ')}]` : ''}`);

      // Advance scratch board/zones/pts cleanly
      for (let i = 0; i < zoneEvents.length; i++) {
        const ze = zoneEvents[i];
        if (ze.newOwner === null) zones.delete(ze.key);
        else {
          if (ze.prevOwner !== null && ze.prevOwner !== ze.newOwner) {
            board.forEach((pc) => { if (pc.owner === ze.prevOwner) pc.owner = ze.newOwner; });
          }
          zones.set(ze.key, ze.newOwner);
        }
      }
      for (let i = 0; i < mList.length; i++) {
        if (!zones.has(mList[i])) board.delete(mList[i]);
      }
      for (let i = 0; i < addPieces.length; i++) {
        const a = addPieces[i];
        board.set(a.key, { owner: a.owner, type: a.type, bard: a.bard });
      }
      for (let i = 0; i < scoreDeltas.length; i++) {
        pts[scoreDeltas[i].slot] = scoreDeltas[i].newPts;
      }
    }

    // Build header & roster summary
    const matNow = computeBoardMat(state);
    const rulesStr = [
      s.fullBoard !== false ? 'Full(235)' : 'Small(163)',
      s.recruiting ? 'Rec:ON' : 'Rec:OFF',
      s.fairyPieces ? 'Fairy:ON' : 'Fairy:OFF',
      s.promotionMode === 'normal' ? 'Promo:Normal' : 'Promo:Polyeris',
      s.queenSuccession ? 'QSucc:ON' : 'QSucc:OFF',
      s.kingMigration ? 'KMig:ON' : 'KMig:OFF',
      s.tombStoning ? 'Tomb:ON' : 'Tomb:OFF',
      s.enPassant ? 'EP:ON' : 'EP:OFF',
      s.forwardLongDiagonals ? 'FDiag:ON' : 'FDiag:OFF'
    ].join(' | ');

    const statusStr = state.gameOver
      ? `FINISHED (${state.endReason || 'end'}${state.winnerSlot !== null && state.winnerSlot !== undefined ? ` — Winner: ${slotTag(state.winnerSlot)}` : ''})`
      : `IN PROGRESS (Turn ${state.turnNumber || entries.length + 1})`;

    const header = [
      `=== POLYERIS LIVE MATCH LOG ===`,
      `Status: ${statusStr} | Plies Recorded: ${entries.length}`,
      `Rules: ${rulesStr}`,
      `TurnOrder: [${order.map((sl) => slotTag(sl)).join(', ')}]`,
      `--- PLAYERS & RECRUIT SUMMARY ---`
    ];

    players.forEach((p) => {
      const st = stats[p.slotIdx] || { moves: 0, caps: 0, promos: 0, recruits: {} };
      const recStr = Object.keys(st.recruits).length
        ? Object.entries(st.recruits).map(([k, v]) => `${v}${pCode(k)}`).join(',')
        : 'none';
      header.push(
        `  ${slotTag(p.slotIdx).padEnd(10)} ${String(p.name || '').padEnd(10)} ${p.eliminated ? 'ELIM ' : 'ALIVE'} | ` +
        `Mat=${matNow[p.slotIdx] || 0}m Pts=${p.points || 0} | Mv=${st.moves} Cap=${st.caps} Pro=${st.promos} | Rec=[${recStr}]`
      );
    });
    header.push(`--- MOVE LIST (${moveLines.length} turns) ---`);

    const fullText = header.concat(moveLines).join('\n');
    const jsonPayload = JSON.stringify({
      format: 'polyeris_live_match_v1',
      exportedAt: new Date().toISOString(),
      status: statusStr,
      winnerSlot: state.winnerSlot,
      endReason: state.endReason,
      settings: s,
      turnOrder: order,
      players: players.map((p) => ({
        slotIdx: p.slotIdx, name: p.name, colorKey: p.colorKey,
        isNpc: !!p.isNpc, npcLevel: p.npcLevel || 3, homeZone: p.homeZone,
        eliminated: !!p.eliminated, points: p.points || 0, boardMat: matNow[p.slotIdx] || 0
      })),
      flipBook: fb
    });

    return { ok: true, turns: entries.length, text: fullText, json: jsonPayload };
  }

  class PolyerisMatchLogLabClass {
    constructor() {
      this.audio = null;
      this.drawerLab = null;
      this._initialized = false;
      this._lastDecoded = null;
      this._archivedMatch = null;
    }

    archiveCurrentMatch(state = global.PolyerisState) {
      const decoded = decodeMatchLog(state);
      if (decoded && decoded.ok && decoded.turns > 0) {
        this._archivedMatch = Object.assign({ archived: true }, decoded);
      }
      return this._archivedMatch;
    }

    refresh() {
      const box = document.getElementById('match-log-preview-box');
      const badge = document.getElementById('match-log-status-badge');
      let decoded = decodeMatchLog(global.PolyerisState);
      if (decoded.ok && decoded.turns > 0) {
        this._archivedMatch = Object.assign({ archived: false }, decoded);
      } else if (this._archivedMatch) {
        decoded = this._archivedMatch;
      }
      this._lastDecoded = decoded;
      if (badge) {
        badge.textContent = decoded.ok
          ? `${decoded.archived ? 'Last match: ' : ''}${decoded.turns} turns (${(decoded.text.length / 1024).toFixed(1)} KB)`
          : 'No active match';
      }
      if (box) {
        box.textContent = decoded.text;
        box.scrollTop = box.scrollHeight;
      }
      return decoded;
    }

    init(dom, audio, drawerLab = null) {
      if (this._initialized) return;
      this.audio = audio || global.AudioSynth;
      this.drawerLab = drawerLab || global.TuningDrawerLab;

      const pane = document.getElementById('tab-match-log');
      if (!pane) return;
      this._initialized = true;

      const btnRefresh = document.getElementById('btn-refresh-match-log');
      const btnCopyText = document.getElementById('btn-copy-match-log-text');
      const btnCopyJson = document.getElementById('btn-copy-match-log-json');

      const tabBtn = document.querySelector('[data-tab="tab-match-log"]');
      if (tabBtn) tabBtn.addEventListener('click', () => this.refresh());

      const drawerBtn = dom?.btnToggleTuning || document.getElementById('btn-toggle-tuning');
      if (drawerBtn) drawerBtn.addEventListener('click', () => setTimeout(() => this.refresh(), 50));

      if (btnRefresh) {
        btnRefresh.addEventListener('click', () => {
          this.refresh();
          this.audio?.playClick?.();
        });
      }

      if (btnCopyText) {
        btnCopyText.addEventListener('click', () => {
          const d = this.refresh();
          const out = d.text || '';
          if (this.drawerLab?._copyTextWithFeedback) {
            this.drawerLab._copyTextWithFeedback(out, btnCopyText, '📋 Match move log copied!');
          } else if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(out).catch(() => {});
          }
          this.audio?.playClick?.();
        });
      }

      if (btnCopyJson) {
        btnCopyJson.addEventListener('click', () => {
          const d = this.refresh();
          if (!d.ok || !d.json) return;
          if (this.drawerLab?._copyTextWithFeedback) {
            this.drawerLab._copyTextWithFeedback(d.json, btnCopyJson, '📦 Full replay JSON copied!');
          } else if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(d.json).catch(() => {});
          }
          this.audio?.playClick?.();
        });
      }

      this.refresh();
    }
  }

  const instance = new PolyerisMatchLogLabClass();
  global.PolyerisMatchLogLabClass = PolyerisMatchLogLabClass;
  global.PolyerisMatchLogLab = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Match_Log_Lab', instance);
})(typeof window !== 'undefined' ? window : globalThis);
