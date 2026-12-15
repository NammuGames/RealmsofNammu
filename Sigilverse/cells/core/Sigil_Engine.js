/**
 * @fileoverview Sigilverse/cells/core/Sigil_Engine.js - Triangular Cluster Recognition, Arch Graph & Resonance Scoring
 * @description Consolidated Sigil Engine (2-of-A + 1-of-B / Ether wild candidates, conflict graph, Arch alignment edges,
 *   resonant clusters, adjacency predicates, combo text formatting, and triangular progression scoring).
 */

(function(global) {
  'use strict';

  class SigilEngineClass {
    constructor() {
      // 6 potential triangular neighbor pairs sharing tile (q, r):
      this.triNeighbors = [
        [[1, 0], [1, -1]],  // NE, E
        [[1, 0], [0, 1]],   // NE, NW
        [[0, 1], [-1, 1]],  // NW, W
        [[-1, 1], [-1, 0]], // W, SW
        [[-1, 0], [0, -1]], // SW, SE
        [[0, -1], [1, -1]]  // SE, E
      ];
      this.lastAdjacentPairs = [];
      this.lastClusters = [];
    }

    /**
     * Scans the board map and identifies all valid 3-hex triangular sigil candidates.
     * @param {Map} board
     * @returns {Array<Object>}
     */
    findCandidates(board) {
      const checkedTriangles = new Set();
      const candidates = [];

      for (const [key, tile] of board.entries()) {
        if (!tile.color || tile.locked || tile.color === 'disease') continue;
        const { q, r } = tile;

        for (const [n1, n2] of this.triNeighbors) {
          const k1 = `${q + n1[0]},${r + n1[1]}`;
          const k2 = `${q + n2[0]},${r + n2[1]}`;
          const t1 = board.get(k1);
          const t2 = board.get(k2);

          if (t1 && t1.color && !t1.locked && t1.color !== 'disease' &&
              t2 && t2.color && !t2.locked && t2.color !== 'disease') {
            const triKeys = [key, k1, k2].sort();
            const triId = triKeys.join('|');
            if (!checkedTriangles.has(triId)) {
              checkedTriangles.add(triId);

              const tileObjs = [tile, t1, t2];
              const hasEther = tileObjs.some(t => t.color === 'ether');

              if (hasEther && global.ComponentEther) {
                const wildCand = {
                  id: 'sigil_' + triId,
                  tiles: triKeys
                };
                global.ComponentEther.setupWildCandidate(wildCand, tileObjs);
                if (wildCand.validFormulas && wildCand.validFormulas.length > 0) {
                  candidates.push(wildCand);
                }
              } else {
                // Check 2-of-A + 1-of-B formula
                const colors = [tile.color, t1.color, t2.color];
                const counts = {};
                colors.forEach(c => counts[c] = (counts[c] || 0) + 1);

                const keysWithCount = Object.keys(counts);
                if (keysWithCount.length === 2) {
                  const colorA = keysWithCount.find(c => counts[c] === 2);
                  const colorB = keysWithCount.find(c => counts[c] === 1);
                  if (colorA && colorB && global.MaterialsData?.COLOR_MAP?.[colorA] && global.MaterialsData?.COLOR_MAP?.[colorB]) {
                    const formula = `${global.MaterialsData.COLOR_MAP[colorA].code}${global.MaterialsData.COLOR_MAP[colorA].code}${global.MaterialsData.COLOR_MAP[colorB].code}`;
                    const spellDef = global.MaterialsData.ELEMENTAL_SPELLS[formula];
                    if (spellDef) {
                      candidates.push({
                        id: 'sigil_' + triId,
                        formula: formula,
                        element: spellDef.element,
                        spell: spellDef.name,
                        tiles: triKeys
                      });
                    }
                  }
                }
              }
            }
          }
        }
      }
      return candidates;
    }

    /**
     * Computes pairwise tile overlap map between candidates.
     * @param {Array<Object>} candidates
     * @returns {Map<string, Set<string>>}
     */
    computeOverlaps(candidates) {
      const overlapsMap = new Map();
      candidates.forEach(c => overlapsMap.set(c.id, new Set()));

      for (let i = 0; i < candidates.length; i++) {
        for (let j = i + 1; j < candidates.length; j++) {
          const c1 = candidates[i];
          const c2 = candidates[j];
          const sharedTiles = c1.tiles.filter(t => c2.tiles.includes(t));
          if (sharedTiles.length > 0) {
            overlapsMap.get(c1.id).add(c2.id);
            overlapsMap.get(c2.id).add(c1.id);
          }
        }
      }
      return overlapsMap;
    }

    /**
     * Computes valid inter-Arch edges and Sigil-to-Arch edges based on pseudo-sigil touching rules.
     * - Touching Arch flowers connect to each other.
     * - If Arch flowers touch (connected component > 1), each real sigil only connects to the single closest Arch flower (tile position tiebreaker).
     * - If Arch flowers do not touch, real sigils connect to all Arch flowers they touch.
     * @param {Array<Object>} sigils
     * @param {Array<Object>} archZones
     * @returns {{ interArchEdges: Array<Array<Object>>, sigilArchEdges: Array<{ sigil: Object, zone: Object }>, diseaseArchEdges: Array<{ zone: Object, tileKey: string }> }}
     */
    getValidArchConnections(sigils = [], archZones = []) {
      const interArchEdges = [];
      const sigilArchEdges = [];
      const diseaseArchEdges = [];
      if (!archZones || archZones.length === 0) {
        return { interArchEdges, sigilArchEdges, diseaseArchEdges };
      }

      global.SpellArch?.syncArchZones?.(archZones);

      const getZoneEnch = (z) => {
        if (z?.center && global.SpellArch?.getArchEnchantmentAt) {
          return global.SpellArch.getArchEnchantmentAt(z.center.q, z.center.r);
        }
        const tile = global.GameState?.board?.get(`${z.center?.q},${z.center?.r}`);
        if (!tile) return null;
        if (tile.locked) return 'lock';
        if (tile.woven) return 'weave';
        if (tile.phased) return 'phase';
        if (tile.burned) return 'burn';
        return null;
      };
      const isZoneLocked = (z) => getZoneEnch(z) === 'lock';

      // 1. Build adjacency between touching Arch zones (excluding Burn Arch & isolating Lock Arch)
      const zoneAdj = new Map();
      archZones.forEach(z => zoneAdj.set(z.id || `${z.center?.q},${z.center?.r}`, new Set()));

      for (let i = 0; i < archZones.length; i++) {
        for (let j = i + 1; j < archZones.length; j++) {
          const zA = archZones[i];
          const zB = archZones[j];
          const enchA = getZoneEnch(zA), enchB = getZoneEnch(zB);
          if (enchA === 'burn' || enchB === 'burn') continue;
          if (isZoneLocked(zA) !== isZoneLocked(zB)) continue;

          const idA = zA.id || `${zA.center?.q},${zA.center?.r}`;
          const idB = zB.id || `${zB.center?.q},${zB.center?.r}`;
          const touch = global.SpellArch?.doArchZonesTouch
            ? global.SpellArch.doArchZonesTouch(zA, zB)
            : false;
          if (touch) {
            zoneAdj.get(idA)?.add(zB);
            zoneAdj.get(idB)?.add(zA);
            interArchEdges.push([zA, zB]);
          }
        }
      }

      // 2. Partition Arch zones into connected touching components
      const visitedZones = new Set();
      const archComponents = [];

      for (const zone of archZones) {
        const zId = zone.id || `${zone.center?.q},${zone.center?.r}`;
        if (visitedZones.has(zId)) continue;

        const comp = [];
        const queue = [zone];
        visitedZones.add(zId);

        while (queue.length > 0) {
          const curr = queue.shift();
          comp.push(curr);
          const currId = curr.id || `${curr.center?.q},${curr.center?.r}`;
          const neighbors = zoneAdj.get(currId) || new Set();
          for (const nZone of neighbors) {
            const nId = nZone.id || `${nZone.center?.q},${nZone.center?.r}`;
            if (!visitedZones.has(nId)) {
              visitedZones.add(nId);
              queue.push(nZone);
            }
          }
        }
        archComponents.push(comp);
      }

      // Helper: distance between sigil and zone center
      const math = global.HexMath;
      const getDist = (sigil, zone) => {
        if (!math || !zone.center || !sigil.tiles) return 999;
        let minDist = 999;
        for (const tk of sigil.tiles) {
          const [tq, tr] = tk.split(',').map(Number);
          const d = math.hexDistanceBetween ? math.hexDistanceBetween(tq, tr, zone.center.q, zone.center.r)
            : (math.hexDistance ? math.hexDistance(tq - zone.center.q, tr - zone.center.r) : 999);
          if (d < minDist) minDist = d;
        }
        return minDist;
      };

      // 3. Connect real sigils to arch zones (excluding Burn Arch, Burn-component sigils, and isolating Lock from non-Lock)
      const sigilLockZoneMap = new Map();
      for (const sigil of sigils) {
        if (sigil.tiles?.some(tk => global.GameState?.board?.get(tk)?.burned)) continue;
        for (const comp of archComponents) {
          const touchingInComp = comp.filter(z => this.sigilTouchesArchZone(sigil, z) && getZoneEnch(z) !== 'burn');
          if (touchingInComp.length === 0) continue;

          const validTouching = touchingInComp.filter(z => {
            const zLocked = isZoneLocked(z);
            if (!sigilLockZoneMap.has(sigil.id)) return true;
            return sigilLockZoneMap.get(sigil.id) === zLocked;
          });
          if (validTouching.length === 0) continue;

          if (comp.length === 1) {
            validTouching.forEach(z => {
              sigilArchEdges.push({ sigil, zone: z });
              sigilLockZoneMap.set(sigil.id, isZoneLocked(z));
            });
          } else {
            validTouching.sort((zA, zB) => {
              const dA = getDist(sigil, zA);
              const dB = getDist(sigil, zB);
              if (dA !== dB) return dA - dB;
              if (zA.center.r !== zB.center.r) return zA.center.r - zB.center.r;
              return zA.center.q - zB.center.q;
            });
            const chosen = validTouching[0];
            sigilArchEdges.push({ sigil, zone: chosen });
            sigilLockZoneMap.set(sigil.id, isZoneLocked(chosen));
          }
        }
      }

      // 4. Burn Arch: Connects directly to disease tokens within its area
      archZones.forEach(z => {
        if (getZoneEnch(z) === 'burn') {
          const tiles = z.flowerTiles || z.allZoneTiles || [];
          tiles.forEach(tk => {
            const tile = global.GameState?.board?.get(tk);
            if (tile && (tile.color === 'disease' || tile.plagueId)) {
              diseaseArchEdges.push({ zone: z, tileKey: tk });
            }
          });
        }
      });

      return { interArchEdges, sigilArchEdges, diseaseArchEdges };
    }
  }

  const sigilEngineInstance = new SigilEngineClass();

  global.SigilEngineClass = SigilEngineClass;
  global.SigilEngine = sigilEngineInstance;
})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';

  const SigilEngineClass = global.SigilEngineClass;
  if (!SigilEngineClass) return;

  const proto = SigilEngineClass.prototype;

  /**
   * Finds active resonant alignments between locked sigils and active Arch pseudo-sigils.
   * Two sigils resonate if their center tiles are adjacent, share a common vertex edge,
   * or are bridged via active Arch pseudo-sigil alignment conduits.
   * @param {Array<Object>} activeSigilsList
   * @param {Array<Object>} archZones
   * @returns {{ resonantSigils: Set<string>, resonantArchZoneIds: Set<string>, resonantPairs: Array<Array<Object>>, clusters: Array<Object> }}
   */
  proto.findResonances = function(activeSigilsList, archZones = []) {
    const resonantSigils = new Set();
    const resonantArchZoneIds = new Set();
    const resonantPairs = [];

    // Compute valid Arch connections (inter-arch and sigil-to-arch)
    const { interArchEdges, sigilArchEdges } = this.getValidArchConnections(activeSigilsList, archZones);

    // Track sigils inhibited from resonance (Lock Arch connected OR containing a Burn component)
    const inhibitedSigilIds = new Set();
    sigilArchEdges.forEach(({ sigil, zone }) => {
      const tile = global.GameState?.board?.get(`${zone.center?.q},${zone.center?.r}`);
      if (tile?.locked) inhibitedSigilIds.add(sigil.id);
    });
    activeSigilsList.forEach(s => {
      if (s.tiles?.some(tk => global.GameState?.board?.get(tk)?.burned)) inhibitedSigilIds.add(s.id);
    });

    // Unified adjacency graph: nodes can be sigils or arch zones
    const adjGraph = new Map();
    const sigilMap = new Map();
    const zoneMap = new Map();

    activeSigilsList.forEach(s => { adjGraph.set(s.id, new Set()); sigilMap.set(s.id, s); });
    archZones.forEach(z => { const zId = z.id || `${z.center?.q},${z.center?.r}`; adjGraph.set(zId, new Set()); zoneMap.set(zId, z); });

    // 1. Direct triangle edge or vertex adjacency check between real sigils
    for (let i = 0; i < activeSigilsList.length; i++) {
      for (let j = i + 1; j < activeSigilsList.length; j++) {
        const s1 = activeSigilsList[i];
        const s2 = activeSigilsList[j];
        if (inhibitedSigilIds.has(s1.id) || inhibitedSigilIds.has(s2.id)) continue;

        if (this.areSigilsAdjacent(s1, s2)) {
          adjGraph.get(s1.id)?.add(s2.id);
          adjGraph.get(s2.id)?.add(s1.id);
          resonantPairs.push([s1, s2]);
        }
      }
    }

    // 2. Inter-Arch connections (touching Arch pseudo-sigils)
    interArchEdges.forEach(([zA, zB]) => {
      const idA = zA.id || `${zA.center?.q},${zA.center?.r}`;
      const idB = zB.id || `${zB.center?.q},${zB.center?.r}`;
      adjGraph.get(idA)?.add(idB);
      adjGraph.get(idB)?.add(idA);
    });

    // 3. Sigil-to-Arch connections (Lock Arch and inhibited sigils cannot bridge resonance)
    sigilArchEdges.forEach(({ sigil, zone }) => {
      const tile = global.GameState?.board?.get(`${zone.center?.q},${zone.center?.r}`);
      if (tile?.locked || inhibitedSigilIds.has(sigil.id)) return;

      const zId = zone.id || `${zone.center?.q},${zone.center?.r}`;
      adjGraph.get(sigil.id)?.add(zId);
      adjGraph.get(zId)?.add(sigil.id);
    });

    // 4. Partition into connected component clusters
    const clusters = [];
    const visited = new Set();
    const allNodeIds = Array.from(adjGraph.keys());

    for (const startId of allNodeIds) {
      if (visited.has(startId)) continue;

      const clusterSigils = [];
      const clusterZones = [];
      const queue = [startId];
      visited.add(startId);

      while (queue.length > 0) {
        const currId = queue.shift();
        if (sigilMap.has(currId)) {
          clusterSigils.push(sigilMap.get(currId));
        } else if (zoneMap.has(currId)) {
          clusterZones.push(zoneMap.get(currId));
        }

        const neighbors = adjGraph.get(currId) || new Set();
        for (const nId of neighbors) {
          if (!visited.has(nId)) {
            visited.add(nId);
            queue.push(nId);
          }
        }
      }

      const totalNodes = clusterSigils.length + clusterZones.length;
      // Lock Stasis: check if any Arch zone in this cluster is Lock-inhibited
      const isClusterLocked = clusterZones.some(z => {
        const tile = global.GameState?.board?.get(`${z.center?.q},${z.center?.r}`);
        return !!(tile?.locked);
      });

      // Resonates if total connected nodes >= 2 AND at least 1 real sigil is present AND NOT locked
      if (totalNodes >= 2 && clusterSigils.length >= 1 && !isClusterLocked) {
        clusterSigils.forEach(s => resonantSigils.add(s.id));
        clusterZones.forEach(z => resonantArchZoneIds.add(z.id || `${z.center?.q},${z.center?.r}`));
        clusters.push({
          sigils: clusterSigils,
          archZones: clusterZones,
          length: clusterSigils.length
        });
      }
    }

    // Only retain pairs whose sigils both actually resonated (filters out locked clusters)
    const validResonantPairs = resonantPairs.filter(([s1, s2]) => resonantSigils.has(s1.id) && resonantSigils.has(s2.id));

    this.lastAdjacentPairs = validResonantPairs;
    this.lastClusters = clusters;
    this.lastResonantArchZoneIds = resonantArchZoneIds;

    return {
      resonantSigils,
      resonantArchZoneIds,
      resonantPairs: validResonantPairs,
      clusters
    };
  };

  /**
   * Checks if two triangular sigils are adjacent (share a boundary vertex or edge).
   */
  proto.areSigilsAdjacent = function(s1, s2) {
    if (!s1 || !s2 || !global.HexMath) return false;
    const math = global.HexMath;

    // Check distance between constituent tiles
    for (const t1 of s1.tiles) {
      const [q1, r1] = t1.split(',').map(Number);
      for (const t2 of s2.tiles) {
        const [q2, r2] = t2.split(',').map(Number);
        if (math.hexDistanceBetween(q1, r1, q2, r2) <= 1) {
          return true;
        }
      }
    }
    return false;
  };

  /**
   * Checks if a sigil is within or adjacent to an Arch flower zone.
   * Matches the visual overlay alignment condition exactly.
   */
  proto.sigilTouchesArchZone = function(sigil, zone) {
    if (!sigil || !sigil.tiles || !zone) return false;
    if (global.SpellArch?.isSigilInOrAdjacentToArch) {
      return global.SpellArch.isSigilInOrAdjacentToArch(sigil, zone);
    }
    const zoneSet = new Set(zone.flowerTiles || zone.allZoneTiles || []);
    for (const tk of sigil.tiles) {
      if (zoneSet.has(tk)) return true;
      const [q, r] = tk.split(',').map(Number);
      if (global.HexMath) {
        const neighbors = global.HexMath.getNeighbors(q, r).map(([nq, nr]) => `${nq},${nr}`);
        if (neighbors.some(nk => zoneSet.has(nk))) return true;
      }
    }
    return false;
  };

  proto.getAdjacentPairs = function() { return this.lastAdjacentPairs || []; };
  proto.getClusters = function() { return this.lastClusters || []; };
  proto.getClusterSizes = function() { return (this.lastClusters || []).map(c => (c.sigils ? c.sigils.length : c.length)); };

  /**
   * Formats the combo indicator string:
   * e.g. "0" when no alignments exist, "(1)" for single sigil with arch, "(2)" for a pair, "(2,2)" etc.
   */
  proto.getComboText = function() {
    const sizes = this.getClusterSizes();
    if (!sizes || sizes.length === 0) return '0';
    return `(${sizes.join(',')})`;
  };

  /**
   * Calculates triangular progression score for a single connected cluster:
   * N=1 (single sigil + Arch flower) -> 1 pt
   * N=2 -> 3 pts
   * N=3 -> 6 pts
   * N=4 -> 10 pts
   */
  proto.calculateClusterPoints = function(size) {
    if (size < 1) return 0;
    return (size * (size + 1)) / 2;
  };

  /**
   * Calculates total points across all distinct connected clusters.
   */
  proto.calculateTotalPoints = function() {
    const sizes = this.getClusterSizes();
    if (!sizes || sizes.length === 0) return 0;
    return sizes.reduce((sum, sz) => sum + this.calculateClusterPoints(sz), 0);
  };

  proto.calculateTriangularPoints = function(resonantCount) {
    return this.calculateTotalPoints();
  };

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Sigil_Engine', global.SigilEngine);
})(typeof window !== 'undefined' ? window : this);
