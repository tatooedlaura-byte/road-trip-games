// Frogger - Classic 1981 Konami arcade game
(function() {
    'use strict';

    // Dynamic canvas sizing
    let CANVAS_WIDTH = 650;
    let CANVAS_HEIGHT = 520;
    let TILE_SIZE = 40;
    let scaleFactor = 1;

    // Grid constants (fixed)
    const COLS = 13;
    const ROWS = 13;

    // Resize canvas to fill wrapper
    function onResize() {
        // orientationchange fires before the new layout applies
        requestAnimationFrame(() => {
            resizeCanvas();
            if (gameState.ctx) renderGame();
        });
    }

    function resizeCanvas() {
        const wrapper = document.getElementById('froggerCanvasWrapper');
        if (!wrapper || !gameState.canvas) return;

        let w = wrapper.clientWidth;
        let h = wrapper.clientHeight;

        if (w === 0 || h === 0) {
            w = window.innerWidth;
            h = window.innerHeight - 150;
        }

        // Calculate tile size to fit grid in available space
        const tileW = Math.floor(w / COLS);
        const tileH = Math.floor(h / ROWS);
        TILE_SIZE = Math.min(tileW, tileH);

        // Set canvas to exact grid size
        CANVAS_WIDTH = TILE_SIZE * COLS;
        CANVAS_HEIGHT = TILE_SIZE * ROWS;

        // HiDPI backing store (dpr capped at 2); drawing stays in CSS pixels
        gameState.ctx = window.ArcadeCommon.setupHiDPICanvas(gameState.canvas, CANVAS_WIDTH, CANVAS_HEIGHT);

        // Scale factor for text and other elements
        scaleFactor = TILE_SIZE / 40; // 40 was original tile size
    }

    const HIGH_SCORE_KEY = 'froggerHighScore';
    let unregisterHidden = null;

    // Lane configuration
    const ROAD_LANES = [7, 8, 9, 10, 11]; // Rows with vehicles
    const WATER_LANES = [1, 2, 3, 4, 5]; // Rows with logs/turtles
    const SAFE_LANES = [0, 6, 12]; // Safe zones
    const HOME_ROW = 0;
    const START_ROW = 12;

    // Home positions (lily pads)
    const HOME_POSITIONS = [1, 3, 5, 7, 9, 11]; // Column positions

    // Vehicle types and speeds (base speeds - much slower)
    const VEHICLE_TYPES = [
        { emoji: '🚗', width: 1, speed: 0.6, color: '#e74c3c' },
        { emoji: '🚕', width: 1, speed: 0.7, color: '#f39c12' },
        { emoji: '🚙', width: 1, speed: 0.5, color: '#3498db' },
        { emoji: '🚚', width: 2, speed: 0.4, color: '#95a5a6' },
        { emoji: '🚌', width: 2, speed: 0.45, color: '#9b59b6' }
    ];

    // River obstacle types (base speeds - much slower, wider for more room)
    const LOG_TYPES = [
        { emoji: '🪵', width: 5, speed: 0.5 },  // Increased from 3 to 5
        { emoji: '🪵', width: 6, speed: 0.4 },  // Increased from 4 to 6
        { emoji: '🪵', width: 4, speed: 0.6 }   // Increased from 2 to 4
    ];

    // Game state
    let gameState = {
        canvas: null,
        ctx: null,
        frog: { row: START_ROW, col: 6, moving: false, moveProgress: 0 },
        lives: 3,
        score: 0,
        level: 1,
        timeLeft: 60,
        timeMax: 60,
        gameOver: false,
        won: false,
        homesOccupied: [false, false, false, false, false, false],
        frogsHome: 0,
        vehicles: [],
        waterObstacles: [],
        keys: { up: false, down: false, left: false, right: false },
        moveQueued: null,
        targetLog: null, // Track log frog is jumping to
        loop: null,
        paused: false,
        best: 0,
        specialItems: [], // Lady frog, flies
        crocodiles: [] // Crocodile positions on logs
    };

    // Initialize game
    function initGame() {
        const canvas = document.getElementById('froggerCanvas');
        if (!canvas) return;

        gameState.canvas = canvas;
        gameState.ctx = canvas.getContext('2d');

        resetGame();
        startLoop();
    }

    function startLoop() {
        if (gameState.loop) gameState.loop.stop();
        // Fixed 60Hz simulation: all per-step speeds below assume 60 steps/second
        gameState.loop = window.ArcadeCommon.fixedStep(updateGame, renderGame);
        gameState.loop.start();
    }

    function stopLoop() {
        if (gameState.loop) {
            gameState.loop.stop();
            gameState.loop = null;
        }
    }

    function resetGame() {
        gameState.score = 0;
        gameState.lives = 3;
        gameState.level = 1;
        gameState.gameOver = false;
        gameState.won = false;
        gameState.homesOccupied = [false, false, false, false, false, false];
        gameState.frogsHome = 0;
        gameState.timeMax = 60;
        gameState.paused = false;
        gameState.best = window.ArcadeCommon.highScore(HIGH_SCORE_KEY, 0).best;
        const goScreen = document.getElementById('froggerGameOverScreen');
        if (goScreen) goScreen.style.display = 'none';
        resetLevel();
    }

    function resetLevel() {
        gameState.timeLeft = gameState.timeMax;
        gameState.frog = { row: START_ROW, col: 6, moving: false, moveProgress: 0 };
        gameState.moveQueued = null;
        createVehicles();
        createWaterObstacles();
        createSpecialItems();
    }

    function resetFrog() {
        gameState.frog = { row: START_ROW, col: 6, moving: false, moveProgress: 0 };
        gameState.moveQueued = null;
        gameState.timeLeft = gameState.timeMax;
    }

    // Create vehicles for road lanes
    function createVehicles() {
        gameState.vehicles = [];

        ROAD_LANES.forEach((row, index) => {
            const direction = index % 2 === 0 ? 1 : -1; // Alternate directions
            const vehicleType = VEHICLE_TYPES[index % VEHICLE_TYPES.length];
            const speed = vehicleType.speed * (1 + gameState.level * 0.05) * direction; // Reduced from 0.1 to 0.05
            const gap = 7 + Math.random() * 3; // Increased from 5-7 to 7-10

            // Create vehicles across wider area to ensure smooth wrapping
            const numVehicles = Math.ceil(COLS * 1.5 / gap);
            for (let i = 0; i < numVehicles; i++) {
                gameState.vehicles.push({
                    row: row,
                    col: (i * gap) + (Math.random() * gap * 0.3) - COLS * 0.25,
                    type: vehicleType,
                    speed: speed,
                    direction: direction
                });
            }
        });
    }

    // Create logs and turtles for water lanes
    function createWaterObstacles() {
        gameState.waterObstacles = [];
        gameState.crocodiles = [];

        WATER_LANES.forEach((row, index) => {
            const direction = index % 2 === 0 ? -1 : 1; // Alternate opposite from road
            const logType = LOG_TYPES[index % LOG_TYPES.length];
            const isTurtle = index % 2 === 1;
            const speed = logType.speed * (1 + gameState.level * 0.04) * direction; // Reduced from 0.08 to 0.04
            const gap = 8 + Math.random() * 3; // Increased from 6-8 to 8-11

            // Create obstacles across wider area to ensure smooth wrapping
            const numObstacles = Math.ceil(COLS * 1.8 / gap);
            for (let i = 0; i < numObstacles; i++) {
                const obstacle = {
                    row: row,
                    col: (i * gap) + (Math.random() * gap * 0.3) - COLS * 0.3,
                    width: logType.width,
                    speed: speed,
                    direction: direction,
                    isTurtle: isTurtle,
                    diving: false,
                    diveTimer: Math.random() * 300 + 200
                };

                gameState.waterObstacles.push(obstacle);

                // Some logs are crocodiles (level 2+)
                if (!isTurtle && gameState.level >= 2 && Math.random() < 0.15) {
                    gameState.crocodiles.push({
                        obstacle: obstacle,
                        mouthOpen: false,
                        mouthTimer: Math.random() * 200 + 100
                    });
                }
            }
        });
    }

    // Create special items (lady frog, flies)
    function createSpecialItems() {
        gameState.specialItems = [];

        // Maybe spawn a fly in one of the homes
        if (Math.random() < 0.3) {
            const availableHomes = HOME_POSITIONS.filter((_, i) => !gameState.homesOccupied[i]);
            if (availableHomes.length > 0) {
                const homeCol = availableHomes[Math.floor(Math.random() * availableHomes.length)];
                gameState.specialItems.push({
                    type: 'fly',
                    row: HOME_ROW,
                    col: homeCol,
                    points: 200
                });
            }
        }

        // Maybe spawn a lady frog on a log
        if (Math.random() < 0.2 && gameState.waterObstacles.length > 0) {
            const randomObstacle = gameState.waterObstacles[Math.floor(Math.random() * gameState.waterObstacles.length)];
            if (!randomObstacle.isTurtle) {
                gameState.specialItems.push({
                    type: 'ladyFrog',
                    row: randomObstacle.row,
                    col: randomObstacle.col + 1,
                    obstacle: randomObstacle,
                    points: 200
                });
            }
        }
    }

    // Keyboard controls (named so they can be removed on exit)
    const KEY_DIRS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

    function handleKeyDown(e) {
        if (document.hidden) return;
        const dir = KEY_DIRS[e.key];
        if (dir) e.preventDefault(); // Prevent page scroll
        if (e.key === 'p' || e.key === 'P') {
            if (!e.repeat) togglePause();
            return;
        }
        if (!dir || gameState.gameOver) return;
        if (gameState.paused) {
            resumeGame();
            return;
        }
        if (!gameState.keys[dir]) {
            gameState.keys[dir] = true;
            queueMove(dir);
        }
    }

    function handleKeyUp(e) {
        const dir = KEY_DIRS[e.key];
        if (dir) {
            e.preventDefault();
            gameState.keys[dir] = false;
        }
    }

    // Setup mobile touch controls
    let mobileControlsBound = false;
    function setupMobileControls() {
        // Buttons live in static HTML, so bind once (re-binding each launch stacked handlers)
        if (mobileControlsBound) return;
        mobileControlsBound = true;

        function setupButton(id, direction) {
            const btn = document.getElementById(id);
            if (!btn) return;

            btn.addEventListener('touchstart', (e) => {
                e.preventDefault();
                pressDirection(direction);
            }, { passive: false });

            // touchstart's preventDefault suppresses the emulated click, so this is mouse only
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                pressDirection(direction);
            });
        }

        setupButton('froggerBtnUp', 'up');
        setupButton('froggerBtnDown', 'down');
        setupButton('froggerBtnLeft', 'left');
        setupButton('froggerBtnRight', 'right');

        // NEW button handler
        const btnNew = document.getElementById('froggerBtnNew');
        if (btnNew) {
            btnNew.addEventListener('click', () => {
                resetGame();
            });
        }

        // Tapping the pause overlay resumes
        const overlay = getPauseOverlay();
        if (overlay) overlay.addEventListener('click', resumeGame);
    }

    function pressDirection(direction) {
        if (gameState.gameOver) return;
        if (gameState.paused) {
            resumeGame();
            return;
        }
        queueMove(direction);
    }

    // ---- Pause (visibility / P key) ----
    function getPauseOverlay() {
        let overlay = document.getElementById('froggerPauseOverlay');
        if (!overlay) {
            const section = document.getElementById('froggerGame');
            if (!section) return null;
            overlay = document.createElement('div');
            overlay.id = 'froggerPauseOverlay';
            overlay.style.cssText = 'display: none; position: absolute; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.75); z-index: 90; flex-direction: column; align-items: center; justify-content: center; color: white; text-align: center; -webkit-user-select: none;';
            overlay.innerHTML = '<div style="font-size: 2rem; font-weight: bold; color: #fbbf24;">PAUSED</div><div style="font-size: 1rem; margin-top: 0.5rem;">Tap to resume</div>';
            section.appendChild(overlay);
        }
        return overlay;
    }

    function pauseGame() {
        if (gameState.gameOver) return;
        gameState.paused = true;
        gameState.keys = { up: false, down: false, left: false, right: false };
        const overlay = getPauseOverlay();
        if (overlay) overlay.style.display = 'flex';
    }

    function resumeGame() {
        gameState.paused = false;
        const overlay = getPauseOverlay();
        if (overlay) overlay.style.display = 'none';
    }

    function togglePause() {
        if (gameState.paused) resumeGame();
        else pauseGame();
    }

    function isHelpOpen() {
        const help = document.getElementById('froggerHelp');
        return !!help && help.style.display === 'flex';
    }

    // Queue a movement
    function queueMove(direction) {
        if (!gameState.frog.moving) {
            gameState.moveQueued = direction;
        }
    }

    // Process queued movement
    function processMove() {
        if (gameState.moveQueued && !gameState.frog.moving) {
            const direction = gameState.moveQueued;
            gameState.moveQueued = null;

            let newRow = gameState.frog.row;
            let newCol = gameState.frog.col;

            if (direction === 'up') newRow--;
            else if (direction === 'down') newRow++;
            else if (direction === 'left') newCol--;
            else if (direction === 'right') newCol++;

            // Check boundaries
            if (newRow < 0 || newRow >= ROWS || newCol < 0 || newCol >= COLS) {
                return; // Can't move out of bounds
            }

            // When moving up/down, snap column to nearest integer for cleaner positioning
            if (direction === 'up' || direction === 'down') {
                newCol = Math.round(newCol);
                // Re-check boundaries after snapping
                if (newCol < 0 || newCol >= COLS) {
                    return;
                }
            }

            // Award points for moving forward
            if (direction === 'up' && newRow < gameState.frog.row) {
                gameState.score += 10;
            }

            gameState.frog.row = newRow;
            gameState.frog.col = newCol;
            gameState.frog.moving = true;
            gameState.frog.moveProgress = 0;

            // If landing on a water lane, track the target log to move with it during animation
            if (WATER_LANES.includes(newRow)) {
                gameState.frog.targetLog = getWaterObstacleAt(newRow, newCol);
            } else {
                gameState.frog.targetLog = null;
            }
        }
    }

    // Update game state
    function updateGame(dt) {
        if (gameState.gameOver || gameState.paused || isHelpOpen()) return;

        // Countdown runs on game time, so it stops while paused/hidden/help is open
        if (!gameState.frog.moving) {
            gameState.timeLeft -= dt;
            if (gameState.timeLeft <= 0) {
                loseLife();
                if (gameState.gameOver) return;
            }
        }

        // Process queued movement
        processMove();

        // Update frog movement animation
        if (gameState.frog.moving) {
            gameState.frog.moveProgress += 0.2;

            // If jumping to a water lane with a target log, move frog with it during animation
            if (gameState.frog.targetLog && !gameState.frog.targetLog.diving) {
                gameState.frog.col += gameState.frog.targetLog.speed * 0.05;
            }

            if (gameState.frog.moveProgress >= 1) {
                gameState.frog.moving = false;
                gameState.frog.moveProgress = 0;
                gameState.frog.targetLog = null;

                // Check for collisions/events after move completes
                if (checkFrogPosition()) return;
            }
        }

        // Update vehicles
        for (let vehicle of gameState.vehicles) {
            vehicle.col += vehicle.speed * 0.05;

            // Wrap around with larger boundaries for wider screen
            if (vehicle.direction > 0 && vehicle.col > COLS + 3) {
                vehicle.col = -vehicle.type.width - 3;
            } else if (vehicle.direction < 0 && vehicle.col < -vehicle.type.width - 3) {
                vehicle.col = COLS + 3;
            }
        }

        // Update water obstacles
        for (let obstacle of gameState.waterObstacles) {
            obstacle.col += obstacle.speed * 0.05;

            // Wrap around with larger boundaries for wider screen
            if (obstacle.direction > 0 && obstacle.col > COLS + 4) {
                obstacle.col = -obstacle.width - 4;
            } else if (obstacle.direction < 0 && obstacle.col < -obstacle.width - 4) {
                obstacle.col = COLS + 4;
            }

            // Update turtle diving
            if (obstacle.isTurtle) {
                obstacle.diveTimer--;
                if (obstacle.diveTimer <= 0) {
                    obstacle.diving = !obstacle.diving;
                    obstacle.diveTimer = obstacle.diving ? 60 : 200;
                }
            }
        }

        // Cars hit the frog whenever they overlap it, not only when it lands
        if (checkVehicleCollision()) return;

        // Update crocodiles
        for (let croc of gameState.crocodiles) {
            croc.mouthTimer--;
            if (croc.mouthTimer <= 0) {
                croc.mouthOpen = !croc.mouthOpen;
                croc.mouthTimer = croc.mouthOpen ? 60 : 150;
            }
        }

        // Move frog with water obstacle if standing on one
        if (!gameState.frog.moving && WATER_LANES.includes(gameState.frog.row)) {
            const standingOn = getWaterObstacleAt(gameState.frog.row, gameState.frog.col);

            // Die if not on any obstacle or if turtle is diving
            if (!standingOn || (standingOn.isTurtle && standingOn.diving)) {
                loseLife();
                return;
            }

            // Move with the obstacle
            gameState.frog.col += standingOn.speed * 0.05;

            // Check if frog went off screen
            if (gameState.frog.col < 0 || gameState.frog.col >= COLS) {
                loseLife();
            }
        }

        // Update lady frog position (follows her log)
        for (let item of gameState.specialItems) {
            if (item.type === 'ladyFrog' && item.obstacle) {
                item.col = item.obstacle.col + 1;
            }
        }

        updateDisplay();
    }

    // Vehicle collision against the frog's current lane/column
    function checkVehicleCollision() {
        const { row, col } = gameState.frog;
        if (!ROAD_LANES.includes(row)) return false;
        const frogLeft = col + 0.1;
        const frogRight = col + 0.9;
        for (let vehicle of gameState.vehicles) {
            if (vehicle.row === row) {
                const vehLeft = vehicle.col;
                const vehRight = vehicle.col + vehicle.type.width;
                if (frogRight > vehLeft && frogLeft < vehRight) {
                    loseLife();
                    return true;
                }
            }
        }
        return false;
    }

    // Collect any special item (fly in a home, lady frog on a log) at the frog's spot
    function collectItems(row, col) {
        for (let i = gameState.specialItems.length - 1; i >= 0; i--) {
            const item = gameState.specialItems[i];
            if (item.row === row && Math.abs(item.col - col) < 0.8) {
                gameState.score += item.points;
                gameState.specialItems.splice(i, 1);
            }
        }
    }

    // Check frog position after a hop. Returns true if the frog died or was reset.
    function checkFrogPosition() {
        const { row, col } = gameState.frog;

        // Check if reached home
        if (row === HOME_ROW) {
            // Find closest home position (handles float column positions)
            let homeIndex = -1;
            for (let i = 0; i < HOME_POSITIONS.length; i++) {
                if (Math.abs(col - HOME_POSITIONS[i]) < 0.8) {
                    homeIndex = i;
                    break;
                }
            }
            if (homeIndex !== -1 && !gameState.homesOccupied[homeIndex]) {
                // Grab the fly bonus if one is sitting in this home
                collectItems(row, HOME_POSITIONS[homeIndex]);
                frogHome(homeIndex);
            } else {
                // Home already occupied, or jumped into the wall/bank at top
                loseLife();
            }
            return true;
        }

        if (checkVehicleCollision()) return true;

        // Check water - must be on log/turtle
        if (WATER_LANES.includes(row)) {
            const standingOn = getWaterObstacleAt(row, col);

            if (!standingOn || (standingOn.isTurtle && standingOn.diving)) {
                loseLife();
                return true;
            }

            // Check if standing on crocodile mouth
            for (let croc of gameState.crocodiles) {
                if (croc.obstacle === standingOn && croc.mouthOpen) {
                    const mouthCol = standingOn.col + standingOn.width - 1;
                    if (Math.abs(col - mouthCol) < 0.5) {
                        loseLife();
                        return true;
                    }
                }
            }
        }

        collectItems(row, col);
        return false;
    }

    // Get water obstacle at position (with tolerance for float positions)
    function getWaterObstacleAt(row, col) {
        // Use frog center for collision check
        const frogCenter = col + 0.5;

        for (let obstacle of gameState.waterObstacles) {
            if (obstacle.row === row) {
                const left = obstacle.col;
                const right = obstacle.col + obstacle.width;
                // Check if frog center is within the obstacle (with small tolerance)
                if (frogCenter >= left - 0.3 && frogCenter < right + 0.3) {
                    return obstacle;
                }
            }
        }
        return null;
    }

    // Frog reached home successfully
    function frogHome(homeIndex) {
        gameState.homesOccupied[homeIndex] = true;
        gameState.frogsHome++;
        gameState.score += 50;

        // Bonus for remaining time
        gameState.score += Math.floor(gameState.timeLeft * 20);

        // Check if all homes occupied
        if (gameState.frogsHome >= 6) {
            levelComplete();
        } else {
            resetFrog();
        }
    }

    // Level complete
    function levelComplete() {
        gameState.score += 1000;
        gameState.level++;
        gameState.frogsHome = 0;
        gameState.homesOccupied = [false, false, false, false, false, false];

        // Reduce time at higher levels
        if (gameState.level > 3) {
            gameState.timeMax = 45;
        }
        if (gameState.level > 5) {
            gameState.timeMax = 30;
        }

        resetLevel();
    }

    // Lose a life
    function loseLife() {
        gameState.lives--;

        if (gameState.lives <= 0) {
            gameOver();
        } else {
            resetFrog();
        }
    }

    // Game over
    function gameOver() {
        gameState.gameOver = true;
        const hs = window.ArcadeCommon.highScore(HIGH_SCORE_KEY, gameState.score);
        gameState.best = hs.best;
        document.getElementById('froggerGameOverScreen').style.display = 'flex';
        const finalEl = document.getElementById('froggerFinalScore');
        finalEl.textContent = gameState.score;

        // Best-score line (created next to the final score)
        let bestEl = document.getElementById('froggerBestScore');
        if (!bestEl && finalEl.parentNode && finalEl.parentNode.parentNode) {
            bestEl = document.createElement('p');
            bestEl.id = 'froggerBestScore';
            bestEl.style.cssText = 'margin: 0 0 0.75rem; font-size: 1rem; color: #fbbf24;';
            finalEl.parentNode.parentNode.insertBefore(bestEl, finalEl.parentNode.nextSibling);
        }
        if (bestEl) bestEl.textContent = hs.isNew ? '🏆 New high score!' : 'Best: ' + hs.best;
    }

    // Update display
    function updateDisplay() {
        document.getElementById('froggerScore').textContent = gameState.score;
        document.getElementById('froggerLives').textContent = gameState.lives;
        document.getElementById('froggerLevel').textContent = gameState.level;
        document.getElementById('froggerTime').textContent = Math.max(0, Math.floor(gameState.timeLeft));
    }

    // Render game
    function renderGame() {
        const ctx = gameState.ctx;

        // Clear canvas
        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        // Draw lanes
        for (let row = 0; row < ROWS; row++) {
            const y = row * TILE_SIZE;

            if (ROAD_LANES.includes(row)) {
                // Road lane
                ctx.fillStyle = '#333333';
            } else if (WATER_LANES.includes(row)) {
                // Water lane
                ctx.fillStyle = '#2980b9';
            } else if (row === HOME_ROW) {
                // Home row (top)
                ctx.fillStyle = '#27ae60';
            } else {
                // Safe lane
                ctx.fillStyle = '#2ecc71';
            }

            ctx.fillRect(0, y, CANVAS_WIDTH, TILE_SIZE);
        }

        // Draw home slots
        for (let i = 0; i < HOME_POSITIONS.length; i++) {
            const col = HOME_POSITIONS[i];
            const x = col * TILE_SIZE;
            const y = HOME_ROW * TILE_SIZE;

            if (gameState.homesOccupied[i]) {
                // Occupied home - show frog
                ctx.font = `${TILE_SIZE - 4}px Arial`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('🐸', x + TILE_SIZE / 2, y + TILE_SIZE / 2);
            } else {
                // Empty home - show lily pad
                ctx.fillStyle = '#16a085';
                ctx.beginPath();
                ctx.arc(x + TILE_SIZE / 2, y + TILE_SIZE / 2, TILE_SIZE / 3, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        // Draw vehicles (emoji only, no boxes)
        for (let vehicle of gameState.vehicles) {
            const x = vehicle.col * TILE_SIZE;
            const y = vehicle.row * TILE_SIZE;
            const width = vehicle.type.width * TILE_SIZE;

            ctx.font = `${TILE_SIZE - 4}px Arial`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            // For multi-tile vehicles, draw multiple emojis
            if (vehicle.type.width > 1) {
                for (let i = 0; i < vehicle.type.width; i++) {
                    ctx.fillText(vehicle.type.emoji, x + i * TILE_SIZE + TILE_SIZE / 2, y + TILE_SIZE / 2);
                }
            } else {
                ctx.fillText(vehicle.type.emoji, x + TILE_SIZE / 2, y + TILE_SIZE / 2);
            }
        }

        // Draw water obstacles
        for (let obstacle of gameState.waterObstacles) {
            const x = obstacle.col * TILE_SIZE;
            const y = obstacle.row * TILE_SIZE;
            const width = obstacle.width * TILE_SIZE;

            if (obstacle.isTurtle) {
                // Draw turtle(s)
                if (obstacle.diving) {
                    ctx.fillStyle = 'rgba(52, 73, 94, 0.5)';
                    ctx.fillRect(x, y + 10, width, TILE_SIZE - 20);
                } else {
                    ctx.fillStyle = '#16a085';
                    for (let i = 0; i < obstacle.width; i++) {
                        ctx.fillRect(x + i * TILE_SIZE + 5, y + 5, TILE_SIZE - 10, TILE_SIZE - 10);
                    }
                    ctx.font = `${TILE_SIZE - 12}px Arial`;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    for (let i = 0; i < obstacle.width; i++) {
                        ctx.fillText('🐢', x + i * TILE_SIZE + TILE_SIZE / 2, y + TILE_SIZE / 2);
                    }
                }
            } else {
                // Draw log
                ctx.fillStyle = '#8B4513';
                ctx.fillRect(x, y + 10, width, TILE_SIZE - 20);
                ctx.strokeStyle = '#654321';
                ctx.lineWidth = 2;
                ctx.strokeRect(x, y + 10, width, TILE_SIZE - 20);

                // Check if this log is a crocodile
                const croc = gameState.crocodiles.find(c => c.obstacle === obstacle);
                if (croc && croc.mouthOpen) {
                    // Draw crocodile mouth at end
                    const mouthX = x + width - TILE_SIZE / 2;
                    ctx.font = `${TILE_SIZE - 4}px Arial`;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText('🐊', mouthX, y + TILE_SIZE / 2);
                }
            }
        }

        // Draw special items
        for (let item of gameState.specialItems) {
            const x = item.col * TILE_SIZE;
            const y = item.row * TILE_SIZE;

            ctx.font = `${TILE_SIZE - 4}px Arial`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            if (item.type === 'fly') {
                ctx.fillText('🪰', x + TILE_SIZE / 2, y + TILE_SIZE / 2);
            } else if (item.type === 'ladyFrog') {
                ctx.fillText('👸', x + TILE_SIZE / 2, y + TILE_SIZE / 2);
            }
        }

        // Draw frog
        const frogX = gameState.frog.col * TILE_SIZE;
        const frogY = gameState.frog.row * TILE_SIZE;

        ctx.font = `${TILE_SIZE - 4}px Arial`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('🐸', frogX + TILE_SIZE / 2, frogY + TILE_SIZE / 2);
    }

    // Export functions to window
    window.launchFrogger = function() {
        if (typeof hideAllMenus === 'function') hideAllMenus();

        // Show fullscreen game section
        document.getElementById('froggerGame').style.display = 'flex';
        gameState.canvas = document.getElementById('froggerCanvas');

        document.removeEventListener('keydown', handleKeyDown);
        document.removeEventListener('keyup', handleKeyUp);
        document.addEventListener('keydown', handleKeyDown);
        document.addEventListener('keyup', handleKeyUp);
        window.addEventListener('resize', onResize);
        window.addEventListener('orientationchange', onResize);
        if (unregisterHidden) unregisterHidden();
        unregisterHidden = window.ArcadeCommon.onHidden(pauseGame);

        // Double RAF for layout to settle
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                resizeCanvas();
                initGame();
                setupMobileControls();
                applyHandPreference();
            });
        });
    };

    window.exitFrogger = function() {
        stopLoop();
        resumeGame();
        document.removeEventListener('keydown', handleKeyDown);
        document.removeEventListener('keyup', handleKeyUp);
        window.removeEventListener('resize', onResize);
        window.removeEventListener('orientationchange', onResize);
        if (unregisterHidden) {
            unregisterHidden();
            unregisterHidden = null;
        }
        gameState.keys = { up: false, down: false, left: false, right: false };
        const help = document.getElementById('froggerHelp');
        if (help) help.style.display = 'none';
        document.getElementById('froggerGame').style.display = 'none';
        document.getElementById('arcadeMenu').style.display = 'block';
    };

    window.froggerRestart = function() {
        resetGame();
    };

    // Toggle D-pad between left and right side
    window.toggleFroggerHand = function() {
        const leftSide = document.getElementById('froggerLeftSide');
        const rightSide = document.getElementById('froggerRightSide');
        const dpad = document.getElementById('froggerDpad');
        const handBtn = document.getElementById('froggerHandBtn');

        // Check current state
        const isLeftHanded = localStorage.getItem('froggerLeftHanded') === 'true';

        if (isLeftHanded) {
            // Switch to right-handed (D-pad on right)
            rightSide.appendChild(dpad);
            leftSide.innerHTML = '';
            leftSide.appendChild(handBtn);
            localStorage.setItem('froggerLeftHanded', 'false');
        } else {
            // Switch to left-handed (D-pad on left)
            leftSide.appendChild(dpad);
            rightSide.innerHTML = '';
            rightSide.appendChild(handBtn);
            localStorage.setItem('froggerLeftHanded', 'true');
        }
    };

    // Apply saved hand preference on load
    function applyHandPreference() {
        const isLeftHanded = localStorage.getItem('froggerLeftHanded') === 'true';
        if (isLeftHanded) {
            const leftSide = document.getElementById('froggerLeftSide');
            const rightSide = document.getElementById('froggerRightSide');
            const dpad = document.getElementById('froggerDpad');
            const handBtn = document.getElementById('froggerHandBtn');

            if (leftSide && rightSide && dpad && handBtn) {
                leftSide.appendChild(dpad);
                rightSide.innerHTML = '';
                rightSide.appendChild(handBtn);
            }
        }
    }

})();
