/**
 * @fileoverview Polyeris/cells/Polyeris_Menu_Lobby.js - Polyeris Lobby Adapter, Local Players, Advanced NPC & Match Launch
 * @description Wires Polyeris Lobby & Matches onto Hub UILobbyStem, and owns Polyeris's 6-slot CheTo
 * Local Players editor, Advanced NPC Controls page (mutually exclusive personalities), read-only preset
 * builder, and match save/resume/P2P launch lifecycle.
 */

(function(global) {
  'use strict';

  const Proto = global.PolyerisMenuAndHUDClass?.prototype;
  if (!Proto) return;

  const SHAPE_ORIENT_CYCLE = [
    { shapeKey: 'triangle', orientation: 'pointy' },
    { shapeKey: 'triangle', orientation: 'flat'   },
    { shapeKey: 'square',   orientation: 'pointy' },
    { shapeKey: 'square',   orientation: 'flat'   },
    { shapeKey: 'pentagon', orientation: 'pointy' },
    { shapeKey: 'pentagon', orientation: 'flat'   },
    { shapeKey: 'hexagon',  orientation: 'pointy' },
    { shapeKey: 'hexagon',  orientation: 'flat'   },
    { shapeKey: 'octogram', orientation: 'pointy' },
    { shapeKey: 'octogram', orientation: 'flat'   },
    { shapeKey: 'circle',   orientation: 'pointy' }
  ];

  // ── 1. SHARED HUB LOBBY & MATCHES STEM ATTACHMENT ─────────────────────────
  global.UILobbyStem.attachTo(Proto, {
    gameId: 'polyeris',
    idPrefix: 'polyeris',
    fallbackCode: 'PLY1',
    getState: () => global.PolyerisState,
    isGameStarted: (st) => !!st?.gameStarted,
    getActiveRosterCount: (st) => st?.getActiveRoster?.()?.length || 2,
    hasRosterConflicts: (st) => !!(st?.hasRosterConflicts ? st.hasRosterConflicts() : st?.hasDuplicateActiveColors?.()),
    resetRoster: (st) => st?.resetRoster?.(),
    applyDraftToState(st, m) {
      if (Array.isArray(m.roster) && m.roster.length === 6) st.roster = JSON.parse(JSON.stringify(m.roster));
      if (m.presetId) st.applyPreset?.(m.presetId);
      if (m.settings) st.settings = Object.assign({}, st.settings, m.settings);
    },
    buildDraftPayload(st, entered) {
      const curPreset = st.getActivePreset();
      return {
        game: 'polyeris',
        name: entered,
        playerCount: st.getActiveRoster().length,
        presetName: curPreset?.name || 'Max Rules',
        presetId: curPreset?.id,
        settings: st.settings,
        roster: st.roster
      };
    },
    beforeOpenLocalPlayers(host, st, ro) {
      host._rosterBackup = ro ? null : JSON.parse(JSON.stringify(st.roster));
      host._rosterPickedUp = false;
      host._rosterEditMode = host._rosterEditMode || 'color';
      host._rosterSelectedIdx = Math.max(0, Math.min(5, host._rosterSelectedIdx || 0));
    }
  });

  Proto.buildReadOnlyPresetFromSave = function(save) {
    const st = global.PolyerisState;
    const fallback = st?.getActivePreset?.() || { name: 'Max Rules', settings: st?.settings || {} };
    if (!save) return { ...fallback, isDefault: false, settings: Object.assign({}, fallback.settings) };
    const savedSettings = save.settings || save.snapshot?.settings || fallback.settings || {};
    return {
      id: save.presetId || save.id || 'ro_preset',
      name: save.presetName || fallback.name || 'Max Rules',
      isDefault: false,
      settings: Object.assign({}, fallback.settings, savedSettings)
    };
  };

  // ── 2. 6-SLOT ZONE LOCAL PLAYERS PAGE ("Local Players") ───────────────────
  Proto.renderLocalPlayersColumn = function() {
    const self = this;
    const st = global.PolyerisState;
    const math = global.PolyerisBoardMath;
    if (!st) return;

    const ro = this.isMatchReadOnly();
    const armedSave = this.getArmedSavedMatch();
    const savedRoster = (ro && armedSave)
      ? (Array.isArray(armedSave.roster) && armedSave.roster.length === 6 ? armedSave.roster : armedSave.snapshot?.roster)
      : null;
    const roster = savedRoster || st.roster;
    const resolvedPlayers = ro ? (armedSave?.snapshot?.players || (st.gameStarted ? st.players : null)) : null;
    const dupeColors = ro ? new Set() : st.getDuplicateActiveColors();
    const dupeShapes = ro ? new Set() : (st.getDuplicateActiveShapes ? st.getDuplicateActiveShapes() : new Set());
    const sel = Math.max(0, Math.min(5, this._rosterSelectedIdx || 0));
    this._rosterSelectedIdx = sel;

    let activeOrdinal = 0;
    const items = roster.map((slot, idx) => {
      const colHex = st.getColorHex(slot.colorKey);
      const normShape = st.normalizeShapeKey ? st.normalizeShapeKey(slot.shapeKey) : (slot.shapeKey === 'octagon' ? 'octogram' : slot.shapeKey);
      const isSelected = (idx === sel);
      const isPicked = !ro && isSelected && this._rosterPickedUp;
      const isDupe = !ro && slot.active && (dupeColors.has(slot.colorKey) || dupeShapes.has(normShape));
      const isAdvanced = !!(slot.active && slot.isNpc && slot.npcLevel === 7);
      const resolvedPlayer = (ro && slot.active && Array.isArray(resolvedPlayers))
        ? (resolvedPlayers.find(p => p && p.slotIdx === idx) || null)
        : null;
      const zShort = math?.ZONE_LABELS?.[idx] || `Zone ${idx + 1}`;
      const levelLabel = global.PolyerisNPCPersonality
        ? global.PolyerisNPCPersonality.formatRightSubLabel(slot, resolvedPlayer)
        : (!slot.active ? 'Empty' : (slot.isNpc ? `Level ${slot.npcLevel}` : 'Human'));
      if (slot.active) activeOrdinal++;
      const pNum = activeOrdinal;
      const rawCustom = slot.customName !== undefined
        ? slot.customName
        : (slot.name && !/^Player \d+$/.test(slot.name) ? slot.name : '');
      const cname = String(rawCustom || '').trim().slice(0, 12);

      let borderCol = ro ? '#953ffd' : '#334155';
      if (isPicked) borderCol = '#38bdf8';
      else if (isSelected) borderCol = '#ff9214';
      else if (slot.active) borderCol = ro ? '#953ffd' : (isDupe ? '#ff3333' : '#10f000');

      return {
        type: 'preset_name',
        id: `local-player-slot-${idx}`,
        title: slot.active ? `P${pNum}: ${cname || 'Player'}` : `Zone ${idx + 1} (${zShort})`,
        categoryIndexText: levelLabel,
        chetoPreview: slot.active ? { colorKey: slot.colorKey, shapeKey: slot.shapeKey, orientation: slot.orientation } : null,
        leftBorderColor: slot.active ? (ro ? '#953ffd' : colHex) : (isSelected ? '#ff9214' : (ro ? '#953ffd' : '#475569')),
        rightBorderColor: isAdvanced ? (isPicked ? '#ff9214' : (ro ? '#953ffd' : '#10f000')) : null,
        color: borderCol,
        isDoubleBorder: isSelected || isPicked,
        isRightSubDoubleOrange: isPicked,
        isLockedPurple: ro || !slot.active,
        ghost: !slot.active,
        allowGhostClick: true,
        allowRightSubClickWhenReadOnly: true,
        onRightSubClick: (isAdvanced && !self._rosterPickedUp) ? (rightPod) => {
          self._rosterSelectedIdx = idx;
          self.openAdvancedNpcControls?.(idx, rightPod);
        } : null,
        onLeftSubClick: (!ro && slot.active && !self._rosterPickedUp) ? (leftPod) => {
          self._rosterSelectedIdx = idx;
          self.openTextPopup({
            title: 'Player Name', placeholder: 'Player', initialValue: cname,
            maxLength: 12, allowEmpty: true, originNode: leftPod,
            onConfirm: (entered) => {
              const clean = String(entered || '').trim().slice(0, 12);
              slot.customName = clean;
              slot.name = clean || `Player ${idx + 1}`;
              st._namesLockedInMatch = false;
            }
          });
        } : null,
        onClick: () => {
          if (!ro && self._rosterPickedUp && idx !== self._rosterSelectedIdx) {
            st.swapRosterSlots(self._rosterSelectedIdx, idx);
            self._rosterSelectedIdx = idx;
          } else {
            self._rosterSelectedIdx = idx;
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
    const st = global.PolyerisState;
    if (!st || this.getCurrentPageTitle() !== 'Local Players') return;
    if (this.isMatchReadOnly?.()) { global.AudioSynth?.playCancel?.(); return; }
    const idx = Math.max(0, Math.min(5, this._rosterSelectedIdx || 0));
    const slot = st.roster[idx];

    if (action === 'color' || action === 'shape' || action === 'level') {
      if (!slot?.active || this._rosterPickedUp) { global.AudioSynth?.playCancel?.(); return; }
      this._rosterEditMode = action;
    } else if (action === 'toggle_active') {
      if (this._rosterPickedUp) { global.AudioSynth?.playCancel?.(); return; }
      if (slot.active && st.getActiveRoster().length <= 2) { global.AudioSynth?.playCancel?.(); return; }
      slot.active = !slot.active;
      this.buildScene();
    } else if (action === 'select_place') {
      this._rosterPickedUp = !this._rosterPickedUp;
      this.buildScene();
    }
    this.syncAll();
  };

  Proto.onLocalPlayerArrow = function(dir) {
    const st = global.PolyerisState;
    if (!st || this.getCurrentPageTitle() !== 'Local Players') return;
    const ro = !!this.isMatchReadOnly?.();
    const idx = Math.max(0, Math.min(5, this._rosterSelectedIdx || 0));

    if (dir === 'up' || dir === 'down') {
      const delta = (dir === 'up') ? -1 : 1;
      const next = (idx + delta + 6) % 6;
      if (!ro && this._rosterPickedUp) st.swapRosterSlots(idx, next);
      this._rosterSelectedIdx = next;
      global.AudioSynth?.playClick?.();
      this.buildScene();
      this.syncAll();
      return;
    }

    if (dir === 'left' || dir === 'right') {
      if (ro) { global.AudioSynth?.playCancel?.(); return; }
      const slot = st.roster[idx];
      if (!slot || !slot.active || this._rosterPickedUp) { global.AudioSynth?.playCancel?.(); return; }
      const step = (dir === 'right') ? 1 : -1;
      const mode = this._rosterEditMode || 'color';

      if (mode === 'color') {
        const cols = st.PLAYER_COLORS;
        const cur = cols.findIndex(c => c.key === slot.colorKey);
        slot.colorKey = cols[(cur + step + cols.length) % cols.length].key;
      } else if (mode === 'shape') {
        const curKey = st.normalizeShapeKey ? st.normalizeShapeKey(slot.shapeKey) : (slot.shapeKey === 'octagon' ? 'octogram' : slot.shapeKey);
        const cur = SHAPE_ORIENT_CYCLE.findIndex(s => s.shapeKey === curKey && (s.shapeKey === 'circle' || s.orientation === slot.orientation));
        const nextEntry = SHAPE_ORIENT_CYCLE[((cur >= 0 ? cur : 0) + step + SHAPE_ORIENT_CYCLE.length) % SHAPE_ORIENT_CYCLE.length];
        slot.shapeKey = nextEntry.shapeKey;
        slot.orientation = nextEntry.orientation;
      } else if (mode === 'level') {
        const curLvl = slot.isNpc ? (slot.npcLevel || 1) : 0;
        const nextLvl = (curLvl + step + 8) % 8;
        slot.isNpc = nextLvl > 0;
        slot.npcLevel = nextLvl > 0 ? nextLvl : 3;
        if (nextLvl === 7 && global.PolyerisNPCPersonality) {
          slot.npcConfig = global.PolyerisNPCPersonality.ensureConfig(slot.npcConfig);
        }
      }
      global.AudioSynth?.playClick?.();
      this.buildScene();
      this.syncAll();
    }
  };

  // ── 3. ADVANCED NPC CONTROLS PAGE ─────────────────────────────────────────
  Proto.openAdvancedNpcControls = function(slotIdx, originNode = null) {
    const st = global.PolyerisState, pers = global.PolyerisNPCPersonality;
    if (!st || !pers) return;
    const idx = Math.max(0, Math.min(5, Number(slotIdx) || 0));
    if (!this.isMatchReadOnly?.() && st.roster[idx]) {
      st.roster[idx].npcConfig = pers.ensureConfig(st.roster[idx].npcConfig);
    }
    this._advancedNpcSlotIdx = idx;
    this.pushColumn('Advanced NPC Controls', () => this.renderAdvancedNpcColumn(idx), { slotIdx: idx }, originNode);
  };

  Proto.renderAdvancedNpcColumn = function(slotIdx) {
    const self = this, st = global.PolyerisState, pers = global.PolyerisNPCPersonality;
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
      if (Array.isArray(players)) resolvedPlayer = players.find(p => p && p.slotIdx === idx) || null;
    }
    const cfg = ro ? pers.getResolvedDisplayConfig(slot, resolvedPlayer) : pers.ensureConfig(slot?.npcConfig);
    if (!ro && slot) slot.npcConfig = cfg;

    const refresh = () => { global.AudioSynth?.playClick?.(); self.buildScene(); self.syncAll(); };
    const lvRand = (cfg.level === 'random');
    const items = [
      {
        type: 'half_stepper', id: 'adv-npc-level', valText: pers.formatLevelLabel(cfg.level),
        color: ro ? '#953ffd' : (lvRand ? '#ff9214' : '#10f000'), isLocked: !ro && lvRand, isReadOnly: ro,
        onDelta: (d) => { if (!ro) { pers.stepLevel(cfg, d); refresh(); } }
      }
    ];
    (pers.PERSONALITY_DEFS || []).forEach(def => {
      const isOn = (cfg.personality === def.key);
      const onCol = def.isRandom ? '#ff9214' : '#10f000';
      items.push({
        type: 'preset_name', id: `adv-npc-pers-${def.key}`, title: def.label,
        categoryIndexText: isOn ? 'ON' : 'OFF',
        color: ro ? '#953ffd' : (isOn ? onCol : '#64748b'),
        rightBorderColor: ro ? '#953ffd' : (isOn ? onCol : '#94a3b8'),
        isDoubleBorder: isOn, isRightSubDoubleOrange: !ro && isOn && def.isRandom,
        isLockedPurple: ro, isReadOnly: ro,
        onClick: () => { if (!ro) { pers.togglePersonality(cfg, def.key); refresh(); } }
      });
    });
    this.renderColumn('Advanced NPC Controls', items);
  };

  // ── 4. MATCH NAMING GATE, SAVE / PROMOTE & RESUME LIFECYCLE ───────────────
  Proto._buildPolyerisSavePayload = function(overrideType = null, snapOpts = {}) {
    const st = global.PolyerisState, net = global.NetworkP2PManager, mc = global.MemoryCardManager;
    if (!st) return null;
    const curPreset = st.getActivePreset?.();
    const activeId = mc?.getActiveMatchId?.('polyeris');
    const existing = activeId ? mc?.getSaveById?.(activeId, 'polyeris') : null;
    const prevOnlineType = (existing?.matchType === 'Host' || existing?.matchType === 'Guest') ? existing.matchType : null;
    const mType = overrideType || (existing?.matchType === 'Done' ? 'Done' : (net?.role === 'host' ? 'Host' : (net?.role === 'guest' ? 'Guest' : (prevOnlineType || 'Local'))));
    const liveCode = (net && net.role !== 'offline') ? (net.roomCode || '') : '';
    const roomCode = (mType === 'Done') ? '' : (liveCode || existing?.roomCode || '');
    const liveRoster = (net && net.role !== 'offline') ? net.getRosterMetadata?.() : null;
    const rosterMeta = (liveRoster && (liveRoster.seatOwners?.length || liveRoster.roomSeats?.length)) ? liveRoster : (existing?.rosterMeta || null);
    return {
      matchName: st.matchName || 'Polyeris Match', matchType: mType, roomCode,
      playerCount: st.players?.length || st.getActiveRoster().length,
      presetName: curPreset?.name || 'Max Rules', presetId: curPreset?.id || st.activePresetId,
      settings: Object.assign({}, st.settings), roster: st.roster, rosterMeta,
      turnLog: global.NetTurnLog?.exportState?.() || null,
      snapshot: st.exportMatchSnapshot ? st.exportMatchSnapshot(snapOpts) : null
    };
  };

  Proto._captureNetSnap = function(snapOpts = { includeFlipBook: false }) {
    const id = global.MemoryCardManager?.getActiveMatchId?.('polyeris');
    return Object.assign({ id, game: 'polyeris' }, this._buildPolyerisSavePayload(null, snapOpts));
  };

  Proto._applyRemoteSnapshot = function(saveOrSnap) {
    const st = global.PolyerisState, ren = global.PolyerisRenderer, mc = global.MemoryCardManager;
    const snap = saveOrSnap?.snapshot || saveOrSnap;
    const wasStarted = !!st?.gameStarted;
    const preserveFlip = !(snap?.flipBook && snap.flipBook.base);
    if (!st || !snap || !st.importMatchSnapshot?.(snap, { preserveFlipBook: preserveFlip })) return false;
    global.PolyerisNPC?.cancel?.();
    if (saveOrSnap?.presetName) st._remotePresetName = saveOrSnap.presetName;
    if (saveOrSnap?.id) {
      mc?.setActiveMatchId?.(saveOrSnap.id, 'polyeris');
      this._armedMatchId = saveOrSnap.id;
      mc?.setSelectedMatchId?.(saveOrSnap.id, 'polyeris');
    }
    if (saveOrSnap?.turnLog && global.NetTurnLog) global.NetTurnLog.importState(saveOrSnap.turnLog);
    if (st.config) { st.config.pendingMatchName = ''; st.config.pendingRoomCode = ''; }
    st._namesLockedInMatch = true;
    this.closeSetupMenu();
    ren?.clearSelection?.();
    ren?.invalidateBackground?.();
    ren?.syncViewToActivePlayer?.(!wasStarted);
    if (!wasStarted) {
      ren?.resetCamera?.();
      this.syncAll();
      if (ren?.startMatchStartAnim) ren.startMatchStartAnim(() => { this.syncAll(); global.PolyerisNPC?.scheduleIfNeeded?.(); });
      else { global.AudioSynth?.playGameStartFinish?.(); global.PolyerisNPC?.scheduleIfNeeded?.(); }
    } else {
      this.syncAll();
      global.PolyerisNPC?.scheduleIfNeeded?.();
    }
    return true;
  };

  Proto._applyRemoteMatchStartInit = function(msg) {
    const snapWrap = msg?.snap, st = global.PolyerisState, mc = global.MemoryCardManager;
    if (!st || !snapWrap?.snapshot) return false;
    const saveId = msg.resolvedSaveId || msg.matchId || null;
    global.NetTurnLog?.reset?.(saveId, 'polyeris');
    if (saveId) {
      mc?.setActiveMatchId?.(saveId, 'polyeris');
      mc?.setSelectedMatchId?.(saveId, 'polyeris');
      this._armedMatchId = saveId;
    }
    st.gameStarted = false;
    this._applyRemoteSnapshot(Object.assign({}, snapWrap, saveId ? { id: saveId } : {}));
    const saved = this.saveActivePolyerisMatch?.();
    if (saved?.id) {
      this._armedMatchId = saved.id;
      mc?.setSelectedMatchId?.(saved.id, 'polyeris');
    }
    return true;
  };

  Proto.saveActivePolyerisMatch = function(overrideType = null) {
    const st = global.PolyerisState, mc = global.MemoryCardManager;
    if (!st?.gameStarted || !mc?.saveGameMatch) return null;
    return mc.saveGameMatch('polyeris', this._buildPolyerisSavePayload(overrideType));
  };

  Proto._resumeSavedMatch = function(save) {
    const st = global.PolyerisState, ren = global.PolyerisRenderer, mc = global.MemoryCardManager, net = global.NetworkP2PManager;
    if (!st || !save?.snapshot || !st.importMatchSnapshot?.(save.snapshot)) return false;
    global.PolyerisNPC?.cancel?.();
    global.PolyerisEndMatch?.resetAll?.();
    if (save.presetName) st._remotePresetName = save.presetName;
    if (save.turnLog && global.NetTurnLog) global.NetTurnLog.importState(save.turnLog);
    else global.NetTurnLog?.reset?.(save.id, 'polyeris');
    mc?.setActiveMatchId?.(save.id, 'polyeris');
    mc?.setSelectedMatchId?.(save.id, 'polyeris');
    if (st.config) { st.config.pendingMatchName = ''; st.config.pendingRoomCode = ''; }
    st._namesLockedInMatch = true;
    this._armedMatchId = save.id;
    if (save.matchType === 'Host' && net?.openSavedOnlineRoom) {
      net.openSavedOnlineRoom(save, { gameId: 'polyeris', openCanvas: false, autoSyncOnConnect: true });
    }
    this.closeSetupMenu();
    ren?.clearSelection?.();
    ren?.invalidateBackground?.();
    ren?.syncViewToActivePlayer?.(true);
    ren?.resetCamera?.();
    if (save.matchType === 'Host' && !net?.openSavedOnlineRoom && net?.role === 'host') {
      setTimeout(() => net.syncFullState?.('MATCH_RESUME'), 200);
    } else if (save.matchType === 'Guest' && net?.role === 'guest') {
      net.requestLogCatchUp?.();
    }
    this.syncAll();
    if (ren?.startMatchStartAnim) {
      ren.startMatchStartAnim(() => { this.syncAll(); global.PolyerisNPC?.scheduleIfNeeded?.(); });
    } else {
      global.AudioSynth?.playGameStartFinish?.();
      global.PolyerisNPC?.scheduleIfNeeded?.();
    }
    return true;
  };

  Proto.launchMatch = function() {
    const st = global.PolyerisState, mc = global.MemoryCardManager, net = global.NetworkP2PManager;
    if (!st) return;
    if (st.gameStarted && !st.gameOver) { this.closeSetupMenu(); return; }

    const armed = this._armedMatchId ? mc?.getSaveById?.(this._armedMatchId, 'polyeris') : null;
    if (armed && armed.matchType !== 'Draft' && !armed.isLobbyPlaceholder && armed.snapshot) {
      if (armed.matchType === 'Guest') {
        if (!net || net.role !== 'guest' || !net.isHostOnline?.()) {
          if (net?.openSavedOnlineRoom && armed.roomCode) {
            net.openSavedOnlineRoom(armed, { gameId: 'polyeris', openCanvas: true, autoEnterOnConnect: true, origin: 'polyeris-pod-begin-match' });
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
          net.openSavedOnlineRoom(armed, { gameId: 'polyeris', openCanvas: true, autoEnterOnConnect: true, origin: 'polyeris-pod-begin-match' });
          return;
        }
        global.AudioSynth?.playCancel?.();
        global.GameState?.showToast?.('⏳ Waiting for Host to start the match...');
        return;
      }
      if (armed.matchType === 'Host') {
        if (armed.presetId) st.applyPreset?.(armed.presetId);
        if (armed.settings) st.settings = Object.assign({}, st.settings, armed.settings);
        if (Array.isArray(armed.roster) && armed.roster.length === 6) st.roster = JSON.parse(JSON.stringify(armed.roster));
        if (net?.openSavedOnlineRoom && (net.role !== 'host' || String(net.roomCode || '').toUpperCase() !== String(armed.roomCode || '').toUpperCase())) {
          net.openSavedOnlineRoom(armed, { gameId: 'polyeris', openCanvas: false, autoSyncOnConnect: false });
        }
        this._executeNewMatchLaunch(armed.matchName || armed.name || 'Polyeris Match', armed);
        return;
      }
    }

    if (net?.role === 'guest' && net?.isConnected?.()) { global.AudioSynth?.playCancel?.(); return; }
    if (st.getActiveRoster().length < 2 || (st.hasRosterConflicts ? st.hasRosterConflicts() : st.hasDuplicateActiveColors())) {
      global.AudioSynth?.playCancel?.();
      return;
    }

    const existingName = String(
      armed?.matchName || armed?.name || (net?.role === 'host' ? net.matchName : '') || st.config?.pendingMatchName || ''
    ).trim();
    if (existingName) { this._executeNewMatchLaunch(existingName, armed); return; }

    this.openTextPopup({
      title: 'Name Your Match', initialValue: '', maxLength: 24,
      onConfirm: (entered) => {
        const clean = String(entered || '').trim();
        if (!clean) return;
        st.config.pendingMatchName = clean;
        if (net?.role === 'host') net.matchName = clean;
        this._executeNewMatchLaunch(clean, armed);
      }
    });
  };

  Proto._executeNewMatchLaunch = function(resolvedMatchName, armedDraft = null) {
    const st = global.PolyerisState, rules = global.PolyerisRules, ren = global.PolyerisRenderer;
    const mc = global.MemoryCardManager, net = global.NetworkP2PManager;
    if (!st) return;
    global.PolyerisNPC?.cancel?.();
    global.PolyerisEndMatch?.resetAll?.();

    st.matchName = String(resolvedMatchName || '').trim() || 'Polyeris Match';
    st.config.pendingMatchName = '';
    st.config.pendingRoomCode = '';
    st._namesLockedInMatch = true;
    this._armedMatchId = null;

    if (net?.role === 'host' && net.isConnected()) {
      global.RoomStatCanvas?._syncOrderedSeatsToHostGame?.('polyeris');
    }
    st.setupStartingBoard();
    if (rules) rules.evaluateTurnStart(st.getCurrentSlot(), st);

    const payload = this._buildPolyerisSavePayload(net?.role === 'host' ? 'Host' : 'Local');
    let saved = null;
    if (mc && payload) {
      saved = (armedDraft?.id && mc.promoteGameDraft)
        ? mc.promoteGameDraft('polyeris', armedDraft.id, payload)
        : (mc.saveGameMatch ? mc.saveGameMatch('polyeris', payload) : null);
      this._armedMatchId = saved?.id || null;
      mc.setSelectedMatchId?.(this._armedMatchId, 'polyeris');
    }
    global.NetTurnLog?.reset?.(saved?.id || mc?.getActiveMatchId?.('polyeris'), 'polyeris');
    if (net?.role === 'host' && net.isConnected()) {
      net.broadcastMatchStartInit?.({ gameId: 'polyeris', snap: this._captureNetSnap({ includeFlipBook: true }) });
    }

    this.closeSetupMenu();
    ren?.clearSelection?.();
    ren?.invalidateBackground?.();
    ren?.syncViewToActivePlayer?.(true);
    ren?.resetCamera?.();
    this.syncAll();

    if (ren?.startMatchStartAnim) {
      ren.startMatchStartAnim(() => { this.syncAll(); global.PolyerisNPC?.scheduleIfNeeded?.(); });
    } else {
      global.AudioSynth?.playGameStartFinish?.();
      global.PolyerisNPC?.scheduleIfNeeded?.();
    }
  };

  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Menu_Lobby', global.PolyerisMenuAndHUD);
  global.ROLL_CALL.set('Polyeris_Menu_Advanced_NPC', global.PolyerisMenuAndHUD);
})(typeof window !== 'undefined' ? window : this);
