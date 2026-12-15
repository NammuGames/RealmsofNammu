/**
 * @fileoverview cells/ui_stem/UI_Lobby_Stem.js - Shared Lobby, Matches, Drafts & P2P Room Stem Cell
 * @description Single source of truth for the Lobby & Matches menu pages, pending-deletion safety net,
 * armed-save read-only state, draft creation/cloning/restore, and Host/Join RoomStatCanvas handoff
 * across Nyx, Polyeris, and Sigilverse (driven by a compact per-game epigenetic adapter).
 */

(function(global) {
  'use strict';

  function attachTo(Proto, adapter = {}) {
    if (!Proto) return;

    const gameId = adapter.gameId || 'sigilverse';
    const idPrefix = adapter.idPrefix || gameId;
    const fallbackCode = adapter.fallbackCode || 'GAME';

    const getState = () => (typeof adapter.getState === 'function' ? adapter.getState() : null);
    const renderCol = (host, title, items) => (
      typeof adapter.renderColumn === 'function'
        ? adapter.renderColumn(host, title, items)
        : host.renderColumn(title, items)
    );
    const openText = (host, opts) => (
      typeof adapter.openTextPopup === 'function'
        ? adapter.openTextPopup(host, opts)
        : host.openTextPopup(opts)
    );
    const getMatchList = (host) => {
      const mc = global.MemoryCardManager;
      if (mc?.listSaves) return mc.listSaves(gameId);
      if (!Array.isArray(host._fallbackMatches)) host._fallbackMatches = [];
      return host._fallbackMatches;
    };

    // --- Pending-Deletion Safety Net ---
    Proto.clearPendingDeletions = function() {
      this._pendingDeleteIds?.clear?.();
      this._pendingDeleteCommit = null;
      this._matchDeleteMode = false;
      this._matchCopyMode = false;
      adapter.onClearPendingDeletions?.(this);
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

    // --- Armed Save & Read-Only Queries ---
    Proto.getArmedSavedMatch = function() {
      if (!this._armedMatchId) return null;
      const found = getMatchList(this).find(m => m.id === this._armedMatchId) || null;
      if (!found) {
        this._armedMatchId = null;
        return null;
      }
      return found.matchType !== 'Draft' ? found : null;
    };

    Proto.isMatchReadOnly = function() {
      const net = global.NetworkP2PManager;
      if (net?.role === 'guest' && net?.isConnected?.()) return true;
      return !!this.getArmedSavedMatch?.();
    };

    Proto.restoreSelectedMatchFromCache = function() {
      const mc = global.MemoryCardManager;
      const st = getState();
      const cachedId = mc?.getSelectedMatchId?.(gameId);
      if (!cachedId) return null;
      const m = getMatchList(this).find(x => x.id === cachedId) || null;
      if (!m) {
        mc.setSelectedMatchId?.(null, gameId);
        return null;
      }
      this._armedMatchId = m.id;
      if (st?.config) st.config.pendingMatchName = (m.matchType === 'Draft') ? (m.matchName || m.name || '') : '';
      if (st && m.matchType === 'Draft') {
        st._namesLockedInMatch = false;
        adapter.applyDraftToState?.(st, m);
      }
      return m;
    };

    // --- Host & Join RoomStatCanvas Handoff ---
    Proto._startHostRoomStatCanvas = function(originId = `${idPrefix}-pod-lobby-host`) {
      const net = global.NetworkP2PManager;
      const st = getState();
      if (!net || !st) { global.AudioSynth?.playCancel?.(); return; }
      const code = st.config?.pendingRoomCode || global.MemoryCardManager?.generateUniqueRoomCode?.(gameId) || fallbackCode;
      if (st.config) st.config.pendingRoomCode = code;
      const matchName = String(adapter.getPendingMatchName ? adapter.getPendingMatchName(this, st) : (st.config?.pendingMatchName || '')).trim();
      const transferCount = net.getLocalRoomTransferCount?.(gameId) || 1;
      net.hostRoom(code, { gameId, matchName, localPlayerCount: transferCount }).then((res) => {
        if (res?.roomCode && st.config) st.config.pendingRoomCode = res.roomCode;
      }).catch(() => {});
      global.RoomStatCanvas?.open?.({ origin: originId });
    };

    Proto._startGuestSearchingCanvas = async function(code, originId = `${idPrefix}-pod-lobby-join`) {
      const net = global.NetworkP2PManager;
      const st = getState();
      const mc = global.MemoryCardManager;
      if (!net || !st) { global.AudioSynth?.playCancel?.(); return; }
      const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      if (clean.length < 4) return;
      const hadStartedOrLocked = !!(this.getArmedSavedMatch?.() || st._namesLockedInMatch);
      const isStarted = adapter.isGameStarted ? !!adapter.isGameStarted(st) : !!(st.gameStarted || st.matchStarted);

      if (net.role === 'host') {
        await net.closeRoomAndSave?.({ skipSave: !isStarted });
      } else if (net.role === 'guest' || net.searchingCode) {
        await net.leaveRoom?.();
      }
      this._armedMatchId = null;
      mc?.setSelectedMatchId?.(null, gameId);
      mc?.setActiveMatchId?.(null, gameId);
      st.matchName = '';
      if (st.config) { st.config.pendingMatchName = ''; st.config.pendingRoomCode = ''; }
      if (hadStartedOrLocked) adapter.resetRoster?.(st);
      net._awaitingEnterMatch = false;
      const transferCount = net.getLocalRoomTransferCount?.(gameId) || 1;
      net.joinRoom(clean, { gameId, keepSearching: true, localPlayerCount: transferCount }).catch(() => {});
      global.RoomStatCanvas?.open?.({ origin: originId, mode: 'lobby', savedMatch: null });
    };

    // --- 1. LOBBY COLUMN ("Lobby") ---
    Proto.renderLobbyColumn = function() {
      const self = this;
      const st = getState();
      const net = global.NetworkP2PManager;
      if (!st) return;

      const list = getMatchList(this);
      const armed = list.find(m => m.id === this._armedMatchId) || null;
      const armedSave = this.getArmedSavedMatch();
      const isStartedSave = !!armedSave;
      const ro = this.isMatchReadOnly();
      const isHosting = !isStartedSave && net?.role === 'host';
      const isOnlineSave = !!(isStartedSave && (
        armedSave.matchType === 'Host' ||
        (armedSave.matchType === 'Guest' && !!(armedSave.roomCode || (net?.role === 'guest' && net.roomCode)))
      ));
      const savedRoster = (isStartedSave && (Array.isArray(armedSave.roster) ? armedSave.roster : armedSave.snapshot?.roster)) || null;
      const liveActiveCount = adapter.getActiveRosterCount ? adapter.getActiveRosterCount(st) : (st.getActiveRoster?.()?.length || 2);
      const activeCount = isStartedSave
        ? (savedRoster ? savedRoster.filter(s => s?.active).length : (armedSave.playerCount || liveActiveCount))
        : liveActiveCount;
      const saveCode = isOnlineSave ? String(armedSave.roomCode || (net?.role !== 'offline' ? net?.roomCode : '') || '----').toUpperCase() : '';
      const isInSavedRoom = !!(isOnlineSave && net && net.role !== 'offline' && String(net.roomCode || '').toUpperCase() === saveCode);
      const savedRoomCount = isInSavedRoom
        ? (net.getRoomSeats?.().filter(s => s?.active !== false).length || activeCount)
        : (armedSave?.rosterMeta?.roomSeats?.filter?.(s => s?.active !== false)?.length || activeCount);
      const hasDupes = !ro && !!(adapter.hasRosterConflicts ? adapter.hasRosterConflicts(st) : st.hasDuplicateActiveColors?.());
      const pendingName = String(st.config?.pendingMatchName || (isHosting ? net.matchName : '') || '').trim();
      const topLeftTitle = armed ? (armed.matchName || armed.name) : (pendingName || 'Select Match');
      const topRightTag = armed
        ? (global.MemoryCardManager?.getMatchTagLabel?.(armed) || `${armed.matchType || 'Draft'} ${armed.tagNumber || '001'}`)
        : 'Create';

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
            adapter.beforeOpenLocalPlayers?.(self, st, ro);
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
                    net.openSavedOnlineRoom(armedSave, { gameId, openCanvas: true, origin: `${idPrefix}-pod-lobby-room-open` });
                  }
                }
              : { type: 'base', id: 'lobby-host', title: 'Host', color: '#953ffd', ghost: true, isReadOnly: true })
          : (isHosting
              ? {
                  type: 'preset_name', id: 'lobby-room-open',
                  title: `Room ${net.roomCode || '----'}`,
                  categoryIndexText: `${net.getRoomSeats?.().filter(s => s?.active !== false).length || activeCount}/6`,
                  color: '#10f000',
                  onClick: () => {
                    if (net.roomLocked && !net._isMatchActive?.()) net.setRoomLocked?.(false);
                    global.RoomStatCanvas?.open?.({ origin: `${idPrefix}-pod-lobby-room-open` });
                  }
                }
              : {
                  type: 'base', id: 'lobby-host', title: 'Host', color: '#10f000',
                  onClick: () => self._startHostRoomStatCanvas(`${idPrefix}-pod-lobby-host`)
                }),
        {
          type: 'base', id: 'lobby-join', title: 'Join', color: '#3d6eff',
          onClick: () => {
            if (!net?.joinRoom) { global.AudioSynth?.playCancel?.(); return; }
            openText(self, {
              title: 'Enter Room Code', initialValue: '', maxLength: 4, uppercase: true, isRoomCode: true,
              originNode: `${idPrefix}-pod-lobby-join`,
              onConfirm: (code) => { self._startGuestSearchingCanvas(code, `${idPrefix}-pod-lobby-join`); }
            });
          }
        }
      ];

      renderCol(this, 'Lobby', items);
    };

    // --- 2. MATCHES COLUMN ("Matches") ---
    Proto.renderMatchesColumn = function() {
      const self = this;
      const st = getState();
      const mc = global.MemoryCardManager;
      const list = getMatchList(this);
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
            openText(self, {
              title: 'New Match Name', initialValue: '', placeholder: 'Enter Match Name',
              originNode: `${idPrefix}-pod-match-new`,
              onConfirm: (entered) => {
                const net = global.NetworkP2PManager;
                if (st.config) st.config.pendingRoomCode = '';
                if (net && net.role !== 'offline' && !net._isMatchActive?.()) net.leaveRoom?.();
                if (self.getArmedSavedMatch?.() || st._namesLockedInMatch) adapter.resetRoster?.(st);
                const payload = adapter.buildDraftPayload
                  ? adapter.buildDraftPayload(st, entered)
                  : { game: gameId, name: entered, playerCount: st.getActiveRoster?.()?.length || 2, roster: st.roster };
                const draft = mc?.createDraft ? mc.createDraft(payload, gameId) : null;
                if (draft) {
                  if (typeof adapter.onDraftArmed === 'function') {
                    adapter.onDraftArmed(self, draft);
                  } else {
                    self._armedMatchId = draft.id;
                    mc?.setSelectedMatchId?.(draft.id, gameId);
                    if (st.config) st.config.pendingMatchName = draft.matchName || draft.name;
                  }
                }
                if (self.history?.length > 1) self.popColumn();
                else self.rebuildTopFrame?.();
              }
            });
          }
        }
      ];

      visibleList.forEach((m, idx) => {
        const mName = m.matchName || m.name || `Match ${idx + 1}`;
        const isArmed = (m.id === self._armedMatchId);
        let col = typeof adapter.getMatchCardColor === 'function' ? adapter.getMatchCardColor(m) : '#3d6eff';
        let isDouble = false;
        if (isDelete) col = '#ff3333';
        else if (isCopy) col = '#fff700';
        else if (isArmed) { col = '#ff8800'; isDouble = true; }

        items.push({
          type: 'preset_name', id: `match-card-${idx}`,
          title: mName,
          categoryIndexText: mc?.getMatchTagLabel ? mc.getMatchTagLabel(m) : `${m.matchType || 'Draft'} ${m.tagNumber || '001'}`,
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
                  const entry = mc?.getSaveById?.(id, gameId);
                  if (entry?.matchName || entry?.name) deletedNames.add(String(entry.matchName || entry.name).trim());
                  if (entry?.roomCode) deletedCodes.add(String(entry.roomCode).toUpperCase());
                  if (id === prevArmedId) deletedArmed = true;
                  mc?.deleteSavedMatch?.(id, gameId);
                });
                const noSaves = !(mc?.listSaves?.(gameId)?.length);
                const curPendName = String(st.config?.pendingMatchName || '').trim();
                const curPendCode = String(st.config?.pendingRoomCode || '').toUpperCase();
                if (deletedArmed || noSaves || (curPendName && deletedNames.has(curPendName))) {
                  self._armedMatchId = null;
                  mc?.setSelectedMatchId?.(null, gameId);
                  st.matchName = '';
                  if (st.config) { st.config.pendingMatchName = ''; st.config.pendingRoomCode = ''; }
                  if (deletedArmed || prevLocked || noSaves) adapter.resetRoster?.(st);
                } else if (curPendCode && deletedCodes.has(curPendCode)) {
                  st.config.pendingRoomCode = '';
                }
                const net = global.NetworkP2PManager;
                const liveCode = String(net?.roomCode || '').toUpperCase();
                if (net && net.role !== 'offline' && (
                  deletedArmed || noSaves || deletedCodes.has(liveCode) ||
                  (net.matchName && deletedNames.has(String(net.matchName).trim()))
                )) {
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
              const copyPrefill = typeof adapter.formatCopyName === 'function' ? adapter.formatCopyName(self, mName) : `${mName} (Copy)`;
              openText(self, {
                title: 'Copy Match Name', initialValue: copyPrefill, placeholder: 'Draft Name',
                originNode: `${idPrefix}-pod-match-card-${idx}`,
                onConfirm: (entered) => {
                  self._matchCopyMode = false;
                  const net = global.NetworkP2PManager;
                  if (st.config) st.config.pendingRoomCode = '';
                  if (net && net.role !== 'offline' && !net._isMatchActive?.()) net.leaveRoom?.();
                  const copy = mc?.cloneMatchToDraft?.(m.id, entered, gameId);
                  if (copy) {
                    if (typeof adapter.onDraftArmed === 'function') {
                      adapter.onDraftArmed(self, copy);
                    } else {
                      self._armedMatchId = copy.id;
                      mc?.setSelectedMatchId?.(copy.id, gameId);
                      if (st.config) st.config.pendingMatchName = copy.matchName || copy.name;
                      adapter.applyDraftToState?.(st, copy);
                      st._namesLockedInMatch = false;
                    }
                  }
                  if (self.history?.length > 1) self.popColumn();
                  else self.rebuildTopFrame?.();
                }
              });
              return;
            }

            const net = global.NetworkP2PManager;
            if (!isArmed && st.config) st.config.pendingRoomCode = '';
            if (!isArmed && net && net.role !== 'offline' && !net._isMatchActive?.()) net.leaveRoom?.();
            const mType = m.matchType || 'Draft';
            if (mType === 'Draft') {
              if (typeof adapter.onDraftArmed === 'function') {
                adapter.onDraftArmed(self, m);
              } else {
                self._armedMatchId = m.id;
                mc?.setSelectedMatchId?.(m.id, gameId);
                if (st.config) st.config.pendingMatchName = mName;
                st._namesLockedInMatch = false;
                adapter.applyDraftToState?.(st, m);
              }
              if (self.history?.length > 1) self.popColumn();
              else self.rebuildTopFrame?.();
              return;
            }
            self._armedMatchId = m.id;
            mc?.setSelectedMatchId?.(m.id, gameId);
            if (st.config) st.config.pendingMatchName = '';
            if ((mType === 'Host' || (mType === 'Guest' && m.roomCode)) && net) {
              if (net.openSavedOnlineRoom) {
                net.openSavedOnlineRoom(m, { gameId, openCanvas: true, origin: `${idPrefix}-pod-match-reentry` });
              } else {
                global.RoomStatCanvas?.open?.({ origin: `${idPrefix}-pod-match-reentry`, mode: 'saved_reentry', savedMatch: m });
              }
              return;
            }
            if (net && net.role !== 'offline') net.leaveRoom?.();
            if (self.history?.length > 1) self.popColumn();
            else self.rebuildTopFrame?.();
          }
        });
      });

      if (visibleList.length > 0 || isCopy) {
        items.push({
          type: 'base', id: 'match-copy-btn',
          title: isCopy ? '✖ Cancel Copy' : 'Copy', color: '#fff700',
          onClick: () => { self._matchDeleteMode = false; self._matchCopyMode = !isCopy; self.buildScene(); }
        });
      }
      if (visibleList.length > 0 || isDelete) {
        items.push({
          type: 'base', id: 'match-quit-btn',
          title: isDelete ? '✖ Cancel Quit Match' : 'Quit Match', color: '#ff3333',
          onClick: () => { self._matchCopyMode = false; self._matchDeleteMode = !isDelete; self.buildScene(); }
        });
      }

      renderCol(this, 'Matches', items);
    };

    // --- 3. MEMORY CARD COLUMN ("Memory Card") ---
    Proto.renderMemoryCardColumn = function() {
      const self = this;
      const mc = global.MemoryCardManager;
      const isSaved = mc?.isSaved ? mc.isSaved(gameId) : true;
      renderCol(this, 'Memory Card', [
        {
          type: 'preset_name', id: 'mc-status-badge',
          title: 'Memory Card', categoryIndexText: isSaved ? 'Saved' : 'Unsaved',
          color: isSaved ? '#10f000' : '#953ffd', isDoubleBorder: false,
          isRightSubDoubleOrange: !isSaved, onClick: () => {}
        },
        {
          type: 'base', id: 'mc-save-btn', title: 'Save', color: '#10f000',
          onClick: () => {
            if (!mc?.downloadMemoryCard) return;
            mc.downloadMemoryCard(gameId);
            self.rebuildTopFrame ? self.rebuildTopFrame() : self.buildScene?.();
          }
        },
        {
          type: 'base', id: 'mc-load-btn', title: 'Load', color: '#3d6eff',
          onClick: () => {
            if (!mc?.promptImport) return;
            mc.promptImport(gameId).then(() => { self.rebuildTopFrame ? self.rebuildTopFrame() : self.buildScene?.(); });
          }
        }
      ]);
    };
  }

  // Standalone helpers for games with custom Lobby/Draft UI (e.g. Sigilverse)
  const helpers = {
    clearPendingDeletions(host) {
      host._pendingDeleteIds?.clear?.();
      host._pendingDeleteCommit = null;
      host._matchDeleteMode = false;
      host._matchCopyMode = false;
    },
    commitPendingDeletions(host) {
      const hasIds = host._pendingDeleteIds && host._pendingDeleteIds.size > 0;
      const fn = host._pendingDeleteCommit;
      if (hasIds && typeof fn === 'function') {
        const ids = new Set(host._pendingDeleteIds);
        helpers.clearPendingDeletions(host);
        fn(ids);
        return true;
      }
      helpers.clearPendingDeletions(host);
      return false;
    }
  };

  const UILobbyStem = {
    attachTo,
    helpers
  };

  global.UILobbyStem = UILobbyStem;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('UI_Lobby_Stem', UILobbyStem);
})(typeof window !== 'undefined' ? window : this);
