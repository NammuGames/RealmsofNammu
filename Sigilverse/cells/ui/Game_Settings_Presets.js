/**
 * @fileoverview Sigilverse/cells/ui/Game_Settings_Presets.js - Declarative Settings, Match & Vector Pages + Sub-Pod Tuning
 * @description Attaches Root column, Fused Preset list, Preset Settings, Match Settings,
 *   Luck/Blight Dual-Vector & Parameter columns (driven by compact row blueprint helpers),
 *   and DEFAULT_SUB_POD_CONFIG live-tuning onto GameSettingsCanvasClass.prototype.
 */

(function(global) {
  'use strict';

  const Proto = global.GameSettingsCanvasClass
    ? global.GameSettingsCanvasClass.prototype
    : (global.GameSettingsCanvas ? Object.getPrototypeOf(global.GameSettingsCanvas) : null);
  if (!Proto) return;

  Proto.renderColumn = function(title, canGoBack, items) {
    this.setupListContainer();
    this.listContainer.addChild(this.createHeaderPod(title, canGoBack));
    items.forEach(it => {
      let pod = null;
      if (it.type === 'preview') pod = this.createPreviewPod(it);
      else if (it.type === 'preset_name') pod = this.createPresetNamePod(it);
      else if (it.type === 'half_stepper') pod = this.createHalfStepperPod(it);
      else if (it.type === 'full_stepper') pod = this.createFullStepperPod(it, false);
      else if (it.type === 'full_stepper_double') pod = this.createFullStepperPod(it, true);
      else pod = this.createBaseButtonPod(it);
      if (pod) this.listContainer.addChild(pod);
    });
    this.listTrait.clampScroll?.();
    this.listTrait.layoutChildren();
  };

  // Compact declarative row builders shared by Match Settings & Vector Sub-Columns
  function makeToggleRow(self, ro, id, title, obj, key, optA, optB) {
    return {
      type: 'preset_name', id, title, categoryIndexText: obj[key],
      color: ro ? '#953ffd' : '#10f000', isReadOnly: ro, isLockedPurple: ro,
      onClick: () => { if (ro) return; obj[key] = (obj[key] === optB) ? optA : optB; self.buildScene(); }
    };
  }

  function makeStepperRow(self, ro, spec) {
    const row = {
      type: spec.type || 'full_stepper', id: spec.id, title: spec.title,
      color: ro ? '#953ffd' : '#10f000', isReadOnly: ro,
      valText: spec.valText, isCenterGhost: !!spec.ghost,
      onDelta: (d) => {
        if (ro) return;
        if (spec.unlockKey) spec.obj[spec.unlockKey] = false;
        const cur = spec.obj[spec.key] ?? spec.fallback ?? spec.min;
        spec.obj[spec.key] = Math.max(spec.min, Math.min(spec.max, cur + d));
        self.buildScene();
      }
    };
    if (spec.unlockKey) {
      row.isCenterClickable = !ro;
      row.isLocked = !!spec.obj[spec.unlockKey];
      row.onCenterClick = () => { if (ro) return; spec.obj[spec.unlockKey] = !spec.obj[spec.unlockKey]; self.buildScene(); };
    }
    return row;
  }

  function resolveWorkingPreset(self, preset, ro) {
    return ro
      ? (preset || self.getReadOnlyLevelPreset?.() || self.config.presets?.[0])
      : (self.getActiveWorkingPreset ? self.getActiveWorkingPreset() : (preset || self.config.presets?.[0]));
  }

  // ── 1. ROOT COLUMN ("Game Menu") ─────────────────────────────────────────
  Proto.renderRootColumn = function() {
    const self = this;
    const list = this.config.presets || [];
    const activeIdx = Math.max(0, Math.min(list.length - 1, this.config.activePresetIndex || 0));
    const curPreset = this.getActiveWorkingPreset?.() || list[activeIdx] || list[0] || { name: 'Meditate' };
    const armedDraft = this.getArmedDraft?.() || null;
    const armedSave = this.getArmedSavedMatch?.() || null;
    const isStartedSave = !!(armedSave && armedSave.matchType !== 'Draft');
    const mc = global.MemoryCardManager, net = global.NetworkP2PManager;
    const isGuestWaiting = !isStartedSave && !!(net?.role === 'guest' && net?.isConnected?.());
    const guestCanEnter = !(isStartedSave && armedSave?.matchType === 'Guest' && (!net || net.role !== 'guest' || !net.isHostOnline?.()));

    const levelTitle = isStartedSave
      ? (armedSave.presetName || armedSave.matchConfig?.presetName || curPreset.name)
      : (isGuestWaiting ? (net.hostPresetName || curPreset.name) : (armedDraft ? (this.armedDraftPreset?.name || armedDraft.presetName || curPreset.name) : curPreset.name));
    const armedCard = armedDraft || (isStartedSave ? armedSave : null);
    const pendingMatchName = String(this.config.pendingMatchName || (net?.isConnected?.() ? net.matchName : '') || '').trim();
    const lobbyLeft = armedCard ? (armedCard.matchName || armedCard.name || 'Players & Matches') : (pendingMatchName || 'Players & Matches');
    const mcStatus = mc?.getSavedStatusLabel ? mc.getSavedStatusLabel() : 'Saved';

    this.renderColumn('Sigilverse', false, [
      isGuestWaiting
        ? { type: 'base', id: 'begin-match-waiting', title: 'Waiting for Host', color: '#10f000', isReadOnly: true }
        : { type: 'base', id: 'begin-match', title: isStartedSave ? 'Enter Match' : 'Begin Match', color: '#10f000', ghost: isStartedSave && !guestCanEnter, onClick: () => self.launchMatch() },
      {
        type: 'preset_name', id: 'menu-presets', title: levelTitle, categoryIndexText: 'Level',
        color: (isStartedSave || isGuestWaiting) ? '#953ffd' : '#10f000',
        onClick: () => {
          if (isStartedSave || isGuestWaiting) {
            const roPreset = self.getReadOnlyLevelPreset?.() || curPreset;
            self.pushColumn('Preset Settings', () => self.renderPresetSettingsColumn(roPreset, 0, true));
          } else {
            self.pushColumn('Presets', () => self.renderFusedPresetColumn());
          }
        }
      },
      {
        type: 'preset_name', id: 'single-multiplayer', title: lobbyLeft, categoryIndexText: 'Lobby', color: '#10f000',
        onClick: () => {
          if (isGuestWaiting && global.RoomStatCanvas?.open) {
            global.RoomStatCanvas.open({ origin: 'pod-preset-single-multiplayer' });
            return;
          }
          self.pushColumn('Lobby', () => self.renderMultiplayerColumn());
        }
      },
      {
        type: 'preset_name', id: 'memory-card-btn', title: 'Memory Card', categoryIndexText: mcStatus,
        color: '#10f000', isRightSubDoubleOrange: (mcStatus === 'Unsaved'),
        onClick: () => self.pushColumn('Memory Card', () => self.renderMemoryCardColumn())
      }
    ]);
  };

  Proto.createPresetCopyAndRename = function(sourcePreset, onComplete) {
    const self = this, list = this.config.presets;
    const nextTag = this.getNextUniqueTag(list);
    const copy = JSON.parse(JSON.stringify(sourcePreset));
    copy.id = `preset_${Date.now()}`;
    copy.name = this.formatCopyName ? this.formatCopyName(sourcePreset.name) : `${sourcePreset.name} (Copy)`;
    copy.tagNumber = nextTag;
    copy.isDefault = false;

    global.GameSettingsRenamePopup?.open?.(copy, 'Preset', parseInt(nextTag, 10) || (list.length + 1), () => {
      list.push(copy);
      const newIdx = self.sortPresetList(list, copy);
      self.config.activePresetIndex = newIdx;
      global.GameState?.showToast?.(`✦ Created Custom Preset: "${copy.name}"`);
      if (typeof onComplete === 'function') onComplete(copy, newIdx);
      else self.buildScene();
    }, list, { isAddNew: true, originNode: 'pod-base-fused-preset-name-btn' });
  };

  // ── 2. FUSED PRESET LIST & PRESET SETTINGS ───────────────────────────────
  Proto.renderFusedPresetColumn = function() {
    const self = this, list = this.config.presets || [];
    const activeIdx = Math.max(0, Math.min(list.length - 1, this.config.activePresetIndex || 0));
    const openPresetSettings = (item, idx, prevActiveIdx) => {
      self.activePresetDraft = {
        targetPreset: item, index: idx,
        draftItem: JSON.parse(JSON.stringify(item)),
        originalSnapshot: JSON.stringify(item),
        isDefault: !!item.isDefault, previousActiveIndex: prevActiveIdx
      };
      self.pushColumn('Preset Settings', () => self.renderPresetSettingsColumn(item, idx));
    };

    this._renderEditableListColumn({
      title: 'Presets',
      categoryLabel: 'Preset',
      list,
      activeIdx,
      readOnly: false,
      idPrefix: 'fused-preset-opt',
      toggleSuffix: 'fused',
      protectDefaults: true,
      isChosenFn: (_item, idx, curActive) => idx === curActive,
      baseColorFn: (item) => (item.isDefault ? '#10f000' : '#3d6eff'),
      chosenColor: '#ff9214',
      onAfterDelete: (nextIdx) => { self.config.activePresetIndex = nextIdx; },
      onAfterCopy: (newItem, newIdx) => {
        self.config.activePresetIndex = newIdx;
        self.buildScene();
        openPresetSettings(newItem, newIdx, newIdx);
      },
      onOpenItem: (item, idx) => openPresetSettings(item, idx, self.config.activePresetIndex)
    });
  };

  Proto.renderPresetSettingsColumn = function(preset, idx, forceReadOnly = false) {
    const self = this;
    const ro = !!(forceReadOnly || this.isMatchReadOnly?.());
    const cur = ro ? (this.getReadOnlyLevelPreset?.() || preset || this.config.presets?.[0]) : resolveWorkingPreset(this, preset, false);
    const isDef = !!cur.isDefault;

    this.renderColumn('Preset Settings', true, [
      {
        type: 'base', id: 'fused-preset-name-btn', title: cur.name, color: ro ? '#953ffd' : '#fff700', underline: true, isReadOnly: ro,
        onClick: () => {
          if (ro) return;
          if (isDef) {
            const source = self.activePresetDraft?.draftItem || cur;
            self.createPresetCopyAndRename(source, (newCopy, newIdx) => {
              self.activePresetDraft = null;
              self.popColumn();
              self.pushColumn('Preset Settings', () => self.renderPresetSettingsColumn(newCopy, newIdx), null, null, { skipAnimation: true });
            });
          } else if (global.GameSettingsRenamePopup?.open) {
            const draft = self.activePresetDraft, target = draft?.draftItem || cur;
            global.GameSettingsRenamePopup.open(target, 'Preset', parseInt(target.tagNumber, 10) || 1, () => {
              if (draft?.targetPreset) { draft.targetPreset.name = target.name; draft.targetPreset.tagNumber = target.tagNumber; }
              self.buildScene();
            }, self.config.presets);
          }
        }
      },
      { type: 'base', id: 'fused-match-settings-btn', title: 'Match Settings', color: ro ? '#953ffd' : '#ff3333', onClick: () => self.pushColumn('Match Settings', () => self.renderMatchSettingsColumn(cur, ro)) },
      { type: 'base', id: 'fused-luck-settings-btn', title: 'Luck Settings', color: ro ? '#953ffd' : '#3d6eff', onClick: () => self.pushColumn('Luck Settings', () => self.renderDualVectorColumn('luck', cur, ro)) },
      { type: 'base', id: 'fused-blight-settings-btn', title: 'Blight Settings', color: '#953ffd', onClick: () => self.pushColumn('Blight Settings', () => self.renderDualVectorColumn('blight', cur, ro)) }
    ]);
  };

  // ── 3. MATCH SETTINGS & LUCK/BLIGHT VECTOR COLUMNS ──────────────────────
  Proto.renderMatchSettingsColumn = function(preset, forceReadOnly = false) {
    const ro = !!(forceReadOnly || this.isMatchReadOnly?.());
    const curPreset = resolveWorkingPreset(this, preset, ro);
    const cur = (curPreset.match = curPreset.match || {});
    cur.materialComposition = cur.materialComposition || 'Even';
    cur.luckComposition = cur.luckComposition || 'Ether';
    if (cur.startingSpells == null) cur.startingSpells = 0;
    if (cur.rounds == null) cur.rounds = 144;
    if (cur.boardRadius == null) cur.boardRadius = 6;

    this.renderColumn('Match Settings', true, [
      makeToggleRow(this, ro, 'material-composition', 'Material Composition', cur, 'materialComposition', 'Even', 'Random'),
      makeToggleRow(this, ro, 'luck-composition', 'Luck Composition', cur, 'luckComposition', 'Ether', 'Random'),
      makeStepperRow(this, ro, { type: 'half_stepper', id: 'starting-spells', title: 'Starting Spells', obj: cur, key: 'startingSpells', min: 0, max: 3, fallback: 0, valText: `Pre-Spells: ${cur.startingSpells}` }),
      makeStepperRow(this, ro, { type: 'full_stepper', id: 'rounds', title: 'Rounds', obj: cur, key: 'rounds', min: 12, max: 432, unlockKey: 'isEndless', valText: cur.isEndless ? '∞ Endless ∞' : `${cur.rounds} Rounds` }),
      makeStepperRow(this, ro, { type: 'half_stepper', id: 'board-size', title: 'Board Size', obj: cur, key: 'boardRadius', min: 3, max: 12, valText: `Board Size: ${cur.boardRadius}` })
    ]);
  };

  Proto.renderDualVectorColumn = function(groupKey, preset, forceReadOnly = false) {
    const self = this, ro = !!(forceReadOnly || this.isMatchReadOnly?.());
    const isLuck = groupKey === 'luck', colTheme = ro ? '#953ffd' : '#10f000';
    const itemTypeLabel = isLuck ? 'String' : 'Strain';
    const curPreset = resolveWorkingPreset(this, preset, ro);
    const cur = (curPreset[groupKey] = curPreset[groupKey] || {});
    if (!Array.isArray(cur.playfieldItems)) cur.playfieldItems = [];
    if (!Array.isArray(cur.materialItems)) cur.materialItems = [];

    const makeVecCard = (id, vecType, vecName, listKey, activeKey) => ({
      type: 'preview', id, title: vecName,
      badges: cur[listKey].map(b => `${b.chance}%-${b.turnInterval}R`),
      color: colTheme, isLockedPurple: ro,
      onClick: () => self.pushColumn(`${itemTypeLabel} Presets`, () => {
        self.renderPresetColumn(
          itemTypeLabel, cur[listKey], cur[activeKey] || 0,
          (newIdx) => { if (!ro) cur[activeKey] = newIdx; },
          (clickedIdx) => self.pushPresetColumn(vecName, itemTypeLabel, cur[listKey], clickedIdx, null, () => self.renderVectorSubColumn(groupKey, vecType, curPreset, ro)),
          ro
        );
      })
    });

    this.renderColumn(isLuck ? 'Luck Settings' : 'Blight Settings', true, [
      makeVecCard(`${groupKey}-vec-a`, 'playfield', isLuck ? 'Play Field Luck' : 'Play Field Blight', 'playfieldItems', 'activePlayfieldIndex'),
      makeVecCard(`${groupKey}-vec-b`, 'material', isLuck ? 'Component Luck' : 'Component Blight', 'materialItems', 'activeMaterialIndex')
    ]);
  };

  Proto.renderVectorSubColumn = function(groupKey, vecType, preset, forceReadOnly = false) {
    const self = this, ro = !!(forceReadOnly || this.isMatchReadOnly?.());
    const isLuck = groupKey === 'luck', isPlayfield = vecType === 'playfield';
    const title = isPlayfield ? (isLuck ? 'Play Field Luck' : 'Play Field Blight') : (isLuck ? 'Component Luck' : 'Component Blight');
    const itemTypeLabel = isLuck ? 'String' : 'Strain';

    const curDraft = this.getCurrentDraft?.() || null;
    let item = curDraft?.draftItem || null, itemList = curDraft?.list || null;
    if (!item) {
      const curGroup = resolveWorkingPreset(this, preset, ro)?.[groupKey] || {};
      itemList = isPlayfield ? curGroup.playfieldItems : curGroup.materialItems;
      if (Array.isArray(itemList)) {
        this.sortPresetList(itemList);
        let idx = isPlayfield ? (curGroup.activePlayfieldIndex || 0) : (curGroup.activeMaterialIndex || 0);
        if (idx >= itemList.length) idx = 0;
        item = itemList[idx] || itemList[0];
      }
    }
    if (!item) return;

    const isZero = (item.chance || 0) === 0;
    const maxSpawns = isPlayfield ? 24 : 4;
    const cnt = Math.max(1, Math.min(maxSpawns, item.spawnCount ?? 1));

    this.renderColumn(title, true, [
      {
        type: 'base', id: `${groupKey}-${vecType}-name`, title: item.name, color: ro ? '#953ffd' : '#10f000', isReadOnly: ro,
        onClick: () => {
          if (ro) return;
          global.GameSettingsRenamePopup?.open?.(item, itemTypeLabel, parseInt(item.tagNumber, 10) || 1, () => self.buildScene(), curDraft?.list || itemList);
        }
      },
      makeStepperRow(this, ro, { id: 'turn-start', title: 'R Start', obj: item, key: 'turnStart', min: 0, max: 432, fallback: 0, ghost: isZero, valText: `Start: R ${item.turnStart}` }),
      makeStepperRow(this, ro, { id: 'turn-interval', title: 'R Interval', obj: item, key: 'turnInterval', min: 1, max: 144, fallback: 1, ghost: isZero, valText: `Every ${item.turnInterval} R` }),
      makeStepperRow(this, ro, { id: 'turn-end', title: 'Lasts', obj: item, key: 'turnEnd', min: 1, max: 432, fallback: 1, unlockKey: 'isEndOfMatch', ghost: isZero, valText: item.isEndOfMatch ? 'End of Match' : `Lasts: ${Math.max(1, item.turnEnd ?? 1)} R` }),
      makeStepperRow(this, ro, { id: 'spawn-count', title: 'Spawns', obj: item, key: 'spawnCount', min: 1, max: maxSpawns, fallback: 1, ghost: isZero, valText: `${cnt} ${cnt === 1 ? 'Spawn' : 'Spawns'}` }),
      makeStepperRow(this, ro, { id: 'chance', title: isLuck ? 'Luck Chance' : 'Infection Chance', obj: item, key: 'chance', min: 0, max: 100, fallback: 0, ghost: isZero, valText: `${item.chance}% ${isLuck ? 'Spawn' : 'Contagion'}` }),
      makeStepperRow(this, ro, { type: 'full_stepper_double', id: 'dup-interval', title: 'Duplicate', obj: item, key: 'dupInterval', min: 0, max: 144, fallback: 0, ghost: isZero, valText: !item.dupInterval ? 'Off' : `Every ${item.dupInterval} R` })
    ]);
  };

  // ── 4. SUB-POD TUNING CONFIGURATION (Menu_Tuning_Lab LIVE TARGET) ────────
  const DEFAULT_SUB_POD_CONFIG = {
    headerTextSize: 42, headerTextY: 2, baseBtnTextSize: 44, baseBtnTextY: 3, presetNameBtnTextSize: 52,
    prevRow1Y: -24, prevTitleW: 720, prevTitleH: 60, prevTitleApex: 18, prevTitleTextSize: 32, prevTitleTextY: 2,
    prevRow2Y: 39, prevBadgeW: 148, prevBadgeH: 42, prevBadgeApex: 12, prevBadgeSpacing: 54, prevBadgeTextSize: 24, prevBadgeTextY: 2,
    presetRowY: 0, presetHeight: 72, presetApex: 20, presetNameW: 530, presetTagW: 230, presetSpacing: 54,
    presetNameTextSize: 32, presetNameTextY: 2, presetTagTextSize: 32, presetTagTextY: 2,
    stepBtnRowY: 0, stepBtnW: 72, stepBtnH: 72, stepBtnApex: 21, stepInnerX: 250, stepOuterX: 380, stepBtnTextSize: 32, stepBtnTextY: 2,
    stepCenterRowY: 0, stepCenterW: 300, stepCenterApex: 21, stepCenterH: 72, stepCenterTextSize: 32, stepCenterTextY: 2,
    stepDoubleH: 90, stepDoubleTitleTextSize: 32, stepDoubleValTextSize: 32, stepDoubleLineSpacing: 32
  };

  Proto.subPodConfig = Object.assign({}, DEFAULT_SUB_POD_CONFIG);
  Proto.setSubPodConfig = function(cfg) {
    if (!this.subPodConfig) this.subPodConfig = Object.assign({}, DEFAULT_SUB_POD_CONFIG);
    Object.assign(this.subPodConfig, cfg);
    if (this.isOpen()) this.buildScene();
  };
  if (global.GameSettingsCanvasClass) global.GameSettingsCanvasClass.DEFAULT_SUB_POD_CONFIG = DEFAULT_SUB_POD_CONFIG;
  if (global.GameSettingsCanvas) {
    global.GameSettingsCanvas.subPodConfig = Object.assign({}, DEFAULT_SUB_POD_CONFIG);
    global.GameSettingsCanvas.setSubPodConfig = Proto.setSubPodConfig;
  }
})(window);
