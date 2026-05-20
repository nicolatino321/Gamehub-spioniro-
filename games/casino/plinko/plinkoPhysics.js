/**
 * plinkoPhysics.js – Path-basierte Multi-Ball-Animation auf Canvas.
 *
 * Mehrere Kugeln können gleichzeitig fallen. Ein einziger RAF-Loop
 * verwaltet alle aktiven Bälle und rendert sie in jedem Frame.
 *
 * Spezifikation:
 *   1. Pfad wird VOR der Animation generiert (PlinkoMath.generatePath).
 *   2. slotIndex steht fest, BEVOR die Animation startet.
 *   3. Die Animation folgt exakt dem Pfad – kein erneutes Würfeln.
 *   4. Visuelle Physik (Bouncing, Bogen-Fall, Schatten) ist Augenschmaus.
 *
 * Exposed via window.PlinkoPhysics:
 *   buildBoard(opts)          – Peg-Layout berechnen
 *   BallManager.setup(...)    – Canvas/Board einmalig setzen
 *   BallManager.add(...)      – neuen Ball starten (parallel zu anderen)
 *   BallManager.count()       – Anzahl aktiver Bälle
 *   BallManager.clear()       – alle Bälle entfernen (z.B. bei Reset)
 *   computePathPositions(...) – Hilfsfunktion
 */

