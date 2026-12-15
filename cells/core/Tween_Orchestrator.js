/**
 * @fileoverview cells/core/Tween_Orchestrator.js - Universal Canvas 2D Tween Clock & Frame Transitions
 * @description Coordinates parametric easing, step-quantization, tween lifecycle, node origin
 * resolution, and 2-stage holographic expandFrame / collapseFrame / crossFadeContent animations.
 */

(function(global) {
  'use strict';

  const EASING = {
    linear: t => t,
    easeInQuad: t => t * t,
    easeOutQuad: t => t * (2 - t),
    easeInOutQuad: t => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
    easeInCubic: t => t * t * t,
    easeOutCubic: t => (--t) * t * t + 1,
    easeInOutCubic: t => (t < 0.5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1),
    easeOutBack: t => {
      const c1 = 1.70158, c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    },
    easeOutElastic: t => {
      if (t === 0 || t === 1) return t;
      return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
    }
  };

  class TweenOrchestratorClass {
    constructor() {
      this.tweens = [];
      this.idCounter = 0;
      this.defaultSteps = null;
    }

    quantize(t, steps) {
      if (!steps || steps <= 0) return t;
      return Math.min(1.0, Math.floor(t * steps) / steps);
    }

    getEasing(name) {
      if (typeof name === 'function') return name;
      return EASING[name] || EASING.easeOutCubic;
    }

    add(options = {}) {
      const id = options.id || `tw_${++this.idCounter}`;
      this.cancel(id);

      const duration = Math.max(16, options.duration || 300);
      const easingFn = this.getEasing(options.easing);
      const steps = (options.steps !== undefined) ? options.steps : this.defaultSteps;

      const isObject = typeof options.from === 'object' && options.from !== null;
      const from = isObject ? { ...options.from } : (options.from ?? 0);
      const to = isObject ? { ...options.to } : (options.to ?? 1);

      const tween = {
        id, from, to, isObject, duration,
        elapsed: 0, easingFn, steps,
        onUpdate: options.onUpdate || null,
        onComplete: options.onComplete || null,
        finished: false
      };

      this.tweens.push(tween);
      return id;
    }

    to(target, duration, props, options = {}) {
      if (!target) return null;
      const from = {};
      const to = {};
      for (const k in props) {
        if (target[k] !== undefined) {
          from[k] = target[k];
          to[k] = props[k];
        }
      }
      const opt = { ...options, from, to, duration };
      const userOnUpdate = opt.onUpdate;
      opt.onUpdate = (curr, rawT, easedT) => {
        for (const k in curr) target[k] = curr[k];
        if (userOnUpdate) userOnUpdate(curr, rawT, easedT);
      };
      return this.add(opt);
    }

    cancel(id) {
      if (!id) return;
      const idx = this.tweens.findIndex(tw => tw.id === id);
      if (idx !== -1) this.tweens.splice(idx, 1);
    }

    cancelAll() {
      this.tweens = [];
    }

    update(dt) {
      if (this.tweens.length === 0) return;
      const dtMs = dt * 1000;

      for (let i = this.tweens.length - 1; i >= 0; i--) {
        const tw = this.tweens[i];
        tw.elapsed += dtMs;
        const rawT = Math.min(1.0, tw.elapsed / tw.duration);
        const steppedT = this.quantize(rawT, tw.steps);
        const easedT = tw.easingFn(steppedT);

        let currVal;
        if (tw.isObject) {
          currVal = {};
          for (const k in tw.to) {
            const f = tw.from[k] ?? 0;
            const t = tw.to[k];
            currVal[k] = f + (t - f) * easedT;
          }
        } else {
          currVal = tw.from + (tw.to - tw.from) * easedT;
        }

        if (typeof tw.onUpdate === 'function') {
          try {
            tw.onUpdate(currVal, rawT, easedT);
          } catch (err) {
            console.error(`TweenOrchestrator [${tw.id}] onUpdate error:`, err);
          }
        }

        if (rawT >= 1.0) {
          tw.finished = true;
          this.tweens.splice(i, 1);
          if (typeof tw.onComplete === 'function') {
            try {
              tw.onComplete();
            } catch (err) {
              console.error(`TweenOrchestrator [${tw.id}] onComplete error:`, err);
            }
          }
        }
      }
    }

    getActiveCount() {
      return this.tweens.length;
    }

    getOriginPoint(nodeOrId, defaultX = 0, defaultY = 0) {
      if (!nodeOrId) nodeOrId = global.HexUIEngine?.lastClickedNode;
      if (!nodeOrId) return { x: defaultX, y: defaultY };
      if (typeof nodeOrId.x === 'number' && typeof nodeOrId.y === 'number') {
        return { x: nodeOrId.x, y: nodeOrId.y };
      }
      let node = null;
      if (typeof nodeOrId === 'string') {
        node = global.HexUIEngine?.findNodeById?.(nodeOrId);
      } else if (typeof nodeOrId === 'object' && nodeOrId.worldMatrix) {
        node = nodeOrId;
      }
      if (node) {
        if (!node.worldMatrix || (node.worldMatrix[4] === 0 && node.worldMatrix[5] === 0 && node.parent)) {
          if (global.HexUIEngine?.root?.updateTransforms) global.HexUIEngine.root.updateTransforms();
        }
        if (node.worldMatrix) {
          return { x: node.worldMatrix[4], y: node.worldMatrix[5] };
        }
      }
      return { x: defaultX, y: defaultY };
    }

    expandFrame(containerNode, origin, options = {}) {
      if (!containerNode) return;
      const tuning = global.AnimationTuningLab?.config || {};
      const viewW = global.HexUIEngine?.viewWidth || (typeof window !== 'undefined' ? window.innerWidth : 1920);
      const viewH = global.HexUIEngine?.viewHeight || (typeof window !== 'undefined' ? window.innerHeight : 911);
      const isSubFrame = containerNode.parent && containerNode.parent !== global.HexUIEngine?.root;
      const baseTargetX = isSubFrame ? 0 : viewW * 0.5;
      const baseTargetY = isSubFrame ? 0 : viewH * 0.5;
      const targetX = options.targetX ?? (baseTargetX + (containerNode.offsetX || 0));
      const targetY = options.targetY ?? baseTargetY;
      const inPlace = origin === 'self' || options.inPlace;
      const pm = containerNode.parent?.worldMatrix;
      const defScreenX = pm ? (pm[0] * targetX + pm[2] * targetY + pm[4]) : targetX;
      const defScreenY = pm ? (pm[1] * targetX + pm[3] * targetY + pm[5]) : targetY;
      const screenOrigin = inPlace ? { x: targetX, y: targetY } : this.getOriginPoint(origin, defScreenX, defScreenY);

      let localOrigin = screenOrigin;
      if (!inPlace && containerNode.parent && typeof containerNode.parent.screenToLocal === 'function') {
        localOrigin = containerNode.parent.screenToLocal(screenOrigin.x, screenOrigin.y);
      }

      const startScale = options.startScale ?? 0.005;
      const targetScale = options.targetScale ?? 1.0;
      const duration = options.duration ?? tuning.menuDuration ?? 360;
      const steps = (options.steps !== undefined) ? options.steps : ((tuning.menuSteps > 0) ? tuning.menuSteps : this.defaultSteps);

      const decelPower = (tuning.shrinkDecel !== undefined && tuning.shrinkDecel > 0) ? tuning.shrinkDecel : 2;
      const decelEasing = (t) => 1 - Math.pow(1 - t, decelPower);
      const easing = options.easing || (tuning.menuEasing && tuning.menuEasing !== 'easeOutCubic' && tuning.menuEasing !== 'easeInQuad' ? this.getEasing(tuning.menuEasing) : decelEasing);
      const contentFadeDur = options.contentFadeDuration ?? 100;

      this.cancel(`frame_trans_${containerNode.id}`);

      containerNode.visible = true;
      containerNode.animating = true;
      containerNode.position.x = localOrigin.x;
      containerNode.position.y = localOrigin.y;
      containerNode.scale = startScale;
      containerNode.alpha = 1.0;
      containerNode.contentAlpha = 0.0;
      if (typeof containerNode.invalidateCache === 'function') containerNode.invalidateCache();
      containerNode.updateTransforms?.();

      this.add({
        id: `frame_trans_${containerNode.id}`,
        from: { x: localOrigin.x, y: localOrigin.y, scale: startScale, alpha: 0.0 },
        to: { x: targetX, y: targetY, scale: targetScale, alpha: 1.0 },
        duration, easing, steps,
        onUpdate: (val) => {
          containerNode.position.x = val.x;
          containerNode.position.y = (options.targetY !== undefined) ? val.y : (val.y + (containerNode.offsetY || 0) * val.alpha);
          containerNode.scale = val.scale;
          if (options.concurrentFade || options.syncParentFade) {
            containerNode.contentAlpha = val.alpha;
            const pf = options.parentFrame || (typeof options.getParentFrame === 'function' ? options.getParentFrame() : null);
            if (pf) pf.contentAlpha = 1.0 - val.alpha;
          }
        },
        onComplete: () => {
          containerNode.position.x = targetX;
          containerNode.position.y = (options.targetY !== undefined) ? targetY : (baseTargetY + (containerNode.offsetY || 0));
          containerNode.scale = targetScale;
          containerNode.alpha = 1.0;
          if (options.concurrentFade || options.syncParentFade) {
            containerNode.contentAlpha = 1.0;
            const pf = options.parentFrame || (typeof options.getParentFrame === 'function' ? options.getParentFrame() : null);
            if (pf) pf.contentAlpha = 0.0;
            containerNode.animating = false;
            if (typeof options.onComplete === 'function') options.onComplete();
            return;
          }

          this.add({
            id: `frame_trans_${containerNode.id}`,
            from: 0.0, to: 1.0,
            duration: contentFadeDur, easing: 'linear', steps,
            onUpdate: (val) => {
              containerNode.contentAlpha = val;
              const pf = options.parentFrame || (typeof options.getParentFrame === 'function' ? options.getParentFrame() : null);
              if (pf) pf.contentAlpha = 1.0 - val;
            },
            onComplete: () => {
              containerNode.contentAlpha = 1.0;
              const pf = options.parentFrame || (typeof options.getParentFrame === 'function' ? options.getParentFrame() : null);
              if (pf) pf.contentAlpha = 0.0;
              containerNode.animating = false;
              if (typeof options.onComplete === 'function') options.onComplete();
            }
          });
        }
      });
    }

    collapseFrame(containerNode, origin, options = {}) {
      if (!containerNode) {
        if (typeof options.onComplete === 'function') options.onComplete();
        return;
      }
      if (typeof options.beforeFade === 'function') options.beforeFade();
      const tuning = global.AnimationTuningLab?.config || {};
      const viewW = global.HexUIEngine?.viewWidth || (typeof window !== 'undefined' ? window.innerWidth : 1920);
      const viewH = global.HexUIEngine?.viewHeight || (typeof window !== 'undefined' ? window.innerHeight : 911);
      const isSubFrame = containerNode.parent && containerNode.parent !== global.HexUIEngine?.root;
      const baseTargetX = isSubFrame ? 0 : viewW * 0.5;
      const baseTargetY = isSubFrame ? 0 : viewH * 0.5;
      const targetX = options.targetX ?? (baseTargetX + (containerNode.offsetX || 0));
      const targetY = options.targetY ?? baseTargetY;
      const effectiveOrigin = (typeof options.getOrigin === 'function') ? options.getOrigin() : origin;
      const inPlace = effectiveOrigin === 'self' || options.inPlace;
      const pm = containerNode.parent?.worldMatrix;
      const defScreenX = pm ? (pm[0] * targetX + pm[2] * targetY + pm[4]) : targetX;
      const defScreenY = pm ? (pm[1] * targetX + pm[3] * targetY + pm[5]) : targetY;
      const screenOrigin = inPlace ? { x: targetX, y: targetY } : this.getOriginPoint(effectiveOrigin, defScreenX, defScreenY);

      let localOrigin = screenOrigin;
      if (!inPlace && containerNode.parent && typeof containerNode.parent.screenToLocal === 'function') {
        localOrigin = containerNode.parent.screenToLocal(screenOrigin.x, screenOrigin.y);
      }

      const endScale = options.endScale ?? 0.005;
      const duration = options.duration ?? tuning.menuDuration ?? 360;
      const steps = (options.steps !== undefined) ? options.steps : ((tuning.menuSteps > 0) ? tuning.menuSteps : this.defaultSteps);

      const decelPower = (tuning.shrinkDecel !== undefined && tuning.shrinkDecel > 0) ? tuning.shrinkDecel : 2;
      const decelEasing = (t) => 1 - Math.pow(1 - t, decelPower);
      const easing = options.easing || decelEasing;
      const contentFadeDur = options.contentFadeDuration ?? 80;

      this.cancel(`frame_trans_${containerNode.id}`);
      containerNode.animating = true;
      containerNode.alpha = 1.0;

      const runShrink = (startAlpha = 0.0) => {
        const curX = containerNode.position.x, curY = containerNode.position.y, curScale = containerNode.scale;
        this.add({
          id: `frame_trans_${containerNode.id}`,
          from: { x: curX, y: curY, scale: curScale, alpha: startAlpha },
          to: { x: localOrigin.x, y: localOrigin.y, scale: endScale, alpha: 0.0 },
          duration, easing, steps,
          onUpdate: (val) => {
            containerNode.position.x = val.x;
            containerNode.position.y = val.y;
            containerNode.scale = val.scale;
            if (options.concurrentFade || options.syncParentFade) {
              containerNode.contentAlpha = val.alpha;
              const pf = options.parentFrame || (typeof options.getParentFrame === 'function' ? options.getParentFrame() : null);
              if (pf) pf.contentAlpha = 1.0 - val.alpha;
            }
          },
          onComplete: () => {
            containerNode.visible = false;
            containerNode.scale = 1.0;
            containerNode.alpha = 1.0;
            containerNode.position.x = targetX;
            containerNode.position.y = targetY;
            containerNode.contentAlpha = 1.0;
            containerNode.animating = false;
            const pf = options.parentFrame || (typeof options.getParentFrame === 'function' ? options.getParentFrame() : null);
            if (pf) pf.contentAlpha = 1.0;
            if (typeof options.onComplete === 'function') options.onComplete();
          }
        });
      };

      if (options.concurrentFade || options.syncParentFade) {
        const pf = options.parentFrame || (typeof options.getParentFrame === 'function' ? options.getParentFrame() : null);
        if (pf) pf.contentAlpha = 0.0;
        runShrink(containerNode.contentAlpha !== undefined ? containerNode.contentAlpha : 1.0);
        return;
      }

      const startAlpha = containerNode.contentAlpha !== undefined ? containerNode.contentAlpha : 1.0;
      this.add({
        id: `frame_trans_${containerNode.id}`,
        from: startAlpha, to: 0.0,
        duration: contentFadeDur, easing: 'linear', steps,
        onUpdate: (val) => {
          containerNode.contentAlpha = val;
          const pf = options.parentFrame || (typeof options.getParentFrame === 'function' ? options.getParentFrame() : null);
          if (pf) pf.contentAlpha = 1.0 - val;
        },
        onComplete: () => {
          containerNode.contentAlpha = 0.0;
          const pf = options.parentFrame || (typeof options.getParentFrame === 'function' ? options.getParentFrame() : null);
          if (pf) pf.contentAlpha = 1.0;
          runShrink(0.0);
        }
      });
    }

    crossFadeContent(containerNode, swapCallback, options = {}) {
      if (!containerNode) {
        if (typeof swapCallback === 'function') swapCallback();
        if (typeof options.onComplete === 'function') options.onComplete();
        return;
      }
      const tuning = global.AnimationTuningLab?.config || {};
      const fadeOutDur = options.fadeOutDuration ?? 75;
      const fadeInDur = options.fadeInDuration ?? 95;
      const steps = (options.steps !== undefined) ? options.steps : ((tuning.menuSteps > 0) ? tuning.menuSteps : this.defaultSteps);

      this.cancel(`fade_${containerNode.id}`);
      containerNode.animating = true;

      this.add({
        id: `fade_${containerNode.id}`,
        from: containerNode.contentAlpha !== undefined ? containerNode.contentAlpha : 1.0,
        to: 0.0,
        duration: fadeOutDur, easing: 'linear', steps,
        onUpdate: (val) => { containerNode.contentAlpha = val; },
        onComplete: () => {
          containerNode.contentAlpha = 0.0;
          if (typeof swapCallback === 'function') {
            try { swapCallback(); } catch (err) { console.error('crossFadeContent swap error:', err); }
          }
          this.add({
            id: `fade_${containerNode.id}`,
            from: 0.0, to: 1.0,
            duration: fadeInDur, easing: 'linear', steps,
            onUpdate: (val) => { containerNode.contentAlpha = val; },
            onComplete: () => {
              containerNode.contentAlpha = 1.0;
              containerNode.animating = false;
              if (typeof options.onComplete === 'function') options.onComplete();
            }
          });
        }
      });
    }
  }

  const instance = new TweenOrchestratorClass();
  global.TweenOrchestratorClass = TweenOrchestratorClass;
  global.TweenOrchestrator = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Tween_Orchestrator', instance);
})(typeof window !== 'undefined' ? window : this);
