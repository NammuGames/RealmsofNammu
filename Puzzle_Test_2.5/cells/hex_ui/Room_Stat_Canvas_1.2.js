/**
 * @fileoverview cells/hex_ui/Room_Stat_Canvas_1.2.js - Room Canvas Seat Editing, Turn Order & Multi-Game Sidebars
 * @description Attaches player/zone selection, Host-only turn-order/zone moving, Guest-permitted
 * Color/Shape/Level customization on owned seats, and unified sidebar sync across Puzzle, Nyx, and Polyeris.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const Cls = global.RoomStatCanvasClass;
  const proto = Cls?.prototype;
  if (!proto) {
    console.error('[Room_Stat_Canvas_1.2] Load Room_Stat_Canvas_1.0.js first.');
    return;
  }

  const NYX_COLORS = ['blue', 'red', 'yellow', 'purple', 'orange', 'green'];
  const POLY_COLORS = ['shift', 'burn', 'weave', 'phase', 'lock', 'arch'];
  const POLY_SHAPES = [
    { shapeKey: 'triangle', orientation: 'pointy' },
    { shapeKey: 'triangle', orientation: 'flat' },
    { shapeKey: 'square', orientation: 'pointy' },
    { shapeKey: 'square', orientation: 'flat' },
    { shapeKey: 'pentagon', orientation: 'pointy' },
    { shapeKey: 'pentagon', orientation: 'flat' },
    { shapeKey: 'hexagon', orientation: 'pointy' },
    { shapeKey: 'hexagon', orientation: 'flat' },
    { shapeKey: 'octogram', orientation: 'pointy' },
    { shapeKey: 'octogram', orientation: 'flat' },
    { shapeKey: 'circle', orientation: 'pointy' }
  ];
  const DEFAULT_SLOT_SHAPES = [
    { shapeKey: 'triangle', orientation: 'pointy' },
    { shapeKey: 'square', orientation: 'flat' },
    { shapeKey: 'pentagon', orientation: 'pointy' },
    { shapeKey: 'hexagon', orientation: 'pointy' },
    { shapeKey: 'octogram', orientation: 'pointy' },
    { shapeKey: 'circle', orientation: 'pointy' }
  ];
  const normPolyShape = (k) => (k === 'octagon' ? 'octogram' : (k || 'triangle'));

  proto._canEditSeatProps = function(seat) {
    if (!seat || seat.active === false || this.isSavedReentryMode()) return false;
    const net = global.NetworkP2PManager;
    if (!net || net.role === 'offline') return true;
    return seat.ownerPeerId === net.myPeerId;
  };

  proto.onSeatPodClick = function(idx) {
    if (this._textPopup || this.isSavedReentryMode()) return;
    const net = global.NetworkP2PManager;
    const seats = this.getSeatList();
    if (idx < 0 || idx >= seats.length) return;
    const isHost = net?.role === 'host';
    const gid = this.getActiveGameId();

    if (isHost && this._pickedUp && idx !== this._selectedIdx) {
      if (gid === 'polyeris' || seats[idx]?.active !== false) {
        net?.moveRoomSeat?.(this._selectedIdx, idx);
        this._selectedIdx = idx;
      }
    } else {
      this._selectedIdx = idx;
      if (seats[idx]?.active === false) this._pickedUp = false;
    }
    this._ensureSelVisible = true;
    global.AudioSynth?.playClick?.();
    this.refreshIfOpen();
  };

  proto.onRightButton = function(actionOrIdx) {
    if (actionOrIdx === 5 || actionOrIdx === 'confirm') {
      this.onConfirmPressed?.();
      return;
    }
    if (this._textPopup || this.isSavedReentryMode()) return;
    const map = ['shape', 'color', 'level', 'toggle_active', 'select_place'];
    const action = typeof actionOrIdx === 'number' ? map[actionOrIdx] : actionOrIdx;
    if (!action) return;

    const net = global.NetworkP2PManager;
    const gid = this.getActiveGameId();
    const isHost = net?.role === 'host';
    const seats = this.getSeatList();
    const idx = Math.max(0, Math.min(Math.max(0, seats.length - 1), this._selectedIdx || 0));
    const seat = seats[idx];

    if (action === 'select_place') {
      if (!isHost || !seat || seat.active === false) { global.AudioSynth?.playCancel?.(); return; }
      this._pickedUp = !this._pickedUp;
      this._ensureSelVisible = true;
      global.AudioSynth?.playClick?.();
      this.refreshIfOpen();
      return;
    }

    if (action === 'toggle_active') {
      if (this._pickedUp || !seat) { global.AudioSynth?.playCancel?.(); return; }
      const wasGhost = seat.active === false;
      const ok = net?.toggleRoomSeat?.(idx);
      if (!ok) global.AudioSynth?.playCancel?.();
      else {
        if (wasGhost && gid !== 'polyeris' && net?.role === 'host') {
          const updated = this.getSeatList();
          const lastAct = updated.reduce((acc, s, i) => (s && s.active !== false ? i : acc), 0);
          this._selectedIdx = lastAct;
        }
        this._ensureSelVisible = true;
        global.AudioSynth?.playClick?.();
      }
      this.refreshIfOpen();
      return;
    }

    if (action === 'color' || action === 'shape' || action === 'level') {
      if (gid === 'puzzle') { global.AudioSynth?.playCancel?.(); return; }
      if (action === 'shape' && gid !== 'polyeris') { global.AudioSynth?.playCancel?.(); return; }
      if (!this._canEditSeatProps(seat) || this._pickedUp) { global.AudioSynth?.playCancel?.(); return; }
      this._editMode = action;
      global.AudioSynth?.playClick?.();
      this.refreshIfOpen();
    }
  };

  proto.onArrow = function(dir) {
    if (this._textPopup) return;
    const net = global.NetworkP2PManager;
    const gid = this.getActiveGameId();
    const isHost = net?.role === 'host';
    const isReentry = this.isSavedReentryMode();
    const seats = this.getSeatList();
    if (!seats.length) return;
    const idx = Math.max(0, Math.min(seats.length - 1, this._selectedIdx || 0));

    if (dir === 'up' || dir === 'down') {
      if (isReentry) return;
      const delta = dir === 'up' ? -1 : 1;
      const next = (idx + delta + seats.length) % seats.length;
      if (isHost && this._pickedUp) {
        if (gid === 'polyeris' || seats[next]?.active !== false) {
          net?.moveRoomSeat?.(idx, next);
          this._selectedIdx = next;
        }
      } else {
        this._selectedIdx = next;
      }
      this._ensureSelVisible = true;
      global.AudioSynth?.playClick?.();
      this.refreshIfOpen();
      return;
    }

    if ((dir === 'left' || dir === 'right') && !isReentry && gid !== 'puzzle') {
      const seat = seats[idx];
      if (!this._canEditSeatProps(seat) || this._pickedUp) { global.AudioSynth?.playCancel?.(); return; }
      const step = dir === 'right' ? 1 : -1;
      const mode = this._editMode || 'color';

      if (mode === 'color') {
        const cols = gid === 'nyx_nox_nott' ? NYX_COLORS : POLY_COLORS;
        const cur = cols.indexOf(seat.colorKey);
        const nextCol = cols[((cur >= 0 ? cur : 0) + step + cols.length) % cols.length];
        net?.customizeRoomSeat?.(idx, { colorKey: nextCol });
      } else if (mode === 'shape' && gid === 'polyeris') {
        const curKey = normPolyShape(seat.shapeKey);
        const cur = POLY_SHAPES.findIndex(s => s.shapeKey === curKey && (s.shapeKey === 'circle' || s.orientation === seat.orientation));
        const nextS = POLY_SHAPES[((cur >= 0 ? cur : 0) + step + POLY_SHAPES.length) % POLY_SHAPES.length];
        net?.customizeRoomSeat?.(idx, { shapeKey: nextS.shapeKey, orientation: nextS.orientation });
      } else if (mode === 'level') {
        const curLvl = seat.isNpc ? (seat.npcLevel || 1) : 0;
        const nextLvl = (curLvl + step + 7) % 7;
        net?.customizeRoomSeat?.(idx, { npcLevel: nextLvl });
      }
      global.AudioSynth?.playClick?.();
      this.refreshIfOpen();
    }
  };

  proto._syncOrderedSeatsToHostGame = function(gid) {
    const net = global.NetworkP2PManager;
    const seats = this.getSeatList();
    if (gid === 'nyx_nox_nott' && global.NyxState) {
      const nyx = global.NyxState;
      const activeSeats = seats.filter(s => s && s.active !== false).slice(0, 6);
      nyx.roster = Array.from({ length: 6 }, (_, i) => {
        const s = activeSeats[i];
        return s
          ? { active: true, color: s.colorKey || NYX_COLORS[i], level: s.isNpc ? (s.npcLevel || 3) : 0, customName: String(s.customName || '').trim().slice(0, 12) }
          : { active: false, color: NYX_COLORS[i], level: 3, customName: '' };
      });
      nyx.syncConfigFromRoster();
    } else if (gid === 'polyeris' && global.PolyerisState) {
      const st = global.PolyerisState;
      st.roster = Array.from({ length: 6 }, (_, z) => {
        const s = seats[z];
        const cname = String(s?.customName || '').trim().slice(0, 12);
        return {
          slotIdx: z,
          active: !!(s && s.active !== false),
          name: cname || `Player ${z + 1}`,
          customName: cname,
          colorKey: s?.colorKey || POLY_COLORS[z],
          shapeKey: normPolyShape(s?.shapeKey || DEFAULT_SLOT_SHAPES[z].shapeKey),
          orientation: s?.orientation || DEFAULT_SLOT_SHAPES[z].orientation,
          isNpc: !!(s && s.isNpc),
          npcLevel: s?.npcLevel || 3
        };
      });
    } else if (gid === 'puzzle' && global.GameSettingsCanvas && net) {
      const activeSeats = seats.filter(s => s && s.active !== false).slice(0, 6);
      const hostSeats = activeSeats.filter(s => s.ownerPeerId === net.myPeerId);
      if (hostSeats.length > 0) global.GameSettingsCanvas.config.playerCount = hostSeats.length;
      global.GameSettingsCanvas.config.playerNames = Array.from({ length: 6 }, (_, i) => String(hostSeats[i]?.customName || '').trim().slice(0, 12));
      global.GameSettingsCanvas.config.roomSeatNames = activeSeats.map(s => String(s?.customName || '').trim().slice(0, 12));
    }
  };

  proto.getButtonStatesForSidebar = function() {
    if (this._textPopup) {
      return {
        gid: this.getActiveGameId(), isHost: true, isReentry: false, seat: null, isAct: false,
        pickedUp: false, editMode: 'color', canArrows: false, canCycle: false, canConfirm: true,
        leftGhosts: [false, true, true, true, true, true],
        rightBtns: [
          { text: '', ghost: true, active: false }, { text: '', ghost: true, active: false },
          { text: '', ghost: true, active: false }, { text: '', ghost: true, active: false },
          { text: '', ghost: true, active: false }, { text: 'Confirm', ghost: false, active: true }
        ]
      };
    }
    const net = global.NetworkP2PManager;
    const gid = this.getActiveGameId();
    const isHost = net?.role === 'host';
    const isReentry = this.isSavedReentryMode();
    const seats = this.getSeatList();
    const idx = Math.max(0, Math.min(Math.max(0, seats.length - 1), this._selectedIdx || 0));
    const seat = seats[idx];
    const isAct = !!(seat && seat.active !== false);
    const activeSeats = seats.filter(s => s && s.active !== false);
    const isGuestConnected = !!(net?.role === 'guest' && net?.isConnected?.());
    const canActInRoom = isHost || isGuestConnected;
    const myOwnedCount = net ? activeSeats.filter(s => s.ownerPeerId === net.myPeerId).length : activeSeats.length;
    const canEdit = this._canEditSeatProps(seat) && !this._pickedUp;
    const canArrows = !isReentry && seats.length > 0;
    const canCycle = canEdit && gid !== 'puzzle';
    let canToggleAct = false;
    if (!isReentry && !this._pickedUp && seat && canActInRoom) {
      if (!isAct) {
        canToggleAct = activeSeats.length < 6;
      } else if (seat.ownerPeerId === net?.myPeerId) {
        canToggleAct = myOwnedCount > 1;
      } else {
        canToggleAct = isHost;
      }
    }
    const canReorder = isHost && !isReentry && isAct && (gid === 'polyeris' ? seats.length > 1 : activeSeats.length > 1);
    const canConfirm = isReentry ? this.canEnterMatch() : (isHost && !this.hasValidationErrors());

    return {
      gid, isHost, isReentry, seat, isAct, pickedUp: this._pickedUp, editMode: this._editMode || 'color',
      canArrows, canCycle, canConfirm,
      leftGhosts: [false, !canArrows, !canArrows, !canCycle, !canCycle, false],
      rightBtns: [
        { text: 'Shape', ghost: !canEdit || gid !== 'polyeris', active: (gid === 'polyeris' && canEdit && this._editMode === 'shape') },
        { text: 'Color', ghost: !canEdit || gid === 'puzzle', active: (gid !== 'puzzle' && canEdit && this._editMode === 'color') },
        { text: 'Level', ghost: !canEdit || gid === 'puzzle', active: (gid !== 'puzzle' && canEdit && this._editMode === 'level') },
        { text: isAct ? 'Remove' : 'Activate', ghost: !canToggleAct, active: false },
        { text: this._pickedUp ? 'Place' : 'Select', ghost: !canReorder, active: !!(canReorder && this._pickedUp) },
        { text: isReentry ? 'Confirm' : (isHost ? 'Confirm' : (net?.roomLocked ? 'Locked' : 'Waiting')), ghost: !canConfirm, active: canConfirm }
      ]
    };
  };

  proto._syncSidebarsImpl = function(deck) {
    if (!deck) return;
    const st = this.getButtonStatesForSidebar();
    const btnRet = deck.leftButtonNodes?.[0];
    if (btnRet) {
      const t = btnRet.getTrait('text');
      if (t) { t.title = this._textPopup ? 'Cancel' : 'Return'; t.hotkey = 'ESC'; t.subtitle = ''; t.badge = ''; t.isSidebarButton = true; t.isRightSidebar = false; t.titleColor = '#38bdf8'; }
      btnRet.setGhost(false); btnRet.setHighlight(false);
    }
    for (let i = 1; i <= 4; i++) {
      const b = deck.leftButtonNodes?.[i];
      if (b) { b.setGhost(st.leftGhosts[i]); b.setHighlight(!st.leftGhosts[i]); }
    }
    const btnLeave = deck.leftButtonNodes?.[5];
    if (btnLeave) {
      const t = btnLeave.getTrait('text');
      if (t) { t.title = 'Leave'; t.hotkey = ''; t.subtitle = ''; t.badge = ''; t.isSidebarButton = true; t.isRightSidebar = false; t.titleColor = st.leftGhosts[5] ? '#64748b' : '#ff3333'; }
      btnLeave.setGhost(!!st.leftGhosts[5]); btnLeave.setHighlight(false);
    }

    st.rightBtns.forEach((rb, i) => {
      const b = deck.rightButtonNodes?.[i];
      if (!b) return;
      const t = b.getTrait('text');
      if (t) {
        const hk = (i === 5 && !rb.ghost) ? 'ENT' : ((i === 4 && !rb.ghost) ? 'SPC' : '');
        t.title = (i < 3 && rb.ghost) ? '' : rb.text;
        t.hotkey = hk;
        t.subtitle = ''; t.badge = ''; t.isSidebarButton = true; t.isRightSidebar = true;
        t.titleColor = rb.ghost ? '#64748b' : (rb.active ? '#ff9214' : (i === 5 ? '#4ade80' : '#38bdf8'));
      }
      b.setGhost(!!rb.ghost);
      b.setHighlight(!rb.ghost && !!rb.active);
    });
  };

  // ── SEAT NAMING POP-UP (MAX 12 CHARS, EXPANDS FROM CLICKED LEFT SUB-POD) ──
  proto.openSeatNamePopup = function(idx, originId = null) {
    if (this._textPopup || this.isSavedReentryMode()) return;
    const seats = this.getSeatList();
    const seat = seats[idx];
    if (!seat || seat.active === false || !this._canEditSeatProps(seat)) {
      global.AudioSynth?.playCancel?.();
      return;
    }
    this._selectedIdx = idx;
    this._pickedUp = false;
    this._textPopup = {
      kind: 'seat_name',
      seatIdx: idx,
      title: 'Player Name',
      placeholder: 'Player',
      value: String(seat.customName || '').slice(0, 12),
      maxLength: 12,
      originId: originId || `room-p-num-${idx}`,
      expanded: false
    };
    this._focusRoomTextInput();
    global.AudioSynth?.playClick?.();
    this.refreshIfOpen();
  };

  proto.openMatchNamePopup = function(initialValue = '', onConfirm = null, originId = null) {
    if (this._textPopup) return;
    this._pickedUp = false;
    this._textPopup = {
      kind: 'match_name',
      title: 'Name Your Match',
      placeholder: 'Match Name',
      value: String(initialValue || '').slice(0, 24),
      maxLength: 24,
      requireNonEmpty: true,
      onConfirm,
      originId: originId || 'room-stat-canvas-frame',
      expanded: false
    };
    this._focusRoomTextInput();
    global.AudioSynth?.playClick?.();
    this.refreshIfOpen();
  };

  proto._focusRoomTextInput = function() {
    const tp = this._textPopup;
    if (typeof document === 'undefined' || !tp) return;
    if (global.NammuMobileInputBar?.open) {
      global.NammuMobileInputBar.open({
        label: tp.title || 'PLAYER NAME',
        value: tp.value,
        placeholder: tp.placeholder || 'Player',
        maxLength: tp.maxLength || 12,
        uppercase: false,
        onInput: (v) => {
          if (!this._textPopup) return;
          if (this._textPopup.value !== v) {
            this._textPopup.value = v;
            global.AudioSynth?.playClick?.();
            global.BoardRenderer?.render?.();
          }
        },
        onConfirm: () => this.confirmRoomTextPopup(),
        onCancel: () => this.cancelRoomTextPopup(),
        onKeyboardChange: () => {
          const box = this.containerNode?.children?.find?.(c => c.id === 'room-txt-box');
          if (box) global.NammuMobileInputBar?.applyPopupOffset?.(box, global.HexUIEngine);
          global.BoardRenderer?.render?.();
        }
      });
      return;
    }
    let inp = document.getElementById('room-seat-name-input');
    if (!inp) {
      inp = document.createElement('input');
      inp.id = 'room-seat-name-input';
      inp.type = 'text';
      inp.autocomplete = 'off';
      Object.assign(inp.style, { position: 'fixed', opacity: '0', pointerEvents: 'none', left: '-999px', top: '0', fontSize: '16px' });
      document.body.appendChild(inp);
    }
    inp.maxLength = tp.maxLength || 12;
    inp.value = tp.value;
    inp.oninput = () => {
      if (!this._textPopup) return;
      const v = String(inp.value || '').slice(0, this._textPopup.maxLength || 12);
      if (this._textPopup.value !== v) {
        this._textPopup.value = v;
        global.AudioSynth?.playClick?.();
        global.BoardRenderer?.render?.();
      }
      if (inp.value !== v) inp.value = v;
    };
    inp.onkeydown = (e) => {
      if (!this._textPopup) return;
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.confirmRoomTextPopup(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.cancelRoomTextPopup(); }
    };
    inp.focus();
  };

  proto._closeRoomTextPopupSilent = function() {
    this._textPopup = null;
    global.NammuMobileInputBar?.close?.();
    if (typeof document !== 'undefined') document.getElementById('room-seat-name-input')?.blur?.();
  };

  proto.confirmRoomTextPopup = function() {
    const tp = this._textPopup;
    if (!tp) return;
    if (tp.kind === 'match_name') {
      const clean = String(tp.value || '').trim().slice(0, tp.maxLength || 24);
      if (tp.requireNonEmpty && !clean) {
        global.AudioSynth?.playCancel?.();
        return;
      }
      const cb = tp.onConfirm;
      this._closeRoomTextPopupSilent();
      global.AudioSynth?.playClick?.();
      if (typeof cb === 'function') cb(clean);
      else this.refreshIfOpen();
      return;
    }
    const clean = String(tp.value || '').trim().slice(0, 12);
    const idx = tp.seatIdx;
    this._closeRoomTextPopupSilent();
    global.NetworkP2PManager?.customizeRoomSeat?.(idx, { customName: clean });
    global.AudioSynth?.playClick?.();
    this.refreshIfOpen();
  };

  proto.cancelRoomTextPopup = function() {
    if (!this._textPopup) return;
    this._closeRoomTextPopupSilent();
    global.AudioSynth?.playCancel?.();
    this.refreshIfOpen();
  };

  proto._mountRoomTextPopup = function() {
    const HexNode = global.HexNode, traits = global.HexTraits, tp = this._textPopup;
    if (!HexNode || !traits || !tp || !this.containerNode) return;
    const self = this;
    const fontFam = global.ACTIVE_FONT_FAMILY || '"Sci-Fae", "SciFaePseudoScript10", "Orbitron", sans-serif';

    const scrim = new HexNode({
      id: 'room-txt-scrim', position: { x: 0, y: 0 }, wBase: 960, hBase: 800, apex: 220, orientation: 'flat',
      style: { bgColor: '#000000', bgOpacity: 0.65, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
    });
    scrim.addTrait(new traits.ButtonTrait({ hoverOutline: false, soundClick: false, onClick: () => self.cancelRoomTextPopup() }));

    const box = new HexNode({
      id: 'room-txt-box', position: { x: 0, y: 0 }, wBase: 733, hBase: 380, apex: 116, orientation: 'flat',
      style: {
        bgColor: 'rgba(5, 10, 20, 0.96)', bgOpacity: 0.96,
        innerHighlight: { enabled: true, color: '#10f000', sharpEdgeColor: '#10f000', spread: 8, intensity: 0.80, steps: 3 },
        outerHighlight: { enabled: false }
      }
    });
    box.isCustomSized = true;
    box.addTrait(new traits.ButtonTrait({ hoverOutline: false, soundClick: false, onClick: () => self.confirmRoomTextPopup() }));

    const makeSub = (id, y, bgCol, glowCol, spread, intensity, isInput) => {
      const pod = new HexNode({
        id, position: { x: 0, y }, wBase: 740, hBase: 100, apex: 32, orientation: 'flat',
        style: {
          bgColor: bgCol, bgOpacity: 1.0,
          innerHighlight: { enabled: true, color: glowCol, sharpEdgeColor: glowCol, spread, intensity, steps: 3 }
        }
      });
      pod.isSidebarButton = true;
      pod.addTrait(new traits.ButtonTrait({ onClick: () => self._focusRoomTextInput() }));
      pod.addTrait({
        name: `${id}-txt`,
        render(ctx) {
          const cur = self._textPopup; if (!cur) return;
          ctx.save();
          ctx.font = `400 44px ${fontFam}`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const raw = isInput ? String(cur.value || '') : String(cur.title || 'Player Name');
          const isPh = isInput && raw.length === 0;
          const txt = isPh ? (cur.placeholder || 'Player') : raw;
          ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'; ctx.fillText(txt, 0.5, 3.5);
          ctx.fillStyle = isPh ? 'rgba(148, 163, 184, 0.55)' : (isInput ? '#ffffff' : '#e2e8f0');
          ctx.fillText(txt, 0, 3);
          if (isInput && Math.floor(Date.now() / 480) % 2 === 0) {
            const tw = isPh ? 0 : ctx.measureText(raw).width;
            ctx.fillStyle = '#ff9214';
            ctx.fillRect(tw * 0.5 + 3, -20, 3, 40);
          }
          ctx.restore();
        }
      });
      return pod;
    };

    box.addChild(makeSub('room-txt-title', -51, 'rgba(15, 23, 42, 0.95)', '#953ffd', 6, 0.72, false));
    box.addChild(makeSub('room-txt-input',  77, 'rgba(28, 18, 8, 0.96)', '#ff9214', 8, 0.85, true));
    this.containerNode.addChild(scrim);
    this.containerNode.addChild(box);
    global.NammuMobileInputBar?.applyPopupOffset?.(box, global.HexUIEngine);

    if (!tp.expanded && global.TweenOrchestrator?.expandFrame) {
      tp.expanded = true;
      global.TweenOrchestrator.expandFrame(box, tp.originId);
    }
  };
})(typeof window !== 'undefined' ? window : this);