window.PlinkoPhysics = (function () {
  'use strict';

  function buildBoard(opts) {
    const { width, height, rows, padTop, padBottom } = opts;
    const bins = rows + 1;
    const usableW = width * 0.92;
    const binGap = usableW / bins;
    const topY = padTop;
    const bottomY = height - padBottom;
    const rowGap = (bottomY - topY) / rows;
    const cx = width / 2;
    const pegR = Math.max(2.4, Math.min(4.5, binGap * 0.16));
    const ballR = Math.max(4, Math.min(7, binGap * 0.26));

    const pegs = [];
    for (let r = 0; r < rows; r++) {
      const count = r + 2;
      const startX = cx - ((count - 1) / 2) * binGap;
      const y = topY + r * rowGap;
      for (let i = 0; i < count; i++) {
        pegs.push({ x: startX + i * binGap, y, r: pegR });
      }
    }

    const binCenters = [];
    for (let k = 0; k < bins; k++) {
      binCenters.push(cx + (k - rows / 2) * binGap);
    }

    return {
      pegs, binCenters, topY, bottomY, binGap, rowGap, ballR,
      cx, width, height,
    };
  }

  function computePathPositions(path, board) {
    const positions = [{ x: board.cx, y: board.topY - board.rowGap * 0.4 }];
    let rights = 0, lefts = 0;
    for (let i = 0; i < path.length; i++) {
      if (path[i] === 'R') rights++; else lefts++;
      const x = board.cx + (rights - lefts) * board.binGap / 2;
      const y = board.topY + i * board.rowGap + board.rowGap * 0.5;
      positions.push({ x, y });
    }
    return positions;
  }

  function drawPegs(ctx, board) {
    for (const p of board.pegs) {
      const g = ctx.createRadialGradient(p.x - p.r * 0.35, p.y - p.r * 0.4, p.r * 0.2, p.x, p.y, p.r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.55, '#dadce6');
      g.addColorStop(1, '#5e6172');
      ctx.beginPath();
      ctx.fillStyle = g;
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawBall(ctx, ball) {
    const r = ball.r;
    const g = ctx.createRadialGradient(ball.x - r * 0.35, ball.y - r * 0.45, r * 0.15, ball.x, ball.y, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.45, '#f0c860');
    g.addColorStop(1, '#7e5713');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.20)';
    ctx.beginPath();
    ctx.ellipse(ball.x, ball.y + r * 0.65, r * 0.55, r * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  /**
   * BallManager – verwaltet alle gleichzeitig fallenden Bälle.
   * Ein einziger RAF-Loop, ein einziges Clear pro Frame.
   */
  const BallManager = {
    ctx: null,
    board: null,
    width: 0,
    height: 0,
    balls: [],
    rafId: null,
    msPerRow: 110,           // Fallzeit pro Reihe (deterministisch)

    /** Einmal vor erstem add() aufrufen. */
    setup(ctx, board, width, height) {
      this.ctx = ctx;
      this.board = board;
      this.width = width;
      this.height = height;
    },

    /** Falls das Board neu gebaut wurde (z.B. Resize), Board-Ref aktualisieren. */
    setBoard(board, width, height) {
      this.board = board;
      this.width = width;
      this.height = height;
    },

    /** Einen Ball für gegebenen Pfad starten. onDone(slotIndex) feuert beim Landen. */
    add(path, slotIndex, onDone) {
      if (!this.board) return;
      const positions = computePathPositions(path, this.board);
      // Final-Position: Bin-Mitte etwas unterhalb des Boards (Ball "verschwindet")
      positions.push({
        x: this.board.binCenters[slotIndex],
        y: this.board.bottomY + this.board.ballR * 2,
      });
      const ball = {
        id: Math.random().toString(36).slice(2),
        positions,
        segIdx: 0,
        segStart: performance.now(),
        slotIndex,
        onDone,
        x: positions[0].x,
        y: positions[0].y,
        r: this.board.ballR,
        done: false,
        // Kleine Pseudo-Phasen-Verschiebung für Wackler – jeder Ball anders.
        wobblePhase: Math.random() * Math.PI * 2,
      };
      this.balls.push(ball);
      this._ensureLoop();
    },

    /** Anzahl aktiver Bälle. */
    count() { return this.balls.length; },

    /** Alle laufenden Bälle abbrechen (sofortig). */
    clear() {
      this.balls.length = 0;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    },

    _ensureLoop() {
      if (this.rafId) return;
      this.rafId = requestAnimationFrame(this._tick.bind(this));
    },

    _tick(now) {
      this.rafId = null;
      const { ctx, board, balls } = this;
      if (!ctx || !board) return;

      ctx.clearRect(0, 0, this.width, this.height);
      drawPegs(ctx, board);

      // Update + draw alle aktiven Bälle
      for (let i = balls.length - 1; i >= 0; i--) {
        const b = balls[i];
        this._updateBall(b, now);
        drawBall(ctx, b);
        if (b.done) {
          balls.splice(i, 1);
          if (b.onDone) {
            try { b.onDone(b.slotIndex); } catch (e) { console.error(e); }
          }
        }
      }
      if (balls.length > 0) this._ensureLoop();
    },

    _updateBall(b, now) {
      if (b.segIdx >= b.positions.length - 1) {
        b.done = true;
        return;
      }
      const isLastSeg = b.segIdx === b.positions.length - 2;
      const segDur = isLastSeg ? this.msPerRow * 1.5 : this.msPerRow;
      const elapsed = now - b.segStart;
      const t = Math.min(1, elapsed / segDur);

      const from = b.positions[b.segIdx];
      const to   = b.positions[b.segIdx + 1];

      // Horizontal: ease-out (Ball schwingt nach Peg-Treffer)
      // Vertikal: quadratisch (Gravitations-Beschleunigung)
      const ex = 1 - Math.pow(1 - t, 2.5);
      const ey = t * t;
      b.x = from.x + (to.x - from.x) * ex;
      b.y = from.y + (to.y - from.y) * ey;

      // Bogen: Ball "hopst" sichtbar über die Peg-Reihe (außer im letzten Drop-Segment).
      if (!isLastSeg) {
        const arch = Math.min(22, this.board.rowGap * 0.55);
        b.y -= Math.sin(t * Math.PI) * arch;
        // Leichte horizontale Wackler durch Pseudo-Reibung
        const jitter = Math.sin(t * Math.PI * 3 + b.wobblePhase) * 0.8;
        b.x += jitter;
      }

      if (t >= 1) {
        b.segIdx++;
        b.segStart = now;
        if (b.segIdx >= b.positions.length - 1) {
          // Endposition fixieren
          const fin = b.positions[b.positions.length - 1];
          b.x = fin.x; b.y = fin.y;
          b.done = true;
        }
      }
    },
  };

  return {
    buildBoard,
    computePathPositions,
    drawPegs,
    drawBall,
    BallManager,
  };
})();
