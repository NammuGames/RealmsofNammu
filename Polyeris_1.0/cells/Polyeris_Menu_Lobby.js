/**
 * @fileoverview Polyeris_1.0/cells/Polyeris_Menu_Lobby.js - Puzzle/Nyx Lobby, Matches & 6-Slot Local Players
 * @description Attaches the Lobby tree pages onto PolyerisMenuAndHUDClass.prototype:
 *   1. "Lobby" (Matches, Local Players [N/6], Host / Room, Join)
 *   2. "Matches" (New Match draft creator, draft cards, Copy & Quit Match toggles)
 *   3. "Local Players" (6 zone/turn-order cards with ghosted empty seats & live flanking CheTos):
 *      - Left Sidebar Arrows: Up/Down moves highlight (or swaps picked-up card); Left/Right cycles
 *        whichever setting (Color, Shape, or Level) is selected on the Right Sidebar.
 *      - Right Sidebar: Color, Shape, Level, Activate/Remove, Select/Place, Confirm.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const Proto = global.PolyerisMenuAndHUDClass?.prototype;
  if (!Proto) return;

  // All 11 Base Player-Shape + Orientation combinations (Circle has 1)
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

  function getPolyMatchList(menu) {
    const mc = global.MemoryCardManager;
    if (mc?.listSaves) return mc.listSaves('polyeris');
    if (!Array.isArray(menu._polyMatches)) menu._polyMatches = [];
    return menu._polyMatches;
  }

  Proto.clearPendingDeletions = function() {
    this._pendingDeleteIds?.clear?.();
    this._pendingDeleteCommit = null;
    this._matchDeleteMode = false;
    this._matchCopyMode = false;
  };

  Proto.commitPendingDeletions = function() {
    const hasIds = this._pendingDeleteIds && this._pendingDeleteIds.size > 0;
    const fn = this._pendingDeleteCommit;
    if (hasIds && typeof fn === 'function') {
      const ids = new Set(this._pendingDeleteIds);
      this.clearPendingDeletions();
      fn(ids);
      return true;
    }
    this.clearPendingDeletions();
    return false;
  };

  Proto.getArmedSavedMatch = function() {
    if (!this._armedMatchId) return null;
    const found = getPolyMatchList(this).find(m => m.id === this._armedMatchId) || null;
    if (!found) { this._armedMatchId = null; return null; }
    return found.matchType !== 'Draft' ? found : null;
  };

  Proto.isMatchReadOnly = function() {
    const net = global.NetworkP2PManager;
    if (net?.role === 'guest' && net?.isConnected?.()) return true;
    return !!this.getArmedSavedMatch?.();
  };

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

  Proto.restoreSelectedMatchFromCache = function() {
    const mc = global.MemoryCardManager;
    const st = global.PolyerisState;
    const cachedId = mc?.getSelectedMatchId?.('polyeris');
    if (!cachedId) return null;
    const m = getPolyMatchList(this).find(x => x.id === cachedId) || null;
    if (!m) { mc.setSelectedMatchId?.(null, 'polyeris'); return null; }
    this._armedMatchId = m.id;
    if (st?.config) st.config.pendingMatchName = (m.matchType === 'Draft') ? (m.matchName || m.name || '') : '';
    if (st && m.matchType === 'Draft') {
      st._namesLockedInMatch = false;
      if (Array.isArray(m.roster) && m.roster.length === 6) st.roster = JSON.parse(JSON.stringify(m.roster));
      if (m.presetId) st.applyPreset?.(m.presetId);
      if (m.settings) st.settings = Object.assign({}, st.settings, m.settings);
    }
    return m;
  };

  Proto._startHostRoomStatCanvas = function(originId = 'polyeris-pod-lobby-host') {
    const net = global.NetworkP2PManager, st = global.PolyerisState;
    if (!net || !st) { global.AudioSynth?.playCancel?.(); return; }
    const code = st.config?.pendingRoomCode || global.MemoryCardManager?.generateUniqueRoomCode?.('polyeris') || 'PLY1';
    if (st.config) st.config.pendingRoomCode = code;
    const matchName = String(st.config?.pendingMatchName || '').trim();
    const transferCount = net.getLocalRoomTransferCount?.('polyeris') || 1;
    net.hostRoom(code, { gameId: 'polyeris', matchName, localPlayerCount: transferCount }).catch(() => {});
    global.RoomStatCanvas?.open?.({ origin: originId });
  };

  Proto._startGuestSearchingCanvas = async function(code, originId = 'polyeris-pod-lobby-join') {
    const net = global.NetworkP2PManager, st = global.PolyerisState, mc = global.MemoryCardManager;
    if (!net || !st) { global.AudioSynth?.playCancel?.(); return; }
    const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (clean.length < 4) return;
    const hadStartedOrLocked = !!(this.getArmedSavedMatch?.() || st._namesLockedInMatch);
    if (net.role === 'host') {
      await net.closeRoomAndSave?.({ skipSave: !st.gameStarted });
    } else if (net.role === 'guest' || net.searchingCode) {
      await net.leaveRoom?.();
    }
    this._armedMatchId = null;
    mc?.setSelectedMatchId?.(null, 'polyeris');
    mc?.setActiveMatchId?.(null, 'polyeris');
    st.matchName = '';
    if (st.config) { st.config.pendingMatchName = ''; st.config.pendingRoomCode = ''; }
    if (hadStartedOrLocked) st.resetRoster?.();
    net._awaitingEnterMatch = false;
    const transferCount = net.getLocalRoomTransferCount?.('polyeris') || 1;
    net.joinRoom(clean, { gameId: 'polyeris', keepSearching: true, localPlayerCount: transferCount }).catch(() => {});
    global.RoomStatCanvas?.open?.({ origin: originId, mode: 'lobby', savedMatch: null });
  };

  // ── 1. LOBBY COLUMN ("Lobby") ─────────────────────────────────────────────
  Proto.renderLobbyColumn = function() {
    const self = this;
    const st = global.PolyerisState;
    const net = global.NetworkP2PManager;
    if (!st) return;

    const list = getPolyMatchList(this);
    const armed = list.find(m => m.id === this._armedMatchId) || null;
    const armedSave = this.getArmedSavedMatch();
    const isStartedSave = !!armedSave;
    const ro = this.isMatchReadOnly();
    const isHosting = !isStartedSave && net?.role === 'host';
    const isOnlineSave = !!(isStartedSave && (armedSave.matchType === 'Host' || (armedSave.matchType === 'Guest' && !!(armedSave.roomCode || (net?.role === 'guest' && net.roomCode)))));
    const savedRoster = (isStartedSave && (Array.isArray(armedSave.roster) ? armedSave.roster : armedSave.snapshot?.roster)) || null;
    const activeCount = isStartedSave
      ? (savedRoster ? savedRoster.filter(s => s?.active).length : (armedSave.playerCount || st.getActiveRoster().length))
      : st.getActiveRoster().length;
    const saveCode = isOnlineSave ? String(armedSave.roomCode || (net?.role !== 'offline' ? net?.roomCode : '') || '----').toUpperCase() : '';
    const isInSavedRoom = !!(isOnlineSave && net && net.role !== 'offline' && String(net.roomCode || '').toUpperCase() === saveCode);
    const savedRoomCount = isInSavedRoom
      ? (net.getRoomSeats?.().filter(s => s?.active !== false).length || activeCount)
      : (armedSave?.rosterMeta?.roomSeats?.filter?.(s => s?.active !== false)?.length || activeCount);
    const hasDupes = !ro && (st.hasRosterConflicts ? st.hasRosterConflicts() : st.hasDuplicateActiveColors());
    const pendingName = String(st.config?.pendingMatchName || (isHosting ? net.matchName : '') || '').trim();
    const topLeftTitle = armed ? (armed.matchName || armed.name) : (pendingName || 'Select Match');
    const topRightTag = armed ? (global.MemoryCardManager?.getMatchTagLabel?.(armed) || `${armed.matchType || 'Draft'} ${armed.tagNumber || '001'}`) : 'Create';

    const items = [
      {
        type: 'preset_name', id: 'lobby-matches',
        title: topLeftTitle, categoryIndexText: topRightTag,
        color: armed ? '#ff8800' : '#10f000', isDoubleBorder: !!armed,
        onClick: () => {
          self._matchCopyMode = false;
          self._matchDeleteMode = false;
          self.pushColumn('Matches', () => self.renderMatchesColumn());
        }
      },
      {
        type: 'preset_name', id: 'lobby-local-players',
        title: 'Local Players',
        categoryIndexText: `${activeCount}/6`,
        color: ro ? '#953ffd' : (hasDupes ? '#ff3333' : '#10f000'),
        isLockedPurple: ro,
        isRightSubDoubleOrange: hasDupes,
        onClick: () => {
          self._rosterBackup = ro ? null : JSON.parse(JSON.stringify(st.roster));
          self._rosterPickedUp = false;
          self._rosterEditMode = self._rosterEditMode || 'color';
          self._rosterSelectedIdx = Math.max(0, Math.min(5, self._rosterSelectedIdx || 0));
          self.pushColumn('Local Players', () => self.renderLocalPlayersColumn());
        }
      },
      isStartedSave
        ? (isOnlineSave
            ? {
                type: 'preset_name', id: 'lobby-room-open',
                title: `Room ${saveCode}`,
                categoryIndexText: `${savedRoomCount}/6`,
                color: '#10f000',
                onClick: () => {
                  if (!net?.openSavedOnlineRoom) { global.AudioSynth?.playCancel?.(); return; }
                  net.openSavedOnlineRoom(armedSave, { gameId: 'polyeris', openCanvas: true, origin: 'polyeris-pod-lobby-room-open' });
                }
              }
            : { type: 'base', id: 'lobby-host', title: 'Host', color: '#953ffd', ghost: true, isReadOnly: true })
        : (isHosting
            ? {
                type: 'preset_name', id: 'lobby-room-open',
                title: `Room ${net.roomCode || '----'}`,
                categoryIndexText: `${net.getRoomSeats?.().filter(s => s?.active !== false).length || activeCount}/6`,
                color: '#10f000',
                onClick: () => { global.RoomStatCanvas?.open?.({ origin: 'polyeris-pod-lobby-room-open' }); }
              }
            : {
                type: 'base', id: 'lobby-host', title: 'Host', color: '#10f000',
                onClick: () => self._startHostRoomStatCanvas('polyeris-pod-lobby-host')
              }),
      {
        type: 'base', id: 'lobby-join', title: 'Join', color: '#3d6eff',
        onClick: () => {
          if (!net?.joinRoom) { global.AudioSynth?.playCancel?.(); return; }
          self.openTextPopup({
            title: 'Enter Room Code', initialValue: '', maxLength: 4, uppercase: true,
            onConfirm: (code) => { self._startGuestSearchingCanvas(code, 'polyeris-pod-lobby-join'); }
          });
        }
      }
    ];

    this.renderColumn('Lobby', items);
  };

  // ── 2. MATCHES COLUMN ("Matches") ─────────────────────────────────────────
  Proto.renderMatchesColumn = function() {
    const self = this;
    const st = global.PolyerisState;
    const mc = global.MemoryCardManager;
    const list = getPolyMatchList(this);
    const pendingDel = self._pendingDeleteIds || (self._pendingDeleteIds = new Set());
    const visibleList = list.filter(m => !pendingDel.has(m.id));
    const isDelete = !!this._matchDeleteMode;
    const isCopy = !isDelete && !!this._matchCopyMode;

    const items = [
      {
        type: 'preset_name', id: 'match-new',
        title: 'New Match', categoryIndexText: 'Create',
        color: (isDelete || isCopy) ? '#64748b' : '#10f000',
        isReadOnly: isDelete || isCopy,
        onClick: () => {
          self.openTextPopup({
            title: 'New Match Name', initialValue: '',
            onConfirm: (entered) => {
              const net = global.NetworkP2PManager;
              if (st.config) st.config.pendingRoomCode = '';
              if (net && net.role !== 'offline' && !net._isMatchActive?.()) net.leaveRoom?.();
              if (self.getArmedSavedMatch?.() || st._namesLockedInMatch) st.resetRoster?.();
              const curPreset = st.getActivePreset();
              const draft = mc?.createDraft ? mc.createDraft({
                game: 'polyeris', name: entered, playerCount: st.getActiveRoster().length,
                presetName: curPreset?.name || 'Max Rules', presetId: curPreset?.id,
                settings: st.settings, roster: st.roster
              }, 'polyeris') : null;
              if (draft) {
                self._armedMatchId = draft.id;
                mc?.setSelectedMatchId?.(draft.id, 'polyeris');
                st.config.pendingMatchName = draft.matchName || draft.name;
              }
              self.popColumn();
            }
          });
        }
      }
    ];

    visibleList.forEach((m, idx) => {
      const mName = m.matchName || m.name || `Match ${idx + 1}`;
      const isArmed = (m.id === self._armedMatchId);
      let col = '#3d6eff', isDouble = false;
      if (isDelete) col = '#ff3333';
      else if (isCopy) col = '#fff700';
      else if (isArmed) { col = '#ff8800'; isDouble = true; }

      items.push({
        type: 'preset_name', id: `match-card-${idx}`,
        title: mName, categoryIndexText: mc?.getMatchTagLabel ? mc.getMatchTagLabel(m) : `${m.matchType || 'Draft'} ${m.tagNumber || '001'}`,
        color: col, isDoubleBorder: isDouble,
        onClick: () => {
          if (isDelete) {
            pendingDel.add(m.id);
            self._pendingDeleteCommit = (ids) => {
              const prevArmedId = self._armedMatchId || null;
              const prevLocked = !!st._namesLockedInMatch;
              const deletedNames = new Set(), deletedCodes = new Set();
              let deletedArmed = false;
              ids.forEach(id => {
                const entry = mc?.getSaveById?.(id, 'polyeris');
                if (entry?.matchName || entry?.name) deletedNames.add(String(entry.matchName || entry.name).trim());
                if (entry?.roomCode) deletedCodes.add(String(entry.roomCode).toUpperCase());
                if (id === prevArmedId) deletedArmed = true;
                mc?.deleteSavedMatch?.(id, 'polyeris');
              });
              const noSaves = !(mc?.listSaves?.('polyeris')?.length);
              const curPendName = String(st.config?.pendingMatchName || '').trim();
              const curPendCode = String(st.config?.pendingRoomCode || '').toUpperCase();
              if (deletedArmed || noSaves || (curPendName && deletedNames.has(curPendName))) {
                self._armedMatchId = null;
                mc?.setSelectedMatchId?.(null, 'polyeris');
                st.matchName = '';
                if (st.config) { st.config.pendingMatchName = ''; st.config.pendingRoomCode = ''; }
                if (deletedArmed || prevLocked || noSaves) st.resetRoster?.();
              } else if (curPendCode && deletedCodes.has(curPendCode)) {
                st.config.pendingRoomCode = '';
              }
              const net = global.NetworkP2PManager;
              const liveCode = String(net?.roomCode || '').toUpperCase();
              if (net && net.role !== 'offline' && (deletedArmed || noSaves || deletedCodes.has(liveCode) || (net.matchName && deletedNames.has(String(net.matchName).trim())))) {
                net.matchName = '';
                net.leaveRoom?.();
              }
            };
            if (visibleList.length <= 1) self._matchDeleteMode = false;
            global.AudioSynth?.playClick?.();
            self.buildScene();
            return;
          }
          if (isCopy) {
            self.openTextPopup({
              title: 'Copy Match Name', initialValue: `${mName} (Copy)`,
              onConfirm: (entered) => {
                self._matchCopyMode = false;
                const net = global.NetworkP2PManager;
                if (st.config) st.config.pendingRoomCode = '';
                if (net && net.role !== 'offline' && !net._isMatchActive?.()) net.leaveRoom?.();
                const copy = mc?.cloneMatchToDraft?.(m.id, entered, 'polyeris');
                if (copy) {
                  self._armedMatchId = copy.id;
                  mc?.setSelectedMatchId?.(copy.id, 'polyeris');
                  st.config.pendingMatchName = copy.matchName || copy.name;
                  if (Array.isArray(copy.roster) && copy.roster.length === 6) st.roster = JSON.parse(JSON.stringify(copy.roster));
                  st._namesLockedInMatch = false;
                }
                self.popColumn();
              }
            });
            return;
          }
          const net = global.NetworkP2PManager;
          if (!isArmed && st.config) st.config.pendingRoomCode = '';
          if (!isArmed && net && net.role !== 'offline' && !net._isMatchActive?.()) net.leaveRoom?.();
          self._armedMatchId = m.id;
          mc?.setSelectedMatchId?.(m.id, 'polyeris');
          const mType = m.matchType || 'Draft';
          st.config.pendingMatchName = (mType === 'Draft') ? mName : '';
          if (mType === 'Draft') {
            st._namesLockedInMatch = false;
            if (Array.isArray(m.roster) && m.roster.length === 6) st.roster = JSON.parse(JSON.stringify(m.roster));
            if (m.presetId) st.applyPreset?.(m.presetId);
            if (m.settings) st.settings = Object.assign({}, st.settings, m.settings);
            self.popColumn();
            return;
          }
          if ((mType === 'Host' || (mType === 'Guest' && m.roomCode)) && net) {
            if (net.openSavedOnlineRoom) {
              net.openSavedOnlineRoom(m, { gameId: 'polyeris', openCanvas: true, origin: 'polyeris-pod-match-reentry' });
            } else {
              global.RoomStatCanvas?.open?.({ origin: 'polyeris-pod-match-reentry', mode: 'saved_reentry', savedMatch: m });
            }
            return;
          }
          if (net && net.role !== 'offline') net.leaveRoom?.();
          self.popColumn();
        }
      });
    });

    if (visibleList.length > 0 || isCopy) {
      items.push({
        type: 'base', id: 'match-copy-btn', title: isCopy ? '✖ Cancel Copy' : 'Copy', color: '#fff700',
        onClick: () => { self._matchDeleteMode = false; self._matchCopyMode = !isCopy; self.buildScene(); }
      });
    }
    if (visibleList.length > 0 || isDelete) {
      items.push({
        type: 'base', id: 'match-quit-btn', title: isDelete ? '✖ Cancel Quit Match' : 'Quit Match', color: '#ff3333',
        onClick: () => { self._matchCopyMode = false; self._matchDeleteMode = !isDelete; self.buildScene(); }
      });
    }

    this.renderColumn('Matches', items);
  };

  // ── 3. 6-SLOT ZONE LOCAL PLAYERS PAGE ("Local Players") ───────────────────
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
            title: 'Player Name',
            placeholder: 'Player',
            initialValue: cname,
            maxLength: 12,
            allowEmpty: true,
            originNode: leftPod,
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

    // Keep highlighted / picked-up card scrolled cleanly into view
    if (this.listTrait) {
      const slotTop = 132 + sel * 166;
      const slotBot = slotTop + 154;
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

  // ── 4. RIGHT SIDEBAR MODE BUTTONS & LEFT SIDEBAR ARROW HANDLERS ───────────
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
      if (slot.active && st.getActiveRoster().length <= 2) {
        global.AudioSynth?.playCancel?.();
        return;
      }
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

    // UP / DOWN: move highlight OR swap picked-up card with adjacent (active or ghosted) slot
    if (dir === 'up' || dir === 'down') {
      const delta = (dir === 'up') ? -1 : 1;
      const next = (idx + delta + 6) % 6;
      if (!ro && this._rosterPickedUp) {
        st.swapRosterSlots(idx, next);
      }
      this._rosterSelectedIdx = next;
      global.AudioSynth?.playClick?.();
      this.buildScene();
      this.syncAll();
      return;
    }

    // LEFT / RIGHT: cycle the active setting (Color, Shape, or Level) on the highlighted active card
    if (dir === 'left' || dir === 'right') {
      if (ro) { global.AudioSynth?.playCancel?.(); return; }
      const slot = st.roster[idx];
      if (!slot || !slot.active || this._rosterPickedUp) {
        global.AudioSynth?.playCancel?.();
        return;
      }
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
        const curLvl = slot.isNpc ? (slot.npcLevel || 1) : 0; // 0 = Human, 1..6 = NPC Level, 7 = Advanced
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

  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Menu_Lobby', global.PolyerisMenuAndHUD);
})(typeof window !== 'undefined' ? window : this);
