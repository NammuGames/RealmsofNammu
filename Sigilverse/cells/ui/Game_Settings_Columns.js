/**
 * @fileoverview Sigilverse/cells/ui/Game_Settings_Columns.js - Shared Preset List Engine & Match Launcher
 * @description Provides preset tag/sort utilities, Preset Draft confirmation, the unified
 *   _renderEditableListColumn engine (Copy/Delete/Pending-Deletion) shared by both Preset and
 *   String/Strain lists, and new-match launch execution.
 */

(function(global) {
  'use strict';

  const Proto = global.GameSettingsCanvasClass
    ? global.GameSettingsCanvasClass.prototype
    : (global.GameSettingsCanvas ? Object.getPrototypeOf(global.GameSettingsCanvas) : null);
  if (!Proto) return;

  // ── 1. PRESET TAG & DRAFT ENGINE ─────────────────────────────────────────
  Proto.getNextUniqueTag = function(list) {
    if (!Array.isArray(list) || list.length === 0) return '001';
    const used = new Set();
    list.forEach((p, idx) => {
      const n = parseInt(p.tagNumber != null ? p.tagNumber : (idx + 1), 10);
      if (!isNaN(n)) used.add(n);
    });
    let next = 1;
    while (used.has(next)) next++;
    return String(next).padStart(3, '0');
  };

  Proto.sortPresetList = function(list, targetItem) {
    if (!Array.isArray(list)) return 0;
    list.forEach((p, idx) => { if (!p.tagNumber) p.tagNumber = String(idx + 1).padStart(3, '0'); });
    list.sort((a, b) => (parseInt(a.tagNumber, 10) || 0) - (parseInt(b.tagNumber, 10) || 0));
    return targetItem ? Math.max(0, list.indexOf(targetItem)) : 0;
  };

  Proto.pushPresetColumn = function(title, categoryLabel, list, index, onSelect, renderFn) {
    if (!Array.isArray(list) || !list[index]) return;
    const targetItem = list[index];
    this.pushColumn(title, renderFn, {
      presetDraft: { categoryLabel, list, index, targetItem, draftItem: JSON.parse(JSON.stringify(targetItem)), onSelect }
    });
    global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
  };

  Proto.getCurrentDraft = function() {
    return this.history?.length ? (this.history[this.history.length - 1]?.presetDraft || null) : null;
  };
  Proto.isPresetColumnOpen = function() { return !!(this.active && this.getCurrentDraft()); };

  Proto.confirmPresetEdit = function() {
    const draft = this.getCurrentDraft();
    if (!draft) return;
    if (this.isMatchReadOnly?.()) {
      delete this.history[this.history.length - 1].presetDraft;
      this.popColumn();
      return;
    }
    Object.assign(draft.targetItem, draft.draftItem);
    const newIdx = this.sortPresetList(draft.list, draft.targetItem);
    if (typeof draft.onSelect === 'function') {
      draft.onSelect(newIdx);
      global.GameState?.showToast?.(`✦ Equipped ${draft.categoryLabel}: "${draft.targetItem.name}"`);
    } else {
      global.GameState?.showToast?.(`✦ Saved ${draft.categoryLabel}: "${draft.targetItem.name}"`);
    }
    delete this.history[this.history.length - 1].presetDraft;
    this.popColumn();
  };

  // ── 2. UNIFIED EDITABLE LIST COLUMN (Presets, Strings, Strains) ──────────
  Proto._renderEditableListColumn = function(opts) {
    const self = this;
    const { title, categoryLabel, list, readOnly: ro, idPrefix, toggleSuffix, protectDefaults } = opts;
    let activeIdx = opts.activeIdx || 0;
    if (Array.isArray(list)) {
      const anchor = list[activeIdx];
      self.sortPresetList(list);
      if (anchor) activeIdx = Math.max(0, list.indexOf(anchor));
    }

    const isDeleteMode = !ro && !!self.isPresetDeleteMode && (self._presetDeleteCategory === categoryLabel);
    const isCopyMode = !ro && !isDeleteMode && !!self.isPresetCopyMode && (self._presetCopyCategory === categoryLabel);
    const pendingDel = self._pendingDeleteIds || (self._pendingDeleteIds = new Set());
    const keyOf = (it, i) => it?.id || `${categoryLabel}_${i}`;
    const visibleEntries = (list || []).map((item, idx) => ({ item, idx, key: keyOf(item, idx) })).filter(e => !pendingDel.has(e.key));

    const items = visibleEntries.map(({ item, idx, key }) => {
      const isDef = !!(protectDefaults && item.isDefault);
      const isChosen = !ro && !!opts.isChosenFn?.(item, idx, activeIdx);
      const tag = `${categoryLabel} ${item.tagNumber || String(idx + 1).padStart(3, '0')}`;
      let itemColor = ro ? '#953ffd' : opts.baseColorFn(item);
      let isDouble = false;
      if (ro) { itemColor = '#953ffd'; }
      else if (isDeleteMode) { itemColor = isDef ? '#64748b' : '#ff3333'; }
      else if (isCopyMode) { itemColor = '#fff700'; }
      else if (isChosen) { itemColor = opts.chosenColor || '#ff8800'; isDouble = true; }

      return {
        type: 'preset_name', id: `${idPrefix}-${idx}`, title: item.name, categoryIndexText: tag,
        color: itemColor, isDoubleBorder: isDouble, isLockedPurple: ro,
        onClick: () => {
          if (ro) { opts.onOpenItem?.(item, idx); return; }
          if (isDeleteMode) {
            if (isDef) { global.GameState?.showToast?.('⚠️ Default presets cannot be deleted!'); return; }
            if (visibleEntries.length <= 1) { global.GameState?.showToast?.(`⚠️ Cannot delete the only remaining ${categoryLabel}!`); return; }
            pendingDel.add(key);
            self._pendingDeleteCommit = (ids) => {
              const activeItem = list[activeIdx];
              let count = 0;
              for (let k = list.length - 1; k >= 0; k--) {
                if (ids.has(keyOf(list[k], k)) && !(protectDefaults && list[k]?.isDefault) && list.length > 1) {
                  list.splice(k, 1);
                  count++;
                }
              }
              const foundIdx = activeItem ? list.indexOf(activeItem) : -1;
              const nextIdx = foundIdx >= 0 ? foundIdx : Math.max(0, Math.min(list.length - 1, activeIdx));
              opts.onAfterDelete?.(nextIdx);
              if (count > 0) global.GameState?.showToast?.(`✦ Deleted ${count} ${categoryLabel}${count > 1 ? 's' : ''}`);
            };
            global.GameState?.showToast?.(`⏳ Staged "${item.name}" for deletion — press Confirm to finalize or Return to cancel`);
            self.buildScene();
            return;
          }
          if (isCopyMode) {
            const nextTag = self.getNextUniqueTag(list);
            const newItem = JSON.parse(JSON.stringify(item));
            newItem.id = `${categoryLabel.toLowerCase().slice(0, 3)}_${Date.now()}`;
            newItem.name = self.formatCopyName ? self.formatCopyName(item.name) : `${item.name} (Copy)`;
            newItem.tagNumber = nextTag;
            if (protectDefaults) newItem.isDefault = false;
            opts.prepareCopy?.(newItem);
            global.GameSettingsRenamePopup?.open?.(newItem, categoryLabel, parseInt(nextTag, 10) || (list.length + 1), () => {
              self.isPresetCopyMode = false; self._presetCopyCategory = null;
              list.push(newItem);
              const newIdx = self.sortPresetList(list, newItem);
              global.GameState?.showToast?.(`✦ Copied ${categoryLabel}: "${newItem.name}"`);
              opts.onAfterCopy?.(newItem, newIdx);
            }, list, { isAddNew: true, originNode: `pod-preset-${idPrefix}-${idx}` });
            return;
          }
          self.isPresetDeleteMode = false; self._presetDeleteCategory = null;
          self.isPresetCopyMode = false; self._presetCopyCategory = null;
          opts.onOpenItem?.(item, idx);
        }
      };
    });

    items.push(
      {
        type: 'base', id: `preset-copy-${toggleSuffix}`, title: isCopyMode ? '✖ Cancel Copy' : 'Copy',
        color: ro ? '#953ffd' : '#fff700', ghost: ro, isReadOnly: ro,
        onClick: () => {
          if (ro) return;
          self.isPresetDeleteMode = false; self._presetDeleteCategory = null;
          self.isPresetCopyMode = !isCopyMode;
          self._presetCopyCategory = isCopyMode ? null : categoryLabel;
          self.buildScene();
        }
      },
      {
        type: 'base', id: `preset-delete-${toggleSuffix}`, title: isDeleteMode ? '✖ Cancel Delete' : 'Delete',
        color: ro ? '#953ffd' : '#ff3333', ghost: ro, isReadOnly: ro,
        onClick: () => {
          if (ro) return;
          self.isPresetCopyMode = false; self._presetCopyCategory = null;
          self.isPresetDeleteMode = !isDeleteMode;
          self._presetDeleteCategory = isDeleteMode ? null : categoryLabel;
          self.buildScene();
        }
      }
    );

    this.renderColumn(title, true, items);
  };

  Proto.renderPresetColumn = function(categoryLabel, list, activeIdx, onSelect, onOpen, forceReadOnly = false) {
    const self = this, ro = !!(forceReadOnly || this.isMatchReadOnly?.());
    const isExclusive = (categoryLabel === 'Match' || categoryLabel === 'Luck' || categoryLabel === 'Blight');
    const isVec = (categoryLabel === 'String' || categoryLabel === 'Strain');

    this._renderEditableListColumn({
      title: `${categoryLabel} Presets`,
      categoryLabel,
      list,
      activeIdx,
      readOnly: ro,
      idPrefix: 'preset-opt',
      toggleSuffix: categoryLabel.toLowerCase(),
      protectDefaults: false,
      isChosenFn: (_it, idx, curActive) => isExclusive && idx === curActive,
      baseColorFn: () => (isVec ? '#3d6eff' : '#c084fc'),
      chosenColor: isVec ? '#3d6eff' : '#ff8800',
      prepareCopy: (newItem) => {
        if (isVec && newItem.spawnCount === undefined) newItem.spawnCount = 1;
        if (newItem.activePlayfieldIndex !== undefined) newItem.activePlayfieldIndex = 0;
        if (newItem.activeMaterialIndex !== undefined) newItem.activeMaterialIndex = 0;
      },
      onAfterDelete: (nextIdx) => { if (typeof onSelect === 'function') onSelect(nextIdx); },
      onAfterCopy: (_newItem, newIdx) => {
        if (typeof onOpen !== 'function' && typeof onSelect === 'function') onSelect(newIdx);
        self.buildScene();
        if (typeof onOpen === 'function') onOpen(newIdx);
      },
      onOpenItem: (item, idx) => {
        if (typeof onOpen === 'function') onOpen(idx);
        else {
          if (typeof onSelect === 'function') onSelect(idx);
          global.GameState?.showToast?.(`✦ Selected: ${item.name}`);
          self.popColumn();
        }
      }
    });
  };

  // ── 3. MATCH LAUNCH EXECUTION ────────────────────────────────────────────
  Proto.launchMatch = function() {
    if (this.isAnimating?.()) return;
    if (typeof this.launchMatchWithNamingGate === 'function') return this.launchMatchWithNamingGate();
    return this._executeNewMatchLaunch(String(this.config.pendingMatchName || '').trim() || 'Match', null);
  };

  Proto._executeNewMatchLaunch = function(resolvedMatchName, armedDraft = null) {
    const net = global.NetworkP2PManager, mc = global.MemoryCardManager;
    if (net?.role === 'guest' && net?.isConnected?.()) {
      global.GameState?.showToast?.('⏳ Waiting for Host to start the match...');
      return;
    }

    const list = this.config.presets;
    const activeIdx = Math.max(0, Math.min((list?.length || 1) - 1, this.config.activePresetIndex || 0));
    const curPreset = (armedDraft && (this.armedDraftPreset || armedDraft.presetSnapshot)) || (list && list[activeIdx]) || list?.[0] || {};
    const m = curPreset.match || (this.config.matchPresets ? (this.config.matchPresets[this.config.activeMatchPresetIndex] || this.config.matchPresets[0]) : {});
    const l = curPreset.luck || (this.config.luckPresets ? (this.config.luckPresets[this.config.activeLuckPresetIndex] || this.config.luckPresets[0]) : {});
    const b = curPreset.blight || (this.config.blightPresets ? (this.config.blightPresets[this.config.activeBlightPresetIndex] || this.config.blightPresets[0]) : {});

    const seats = ((net?.role === 'host' && net.getRoomSeats) ? net.getRoomSeats() : []).filter(s => s && s.active !== false);
    if (net?.role === 'host' && seats.length > 6) {
      global.AudioSynth?.playCancel?.();
      global.GameState?.showToast?.('⚠️ Max 6 players allowed! Reduce local player count in Players.');
      return;
    }

    const isOnline = !!(net?.isConnected?.() || this.config.lobbyMode === 'Online' || (armedDraft?.isLobbyPlaceholder && armedDraft.matchType === 'Host'));
    const totalPlayers = (net?.role === 'host' && seats.length > 0) ? seats.length : (armedDraft?.playerCount || this.config.playerCount);
    const roomCode = isOnline ? (armedDraft?.roomCode || net?.roomCode || (this.getPendingRoomCode ? this.getPendingRoomCode() : (mc?.generateUniqueRoomCode?.() || '4K9P'))) : '';
    const matchName = String(resolvedMatchName || '').trim();
    const matchType = isOnline ? 'Host' : 'Local', roleBadge = isOnline ? 'Host' : 'Player', lobbyMode = isOnline ? 'Online' : 'Local';

    const matchConfig = {
      playerCount: totalPlayers, presetName: curPreset.name || 'Meditate',
      matchName, roomCode, roleBadge, lobbyMode,
      boardRadius: m.boardRadius ?? 6,
      materialComposition: m.materialComposition || 'Even',
      luckComposition: m.luckComposition || 'Ether',
      startingSpells: Number(m.startingSpells ?? 0),
      rounds: m.isEndless ? '∞' : (m.rounds ?? 144),
      isEndless: !!m.isEndless, luckPreset: l, blightPreset: b
    };

    const promoteDraftId = armedDraft?.id || null;
    const nextMatchId = promoteDraftId || `sigilverse_${Date.now()}`;
    mc?.setActiveMatchId?.(nextMatchId, 'sigilverse');
    this.config.pendingRoomCode = null;
    this.config.pendingMatchName = null;
    this._namesLockedInMatch = true;
    this.clearArmedDraft?.();
    this.selectedSavedMatchId = nextMatchId;
    mc?.setSelectedMatchId?.(nextMatchId, 'sigilverse');
    this.isMatchActive = true;

    this.close(async () => {
      if (isOnline && net) {
        net.matchName = matchName;
        if (armedDraft?.isLobbyPlaceholder && (net.role !== 'host' || String(net.roomCode || '').toUpperCase() !== String(roomCode || '').toUpperCase())) {
          try { await net.openSavedOnlineRoom?.(armedDraft, { gameId: 'sigilverse', openCanvas: false, autoSyncOnConnect: false }); } catch {}
        } else if (net.role !== 'host') {
          try { await net.hostRoom(roomCode, { matchName, localPlayerCount: this.config.playerCount }); } catch {}
        } else {
          net._broadcastRoster?.();
        }
      }
      if (global.GameState) {
        Object.assign(global.GameState, { matchName, matchType, roomCode, roleBadge, lobbyMode });
        global.GameState.setMatchConfig?.(matchConfig);
      }
      setTimeout(() => {
        if (global.GameState?.matchStarted) {
          if (promoteDraftId && mc?.promoteDraftToStarted) mc.promoteDraftToStarted(promoteDraftId, { matchName, matchType, roomCode, roleBadge, lobbyMode });
          else mc?.saveActivePuzzleMatch?.(mc.activeMatchId, { matchName, matchType, roomCode, roleBadge, lobbyMode });
        }
      }, 1700);
      global.GameState?.showToast?.(`✦ ${matchName} • ${totalPlayers} Player(s) • Radius-${m.boardRadius ?? 6}`);
    });
  };
})(window);
