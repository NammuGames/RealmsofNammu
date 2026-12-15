# Nammu Games (`Hub_Test_1.2`) — Architecture & Canonical Reference Map

> **Quick-Reference Guide** for humans and AI assistants working in `Hub_Test_1.2`.
> Keeps the modular cellular layout, shared Stem Cells, Tissue Folders, file-size rules, and canonical naming in one place.

---

## 1. Cell Rules & Design Standards

| Rule | Standard |
| --- | --- |
| **Cell Size Target** | **12–24 KB** sweet spot per `.js` cell (**30 KB** hard ceiling) |
| **Folder Depth** | Shallow **2-level Tissue Folders**: `Hub/cells/<Tissue>/` and `<Game>/cells/<Tissue>/` |
| **File Naming** | `Descriptive_Underscore_Names.js` — **no `_1.0` / `_1.1` version chains**, **no empty pointer stubs** |
| **Lazy Loading** | `index.html` boots only shared Hub cells; each game loads on demand via `<Game>/game_entry.js` |
| **Dev Tool Gating** | All tuning drawers & board edit labs load **only** when `dev_drawers.js` is present (`window.__NAMMU_DEV_DRAWERS__`) |
| **Shared UI Stem Cells** | Hex frames, pods, popups, menus, and online lobbies share `cells/ui_stem/` and are configured per game |

---

## 2. Shallow Tissue Folder Tree

