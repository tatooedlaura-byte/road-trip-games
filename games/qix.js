// Qix - Classic 1981 Taito Arcade Game
(function() {
    'use strict';

    // Logical playfield size. The canvas is scaled to fit its wrapper (keeping 4:3)
    // and rendered at HiDPI; all game logic stays in these 800x600 coordinates.
    const CANVAS_WIDTH = 800;
    const CANVAS_HEIGHT = 600;
    const GRID_SIZE = 4; // Size of grid cells for area tracking
    const GRID_COLS = CANVAS_WIDTH / GRID_SIZE;
    const GRID_ROWS = CANVAS_HEIGHT / GRID_SIZE;
    const RESPAWN_STEPS = 60;          // 1s at 60Hz
    const LEVEL_TRANSITION_STEPS = 120; // 2s at 60Hz
    const HIGH_SCORE_KEY = 'qixHighScore';

    // Landscape phones: shrink the D-pad so the playfield keeps some height
    const styleId = 'qix-styles';
    if (!document.getElementById(styleId)) {
        const style = document.createElement('style');
        style.id = styleId;
        style.textContent = `
            @media (orientation: landscape) and (max-height: 500px) {
                #qixGame .qix-dpad-btn { padding: 0.4rem 0.75rem !important; font-size: 1rem !important; }
            }
        `;
        document.head.appendChild(style);
    }

    let gameState = {
        canvas: null,
        ctx: null,
        gameStarted: false,
        gameOver: false,
        paused: false,

        // Player marker
        marker: {
            x: 0,
            y: CANVAS_HEIGHT / 2,
            speed: 2,
            drawing: false,
            drawSpeed: 'fast', // 'fast' or 'slow'
            onEdge: true,
            path: [], // Current drawing path
        },
        respawnTimer: 0,      // >0 while the marker is dead and waiting to respawn
        levelTransition: 0,   // >0 while "LEVEL COMPLETE" is shown

        // The Qix
        qixes: [],

        // Sparx
        sparx: [],
        sparxTimer: 0,
        sparxInterval: 600, // Steps until new Sparx spawn

        // Grid for tracking claimed/unclaimed areas
        grid: [],

        // Game state
        score: 0,
        lives: 3,
        level: 1,
        percentClaimed: 0,
        targetPercent: 75,
        best: 0,
        newBest: false,
    };

    // Directions currently held, most recent last (so the latest press wins)
    let heldDirs = [];
    let loop = null;
    let unregisterHidden = null;
    let controlsBound = false;

    // Offscreen canvas holding the claimed-area grid at 1px per cell
    let gridCanvas = null;
    let gridCtx = null;

    // Initialize game
    function initGame() {
        gameState.gameStarted = false;
        gameState.gameOver = false;
        gameState.paused = false;
        gameState.score = 0;
        gameState.lives = 3;
        gameState.level = 1;
        gameState.percentClaimed = 0;
        gameState.sparxTimer = 0;
        gameState.respawnTimer = 0;
        gameState.levelTransition = 0;
        gameState.newBest = false;
        gameState.best = window.ArcadeCommon ? window.ArcadeCommon.highScore(HIGH_SCORE_KEY, 0).best : 0;
        heldDirs = [];

        resetLevel();
    }

    function freshMarker() {
        return {
            x: 0,
            y: CANVAS_HEIGHT / 2,
            speed: 2, // Aligns with 4px grid
            drawing: false,
            drawSpeed: 'fast',
            onEdge: true,
            path: [],
        };
    }

    function resetLevel() {
        // Initialize grid - 0 = unclaimed, 1 = claimed
        gameState.grid = [];
        for (let y = 0; y < GRID_ROWS; y++) {
            gameState.grid[y] = [];
            for (let x = 0; x < GRID_COLS; x++) {
                // Mark edges as claimed
                if (x === 0 || x === GRID_COLS - 1 || y === 0 || y === GRID_ROWS - 1) {
                    gameState.grid[y][x] = 1;
                } else {
                    gameState.grid[y][x] = 0;
                }
            }
        }

        gameState.marker = freshMarker();
        gameState.respawnTimer = 0;
        gameState.levelTransition = 0;

        // Spawn Qix
        gameState.qixes = [];
        const numQixes = Math.min(1 + Math.floor(gameState.level / 5), 2);
        for (let i = 0; i < numQixes; i++) {
            spawnQix();
        }

        // Sparx disabled for better mobile experience
        gameState.sparx = [];

        calculatePercentClaimed();
        redrawGridCanvas();
    }

    function spawnQix() {
        gameState.qixes.push({
            x: CANVAS_WIDTH / 2 + (Math.random() - 0.5) * 200,
            y: CANVAS_HEIGHT / 2 + (Math.random() - 0.5) * 200,
            vx: (Math.random() - 0.5) * 4,
            vy: (Math.random() - 0.5) * 4,
            points: generateQixPoints(),
            rotation: 0,
            rotationSpeed: (Math.random() - 0.5) * 0.1,
        });
    }

    function generateQixPoints() {
        const points = [];
        const numSegments = 8;
        for (let i = 0; i < numSegments; i++) {
            points.push({
                x: (Math.random() - 0.5) * 60,
                y: (Math.random() - 0.5) * 60,
            });
        }
        return points;
    }

    function calculatePercentClaimed() {
        let claimed = 0;
        let total = 0;

        for (let y = 0; y < GRID_ROWS; y++) {
            for (let x = 0; x < GRID_COLS; x++) {
                total++;
                if (gameState.grid[y][x] === 1) {
                    claimed++;
                }
            }
        }

        gameState.percentClaimed = Math.floor((claimed / total) * 100);
    }

    // Repaint the offscreen claimed-area image. Only called when the grid changes.
    function redrawGridCanvas() {
        if (!gridCanvas) {
            gridCanvas = document.createElement('canvas');
            gridCanvas.width = GRID_COLS;
            gridCanvas.height = GRID_ROWS;
            gridCtx = gridCanvas.getContext('2d');
        }
        const img = gridCtx.createImageData(GRID_COLS, GRID_ROWS);
        const data = img.data;
        for (let y = 0; y < GRID_ROWS; y++) {
            const row = gameState.grid[y];
            for (let x = 0; x < GRID_COLS; x++) {
                if (row[x] === 1) {
                    const i = (y * GRID_COLS + x) * 4;
                    data[i] = 0x00;
                    data[i + 1] = 0x66;
                    data[i + 2] = 0xcc;
                    data[i + 3] = 255;
                }
            }
        }
        gridCtx.putImageData(img, 0, 0);
    }

    function isOnEdge(x, y) {
        const gx = Math.floor(x / GRID_SIZE);
        const gy = Math.floor(y / GRID_SIZE);

        if (gx < 0 || gx >= GRID_COLS || gy < 0 || gy >= GRID_ROWS) return false;

        // Check if on claimed area
        if (gameState.grid[gy][gx] === 1) {
            // Check if adjacent to unclaimed (include diagonals for better corner handling)
            const neighbors = [
                { x: gx - 1, y: gy },
                { x: gx + 1, y: gy },
                { x: gx, y: gy - 1 },
                { x: gx, y: gy + 1 },
                { x: gx - 1, y: gy - 1 },
                { x: gx + 1, y: gy - 1 },
                { x: gx - 1, y: gy + 1 },
                { x: gx + 1, y: gy + 1 },
            ];

            for (const n of neighbors) {
                if (n.x >= 0 && n.x < GRID_COLS && n.y >= 0 && n.y < GRID_ROWS) {
                    if (gameState.grid[n.y][n.x] === 0) {
                        return true;
                    }
                }
            }
        }

        return false;
    }

    function floodFill(startX, startY, visited) {
        const stack = [{ x: startX, y: startY }];
        const filled = [];
        let hitQix = false;

        while (stack.length > 0) {
            const { x, y } = stack.pop();

            if (x < 0 || x >= GRID_COLS || y < 0 || y >= GRID_ROWS) continue;
            if (visited[y][x]) continue;
            if (gameState.grid[y][x] === 1) continue; // Already claimed

            visited[y][x] = true;
            filled.push({ x, y });

            // Check if Qix is in this cell
            for (const qix of gameState.qixes) {
                const qgx = Math.floor(qix.x / GRID_SIZE);
                const qgy = Math.floor(qix.y / GRID_SIZE);
                if (qgx === x && qgy === y) {
                    hitQix = true;
                }
            }

            stack.push({ x: x - 1, y: y });
            stack.push({ x: x + 1, y: y });
            stack.push({ x: x, y: y - 1 });
            stack.push({ x: x, y: y + 1 });
        }

        return { filled, hitQix };
    }

    function claimArea() {
        if (gameState.marker.path.length < 2) return;

        // Mark path as claimed
        for (const point of gameState.marker.path) {
            const gx = Math.floor(point.x / GRID_SIZE);
            const gy = Math.floor(point.y / GRID_SIZE);
            if (gx >= 0 && gx < GRID_COLS && gy >= 0 && gy < GRID_ROWS) {
                gameState.grid[gy][gx] = 1;
            }
        }

        // Find all unclaimed regions
        const visited = [];
        for (let y = 0; y < GRID_ROWS; y++) {
            visited[y] = new Array(GRID_COLS).fill(false);
        }

        const regions = [];
        for (let y = 0; y < GRID_ROWS; y++) {
            for (let x = 0; x < GRID_COLS; x++) {
                if (!visited[y][x] && gameState.grid[y][x] === 0) {
                    regions.push(floodFill(x, y, visited));
                }
            }
        }

        // Claim regions that don't contain Qix
        let totalClaimed = 0;
        for (const region of regions) {
            if (!region.hitQix) {
                for (const cell of region.filled) {
                    gameState.grid[cell.y][cell.x] = 1;
                    totalClaimed++;
                }
            }
        }

        // Award points
        const multiplier = gameState.marker.drawSpeed === 'slow' ? 2 : 1;
        gameState.score += totalClaimed * 10 * multiplier;

        calculatePercentClaimed();
        redrawGridCanvas();
        gameState.marker.path = [];

        // Check level complete - freeze play until the next level is set up
        if (gameState.percentClaimed >= gameState.targetPercent) {
            const bonus = (gameState.percentClaimed - gameState.targetPercent) * 1000;
            gameState.score += bonus;
            gameState.level++;
            gameState.levelTransition = LEVEL_TRANSITION_STEPS;
        }
    }

    function loseLife() {
        if (gameState.respawnTimer > 0 || gameState.gameOver) return;
        gameState.lives--;

        // Stop drawing immediately so the Qix can't hit the same path again
        gameState.marker.drawing = false;
        gameState.marker.path = [];

        if (gameState.lives > 0) {
            gameState.respawnTimer = RESPAWN_STEPS;
        } else {
            endGame();
        }
    }

    function endGame() {
        gameState.gameOver = true;
        heldDirs = [];
        const hs = window.ArcadeCommon
            ? window.ArcadeCommon.highScore(HIGH_SCORE_KEY, gameState.score)
            : { best: gameState.best, isNew: false };
        gameState.best = hs.best;
        gameState.newBest = hs.isNew;
        updateOverlay();
    }

    function currentDir() {
        return heldDirs.length ? heldDirs[heldDirs.length - 1] : null;
    }

    function isHelpOpen() {
        const help = document.getElementById('qixHelpModal');
        return !!help && help.style.display === 'flex';
    }

    // One fixed 60Hz simulation step
    function update() {
        if (!gameState.gameStarted || gameState.gameOver || gameState.paused || isHelpOpen()) return;

        // Level complete: freeze everything until the next level loads
        if (gameState.levelTransition > 0) {
            gameState.levelTransition--;
            if (gameState.levelTransition === 0) {
                resetLevel();
            }
            return;
        }

        const marker = gameState.marker;

        // Update Qix movement
        for (const qix of gameState.qixes) {
            qix.x += qix.vx;
            qix.y += qix.vy;
            qix.rotation += qix.rotationSpeed;

            // Bounce off claimed areas
            const gx = Math.floor(qix.x / GRID_SIZE);
            const gy = Math.floor(qix.y / GRID_SIZE);

            if (gx >= 0 && gx < GRID_COLS && gy >= 0 && gy < GRID_ROWS) {
                if (gameState.grid[gy][gx] === 1) {
                    qix.vx *= -1;
                    qix.vy *= -1;
                    qix.x += qix.vx * 2;
                    qix.y += qix.vy * 2;
                }
            }

            // Bounce off edges
            if (qix.x < 50 || qix.x > CANVAS_WIDTH - 50) qix.vx *= -1;
            if (qix.y < 50 || qix.y > CANVAS_HEIGHT - 50) qix.vy *= -1;

            // Random direction changes
            if (Math.random() < 0.02) {
                qix.vx += (Math.random() - 0.5) * 2;
                qix.vy += (Math.random() - 0.5) * 2;

                const speed = Math.sqrt(qix.vx ** 2 + qix.vy ** 2);
                if (speed > 5) {
                    qix.vx = (qix.vx / speed) * 5;
                    qix.vy = (qix.vy / speed) * 5;
                }
            }
        }

        // Marker is dead: wait, then respawn on the left edge
        if (gameState.respawnTimer > 0) {
            gameState.respawnTimer--;
            if (gameState.respawnTimer === 0) {
                gameState.marker = freshMarker();
            }
            return;
        }

        // Update Sparx (currently none spawn)
        for (let i = gameState.sparx.length - 1; i >= 0; i--) {
            const sparx = gameState.sparx[i];
            sparx.position += sparx.clockwise ? sparx.speed : -sparx.speed;

            const perimeterLength = (CANVAS_WIDTH + CANVAS_HEIGHT) * 2;
            sparx.position = ((sparx.position % perimeterLength) + perimeterLength) % perimeterLength;

            if (sparx.position < CANVAS_WIDTH) {
                sparx.x = sparx.position;
                sparx.y = 0;
            } else if (sparx.position < CANVAS_WIDTH + CANVAS_HEIGHT) {
                sparx.x = CANVAS_WIDTH;
                sparx.y = sparx.position - CANVAS_WIDTH;
            } else if (sparx.position < CANVAS_WIDTH * 2 + CANVAS_HEIGHT) {
                sparx.x = CANVAS_WIDTH - (sparx.position - CANVAS_WIDTH - CANVAS_HEIGHT);
                sparx.y = CANVAS_HEIGHT;
            } else {
                sparx.x = 0;
                sparx.y = CANVAS_HEIGHT - (sparx.position - CANVAS_WIDTH * 2 - CANVAS_HEIGHT);
            }

            const dist = Math.sqrt((sparx.x - marker.x) ** 2 + (sparx.y - marker.y) ** 2);
            if (dist < 10) {
                loseLife();
                return;
            }
        }

        // Move marker - one direction at a time, most recently pressed wins
        let dx = 0, dy = 0;
        switch (currentDir()) {
            case 'up': dy = -1; break;
            case 'down': dy = 1; break;
            case 'left': dx = -1; break;
            case 'right': dx = 1; break;
        }

        if (dx !== 0 || dy !== 0) {
            const newX = marker.x + dx * marker.speed;
            const newY = marker.y + dy * marker.speed;

            if (newX >= 0 && newX <= CANVAS_WIDTH && newY >= 0 && newY <= CANVAS_HEIGHT) {
                if (marker.drawing) {
                    marker.x = newX;
                    marker.y = newY;
                    marker.path.push({ x: marker.x, y: marker.y });

                    // Completed a box (back to edge)
                    if (isOnEdge(marker.x, marker.y)) {
                        marker.drawing = false;
                        marker.onEdge = true;
                        claimArea();
                        return;
                    }
                } else if (isOnEdge(newX, newY)) {
                    // Moving along edge
                    marker.x = newX;
                    marker.y = newY;
                } else if (marker.onEdge) {
                    // Moving off edge into unclaimed area - auto-start drawing
                    marker.drawing = true;
                    marker.onEdge = false;
                    marker.path = [{ x: marker.x, y: marker.y }];
                    marker.x = newX;
                    marker.y = newY;
                    marker.path.push({ x: marker.x, y: marker.y });
                }
            }
        }

        // Check if a Qix hit the path being drawn
        if (marker.drawing) {
            for (const qix of gameState.qixes) {
                for (const point of marker.path) {
                    if ((qix.x - point.x) ** 2 + (qix.y - point.y) ** 2 < 400) {
                        loseLife();
                        return;
                    }
                }
            }
        }
    }

    function render() {
        const ctx = gameState.ctx;
        const canvas = gameState.canvas;
        if (!ctx || !canvas) return;

        // Map 800x600 logical coords onto the HiDPI backing store
        ctx.setTransform(canvas.width / CANVAS_WIDTH, 0, 0, canvas.height / CANVAS_HEIGHT, 0, 0);

        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        // Claimed areas (pre-rendered offscreen)
        if (gridCanvas) {
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(gridCanvas, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        }

        // Current path
        const marker = gameState.marker;
        if (marker.path.length > 0) {
            ctx.strokeStyle = marker.drawSpeed === 'slow' ? '#ff6600' : '#00ccff';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(marker.path[0].x, marker.path[0].y);
            for (let i = 1; i < marker.path.length; i++) {
                ctx.lineTo(marker.path[i].x, marker.path[i].y);
            }
            ctx.stroke();
        }

        // Qix
        for (const qix of gameState.qixes) {
            ctx.save();
            ctx.translate(qix.x, qix.y);
            ctx.rotate(qix.rotation);
            ctx.strokeStyle = '#ff0066';
            ctx.lineWidth = 3;
            ctx.beginPath();
            for (let i = 0; i < qix.points.length; i++) {
                const p1 = qix.points[i];
                const p2 = qix.points[(i + 1) % qix.points.length];
                ctx.moveTo(p1.x, p1.y);
                ctx.lineTo(p2.x, p2.y);
            }
            ctx.stroke();
            ctx.restore();
        }

        // Sparx
        for (const sparx of gameState.sparx) {
            ctx.fillStyle = sparx.super ? '#ffff00' : '#ff3333';
            ctx.beginPath();
            ctx.arc(sparx.x, sparx.y, 5, 0, Math.PI * 2);
            ctx.fill();
        }

        // Marker (blinks red while waiting to respawn)
        const dead = gameState.respawnTimer > 0;
        if (!dead || Math.floor(gameState.respawnTimer / 6) % 2 === 0) {
            ctx.save();
            ctx.translate(marker.x, marker.y);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = dead ? '#ff3333' : '#00ff00';
            ctx.fillRect(-8, -8, 16, 16);
            ctx.restore();
        }

        if (gameState.levelTransition > 0) {
            ctx.fillStyle = 'rgba(0, 255, 0, 0.3)';
            ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        }

        updateHud();
        updateOverlay();
    }

    // ---- DOM HUD / overlay (readable at any canvas scale) ----
    const hudCache = {};
    function setText(id, value) {
        if (hudCache[id] === value) return;
        hudCache[id] = value;
        const el = document.getElementById(id);
        if (el) el.textContent = value;
    }

    function updateHud() {
        setText('qixScore', String(gameState.score));
        setText('qixLives', String(gameState.lives));
        setText('qixLevel', String(gameState.level));
        setText('qixPercent', String(gameState.percentClaimed));
        setText('qixBest', String(Math.max(gameState.best, gameState.score)));
    }

    let overlayKey = '';
    function updateOverlay() {
        const overlay = document.getElementById('qixOverlay');
        if (!overlay) return;
        let key, html;
        if (gameState.gameOver) {
            key = 'over';
            html = `<div style="font-size: 2rem; font-weight: bold; color: #f87171;">GAME OVER</div>
                <div style="font-size: 1.1rem; margin-top: 0.5rem;">Score: <b style="color:#4ade80;">${gameState.score}</b></div>
                <div style="font-size: 0.95rem; margin-top: 0.25rem; color: #fbbf24;">${gameState.newBest ? '🏆 New high score!' : 'Best: ' + gameState.best}</div>
                <div style="font-size: 0.9rem; margin-top: 0.25rem; color: #9ca3af;">Level reached: ${gameState.level}</div>
                <button onclick="restartQix()" style="margin-top: 1rem; padding: 0.7rem 1.4rem; font-size: 1rem; font-weight: bold; background: linear-gradient(145deg, #22c55e, #16a34a); color: white; border: none; border-radius: 8px; touch-action: manipulation;">Play Again</button>`;
        } else if (gameState.paused) {
            key = 'paused';
            html = `<div style="font-size: 2rem; font-weight: bold; color: #fbbf24;">PAUSED</div>
                <div style="font-size: 1rem; margin-top: 0.5rem; color: #e5e7eb;">Tap to resume</div>`;
        } else if (!gameState.gameStarted) {
            key = 'start';
            html = `<div style="font-size: 2.2rem; font-weight: bold; color: #00ccff;">QIX</div>
                <div style="font-size: 1rem; margin-top: 0.5rem;">Press any direction to start</div>
                <div style="font-size: 0.85rem; margin-top: 0.75rem; color: #9ca3af; line-height: 1.5;">Move off the edge to draw lines<br>Claim ${gameState.targetPercent}% of the playfield!</div>`;
        } else if (gameState.levelTransition > 0) {
            key = 'level';
            html = `<div style="font-size: 1.8rem; font-weight: bold; color: #4ade80;">LEVEL COMPLETE!</div>
                <div style="font-size: 1rem; margin-top: 0.5rem;">Get ready for level ${gameState.level}</div>`;
        } else {
            key = 'none';
            html = '';
        }
        if (key === overlayKey) return;
        overlayKey = key;
        overlay.innerHTML = html;
        overlay.style.display = key === 'none' ? 'none' : 'flex';
        overlay.style.background = key === 'level' ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.7)';
    }

    // ---- Sizing ----
    function resizeCanvas() {
        const wrapper = document.getElementById('qixCanvasWrapper');
        const canvas = gameState.canvas;
        if (!wrapper || !canvas || !window.ArcadeCommon) return;

        let w = wrapper.clientWidth;
        let h = wrapper.clientHeight;
        if (w === 0 || h === 0) {
            w = window.innerWidth;
            h = window.innerHeight - 200;
        }
        const scale = Math.max(0.1, Math.min(w / CANVAS_WIDTH, h / CANVAS_HEIGHT));
        const cssW = Math.floor(CANVAS_WIDTH * scale);
        const cssH = Math.floor(CANVAS_HEIGHT * scale);
        gameState.ctx = window.ArcadeCommon.setupHiDPICanvas(canvas, cssW, cssH);
        render();
    }

    function onResize() {
        // Let the layout settle (orientationchange fires before the new size applies)
        requestAnimationFrame(resizeCanvas);
    }

    // ---- Input ----
    function startIfNeeded() {
        if (!gameState.gameStarted && !gameState.gameOver) {
            gameState.gameStarted = true;
        }
    }

    function pressDir(dir) {
        if (gameState.paused) return;
        startIfNeeded();
        heldDirs = heldDirs.filter(d => d !== dir);
        heldDirs.push(dir);
    }

    function releaseDir(dir) {
        heldDirs = heldDirs.filter(d => d !== dir);
    }

    const KEY_DIRS = {
        ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
        w: 'up', s: 'down', a: 'left', d: 'right',
        W: 'up', S: 'down', A: 'left', D: 'right',
    };

    function handleKeyDown(e) {
        if (document.hidden) return;
        const dir = KEY_DIRS[e.key];
        if (dir || e.key === ' ') e.preventDefault();
        if (e.key === 'p' || e.key === 'P') {
            if (!e.repeat) togglePause();
            return;
        }
        if (dir) {
            if (gameState.paused) { resumeGame(); return; }
            if (!e.repeat) pressDir(dir);
        }
    }

    function handleKeyUp(e) {
        const dir = KEY_DIRS[e.key];
        if (dir) releaseDir(dir);
    }

    function bindDirButton(id, dir) {
        const btn = document.getElementById(id);
        if (!btn) return;
        btn.addEventListener('touchstart', (e) => { e.preventDefault(); pressDir(dir); }, { passive: false });
        btn.addEventListener('touchend', (e) => { e.preventDefault(); releaseDir(dir); }, { passive: false });
        btn.addEventListener('touchcancel', () => releaseDir(dir));
        btn.addEventListener('mousedown', (e) => { e.preventDefault(); pressDir(dir); });
        btn.addEventListener('mouseup', () => releaseDir(dir));
        btn.addEventListener('mouseleave', () => releaseDir(dir));
    }

    function bindControlsOnce() {
        if (controlsBound) return;
        controlsBound = true;
        bindDirButton('qixUpBtn', 'up');
        bindDirButton('qixDownBtn', 'down');
        bindDirButton('qixLeftBtn', 'left');
        bindDirButton('qixRightBtn', 'right');
        const overlay = document.getElementById('qixOverlay');
        if (overlay) {
            overlay.addEventListener('click', () => {
                if (gameState.paused) resumeGame();
            });
        }
    }

    // ---- Pause ----
    function pauseGame() {
        if (gameState.gameOver) return;
        gameState.paused = true;
        heldDirs = [];
        updateOverlay();
    }

    function resumeGame() {
        gameState.paused = false;
        updateOverlay();
    }

    function togglePause() {
        if (gameState.paused) resumeGame();
        else pauseGame();
    }

    // ---- Lifecycle ----
    function startLoop() {
        if (loop) loop.stop();
        loop = window.ArcadeCommon.fixedStep(update, render);
        loop.start();
    }

    function stopLoop() {
        if (loop) {
            loop.stop();
            loop = null;
        }
    }

    function startNewGame() {
        initGame();
        overlayKey = '';
        for (const k in hudCache) delete hudCache[k];
        resizeCanvas();
        startLoop();
    }

    window.launchQix = function() {
        if (typeof hideAllMenus === 'function') hideAllMenus();
        document.getElementById('qixGame').style.display = 'flex';
        gameState.canvas = document.getElementById('qixCanvas');

        bindControlsOnce();
        document.removeEventListener('keydown', handleKeyDown);
        document.removeEventListener('keyup', handleKeyUp);
        document.addEventListener('keydown', handleKeyDown);
        document.addEventListener('keyup', handleKeyUp);
        window.addEventListener('resize', onResize);
        window.addEventListener('orientationchange', onResize);
        if (unregisterHidden) unregisterHidden();
        unregisterHidden = window.ArcadeCommon.onHidden(pauseGame);

        // Double RAF so the flex layout has real dimensions
        requestAnimationFrame(() => {
            requestAnimationFrame(startNewGame);
        });
    };

    window.exitQix = function() {
        stopLoop();
        heldDirs = [];
        document.removeEventListener('keydown', handleKeyDown);
        document.removeEventListener('keyup', handleKeyUp);
        window.removeEventListener('resize', onResize);
        window.removeEventListener('orientationchange', onResize);
        if (unregisterHidden) {
            unregisterHidden();
            unregisterHidden = null;
        }
        const help = document.getElementById('qixHelpModal');
        if (help) help.style.display = 'none';

        document.getElementById('qixGame').style.display = 'none';
        document.getElementById('arcadeMenu').style.display = 'block';
    };

    window.restartQix = function() {
        startNewGame();
    };

    window.qixTogglePause = function() {
        if (gameState.gameStarted) togglePause();
    };

    window.qixShowHelp = function() {
        heldDirs = [];
        const help = document.getElementById('qixHelpModal');
        if (help) help.style.display = 'flex';
    };

    window.qixHideHelp = function() {
        const help = document.getElementById('qixHelpModal');
        if (help) help.style.display = 'none';
    };

})();
