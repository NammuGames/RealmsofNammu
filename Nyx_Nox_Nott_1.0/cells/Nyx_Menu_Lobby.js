/**
 * @fileoverview Nyx_Nox_Nott_1.0/cells/Nyx_Menu_Lobby.js - Lobby, Matches & Local Players Roster
 * @description Attaches the Lobby tree pages onto NyxMenuAndHUDClass.prototype:
 * 1. "Lobby" (Matches selector, Local Players entry, Host / Room status, Join).
 * 2. "Matches" (New Match draft creator, saved/draft match cards, Copy & Quit Match toggles).
 * 3. "Local Players" (Room-style 6-card roster: Cards 1-2 active by default, Cards 3-6 ghosted,
 *    flanking 3D polyhedra around "Player #", "Human" / "Level 1-6" right sub-pod, and Right Sidebar
 *    actions: Color, Level, Up/Down swap-only, Remove [min 2], Confirm [blocked on duplicate colors]).
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const Proto = global.NyxMenuAndHUDClass
    ? global.NyxMenuAndHUDClass.prototype
    : (global.NyxMenuAndHUD ? Object.getPrototypeOf(global.NyxMenuAndHUD) : null);
  if (!Proto) return;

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

  // Hook pushColumn, popColumn, closeSetupMenu & handleSidebarConfirm for Matches deletion safety net
  const origPush = Proto.pushColumn;
  if (typeof origPush === 'function') {
    Proto.pushColumn = function(...args) { this.clearPendingDeletions?.(); return origPush.apply(this, args); };
  }
  const origCloseMenu = Proto.closeSetupMenu;
  if (typeof origCloseMenu === 'function') {
    Proto.closeSetupMenu = function(...args) { this.clearPendingDeletions?.(); return origCloseMenu.apply(this, args); };
  }
  const origPop = Proto.popColumn;
  if (typeof origPop === 'function') {
    Proto.popColumn = function(opts = {}) {
      if (!opts.confirmed) this.clearPendingDeletions?.();
      const leavingTitle = this.getCurrentPageTitle?.();
      if (leavingTitle === 'Local Players') this._rosterPickedUp = false;
      if (leavingTitle === 'Local Players' && !opts.confirmed && this._rosterBackup && global.NyxState) {
        global.NyxState.roster = JSON.parse(JSON.stringify(this._rosterBackup));
        global.NyxState.syncConfigFromRoster();
        this._rosterBackup = null;
      } else if (leavingTitle === 'Local Players' && opts.confirmed) {
        this._rosterBackup = null;
      }
      this._matchCopyMode = false;
      this._matchDeleteMode = false;
      return origPop.call(this, opts);
    };
  }

  const origConfirm = Proto.handleSidebarConfirm;
  if (typeof origConfirm === 'function') {
    Proto.handleSidebarConfirm = function() {
      if (this.active && !this._hubConfirmOpen && !this._textPopup) {
        const title = this.getCurrentPageTitle?.();
        if (title === 'Local Players') {
          if (!this.isMatchReadOnly?.() && global.NyxState?.hasDuplicateActiveColors?.()) {
            global.AudioSynth?.playCancel?.();
            return;
          }
          this._rosterPickedUp = false;
          this._rosterBackup = null;
          this.popColumn({ confirmed: true });
          return;
        }
        if (title === 'Matches') {
          this.commitPendingDeletions?.();
          this.popColumn({ confirmed: true });
          return;
        }
      }
      return origConfirm.call(this);
    };
  }

  function getNyxMatchList(menu) {
    const mc = global.MemoryCardManager;
    if (mc?.listSaves) return mc.listSaves('nyx_nox_nott');
    if (!Array.isArray(menu._nyxMatches)) menu._nyxMatches = [];
    return menu._nyxMatches;
  }

  Proto.getArmedSavedMatch = function() {
    if (!this._armedMatchId) return null;
    const found = getNyxMatchList(this).find(m => m.id === this._armedMatchId) || null;
    if (!found) { this._armedMatchId = null; return null; }
    return found.matchType !== 'Draft' ? found : null;
  };

  Proto.restoreSelectedMatchFromCache = function() {
    const mc = global.MemoryCardManager;
    const nyx = global.NyxState;
    const cachedId = mc?.getSelectedMatchId?.('nyx_nox_nott');
    if (!cachedId) return null;
    const m = getNyxMatchList(this).find(x => x.id === cachedId) || null;
    if (!m) { mc.setSelectedMatchId?.(null, 'nyx_nox_nott'); return null; }
    this._armedMatchId = m.id;
    if (nyx?.config) nyx.config.pendingMatchName = (m.matchType === 'Draft') ? (m.matchName || m.name || '') : '';
    if (nyx && m.matchType === 'Draft') {
      nyx._namesLockedInMatch = false;
      if (Array.isArray(m.roster) && m.roster.length === 6) {
        nyx.roster = JSON.parse(JSON.stringify(m.roster));
        nyx.syncConfigFromRoster();
      }
      if (m.presetId) {
        const pIdx = nyx.presets.findIndex(p => p.id === m.presetId);
        if (pIdx >= 0) { nyx.activePresetIndex = pIdx; nyx.applyPresetToState(nyx.presets[pIdx]); }
      }
      if (m.settings) nyx.setConfig(m.settings);
    }
    return m;
  };

  Proto.isMatchReadOnly = function() {
    const net = global.NetworkP2PManager;
    if (net?.role === 'guest' && net?.isConnected?.()) return true;
    return !!this.getArmedSavedMatch?.();
  };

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

  Proto._startHostRoomStatCanvas = function(originId = 'nyx-pod-lobby-host') {
    const net = global.NetworkP2PManager, nyx = global.NyxState;
    if (!net || !nyx) { global.AudioSynth?.playCancel?.(); return; }
    const code = nyx.config?.pendingRoomCode || global.MemoryCardManager?.generateUniqueRoomCode?.('nyx_nox_nott') || 'NYX1';
    if (nyx.config) nyx.config.pendingRoomCode = code;
    const matchName = String(nyx.config?.pendingMatchName || '').trim();
    const transferCount = net.getLocalRoomTransferCount?.('nyx_nox_nott') || 1;
    net.hostRoom(code, { gameId: 'nyx_nox_nott', matchName, localPlayerCount: transferCount }).catch(() => {});
    global.RoomStatCanvas?.open?.({ origin: originId });
  };

  Proto._startGuestSearchingCanvas = async function(code, originId = 'nyx-pod-lobby-join') {
    const net = global.NetworkP2PManager, nyx = global.NyxState, mc = global.MemoryCardManager;
    if (!net || !nyx) { global.AudioSynth?.playCancel?.(); return; }
    const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (clean.length < 4) return;
    const hadStartedOrLocked = !!(this.getArmedSavedMatch?.() || nyx._namesLockedInMatch);
    if (net.role === 'host') {
      await net.closeRoomAndSave?.({ skipSave: !nyx.matchStarted });
    } else if (net.role === 'guest' || net.searchingCode) {
      await net.leaveRoom?.();
    }
    this._armedMatchId = null;
    mc?.setSelectedMatchId?.(null, 'nyx_nox_nott');
    mc?.setActiveMatchId?.(null, 'nyx_nox_nott');
    nyx.matchName = '';
    if (nyx.config) { nyx.config.pendingMatchName = ''; nyx.config.pendingRoomCode = ''; }
    if (hadStartedOrLocked) nyx.resetRoster?.();
    net._awaitingEnterMatch = false;
    const transferCount = net.getLocalRoomTransferCount?.('nyx_nox_nott') || 1;
    net.joinRoom(clean, { gameId: 'nyx_nox_nott', keepSearching: true, localPlayerCount: transferCount }).catch(() => {});
    global.RoomStatCanvas?.open?.({ origin: originId, mode: 'lobby', savedMatch: null });
  };

  // ── 1. LOBBY COLUMN ("Lobby") ─────────────────────────────────────────────
  Proto.renderLobbyColumn = function() {
    const self = this;
    const nyx = global.NyxState;
    const net = global.NetworkP2PManager;
    if (!nyx) return;

    const list = getNyxMatchList(this);
    const armed = list.find(m => m.id === this._armedMatchId) || null;
    const armedSave = this.getArmedSavedMatch();
    const isStartedSave = !!armedSave;
    const ro = this.isMatchReadOnly();
    const isHosting = !isStartedSave && net?.role === 'host';
    const isOnlineSave = !!(isStartedSave && (armedSave.matchType === 'Host' || (armedSave.matchType === 'Guest' && !!(armedSave.roomCode || (net?.role === 'guest' && net.roomCode)))));
    const savedRoster = (isStartedSave && (Array.isArray(armedSave.roster) ? armedSave.roster : armedSave.snapshot?.roster)) || null;
    const activeCount = isStartedSave
      ? (savedRoster ? savedRoster.filter(s => s?.active).length : (armedSave.playerCount || nyx.getActiveRoster().length))
      : nyx.getActiveRoster().length;
    const saveCode = isOnlineSave ? String(armedSave.roomCode || (net?.role !== 'offline' ? net?.roomCode : '') || '----').toUpperCase() : '';
    const isInSavedRoom = !!(isOnlineSave && net && net.role !== 'offline' && String(net.roomCode || '').toUpperCase() === saveCode);
    const savedRoomCount = isInSavedRoom
      ? (net.getRoomSeats?.().filter(s => s?.active !== false).length || activeCount)
      : (armedSave?.rosterMeta?.roomSeats?.filter?.(s => s?.active !== false)?.length || activeCount);
    const hasDupes = !ro && nyx.hasDuplicateActiveColors();
    const pendingName = String(nyx.config?.pendingMatchName || (isHosting ? net.matchName : '') || '').trim();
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
          self._rosterBackup = ro ? null : JSON.parse(JSON.stringify(nyx.roster));
          self._rosterPickedUp = false;
          self._rosterEditMode = self._rosterEditMode || 'color';
          self._localPlayersSelectedIdx = Math.max(0, Math.min(5, self._localPlayersSelectedIdx || 0));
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
                  net.openSavedOnlineRoom(armedSave, { gameId: 'nyx_nox_nott', openCanvas: true, origin: 'nyx-pod-lobby-room-open' });
                }
              }
            : { type: 'base', id: 'lobby-host', title: 'Host', color: '#953ffd', ghost: true, isReadOnly: true })
        : (isHosting
            ? {
                type: 'preset_name', id: 'lobby-room-open',
                title: `Room ${net.roomCode || '----'}`,
                categoryIndexText: `${net.getRoomSeats?.().filter(s => s?.active !== false).length || activeCount}/6`,
                color: '#10f000',
                onClick: () => { global.RoomStatCanvas?.open?.({ origin: 'nyx-pod-lobby-room-open' }); }
              }
            : {
                type: 'base', id: 'lobby-host', title: 'Host', color: '#10f000',
                onClick: () => self._startHostRoomStatCanvas('nyx-pod-lobby-host')
              }),
      {
        type: 'base', id: 'lobby-join', title: 'Join', color: '#3d6eff',
        onClick: () => {
          if (!net?.joinRoom) { global.AudioSynth?.playCancel?.(); return; }
          self.openTextPopup({
            title: 'Enter Room Code',
            initialValue: '',
            maxLength: 4,
            uppercase: true,
            onConfirm: (code) => { self._startGuestSearchingCanvas(code, 'nyx-pod-lobby-join'); }
          });
        }
      }
    ];

    this.renderColumn('Lobby', items);
  };

  // ── 2. MATCHES COLUMN ("Matches") ─────────────────────────────────────────
  Proto.renderMatchesColumn = function() {
    const self = this;
    const nyx = global.NyxState;
    const mc = global.MemoryCardManager;
    const list = getNyxMatchList(this);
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
            title: 'New Match Name',
            initialValue: '',
            onConfirm: (entered) => {
              const net = global.NetworkP2PManager;
              if (nyx.config) nyx.config.pendingRoomCode = '';
              if (net && net.role !== 'offline' && !net._isMatchActive?.()) net.leaveRoom?.();
              if (self.getArmedSavedMatch?.() || nyx._namesLockedInMatch) nyx.resetRoster?.();
              const curPreset = nyx.getActivePreset();
              const draft = mc?.createDraft ? mc.createDraft({
                game: 'nyx_nox_nott', name: entered, playerCount: nyx.getActiveRoster().length,
                presetName: curPreset?.name || 'Classic', presetId: curPreset?.id,
                settings: { diagonals: nyx.diagonals !== false, visualAids: nyx.visualAids !== false, winLength: nyx.winLength, captureTarget: nyx.config.captureTarget, openingRadius: nyx.openingRadius, boardRadius: nyx.boardRadius },
                roster: nyx.roster
              }, 'nyx_nox_nott') : null;
              if (draft) {
                self._armedMatchId = draft.id;
                mc?.setSelectedMatchId?.(draft.id, 'nyx_nox_nott');
                nyx.config.pendingMatchName = draft.matchName || draft.name;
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
      let col = (m.matchType === 'Done') ? '#953ffd' : '#3d6eff';
      let isDouble = false;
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
              const prevLocked = !!nyx._namesLockedInMatch;
              const deletedNames = new Set(), deletedCodes = new Set();
              let deletedArmed = false;
              ids.forEach(id => {
                const entry = mc?.getSaveById?.(id, 'nyx_nox_nott');
                if (entry?.matchName || entry?.name) deletedNames.add(String(entry.matchName || entry.name).trim());
                if (entry?.roomCode) deletedCodes.add(String(entry.roomCode).toUpperCase());
                if (id === prevArmedId) deletedArmed = true;
                mc?.deleteSavedMatch?.(id, 'nyx_nox_nott');
              });
              const noSaves = !(mc?.listSaves?.('nyx_nox_nott')?.length);
              const curPendName = String(nyx.config?.pendingMatchName || '').trim();
              const curPendCode = String(nyx.config?.pendingRoomCode || '').toUpperCase();
              if (deletedArmed || noSaves || (curPendName && deletedNames.has(curPendName))) {
                self._armedMatchId = null;
                mc?.setSelectedMatchId?.(null, 'nyx_nox_nott');
                nyx.matchName = '';
                if (nyx.config) { nyx.config.pendingMatchName = ''; nyx.config.pendingRoomCode = ''; }
                if (deletedArmed || prevLocked || noSaves) nyx.resetRoster?.();
              } else if (curPendCode && deletedCodes.has(curPendCode)) {
                nyx.config.pendingRoomCode = '';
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
              title: 'Copy Match Name',
              initialValue: `${mName} (Copy)`,
              onConfirm: (entered) => {
                self._matchCopyMode = false;
                const net = global.NetworkP2PManager;
                if (nyx.config) nyx.config.pendingRoomCode = '';
                if (net && net.role !== 'offline' && !net._isMatchActive?.()) net.leaveRoom?.();
                const copy = mc?.cloneMatchToDraft?.(m.id, entered, 'nyx_nox_nott');
                if (copy) {
                  self._armedMatchId = copy.id;
                  mc?.setSelectedMatchId?.(copy.id, 'nyx_nox_nott');
                  nyx.config.pendingMatchName = copy.matchName || copy.name;
                  if (Array.isArray(copy.roster) && copy.roster.length === 6) {
                    nyx.roster = JSON.parse(JSON.stringify(copy.roster));
                    nyx.syncConfigFromRoster();
                  }
                  nyx._namesLockedInMatch = false;
                }
                self.popColumn();
              }
            });
            return;
          }
          const net = global.NetworkP2PManager;
          if (!isArmed && nyx.config) nyx.config.pendingRoomCode = '';
          if (!isArmed && net && net.role !== 'offline' && !net._isMatchActive?.()) net.leaveRoom?.();
          self._armedMatchId = m.id;
          mc?.setSelectedMatchId?.(m.id, 'nyx_nox_nott');
          const mType = m.matchType || 'Draft';
          nyx.config.pendingMatchName = (mType === 'Draft') ? mName : '';
          if (mType === 'Draft') {
            nyx._namesLockedInMatch = false;
            if (Array.isArray(m.roster) && m.roster.length === 6) {
              nyx.roster = JSON.parse(JSON.stringify(m.roster));
              nyx.syncConfigFromRoster();
            }
            if (m.presetId) {
              const pIdx = nyx.presets.findIndex(p => p.id === m.presetId);
              if (pIdx >= 0) { nyx.activePresetIndex = pIdx; nyx.applyPresetToState(nyx.presets[pIdx]); }
            }
            if (m.settings) nyx.setConfig(m.settings);
            self.popColumn();
            return;
          }
          if ((mType === 'Host' || (mType === 'Guest' && m.roomCode)) && net) {
            if (net.openSavedOnlineRoom) {
              net.openSavedOnlineRoom(m, { gameId: 'nyx_nox_nott', openCanvas: true, origin: 'nyx-pod-match-reentry' });
            } else {
              global.RoomStatCanvas?.open?.({ origin: 'nyx-pod-match-reentry', mode: 'saved_reentry', savedMatch: m });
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
        type: 'base', id: 'match-copy-btn',
        title: isCopy ? '✖ Cancel Copy' : 'Copy',
        color: '#fff700',
        onClick: () => { self._matchDeleteMode = false; self._matchCopyMode = !isCopy; self.buildScene(); }
      });
    }
    if (visibleList.length > 0 || isDelete) {
      items.push({
        type: 'base', id: 'match-quit-btn',
        title: isDelete ? '✖ Cancel Quit Match' : 'Quit Match',
        color: '#ff3333',
        onClick: () => { self._matchCopyMode = false; self._matchDeleteMode = !isDelete; self.buildScene(); }
      });
    }

    this.renderColumn('Matches', items);
  };

  // ── 3. ROOM-STYLE LOCAL PLAYERS PAGE ("Local Players") ────────────────────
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
            title: 'Player Name',
            placeholder: 'Player',
            initialValue: cname,
            maxLength: 12,
            allowEmpty: true,
            originNode: leftPod,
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

  // ── 4. RIGHT SIDEBAR MODE BUTTONS & LEFT SIDEBAR ARROW HANDLERS ───────────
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
      if (slot?.active) {
        const next = nyx.removeSlot(idx);
        if (next < 0) { global.AudioSynth?.playCancel?.(); return; }
        this._localPlayersSelectedIdx = next;
      } else {
        const next = nyx.activateSlot(idx);
        if (next < 0) { global.AudioSynth?.playCancel?.(); return; }
        this._localPlayersSelectedIdx = next;
      }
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

  // ── 5. MATCH NAMING GATE, SAVE / PROMOTE & RESUME LIFECYCLE ───────────────
  Proto._buildNyxSavePayload = function(overrideType = null) {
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
      matchName: nyx.matchName || 'Nyx Match',
      matchType: mType,
      roomCode,
      playerCount: nyx.players?.length || nyx.getActiveRoster().length,
      presetName: curPreset?.name || 'Classic',
      presetId: curPreset?.id || null,
      settings: { diagonals: nyx.diagonals !== false, visualAids: nyx.visualAids !== false, winLength: nyx.winLength, captureTarget: nyx.config.captureTarget, openingRadius: nyx.openingRadius, boardRadius: nyx.boardRadius },
      roster: nyx.roster,
      rosterMeta,
      turnLog: global.NetTurnLog?.exportState?.() || null,
      snapshot: nyx.exportMatchSnapshot ? nyx.exportMatchSnapshot() : null
    };
  };

  Proto._captureNetSnap = function() {
    const mc = global.MemoryCardManager;
    const id = mc?.getActiveMatchId?.('nyx_nox_nott');
    return Object.assign({ id, game: 'nyx_nox_nott' }, this._buildNyxSavePayload());
  };

  Proto._applyRemoteSnapshot = function(saveOrSnap) {
    const nyx = global.NyxState, mc = global.MemoryCardManager;
    const snap = saveOrSnap?.snapshot || saveOrSnap;
    const wasStarted = !!nyx?.matchStarted;
    const prevRadius = nyx?.boardRadius;
    if (!nyx || !snap || !nyx.importMatchSnapshot?.(snap)) return false;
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
      if (nyx.gameOver && nyx.winner?.reason === 'line') {
        const winLines = nyx.winner.lines || (nyx.winner.lineKeys?.length >= 2 ? [nyx.winner.lineKeys] : []);
        const winPlayer = nyx.getPlayerById?.(nyx.winner.playerId);
        global.NyxTurnFX?.ensureWinArch?.(winLines, winPlayer?.color || 'blue');
      } else if (!global.NetTurnLog?.hasPendingEntries?.() && !global.NetTurnLog?.active) {
        global.NyxRenderer?._onTurnReady?.();
      }
    }
    this.syncAll();
    return true;
  };

  Proto._applyRemoteMatchStartInit = function(msg) {
    const snapWrap = msg?.snap;
    const nyx = global.NyxState, mc = global.MemoryCardManager;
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

    // Quick restart from in-match sidebar/hotkey R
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
        if (!net || net.role !== 'guest' || !net.isHostOnline?.()) { global.AudioSynth?.playCancel?.(); return; }
        if (net.pendingMatchStartSnap) { net.enterLoadedMatch?.(); return; }
      }
      this._resumeSavedMatch(armed);
      return;
    }
    if (armed && armed.isLobbyPlaceholder) {
      if (armed.matchType === 'Guest') {
        if (net?.pendingMatchStartSnap) { net.enterLoadedMatch?.(); return; }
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

    if (existingName) {
      this._executeNewMatchLaunch(existingName, armed);
      return;
    }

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
      net.broadcastMatchStartInit?.({ gameId: 'nyx_nox_nott', snap: this._captureNetSnap() });
    }

    this.closeSetupMenu();
    global.NyxRenderer?.startMatch?.(nyx.boardRadius || 6);
    this.syncAll();
  };

  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_Menu_Lobby', global.NyxMenuAndHUD);
})(typeof window !== 'undefined' ? window : this);
