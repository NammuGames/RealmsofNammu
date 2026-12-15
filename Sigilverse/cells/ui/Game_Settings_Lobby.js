/**
 * @fileoverview Sigilverse/cells/ui/Game_Settings_Lobby.js - Stem-Backed Lobby, Matches, Drafts & Local Players
 * @description Wires Hub UILobbyStem onto GameSettingsCanvasClass.prototype (providing Lobby, Matches,
 *   Memory Card, Pending Deletions, and Host/Join RoomStatCanvas handoffs), plus Sigilverse's unique
 *   Draft Preset Snapshot engine, mandatory Launch Naming Gate, and Local Players column.
 */

(function(global) {
  'use strict';

  const Proto = global.GameSettingsCanvasClass
    ? global.GameSettingsCanvasClass.prototype
    : (global.GameSettingsCanvas ? Object.getPrototypeOf(global.GameSettingsCanvas) : null);
  if (!Proto) return;

  function deepClone(obj) {
    return obj ? JSON.parse(JSON.stringify(obj)) : null;
  }

  // Bridge UILobbyStem's single _armedMatchId seamlessly to Sigilverse's selectedSavedMatchId / armedDraftId
  Object.defineProperty(Proto, '_armedMatchId', {
    configurable: true,
    get() { return this.selectedSavedMatchId || this.armedDraftId || null; },
    set(id) {
      if (!id) {
        this.selectedSavedMatchId = null;
        this.clearArmedDraft?.(true);
        return;
      }
      const found = global.MemoryCardManager?.getSaveById?.(id, 'sigilverse');
      if (found && found.matchType === 'Draft') {
        this.selectedSavedMatchId = null;
        this.armedDraftId = id;
      } else {
        this.armedDraftId = null;
        this.armedDraftPreset = null;
        this.selectedSavedMatchId = id;
      }
    }
  });

  // ── 1. ATTACH SHARED HUB UI_LOBBY_STEM ────────────────────────────────────
  global.UILobbyStem?.attachTo?.(Proto, {
    gameId: 'sigilverse',
    idPrefix: 'pod',
    fallbackCode: '4K9P',
    getState: () => global.GameSettingsCanvas,
    isGameStarted: () => !!global.GameState?.matchStarted,
    getActiveRosterCount: (st) => st?.config?.playerCount || 1,
    hasRosterConflicts: () => false,
    getPendingMatchName: (self, st) => {
      const d = self.getArmedDraft?.();
      return d?.matchName || st?.config?.pendingMatchName || '';
    },
    renderColumn: (host, title, items) => host.renderColumn(title, true, items),
    formatCopyName: (self, name) => (self.formatCopyName ? self.formatCopyName(name) : `${name} (Copy)`),
    openTextPopup: (_self, opts = {}) => {
      const pop = global.GameSettingsRenamePopup;
      if (opts.isRoomCode && pop?.openRoomCode) {
        pop.openRoomCode('', (code) => { if (code) opts.onConfirm?.(code); }, { originNode: opts.originNode });
        return;
      }
      if (pop?.openSingleText) {
        pop.openSingleText({
          title: opts.title || 'Enter Name',
          initialValue: opts.initialValue || '',
          placeholder: opts.placeholder || 'Enter Match Name',
          requireNonEmpty: true,
          originNode: opts.originNode,
          onConfirm: (entered) => {
            const clean = String(entered || '').trim();
            if (clean) opts.onConfirm?.(clean);
          }
        });
      }
    },
    onClearPendingDeletions: (self) => {
      self._isMatchDeleteMode = false;
      self._isMatchCopyMode = false;
      self.isPresetDeleteMode = false;
      self._presetDeleteCategory = null;
      self.isPresetCopyMode = false;
      self._presetCopyCategory = null;
    },
    resetRoster: (st) => {
      if (st?.config) {
        st.config.playerNames = ['', '', '', '', '', ''];
        st.config.roomSeatNames = null;
        st.config.playerCount = 1;
        st.config.lobbyMode = 'Local';
      }
      if (st) st._namesLockedInMatch = false;
    },
    buildDraftPayload: (st, entered) => {
      const wp = st.getActiveWorkingPreset?.() || st.config.presets?.[0] || {};
      const m = wp.match || {};
      const cleanNames = Array.from({ length: 6 }, (_, i) => String(st.config.playerNames?.[i] || '').trim().slice(0, 12));
      return {
        name: entered,
        playerCount: st.config.playerCount || 1,
        playerNames: cleanNames,
        presetName: wp.name || 'Meditate',
        matchConfig: {
          ...m,
          playerNames: cleanNames,
          presetName: wp.name || 'Meditate',
          luck: wp.luck ? deepClone(wp.luck) : null,
          blight: wp.blight ? deepClone(wp.blight) : null
        },
        presetSnapshot: deepClone(wp)
      };
    },
    applyDraftToState: (st, draft) => st?.armDraft?.(draft),
    onDraftArmed: (self, draft) => self?.armDraft?.(draft),
    beforeOpenLocalPlayers: (self, st, ro) => {
      self._localPlayersPickedUp = false;
      self._localPlayersBackup = ro ? null : (st?.config?.playerCount || 1);
      self._localPlayerNamesBackup = ro ? null : (Array.isArray(st?.config?.playerNames) ? st.config.playerNames.slice() : ['', '', '', '', '', '']);
      self._localPlayersSelectedIdx = 0;
    }
  });

  // Sync armed draft settings automatically whenever columns pop
  const origPop = Proto.popColumn;
  if (typeof origPop === 'function') {
    Proto.popColumn = function(options = {}) {
      this._joiningRoom = false;
      this.syncArmedDraftSettings?.();
      return origPop.call(this, options);
    };
  }
  const origClose = Proto.close;
  if (typeof origClose === 'function') {
    Proto.close = function(onDone) {
      this._joiningRoom = false;
      return origClose.call(this, onDone);
    };
  }

  // Canonical Sigilverse column aliases
  Proto.renderMultiplayerColumn = function() { return this.renderLobbyColumn(); };
  Proto.renderSavedMatchesColumn = function() { return this.renderMatchesColumn(); };
  Proto.renderHostRoomColumn = function() { return this.renderLobbyColumn(); };
  Proto.renderJoinRoomColumn = function() { return this.renderLobbyColumn(); };
  Proto.isSavedMatchArmed = function() { return !!this.getArmedSavedMatch(); };

  Proto.getPendingRoomCode = function() {
    if (!this.config.pendingRoomCode) {
      this.config.pendingRoomCode = global.MemoryCardManager?.generateUniqueRoomCode?.('sigilverse') || '4K9P';
    }
    return this.config.pendingRoomCode;
  };
  Proto.getPendingMatchName = function() {
    return String(this.config.pendingMatchName || '').trim();
  };

  // ── 2. SIGILVERSE DRAFT PRESET ENGINE & LAUNCH NAMING GATE ───────────────
  Proto.getArmedDraft = function() {
    if (!this.armedDraftId || !global.MemoryCardManager?.getSaveById) return null;
    const found = global.MemoryCardManager.getSaveById(this.armedDraftId, 'sigilverse');
    if (!found || found.matchType !== 'Draft') {
      this.armedDraftId = null;
      this.armedDraftPreset = null;
      return null;
    }
    return found;
  };

  Proto.buildReadOnlyPresetFromSave = function(save) {
    if (!save) return null;
    if (save.presetSnapshot && save.presetSnapshot.match) return deepClone(save.presetSnapshot);
    const mc = save.matchConfig || {};
    const fallback = this.config.presets?.[0] || {};
    return {
      id: save.id || 'ro_preset',
      name: save.presetName || mc.presetName || fallback.name || 'Meditate',
      isDefault: false,
      match: {
        materialComposition: mc.materialComposition || 'Even',
        luckComposition: mc.luckComposition || 'Ether',
        startingSpells: mc.startingSpells ?? 0,
        rounds: (mc.isEndless || mc.rounds === '∞') ? 144 : (Number(mc.rounds ?? save.maxRounds) || 144),
        boardRadius: Number(mc.boardRadius ?? save.boardRadius) || 6,
        isEndless: !!(mc.isEndless ?? save.isEndless ?? (mc.rounds === '∞'))
      },
      luck: deepClone(mc.luckPreset || mc.luck || fallback.luck || { activePlayfieldIndex: 0, activeMaterialIndex: 0, playfieldItems: [], materialItems: [] }),
      blight: deepClone(mc.blightPreset || mc.blight || fallback.blight || { activePlayfieldIndex: 0, activeMaterialIndex: 0, playfieldItems: [], materialItems: [] })
    };
  };

  Proto.getReadOnlyLevelPreset = function() {
    const net = global.NetworkP2PManager;
    if (net?.role === 'guest' && net?.isConnected?.()) {
      return this.buildReadOnlyPresetFromSave({
        presetName: net.hostPresetName || 'Host Preset',
        matchConfig: net.hostMatchConfig || {}
      });
    }
    const armedSave = this.getArmedSavedMatch?.();
    return (armedSave && armedSave.matchType !== 'Draft') ? this.buildReadOnlyPresetFromSave(armedSave) : null;
  };

  Proto.armDraft = function(draft) {
    if (!draft || draft.matchType !== 'Draft') return false;
    this.selectedSavedMatchId = null;
    this.armedDraftId = draft.id;
    this._namesLockedInMatch = false;
    global.MemoryCardManager?.setSelectedMatchId?.(draft.id, 'sigilverse');
    this.config.pendingMatchName = draft.matchName || draft.name || '';
    this.config.playerCount = Math.max(1, Math.min(6, Number(draft.playerCount) || 1));
    const draftNames = Array.isArray(draft.playerNames) ? draft.playerNames : (Array.isArray(draft.matchConfig?.playerNames) ? draft.matchConfig.playerNames : []);
    this.config.playerNames = Array.from({ length: 6 }, (_, i) => String(draftNames[i] || '').trim().slice(0, 12));

    const snap = draft.presetSnapshot ? deepClone(draft.presetSnapshot) : null;
    if (snap) {
      if (!snap.match) snap.match = {};
      if (!snap.luck) snap.luck = deepClone(this.config.presets?.[0]?.luck || { activePlayfieldIndex: 0, activeMaterialIndex: 0, playfieldItems: [], materialItems: [] });
      if (!snap.blight) snap.blight = deepClone(this.config.presets?.[0]?.blight || { activePlayfieldIndex: 0, activeMaterialIndex: 0, playfieldItems: [], materialItems: [] });
      this.armedDraftPreset = snap;
      const matchIdx = (this.config.presets || []).findIndex(p => p.id === snap.id);
      if (matchIdx >= 0) this.config.activePresetIndex = matchIdx;
    } else {
      this.armedDraftPreset = null;
    }

    const net = global.NetworkP2PManager;
    if (net?.role === 'host') {
      net.matchName = this.config.pendingMatchName;
      net.setLocalPlayerCount?.(this.config.playerCount);
      net._broadcastRoster?.();
    }
    return true;
  };

  Proto.clearArmedDraft = function(keepPendingName = false) {
    this.armedDraftId = null;
    this.armedDraftPreset = null;
    if (!keepPendingName && this.config) this.config.pendingMatchName = null;
  };

  Proto.applySelectedPresetToArmedDraft = function(preset) {
    if (!this.armedDraftId || !preset) return false;
    this.armedDraftPreset = deepClone(preset);
    return this.syncArmedDraftSettings();
  };

  Proto.syncArmedDraftSettings = function() {
    const draft = this.getArmedDraft();
    if (!draft || !global.MemoryCardManager?.updateDraft) return false;
    const wp = this.armedDraftPreset || this.getActiveWorkingPreset?.();
    const m = wp?.match || {};
    const cleanNames = Array.from({ length: 6 }, (_, i) => String(this.config.playerNames?.[i] || '').trim().slice(0, 12));
    global.MemoryCardManager.updateDraft(draft.id, {
      name: this.config.pendingMatchName || draft.matchName,
      playerCount: this.config.playerCount || 1,
      playerNames: cleanNames,
      presetName: wp?.name || draft.presetName || 'Meditate',
      matchConfig: {
        playerCount: this.config.playerCount || 1,
        playerNames: cleanNames,
        presetName: wp?.name || draft.presetName || 'Meditate',
        boardRadius: m.boardRadius ?? 6,
        materialComposition: m.materialComposition || 'Even',
        luckComposition: m.luckComposition || 'Ether',
        startingSpells: Number(m.startingSpells ?? 0),
        rounds: m.isEndless ? '∞' : (m.rounds ?? 144),
        isEndless: !!m.isEndless,
        luck: wp?.luck ? deepClone(wp.luck) : null,
        blight: wp?.blight ? deepClone(wp.blight) : null
      },
      presetSnapshot: wp ? deepClone(wp) : draft.presetSnapshot
    });
    return true;
  };

  Proto.launchMatchWithNamingGate = function() {
    if (this.isAnimating?.()) return;
    const self = this, net = global.NetworkP2PManager, mc = global.MemoryCardManager;
    const armedSave = this.getArmedSavedMatch?.();

    if (armedSave && armedSave.matchType !== 'Draft' && !armedSave.isLobbyPlaceholder && armedSave.matchStarted !== false) {
      if (armedSave.matchType === 'Guest') {
        if (!net || net.role !== 'guest' || !net.isHostOnline?.()) {
          if (net?.openSavedOnlineRoom && armedSave.roomCode) {
            net.openSavedOnlineRoom(armedSave, { gameId: 'sigilverse', openCanvas: true, autoEnterOnConnect: true, origin: 'pod-base-begin-match' });
            return;
          }
          global.AudioSynth?.playCancel?.();
          global.GameState?.showToast?.('⏳ Waiting for Host to come online...');
          return;
        }
        this.clearArmedDraft();
        this.isMatchActive = true;
        if (net?.pendingMatchStartSnap) net.enterLoadedMatch?.();
        else {
          if (net) net._awaitingEnterMatch = false;
          mc?.restorePuzzleState?.(armedSave);
          net?.requestLogCatchUp?.();
        }
        return;
      }
      if (armedSave.matchType === 'Host') {
        this.clearArmedDraft();
        this.isMatchActive = true;
        if (net?.openSavedOnlineRoom) {
          net.openSavedOnlineRoom(armedSave, { gameId: 'sigilverse', openCanvas: false, autoSyncOnConnect: true });
        }
        mc?.restorePuzzleState?.(armedSave);
        if (!net?.openSavedOnlineRoom && net?.role === 'host') {
          if (!net.seatOwners?.length) {
            net._assignDefaultSeats?.(armedSave.playerCount || global.GameState?.playerCount || 1);
            net._syncLockedRoomSeats?.();
          }
          setTimeout(() => net.syncFullState?.('MATCH_RESUME'), 200);
        }
        return;
      }
      this.clearArmedDraft();
      this.isMatchActive = true;
      if (net && net.role !== 'offline') net.leaveRoom?.();
      mc?.restorePuzzleState?.(armedSave);
      return;
    }

    if (armedSave && armedSave.isLobbyPlaceholder) {
      if (armedSave.matchType === 'Guest') {
        if (net?.pendingMatchStartSnap) {
          this.clearArmedDraft();
          this.isMatchActive = true;
          net.enterLoadedMatch?.();
          return;
        }
        if (net?.openSavedOnlineRoom && armedSave.roomCode) {
          net.openSavedOnlineRoom(armedSave, { gameId: 'sigilverse', openCanvas: true, autoEnterOnConnect: true, origin: 'pod-base-begin-match' });
          return;
        }
        global.AudioSynth?.playCancel?.();
        global.GameState?.showToast?.('⏳ Waiting for Host to start the match...');
        return;
      }
      if (armedSave.matchType === 'Host') {
        this.config.lobbyMode = 'Online';
        this.config.pendingRoomCode = armedSave.roomCode || '';
        this.config.playerCount = armedSave.playerCount || this.config.playerCount;
        this._executeNewMatchLaunch(armedSave.matchName || armedSave.name || 'Online Match', armedSave);
        return;
      }
    }

    if (net?.role === 'guest' && net?.isConnected?.()) {
      global.GameState?.showToast?.('⏳ Waiting for Host to start the match...');
      return;
    }

    const armedDraft = this.getArmedDraft();
    const existingName = String(armedDraft?.matchName || (net?.role === 'host' ? net.matchName : '') || this.config.pendingMatchName || '').trim();
    if (existingName) {
      this._executeNewMatchLaunch(existingName, armedDraft);
      return;
    }

    if (global.GameSettingsRenamePopup?.openSingleText) {
      global.GameSettingsRenamePopup.openSingleText({
        title: 'Name Your Match', initialValue: '', placeholder: 'Enter Match Name',
        requireNonEmpty: true, originNode: 'pod-base-begin-match',
        onConfirm: (entered) => {
          const clean = String(entered || '').trim();
          if (!clean) return;
          self.config.pendingMatchName = clean;
          if (net?.role === 'host') { net.matchName = clean; net._broadcastRoster?.(); }
          self._executeNewMatchLaunch(clean, armedDraft);
        }
      });
    } else {
      this._executeNewMatchLaunch('New Match', armedDraft);
    }
  };

  // ── 3. SIGILVERSE LOCAL PLAYERS COLUMN ────────────────────────────────────
  Proto.isLocalPlayersColumnOpen = function() {
    return !!(this.active && Array.isArray(this.history) && this.history[this.history.length - 1]?.title === 'Local Players');
  };
  Proto._isLocalPlayersReadOnly = function() {
    const armedSave = this.getArmedSavedMatch?.();
    return !!(armedSave && armedSave.matchType !== 'Draft');
  };

  Proto.renderLocalPlayersColumn = function() {
    const self = this;
    const armedSave = this.getArmedSavedMatch?.();
    const ro = !!(armedSave && armedSave.matchType !== 'Draft');
    const count = Math.max(1, Math.min(6, ro ? (armedSave.playerCount || 1) : (this.config.playerCount || 1)));
    const sel = Math.max(0, Math.min(5, this._localPlayersSelectedIdx || 0));
    this._localPlayersSelectedIdx = sel;
    if (!Array.isArray(this.config.playerNames) || this.config.playerNames.length < 6) {
      this.config.playerNames = Array.from({ length: 6 }, (_, i) => String(this.config.playerNames?.[i] || '').trim().slice(0, 12));
    }

    let savedNames = null;
    if (ro && armedSave) {
      const fromSeats = Array.isArray(armedSave.rosterMeta?.roomSeats)
        ? armedSave.rosterMeta.roomSeats.filter(s => s && s.active !== false).map(s => String(s.customName || '').trim())
        : [];
      const fromPlayers = Array.isArray(armedSave.players)
        ? armedSave.players.map(p => (typeof p?.customName === 'string' && p.customName.trim())
            ? p.customName.trim()
            : (typeof p?.name === 'string' && /^P\d+:\s+/.test(p.name) ? p.name.replace(/^P\d+:\s+/, '').trim() : ''))
        : [];
      const fromArr = Array.isArray(armedSave.playerNames) ? armedSave.playerNames : (Array.isArray(armedSave.matchConfig?.playerNames) ? armedSave.matchConfig.playerNames : []);
      savedNames = Array.from({ length: 6 }, (_, i) => String(fromSeats[i] || fromPlayers[i] || fromArr[i] || '').trim().slice(0, 12));
    }
    const names = savedNames || this.config.playerNames;

    const items = Array.from({ length: 6 }, (_, idx) => {
      const isAct = idx < count;
      const isSelected = (idx === sel);
      const isPicked = !ro && isSelected && !!this._localPlayersPickedUp;
      const cname = String(names[idx] || '').trim().slice(0, 12);
      const borderCol = isPicked ? '#38bdf8' : (isSelected ? '#ff9214' : (isAct ? (ro ? '#953ffd' : '#10f000') : (ro ? '#953ffd' : '#334155')));

      return {
        type: 'preset_name', id: `local-player-slot-${idx}`,
        title: isAct ? `P${idx + 1}: ${cname || 'Player'}` : `Player ${idx + 1}`,
        categoryIndexText: isAct ? 'Local' : 'Empty',
        color: borderCol, isDoubleBorder: isSelected || isPicked,
        isRightSubDoubleOrange: isPicked, isLockedPurple: ro || !isAct,
        ghost: !isAct, allowGhostClick: true,
        onLeftSubClick: (!ro && isAct && !self._localPlayersPickedUp) ? (leftPod) => {
          self._localPlayersSelectedIdx = idx;
          global.GameSettingsRenamePopup?.openSingleText?.({
            title: 'Player Name', placeholder: 'Player', initialValue: cname,
            maxChars: 12, requireNonEmpty: false, allowEmpty: true, originNode: leftPod,
            onConfirm: (entered) => {
              self.config.playerNames[idx] = String(entered || '').trim().slice(0, 12);
              self._namesLockedInMatch = false;
              self.buildScene();
              global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
            }
          });
        } : null,
        onClick: () => {
          if (!ro && self._localPlayersPickedUp && idx !== self._localPlayersSelectedIdx && isAct) {
            const cur = self._localPlayersSelectedIdx;
            [self.config.playerNames[cur], self.config.playerNames[idx]] = [self.config.playerNames[idx] || '', self.config.playerNames[cur] || ''];
            self._localPlayersSelectedIdx = idx;
          } else {
            self._localPlayersSelectedIdx = idx;
            if (ro || !isAct) self._localPlayersPickedUp = false;
          }
          global.AudioSynth?.playClick?.();
          self.buildScene();
          global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
        }
      };
    });

    this.renderColumn('Local Players', true, items);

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
    global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
  };

  Proto.onLocalPlayerButton = function(action) {
    if (!this.isLocalPlayersColumnOpen()) return;
    if (this._isLocalPlayersReadOnly()) { global.AudioSynth?.playCancel?.(); return; }
    const count = Math.max(1, Math.min(6, this.config.playerCount || 1));
    const sel = Math.max(0, Math.min(5, this._localPlayersSelectedIdx || 0));
    const isAct = sel < count;
    if (!Array.isArray(this.config.playerNames) || this.config.playerNames.length < 6) {
      this.config.playerNames = Array.from({ length: 6 }, (_, i) => String(this.config.playerNames?.[i] || '').trim().slice(0, 12));
    }

    if (action === 'select_place') {
      if ((!isAct || count <= 1) && !this._localPlayersPickedUp) { global.AudioSynth?.playCancel?.(); return; }
      this._localPlayersPickedUp = !this._localPlayersPickedUp;
    } else if (action === 'toggle_active' && !this._localPlayersPickedUp) {
      if (isAct) {
        if (count <= 1) { global.AudioSynth?.playCancel?.(); return; }
        const activeNames = this.config.playerNames.slice(0, count);
        activeNames.splice(sel, 1);
        while (activeNames.length < 6) activeNames.push('');
        this.config.playerNames = activeNames;
        this.config.playerCount = count - 1;
        this._localPlayersSelectedIdx = Math.min(sel, this.config.playerCount - 1);
      } else {
        if (count >= 6) { global.AudioSynth?.playCancel?.(); return; }
        this.config.playerNames[count] = '';
        this.config.playerCount = count + 1;
        this._localPlayersSelectedIdx = this.config.playerCount - 1;
      }
    } else {
      global.AudioSynth?.playCancel?.();
      return;
    }
    global.AudioSynth?.playClick?.();
    this.buildScene();
    global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
  };

  Proto.onLocalPlayerArrow = function(dir) {
    if (!this.isLocalPlayersColumnOpen() || (dir !== 'up' && dir !== 'down')) return;
    const ro = this._isLocalPlayersReadOnly();
    const count = Math.max(1, Math.min(6, this.config.playerCount || 1));
    const idx = Math.max(0, Math.min(5, this._localPlayersSelectedIdx || 0));
    const delta = (dir === 'up') ? -1 : 1;

    if (!ro && this._localPlayersPickedUp) {
      const next = idx + delta;
      if (next < 0 || next >= count) { global.AudioSynth?.playCancel?.(); return; }
      if (!Array.isArray(this.config.playerNames) || this.config.playerNames.length < 6) {
        this.config.playerNames = Array.from({ length: 6 }, (_, i) => String(this.config.playerNames?.[i] || '').trim().slice(0, 12));
      }
      [this.config.playerNames[idx], this.config.playerNames[next]] = [this.config.playerNames[next] || '', this.config.playerNames[idx] || ''];
      this._localPlayersSelectedIdx = next;
    } else {
      this._localPlayersSelectedIdx = (idx + delta + 6) % 6;
    }
    global.AudioSynth?.playClick?.();
    this.buildScene();
    global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
  };

  Proto.confirmLocalPlayers = function() {
    if (!this.isLocalPlayersColumnOpen()) return;
    this._localPlayersPickedUp = false;
    this._localPlayersBackup = null;
    this._localPlayerNamesBackup = null;
    if (!this._isLocalPlayersReadOnly()) {
      this.syncArmedDraftSettings?.();
      const net = global.NetworkP2PManager;
      if (net?.role === 'host') {
        const names = Array.isArray(this.config.playerNames) ? this.config.playerNames : [];
        const hostSeats = (net.roomSeats || []).filter(s => s && s.active !== false && s.ownerPeerId === net.myPeerId);
        hostSeats.forEach((s, i) => {
          if (i < this.config.playerCount) s.customName = String(names[i] || '').trim().slice(0, 12);
        });
        net.setLocalPlayerCount?.(this.config.playerCount);
      }
    }
    this.popColumn({ confirmed: true });
  };

  Proto.syncLocalPlayersSidebars = function(deck) {
    if (!deck) return;
    const ro = this._isLocalPlayersReadOnly();
    const armedSave = this.getArmedSavedMatch?.();
    const count = Math.max(1, Math.min(6, ro ? (armedSave?.playerCount || 1) : (this.config.playerCount || 1)));
    const sel = Math.max(0, Math.min(5, this._localPlayersSelectedIdx || 0));
    const isAct = sel < count;
    const picked = !ro && !!this._localPlayersPickedUp;
    const canToggle = !ro && !picked && (isAct ? count > 1 : count < 6);
    const canOrder = !ro && (count > 1) && (isAct || picked);

    const btnRet = deck.leftButtonNodes?.[0];
    if (btnRet) {
      const t = btnRet.getTrait('text');
      if (t) { t.title = 'Return'; t.hotkey = 'ESC'; t.subtitle = ''; t.badge = ''; t.isSidebarButton = true; t.isRightSidebar = false; t.titleColor = '#38bdf8'; }
      btnRet.setGhost(false); btnRet.setHighlight(false);
    }
    [false, false, true, true].forEach((ghost, idx) => {
      const b = deck.leftButtonNodes?.[idx + 1];
      if (b) { b.setGhost(ghost); b.setHighlight(!ghost); }
    });
    const btnMenu = deck.leftButtonNodes?.[5];
    if (btnMenu) {
      const t = btnMenu.getTrait('text');
      if (t) { t.title = 'Menu'; t.hotkey = ''; t.subtitle = ''; t.badge = ''; t.titleColor = '#64748b'; }
      btnMenu.setGhost(true); btnMenu.setHighlight(false);
    }

    const rSpecs = [
      { text: '', ghost: true }, { text: '', ghost: true }, { text: '', ghost: true },
      { text: isAct ? 'Remove' : 'Activate', ghost: !canToggle },
      { text: picked ? 'Place' : 'Select', ghost: !canOrder, active: picked, hk: canOrder ? 'SPC' : '' },
      { text: 'Confirm', ghost: false, active: false, hk: 'ENT' }
    ];
    rSpecs.forEach((sp, i) => {
      const b = deck.rightButtonNodes?.[i];
      if (!b) return;
      const t = b.getTrait('text');
      if (t) {
        t.title = sp.text; t.hotkey = sp.hk || ''; t.badge = ''; t.subtitle = '';
        t.isSidebarButton = true; t.isRightSidebar = true;
        t.titleColor = sp.ghost ? '#64748b' : (sp.active ? '#ff9214' : (i === 5 ? '#4ade80' : '#38bdf8'));
      }
      b.setGhost(!!sp.ghost);
      b.setHighlight(!sp.ghost && !!sp.active);
    });
  };
})(typeof window !== 'undefined' ? window : this);