```text
Hub_Test_1.2/
├── index.html                   # Slim Cosmic Hub entry point + PWA metadata
├── style.css                    # Viewport canvas stack + Dev Drawer styles
├── manifest.json                # Mobile/iPhone PWA manifest (+ icon-180/192/512.png)
├── SciFae_Pseudo_Script_1.0.otf # Custom Sci-Fae display font
├── dev_drawers.js               # Dev-only toggle flag (omit for clean player builds)
├── ARCHITECTURE_MAP.md          # This reference sheet
│
├── cells/                       # Shared Hub Tissues (loaded once at boot or on demand)
│   ├── core/                    # Hub_Core, Hub_Boot, Hub_Game_Loader, Hub_Launch_Staging,
│   │                            #   Audio_Synth, Hex_Bilateral_Math, Tween_Orchestrator,
│   │                            #   Board_Camera_Controller, Responsive_Viewport_Adapter, Engine_Ticker
│   ├── ui_stem/                 # Shared UI Stem Cells: Hex_Frame_Renderer, Hex_Node, Hex_Traits,
│   │                            #   Hex_UI_Engine, Hex_UI_Input, UI_Button_Sprites,
│   │                            #   UI_Pod_Factory, UI_Modal_Kit, UI_Menu_Shell, UI_Lobby_Stem, Hub_Pause_Menu
│   ├── fx_render/               # Shared Graphics & FX: Cosmic_Domain_Warp, Alignment_Motion_FX,
│   │                            #   Cheto_Data, Cheto_Renderer, Polyhedron_Cache, Polyhedron_Renderer
│   ├── net_save/                # Shared Save & P2P: Memory_Card_Core/Saves/Export,
│   │                            #   Network_MQTT_Transport, Network_P2P_Core/Session/Sync/Roster/Room_Seats,
│   │                            #   Net_Turn_Log, Room_Stat_Canvas/Lobby/Seats
│   └── dev_labs/                # Dev-only Hub tools: Dev_Drawers_Mount, Tuning_Drawer_Lab,
│                                #   Polyeris_Promo_Tuning_Lab, Polyeris_Match_Log_Lab
│
├── Nyx_Nox_Nott/                # Game 1 — Nyx, Nox, Nott (12 cells)
│   ├── game_entry.js
│   └── cells/
│       ├── core/                # Nyx_State, Nyx_Rules
│       ├── ai/                  # Nyx_NPC, Nyx_NPC_Personality
│       ├── render/              # Nyx_Board_Renderer, Nyx_Input_And_FlipBook, Nyx_Board_FX, Nyx_Turn_FX
│       └── ui/                  # Nyx_Menu_And_HUD, Nyx_Menu_Lobby, Nyx_Menu_Pages, Nyx_End_Match
│
├── Polyeris/                    # Game 2 — Polyeris (26 cells)
│   ├── game_entry.js
│   └── cells/
│       ├── core/                # Polyeris_Board_Math, Polyeris_State, Polyeris_Snapshots,
│       │                        #   Polyeris_Rules_Core, Polyeris_Rules_Actions, Polyeris_Rules_Endgame
│       ├── ai/                  # Polyeris_NPC_Geo/Scratch/Moves/AltGenes/Personality/Brain, Polyeris_NPC
│       ├── render/              # Polyeris_Render_Core, Polyeris_Render_Pieces, Polyeris_Input,
│       │                        #   Polyeris_Flip_Book, Polyeris_Turn_FX, Polyeris_Turn_Replay
│       └── ui/                  # Polyeris_Menu_And_HUD/Pods/Pages/Lobby,
│                                #   Polyeris_Recruit_Canvas/Render, Polyeris_End_Match
│
└── Sigilverse/                  # Game 3 — Sigilverse (81 cells)
    ├── game_entry.js
    └── cells/
        ├── core/                # Materials_Data, Game_State, Piece_Placement, Undo_Manager,
        │                        #   Component_Ether, Component_Disease, Sigil_Engine, Sigil_Resolver,
        │                        #   Match_Orchestrator, Match_Lifecycle, Turn_Manager, Turn_Phases,
        │                        #   Turn_Log_Manager, Turn_Log_Player, Sigilverse_Flip_Book,
        │                        #   POV_Manager, Last_Breath_Manager, Spell_Manager
        ├── spells/              # All 12 canonical single-syllable Spells (1 cell per spell)
        ├── render/              # Board_Renderer, Board_Tiles_Renderer, Board_Cursor_Renderer,
        │                        #   Board_Overlay_Renderer, Board_Ghost_Renderer,
        │                        #   Board_Ripple_Core/Waves/Detonation/Effects,
        │                        #   Orbit_Particle_Renderer, Warp_Halo_Renderer, Input_Controller
        ├── ui/                  # Game_Settings_Core/Presets/Columns/Lobby/Pause/Rename_Popup,
        │                        #   Native_Stat_Pod, Native_Vitality_Pod, Stat_Canvas, Turn_Confirm_Popup,
        │                        #   Sigil_Nook_Canvas, Sigil_Emblem_Geometry/Renderer,
        │                        #   UI_Cards_Deck/Render, UI_Deck_Sync/Layout, UI_Sidebar_Deck/Actions,
        │                        #   UI_View_Button, UI_Bridge_Legacy (active `UISidebars` facade)
        ├── studios/             # In-game authoring studios + deferred Font Studio (11 cells)
        └── dev_labs/            # Dev-only Sigilverse labs: Border_Tuning_Lab, Board_Edit_Lab/Ops/Renderer,
                                 #   Menu_Tuning_Lab, Emblem_Tuner_HUD, Emblem_Palette_Lab
```

---

## 3. Canonical Naming Glossary

### Game IDs & Save Keys
| Game | Folder | Canonical Game ID | Legacy Compat Alias | Memory Card `localStorage` Prefix |
| --- | --- | --- | --- | --- |
| **Nyx, Nox, Nott** | `Nyx_Nox_Nott/` | `'nyx_nox_nott'` | — | `nammu_mc_v1_nyx_nox_nott_*` |
| **Polyeris** | `Polyeris/` | `'polyeris'` | — | `nammu_mc_v1_polyeris_*` |
| **Sigilverse** | `Sigilverse/` | `'sigilverse'` | `'puzzle'` (auto-normalized) | `nammu_mc_v1_sigilverse_*` *(auto-migrates legacy `nammu_mc_v1_puzzle_*` / `nammu_mc_v1_saves`)* |

