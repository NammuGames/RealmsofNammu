/**
 * @fileoverview cells/hex_ui/Game_Settings_Lobby.js - Lobby, Host, Join & Saved Level Inspector
 * @description Phase 2 Canvas 2D sub-pages for GameSettingsCanvas:
 * 1. Lobby (Local/Online mode toggle, Match Naming, # Local Player(s) stepper, Host, Join).
 * 2. Host & Join pages backed by persistent unique Room Codes (nammu-<roomCode>).
 * 3. Read-only Level Settings viewer when a Saved Match is armed ("New Match" required to edit).
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const Proto = global.GameSettingsCanvasClass
    ? global.GameSettingsCanvasClass.prototype
    : (global.GameSettingsCanvas ? Object.getPrototypeOf(global.GameSettingsCanvas) : null);
  if (!Proto) return;

  const origLobbyPop = Proto.popColumn;
  if (typeof origLobbyPop === 'function') {
    Proto.popColumn = function(options = {}) {
      this._joiningRoom = false;
      return origLobbyPop.call(this, options);
    };
  }
  const origLobbyClose = Proto.close;
  if (typeof origLobbyClose === 'function') {
    Proto.close = function(onDone) {
      this._joiningRoom = false;
      return origLobbyClose.call(this, onDone);
    };
  }

  Proto.getPendingRoomCode = function() {
    if (!this.config.pendingRoomCode) {
      this.config.pendingRoomCode = global.MemoryCardManager?.generateUniqueRoomCode?.() || '4K9P';
    }
    return this.config.pendingRoomCode;
  };

  Proto.getPendingMatchName = function() {
    return String(this.config.pendingMatchName || '').trim();
  };

  Proto._focusHiddenInput = function(opts = {}) {
    if (typeof document === 'undefined') return;
    const self = this;
    let inp = document.getElementById('nammu-hidden-menu-input');
    if (!inp) {
      inp = document.createElement('input');
      inp.id = 'nammu-hidden-menu-input';
      inp.type = 'text';
      inp.autocomplete = 'off';
      inp.spellcheck = false;
      Object.assign(inp.style, { position: 'fixed', opacity: '0', pointerEvents: 'none', left: '-999px', top: '0', fontSize: '16px' });
      document.body.appendChild(inp);
    }
    const clampFn = global.GameSettingsRenamePopup?.clampWeightedName;
    if (opts.maxLength) inp.maxLength = opts.maxLength;
    else inp.removeAttribute('maxlength');
    inp.value = opts.initialValue || '';
    inp.oninput = () => {
      let cleaned = opts.transform ? opts.transform(inp.value) : inp.value;
      if (!opts.maxLength && clampFn) cleaned = clampFn(cleaned);
      if (inp.value !== cleaned) inp.value = cleaned;
      opts.onChange?.(cleaned);
      self.rebuildTopFrame();
    };
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        inp.blur();
        opts.onSubmit?.(inp.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        inp.blur();
      }
    };
    inp.focus();
  };

  // ── 1. PLAYERS / LOBBY COLUMN (MATCH SELECTOR TOP, LOCAL PLAYERS, HOST, JOIN) ──
  Proto._startHostRoomStatCanvas = function(originId = 'pod-base-mp-host') {
    const net = global.NetworkP2PManager;
    if (!net) { global.GameState?.showToast?.('⚠️ Online P2P only active inside Nammu Hub.'); return; }
    const roomCode = this.getPendingRoomCode();
    const armedDraft = this.getArmedDraft ? this.getArmedDraft() : null;
    const matchName = String(armedDraft?.matchName || this.config.pendingMatchName || '').trim();
    this.config.lobbyMode = 'Online';
    const transferCount = net.getLocalRoomTransferCount?.('puzzle') || 1;
    net.hostRoom(roomCode, { matchName, localPlayerCount: transferCount }).then((res) => {
      if (res?.roomCode) this.config.pendingRoomCode = res.roomCode;
    }).catch(() => {});
    if (global.RoomStatCanvas?.open) {
      global.RoomStatCanvas.open({ origin: originId });
    }
  };

  Proto._startGuestSearchingCanvas = async function(code, originId = 'pod-base-mp-join') {
    const net = global.NetworkP2PManager, mc = global.MemoryCardManager;
    if (!net) { global.GameState?.showToast?.('⚠️ Online P2P only active inside Nammu Hub.'); return; }
    const cleanCode = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (cleanCode.length < 4) return;
    if (net.role === 'host') {
      await net.closeRoomAndSave?.({ skipSave: !global.GameState?.matchStarted });
    } else if (net.role === 'guest' || net.searchingCode) {
      await net.leaveRoom?.();
    }
    this.clearArmedDraft?.();
    this.selectedSavedMatchId = null;
    mc?.setSelectedMatchId?.(null, 'puzzle');
    mc?.setActiveMatchId?.(null, 'puzzle');
    this.config.pendingMatchName = '';
    this.config.pendingRoomCode = '';
    this._namesLockedInMatch = false;
    this._joinRoomCode = cleanCode;
    this.config.lobbyMode = 'Online';
    net._awaitingEnterMatch = false;
    const transferCount = net.getLocalRoomTransferCount?.('puzzle') || 1;
    net.joinRoom(cleanCode, { keepSearching: true, localPlayerCount: transferCount }).catch(() => {});
    if (global.RoomStatCanvas?.open) {
      global.RoomStatCanvas.open({ origin: originId, mode: 'lobby', savedMatch: null });
    }
  };

  Proto.renderMultiplayerColumn = function() {
    const self = this;
    const mc = global.MemoryCardManager;
    const net = global.NetworkP2PManager;
    const armedDraft = this.getArmedDraft ? this.getArmedDraft() : null;
    const armedSave = this.getArmedSavedMatch ? this.getArmedSavedMatch() : null;
    const isStartedSave = !!(armedSave && armedSave.matchType !== 'Draft');
    const isHosting = net?.role === 'host';

    // Top slot (Index 0): Fused Match Selector + Match Name -> always opens Matches list
    const activeCard = armedDraft || (isStartedSave ? armedSave : null);
    const pendingName = String(this.config.pendingMatchName || (isHosting ? net.matchName : '') || '').trim();
    const topLeftTitle = activeCard ? (activeCard.matchName || activeCard.name || 'Match') : (pendingName || 'Select Match');
    const topRightTag = activeCard && mc?.getMatchTagLabel ? mc.getMatchTagLabel(activeCard) : 'Create';
    const topMatchBtn = {
      type: 'preset_name',
      id: 'players-matches-selector',
      title: topLeftTitle,
      categoryIndexText: topRightTag,
      color: activeCard ? '#ff8800' : '#10f000',
      isDoubleBorder: !!activeCard,
      onClick: () => self.pushColumn('Matches', () => self.renderSavedMatchesColumn())
    };

    if (isStartedSave) {
      const pCount = armedSave.playerCount || 1;
      const isOnlineSave = (armedSave.matchType === 'Host' || (armedSave.matchType === 'Guest' && !!(armedSave.roomCode || (net?.role === 'guest' && net.roomCode))));
      const saveCode = String(armedSave.roomCode || (net?.role !== 'offline' ? net?.roomCode : '') || '----').toUpperCase();
      const isInThisRoom = !!(isOnlineSave && net && net.role !== 'offline' && String(net.roomCode || '').toUpperCase() === saveCode);
      const roomSeatCount = isInThisRoom
        ? (net.getRoomSeats?.().filter(s => s && s.active !== false).length || pCount)
        : (armedSave.rosterMeta?.roomSeats?.filter?.(s => s && s.active !== false)?.length || pCount);
      const hostOrRoomPod = isOnlineSave
        ? {
            type: 'preset_name', id: 'mp-open-room',
            title: `Room ${saveCode}`, categoryIndexText: `${roomSeatCount}/6`,
            color: '#10f000', isDoubleBorder: false,
            onClick: () => {
              if (!net?.openSavedOnlineRoom) { global.GameState?.showToast?.('⚠️ Online P2P only active inside Nammu Hub.'); return; }
              net.openSavedOnlineRoom(armedSave, { gameId: 'puzzle', openCanvas: true, origin: 'pod-preset-mp-open-room' });
            }
          }
        : { type: 'base', id: 'mp-host', title: 'Host', color: '#953ffd', ghost: true, isReadOnly: true };
      const items = [
        topMatchBtn,
        {
          type: 'preset_name', id: 'lobby-local-players', title: 'Local Players',
          categoryIndexText: `${pCount}/6`, color: '#953ffd', isLockedPurple: true,
          onClick: () => {
            self._localPlayersPickedUp = false;
            self._localPlayersBackup = null;
            self._localPlayersSelectedIdx = 0;
            self.pushColumn('Local Players', () => self.renderLocalPlayersColumn());
          }
        },
        hostOrRoomPod,
        {
          type: 'base', id: 'mp-join', title: 'Join', color: '#3d6eff',
          onClick: () => {
            if (!net) { global.GameState?.showToast?.('⚠️ Online P2P only active inside Nammu Hub.'); return; }
            if (global.GameSettingsRenamePopup?.openRoomCode) {
              global.GameSettingsRenamePopup.openRoomCode('', (enteredCode) => {
                if (!enteredCode) return;
                self._startGuestSearchingCanvas(enteredCode, 'pod-base-mp-join');
              }, { originNode: 'pod-base-mp-join' });
            }
          }
        }
      ];

      this.renderColumn('Lobby', true, items);
      return;
    }

    const activeRoomCount = isHosting
      ? (net.getRoomSeats?.().filter(s => s && s.active !== false).length || this.config.playerCount || 1)
      : (this.config.playerCount || 1);

    const items = [
      topMatchBtn,
      {
        type: 'preset_name', id: 'lobby-local-players', title: 'Local Players',
        categoryIndexText: `${this.config.playerCount || 1}/6`, color: '#10f000',
        onClick: () => {
          self._localPlayersPickedUp = false;
          self._localPlayersBackup = this.config.playerCount || 1;
          self._localPlayerNamesBackup = Array.isArray(this.config.playerNames) ? this.config.playerNames.slice() : ['', '', '', '', '', ''];
          self._localPlayersSelectedIdx = 0;
          self.pushColumn('Local Players', () => self.renderLocalPlayersColumn());
        }
      },
      isHosting
        ? {
            type: 'preset_name', id: 'mp-open-room',
            title: `Room ${net.roomCode}`, categoryIndexText: `${activeRoomCount}/6`,
            color: '#10f000', isDoubleBorder: false,
            onClick: () => {
              if (net.roomLocked && !net._isMatchActive?.()) net.setRoomLocked?.(false);
              global.RoomStatCanvas?.open?.({ origin: 'pod-preset-mp-open-room' });
            }
          }
        : {
            type: 'base', id: 'mp-host', title: 'Host', color: '#10f000',
            onClick: () => self._startHostRoomStatCanvas('pod-base-mp-host')
          },
      {
        type: 'base', id: 'mp-join', title: 'Join', color: '#3d6eff',
        onClick: () => {
          if (!net) { global.GameState?.showToast?.('⚠️ Online P2P only active inside Nammu Hub.'); return; }
          if (global.GameSettingsRenamePopup?.openRoomCode) {
            global.GameSettingsRenamePopup.openRoomCode('', (enteredCode) => {
              if (!enteredCode) return;
              self._startGuestSearchingCanvas(enteredCode, 'pod-base-mp-join');
            }, { originNode: 'pod-base-mp-join' });
          }
        }
      }
    ];

    this.renderColumn('Lobby', true, items);
  };

  Proto.isLocalPlayersColumnOpen = function() {
    if (!this.active || !Array.isArray(this.history) || !this.history.length) return false;
    return this.history[this.history.length - 1]?.title === 'Local Players';
  };

  Proto._isLocalPlayersReadOnly = function() {
    const armedSave = this.getArmedSavedMatch ? this.getArmedSavedMatch() : null;
    return !!(armedSave && armedSave.matchType !== 'Draft');
  };

  Proto.renderLocalPlayersColumn = function() {
    const self = this;
    const armedSave = this.getArmedSavedMatch ? this.getArmedSavedMatch() : null;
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
      let borderCol = ro ? '#953ffd' : '#334155';
      if (isPicked) borderCol = '#38bdf8';
      else if (isSelected) borderCol = '#ff9214';
      else if (isAct) borderCol = ro ? '#953ffd' : '#10f000';

      return {
        type: 'preset_name',
        id: `local-player-slot-${idx}`,
        title: isAct ? `P${idx + 1}: ${cname || 'Player'}` : `Player ${idx + 1}`,
        categoryIndexText: isAct ? 'Local' : 'Empty',
        color: borderCol,
        isDoubleBorder: isSelected || isPicked,
        isRightSubDoubleOrange: isPicked,
        isLockedPurple: ro || !isAct,
        ghost: !isAct,
        allowGhostClick: true,
        onLeftSubClick: (!ro && isAct && !self._localPlayersPickedUp) ? (leftPod) => {
          self._localPlayersSelectedIdx = idx;
          if (global.GameSettingsRenamePopup?.openSingleText) {
            global.GameSettingsRenamePopup.openSingleText({
              title: 'Player Name',
              placeholder: 'Player',
              initialValue: cname,
              maxChars: 12,
              requireNonEmpty: false,
              allowEmpty: true,
              originNode: leftPod,
              onConfirm: (entered) => {
                self.config.playerNames[idx] = String(entered || '').trim().slice(0, 12);
                self._namesLockedInMatch = false;
                self.buildScene();
                global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
              }
            });
          }
        } : null,
        onClick: () => {
          if (!ro && self._localPlayersPickedUp && idx !== self._localPlayersSelectedIdx && isAct) {
            const cur = self._localPlayersSelectedIdx;
            const tmp = self.config.playerNames[cur] || '';
            self.config.playerNames[cur] = self.config.playerNames[idx] || '';
            self.config.playerNames[idx] = tmp;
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
      if (!isAct && !this._localPlayersPickedUp) { global.AudioSynth?.playCancel?.(); return; }
      if (count <= 1 && !this._localPlayersPickedUp) { global.AudioSynth?.playCancel?.(); return; }
      this._localPlayersPickedUp = !this._localPlayersPickedUp;
      global.AudioSynth?.playClick?.();
      this.buildScene();
      global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
      return;
    }

    if (action !== 'toggle_active' || this._localPlayersPickedUp) {
      global.AudioSynth?.playCancel?.();
      return;
    }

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
    global.AudioSynth?.playClick?.();
    this.buildScene();
    global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
  };

  Proto.onLocalPlayerArrow = function(dir) {
    if (!this.isLocalPlayersColumnOpen()) return;
    if (dir !== 'up' && dir !== 'down') return;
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
      const tmp = this.config.playerNames[idx] || '';
      this.config.playerNames[idx] = this.config.playerNames[next] || '';
      this.config.playerNames[next] = tmp;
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
    const armedSave = this.getArmedSavedMatch ? this.getArmedSavedMatch() : null;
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
      { text: '', ghost: true },
      { text: '', ghost: true },
      { text: '', ghost: true },
      { text: isAct ? 'Remove' : 'Activate', ghost: !canToggle },
      { text: picked ? 'Place' : 'Select', ghost: !canOrder, active: picked, hk: canOrder ? 'SPC' : '' },
      { text: 'Confirm', ghost: false, active: false, hk: 'ENT' }
    ];
    rSpecs.forEach((sp, i) => {
      const b = deck.rightButtonNodes?.[i];
      if (!b) return;
      const t = b.getTrait('text');
      if (t) {
        t.title = sp.text;
        t.hotkey = sp.hk || '';
        t.badge = '';
        t.subtitle = ''; t.isSidebarButton = true; t.isRightSidebar = true;
        t.titleColor = sp.ghost ? '#64748b' : (sp.active ? '#ff9214' : (i === 5 ? '#4ade80' : '#38bdf8'));
      }
      b.setGhost(!!sp.ghost);
      b.setHighlight(!sp.ghost && !!sp.active);
    });
  };

  Proto.renderHostRoomColumn = function() { this.renderMultiplayerColumn(); };
  Proto.renderJoinRoomColumn = function() { this.renderMultiplayerColumn(); };
})(typeof window !== 'undefined' ? window : this);
