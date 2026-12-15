/**
 * @fileoverview Nyx_Nox_Nott/cells/Nyx_Menu_Pages.js - Root, Presets, Memory Card & Pause Pages
 * @description Attaches the Puzzle-mirrored menu page renderers onto NyxMenuAndHUDClass.prototype:
 * 1. Root "Game Menu" (4 pods: Begin Match, Level/Presets, Lobby, Memory Card).
 * 2. "Presets" list (Copy/Delete toggles) -> direct "Preset Settings" (Name, Alignment Win Length 3-12,
 *    Captures to Win with Auto 3+N toggle, Opening Ring Radius, Board Radius 3-12).
 * 3. "Memory Card" (Status, Save, Load).
 * 4. "Game Paused" (Match Info, Resume, Pass/Receive Host, Leave Match, Quit Match).
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const Proto = global.NyxMenuAndHUDClass
    ? global.NyxMenuAndHUDClass.prototype
    : (global.NyxMenuAndHUD ? Object.getPrototypeOf(global.NyxMenuAndHUD) : null);
  if (!Proto) return;

  // ── 1. ROOT COLUMN ("Game Menu") ──────────────────────────────────────────
  Proto.renderRootColumn = function() {
    const self = this;
    const nyx = global.NyxState;
    const mc = global.MemoryCardManager;
    const net = global.NetworkP2PManager;
    if (!nyx) return;

    const curPreset = nyx.getActivePreset();
    const armedSave = this.getArmedSavedMatch ? this.getArmedSavedMatch() : null;
    const isStartedSave = !!armedSave;
    const isGuestWaiting = !isStartedSave && !!(net?.role === 'guest' && net?.isConnected?.());
    const ro = !!(isStartedSave || isGuestWaiting);
    const hasDupes = !isStartedSave && !!nyx.hasDuplicateActiveColors?.();
    const armedCard = armedSave || (this._armedMatchId ? mc?.getSaveById?.(this._armedMatchId, 'nyx_nox_nott') : null);
    const pendingName = String(nyx.config?.pendingMatchName || (net?.isConnected?.() ? net.matchName : '') || '').trim();
    const levelTitle = isStartedSave ? (armedSave.presetName || curPreset.name || 'Classic') : (isGuestWaiting ? (net.hostPresetName || curPreset.name || 'Classic') : (curPreset.name || 'Classic'));
    const lobbyLeft = armedCard ? (armedCard.matchName || armedCard.name || 'Players & Matches') : (pendingName || 'Players & Matches');
    const mcStatus = mc?.getSavedStatusLabel ? mc.getSavedStatusLabel('nyx_nox_nott') : 'Saved';

    this.renderColumn('Nyx Nox Nott', [
      isGuestWaiting
        ? { type: 'base', id: 'begin-waiting', title: 'Waiting for Host', color: '#10f000', isReadOnly: true }
        : {
            type: 'base', id: 'begin-match',
            title: (isStartedSave || (nyx.matchStarted && !nyx.gameOver)) ? 'Enter Match' : 'Begin Match',
            color: hasDupes ? '#ff9214' : '#10f000',
            ghost: hasDupes,
            onClick: () => {
              if (hasDupes) { global.AudioSynth?.playCancel?.(); return; }
              if (nyx.matchStarted && !nyx.gameOver) self.closeSetupMenu();
              else self.startNewMatch();
            }
          },
      {
        type: 'preset_name', id: 'menu-level',
        title: levelTitle,
        categoryIndexText: 'Level',
        color: ro ? '#953ffd' : '#10f000',
        isLockedPurple: ro,
        onClick: () => {
          if (ro) {
            const roPreset = isStartedSave
              ? (self.buildReadOnlyPresetFromSave ? self.buildReadOnlyPresetFromSave(armedSave) : curPreset)
              : { name: net?.hostPresetName || curPreset.name, ...(net?.hostMatchConfig || curPreset) };
            self.pushColumn('Preset Settings', () => self.renderPresetSettingsColumn(roPreset, true));
          } else {
            self._presetCopyMode = false;
            self._presetDeleteMode = false;
            self.pushColumn('Presets', () => self.renderPresetsColumn());
          }
        }
      },
      {
        type: 'preset_name', id: 'menu-lobby',
        title: lobbyLeft,
        categoryIndexText: 'Lobby',
        color: '#10f000',
        onClick: () => {
          if (isGuestWaiting && global.RoomStatCanvas?.open) {
            global.RoomStatCanvas.open({ origin: 'nyx-pod-menu-lobby' });
            return;
          }
          if (typeof self.renderLobbyColumn === 'function') {
            self.pushColumn('Lobby', () => self.renderLobbyColumn());
          } else {
            global.AudioSynth?.playCancel?.();
          }
        }
      },
      {
        type: 'preset_name', id: 'menu-memory-card',
        title: 'Memory Card',
        categoryIndexText: mcStatus,
        color: '#10f000',
        isRightSubDoubleOrange: (mcStatus === 'Unsaved'),
        onClick: () => self.pushColumn('Memory Card', () => self.renderMemoryCardColumn())
      }
    ]);
  };

  // ── 2. PRESETS LIST COLUMN ("Presets") ────────────────────────────────────
  Proto.renderPresetsColumn = function() {
    const self = this;
    const nyx = global.NyxState;
    if (!nyx) return;

    nyx.sortPresets();
    const list = nyx.presets || [];
    const activeIdx = Math.max(0, Math.min(list.length - 1, nyx.activePresetIndex || 0));
    const isDelete = !!this._presetDeleteMode;
    const isCopy = !isDelete && !!this._presetCopyMode;

    const items = list.map((preset, idx) => {
      const isChosen = (idx === activeIdx);
      const isDef = !!preset.isDefault;
      const tag = `Preset ${preset.tagNumber || String(idx + 1).padStart(3, '0')}`;

      let col = isDef ? '#10f000' : '#3d6eff';
      let isDouble = false;
      if (isDelete) col = isDef ? '#64748b' : '#ff3333';
      else if (isCopy) col = '#fff700';
      else if (isChosen) { col = '#ff9214'; isDouble = true; }

      return {
        type: 'preset_name', id: `preset-opt-${idx}`,
        title: preset.name, categoryIndexText: tag,
        color: col, isDoubleBorder: isDouble,
        onClick: () => {
          if (isDelete) {
            if (isDef || list.length <= 1) { global.AudioSynth?.playCancel?.(); return; }
            nyx.deletePresetById(preset.id);
            global.MemoryCardManager?._syncNyxPresets?.(false);
            global.AudioSynth?.playClick?.();
            if (nyx.presets.every(p => p.isDefault)) self._presetDeleteMode = false;
            self.buildScene();
            return;
          }
          if (isCopy) {
            self.openTextPopup({
              title: 'Copy Preset Name',
              initialValue: `${preset.name} (Copy)`,
              onConfirm: (entered) => {
                self._presetCopyMode = false;
                const created = nyx.clonePreset(preset, entered);
                global.MemoryCardManager?._syncNyxPresets?.(false);
                self.buildScene();
                const newIdx = nyx.presets.indexOf(created);
                self.activePresetDraft = {
                  targetPreset: created,
                  index: newIdx,
                  draftItem: JSON.parse(JSON.stringify(created)),
                  originalSnapshot: JSON.stringify(created),
                  isDefault: false,
                  previousActiveIndex: newIdx
                };
                self.pushColumn('Preset Settings', () => self.renderPresetSettingsColumn(created, false));
              }
            });
            return;
          }
          self._presetCopyMode = false;
          self._presetDeleteMode = false;
          const normPreset = Object.assign({}, preset, {
            diagonals: preset.diagonals !== false,
            visualAids: preset.visualAids !== false
          });
          self.activePresetDraft = {
            targetPreset: preset,
            index: idx,
            draftItem: JSON.parse(JSON.stringify(normPreset)),
            originalSnapshot: JSON.stringify(normPreset),
            isDefault: !!preset.isDefault,
            previousActiveIndex: nyx.activePresetIndex
          };
          self.pushColumn('Preset Settings', () => self.renderPresetSettingsColumn(preset, false));
        }
      };
    });

    items.push({
      type: 'base', id: 'preset-copy-toggle',
      title: isCopy ? '✖ Cancel Copy' : 'Copy',
      color: '#fff700',
      onClick: () => {
        self._presetDeleteMode = false;
        self._presetCopyMode = !isCopy;
        self.buildScene();
      }
    });
    items.push({
      type: 'base', id: 'preset-delete-toggle',
      title: isDelete ? '✖ Cancel Delete' : 'Delete',
      color: '#ff3333',
      onClick: () => {
        self._presetCopyMode = false;
        self._presetDeleteMode = !isDelete;
        self.buildScene();
      }
    });

    this.renderColumn('Presets', items);
  };

  // ── 3. DIRECT PRESET SETTINGS COLUMN ("Preset Settings") ─────────────────
  Proto._syncArmedNyxMatchDraftPreset = function(preset) {
    const mc = global.MemoryCardManager;
    if (!this._armedMatchId || !preset || !mc?.getSaveById || !mc?.updateDraft) return;
    const m = mc.getSaveById(this._armedMatchId, 'nyx_nox_nott');
    if (!m || m.matchType !== 'Draft') return;
    mc.updateDraft(m.id, {
      presetId: preset.id,
      presetName: preset.name || 'Classic',
      settings: {
        diagonals: preset.diagonals !== false,
        visualAids: preset.visualAids !== false,
        winLength: preset.winLength || 5,
        captureTarget: preset.captureTarget ?? 3,
        openingRadius: preset.openingRadius ?? 2,
        boardRadius: preset.boardRadius || 6
      }
    }, 'nyx_nox_nott');
  };

  Proto.confirmPresetSettingsDraft = function() {
    const nyx = global.NyxState;
    const mc = global.MemoryCardManager;
    const draft = this.activePresetDraft;
    if (!nyx || !draft || this.isMatchReadOnly?.()) {
      this.activePresetDraft = null;
      this.popColumn({ confirmed: true });
      return;
    }

    const isModified = JSON.stringify(draft.draftItem) !== draft.originalSnapshot;
    const finishCommit = (finalPreset, isNewOrModified) => {
      const idx = nyx.presets.indexOf(finalPreset);
      if (idx >= 0) nyx.activePresetIndex = idx;
      nyx.applyPresetToState(finalPreset);
      mc?._syncNyxPresets?.(!isNewOrModified);
      this._syncArmedNyxMatchDraftPreset(finalPreset);
      this.activePresetDraft = null;
      this.popColumn({ confirmed: true });
    };

    if (!isModified) {
      finishCommit(draft.targetPreset, false);
      return;
    }
    if (draft.isDefault) {
      this.openTextPopup({
        title: 'Copy Default Preset',
        initialValue: `${draft.targetPreset.name} (Copy)`,
        onConfirm: (entered) => {
          const copy = nyx.clonePreset(draft.draftItem, entered);
          finishCommit(copy, true);
        }
      });
      return;
    }
    Object.assign(draft.targetPreset, JSON.parse(JSON.stringify(draft.draftItem)));
    nyx.sortPresets(draft.targetPreset);
    finishCommit(draft.targetPreset, true);
  };

  Proto.renderPresetSettingsColumn = function(preset, forceReadOnly = false) {
    const self = this;
    const nyx = global.NyxState;
    if (!nyx) return;

    const ro = !!(forceReadOnly || this.isMatchReadOnly?.());
    const draft = !ro ? this.activePresetDraft : null;
    const p = draft?.draftItem || preset || nyx.getActivePreset();
    const isDef = !!p.isDefault;
    const capBase = (p.captureTarget === null || p.captureTarget === undefined)
      ? 3
      : Math.max(1, Math.min(24, Math.round(Number(p.captureTarget) || 3)));

    const commitRuleChange = () => {
      if (!draft) {
        nyx.applyPresetToState(p);
        if (!isDef) global.MemoryCardManager?._syncNyxPresets?.(false);
      }
      self.buildScene();
    };

    const flipBool = (key) => {
      if (ro) return;
      p[key] = !(p[key] !== false);
      commitRuleChange();
    };

    const mkToggle = (id, title, val) => ({
      type: 'preset_name', id,
      title,
      categoryIndexText: val ? 'ON' : 'OFF',
      color: ro ? '#953ffd' : (val ? '#10f000' : '#64748b'),
      rightBorderColor: ro ? '#953ffd' : (val ? '#10f000' : '#94a3b8'),
      isLockedPurple: ro,
      isReadOnly: ro,
      onClick: null
    });

    const diagOn = p.diagonals !== false;
    const aidsOn = p.visualAids !== false;

    this.renderColumn('Preset Settings', [
      {
        type: 'base', id: 'preset-name-btn',
        title: p.name || 'Classic',
        color: ro ? '#953ffd' : '#fff700',
        underline: true, isReadOnly: ro,
        onClick: () => {
          if (ro) return;
          if (isDef) {
            self.openTextPopup({
              title: 'Copy Default Preset',
              initialValue: `${p.name} (Copy)`,
              onConfirm: (entered) => {
                const copy = nyx.clonePreset(p, entered);
                global.MemoryCardManager?._syncNyxPresets?.(false);
                self._syncArmedNyxMatchDraftPreset(copy);
                self.activePresetDraft = null;
                self.popColumn({ skipAnimation: true, silent: true, confirmed: true });
                const newIdx = nyx.presets.indexOf(copy);
                self.activePresetDraft = {
                  targetPreset: copy,
                  index: newIdx,
                  draftItem: JSON.parse(JSON.stringify(copy)),
                  originalSnapshot: JSON.stringify(copy),
                  isDefault: false,
                  previousActiveIndex: newIdx
                };
                self.pushColumn('Preset Settings', () => self.renderPresetSettingsColumn(copy, false));
              }
            });
          } else {
            self.openTextPopup({
              title: 'Rename Preset',
              initialValue: p.name,
              onConfirm: (entered) => {
                p.name = entered;
                if (!draft) global.MemoryCardManager?._syncNyxPresets?.(false);
                self.buildScene();
              }
            });
          }
        }
      },
      Object.assign(mkToggle('set-diagonals', 'Diagonals', diagOn), {
        onClick: () => flipBool('diagonals')
      }),
      Object.assign(mkToggle('set-visual-aids', 'Visual Aids', aidsOn), {
        onClick: () => flipBool('visualAids')
      }),
      {
        type: 'half_stepper', id: 'captures-to-win',
        valText: `Capture: ${capBase} +Players`,
        color: ro ? '#953ffd' : '#10f000', isReadOnly: ro,
        onDelta: (d) => {
          if (ro) return;
          p.captureTarget = Math.max(1, Math.min(24, capBase + d));
          commitRuleChange();
        }
      },
      {
        type: 'half_stepper', id: 'win-length',
        valText: `Align: ${p.winLength || 5}`,
        color: ro ? '#953ffd' : '#10f000', isReadOnly: ro,
        onDelta: (d) => {
          if (ro) return;
          p.winLength = Math.max(3, Math.min(12, (p.winLength || 5) + d));
          commitRuleChange();
        }
      },
      {
        type: 'half_stepper', id: 'board-radius',
        valText: `Board Size: ${p.boardRadius || 6}`,
        color: ro ? '#953ffd' : '#10f000', isReadOnly: ro,
        onDelta: (d) => {
          if (ro) return;
          p.boardRadius = Math.max(3, Math.min(12, (p.boardRadius || 6) + d));
          if ((p.openingRadius ?? 2) > p.boardRadius) p.openingRadius = p.boardRadius;
          commitRuleChange();
        }
      },
      {
        type: 'half_stepper', id: 'opening-radius',
        valText: `Starting Ring: ${p.openingRadius ?? 2}`,
        color: ro ? '#953ffd' : '#10f000', isReadOnly: ro,
        onDelta: (d) => {
          if (ro) return;
          const maxOpen = p.boardRadius || 6;
          p.openingRadius = Math.max(0, Math.min(maxOpen, (p.openingRadius ?? 2) + d));
          commitRuleChange();
        }
      }
    ]);
  };

  // ── 4. MEMORY CARD COLUMN ("Memory Card") ─────────────────────────────────
  Proto.renderMemoryCardColumn = function() {
    const self = this;
    const mc = global.MemoryCardManager;
    const isSaved = mc?.isSaved ? mc.isSaved('nyx_nox_nott') : true;

    this.renderColumn('Memory Card', [
      {
        type: 'preset_name', id: 'mc-status-badge',
        title: 'Memory Card',
        categoryIndexText: isSaved ? 'Saved' : 'Unsaved',
        color: isSaved ? '#10f000' : '#953ffd',
        isRightSubDoubleOrange: !isSaved,
        isReadOnly: true
      },
      {
        type: 'base', id: 'mc-save-btn', title: 'Save', color: '#10f000',
        onClick: () => {
          if (!mc?.downloadMemoryCard) { global.AudioSynth?.playCancel?.(); return; }
          mc.downloadMemoryCard('nyx_nox_nott');
          self.buildScene();
        }
      },
      {
        type: 'base', id: 'mc-load-btn', title: 'Load', color: '#3d6eff',
        onClick: () => {
          if (!mc?.promptImport) { global.AudioSynth?.playCancel?.(); return; }
          mc.promptImport('nyx_nox_nott').then(() => self.buildScene());
        }
      }
    ]);
  };

  // ── 5. IN-GAME PAUSE MENU ("Game Paused") ─────────────────────────────────
  Proto.buildPauseScene = function() {
    const self = this;
    const nyx = global.NyxState || {};
    const net = global.NetworkP2PManager;
    const isHost = net?.role === 'host';
    const isGuest = net?.role === 'guest';

    let hostItem;
    if (isHost) {
      const players = Array.isArray(nyx.players) ? nyx.players : [];
      const hasOnlineRemote = players.some((p, idx) => p && p.type !== 'npc' && net.isSeatOnlineRemote?.(idx));
      hostItem = {
        type: 'base', id: 'pause-pass-host', title: 'Pass Host', color: '#3d6eff', ghost: !hasOnlineRemote,
        onClick: () => {
          if (!hasOnlineRemote) return;
          if (!global.NyxPlayerList?.open) {
            net.offerHostToNextPeer?.();
            self.buildScene();
            return;
          }
          self.closeSetupMenu();
          global.NyxPlayerList.open({
            title: 'Pass Host',
            originNode: 'nyx-pod-pause-pass-host',
            selectMode: true,
            isPlayerSelectable: (player, idx) => !!(player && player.type !== 'npc' && net.isSeatOnlineRemote?.(idx)),
            isHighlighted: (player, idx) => {
              const owner = net.seatOwners?.[idx];
              return !!(owner && net.pendingHostOfferToPeerId && owner === net.pendingHostOfferToPeerId);
            },
            getRightTag: (player, idx) => {
              if (player?.type === 'npc') return 'NPC';
              const owner = net.seatOwners?.[idx];
              const firstMine = (net.seatOwners || []).indexOf(net.myPeerId);
              if (owner === net.myPeerId) return idx === firstMine ? 'Host' : 'Local';
              if (owner && net.pendingHostOfferToPeerId === owner) return 'Offered';
              return net.isSeatOnlineRemote?.(idx) ? 'Online' : 'Offline';
            },
            onSelectPlayer: (_player, idx) => {
              net.offerHostToPlayer?.(idx + 1);
              global.NyxPlayerList.close({
                skipOnClose: true,
                onComplete: () => self.openInGamePause()
              });
            },
            onClose: () => { self.openInGamePause(); }
          });
        }
      };
    } else if (isGuest) {
      const hasOffer = !!net.pendingHostOfferForMe;
      hostItem = {
        type: 'base', id: 'pause-receive-host', title: 'Receive Host',
        color: hasOffer ? '#10f000' : '#953ffd', isDoubleBorder: hasOffer, ghost: !hasOffer,
        onClick: () => { if (hasOffer) { net.acceptHostOffer?.(); self.buildScene(); } }
      };
    } else {
      hostItem = { type: 'base', id: 'pause-pass-host', title: 'Pass Host', color: '#953ffd', ghost: true, isReadOnly: true };
    }

    const canResign = !!(nyx.matchStarted && !nyx.gameOver && this.getResignablePlayerIndex() >= 0);

    this.renderColumn('Game Paused', [
      hostItem,
      {
        type: 'base', id: 'pause-volume', title: 'Volume', color: '#10f000',
        onClick: () => self.pushColumn('Volume', () => self.renderVolumeColumn())
      },
      { type: 'base', id: 'pause-resume', title: '▶ Resume Match', color: '#00ff88', isDoubleBorder: true, onClick: () => self.closeSetupMenu() },
      {
        type: 'base', id: 'pause-leave', title: 'Leave Match', color: '#ff9214',
        onClick: () => {
          const saved = self.saveActiveNyxMatch?.();
          const mc = global.MemoryCardManager;
          const keepId = saved?.id || mc?.getActiveMatchId?.('nyx_nox_nott') || self._armedMatchId || null;
          if (nyx.config) { nyx.config.pendingMatchName = ''; nyx.config.pendingRoomCode = ''; }
          nyx.resetRoster?.();
          if (net && net.role !== 'offline') {
            if (net.role === 'host') net.closeRoomAndSave?.({ skipSave: true });
            else net.leaveRoom?.();
          }
          mc?.setActiveMatchId?.(null, 'nyx_nox_nott');
          self._armedMatchId = keepId;
          mc?.setSelectedMatchId?.(keepId, 'nyx_nox_nott');
          global.NyxNPC?.cancelScheduledTurn?.();
          global.NyxEndMatch?.resetAll?.();
          global.NyxRenderer?.clearTransientFX?.();
          self.closeSetupMenu();
          const finishLeave = () => { nyx.clearToMenu?.(); self.openSetupMenu(); };
          if (global.NyxBoardFX?.startMatchEndAnim) {
            global.NyxBoardFX.startMatchEndAnim(nyx.boardRadius || 6, finishLeave, { useGSF: true });
          } else {
            finishLeave();
          }
        }
      },
      {
        type: 'base', id: 'pause-resign', title: 'Resign', color: '#ff3333',
        ghost: !canResign, isReadOnly: !canResign,
        onClick: () => {
          if (!canResign) return;
          self.openConfirmModal?.({
            message: 'Resign Match?',
            borderColor: '#ff3333',
            onConfirm: () => {
              const idx = self.getResignablePlayerIndex();
              if (idx >= 0) self.resignPlayerByIndex(idx);
            }
          });
        }
      }
    ]);
  };

  Proto.handleSidebarMenu = function() {
    if (this._sidebarMode === 'room') { global.RoomStatCanvas?.onLeavePressed?.(); return; }
    if (global.NyxPlayerList?.isOpen?.()) { global.NyxPlayerList.close?.(); return; }
    if (global.NyxEndMatch?.isStatOpen?.() || global.NyxEndMatch?.isPopupOpen?.() || global.NyxEndMatch?.isEndingMatch) return;
    if (this.active) {
      if (this._hubConfirmOpen || this._confirmModal || this._textPopup) return;
      if (this.mode === 'pause') this.closeSetupMenu();
      else if (this.mode === 'setup' && this.getCurrentPageTitle() !== 'Local Players') this.toggleSetupPause?.('nyx-l-menu');
    } else if (global.NyxState?.matchStarted) {
      this.openInGamePause();
    }
  };

  Proto.getResignablePlayerIndex = function() {
    const nyx = global.NyxState;
    if (!nyx?.matchStarted || nyx.gameOver || !Array.isArray(nyx.players)) return -1;
    const net = global.NetworkP2PManager;
    const isAlive = (i) => !!(nyx.players[i] && !nyx.players[i].eliminated);
    if (net?.isConnected?.()) {
      const def = net.getDefaultPausedPlayerIndex?.() ?? -1;
      if (def >= 0 && isAlive(def) && net.isSeatLocal?.(def)) return def;
      return nyx.players.findIndex((p, i) => p && !p.eliminated && p.type !== 'npc' && net.isSeatLocal?.(i));
    }
    const cur = nyx.activePlayerIndex || 0;
    if (isAlive(cur) && nyx.players[cur].type !== 'npc') return cur;
    const firstHuman = nyx.players.findIndex(p => p && !p.eliminated && p.type !== 'npc');
    return firstHuman >= 0 ? firstHuman : (isAlive(cur) ? cur : -1);
  };

  Proto.resignPlayerByIndex = function(playerIdx, opts = {}) {
    const nyx = global.NyxState;
    if (!nyx?.matchStarted || nyx.gameOver || !Array.isArray(nyx.players)) return;
    const idx = Math.max(0, Math.min(nyx.players.length - 1, playerIdx | 0));
    const player = nyx.players[idx];
    if (!player || player.eliminated) return;

    const net = global.NetworkP2PManager;
    const isOnlineLocal = !opts.fromRemote && !!net?.isConnected?.();
    const wasActive = (idx === nyx.activePlayerIndex);

    if (isOnlineLocal && wasActive) {
      global.NetTurnLog?.beginTurnCapture?.('nyx_nox_nott');
    }

    // Eliminate player while leaving their placed crystals untouched on the board (no tombstones)
    player.eliminated = true;
    if (wasActive) {
      global.NyxRenderer?.cancelStagedPlacement?.();
      global.NyxNPC?.cancelScheduledTurn?.();
    }

    const alive = nyx.players.filter(p => p && !p.eliminated);
    if (alive.length <= 1) {
      nyx.gameOver = true;
      nyx.winner = alive.length === 1
        ? { playerId: alive[0].id, reason: 'resign', lineKeys: [], lines: [], capturedKeys: [] }
        : { playerId: null, reason: 'draw', lineKeys: [], lines: [], capturedKeys: [] };
      this.saveActiveNyxMatch?.();
      if (isOnlineLocal) {
        if (wasActive) {
          global.NetTurnLog?.finalizeTurnCapture?.('nyx_nox_nott', nyx.activePlayerIndex, nyx.turnNumber);
          net.onTurnAdvancementComplete?.();
        } else {
          net._emit?.('PLAYER_FORFEIT', { gameId: 'nyx_nox_nott', seatIndex: idx });
          net.syncFullState?.('TURN_END');
        }
      }
      if (!opts.fromRemote && this.active && this.mode === 'pause') this.closeSetupMenu();
      global.AudioSynth?.playGameOver?.();
      this.syncAll?.();
      global.NyxEndMatch?.scheduleVictoryPopup?.();
      return;
    }

    if (wasActive) {
      nyx.advanceTurn();
      if (isOnlineLocal) {
        global.NetTurnLog?.finalizeTurnCapture?.('nyx_nox_nott', nyx.activePlayerIndex, nyx.turnNumber);
        net.onTurnAdvancementComplete?.();
      }
    } else {
      this.saveActiveNyxMatch?.();
      if (isOnlineLocal) {
        net._emit?.('PLAYER_FORFEIT', { gameId: 'nyx_nox_nott', seatIndex: idx });
        net.syncFullState?.('TURN');
      }
    }
    if (!opts.fromRemote && this.active && this.mode === 'pause') this.closeSetupMenu();
    global.AudioSynth?.playCancel?.();
    this.syncAll?.();
    global.NyxNPC?.scheduleIfNeeded?.();
  };

  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_Menu_Pages', global.NyxMenuAndHUD);
})(typeof window !== 'undefined' ? window : this);