### Sigilverse Sigil Terminology
- **Active Sigils** (formerly *"locked sigils"*): Resolved, active triangular sigils on the board — stored in `activeSigilIds` / `activeSigils` (`getActiveSigilAtCursor`, `isActiveWild`, `drawActiveSigilMarkers`).
- **Dormant Sigils**: Overlapping/unselected candidate sigils stored in `dormantSigilIds`.
- **Locked Tiles** (the **Lock** spell, formerly *Fortify*): Board tiles shielded from forming sigils for the turn — stored in `tile.locked` and `state.lockedTiles` (older saves with `tile.fortified` / `fortifiedTiles` are automatically read and normalized on load).

### The 12 Canonical Single-Syllable Spells (`Sigilverse/cells/spells/`)
| # | Spell | Element | Formula | Cell File | Global Singleton | Mode Flag |
| - | --- | --- | --- | --- | --- | --- |
| 1 | **Seek** | Cyber | `YYR` | `Spell_Seek.js` | `SpellSeek` | `inSeekMode` |
| 2 | **Charge** | Light | `RRY` | `Spell_Charge.js` | `SpellCharge` | `stage !== 'idle'` |
| 3 | **Warp** | Dark | `BBP` | `Spell_Warp.js` | `SpellWarp` | `inWarpMode` |
| 4 | **Heal** | Feral | `PPB` | `Spell_Heal.js` | `SpellHeal` | *(instant)* |
| 5 | **Arch** | Storm | `YYP` | `Spell_Arch.js` | `SpellArch` | `inArchMode` |
| 6 | **Form** | Heat | `RRB` | `Spell_Form.js` | `SpellForm` | `inFormMode` |
| 7 | **Store** | Ice | `BBR` | `Spell_Store.js` | `SpellStore` | `inStoreMode` |
| 8 | **Shift** | Wood | `PPY` | `Spell_Shift.js` | `SpellShift` | `inShiftMode` |
| 9 | **Weave** | Air | `YYB` | `Spell_Weave.js` | `SpellWeave` | `activeMaterialMod.type === 'weave'` |
| 10 | **Burn** | Fire | `RRP` | `Spell_Burn.js` | `SpellBurn` | `activeMaterialMod.type === 'burn'` |
| 11 | **Phase** | Water | `BBY` | `Spell_Phase.js` | `SpellPhase` | `activeMaterialMod.type === 'phase'` |
| 12 | **Lock** | Stone | `PPR` | `Spell_Lock.js` | `SpellLock` | `activeMaterialMod.type === 'lock'` |

---

## 4. "Where Do I Look?" Quick-Lookup Table

| If You Want To Edit... | Open This Cell |
| --- | --- |
| Hub landing screen, crown branches, or launch transition | `cells/core/Hub_Core.js`, `cells/core/Hub_Launch_Staging.js` |
| Camera pan/zoom limits, smooth recenter, or off-board chevron | `cells/core/Board_Camera_Controller.js`, `cells/ui_stem/Hex_UI_Engine.js` |
| Hex frames, buttons, pods, popups, menus, or lobby templates | `cells/ui_stem/UI_Pod_Factory.js`, `UI_Modal_Kit.js`, `UI_Menu_Shell.js`, `UI_Lobby_Stem.js` |
| Saves, presets, `.memcard` export/import | `cells/net_save/Memory_Card_Core.js`, `Memory_Card_Saves.js`, `Memory_Card_Export.js` |
| Online multiplayer rooms, P2P sync, or Pass Host | `cells/net_save/Network_P2P_*.js`, `Room_Stat_*.js` |
| Sound effects & chimes | `cells/core/Audio_Synth.js` |
| Nyx rules, AI, board render, Flip Book, or menu | `Nyx_Nox_Nott/cells/{core,ai,render,ui}/` |
| Polyeris rules, AI genes/personalities, render/FX, Recruit, or menu | `Polyeris/cells/{core,ai,render,ui}/` |
| Sigilverse core rules, spells, board/ripple render, or menu/HUD | `Sigilverse/cells/{core,spells,render,ui}/` |
| Note on `Sigilverse/cells/ui/UI_Bridge_Legacy.js` | Active `3.1 KB` adapter exposing `global.UISidebars` to core/spell cells — keep loaded. |
