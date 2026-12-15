/**
 * @fileoverview Nyx_Nox_Nott/cells/Nyx_Menu_Lobby.js - Nyx Lobby Adapter, Local Players, Advanced NPC & Match Launch
 * @description Wires Nyx Lobby & Matches onto Hub UILobbyStem, and owns Nyx's 6-slot Polyhedron Local Players
 * editor, Advanced NPC Controls page, read-only preset builder, and match save/resume/P2P launch lifecycle.
 */

(function(global) {
  'use strict';

  const Proto = global.NyxMenuAndHUDClass
    ? global.NyxMenuAndHUDClass.prototype
    : (global.NyxMenuAndHUD ? Object.getPrototypeOf(global.NyxMenuAndHUD) : null);
  if (!Proto) return;

  // ── 1. SHARED HUB LOBBY & MATCHES STEM ATTACHMENT ─────────────────────────
  global.UILobbyStem.attachTo(Proto, {
    gameId: 'nyx_nox_nott',
    idPrefix: 'nyx',
    fallbackCode: 'NYX1',
    getState: () => global.NyxState,
    isGameStarted: (nyx) => !!nyx?.matchStarted,
    getActiveRosterCount: (nyx) => nyx?.getActiveRoster?.()?.length || 2,
    hasRosterConflicts: (nyx) => !!nyx?.hasDuplicateActiveColors?.(),
    getMatchCardColor: (m) => (m?.matchType === 'Done' ? '#953ffd' : '#3d6eff'),
    resetRoster: (nyx) => nyx?.resetRoster?.(),
    applyDraftToState(nyx, m) {
      if (Array.isArray(m.roster) && m.roster.length === 6) {
        nyx.roster = JSON.parse(JSON.stringify(m.roster));
        nyx.syncConfigFromRoster();
      }
      if (m.presetId) {
        const pIdx = nyx.presets.findIndex(p => p.id === m.presetId);
        if (pIdx >= 0) {
          nyx.activePresetIndex = pIdx;
          nyx.applyPresetToState(nyx.presets[pIdx]);
        }
      }
      if (m.settings) nyx.setConfig(m.settings);
    },
    buildDraftPayload(nyx, entered) {
      const curPreset = nyx.getActivePreset();
      return {
        game: 'nyx_nox_nott',
        name: entered,
        playerCount: nyx.getActiveRoster().length,
        presetName: curPreset?.name || 'Classic',
        presetId: curPreset?.id,
        settings: {
          diagonals: nyx.diagonals !== false,
          visualAids: nyx.visualAids !== false,
          winLength: nyx.winLength,
          captureTarget: nyx.config.captureTarget,
          openingRadius: nyx.openingRadius,
          boardRadius: nyx.boardRadius
        },
        roster: nyx.roster
      };
    },
    beforeOpenLocalPlayers(host, nyx, ro) {
      host._rosterBackup = ro ? null : JSON.parse(JSON.stringify(nyx.roster));
      host._rosterPickedUp = false;
      host._rosterEditMode = host._rosterEditMode || 'color';
      host._localPlayersSelectedIdx = Math.max(0, Math.min(5, host._localPlayersSelectedIdx || 0));
    }
  });

  Proto.buildReadOnlyPresetFromSave = function(save) {
    const fallback = global.NyxState?.getActivePreset?.() || { name: 'Classic', diagonals: true, visualAids: true, captureTarget: 3, winLength: 5, openingRadius: 2, boardRadius: 6 };
    if (!save) return { ...fallback, isDefault: false };
    const st = save.settings || save.snapshot || {};
    return {
      id: save.presetId || save.id || 'ro_preset',
      name: save.presetName || fallback.name || 'Classic',
      isDefault: false,
      diagonals: st.diagonals ?? fallback.diagonals ?? true,
      visualAids: st.visualAids ?? fallback.visualAids ?? true,
      captureTarget: st.captureTarget ?? fallback.captureTarget ?? 3,
      winLength: st.winLength ?? fallback.winLength ?? 5,
      openingRadius: st.openingRadius ?? fallback.openingRadius ?? 2,
      boardRadius: st.boardRadius ?? fallback.boardRadius ?? 6
    };
  };

  // ── 2. ROOM-STYLE LOCAL PLAYERS PAGE ("Local Players") ────────────────────
  Proto.renderLocalPlayersColumn = function() {
    const self = this;
    const nyx = global.NyxState;
    if (!nyx) return;

    const ro = this.isMatchReadOnly();
    const armedSave = this.getArmedSavedMatch();
    const savedRoster = (ro && armedSave)
      ? (Array.isArray(armedSave.roster) && armedSave.roster.length === 6 ? armedSave.roster : armedSave.snapshot?.roster)
      : null;
    const roster = savedRoster || nyx.roster;
    const resolvedPlayers = ro ? (armedSave?.snapshot?.players || (nyx.matchStarted ? nyx.players : null)) : null;
    const dupes = ro ? new Set() : nyx.getDuplicateActiveColors();
    const sel = Math.max(0, Math.min(5, this._localPlayersSelectedIdx || 0));
    this._localPlayersSelectedIdx = sel;

    let activeSeen = 0;
    const items = roster.map((slot, idx) => {
      const meta = nyx.getColorMeta(slot.color);
      const isSelected = (idx === sel);
      const isPicked = !ro && isSelected && this._rosterPickedUp;
      const isDupe = !ro && slot.active && dupes.has(slot.color);
      const isAdvanced = !!(slot.active && slot.level === 7);
      const activeIdx = slot.active ? activeSeen++ : -1;
      const resolvedPlayer = (ro && activeIdx >= 0 && Array.isArray(resolvedPlayers)) ? (resolvedPlayers[activeIdx] || null) : null;
      const levelLabel = global.NyxNPCPersonality
        ? global.NyxNPCPersonality.formatRightSubLabel(slot, resolvedPlayer)
        : (!slot.active ? 'Empty' : ((slot.level || 0) === 0 ? 'Human' : `Level ${slot.level}`));

      let borderCol = ro ? '#953ffd' : '#334155';
      if (isPicked) borderCol = '#38bdf8';
      else if (isSelected) borderCol = '#ff9214';
      else if (slot.active) borderCol = ro ? '#953ffd' : (isDupe ? '#ff3333' : '#10f000');

      const fallbackSnapName = (ro && slot.active)
        ? (armedSave?.snapshot?.players?.[idx]?.customName || armedSave?.rosterMeta?.roomSeats?.filter(s => s && s.active !== false)?.[idx]?.customName || '')
        : '';
      const cname = String(slot.customName || fallbackSnapName || '').trim().slice(0, 12);

      return {
        type: 'preset_name',
        id: `local-player-slot-${idx}`,
        title: slot.active ? `P${idx + 1}: ${cname || 'Player'}` : `Player ${idx + 1}`,
        categoryIndexText: levelLabel,
        polyColor: slot.active ? slot.color : null,
        leftBorderColor: slot.active ? (ro ? '#953ffd' : meta.hex) : (isSelected ? '#ff9214' : (ro ? '#953ffd' : '#475569')),
        rightBorderColor: isAdvanced ? (isPicked ? '#ff9214' : (ro ? '#953ffd' : '#10f000')) : null,
        color: borderCol,
        isDoubleBorder: isSelected || isPicked,
        isRightSubDoubleOrange: isPicked,
        isLockedPurple: ro || !slot.active,
        ghost: !slot.active,
        allowGhostClick: true,
        allowRightSubClickWhenReadOnly: true,
        onRightSubClick: (isAdvanced && !self._rosterPickedUp) ? (rightPod) => {
          self._localPlayersSelectedIdx = idx;
          self.openAdvancedNpcControls?.(idx, rightPod);
        } : null,
        onLeftSubClick: (!ro && slot.active && !self._rosterPickedUp) ? (leftPod) => {
          self._localPlayersSelectedIdx = idx;
          self.openTextPopup({
            title: 'Player Name', placeholder: 'Player', initialValue: cname,
            maxLength: 12, allowEmpty: true, originNode: leftPod,
            onConfirm: (entered) => {
              slot.customName = String(entered || '').trim().slice(0, 12);
              nyx._namesLockedInMatch = false;
            }
          });
        } : null,
        onClick: () => {
          if (!ro && self._rosterPickedUp && idx !== self._localPlayersSelectedIdx && slot.active) {
            const cur = self._localPlayersSelectedIdx;
            const tmp = nyx.roster[cur];
            nyx.roster[cur] = nyx.roster[idx];
            nyx.roster[idx] = tmp;
            nyx.syncConfigFromRoster();
            self._localPlayersSelectedIdx = idx;
          } else {
            self._localPlayersSelectedIdx = idx;
            if (ro || !slot.active) self._rosterPickedUp = false;
          }
          global.AudioSynth?.playClick?.();
          self.buildScene();
          self.syncAll();
        }
      };
    });

    this.renderColumn('Local Players', items);

    if (this.listTrait) {
      const slotTop = 132 + sel * 166, slotBot = slotTop + 154;
      const curOff = this.listTrait.targetScrollOffset || 0;
      const maxS = this.listTrait.getMaxScroll?.() || 0;
      let nextOff = curOff;
      if (slotTop + curOff < 40) nextOff = 40 - slotTop;
      else if (slotBot + curOff > 760) nextOff = 760 - slotBot;
      nextOff = Math.max(-maxS, Math.min(0, nextOff));
      this.listTrait.targetScrollOffset = nextOff;
      this.listTrait.scrollOffset = nextOff;
      this.listTrait.layoutChildren?.();
    }
  };

  Proto.onLocalPlayerButton = function(action) {
    const nyx = global.NyxState;
    if (!nyx || this.getCurrentPageTitle() !== 'Local Players') return;
    if (this.isMatchReadOnly?.()) { global.AudioSynth?.playCancel?.(); return; }
    const idx = Math.max(0, Math.min(5, this._localPlayersSelectedIdx || 0));
    const slot = nyx.roster[idx];

    if (action === 'color' || action === 'level') {
      if (!slot?.active || this._rosterPickedUp) { global.AudioSynth?.playCancel?.(); return; }
      this._rosterEditMode = action;
    } else if (action === 'toggle_active') {
      if (this._rosterPickedUp) { global.AudioSynth?.playCancel?.(); return; }
      const next = slot?.active ? nyx.removeSlot(idx) : nyx.activateSlot(idx);
      if (next < 0) { global.AudioSynth?.playCancel?.(); return; }
      this._localPlayersSelectedIdx = next;
      this.buildScene();
    } else if (action === 'select_place') {
      if (!slot?.active && !this._rosterPickedUp) { global.AudioSynth?.playCancel?.(); return; }
      this._rosterPickedUp = !this._rosterPickedUp;
      this.buildScene();
    }
    this.syncAll();
  };

  Proto.onLocalPlayerArrow = function(dir) {
    const nyx = global.NyxState;
    if (!nyx || this.getCurrentPageTitle() !== 'Local Players') return;
    const ro = !!this.isMatchReadOnly?.();
    const idx = Math.max(0, Math.min(5, this._localPlayersSelectedIdx || 0));

    if (dir === 'up' || dir === 'down') {
      const delta = (dir === 'up') ? -1 : 1;
      if (!ro && this._rosterPickedUp) {
        const next = nyx.moveSlot(idx, delta);
        if (next === idx) { global.AudioSynth?.playCancel?.(); return; }
        this._localPlayersSelectedIdx = next;
      } else {
        this._localPlayersSelectedIdx = (idx + delta + 6) % 6;
      }
      global.AudioSynth?.playClick?.();
      this.buildScene();
      this.syncAll();
      return;
    }

    if (dir === 'left' || dir === 'right') {
      if (ro) { global.AudioSynth?.playCancel?.(); return; }
      const slot = nyx.roster[idx];
      if (!slot?.active || this._rosterPickedUp) { global.AudioSynth?.playCancel?.(); return; }
      const step = (dir === 'right') ? 1 : -1;
      if ((this._rosterEditMode || 'color') === 'level') nyx.cycleSlotLevel(idx, step);
      else nyx.cycleSlotColor(idx, step);
      global.AudioSynth?.playClick?.();
      this.buildScene();
      this.syncAll();
    }
  };

  // ── 3. ADVANCED NPC CONTROLS PAGE ─────────────────────────────────────────
  Proto.openAdvancedNpcControls = function(slotIdx, originNode = null) {
    const nyx = global.NyxState, pers = global.NyxNPCPersonality;
    if (!nyx || !pers) return;
    const idx = Math.max(0, Math.min(5, Number(slotIdx) || 0));
    if (!this.isMatchReadOnly?.() && nyx.roster[idx]) {
      nyx.roster[idx].npcConfig = pers.ensureConfig(nyx.roster[idx].npcConfig);
    }
    this._advancedNpcSlotIdx = idx;
    this.pushColumn('Advanced NPC Controls', () => this.renderAdvancedNpcColumn(idx), {}, originNode);
  };

  Proto.renderAdvancedNpcColumn = function(slotIdx) {
    const self = this, nyx = global.NyxState, pers = global.NyxNPCPersonality;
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

    const refresh = () => { global.AudioSynth?.playClick?.(); self.buildScene(); self.syncAll(); };
    const lvRand = cfg.level === 'random';
    const items = [
      {
        type: 'preset_name', id: 'adv-npc-random-all', title: 'Random',
        categoryIndexText: cfg.randomAll ? 'ON' : 'OFF',
        color: ro ? '#953ffd' : (cfg.randomAll ? '#ff9214' : '#64748b'),
        rightBorderColor: ro ? '#953ffd' : (cfg.randomAll ? '#ff9214' : '#94a3b8'),
        isRightSubDoubleOrange: !ro && cfg.randomAll, isLockedPurple: ro, isReadOnly: ro,
        onClick: () => { if (!ro) { pers.toggleRandomAll(cfg); refresh(); } }
      },
      {
        type: 'half_stepper', id: 'adv-npc-level', valText: pers.formatLevelLabel(cfg.level),
        color: ro ? '#953ffd' : (lvRand ? '#ff9214' : '#10f000'), isLocked: !ro && lvRand, isReadOnly: ro,
        onDelta: (d) => { if (!ro) { pers.stepLevel(cfg, d); refresh(); } }
      }
    ];
    (pers.TRAIT_DEFS || []).forEach(def => {
      const val = cfg[def.key], isRand = (val === 'random');
      items.push({
        type: 'half_stepper', id: `adv-npc-trait-${def.key}`, valText: pers.formatTraitLabel(def, val),
        color: ro ? '#953ffd' : (isRand ? '#ff9214' : '#10f000'), isLocked: !ro && isRand, isReadOnly: ro,
        onDelta: (d) => { if (!ro) { pers.stepTrait(cfg, def.key, d); refresh(); } }
      });
    });
    this.renderColumn('Advanced NPC Controls', items);
  };

  // ── 4. MATCH NAMING GATE, SAVE / PROMOTE & RESUME LIFECYCLE ───────────────
  Proto._buildNyxSavePayload = function(overrideType = null, snapOpts = {}) {
    const nyx = global.NyxState, net = global.NetworkP2PManager, mc = global.MemoryCardManager;
    if (!nyx) return null;
    const curPreset = nyx.getActivePreset?.();
    const activeId = mc?.getActiveMatchId?.('nyx_nox_nott');
    const existing = activeId ? mc?.getSaveById?.(activeId, 'nyx_nox_nott') : null;
    const prevOnlineType = (existing?.matchType === 'Host' || existing?.matchType === 'Guest') ? existing.matchType : null;
    const mType = overrideType || (existing?.matchType === 'Done' ? 'Done' : (net?.role === 'host' ? 'Host' : (net?.role === 'guest' ? 'Guest' : (prevOnlineType || 'Local'))));
    const liveCode = (net && net.role !== 'offline') ? (net.roomCode || '') : '';
    const roomCode = (mType === 'Done') ? '' : (liveCode || existing?.roomCode || '');
    const liveRoster = (net && net.role !== 'offline') ? net.getRosterMetadata?.() : null;
    const rosterMeta = (liveRoster && (liveRoster.seatOwners?.length || liveRoster.roomSeats?.length)) ? liveRoster : (existing?.rosterMeta || null);
    return {
      matchName: nyx.matchName || 'Nyx Match', matchType: mType, roomCode,
      playerCount: nyx.players?.length || nyx.getActiveRoster().length,
      presetName: curPreset?.name || 'Classic', presetId: curPreset?.id || null,
      settings: { diagonals: nyx.diagonals !== false, visualAids: nyx.visualAids !== false, winLength: nyx.winLength, captureTarget: nyx.config.captureTarget, openingRadius: nyx.openingRadius, boardRadius: nyx.boardRadius },
      roster: nyx.roster, rosterMeta,
      turnLog: global.NetTurnLog?.exportState?.() || null,
      snapshot: nyx.exportMatchSnapshot ? nyx.exportMatchSnapshot(snapOpts) : null
    };
  };

  Proto._captureNetSnap = function(snapOpts = { includeFlipBook: false }) {
    const id = global.MemoryCardManager?.getActiveMatchId?.('nyx_nox_nott');
    return Object.assign({ id, game: 'nyx_nox_nott' }, this._buildNyxSavePayload(null, snapOpts));
  };

  Proto._applyRemoteSnapshot = function(saveOrSnap) {
    const nyx = global.NyxState, mc = global.MemoryCardManager;
    const snap = saveOrSnap?.snapshot || saveOrSnap;
    const wasStarted = !!nyx?.matchStarted, prevRadius = nyx?.boardRadius;
    if (global.NyxRenderer?.isInFlipBook?.()) global.NyxRenderer.exitFlipBook(true);
    const hasFlip = !!(snap?.flipBook?.base);
    if (!nyx || !snap || !nyx.importMatchSnapshot?.(snap, { preserveFlipBook: !hasFlip })) return false;
    global.NyxNPC?.cancelScheduledTurn?.();
    if (saveOrSnap?.id) {
      mc?.setActiveMatchId?.(saveOrSnap.id, 'nyx_nox_nott');
      this._armedMatchId = saveOrSnap.id;
      mc?.setSelectedMatchId?.(saveOrSnap.id, 'nyx_nox_nott');
    }
    if (saveOrSnap?.turnLog && global.NetTurnLog) global.NetTurnLog.importState(saveOrSnap.turnLog);
    nyx._namesLockedInMatch = true;
    this.closeSetupMenu();
    if (!wasStarted) {
      global.NyxRenderer?.startMatch?.(nyx.boardRadius || 6);
    } else {
      global.NyxRenderer?.clearTransientFX?.({ keepRipplesAndArches: true });
      if (prevRadius !== nyx.boardRadius) global.NyxBoardFX?.invalidateBackground?.();
      if (nyx.gameOver) {
        if (nyx.winner?.reason === 'line') {
          const winLines = nyx.winner.lines || (nyx.winner.lineKeys?.length >= 2 ? [nyx.winner.lineKeys] : []);
          const winPlayer = nyx.getPlayerById?.(nyx.winner.playerId);
          global.NyxTurnFX?.ensureWinArch?.(winLines, winPlayer?.color || 'blue');
        }
        global.NyxEndMatch?.scheduleVictoryPopup?.();
      } else if (!global.NetTurnLog?.hasPendingEntries?.() && !global.NetTurnLog?.active) {
        global.NyxRenderer?._onTurnReady?.();
      }
    }
    this.syncAll();
    return true;
  };

  Proto._applyRemoteMatchStartInit = function(msg) {
    const snapWrap = msg?.snap, nyx = global.NyxState, mc = global.MemoryCardManager;
    if (!nyx || !snapWrap?.snapshot) return false;
    const saveId = msg.resolvedSaveId || msg.matchId || null;
    global.NetTurnLog?.reset?.(saveId, 'nyx_nox_nott');
    if (saveId) {
      mc?.setActiveMatchId?.(saveId, 'nyx_nox_nott');
      mc?.setSelectedMatchId?.(saveId, 'nyx_nox_nott');
      this._armedMatchId = saveId;
    }
    nyx.matchStarted = false;
    this._applyRemoteSnapshot(Object.assign({}, snapWrap, saveId ? { id: saveId } : {}));
    const saved = this.saveActiveNyxMatch?.();
    if (saved?.id) {
      this._armedMatchId = saved.id;
      mc?.setSelectedMatchId?.(saved.id, 'nyx_nox_nott');
    }
    return true;
  };

  Proto.saveActiveNyxMatch = function(overrideType = null) {
    const nyx = global.NyxState, mc = global.MemoryCardManager;
    if (!nyx?.matchStarted || !mc?.saveGameMatch) return null;
    return mc.saveGameMatch('nyx_nox_nott', this._buildNyxSavePayload(overrideType));
  };

  Proto._resumeSavedMatch = function(save) {
    const nyx = global.NyxState, mc = global.MemoryCardManager, net = global.NetworkP2PManager;
    if (!nyx || !save?.snapshot || !nyx.importMatchSnapshot?.(save.snapshot)) return false;
    global.NyxNPC?.cancelScheduledTurn?.();
    global.NyxEndMatch?.resetAll?.();
    if (save.turnLog && global.NetTurnLog) global.NetTurnLog.importState(save.turnLog);
    else global.NetTurnLog?.reset?.(save.id, 'nyx_nox_nott');
    mc?.setActiveMatchId?.(save.id, 'nyx_nox_nott');
    mc?.setSelectedMatchId?.(save.id, 'nyx_nox_nott');
    if (nyx.config) { nyx.config.pendingMatchName = ''; nyx.config.pendingRoomCode = ''; }
    nyx._namesLockedInMatch = true;
    this._armedMatchId = save.id;
    this._capCycleIdx = 0;
    if (save.matchType === 'Host' && net?.openSavedOnlineRoom) {
      net.openSavedOnlineRoom(save, { gameId: 'nyx_nox_nott', openCanvas: false, autoSyncOnConnect: true });
    }
    this.closeSetupMenu();
    global.NyxRenderer?.startMatch?.(nyx.boardRadius || 6);
    if (save.matchType === 'Host' && !net?.openSavedOnlineRoom && net?.role === 'host') {
      setTimeout(() => net.syncFullState?.('MATCH_RESUME'), 200);
    } else if (save.matchType === 'Guest' && net?.role === 'guest') {
      net.requestLogCatchUp?.();
    }
    this.syncAll();
    return true;
  };

  Proto.launchMatch = function() {
    const nyx = global.NyxState, mc = global.MemoryCardManager, net = global.NetworkP2PManager;
    if (!nyx) return;
    if (!this.active) {
      if (net?.isConnected?.() && net.role !== 'host') { global.AudioSynth?.playCancel?.(); return; }
      if (nyx.getActiveRoster().length < 2 || nyx.hasDuplicateActiveColors()) { global.AudioSynth?.playCancel?.(); return; }
      this._executeNewMatchLaunch(nyx.matchName || 'Nyx Match', null);
      return;
    }
    if (nyx.matchStarted && !nyx.gameOver) { this.closeSetupMenu(); return; }

    const armed = this._armedMatchId ? mc?.getSaveById?.(this._armedMatchId, 'nyx_nox_nott') : null;
    if (armed && armed.matchType !== 'Draft' && !armed.isLobbyPlaceholder && armed.snapshot) {
      if (armed.matchType === 'Guest') {
        if (!net || net.role !== 'guest' || !net.isHostOnline?.()) {
          if (net?.openSavedOnlineRoom && armed.roomCode) {
            net.openSavedOnlineRoom(armed, { gameId: 'nyx_nox_nott', openCanvas: true, autoEnterOnConnect: true, origin: 'nyx-pod-begin-match' });
            return;
          }
          global.AudioSynth?.playCancel?.();
          return;
        }
        if (net.pendingMatchStartSnap) { net.enterLoadedMatch?.(); return; }
      }
      this._resumeSavedMatch(armed);
      return;
    }
    if (armed && armed.isLobbyPlaceholder) {
      if (armed.matchType === 'Guest') {
        if (net?.pendingMatchStartSnap) { net.enterLoadedMatch?.(); return; }
        if (net?.openSavedOnlineRoom && armed.roomCode) {
          net.openSavedOnlineRoom(armed, { gameId: 'nyx_nox_nott', openCanvas: true, autoEnterOnConnect: true, origin: 'nyx-pod-begin-match' });
          return;
        }
        global.AudioSynth?.playCancel?.();
        global.GameState?.showToast?.('⏳ Waiting for Host to start the match...');
        return;
      }
      if (armed.matchType === 'Host') {
        if (armed.presetId) nyx.applyPreset?.(armed.presetId);
        if (armed.settings) Object.assign(nyx, armed.settings);
        if (Array.isArray(armed.roster) && armed.roster.length === 6) nyx.roster = JSON.parse(JSON.stringify(armed.roster));
        if (net?.openSavedOnlineRoom && (net.role !== 'host' || String(net.roomCode || '').toUpperCase() !== String(armed.roomCode || '').toUpperCase())) {
          net.openSavedOnlineRoom(armed, { gameId: 'nyx_nox_nott', openCanvas: false, autoSyncOnConnect: false });
        }
        this._executeNewMatchLaunch(armed.matchName || armed.name || 'Nyx Match', armed);
        return;
      }
    }

    if (net?.role === 'guest' && net?.isConnected?.()) { global.AudioSynth?.playCancel?.(); return; }
    if (nyx.getActiveRoster().length < 2 || nyx.hasDuplicateActiveColors()) { global.AudioSynth?.playCancel?.(); return; }

    const existingName = String(
      armed?.matchName || armed?.name || (net?.role === 'host' ? net.matchName : '') || nyx.config?.pendingMatchName || ''
    ).trim();
    if (existingName) { this._executeNewMatchLaunch(existingName, armed); return; }

    this.openTextPopup({
      title: 'Name Your Match', initialValue: '', maxLength: 24,
      onConfirm: (entered) => {
        const clean = String(entered || '').trim();
        if (!clean) return;
        nyx.config.pendingMatchName = clean;
        if (net?.role === 'host') net.matchName = clean;
        this._executeNewMatchLaunch(clean, armed);
      }
    });
  };

  Proto._executeNewMatchLaunch = function(resolvedMatchName, armedDraft = null) {
    const nyx = global.NyxState, mc = global.MemoryCardManager, net = global.NetworkP2PManager;
    if (!nyx) return;
    global.NyxNPC?.cancelScheduledTurn?.();
    global.NyxEndMatch?.resetAll?.();

    nyx.matchName = String(resolvedMatchName || '').trim() || 'Nyx Match';
    nyx.config.pendingMatchName = '';
    nyx.config.pendingRoomCode = '';
    nyx._namesLockedInMatch = true;
    this._armedMatchId = null;
    this._capCycleIdx = 0;
    if (net?.role === 'host' && net.isConnected()) {
      global.RoomStatCanvas?._syncOrderedSeatsToHostGame?.('nyx_nox_nott');
    }
    nyx.initMatch();

    const payload = this._buildNyxSavePayload(net?.role === 'host' ? 'Host' : 'Local');
    let saved = null;
    if (mc && payload) {
      saved = (armedDraft?.id && mc.promoteGameDraft)
        ? mc.promoteGameDraft('nyx_nox_nott', armedDraft.id, payload)
        : (mc.saveGameMatch ? mc.saveGameMatch('nyx_nox_nott', payload) : null);
      this._armedMatchId = saved?.id || null;
      mc.setSelectedMatchId?.(this._armedMatchId, 'nyx_nox_nott');
    }
    global.NetTurnLog?.reset?.(saved?.id || mc?.getActiveMatchId?.('nyx_nox_nott'), 'nyx_nox_nott');
    if (net?.role === 'host' && net.isConnected()) {
      net.broadcastMatchStartInit?.({ gameId: 'nyx_nox_nott', snap: this._captureNetSnap({ includeFlipBook: true }) });
    }
    this.closeSetupMenu();
    global.NyxRenderer?.startMatch?.(nyx.boardRadius || 6);
    this.syncAll();
  };

  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_Menu_Lobby', global.NyxMenuAndHUD);
  global.ROLL_CALL.set('Nyx_Menu_Advanced_NPC', global.NyxMenuAndHUD);
})(typeof window !== 'undefined' ? window : this);
