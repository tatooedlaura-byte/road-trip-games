// Centipede - Classic 1980 Atari Arcade Game
(function() {
    let gameCanvas, ctx;
    let gameState = 'menu'; // menu, playing, gameOver
    let player;
    let centipedes = [];
    let mushrooms = [];
    let bullets = [];
    let enemies = [];
    let score = 0;
    let lives = 3;
    let level = 1;
    let loop = null;
    let paused = false;
    let levelCompleteTimer = 0; // frames until next level starts (replaces setTimeout)
    let highScore = 0;
    let newHighScore = false;
    let controlsBound = false;
    let unregisterHidden = null;
    let launchPending = false;
    const HIGH_SCORE_KEY = 'centipedeHighScore';

    function isGameVisible() {
        const el = document.getElementById('centipedeGame');
        return !!el && el.style.display !== 'none' && el.style.display !== '';
    }

    function isHelpOpen() {
        const el = document.getElementById('centipedeHelp');
        return !!el && el.style.display === 'flex';
    }

    function clearKeys() {
        for (const k in keys) keys[k] = false;
    }

    function pauseGame() {
        if (gameState === 'playing' || gameState === 'levelComplete') {
            paused = true;
            clearKeys();
        }
    }

    function resumeGame() {
        paused = false;
    }

    function handleHidden() {
        if (isGameVisible()) pauseGame();
    }

    function saveHighScore() {
        const r = ArcadeCommon.highScore(HIGH_SCORE_KEY, score);
        highScore = r.best;
        return r;
    }

    function resetToMenu() {
        if (gameState === 'playing' || gameState === 'levelComplete') saveHighScore();
        score = 0;
        lives = 3;
        level = 1;
        player = null;
        paused = false;
        levelCompleteTimer = 0;
        newHighScore = false;
        gameState = 'menu';
    }

    // Dynamic canvas sizing
    let CANVAS_WIDTH = 480;
    let CANVAS_HEIGHT = 600;
    let scaleFactor = 1;

    // Game grid (calculated from canvas size)
    const BASE_GRID_SIZE = 16;
    let GRID_SIZE = BASE_GRID_SIZE;
    let COLS = 30;
    let ROWS = 37;
    const PLAYER_AREA_ROWS = 6; // Player can only move in bottom 6 rows
    let PLAYER_START_ROW = ROWS - 2;

    // Colors
    const COLOR_BG = '#000000';
    const COLOR_PLAYER = '#00ff00';
    const COLOR_CENTIPEDE = '#ff0000';
    const COLOR_MUSHROOM = '#ffaa00';
    const COLOR_BULLET = '#ffffff';
    const COLOR_SPIDER = '#ff00ff';
    const COLOR_FLEA = '#00ffff';
    const COLOR_SCORPION = '#ffff00';
    const COLOR_POISON = '#ff00ff';
    const COLOR_EXPLOSIVE = '#00ccff'; // Bright blue for explosive rocks

    // Resize canvas to fill wrapper
    function resizeCanvas() {
        const wrapper = document.getElementById('centipedeCanvasWrapper');
        if (!wrapper) return;

        let w = wrapper.clientWidth;
        let h = wrapper.clientHeight;

        // Fallback if wrapper not ready
        if (w === 0 || h === 0) {
            w = window.innerWidth;
            h = window.innerHeight - 120;
        }

        CANVAS_WIDTH = Math.floor(w);
        CANVAS_HEIGHT = Math.floor(h);
        // HiDPI backing store; game coordinates stay in CSS pixels
        ctx = ArcadeCommon.setupHiDPICanvas(gameCanvas, CANVAS_WIDTH, CANVAS_HEIGHT);

        // Scale factor for game elements
        scaleFactor = Math.min(CANVAS_WIDTH / 480, CANVAS_HEIGHT / 600);

        // Recalculate grid based on new size
        const oldGrid = GRID_SIZE;
        GRID_SIZE = Math.floor(BASE_GRID_SIZE * scaleFactor);
        if (GRID_SIZE < 8) GRID_SIZE = 8; // Minimum grid size
        COLS = Math.floor(CANVAS_WIDTH / GRID_SIZE);
        ROWS = Math.floor(CANVAS_HEIGHT / GRID_SIZE);
        PLAYER_START_ROW = ROWS - 2;
        return oldGrid > 0 ? GRID_SIZE / oldGrid : 1;
    }

    // Resize / rotation mid-game: rescale positions to the new grid and re-clamp the player
    function handleResize() {
        if (!isGameVisible() || !gameCanvas) return;
        const ratio = resizeCanvas();
        if (ratio !== 1) {
            for (const m of mushrooms) {
                m.x = m.gridX * GRID_SIZE;
                m.y = m.gridY * GRID_SIZE;
            }
            for (const c of centipedes) {
                for (const seg of c.segments) {
                    seg.x *= ratio;
                    seg.y *= ratio;
                }
            }
            for (const e of enemies) { e.x *= ratio; e.y *= ratio; }
            for (const b of bullets) { b.x *= ratio; b.y *= ratio; }
            if (player) { player.x *= ratio; player.y *= ratio; }
        }
        if (player) {
            const playerMinY = (ROWS - PLAYER_AREA_ROWS) * GRID_SIZE;
            player.x = Math.max(0, Math.min(CANVAS_WIDTH - GRID_SIZE, player.x));
            player.y = Math.max(playerMinY, Math.min(CANVAS_HEIGHT - GRID_SIZE, player.y));
        }
        draw();
    }

    // Player object
    function createPlayer() {
        return {
            x: Math.floor(COLS / 2) * GRID_SIZE,
            y: PLAYER_START_ROW * GRID_SIZE,
            speed: 3,
            invincible: false,
            invincibleTimer: 0
        };
    }

    // Create centipede
    function createCentipede(length, startX, startY, direction) {
        const segments = [];
        for (let i = 0; i < length; i++) {
            segments.push({
                x: startX - (i * GRID_SIZE),
                y: startY,
                gridX: Math.floor((startX - (i * GRID_SIZE)) / GRID_SIZE),
                gridY: Math.floor(startY / GRID_SIZE)
            });
        }
        return {
            segments: segments,
            direction: direction || 'right',
            moveTimer: 0,
            moveDelay: 20 - (level * 2) // Gets faster with levels
        };
    }

    // Initialize mushrooms
    function initMushrooms() {
        mushrooms = [];
        // Create random mushrooms in playing field (not in player area)
        const mushroomCount = 30 + (level * 5);
        for (let i = 0; i < mushroomCount; i++) {
            const x = Math.floor(Math.random() * COLS);
            const y = Math.floor(Math.random() * (ROWS - PLAYER_AREA_ROWS));

            // Check if mushroom already exists at this position
            if (!mushrooms.find(m => m.gridX === x && m.gridY === y)) {
                mushrooms.push({
                    gridX: x,
                    gridY: y,
                    x: x * GRID_SIZE,
                    y: y * GRID_SIZE,
                    health: 4,
                    poisoned: false,
                    explosive: false
                });
            }
        }

        // Add 5 explosive mushrooms per level
        const explosiveCount = 5;
        for (let i = 0; i < explosiveCount; i++) {
            const x = Math.floor(Math.random() * COLS);
            const y = Math.floor(Math.random() * (ROWS - PLAYER_AREA_ROWS));

            // Check if mushroom already exists at this position
            if (!mushrooms.find(m => m.gridX === x && m.gridY === y)) {
                mushrooms.push({
                    gridX: x,
                    gridY: y,
                    x: x * GRID_SIZE,
                    y: y * GRID_SIZE,
                    health: 4,
                    poisoned: false,
                    explosive: true
                });
            }
        }
    }

    // Initialize game
    function initGame() {
        if (!player) {
            player = createPlayer();
        }
        centipedes = [];
        bullets = [];
        enemies = [];

        initMushrooms();

        // Create initial centipede
        const centipedeLength = 12;
        centipedes.push(createCentipede(centipedeLength, CANVAS_WIDTH - GRID_SIZE, 0, 'left'));

        gameState = 'playing';
        paused = false;
        levelCompleteTimer = 0;
        newHighScore = false;
        highScore = ArcadeCommon.highScore(HIGH_SCORE_KEY, 0).best;
        startLoop();
    }

    function startLoop() {
        if (!loop) loop = ArcadeCommon.fixedStep(update, draw);
        loop.start(); // idempotent
    }

    // Update game state - called at a fixed 60Hz by ArcadeCommon.fixedStep
    function update() {
        if (paused || isHelpOpen()) return;

        if (gameState === 'levelComplete') {
            if (levelCompleteTimer > 0) {
                levelCompleteTimer--;
                if (levelCompleteTimer === 0) startNextLevel();
            }
            return;
        }

        if (gameState !== 'playing') return;

        // Update invincibility timer
        if (player.invincibleTimer > 0) {
            player.invincibleTimer--;
            if (player.invincibleTimer === 0) {
                player.invincible = false;
            }
        }

        // Player movement
        const playerMinY = (ROWS - PLAYER_AREA_ROWS) * GRID_SIZE;

        if (keys.left && player.x > 0) {
            player.x -= player.speed;
        }
        if (keys.right && player.x < CANVAS_WIDTH - GRID_SIZE) {
            player.x += player.speed;
        }
        if (keys.up && player.y > playerMinY) {
            player.y -= player.speed;
        }
        if (keys.down && player.y < CANVAS_HEIGHT - GRID_SIZE) {
            player.y += player.speed;
        }

        // Continuous shooting while space is held
        if (keys.space) {
            shoot();
        }

        // Update centipedes
        updateCentipedes();

        // Update bullets
        updateBullets();

        // Update enemies
        updateEnemies();

        // Spawn enemies
        spawnEnemies();

        // Check if level complete
        if (gameState === 'playing' && centipedes.length === 0) {
            nextLevel();
        }
    }

    // Update centipede movement
    function updateCentipedes() {
        for (let c = centipedes.length - 1; c >= 0; c--) {
            const centipede = centipedes[c];
            centipede.moveTimer++;

            if (centipede.moveTimer >= centipede.moveDelay) {
                centipede.moveTimer = 0;
                moveCentipede(centipede);
            }

            // Check collision with player (if not invincible)
            if (!player.invincible && gameState === 'playing') {
                for (let segment of centipede.segments) {
                    if (Math.abs(segment.x - player.x) < GRID_SIZE &&
                        Math.abs(segment.y - player.y) < GRID_SIZE) {
                        loseLife();
                        break; // only one life per hit
                    }
                }
            }
        }
    }

    // Move centipede
    function moveCentipede(centipede) {
        const head = centipede.segments[0];
        let newX = head.x;
        let newY = head.y;
        let shouldDrop = false;

        // Move head based on direction
        if (centipede.direction === 'right') {
            newX += GRID_SIZE;
        } else {
            newX -= GRID_SIZE;
        }

        // Check for obstacles
        const newGridX = Math.floor(newX / GRID_SIZE);
        const newGridY = Math.floor(newY / GRID_SIZE);

        // Check screen edges
        if (newX < 0 || newX >= CANVAS_WIDTH) {
            shouldDrop = true;
        }

        // Check for mushroom collision
        const mushroom = mushrooms.find(m => m.gridX === newGridX && m.gridY === newGridY);
        if (mushroom) {
            if (mushroom.poisoned) {
                // Fall straight down to player area
                newY = (ROWS - PLAYER_AREA_ROWS - 1) * GRID_SIZE;
                newX = head.x; // Keep same X
                mushroom.poisoned = false; // Reset poison
            } else {
                shouldDrop = true;
            }
        }

        // Drop down and reverse direction
        if (shouldDrop) {
            newY += GRID_SIZE;
            newX = head.x; // Stay in same column
            centipede.direction = centipede.direction === 'right' ? 'left' : 'right';
        }

        // Update all segments (follow the leader)
        for (let i = centipede.segments.length - 1; i > 0; i--) {
            centipede.segments[i].x = centipede.segments[i - 1].x;
            centipede.segments[i].y = centipede.segments[i - 1].y;
            centipede.segments[i].gridX = centipede.segments[i - 1].gridX;
            centipede.segments[i].gridY = centipede.segments[i - 1].gridY;
        }

        // Update head
        head.x = newX;
        head.y = newY;
        head.gridX = Math.floor(newX / GRID_SIZE);
        head.gridY = Math.floor(newY / GRID_SIZE);
    }

    // Update bullets
    function updateBullets() {
        for (let i = bullets.length - 1; i >= 0; i--) {
            const bullet = bullets[i];
            bullet.y -= bullet.speed;

            // Remove if off screen
            if (bullet.y < 0) {
                bullets.splice(i, 1);
                continue;
            }

            // Check collision with centipedes (tighter hitbox)
            for (let c = centipedes.length - 1; c >= 0; c--) {
                const centipede = centipedes[c];
                for (let s = centipede.segments.length - 1; s >= 0; s--) {
                    const segment = centipede.segments[s];
                    const hitRadius = 8; // Half of grid size for tighter collision
                    if (Math.abs(bullet.x - (segment.x + GRID_SIZE / 2)) < hitRadius &&
                        Math.abs(bullet.y - (segment.y + GRID_SIZE / 2)) < hitRadius) {

                        // Create mushroom at segment position
                        mushrooms.push({
                            gridX: segment.gridX,
                            gridY: segment.gridY,
                            x: segment.x,
                            y: segment.y,
                            health: 4,
                            poisoned: false
                        });

                        // Split centipede if hit in middle
                        if (s > 0 && s < centipede.segments.length - 1) {
                            // Create new centipede from rear part
                            const rearSegments = centipede.segments.splice(s + 1);
                            if (rearSegments.length > 0) {
                                centipedes.push({
                                    segments: rearSegments,
                                    direction: centipede.direction,
                                    moveTimer: 0,
                                    moveDelay: centipede.moveDelay
                                });
                            }
                        }

                        // Remove segment
                        centipede.segments.splice(s, 1);

                        // Remove centipede if no segments left
                        if (centipede.segments.length === 0) {
                            centipedes.splice(c, 1);
                        }

                        // Remove bullet
                        bullets.splice(i, 1);
                        score += 10;
                        return;
                    }
                }
            }

            // Check collision with mushrooms (tighter hitbox)
            for (let m = mushrooms.length - 1; m >= 0; m--) {
                const mushroom = mushrooms[m];
                const hitRadius = 8; // Half of grid size for tighter collision
                if (Math.abs(bullet.x - (mushroom.x + GRID_SIZE / 2)) < hitRadius &&
                    Math.abs(bullet.y - (mushroom.y + GRID_SIZE / 2)) < hitRadius) {
                    mushroom.health--;
                    if (mushroom.health <= 0) {
                        // Check if it's an explosive mushroom
                        if (mushroom.explosive) {
                            // Trigger explosion!
                            explode(mushroom.gridX, mushroom.gridY);
                            score += 50; // Bonus for explosive!
                        } else {
                            score += 1;
                        }
                        mushrooms.splice(m, 1);
                    }
                    bullets.splice(i, 1);
                    break;
                }
            }

            // Check collision with enemies (tighter hitbox)
            for (let e = enemies.length - 1; e >= 0; e--) {
                const enemy = enemies[e];
                const hitRadius = 8; // Half of grid size for tighter collision
                if (Math.abs(bullet.x - enemy.x) < hitRadius &&
                    Math.abs(bullet.y - enemy.y) < hitRadius) {

                    if (enemy.type === 'flea') {
                        enemy.health--;
                        if (enemy.health <= 0) {
                            enemies.splice(e, 1);
                            score += 200;
                        }
                    } else if (enemy.type === 'spider') {
                        enemies.splice(e, 1);
                        // Score based on distance
                        const distance = Math.abs(player.y - enemy.y);
                        if (distance < GRID_SIZE * 3) score += 900;
                        else if (distance < GRID_SIZE * 5) score += 600;
                        else score += 300;
                    } else if (enemy.type === 'scorpion') {
                        enemies.splice(e, 1);
                        score += 1000;
                    }

                    bullets.splice(i, 1);
                    break;
                }
            }
        }
    }

    // Update enemies
    function updateEnemies() {
        for (let i = enemies.length - 1; i >= 0; i--) {
            const enemy = enemies[i];

            if (enemy.type === 'spider') {
                // Zigzag movement with very wide, gentle pattern
                enemy.x += enemy.vx;
                enemy.y += enemy.vy;
                enemy.bounceTimer++;

                // Keep spider within player area bounds
                const playerMinY = (ROWS - PLAYER_AREA_ROWS) * GRID_SIZE;
                const playerMaxY = CANVAS_HEIGHT - GRID_SIZE;

                // Bounce when hitting bounds or after traveling enough for very wide zigzag
                if (enemy.y <= playerMinY || enemy.y >= playerMaxY || enemy.bounceTimer > 80) {
                    enemy.vy = -enemy.vy;
                    enemy.bounceTimer = 0;
                }

                // Remove if off screen
                if (enemy.x < -GRID_SIZE || enemy.x > CANVAS_WIDTH + GRID_SIZE) {
                    enemies.splice(i, 1);
                    continue;
                }

                // Eat mushrooms
                for (let m = mushrooms.length - 1; m >= 0; m--) {
                    const mushroom = mushrooms[m];
                    if (Math.abs(enemy.x - mushroom.x) < GRID_SIZE &&
                        Math.abs(enemy.y - mushroom.y) < GRID_SIZE &&
                        mushroom.gridY >= ROWS - PLAYER_AREA_ROWS) {
                        mushrooms.splice(m, 1);
                    }
                }

                // Check collision with player (if not invincible)
                if (!player.invincible &&
                    Math.abs(enemy.x - player.x) < GRID_SIZE &&
                    Math.abs(enemy.y - player.y) < GRID_SIZE) {
                    loseLife();
                }

            } else if (enemy.type === 'flea') {
                // Fall down
                enemy.y += enemy.speed;

                // Drop mushrooms
                if (Math.random() < 0.1) {
                    const gridX = Math.floor(enemy.x / GRID_SIZE);
                    const gridY = Math.floor(enemy.y / GRID_SIZE);
                    if (!mushrooms.find(m => m.gridX === gridX && m.gridY === gridY)) {
                        mushrooms.push({
                            gridX: gridX,
                            gridY: gridY,
                            x: gridX * GRID_SIZE,
                            y: gridY * GRID_SIZE,
                            health: 4,
                            poisoned: false
                        });
                    }
                }

                // Remove if off screen
                if (enemy.y > CANVAS_HEIGHT) {
                    enemies.splice(i, 1);
                }

            } else if (enemy.type === 'scorpion') {
                // Move horizontally
                enemy.x += enemy.vx;

                // Poison mushrooms
                const gridX = Math.floor(enemy.x / GRID_SIZE);
                const gridY = Math.floor(enemy.y / GRID_SIZE);
                for (let mushroom of mushrooms) {
                    if (mushroom.gridX === gridX && mushroom.gridY === gridY) {
                        mushroom.poisoned = true;
                    }
                }

                // Remove if off screen
                if (enemy.x < -GRID_SIZE || enemy.x > CANVAS_WIDTH + GRID_SIZE) {
                    enemies.splice(i, 1);
                }
            }
        }
    }

    // Spawn enemies
    function spawnEnemies() {
        // Spider
        if (enemies.filter(e => e.type === 'spider').length === 0 && Math.random() < 0.005) {
            const fromLeft = Math.random() < 0.5;
            const playerMinY = (ROWS - PLAYER_AREA_ROWS) * GRID_SIZE;
            enemies.push({
                type: 'spider',
                x: fromLeft ? -GRID_SIZE : CANVAS_WIDTH + GRID_SIZE,
                y: playerMinY + GRID_SIZE * 3, // Start in middle of player area
                vx: fromLeft ? 0.75 : -0.75, // 50% slower horizontal movement
                vy: 1, // Very slow vertical speed for very wide zigzag
                bounceTimer: 0
            });
        }

        // Flea (only when few mushrooms in player area)
        const playerAreaMushrooms = mushrooms.filter(m => m.gridY >= ROWS - PLAYER_AREA_ROWS);
        if (playerAreaMushrooms.length < 3 &&
            enemies.filter(e => e.type === 'flea').length === 0 &&
            Math.random() < 0.003) {
            enemies.push({
                type: 'flea',
                x: Math.floor(Math.random() * COLS) * GRID_SIZE,
                y: 0,
                speed: 3,
                health: 2
            });
        }

        // Scorpion
        if (enemies.filter(e => e.type === 'scorpion').length === 0 && Math.random() < 0.002) {
            const fromLeft = Math.random() < 0.5;
            enemies.push({
                type: 'scorpion',
                x: fromLeft ? -GRID_SIZE : CANVAS_WIDTH + GRID_SIZE,
                y: Math.floor(Math.random() * (ROWS - PLAYER_AREA_ROWS - 5) + 5) * GRID_SIZE,
                vx: fromLeft ? 1.5 : -1.5
            });
        }
    }

    // Player shoots
    function shoot() {
        // Only one bullet on screen at a time (authentic Centipede mechanic)
        if (bullets.length === 0) {
            bullets.push({
                x: player.x + GRID_SIZE / 2,
                y: player.y,
                speed: 8
            });
        }
    }

    // Explode - destroys everything within 3 grid spaces
    function explode(centerX, centerY) {
        const BLAST_RADIUS = 3;

        // Destroy mushrooms in radius
        for (let m = mushrooms.length - 1; m >= 0; m--) {
            const mushroom = mushrooms[m];
            const distance = Math.max(
                Math.abs(mushroom.gridX - centerX),
                Math.abs(mushroom.gridY - centerY)
            );
            if (distance <= BLAST_RADIUS) {
                mushrooms.splice(m, 1);
                score += 2; // Bonus points for chain destruction
            }
        }

        // Destroy centipede segments in radius
        for (let c = centipedes.length - 1; c >= 0; c--) {
            const centipede = centipedes[c];
            for (let s = centipede.segments.length - 1; s >= 0; s--) {
                const segment = centipede.segments[s];
                const distance = Math.max(
                    Math.abs(segment.gridX - centerX),
                    Math.abs(segment.gridY - centerY)
                );
                if (distance <= BLAST_RADIUS) {
                    // Split centipede if hit in middle
                    if (s > 0 && s < centipede.segments.length - 1) {
                        const rearSegments = centipede.segments.splice(s + 1);
                        if (rearSegments.length > 0) {
                            centipedes.push({
                                segments: rearSegments,
                                direction: centipede.direction,
                                moveTimer: 0,
                                moveDelay: centipede.moveDelay
                            });
                        }
                    }
                    centipede.segments.splice(s, 1);
                    score += 15; // Bonus for explosive kill
                }
            }
            // Remove centipede if no segments left
            if (centipede.segments.length === 0) {
                centipedes.splice(c, 1);
            }
        }

        // Destroy enemies in radius
        for (let e = enemies.length - 1; e >= 0; e--) {
            const enemy = enemies[e];
            const enemyGridX = Math.floor(enemy.x / GRID_SIZE);
            const enemyGridY = Math.floor(enemy.y / GRID_SIZE);
            const distance = Math.max(
                Math.abs(enemyGridX - centerX),
                Math.abs(enemyGridY - centerY)
            );
            if (distance <= BLAST_RADIUS) {
                enemies.splice(e, 1);
                score += 100; // Bonus for explosive kill
            }
        }
    }

    // Lose a life
    function loseLife() {
        if (player.invincible || gameState !== 'playing') return;
        lives--;
        if (lives <= 0) {
            gameOver();
        } else {
            // Respawn player with invincibility
            player.x = Math.floor(COLS / 2) * GRID_SIZE;
            player.y = PLAYER_START_ROW * GRID_SIZE;
            player.invincible = true;
            player.invincibleTimer = 120; // 2 seconds at 60fps
        }
    }

    // Next level
    function nextLevel() {
        level++;
        gameState = 'levelComplete';
        // Show level complete message briefly (~2s); counted in update() so it
        // pauses with the game and is cleared by NEW/exit
        levelCompleteTimer = 120;
    }

    function startNextLevel() {
        {
            // Clear everything for new level
            centipedes = [];
            bullets = [];
            enemies = [];

            // Repair some mushrooms (like original game)
            for (let mushroom of mushrooms) {
                if (mushroom.health < 4) {
                    mushroom.health = Math.min(4, mushroom.health + 1);
                }
                mushroom.poisoned = false;
            }

            // Add new explosive mushrooms for this level
            const explosiveCount = 5;
            for (let i = 0; i < explosiveCount; i++) {
                const x = Math.floor(Math.random() * COLS);
                const y = Math.floor(Math.random() * (ROWS - PLAYER_AREA_ROWS));

                // Check if mushroom already exists at this position
                if (!mushrooms.find(m => m.gridX === x && m.gridY === y)) {
                    mushrooms.push({
                        gridX: x,
                        gridY: y,
                        x: x * GRID_SIZE,
                        y: y * GRID_SIZE,
                        health: 4,
                        poisoned: false,
                        explosive: true
                    });
                }
            }

            // Reset player position and invincibility
            player.x = Math.floor(COLS / 2) * GRID_SIZE;
            player.y = PLAYER_START_ROW * GRID_SIZE;
            player.invincible = false;
            player.invincibleTimer = 0;

            // Create new centipede for this level
            const centipedeLength = 12;
            centipedes.push(createCentipede(centipedeLength, CANVAS_WIDTH - GRID_SIZE, 0, 'left'));

            gameState = 'playing';
        }
    }

    // Game over (loop keeps running so restart works; update() idles)
    function gameOver() {
        gameState = 'gameOver';
        const r = saveHighScore();
        newHighScore = r.isNew && score > 0;
    }

    // Draw game
    function draw() {
        // Clear canvas
        ctx.fillStyle = COLOR_BG;
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        if (gameState === 'menu') {
            drawMenu();
        } else if (gameState === 'playing') {
            drawMushrooms();
            drawCentipedes();
            drawBullets();
            drawEnemies();
            drawPlayer();
            drawHUD();
            drawPlayerAreaBorder();
        } else if (gameState === 'levelComplete') {
            drawMushrooms();
            drawHUD();
            drawPlayerAreaBorder();
            drawLevelComplete();
        } else if (gameState === 'gameOver') {
            drawGameOver();
        }

        if (paused && (gameState === 'playing' || gameState === 'levelComplete')) {
            drawPaused();
        }
    }

    function drawPaused() {
        const titleSize = Math.max(24, Math.min(48, CANVAS_WIDTH / 10));
        const textSize = Math.max(16, Math.min(28, CANVAS_WIDTH / 18));
        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = `bold ${titleSize}px Arial`;
        ctx.fillText('PAUSED', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - 10);
        ctx.font = `${textSize}px Arial`;
        ctx.fillText('Tap to resume', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + textSize + 10);
        ctx.textAlign = 'left';
    }

    // Draw player area border
    function drawPlayerAreaBorder() {
        ctx.strokeStyle = '#444444';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(0, (ROWS - PLAYER_AREA_ROWS) * GRID_SIZE);
        ctx.lineTo(CANVAS_WIDTH, (ROWS - PLAYER_AREA_ROWS) * GRID_SIZE);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    // Draw mushrooms
    function drawMushrooms() {
        for (let mushroom of mushrooms) {
            // Explosive mushrooms are bright blue
            if (mushroom.explosive) {
                ctx.fillStyle = COLOR_EXPLOSIVE;
            } else {
                ctx.fillStyle = mushroom.poisoned ? COLOR_POISON : COLOR_MUSHROOM;
            }

            const size = GRID_SIZE - 4;
            const x = mushroom.x + 2;
            const y = mushroom.y + 2;

            // Draw mushroom cap
            ctx.beginPath();
            ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
            ctx.fill();

            // Draw health indicator (for all mushrooms)
            if (!mushroom.explosive) {
                ctx.fillStyle = COLOR_BG;
                const spots = 4 - mushroom.health;
                for (let i = 0; i < spots; i++) {
                    const angle = (i / 4) * Math.PI * 2;
                    const spotX = x + size / 2 + Math.cos(angle) * (size / 4);
                    const spotY = y + size / 2 + Math.sin(angle) * (size / 4);
                    ctx.beginPath();
                    ctx.arc(spotX, spotY, 2, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }
    }

    // Draw centipedes
    function drawCentipedes() {
        for (let centipede of centipedes) {
            for (let i = 0; i < centipede.segments.length; i++) {
                const segment = centipede.segments[i];
                const isHead = i === 0;

                ctx.fillStyle = isHead ? '#ff4444' : COLOR_CENTIPEDE;
                const size = GRID_SIZE - 4;

                // Draw segment
                ctx.beginPath();
                ctx.arc(segment.x + GRID_SIZE / 2, segment.y + GRID_SIZE / 2, size / 2, 0, Math.PI * 2);
                ctx.fill();

                // Draw eyes on head
                if (isHead) {
                    ctx.fillStyle = '#ffffff';
                    ctx.beginPath();
                    ctx.arc(segment.x + GRID_SIZE / 2 - 3, segment.y + GRID_SIZE / 2 - 2, 2, 0, Math.PI * 2);
                    ctx.arc(segment.x + GRID_SIZE / 2 + 3, segment.y + GRID_SIZE / 2 - 2, 2, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }
    }

    // Draw bullets
    function drawBullets() {
        ctx.fillStyle = COLOR_BULLET;
        for (let bullet of bullets) {
            ctx.fillRect(bullet.x - 2, bullet.y, 4, 8);
        }
    }

    // Draw enemies
    function drawEnemies() {
        for (let enemy of enemies) {
            if (enemy.type === 'spider') {
                ctx.fillStyle = COLOR_SPIDER;
                ctx.beginPath();
                ctx.arc(enemy.x, enemy.y, GRID_SIZE / 2, 0, Math.PI * 2);
                ctx.fill();

                // Legs
                for (let i = 0; i < 4; i++) {
                    const angle = (i / 4) * Math.PI * 2;
                    ctx.beginPath();
                    ctx.moveTo(enemy.x, enemy.y);
                    ctx.lineTo(enemy.x + Math.cos(angle) * GRID_SIZE, enemy.y + Math.sin(angle) * GRID_SIZE);
                    ctx.stroke();
                }
            } else if (enemy.type === 'flea') {
                ctx.fillStyle = COLOR_FLEA;
                ctx.fillRect(enemy.x, enemy.y, GRID_SIZE - 4, GRID_SIZE);
            } else if (enemy.type === 'scorpion') {
                ctx.fillStyle = COLOR_SCORPION;
                ctx.fillRect(enemy.x, enemy.y, GRID_SIZE, GRID_SIZE - 4);
                // Tail
                ctx.fillRect(enemy.x + GRID_SIZE - 4, enemy.y - 6, 4, 10);
            }
        }
    }

    // Draw player
    function drawPlayer() {
        // Blink effect when invincible
        if (player.invincible && Math.floor(player.invincibleTimer / 5) % 2 === 0) {
            return; // Don't draw every other interval for blinking effect
        }

        ctx.fillStyle = COLOR_PLAYER;
        const size = GRID_SIZE - 4;

        // Body
        ctx.beginPath();
        ctx.arc(player.x + GRID_SIZE / 2, player.y + GRID_SIZE / 2, size / 2, 0, Math.PI * 2);
        ctx.fill();

        // Gun
        ctx.fillRect(player.x + GRID_SIZE / 2 - 2, player.y - 6, 4, 8);
    }

    // Draw HUD
    function drawHUD() {
        const fontSize = Math.max(12, Math.min(18, CANVAS_WIDTH / 30));
        ctx.fillStyle = '#ffffff';
        ctx.font = `${fontSize}px monospace`;
        ctx.textAlign = 'left';
        const lineHeight = fontSize + 4;
        ctx.fillText(`SCORE: ${score}`, 10, lineHeight);
        ctx.fillText(`LIVES: ${lives}`, 10, lineHeight * 2);
        ctx.fillText(`LEVEL: ${level}`, 10, lineHeight * 3);
        ctx.textAlign = 'right';
        ctx.fillText(`HI: ${Math.max(highScore, score)}`, CANVAS_WIDTH - 10, lineHeight);
        ctx.textAlign = 'left';
    }

    // Draw menu
    function drawMenu() {
        const titleSize = Math.max(20, Math.min(36, CANVAS_WIDTH / 14));
        const textSize = Math.max(12, Math.min(18, CANVAS_WIDTH / 28));
        const smallSize = Math.max(10, Math.min(14, CANVAS_WIDTH / 36));
        const startSize = Math.max(14, Math.min(24, CANVAS_WIDTH / 22));

        ctx.fillStyle = '#ffffff';
        ctx.font = `bold ${titleSize}px Arial`;
        ctx.textAlign = 'center';
        ctx.fillText('CENTIPEDE', CANVAS_WIDTH / 2, CANVAS_HEIGHT * 0.12);

        ctx.font = `${textSize}px Arial`;
        ctx.fillText('Shoot all centipede segments!', CANVAS_WIDTH / 2, CANVAS_HEIGHT * 0.22);
        ctx.fillText('Use arrows to move', CANVAS_WIDTH / 2, CANVAS_HEIGHT * 0.32);
        ctx.fillText('FIRE button to shoot', CANVAS_WIDTH / 2, CANVAS_HEIGHT * 0.38);

        ctx.font = `${smallSize}px Arial`;
        ctx.fillText('ENEMIES:', CANVAS_WIDTH / 2, CANVAS_HEIGHT * 0.48);
        ctx.fillText('Spider - 300-900 pts', CANVAS_WIDTH / 2, CANVAS_HEIGHT * 0.53);
        ctx.fillText('Flea - 200 pts', CANVAS_WIDTH / 2, CANVAS_HEIGHT * 0.58);
        ctx.fillText('Scorpion - 1000 pts', CANVAS_WIDTH / 2, CANVAS_HEIGHT * 0.63);

        ctx.fillStyle = COLOR_EXPLOSIVE;
        ctx.fillText('Blue = Explosive!', CANVAS_WIDTH / 2, CANVAS_HEIGHT * 0.70);

        ctx.font = `bold ${startSize}px Arial`;
        ctx.fillStyle = '#00ff00';
        ctx.fillText('TAP TO START', CANVAS_WIDTH / 2, CANVAS_HEIGHT * 0.82);
    }

    // Draw level complete
    function drawLevelComplete() {
        const titleSize = Math.max(24, Math.min(48, CANVAS_WIDTH / 10));
        const textSize = Math.max(16, Math.min(28, CANVAS_WIDTH / 18));

        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        ctx.fillStyle = '#00ff00';
        ctx.font = `bold ${titleSize}px Arial`;
        ctx.textAlign = 'center';
        ctx.fillText('LEVEL COMPLETE!', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - 20);

        ctx.fillStyle = '#ffffff';
        ctx.font = `${textSize}px Arial`;
        ctx.fillText(`Level ${level}...`, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 40);
    }

    // Draw game over
    function drawGameOver() {
        const titleSize = Math.max(24, Math.min(48, CANVAS_WIDTH / 10));
        const textSize = Math.max(16, Math.min(28, CANVAS_WIDTH / 18));
        const smallSize = Math.max(14, Math.min(20, CANVAS_WIDTH / 24));

        ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        ctx.fillStyle = '#ff0000';
        ctx.font = `bold ${titleSize}px Arial`;
        ctx.textAlign = 'center';
        ctx.fillText('GAME OVER', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - 60);

        ctx.fillStyle = '#ffffff';
        ctx.font = `${textSize}px Arial`;
        ctx.fillText(`Score: ${score}`, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2);
        ctx.fillText(`Level: ${level}`, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 40);

        ctx.font = `${smallSize}px Arial`;
        ctx.fillStyle = newHighScore ? '#ffff00' : '#aaaaaa';
        ctx.fillText(newHighScore ? 'NEW HIGH SCORE!' : `High Score: ${highScore}`, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 72);

        ctx.font = `bold ${smallSize}px Arial`;
        ctx.fillStyle = '#00ff00';
        ctx.fillText('TAP TO RESTART', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 110);
    }

    // Input handling
    const keys = {};

    function handleKeyDown(e) {
        if (!isGameVisible() || isHelpOpen()) return;
        // Prevent default scroll behavior for arrow keys and space while the game is shown
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
        }

        if (paused) {
            resumeGame();
            return;
        }

        keys[e.key.toLowerCase()] = true;
        keys.up = keys['arrowup'] || keys['w'];
        keys.down = keys['arrowdown'] || keys['s'];
        keys.left = keys['arrowleft'] || keys['a'];
        keys.right = keys['arrowright'] || keys['d'];
        keys.space = keys[' '] || false;

        if (gameState === 'menu' && e.code === 'Space') {
            score = 0;
            lives = 3;
            level = 1;
            initGame();
        } else if (gameState === 'gameOver' && e.code === 'Space') {
            resetToMenu();
            draw();
        }
    }

    function handleKeyUp(e) {
        const key = e.key.toLowerCase();
        keys[key] = false;
        keys.up = keys['arrowup'] || keys['w'];
        keys.down = keys['arrowdown'] || keys['s'];
        keys.left = keys['arrowleft'] || keys['a'];
        keys.right = keys['arrowright'] || keys['d'];
        keys.space = keys[' '] || false;
    }

    // Launch game
    window.launchCentipede = function() {
        // Hide other sections
        if (typeof hideAllMenus === 'function') hideAllMenus();

        // Show fullscreen game section
        document.getElementById('centipedeGame').style.display = 'flex';

        if (launchPending) return; // double-tap guard
        launchPending = true;

        // Double RAF for layout to settle
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                launchPending = false;
                if (!isGameVisible()) return;

                // Initialize canvas
                gameCanvas = document.getElementById('centipedeCanvas');

                // Resize canvas to fit wrapper (HiDPI)
                resizeCanvas();

                // Reset game state
                resetToMenu();
                highScore = ArcadeCommon.highScore(HIGH_SCORE_KEY, 0).best;
                draw();

                // Event listeners (named - safe to re-add)
                document.addEventListener('keydown', handleKeyDown, { passive: false });
                document.addEventListener('keyup', handleKeyUp);
                window.addEventListener('resize', handleResize);
                if (!unregisterHidden) unregisterHidden = ArcadeCommon.onHidden(handleHidden);

                // Setup mobile controls (bound once)
                setupHTMLControls();
                startLoop();
            });
        });
    };

    // Setup HTML button controls
    function setupHTMLControls() {
        if (controlsBound) return; // static HTML elements: bind only once
        controlsBound = true;
        const canvas = gameCanvas;

        // Canvas click/touch to start/restart/resume
        const handleCanvasClick = () => {
            if (paused) {
                resumeGame();
                return;
            }
            if (gameState === 'menu') {
                score = 0;
                lives = 3;
                level = 1;
                initGame();
            } else if (gameState === 'gameOver') {
                resetToMenu();
                draw();
            }
        };

        canvas.addEventListener('click', handleCanvasClick);
        canvas.addEventListener('touchstart', (e) => {
            e.preventDefault();
            handleCanvasClick();
        }, { passive: false });

        // Helper to setup button with all event handlers
        function setupButton(id, keyName) {
            const btn = document.getElementById(id);
            if (!btn) return;

            btn.addEventListener('touchstart', (e) => { e.preventDefault(); if (paused) { resumeGame(); return; } keys[keyName] = true; }, { passive: false });
            btn.addEventListener('touchend', (e) => { e.preventDefault(); keys[keyName] = false; }, { passive: false });
            btn.addEventListener('touchcancel', () => { keys[keyName] = false; });
            btn.addEventListener('mousedown', (e) => { e.preventDefault(); if (paused) { resumeGame(); return; } keys[keyName] = true; });
            btn.addEventListener('mouseup', () => { keys[keyName] = false; });
            btn.addEventListener('mouseleave', () => { keys[keyName] = false; });
        }

        // Setup direction buttons
        setupButton('centipedeBtnUp', 'up');
        setupButton('centipedeBtnDown', 'down');
        setupButton('centipedeBtnLeft', 'left');
        setupButton('centipedeBtnRight', 'right');
        setupButton('centipedeBtnFire', 'space');

        // NEW button handler
        const btnNew = document.getElementById('centipedeBtnNew');
        if (btnNew) {
            btnNew.addEventListener('click', () => {
                // Clears pending level transition, saves high score, back to menu
                resetToMenu();
                draw();
            });
        }
    }

    // Exit to menu
    window.exitCentipedeToMenu = function() {
        if (loop) loop.stop();
        resetToMenu(); // saves high score, clears pending level transition
        clearKeys();

        document.removeEventListener('keydown', handleKeyDown, { passive: false });
        document.removeEventListener('keyup', handleKeyUp);
        window.removeEventListener('resize', handleResize);
        if (unregisterHidden) { unregisterHidden(); unregisterHidden = null; }

        document.getElementById('centipedeGame').style.display = 'none';
        document.getElementById('arcadeMenu').style.display = 'block';
    };
})();
