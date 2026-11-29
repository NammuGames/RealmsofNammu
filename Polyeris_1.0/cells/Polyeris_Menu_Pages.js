/**
 * @fileoverview Polyeris_1.0/cells/Polyeris_Menu_Pages.js - Puzzle/Nyx-Mirrored Root, Presets, Memory Card & Pause
 * @description Attaches the Puzzle/Nyx-standard menu pages onto PolyerisMenuAndHUDClass.prototype:
 *   1. Root "Game Menu" (4 pods: Begin Match, Level/Presets, Lobby, Memory Card)
 *   2. "Presets" list (Preset ### tags + Copy/Delete toggles) -> direct "Preset Settings" (8 Polyeris rule toggles)
 *   3. "Memory Card" (Status, Save, Load)
 *   4. "Game Paused" (Info banner, Resume, Pass/Receive Host, Leave Match, Quit Match)
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const Proto = global.PolyerisMenuAndHUDClass?.prototype;
  if (!Proto) return;

  // ── 1. ROOT COLUMN ("Game Menu") ──────────────────────────────────────────
  Proto.renderRootColumn = function() {
    const self = this;
    const st = global.PolyerisState;
    const mc = global.MemoryCardManager;
    const net = global.NetworkP2PManager;
    if (!st) return;

    const curPreset = st.getActivePreset();
    const armedSave = this.getArmedSavedMatch ? this.getArmedSavedMatch() : null;
    const isStartedSave = !!armedSave;
    const guestCanEnter = !!(net?.role === 'guest' && net?.isHostOnline?.() && (net.pendingMatchStartSnap || (armedSave?.matchType === 'Guest' && net.matchStarted)));
    const isGuestWaiting = !guestCanEnter && !isStartedSave && !!(net?.role === 'guest' && net?.isConnected?.());
    const ro = !!(isStartedSave || isGuestWaiting);
    const hasDupes = !isStartedSave && !!st.hasDuplicateActiveColors?.();
    const armedCard = armedSave || (this._armedMatchId ? mc?.getSaveById?.(this._armedMatchId, 'polyeris') : null);
    const pendingName = String(st.config?.pendingMatchName || (net?.isConnected?.() ? net.matchName : '') || '').trim();
    const levelTitle = isStartedSave ? (armedSave.presetName || curPreset.name || 'Max Rules') : (isGuestWaiting && st._remotePresetName ? st._remotePresetName : (curPreset.name || 'Max Rules'));
    const lobbyLeft = armedCard ? (armedCard.matchName || armedCard.name || 'Players & Matches') : (pendingName || 'Players & Matches');
    const mcStatus = mc?.getSavedStatusLabel ? mc.getSavedStatusLabel('polyeris') : 'Saved';

    this.renderColumn('Game Menu', [
      guestCanEnter
        ? { type: 'base', id: 'begin-match', title: 'Enter Match', color: '#10f000', onClick: () => self.startNewMatch() }
        : (isGuestWaiting
            ? { type: 'base', id: 'begin-waiting', title: 'Waiting for Host', color: '#10f000', isReadOnly: true }
            : {
                type: 'base', id: 'begin-match',
                title: (isStartedSave || (st.gameStarted && !st.gameOver)) ? 'Enter Match' : 'Begin Match',
                color: hasDupes ? '#ff9214' : '#10f000',
                ghost: hasDupes,
                onClick: () => {
                  if (hasDupes) { global.AudioSynth?.playCancel?.(); return; }
                  if (st.gameStarted && !st.gameOver) self.closeSetupMenu();
                  else self.startNewMatch();
                }
              }),
      {
        type: 'preset_name', id: 'menu-level',
        title: levelTitle,
        categoryIndexText: 'Level',
        color: ro ? '#953ffd' : '#10f000',
        isLockedPurple: ro,
        onClick: () => {
          if (ro) {
            const roPreset = self.buildReadOnlyPresetFromSave && armedSave ? self.buildReadOnlyPresetFromSave(armedSave) : curPreset;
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
          if (isGuestWaiting) global.RoomStatCanvas?.open?.({ origin: 'polyeris-pod-menu-lobby' });
          else self.pushColumn('Lobby', () => self.renderLobbyColumn());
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
    const st = global.PolyerisState;
    if (!st) return;

    st.sortPresets();
    const list = st.presets || [];
    const activeIdx = Math.max(0, Math.min(list.length - 1, st.activePresetIndex || 0));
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
            st.deletePresetById(preset.id);
            global.MemoryCardManager?._syncPolyerisPresets?.(false);
            global.AudioSynth?.playClick?.();
            if (st.presets.every(p => p.isDefault)) self._presetDeleteMode = false;
            self.buildScene();
            return;
          }
          if (isCopy) {
            self.openTextPopup({
              title: 'Copy Preset Name',
              initialValue: `${preset.name} (Copy)`,
              onConfirm: (entered) => {
                self._presetCopyMode = false;
                const created = st.clonePreset(preset, entered);
                global.MemoryCardManager?._syncPolyerisPresets?.(false);
                self.buildScene();
                const newIdx = st.presets.indexOf(created);
                self.activePresetDraft = {
                  targetPreset: created,
                  index: newIdx,
                  draftItem: JSON.parse(JSON.stringify(created)),
                  originalSnapshot: JSON.stringify(created),
                  isDefault: false,
                  previousActivePresetId: created.id,
                  previousActiveIndex: newIdx
                };
                self.pushColumn('Preset Settings', () => self.renderPresetSettingsColumn(created, false));
              }
            });
            return;
          }
          self._presetCopyMode = false;
          self._presetDeleteMode = false;
          self.activePresetDraft = {
            targetPreset: preset,
            index: idx,
            draftItem: JSON.parse(JSON.stringify(preset)),
            originalSnapshot: JSON.stringify(preset),
            isDefault: !!preset.isDefault,
            previousActivePresetId: st.activePresetId,
            previousActiveIndex: st.activePresetIndex
          };
          self.pushColumn('Preset Settings', () => self.renderPresetSettingsColumn(preset, false));
        }
      };
    });

    items.push({
      type: 'base', id: 'preset-copy-toggle',
      title: isCopy ? '✖ Cancel Copy' : 'Copy',
      color: '#fff700',
      onClick: () => { self._presetDeleteMode = false; self._presetCopyMode = !isCopy; self.buildScene(); }
    });
    items.push({
      type: 'base', id: 'preset-delete-toggle',
      title: isDelete ? '✖ Cancel Delete' : 'Delete',
      color: '#ff3333',
      onClick: () => { self._presetCopyMode = false; self._presetDeleteMode = !isDelete; self.buildScene(); }
    });

    this.renderColumn('Presets', items);
  };

  // ── 3. DIRECT PRESET SETTINGS COLUMN (8 Polyeris Rule Toggles) ────────────
  Proto._syncArmedPolyerisMatchDraftPreset = function(preset) {
    const mc = global.MemoryCardManager;
    if (!this._armedMatchId || !preset || !mc?.getSaveById || !mc?.updateDraft) return;
    const m = mc.getSaveById(this._armedMatchId, 'polyeris');
    if (!m || m.matchType !== 'Draft') return;
    mc.updateDraft(m.id, {
      presetId: preset.id,
      presetName: preset.name || 'Max Rules',
      settings: Object.assign({}, preset.settings)
    }, 'polyeris');
  };

  Proto.confirmPresetSettingsDraft = function() {
    const st = global.PolyerisState;
    const mc = global.MemoryCardManager;
    const draft = this.activePresetDraft;
    if (!st || !draft || this.isMatchReadOnly?.()) {
      this.activePresetDraft = null;
      this.popColumn({ confirmed: true });
      return;
    }

    const isModified = JSON.stringify(draft.draftItem) !== draft.originalSnapshot;
    const finishCommit = (finalPreset, isNewOrModified) => {
      st.applyPresetToState(finalPreset);
      mc?._syncPolyerisPresets?.(!isNewOrModified);
      this._syncArmedPolyerisMatchDraftPreset(finalPreset);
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
          const copy = st.clonePreset(draft.draftItem, entered);
          finishCommit(copy, true);
        }
      });
      return;
    }
    Object.assign(draft.targetPreset, JSON.parse(JSON.stringify(draft.draftItem)));
    st.sortPresets?.();
    finishCommit(draft.targetPreset, true);
  };

  Proto.renderPresetSettingsColumn = function(preset, forceReadOnly = false) {
    const self = this;
    const st = global.PolyerisState;
    if (!st) return;

    const ro = !!(forceReadOnly || this.isMatchReadOnly?.());
    const draft = !ro ? this.activePresetDraft : null;
    const p = draft?.draftItem || preset || st.getActivePreset();
    const isDef = !!p.isDefault;
    const s = p.settings || st.settings;

    const flipRule = (key, altVal = undefined) => {
      if (ro) return;
      const next = altVal !== undefined ? altVal : !s[key];
      s[key] = next;
      if (!draft) {
        st.settings[key] = next;
        if (!isDef) global.MemoryCardManager?._syncPolyerisPresets?.(false);
      }
      self.buildScene();
    };

    const mkToggle = (id, title, val, valLabel, onToggle) => ({
      type: 'preset_name', id,
      title,
      categoryIndexText: valLabel || (val ? 'ON' : 'OFF'),
      color: ro ? '#953ffd' : (val ? '#10f000' : '#64748b'),
      rightBorderColor: ro ? '#953ffd' : (val ? '#10f000' : '#94a3b8'),
      isReadOnly: ro,
      onClick: onToggle
    });

    this.renderColumn('Preset Settings', [
      {
        type: 'base', id: 'preset-name-btn',
        title: p.name || 'Max Rules',
        color: ro ? '#953ffd' : '#fff700',
        underline: true, isReadOnly: ro,
        onClick: () => {
          if (ro) return;
          if (isDef) {
            self.openTextPopup({
              title: 'Copy Default Preset',
              initialValue: `${p.name} (Copy)`,
              onConfirm: (entered) => {
                const copy = st.clonePreset(p, entered);
                global.MemoryCardManager?._syncPolyerisPresets?.(false);
                self._syncArmedPolyerisMatchDraftPreset(copy);
                self.activePresetDraft = null;
                self.popColumn({ skipAnimation: true, silent: true, confirmed: true });
                const newIdx = st.presets.indexOf(copy);
                self.activePresetDraft = {
                  targetPreset: copy,
                  index: newIdx,
                  draftItem: JSON.parse(JSON.stringify(copy)),
                  originalSnapshot: JSON.stringify(copy),
                  isDefault: false,
                  previousActivePresetId: copy.id,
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
                if (!draft) global.MemoryCardManager?._syncPolyerisPresets?.(false);
                self.buildScene();
              }
            });
          }
        }
      },
      mkToggle('set-enpassant',  'En Passant',             s.enPassant,            null, () => flipRule('enPassant')),
      mkToggle('set-recruiting', 'Recruiting',             s.recruiting,           null, () => flipRule('recruiting')),
      mkToggle('set-fwd-diag',   'Fwd/Back Diagonals',     s.forwardLongDiagonals, null, () => flipRule('forwardLongDiagonals')),
      mkToggle('set-fairy',      'Fairy Pieces',           s.fairyPieces,          null, () => flipRule('fairyPieces')),
      mkToggle('set-promo-mode', 'Promotion Steps',        s.promotionMode === 'polyeris', null,
        () => flipRule('promotionMode', s.promotionMode === 'polyeris' ? 'normal' : 'polyeris')),
      mkToggle('set-q-king',     'Queen Succession',       s.queenSuccession,      null, () => flipRule('queenSuccession')),
      mkToggle('set-king-mig',   'King Migration',         s.kingMigration,        null, () => flipRule('kingMigration')),
      mkToggle('set-tomb',       'Tomb Stoning',           s.tombStoning,          null, () => flipRule('tombStoning'))
    ]);
  };

  // ── 4. MEMORY CARD COLUMN ("Memory Card") ─────────────────────────────────
  Proto.renderMemoryCardColumn = function() {
    const self = this;
    const mc = global.MemoryCardManager;
    const isSaved = mc?.isSaved ? mc.isSaved('polyeris') : true;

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
          mc.downloadMemoryCard('polyeris');
          self.buildScene();
        }
      },
      {
        type: 'base', id: 'mc-load-btn', title: 'Load', color: '#3d6eff',
        onClick: () => {
          if (!mc?.promptImport) { global.AudioSynth?.playCancel?.(); return; }
          mc.promptImport('polyeris').then(() => self.buildScene());
        }
      }
    ]);
  };

  // ── 5. IN-GAME PAUSE MENU ("Game Paused") ─────────────────────────────────
  Proto.buildPauseScene = function() {
    const self = this;
    const st = global.PolyerisState || {};
    const net = global.NetworkP2PManager;
    const active = st.getCurrentPlayer?.();
    const isHost = net?.role === 'host';
    const isGuest = net?.role === 'guest';
    const infoTitle = `${isHost ? 'Host • ' : ''}${active?.name || 'P1'} • Turn ${st.turnNumber || 1} • Pts ${active?.points || 0}`;

    let hostItem;
    if (isHost) {
      const hasPeers = (net.connections?.size || 0) > 0;
      hostItem = {
        type: 'base', id: 'pause-pass-host', title: 'Pass Host', color: '#3d6eff', ghost: !hasPeers,
        onClick: () => { if (hasPeers) { net.offerHostToNextPeer?.(); global.AudioSynth?.playClick?.(); self.buildScene(); } }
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

    this.renderColumn('Game Paused', [
      { type: 'base', id: 'pause-info', title: infoTitle, color: '#38bdf8', isReadOnly: true },
      { type: 'base', id: 'pause-resume', title: '▶ Resume Game', color: '#00ff88', isDoubleBorder: true, onClick: () => self.closeSetupMenu() },
      hostItem,
      {
        type: 'base', id: 'pause-leave', title: 'Leave Match', color: '#ff9214',
        onClick: () => {
          const saved = self.saveActivePolyerisMatch?.();
          const mc = global.MemoryCardManager;
          const keepId = saved?.id || mc?.getActiveMatchId?.('polyeris') || self._armedMatchId || null;
          mc?.setActiveMatchId?.(null, 'polyeris');
          self._armedMatchId = keepId;
          mc?.setSelectedMatchId?.(keepId, 'polyeris');
          if (st.config) st.config.pendingMatchName = saved?.matchName || saved?.name || '';
          if (net && net.role !== 'offline') {
            if (net.role === 'host') net.closeRoomAndSave?.();
            else net.leaveRoom?.();
          }
          global.PolyerisNPC?.cancel?.();
          global.PolyerisRenderer?.clearSelection?.();
          self.closeSetupMenu();
          const finishLeave = () => {
            st.clearToMenu?.();
            self.openSetupMenu();
          };
          if (global.PolyerisRenderer?.startMatchEndAnim) {
            global.PolyerisRenderer.startMatchEndAnim(finishLeave, { useGSF: true });
          } else {
            finishLeave();
          }
        }
      },
      {
        type: 'base', id: 'pause-quit', title: 'Quit Match', color: '#ff3333',
        onClick: () => {
          global.MemoryCardManager?.setActiveMatchId?.(null, 'polyeris');
          global.MemoryCardManager?.setSelectedMatchId?.(null, 'polyeris');
          self._armedMatchId = null;
          if (st.config) st.config.pendingMatchName = '';
          if (net && net.role !== 'offline') net.leaveRoom?.();
          global.PolyerisNPC?.cancel?.();
          global.PolyerisRenderer?.clearSelection?.();
          self.closeSetupMenu();
          const finishQuit = () => {
            st.clearToMenu?.();
            self.openSetupMenu();
          };
          if (global.PolyerisRenderer?.startMatchEndAnim) {
            global.PolyerisRenderer.startMatchEndAnim(finishQuit, { useGSF: false });
          } else {
            finishQuit();
          }
        }
      }
    ]);
  };

  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Menu_Pages', global.PolyerisMenuAndHUD);
})(typeof window !== 'undefined' ? window : this);
