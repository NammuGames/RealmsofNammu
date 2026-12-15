/**
 * @fileoverview cells/ui_stem/UI_Modal_Kit.js - Shared Hub Modals, Text Input & Player List Overlay Stem Cell
 * @description Single source of truth for centered modal popups and scrollable Player List / Pass Host
 * overlays across Nyx, Polyeris, and Sigilverse:
 *   - Confirm Modal (Return to Hub? / yes-no confirmation with 65% dark scrim)
 *   - Single-Text & 4-Char Room Code Input Modal (with NammuMobileInputBar + desktop hidden-input fallback)
 *   - Weighted Sci-Fae string length helpers (WIDE_CHARS, getWeightedLength, clampWeightedName)
 *   - createPlayerListController(blueprint) — epigenetic scrollable turn-order Player List + Pass Host picker
 */

(function(global) {
  'use strict';

  const WIDE_CHARS = new Set(['M', 'W', 'X', 'Y', 'Z', 'm', 'w', '#']);
  const DEFAULT_MAX_WEIGHT = 30.001;

  function getFontFamily() {
    return global.UIPodFactory?.getFontFamily?.() || global.ACTIVE_FONT_FAMILY || '"Sci-Fae", "SciFaePseudoScript10", "Orbitron", sans-serif';
  }

  function makeStyle(col = '#10f000', bg = 'rgba(7, 12, 24, 0.93)', isDouble = false, bgOp = 1.0) {
    if (global.UIPodFactory?.makeStyle) return global.UIPodFactory.makeStyle(col, bg, isDouble, bgOp);
    return {
      bgColor: bg, bgOpacity: bgOp,
      innerHighlight: { enabled: true, color: col, sharpEdgeColor: col, spread: 8, intensity: 0.80, steps: 3 },
      outerHighlight: { enabled: !!isDouble, color: col, sharpEdgeColor: col, blur: 8, intensity: 0.82, steps: 3 }
    };
  }

  function getWeightedLength(str) {
    let len = 0;
    for (const ch of String(str || '')) len += WIDE_CHARS.has(ch) ? 1.6 : 1;
    return len;
  }

  function clampWeightedName(str, maxWeight = DEFAULT_MAX_WEIGHT) {
    let out = '';
    let total = 0;
    for (const ch of String(str || '')) {
      const w = WIDE_CHARS.has(ch) ? 1.6 : 1;
      if (total + w > maxWeight) break;
      out += ch;
      total += w;
    }
    return out;
  }

  // ==========================================================================
  // 1. CENTERED CONFIRM MODAL (e.g. "Return to Hub?")
  // ==========================================================================
  function mountConfirmModal(containerNode, opts = {}) {
    const { HexNode, HexTraits } = global;
    if (!HexNode || !containerNode) return null;

    const idPrefix = opts.idPrefix || 'hub';
    const modalFlag = opts.modalFlag || 'isHubModal';
    const message = opts.message || 'Return to Hub?';
    const borderColor = opts.borderColor || '#ff9214';

    const scrim = new HexNode({
      id: `${idPrefix}-confirm-scrim`,
      position: { x: 0, y: 0 }, wBase: 960, hBase: 800, apex: 220, orientation: 'flat',
      style: { bgColor: '#000000', bgOpacity: 0.65, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
    });
    scrim[modalFlag] = true;
    if (typeof opts.onScrimClick === 'function' && HexTraits?.ButtonTrait) {
      scrim.addTrait(new HexTraits.ButtonTrait({ hoverOutline: false, soundClick: false, onClick: opts.onScrimClick }));
    }

    const box = new HexNode({
      id: `${idPrefix}-confirm-box`,
      position: { x: 0, y: 0 }, wBase: opts.wBase || 690, hBase: opts.hBase || 200, apex: opts.apex ?? 60,
      orientation: 'flat', inert: !opts.onBoxClick,
      style: makeStyle(borderColor, 'rgba(5, 10, 20, 0.96)', true, 0.96)
    });
    box.isCustomSized = true;
    box[modalFlag] = true;
    if (typeof opts.onBoxClick === 'function' && HexTraits?.ButtonTrait) {
      box.addTrait(new HexTraits.ButtonTrait({ hoverOutline: false, soundClick: false, onClick: opts.onBoxClick }));
    }
    box.addTrait({
      name: `${idPrefix}-confirm-txt`,
      render(ctx) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `400 ${opts.fontSize || 48}px ${getFontFamily()}`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(message, 0, 4);
        ctx.restore();
      }
    });

    containerNode.addChild(scrim);
    containerNode.addChild(box);
    return { scrim, box };
  }

  // ==========================================================================
  // 2. SINGLE-TEXT / ROOM-CODE INPUT MODAL CONTROLLER
  // ==========================================================================
  function focusTextInput(host, opts = {}) {
    const tp = host?._textPopup;
    if (typeof document === 'undefined' || !tp) return;
    const idPrefix = opts.idPrefix || host._uiIdPrefix || 'hub';
    const boxId = `${idPrefix}-txt-box`;
    const inputId = `${idPrefix}-hidden-text-input`;

    const sanitizeValue = (raw) => {
      let v = String(raw || '');
      if (tp.uppercase) return v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, tp.maxLength || 4);
      if (tp.maxWeight) return clampWeightedName(v, tp.maxWeight);
      return tp.maxLength ? v.slice(0, tp.maxLength) : v;
    };

    if (global.NammuMobileInputBar?.open) {
      global.NammuMobileInputBar.open({
        label: tp.uppercase ? 'ROOM' : (tp.title || 'NAME'),
        value: tp.value,
        placeholder: tp.placeholder || (tp.uppercase ? 'CODE' : 'Name'),
        maxLength: tp.maxLength || 18,
        uppercase: !!tp.uppercase,
        sanitize: sanitizeValue,
        onInput: (v) => {
          if (!host._textPopup) return;
          const clean = sanitizeValue(v);
          if (host._textPopup.value !== clean) {
            host._textPopup.value = clean;
            global.AudioSynth?.playClick?.();
            opts.onInputChanged?.(clean);
          }
        },
        onConfirm: () => host.confirmTextPopup?.(),
        onCancel: () => host.cancelTextPopup?.(),
        onKeyboardChange: () => {
          const box = host.containerNode?.children?.find?.(c => c.id === boxId);
          if (box) global.NammuMobileInputBar?.applyPopupOffset?.(box, host.engine || global.HexUIEngine);
        }
      });
      return;
    }

    let inp = document.getElementById(inputId);
    if (!inp) {
      inp = document.createElement('input');
      inp.id = inputId;
      inp.type = 'text';
      inp.autocomplete = 'off';
      Object.assign(inp.style, {
        position: 'fixed', opacity: '0', pointerEvents: 'none', left: '-999px', top: '0', fontSize: '16px'
      });
      document.body.appendChild(inp);
    }
    inp.maxLength = tp.maxLength || 18;
    inp.value = tp.value;
    inp.oninput = () => {
      if (!host._textPopup) return;
      const clean = sanitizeValue(inp.value);
      if (host._textPopup.value !== clean) {
        host._textPopup.value = clean;
        global.AudioSynth?.playClick?.();
        opts.onInputChanged?.(clean);
      }
      if (inp.value !== clean) inp.value = clean;
    };
    inp.focus();
  }

  function closeTextInputSilent(host, opts = {}) {
    if (host) host._textPopup = null;
    global.NammuMobileInputBar?.close?.();
    const idPrefix = opts.idPrefix || host?._uiIdPrefix || 'hub';
    if (typeof document !== 'undefined') {
      document.getElementById(`${idPrefix}-hidden-text-input`)?.blur?.();
    }
  }

  function mountTextPopup(host, opts = {}) {
    const { HexNode, HexTraits } = global;
    const tp = host?._textPopup;
    if (!HexNode || !HexTraits || !tp || !host?.containerNode) return null;

    const idPrefix = opts.idPrefix || host._uiIdPrefix || 'hub';
    const modalFlag = opts.modalFlag || host._uiModalFlag || 'isHubModal';
    const boxId = `${idPrefix}-txt-box`;

    const scrim = new HexNode({
      id: `${idPrefix}-txt-scrim`,
      position: { x: 0, y: 0 }, wBase: 960, hBase: 800, apex: 220, orientation: 'flat',
      style: { bgColor: '#000000', bgOpacity: 0.65, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
    });
    scrim[modalFlag] = true;
    scrim.addTrait(new HexTraits.ButtonTrait({
      hoverOutline: false, soundClick: false,
      onClick: () => host.cancelTextPopup?.()
    }));

    // Standard 733x380 outer frame matching Sigilverse/Nyx/Polyeris rename & room-code popups
    const box = new HexNode({
      id: boxId,
      position: { x: 0, y: 0 }, wBase: 733, hBase: 380, apex: 116, orientation: 'flat',
      style: {
        bgColor: 'rgba(5, 10, 20, 0.96)', bgOpacity: 0.96,
        innerHighlight: { enabled: true, color: '#10f000', sharpEdgeColor: '#10f000', spread: 8, intensity: 0.80, steps: 3 },
        outerHighlight: { enabled: false }
      }
    });
    box.isCustomSized = true;
    box[modalFlag] = true;
    box.addTrait(new HexTraits.ButtonTrait({
      hoverOutline: false, soundClick: false,
      onClick: () => host.confirmTextPopup?.()
    }));

    const rowY = 13, ySpacing = 64, subW = 740, subH = 100, subApex = 32, textY = 3;
    const makeSubPod = (id, y, w, bgCol, glowCol, spread, intensity, isInput) => {
      const pod = new HexNode({
        id, position: { x: 0, y }, wBase: w, hBase: subH, apex: subApex, orientation: 'flat',
        style: {
          bgColor: bgCol, bgOpacity: 1.0,
          innerHighlight: { enabled: true, color: glowCol, sharpEdgeColor: glowCol, spread, intensity, steps: 3 }
        }
      });
      pod.isSidebarButton = true;
      pod.addTrait(new HexTraits.ButtonTrait({ onClick: () => host._focusTextInput?.() }));
      pod.addTrait({
        name: `${id}-render`,
        render(ctx) {
          const curTp = host._textPopup;
          if (!curTp) return;
          if (isInput && curTp.uppercase) {
            const liveCol = String(curTp.value || '').length >= 4 ? '#4ade80' : '#38bdf8';
            pod.style.innerHighlight.color = liveCol;
            pod.style.innerHighlight.sharpEdgeColor = liveCol;
          }
          ctx.save();
          ctx.font = `400 44px ${getFontFamily()}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const rawTxt = isInput ? String(curTp.value || '') : String(curTp.title || 'Enter Name');
          const isPlaceholder = isInput && rawTxt.length === 0 && (curTp.uppercase || !!curTp.placeholder);
          const displayTxt = isPlaceholder ? (curTp.uppercase ? 'xxxx' : curTp.placeholder) : rawTxt;
          ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
          ctx.fillText(displayTxt, 0.5, textY + 0.5);
          ctx.fillStyle = isPlaceholder ? 'rgba(148, 163, 184, 0.55)' : (isInput ? '#ffffff' : '#e2e8f0');
          ctx.fillText(displayTxt, 0, textY);
          if (isInput && (Math.floor(Date.now() / 450) % 2 === 0)) {
            const curX = (isPlaceholder ? 0 : ctx.measureText(rawTxt).width) * 0.5 + 4;
            ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
            ctx.fillText('|', curX + 0.5, textY + 0.5);
            ctx.fillStyle = '#ffffff';
            ctx.fillText('|', curX, textY);
          }
          ctx.restore();
        }
      });
      return pod;
    };

    const isRoom = !!tp.uppercase;
    const btmCol = (isRoom && String(tp.value || '').length >= 4) ? '#4ade80' : '#38bdf8';
    box.addChild(makeSubPod(`${idPrefix}-txt-sub-top`, rowY - ySpacing, subW, 'rgba(15, 23, 42, 1.0)', '#953ffd', 6, 0.75, false));
    box.addChild(makeSubPod(`${idPrefix}-txt-sub-btm`, rowY + ySpacing, isRoom ? 240 : subW, 'rgba(20, 30, 55, 1.0)', btmCol, 8, 0.95, true));

    host.containerNode.addChild(scrim);
    host.containerNode.addChild(box);
    global.NammuMobileInputBar?.applyPopupOffset?.(box, host.engine || global.HexUIEngine);
    if (!tp.expanded && tp.originNode && global.TweenOrchestrator?.expandFrame) {
      tp.expanded = true;
      global.TweenOrchestrator.expandFrame(box, tp.originNode);
    }
    return { scrim, box };
  }

  // ==========================================================================
  // 3. EPIGENETIC SCROLLABLE PLAYER LIST & PASS-HOST PICKER STEM CELL
  // ==========================================================================
  function createPlayerListController(blueprint = {}) {
    const idPrefix = blueprint.idPrefix || 'hub';
    const dims = blueprint.dims || global.UIPodFactory?.DEFAULT_DIMS || {
      headerW: 640, headerH: 72, headerApex: 22, headerSpacing: 20,
      podW: 870, podH: 154, podApex: 42, podSpacing: 12
    };

    class PlayerListOverlayController {
      constructor() {
        this.active = false;
        this.frame = null;
        this.listTrait = null;
        this.originPos = null;
        this.opts = null;
      }

      isOpen() {
        return !!(this.active || this.frame?.animating);
      }

      toggle(opts = {}) {
        if (this.isOpen()) {
          this.close();
          return false;
        }
        return this.open(opts);
      }

      open(opts = {}) {
        const eng = global.HexUIEngine;
        const HexNode = global.HexNode;
        const HexTraits = global.HexTraits;
        if (!eng || !HexNode || !HexTraits) return false;
        if (typeof blueprint.isMatchReady === 'function' && !blueprint.isMatchReady()) return false;
        if (this.frame?.animating) return false;
        if (this.active) this.close({ immediate: true, silent: true, skipOnClose: true });

        const players = typeof blueprint.getPlayers === 'function' ? blueprint.getPlayers() : [];
        if (!Array.isArray(players) || !players.length) return false;

        this.opts = opts || {};
        const title = this.opts.title || 'Players';
        const origin = this.opts.originNode || blueprint.defaultOrigin || 'self';
        this.originPos = global.TweenOrchestrator?.getOriginPoint?.(origin, 0, 0) || 'self';

        const frame = new HexNode({
          id: `${idPrefix}-player-list-frame`,
          position: { x: 0, y: 0 }, wBase: 960, hBase: 800, apex: 220,
          orientation: 'flat', clipContent: true,
          style: makeStyle('#10f000', 'rgba(5, 10, 20, 0.98)', false, 1.0)
        });
        frame.isCustomSized = true;
        frame.contentAlpha = 0.0;

        const created = global.UIPodFactory?.createScrollList
          ? global.UIPodFactory.createScrollList(frame, { dims, idPrefix: `${idPrefix}-plist` })
          : null;
        if (!created) return false;
        const { listContainer, listTrait } = created;

        const header = global.UIPodFactory.createHeaderPod(null, title, {
          dims, idPrefix: `${idPrefix}-plist`, frame
        });
        listContainer.addChild(header);

        for (let i = 0; i < players.length; i++) {
          listContainer.addChild(this._createCard(frame, players[i], i, this.opts));
        }

        listTrait.layoutChildren();

        this.frame = frame;
        this.listTrait = listTrait;
        this.active = true;
        eng.setStudioOverlay?.(frame);
        frame.visible = true;

        if (!opts.immediate && global.TweenOrchestrator?.expandFrame) {
          global.TweenOrchestrator.expandFrame(frame, this.originPos);
        } else {
          frame.contentAlpha = 1.0;
        }
        if (!opts.silent) global.AudioSynth?.playClick?.();
        blueprint.onSyncHUD?.();
        return true;
      }

      _createCard(parentFrame, player, idx, opts = {}) {
        const HexNode = global.HexNode;
        const HexTraits = global.HexTraits;
        const selectMode = !!opts.selectMode;
        const isSelectable = selectMode
          ? !!(typeof opts.isPlayerSelectable === 'function' ? opts.isPlayerSelectable(player, idx) : true)
          : false;

        const isHighlightedNow = () => {
          if (selectMode) return !!(typeof opts.isHighlighted === 'function' && opts.isHighlighted(player, idx));
          if (typeof blueprint.isActiveTurn === 'function') return !!blueprint.isActiveTurn(player, idx);
          return false;
        };

        const cardStyle = typeof blueprint.getCardStyle === 'function'
          ? blueprint.getCardStyle(player, idx, { selectMode, isSelectable, highlighted: isHighlightedNow() })
          : {};

        const resolveOuterColor = (hi) => {
          if (typeof blueprint.resolveOuterColor === 'function') {
            return blueprint.resolveOuterColor(player, idx, { selectMode, isSelectable, highlighted: hi });
          }
          return hi ? '#ff9214' : (selectMode ? (isSelectable ? '#3d6eff' : '#64748b') : '#10f000');
        };

        const initHi = isHighlightedNow();
        const pod = new HexNode({
          id: `${idPrefix}-plist-card-${idx}`,
          wBase: dims.podW, hBase: dims.podH, apex: dims.podApex,
          orientation: 'flat', inert: !isSelectable,
          style: makeStyle(resolveOuterColor(initHi), cardStyle.outerBg || 'rgba(7, 12, 24, 0.93)', initHi)
        });
        if (selectMode && isSelectable) pod.isSidebarButton = true;
        if (selectMode && !isSelectable) pod.ghost = true;

        pod.addTrait({
          name: `${idPrefix}-plist-frame-sync-${idx}`,
          update() {
            const hi = isHighlightedNow();
            const col = resolveOuterColor(hi);
            pod.style.innerHighlight.color = col;
            pod.style.innerHighlight.sharpEdgeColor = col;
            pod.style.outerHighlight.enabled = hi;
            if (hi) {
              pod.style.outerHighlight.color = col;
              pod.style.outerHighlight.sharpEdgeColor = col;
            }
          }
        });

        if (selectMode && isSelectable && HexTraits?.ButtonTrait) {
          pod.addTrait(new HexTraits.ButtonTrait({
            hoverGlowColor: '#ff9214',
            onClick: () => {
              if (typeof opts.onSelectPlayer === 'function') opts.onSelectPlayer(player, idx);
            }
          }));
        }

        const nameW = 530, tagW = 230, gap = 54, total = nameW + gap + tagW;
        const leftX = -total * 0.5 + nameW * 0.5;
        const rightX = total * 0.5 - tagW * 0.5;
        const label = typeof blueprint.getPlayerLabel === 'function'
          ? blueprint.getPlayerLabel(player, idx)
          : `P${idx + 1}: Player`;

        const leftPod = new HexNode({
          id: `${idPrefix}-plist-lsub-${idx}`,
          position: { x: leftX, y: 0 }, wBase: nameW, hBase: 72, apex: 20,
          orientation: 'flat', inert: true,
          style: makeStyle(cardStyle.leftBorder || '#3d6eff', cardStyle.leftBg || 'rgba(15, 23, 42, 1.0)')
        });
        leftPod.addTrait({
          name: `${idPrefix}-plist-ltxt-${idx}`,
          render(ctx) {
            const a = (parentFrame.contentAlpha ?? 1.0) * (cardStyle.alphaMult ?? 1.0);
            ctx.save();
            ctx.globalAlpha *= a;
            ctx.font = `400 32px ${getFontFamily()}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = cardStyle.leftText || '#ffffff';
            ctx.fillText(label, 0, 2, cardStyle.maxLeftW || 300);
            if (typeof blueprint.renderLeftFlanks === 'function') {
              blueprint.renderLeftFlanks(ctx, player, idx, a);
            }
            ctx.restore();
          }
        });

        const rightPod = new HexNode({
          id: `${idPrefix}-plist-rsub-${idx}`,
          position: { x: rightX, y: 0 }, wBase: tagW, hBase: 72, apex: 20,
          orientation: 'flat', inert: true,
          style: makeStyle(cardStyle.rightBorder || '#3d6eff', cardStyle.rightBg || 'rgba(15, 23, 42, 1.0)')
        });
        rightPod.addTrait({
          name: `${idPrefix}-plist-rtxt-${idx}`,
          render(ctx) {
            const txt = typeof opts.getRightTag === 'function'
              ? String(opts.getRightTag(player, idx) ?? '')
              : (typeof blueprint.getRightTag === 'function' ? String(blueprint.getRightTag(player, idx) ?? '') : '');
            ctx.save();
            ctx.globalAlpha *= (parentFrame.contentAlpha ?? 1.0) * (cardStyle.alphaMult ?? 1.0);
            ctx.font = `400 ${cardStyle.rightFontSize || 32}px ${getFontFamily()}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = cardStyle.rightText || '#ffffff';
            ctx.fillText(txt, 0, 2, 180);
            ctx.restore();
          }
        });

        pod.addChild(leftPod);
        pod.addChild(rightPod);
        return pod;
      }

      handleArrow(dir) {
        if (!this.active || !this.listTrait) return;
        if (dir === 'up') this.listTrait.scrollBy(166, false);
        else if (dir === 'down') this.listTrait.scrollBy(-166, false);
      }

      close(closeOpts = {}) {
        if (!this.active && !this.frame) return;
        const node = this.frame;
        const openOpts = this.opts || {};
        const originPos = this.originPos || 'self';
        this.active = false;
        this.opts = null;
        this.originPos = null;
        this.listTrait = null;

        if (node?.animating) {
          global.TweenOrchestrator?.cancel?.(`frame_trans_${node.id}`);
          node.animating = false;
        }

        const finish = () => {
          if (node) {
            node.visible = false;
            node.children = [];
          }
          if (this.frame === node) this.frame = null;
          if (global.HexUIEngine?.studioOverlay === node) {
            global.HexUIEngine.setStudioOverlay(closeOpts.restoreOverlay ?? openOpts.restoreOverlay ?? null);
          }
          if (typeof openOpts.onClose === 'function' && !closeOpts.skipOnClose) {
            openOpts.onClose();
          }
          blueprint.onSyncHUD?.();
          if (typeof closeOpts.onComplete === 'function') closeOpts.onComplete();
        };

        if (!closeOpts.silent) global.AudioSynth?.playClick?.();
        if (!closeOpts.immediate && node && node.visible && global.TweenOrchestrator?.collapseFrame) {
          global.TweenOrchestrator.collapseFrame(node, originPos, { onComplete: finish });
        } else {
          finish();
        }
      }
    }

    return new PlayerListOverlayController();
  }

  const UIModalKit = {
    WIDE_CHARS,
    DEFAULT_MAX_WEIGHT,
    getWeightedLength,
    clampWeightedName,
    mountConfirmModal,
    focusTextInput,
    closeTextInputSilent,
    mountTextPopup,
    createPlayerListController
  };

  global.UIModalKit = UIModalKit;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('UI_Modal_Kit', UIModalKit);
})(typeof window !== 'undefined' ? window : this);
