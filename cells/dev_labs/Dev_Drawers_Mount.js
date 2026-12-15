/**
 * @fileoverview cells/Dev_Drawers_Mount.js - Conditional Dev Drawers Markup & Tuning Lab Loader
 * @description Loaded ONLY when dev_drawers.js sets window.__NAMMU_DEV_DRAWERS__ = true.
 * Injects the Metrics & Tuning drawer DOM, binds telemetry element refs onto the shared dom bag,
 * and loads Hub-level tuning lab scripts without adding any weight to tester/release builds.
 */

(function(global) {
  'use strict';

  const DEV_DRAWERS_HTML = `
  <!-- TOP LAUNCHERS: METRICS (LEFT) & TUNING (RIGHT) -->
  <button class="hud-btn drawer-launcher dock-left active" id="btn-toggle-metrics" title="Toggle Metrics Drawer">
    <span>⚡</span> Metrics
  </button>
  <button class="hud-btn drawer-launcher dock-right" id="btn-toggle-tuning" title="Toggle Tuning Drawer">
    <span>⚙</span> Tuning
  </button>

  <!-- METRICS DRAWER (DEFAULT: LEFT & OPEN) -->
  <aside id="metrics-drawer" class="hud-drawer dock-left">
    <div class="drawer-header">
      <div class="drawer-title">⚡ Silicon Telemetry</div>
      <button class="hud-btn btn-swap-drawers" style="padding: 3px 8px; font-size: 10px; background: rgba(56, 189, 248, 0.12); border-color: rgba(56, 189, 248, 0.3);" title="Swap Drawer Sides">
        <span>⇋</span> <span class="lbl-swap-side">Swap Sides</span>
      </button>
    </div>

    <div class="control-group">
      <div class="group-title">Hardware Silicon &amp; Memory Telemetry</div>

      <div class="telemetry-box">
        <div class="tele-row">
          <div class="tele-label-row">
            <span class="tele-label">💻 System RAM Heap:</span>
            <span class="tele-val val-cyan" id="lbl-ram-val">45.0 MB / 2,048 MB (2.2%)</span>
          </div>
          <div class="tele-bar-bg">
            <div class="tele-bar-fill fill-ram" id="bar-ram" style="width: 2.2%;"></div>
          </div>
        </div>

        <div class="tele-row">
          <div class="tele-label-row">
            <span class="tele-label">🎮 GPU Hardware VRAM:</span>
            <span class="tele-val val-green" id="lbl-vram-val">18.4 MB / 2,048 MB (0.9%)</span>
          </div>
          <div class="tele-bar-bg">
            <div class="tele-bar-fill fill-vram" id="bar-vram" style="width: 0.9%;"></div>
          </div>
        </div>
      </div>

      <div class="tele-subpanel" style="border-left: 3px solid #38bdf8;">
        <div class="tele-label-row">
          <span class="tele-label">⚡ Actual Render FPS:</span>
          <span class="tele-val val-green" id="lbl-actual-fps" style="font-weight: 700; font-size: 13px;">60 FPS</span>
        </div>
        <div class="tele-bar-bg">
          <div class="tele-bar-fill fill-gpu" id="bar-actual-fps" style="width: 50%;"></div>
        </div>
        <div class="metric-subrow">
          <span class="tele-sublabel">⏱️ Frame Delta Time:</span>
          <span class="tele-val val-cyan" id="lbl-actual-interval">16.6 ms</span>
        </div>
        <div class="metric-subrow">
          <span class="tele-sublabel">🎯 Baseline Refresh:</span>
          <span class="tele-val val-purple" id="lbl-refresh-baseline">60.0 Hz Target</span>
        </div>
      </div>

      <div class="tele-subpanel">
        <div class="tele-label-row">
          <span class="tele-label">💻 CPU Frame Execution:</span>
          <span class="tele-val val-green" id="lbl-cpu-load">4.8% Used (95.2% Free)</span>
        </div>
        <div class="tele-bar-bg">
          <div class="tele-bar-fill fill-cpu" id="bar-cpu-load" style="width: 4.8%;"></div>
        </div>
        <div class="metric-subrow">
          <span class="tele-sublabel">⏱️ CPU Exec Time:</span>
          <span class="tele-val val-cyan" id="lbl-cpu-time">0.800 ms / 16.7 ms</span>
        </div>
        <div class="metric-subrow">
          <span class="tele-sublabel">🚀 CPU Capacity:</span>
          <span class="tele-val val-green" id="lbl-cpu-fps">~1,250+ FPS</span>
        </div>
      </div>

      <div class="tele-subpanel">
        <div class="tele-label-row">
          <span class="tele-label">🎮 GPU Silicon Raster:</span>
          <span class="tele-val val-green" id="lbl-gpu-load">~6.5% Used (93.5% Free)</span>
        </div>
        <div class="tele-bar-bg">
          <div class="tele-bar-fill fill-gpu" id="bar-gpu-load" style="width: 6.5%;"></div>
        </div>
        <div class="metric-subrow">
          <span class="tele-sublabel">⚡ GPU Raster Time:</span>
          <span class="tele-val val-green" id="lbl-gpu-time">~1.100 ms / 16.7 ms</span>
        </div>
        <div class="metric-subrow">
          <span class="tele-sublabel">🎯 True GPU Capacity:</span>
          <span class="tele-val val-cyan" id="lbl-gpu-fps">~900+ FPS</span>
        </div>
        <div class="metric-subrow">
          <span class="tele-sublabel">🔍 Profiler Engine:</span>
          <span class="tele-val val-purple" id="lbl-gpu-method">Hardware Silicon Query</span>
        </div>
      </div>
    </div>
  </aside>

  <!-- TUNING DRAWER (DEFAULT: RIGHT & CLOSED) -->
  <aside id="tuning-drawer" class="hud-drawer dock-right collapsed">
    <div class="drawer-header">
      <div class="drawer-title">⚙ Tuning Lab</div>
      <button class="hud-btn btn-swap-drawers" style="padding: 3px 8px; font-size: 10px; background: rgba(56, 189, 248, 0.12); border-color: rgba(56, 189, 248, 0.3);" title="Swap Drawer Sides">
        <span>⇋</span> <span class="lbl-swap-side">Swap Sides</span>
      </button>
    </div>

    <div class="drawer-tabs">
      <button class="drawer-tab-btn active" data-tab="tab-ui-frames">📐 Frames</button>
      <button class="drawer-tab-btn" data-tab="tab-board-edit">🛠️ Edit</button>
      <button class="drawer-tab-btn" data-tab="tab-promo-tuning">👑 Promo</button>
      <button class="drawer-tab-btn" data-tab="tab-match-log">📜 Moves</button>
    </div>

    <div id="tab-ui-frames" class="drawer-tab-pane active">
      <div class="control-group">
        <div class="group-title">📐 UI Frame Telemetry</div>
        <p style="font-size: 11px; color: #94a3b8; margin: 0 0 10px 0; line-height: 1.4;">
          Real-time geometry and live layout coordinates of all HUD frames and gaps.
        </p>
        <div id="ui-frames-inspector-box" style="font-family: monospace; font-size: 11px; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(56, 189, 248, 0.2); border-radius: 6px; padding: 10px; color: #38bdf8; line-height: 1.6; margin-bottom: 12px; white-space: pre-wrap;">Loading live geometry...</div>
        <button id="btn-copy-ui-frames-config" class="btn-action-primary" style="margin-top: 0; width: 100%; justify-content: center;" title="Copy UI Frame Geometry as JSON to Clipboard">
          📋 Copy Frame Config (JSON)
        </button>
      </div>
    </div>

    <div id="tab-board-edit" class="drawer-tab-pane">
      <div class="tuning-section">
        <div class="tuning-section-title">Board Edit Sandbox</div>
        <button id="btn-edit-toggle" class="hud-btn" style="width: 100%; justify-content: center; padding: 8px 10px; font-weight: 600;">
          Activate Edit Mode
        </button>
      </div>
      <div class="tuning-section">
        <div class="tuning-section-title">Cursor Enchantments</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
          <button id="btn-edit-ench-burn" class="hud-btn" style="justify-content: center;">🔥 Burn</button>
          <button id="btn-edit-ench-phase" class="hud-btn" style="justify-content: center;">🌀 Phase</button>
          <button id="btn-edit-ench-lock" class="hud-btn" style="justify-content: center;">🔒 Lock</button>
          <button id="btn-edit-ench-weave" class="hud-btn" style="justify-content: center;">🕸️ Weave</button>
        </div>
      </div>
      <div class="tuning-section">
        <div class="tuning-section-title">Board Tools</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px;">
          <button id="btn-edit-tool-arch" class="hud-btn" style="justify-content: center;">⚡ Arch</button>
          <button id="btn-edit-tool-erase" class="hud-btn" style="justify-content: center;">🧹 Erase</button>
          <button id="btn-edit-tool-sigil" class="hud-btn" style="justify-content: center;">✨ Sigil</button>
        </div>
      </div>
      <div class="tuning-section">
        <div id="board-edit-status-box" style="font-family: monospace; font-size: 11px; line-height: 1.4; padding: 8px; border-radius: 6px; background: rgba(15, 23, 42, 0.75); border: 1px solid rgba(148, 163, 184, 0.25); color: #e2e8f0;">
          Edit Mode: OFF
        </div>
      </div>
    </div>

    <div id="tab-promo-tuning" class="drawer-tab-pane">
      <div class="control-group">
        <div id="promo-tuning-controls-container"></div>
        <div style="margin-top: 14px;">
          <button id="btn-copy-promo-tuning-config" class="btn-action-primary" style="margin-top: 0; width: 100%; justify-content: center;" title="Copy Promotion Pop-up Configuration as JSON to Clipboard">
            📋 Copy Promo Config (JSON)
          </button>
        </div>
      </div>
    </div>

    <div id="tab-match-log" class="drawer-tab-pane">
      <div class="control-group">
        <div class="group-title" style="display:flex; justify-content:space-between; align-items:center;">
          <span>📜 Polyeris Match Moves</span>
          <button id="btn-refresh-match-log" class="hud-btn" style="padding:2px 8px; font-size:10px;" title="Refresh live match move log">↻ Refresh</button>
        </div>
        <div id="match-log-status-badge" style="font-family:monospace; font-size:11px; color:#38bdf8; margin:4px 0 8px 0;">No active match</div>
        <div id="match-log-preview-box" style="font-family:monospace; font-size:10.5px; background:rgba(15, 23, 42, 0.78); border:1px solid rgba(56, 189, 248, 0.25); border-radius:6px; padding:8px; color:#e2e8f0; line-height:1.45; max-height:290px; overflow-y:auto; white-space:pre-wrap; word-break:break-word; margin-bottom:10px;">Start a Polyeris match to view moves...</div>
        <button id="btn-copy-match-log-text" class="btn-action-primary" style="margin-top:0; width:100%; justify-content:center;" title="Copy readable turn-by-turn move log and recruit/capture summary">
          📋 Copy Match Moves (Text)
        </button>
        <button id="btn-copy-match-log-json" class="hud-btn" style="margin-top:6px; width:100%; justify-content:center; padding:6px 10px; font-size:11px;" title="Copy lossless FlipBook JSON payload for deep forensic replay">
          📦 Copy Full Replay (JSON)
        </button>
      </div>
    </div>
  </aside>`;

  const HUB_DEV_SCRIPTS = [
    'cells/dev_labs/Polyeris_Promo_Tuning_Lab.js',
    'cells/dev_labs/Polyeris_Match_Log_Lab.js',
    'cells/dev_labs/Tuning_Drawer_Lab.js'
  ];

  const DevDrawersMount = {
    mounted: false,

    async mount(state, dom, loader) {
      if (this.mounted || !global.__NAMMU_DEV_DRAWERS__ || typeof document === 'undefined') return false;
      this.mounted = true;

      document.body.classList.add('dev-drawers-enabled');
      if (!document.getElementById('tuning-drawer')) {
        const holder = document.createElement('div');
        holder.innerHTML = DEV_DRAWERS_HTML;
        while (holder.firstChild) {
          document.body.appendChild(holder.firstChild);
        }
      }

      if (dom) {
        Object.assign(dom, {
          btnToggleMetrics: document.getElementById('btn-toggle-metrics'),
          btnToggleTuning: document.getElementById('btn-toggle-tuning'),
          metricsDrawer: document.getElementById('metrics-drawer'),
          tuningDrawer: document.getElementById('tuning-drawer'),
          drawer: document.getElementById('tuning-drawer'),
          lblRamVal: document.getElementById('lbl-ram-val'),
          barRam: document.getElementById('bar-ram'),
          lblVramVal: document.getElementById('lbl-vram-val'),
          barVram: document.getElementById('bar-vram'),
          lblCpuLoad: document.getElementById('lbl-cpu-load'),
          barCpuLoad: document.getElementById('bar-cpu-load'),
          lblCpuTime: document.getElementById('lbl-cpu-time'),
          lblCpuFps: document.getElementById('lbl-cpu-fps'),
          lblGpuLoad: document.getElementById('lbl-gpu-load'),
          barGpuLoad: document.getElementById('bar-gpu-load'),
          lblGpuTime: document.getElementById('lbl-gpu-time'),
          lblGpuFps: document.getElementById('lbl-gpu-fps'),
          lblGpuMethod: document.getElementById('lbl-gpu-method'),
          lblActualFps: document.getElementById('lbl-actual-fps'),
          barActualFps: document.getElementById('bar-actual-fps'),
          lblActualInterval: document.getElementById('lbl-actual-interval')
        });
      }

      if (loader?.loadScriptSequence) {
        await loader.loadScriptSequence(HUB_DEV_SCRIPTS, null, { timeSliced: false });
      }
      if (global.TuningDrawerLab?.init) {
        global.TuningDrawerLab.init(state, dom, global.AudioSynth);
      }
      return true;
    }
  };

  global.DevDrawersMount = DevDrawersMount;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Dev_Drawers_Mount', DevDrawersMount);
})(typeof window !== 'undefined' ? window : this);
