/**
 * @fileoverview cells/hex_ui/Room_Stat_Canvas_1.1.js - Multiplayer Room Stat Canvas (Scene Builder)
 * @description Renders the RoomStatCanvas header (including Locked & Host Offline states),
 * green-local / blue-remote player roster pods with offline ghosting, and the bottom
 * "Enter Match" button (active when Host online, ghosted when Host offline).
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const Cls = global.RoomStatCanvasClass;
  const proto = Cls?.prototype;
  if (!proto || !Cls._gfx) {
    console.error('[Room_Stat_Canvas_1.1] Load Room_Stat_Canvas_1.0.js first.');
    return;
  }

  const { fontSciFae } = Cls._gfx;

  proto.buildScene = function() {
    if (!this.containerNode) return;
    this.containerNode.children = [];

    const HexNode = global.HexNode, traits = global.HexTraits;
    if (!HexNode || !traits) return;

    const self = this;
    const net = global.NetworkP2PManager;
    const gid = this.getActiveGameId();
    const seats = this.getSeatList();
    const activeCount = this.getActiveSeatCount();
    const isHost = net?.role === 'host';
    const isReentry = this.isSavedReentryMode();
    const isHostOnline = net ? net.isHostOnline() : true;
    const isRoomLocked = !isReentry && !!net?.roomLocked;
    const isSearching = !isHost && !isReentry && !(net?.isConnected?.());
    const isOverLimit = this.isOverPlayerLimit();
    const hasDupeColors = !isReentry && !!net?.hasDuplicateRoomColors?.(gid);
    const hasDupeShapes = !isReentry && !!net?.hasDuplicateRoomShapes?.(gid);
    const hasDupes = hasDupeColors || hasDupeShapes;

    const frameCol = (isOverLimit || hasDupes) ? '#ff3333' : (isRoomLocked ? '#ff9214' : '#10f000');
    this.containerNode.style.innerHighlight.color = frameCol;
    this.containerNode.style.innerHighlight.sharpEdgeColor = frameCol;

    const prevScroll = (this._prevScroll !== undefined) ? this._prevScroll : (this.listTrait?.scrollOffset || 0);
    const prevTarget = (this._prevTarget !== undefined) ? this._prevTarget : (this.listTrait?.targetScrollOffset || 0);
    this._prevScroll = undefined; this._prevTarget = undefined;

    const listContainer = new HexNode({
      id: 'room-stat-list-container', position: { x: 0, y: 0 },
      wBase: 960, hBase: 800, apex: 220, orientation: 'flat', clipContent: false,
      style: { bgOpacity: 0, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
    });

    this.listTrait = new traits.ListTrait({ slotHeight: 124, spacing: 14, capacity: 4, allowManualScroll: true });
    this.listTrait.scrollOffset = Math.min(0, prevScroll);
    this.listTrait.targetScrollOffset = Math.min(0, prevTarget);
    this.listTrait.layoutChildren = function() {
      if (!this.node || !this.node.children.length) return;
      const items = this.node.children;
      const canvasH = self.containerNode?.dimensions?.hBase || 800;
      let curY = -canvasH * 0.5 + 40 + this.scrollOffset;
      for (let i = 0; i < items.length; i++) {
        const item = items[i], h = item.dimensions?.hBase || 124;
        item.position.x = 0; item.position.y = curY + h * 0.5;
        curY += h + ((i === 0) ? 20 : 14);
      }
      this.node._dirtyGeometry = true;
    };
    this.listTrait.getMaxScroll = function() {
      if (!this.node) return 0;
      const items = this.node.children;
      let totalH = 0;
      for (let i = 0; i < items.length; i++) {
        totalH += (items[i].dimensions?.hBase || 124) + ((i === 0) ? 20 : 14);
      }
      totalH -= 14;
      const canvasH = self.containerNode?.dimensions?.hBase || 800;
      return Math.max(0, totalH - canvasH + 80);
    };
    this.listTrait.handleWheel = function(deltaY) { this.scrollBy(-deltaY * 0.6, false); };

    listContainer.addTrait(this.listTrait);
    listContainer.addTrait({
      name: 'room-scroll-anim',
      render: () => {
        if (self.listTrait) {
          const before = self.listTrait.scrollOffset;
          self.listTrait.update();
          if (Math.abs(self.listTrait.scrollOffset - before) > 0.01) global.BoardRenderer?.render?.();
        }
      }
    });

    // 1. Header Pod (Room Code, Locked state, Host Offline, or Searching...)
    const hdrColor = (isOverLimit || hasDupes) ? '#ff3333' : (isRoomLocked ? '#ff9214' : ((isSearching || (isReentry && !isHostOnline)) ? '#3d6eff' : '#10f000'));
    const headerPod = new HexNode({
      id: 'room-stat-header-pod', wBase: 640, hBase: 76, apex: 24, orientation: 'flat',
      style: {
        bgColor: 'rgba(7, 12, 24, 0.94)', bgOpacity: 1.0,
        innerHighlight: { enabled: true, color: hdrColor, sharpEdgeColor: hdrColor, spread: 8, intensity: 0.85, steps: 3 }
      }
    });
    const codeText = net?.roomCode || this.savedMatch?.roomCode || '----';
    if (!isSearching && codeText && codeText !== '----') {
      headerPod.addTrait(new traits.ButtonTrait({
        hoverGlowColor: hdrColor,
        onClick: () => {
          if (global.navigator?.clipboard?.writeText) {
            global.navigator.clipboard.writeText(codeText);
            self._toast(`📋 Copied Room Code: ${codeText}`);
          }
        }
      }));
    }
    headerPod.addTrait({
      name: 'room-header-render',
      render(ctx) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        let mainTxt = `Room Code: ${codeText}   •   ${activeCount}/6`;
        let subTxt = net?.searchStatus || '';
        let subCol = '#38bdf8';

        if (isSearching) {
          mainTxt = `Searching${net?.searchingCode ? ' (' + net.searchingCode + ')' : '...'}`;
        } else if (isOverLimit) {
          subTxt = 'Too many players! Max 6 allowed';
          subCol = '#ff6b6b';
        } else if (hasDupes) {
          subTxt = (hasDupeColors && hasDupeShapes)
            ? 'Duplicate colors & shapes — resolve before Confirm'
            : (hasDupeShapes
                ? 'Duplicate shapes — change shapes before Confirm'
                : 'Duplicate colors — change colors before Confirm');
          subCol = '#ff6b6b';
        } else if (isRoomLocked) {
          mainTxt = `Room ${codeText}   •   LOCKED`;
          subTxt = 'Host is finalizing match settings';
          subCol = '#ff9214';
        } else if (isReentry && !isHostOnline) {
          mainTxt = isHost ? `Room ${codeText}   •   Opening` : `Room ${codeText}   •   Host Offline`;
          subTxt = isHost ? (net?.searchStatus || 'Connecting to Relay...') : 'Waiting for Host to open room...';
          subCol = isHost ? '#38bdf8' : '#fbbf24';
        } else if (isReentry && isHostOnline) {
          const title = net?.matchName || self.savedMatch?.matchName || `Room ${codeText}`;
          mainTxt = `${title}   •   ${codeText}`;
          subTxt = 'Host Online — Press Confirm';
          subCol = '#4ade80';
        }

        if (subTxt && (subTxt.includes('Dropped') || subTxt.includes('Error') || subTxt.includes('Offline'))) {
          subCol = '#fbbf24';
        }
        ctx.font = `400 34px ${fontSciFae}`;
        ctx.fillStyle = (isOverLimit || hasDupes) ? '#ff6b6b' : (isRoomLocked ? '#ffcf87' : '#ffffff');
        ctx.fillText(mainTxt, 0, subTxt ? -11 : 1);
        if (subTxt) {
          ctx.font = '600 13px "Orbitron", "Inter", sans-serif';
          ctx.fillStyle = subCol;
          ctx.fillText(subTxt, 0, 18);
        }
        ctx.restore();
      }
    });
    listContainer.addChild(headerPod);

    // 2. Player / Zone Pods
    const spCfg = global.GameSettingsCanvas?.subPodConfig || {};
    const subY = spCfg.presetRowY ?? 0;
    const subH = spCfg.presetHeight ?? 62;
    const subApex = spCfg.presetApex ?? 18;
    const leftW = spCfg.presetNameW ?? 530;
    const rightW = spCfg.presetTagW ?? 230;
    const subGap = spCfg.presetSpacing ?? 48;
    const totalSpan = leftW + subGap + rightW;
    const leftX = -totalSpan * 0.5 + leftW * 0.5;
    const rightX = totalSpan * 0.5 - rightW * 0.5;
    const leftSize = spCfg.presetNameTextSize ?? 32;
    const leftTextY = spCfg.presetNameTextY ?? 2;
    const rightSize = spCfg.presetTagTextSize ?? 32;
    const rightTextY = spCfg.presetTagTextY ?? 2;

    const dupeColors = new Set();
    const dupeShapes = new Set();
    const normShape = (k) => (k === 'octagon' ? 'octogram' : (k || 'triangle'));
    if (gid !== 'puzzle' && !isReentry) {
      const cCounts = new Map();
      const sCounts = new Map();
      seats.forEach(s => {
        if (s?.active === false) return;
        if (s?.colorKey) cCounts.set(s.colorKey, (cCounts.get(s.colorKey) || 0) + 1);
        if (gid === 'polyeris') {
          const sk = normShape(s?.shapeKey);
          sCounts.set(sk, (sCounts.get(sk) || 0) + 1);
        }
      });
      cCounts.forEach((v, k) => { if (v > 1) dupeColors.add(k); });
      sCounts.forEach((v, k) => { if (v > 1) dupeShapes.add(k); });
    }

    const selIdx = Math.max(0, Math.min(Math.max(0, seats.length - 1), this._selectedIdx || 0));
    this._selectedIdx = selIdx;

    seats.forEach((seat, idx) => {
      const isAct = seat.active !== false;
      const isLocalSeat = isAct && (!net || net.role === 'offline' || seat.ownerPeerId === net.myPeerId);
      const isSeatOnline = !isAct ? true : (!net || net.role === 'offline' || net.isSeatOnline(Math.max(0, (seat.playerNum || 1) - 1)));
      const isSelected = !isReentry && (idx === selIdx);
      const isPicked = isSelected && isHost && this._pickedUp;
      const isDupe = isAct && (dupeColors.has(seat.colorKey) || (gid === 'polyeris' && dupeShapes.has(normShape(seat.shapeKey))));
      const isRowOver = isOverLimit && idx >= 6;

      let podColor = isLocalSeat ? '#10f000' : '#3d6eff';
      if (!isAct) podColor = '#334155';
      if (isRowOver || isOverLimit || isDupe) podColor = '#ff3333';
      else if (isPicked) podColor = '#38bdf8';
      else if (isSelected) podColor = '#ff9214';

      const pod = new HexNode({
        id: `room-stat-player-${idx}`, wBase: 870, hBase: 124, apex: 36, orientation: 'flat',
        style: {
          bgColor: (isOverLimit || isDupe) ? 'rgba(35, 10, 14, 0.94)' : 'rgba(7, 12, 24, 0.93)', bgOpacity: 1.0,
          innerHighlight: { enabled: true, color: podColor, sharpEdgeColor: podColor, spread: 8, intensity: 0.85, steps: 3 },
          outerHighlight: { enabled: (isSelected || isPicked || isOverLimit), color: podColor, sharpEdgeColor: podColor, blur: 10, intensity: 0.75, steps: 3 }
        }
      });

      if (!isReentry && typeof this.onSeatPodClick === 'function') {
        pod.isSidebarButton = true;
        pod.addTrait(new traits.ButtonTrait({ hoverGlowColor: podColor, allowGhostClick: true, onClick: () => self.onSeatPodClick(idx) }));
      } else {
        pod.inert = true;
      }

      const gNum = seat.guestNum || net?.getGuestNumberForPeer?.(seat.ownerPeerId) || 1;
      const roleTag = seat.isHost ? 'Host' : `Guest ${gNum}`;
      const pNum = seat.playerNum || (idx + 1);
      const seatLabelName = (seat.customName && seat.customName.trim()) ? seat.customName.trim().slice(0, 12) : 'Player';
      let leftTitle = isAct ? `P${pNum}: ${seatLabelName}` : `Player ${idx + 1}`;
      let rightLabel = !isAct ? 'Empty' : roleTag;
      let leftBorderCol = isAct ? '#953ffd' : (isSelected ? '#ff9214' : '#475569');

      if (gid === 'nyx_nox_nott') {
        const meta = global.NyxState?.getColorMeta?.(seat.colorKey);
        if (isAct && meta?.hex) leftBorderCol = meta.hex;
        rightLabel = !isAct ? 'Empty' : (seat.isNpc ? `Level ${seat.npcLevel || 3}` : roleTag);
      } else if (gid === 'polyeris') {
        const zShort = global.PolyerisBoardMath?.ZONE_LABELS?.[idx] || (idx < 6 ? `Zone ${idx + 1}` : `Extra ${idx + 1}`);
        leftTitle = isAct ? `P${pNum}: ${seatLabelName}` : `Zone ${idx + 1} (${zShort})`;
        if (isAct && global.PolyerisState?.getColorHex) leftBorderCol = global.PolyerisState.getColorHex(seat.colorKey);
        rightLabel = !isAct ? 'Empty' : (seat.isNpc ? `Level ${seat.npcLevel || 3}` : roleTag);
      }

      const canRenameSeat = !isReentry && isAct && !this._pickedUp && !!this._canEditSeatProps?.(seat);
      const lSub = new HexNode({
        id: `room-p-num-${idx}`, position: { x: leftX, y: subY }, wBase: leftW, hBase: subH, apex: subApex, orientation: 'flat', inert: !canRenameSeat,
        style: {
          bgColor: 'rgba(15, 23, 42, 1.0)', bgOpacity: 1.0,
          innerHighlight: { enabled: true, color: (isOverLimit || isDupe) ? '#ff3333' : leftBorderCol, sharpEdgeColor: (isOverLimit || isDupe) ? '#ff3333' : leftBorderCol, spread: 6, intensity: 0.75, steps: 3 }
        }
      });
      if (canRenameSeat) {
        lSub.isSidebarButton = true;
        lSub.addTrait(new traits.ButtonTrait({ hoverGlowColor: '#ff9214', onClick: () => self.openSeatNamePopup?.(idx, `room-p-num-${idx}`) }));
      }
      const maxLeftW = (isAct && gid !== 'puzzle') ? 310 : 480;
      lSub.addTrait({
        name: `room-p-num-${idx}-txt`,
        render(ctx) {
          const a = (!isAct ? 0.42 : 1.0) * (isSeatOnline ? 1.0 : 0.55);
          ctx.save(); ctx.globalAlpha *= a;
          ctx.font = `400 ${leftSize}px ${fontSciFae}`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'; ctx.fillText(leftTitle, 0.5, leftTextY + 0.5, maxLeftW);
          ctx.fillStyle = isSeatOnline ? '#ffffff' : '#94a3b8'; ctx.fillText(leftTitle, 0, leftTextY, maxLeftW);
          if (isAct && gid === 'nyx_nox_nott' && global.PolyhedronRenderer && seat.colorKey) {
            const t = global.COSMOS_STATE?.time || 0;
            global.PolyhedronRenderer.drawComponent(ctx, -195, 0, 22, seat.colorKey, t, false, false, a, 0.15, 0.25);
            global.PolyhedronRenderer.drawComponent(ctx, 195, 0, 22, seat.colorKey, t, false, false, a, 0.65, 0.75);
          } else if (isAct && gid === 'polyeris' && global.ChetoRenderer && seat.colorKey) {
            const ov = { activeBaseShape: seat.shapeKey || 'triangle', baseOrientation: seat.orientation || 'pointy', chetoColor: seat.colorKey, bardMode: false };
            global.ChetoRenderer.renderCheto(ctx, -205, 0, 24, 'king', ov);
            global.ChetoRenderer.renderCheto(ctx, 205, 0, 24, 'king', ov);
          }
          ctx.restore();
        }
      });

      const rBorderCol = (isOverLimit || isDupe) ? '#ff3333' : (isPicked ? '#ff9214' : (!isAct ? '#953ffd' : (isLocalSeat ? '#10f000' : '#3d6eff')));
      const rSub = new HexNode({
        id: `room-p-role-${idx}`, position: { x: rightX, y: subY }, wBase: rightW, hBase: subH, apex: subApex, orientation: 'flat', inert: true,
        style: {
          bgColor: 'rgba(15, 23, 42, 1.0)', bgOpacity: 1.0,
          innerHighlight: { enabled: true, color: rBorderCol, sharpEdgeColor: rBorderCol, spread: 6, intensity: 0.75, steps: 3 },
          outerHighlight: { enabled: isPicked, color: '#ff9214', sharpEdgeColor: '#ff9214', blur: 6, intensity: 0.8, steps: 2 }
        }
      });
      rSub.addTrait({
        name: `room-p-role-${idx}-txt`,
        render(ctx) {
          ctx.save();
          if (!isAct) ctx.globalAlpha *= 0.42;
          ctx.font = `400 ${rightSize}px ${fontSciFae}`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'; ctx.fillText(rightLabel, 0.5, rightTextY + 0.5);
          ctx.fillStyle = isSeatOnline ? '#ffffff' : '#94a3b8'; ctx.fillText(rightLabel, 0, rightTextY);
          ctx.restore();
        }
      });

      pod.addChild(lSub);
      pod.addChild(rSub);
      if (!isSeatOnline || !isAct) pod.setGhost(true);
      listContainer.addChild(pod);
    });

    if (this._ensureSelVisible && !isReentry && seats.length > 0 && this.listTrait) {
      const slotTop = 136 + selIdx * 138, slotBot = slotTop + 124;
      const curOff = this.listTrait.targetScrollOffset || 0;
      const maxS = this.listTrait.getMaxScroll?.() || 0;
      let nextOff = curOff;
      if (slotTop + curOff < 40) nextOff = 40 - slotTop;
      else if (slotBot + curOff > 760) nextOff = 760 - slotBot;
      nextOff = Math.max(-maxS, Math.min(0, nextOff));
      this.listTrait.targetScrollOffset = nextOff;
      this.listTrait.scrollOffset = nextOff;
    }
    this._ensureSelVisible = false;
    this.listTrait.layoutChildren();
    this.containerNode.addChild(listContainer);
    if (this._textPopup) this._mountRoomTextPopup?.();
  };

  global.ROLL_CALL?.set?.('Room_Stat_Canvas_1.1', global.RoomStatCanvas);
})(typeof window !== 'undefined' ? window : this);
