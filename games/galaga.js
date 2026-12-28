// Galaga Game - Classic 1981 Namco arcade space shooter
(function() {
    'use strict';

    // Dynamic canvas sizing
    const BASE_WIDTH = 360;
    const BASE_HEIGHT = 480;
    let CANVAS_WIDTH = 360;
    let CANVAS_HEIGHT = 480;
    let scaleFactor = 1;

    // Base game constants (will be scaled)
    const BASE_PLAYER_WIDTH = 24;
    const BASE_PLAYER_HEIGHT = 24;
    const BASE_PLAYER_SPEED = 4;
    const BASE_BULLET_WIDTH = 3;
    const BASE_BULLET_HEIGHT = 12;
    const BASE_BULLET_SPEED = 8;
    const BASE_ENEMY_WIDTH = 20;
    const BASE_ENEMY_HEIGHT = 20;
    const BASE_ENEMY_BULLET_SPEED = 4;
    const MAX_PLAYER_BULLETS = 2; // Key Galaga feature!

    // Scaled getters
    function getPlayerWidth() { return BASE_PLAYER_WIDTH * scaleFactor; }
    function getPlayerHeight() { return BASE_PLAYER_HEIGHT * scaleFactor; }
    function getPlayerSpeed() { return BASE_PLAYER_SPEED * scaleFactor; }
    function getBulletWidth() { return BASE_BULLET_WIDTH * scaleFactor; }
    function getBulletHeight() { return BASE_BULLET_HEIGHT * scaleFactor; }
    function getBulletSpeed() { return BASE_BULLET_SPEED * scaleFactor; }
    function getEnemyWidth() { return BASE_ENEMY_WIDTH * scaleFactor; }
    function getEnemyHeight() { return BASE_ENEMY_HEIGHT * scaleFactor; }
    function getEnemyBulletSpeed() { return BASE_ENEMY_BULLET_SPEED * scaleFactor; }

    // Resize canvas to fill wrapper
    function resizeCanvas() {
        const wrapper = document.getElementById('galagaCanvasWrapper');
        if (!wrapper || !gameState.canvas) return;

        let w = wrapper.clientWidth;
        let h = wrapper.clientHeight;

        if (w === 0 || h === 0) {
            w = window.innerWidth;
            h = window.innerHeight - 120;
        }

        // Maintain aspect ratio (3:4)
        const targetRatio = BASE_WIDTH / BASE_HEIGHT;
        const currentRatio = w / h;

        if (currentRatio > targetRatio) {
            // Too wide, constrain by height
            CANVAS_HEIGHT = Math.floor(h);
            CANVAS_WIDTH = Math.floor(h * targetRatio);
        } else {
            // Too tall, constrain by width
            CANVAS_WIDTH = Math.floor(w);
            CANVAS_HEIGHT = Math.floor(w / targetRatio);
        }

        // HiDPI backing store; all game coordinates stay in CSS pixels
        gameState.ctx = ArcadeCommon.setupHiDPICanvas(gameState.canvas, CANVAS_WIDTH, CANVAS_HEIGHT);

        const oldScale = scaleFactor;
        scaleFactor = CANVAS_WIDTH / BASE_WIDTH;
        return oldScale > 0 ? scaleFactor / oldScale : 1;
    }

    // Window resize / rotation mid-game: rescale every stored position so the
    // world keeps its layout, then re-clamp the player onto the screen.
    function handleResize() {
        if (!isGameVisible() || !gameState.canvas) return;
        const ratio = resizeCanvas();
        if (ratio && ratio !== 1) {
            const scaleXY = (o) => { if (o) { o.x *= ratio; o.y *= ratio; } };
            scaleXY(gameState.player);
            scaleXY(gameState.capturedShip);
            gameState.bullets.forEach(b => { scaleXY(b); b.speed *= ratio; });
            gameState.enemyBullets.forEach(b => { scaleXY(b); b.speed *= ratio; });
            gameState.enemies.forEach(e => {
                scaleXY(e);
                e.homeX *= ratio; e.homeY *= ratio;
                e.diveStartX *= ratio; e.diveStartY *= ratio;
            });
            gameState.formationOffsetX *= ratio;
        }
        if (gameState.player) {
            const p = gameState.player;
            p.x = Math.max(10 * scaleFactor, Math.min(CANVAS_WIDTH - p.width - 10 * scaleFactor, p.x));
            p.y = CANVAS_HEIGHT - 60 * scaleFactor;
        }
        draw();
    }

    const HIGH_SCORE_KEY = 'galagaHighScore';
    let loop = null;               // ArcadeCommon.fixedStep instance
    let unregisterHidden = null;
    let controlsBound = false;     // touch/canvas listeners are bound once (static HTML)
    let launchPending = false;     // guards double-tap launch before RAF fires

    function isGameVisible() {
        const el = document.getElementById('galagaGame');
        return !!el && el.style.display !== 'none' && el.style.display !== '';
    }

    function isHelpOpen() {
        const el = document.getElementById('galagaHelp');
        return !!el && el.style.display === 'flex';
    }

    function clearKeys() {
        gameState.keys = {};
    }

    function pauseGame() {
        if (gameState.gameOver) return;
        gameState.paused = true;
        clearKeys();
    }

    function resumeGame() {
        gameState.paused = false;
    }

    function handleHidden() {
        if (isGameVisible()) pauseGame();
    }

    function saveHighScore() {
        const r = ArcadeCommon.highScore(HIGH_SCORE_KEY, gameState.score);
        gameState.highScore = r.best;
        return r;
    }

    // Difficulty scaling by level
    function getMaxDivers() { return Math.min(3 + Math.floor((gameState.level - 1) / 2), 8); }
    function getDiveChance() { return Math.min(0.0003 * (1 + 0.3 * (gameState.level - 1)), 0.0015); }
    function getLevelEnemyBulletSpeed() {
        return getEnemyBulletSpeed() * Math.min(1 + 0.08 * (gameState.level - 1), 1.8);
    }

    // Enemy types with colors and point values
    const ENEMY_TYPES = {
        BOSS: { color: '#00FF00', points: 150, hits: 2, captureBeam: true },
        BUTTERFLY: { color: '#FF0066', points: 80, hits: 1, captureBeam: false },
        BEE: { color: '#FFFF00', points: 50, hits: 1, captureBeam: false }
    };

    // Game state
    let gameState = {
        canvas: null,
        ctx: null,
        player: null,
        bullets: [],
        enemies: [],
        enemyBullets: [],
        capturedShip: null,
        stars: [],
        score: 0,
        lives: 3,
        level: 1,
        gameOver: false,
        paused: false,
        animationId: null,
        formationOffsetX: 0,
        formationDirection: 1,
        keys: {},
        shootCooldown: 0,
        dualFighter: false,
        challengeStage: false,
        formingUp: true,
        formationComplete: false,
        enemiesEntering: [],
        respawning: false,
        respawnTimer: 0,
        invincible: false,
        invincibilityTimer: 0,
        blinkTimer: 0,
        highScore: 0,
        newHighScore: false
    };

    // Player object
    class Player {
        constructor(x, y) {
            this.x = x;
            this.y = y;
        }

        get width() { return getPlayerWidth(); }
        get height() { return getPlayerHeight(); }
        get speed() { return getPlayerSpeed(); }

        draw(ctx) {
            // Blink when invincible (skip drawing every 8 frames)
            if (gameState.invincible && Math.floor(gameState.blinkTimer / 8) % 2 === 0) {
                return;
            }

            const w = this.width;
            const h = this.height;
            const dualOffset = 8 * scaleFactor;

            // Draw main spaceship
            ctx.fillStyle = '#00FF00';
            ctx.beginPath();
            ctx.moveTo(this.x + w / 2, this.y);
            ctx.lineTo(this.x + w, this.y + h);
            ctx.lineTo(this.x + w / 2, this.y + h * 0.7);
            ctx.lineTo(this.x, this.y + h);
            ctx.closePath();
            ctx.fill();

            // If dual fighter, draw second ship
            if (gameState.dualFighter) {
                ctx.fillStyle = '#00FFFF';
                ctx.beginPath();
                ctx.moveTo(this.x + w / 2 - dualOffset, this.y);
                ctx.lineTo(this.x + w - dualOffset, this.y + h);
                ctx.lineTo(this.x + w / 2 - dualOffset, this.y + h * 0.7);
                ctx.lineTo(this.x - dualOffset, this.y + h);
                ctx.closePath();
                ctx.fill();
            }
        }

        moveLeft() {
            this.x = Math.max(10 * scaleFactor, this.x - this.speed);
        }

        moveRight() {
            this.x = Math.min(CANVAS_WIDTH - this.width - 10 * scaleFactor, this.x + this.speed);
        }
    }

    // Bullet object
    class Bullet {
        constructor(x, y, speed) {
            this.x = x;
            this.y = y;
            this.speed = speed;
        }

        get width() { return getBulletWidth(); }
        get height() { return getBulletHeight(); }

        draw(ctx) {
            ctx.fillStyle = '#FFFF00';
            ctx.fillRect(this.x, this.y, this.width, this.height);
        }

        update() {
            this.y -= this.speed;
        }

        isOffScreen() {
            return this.y + this.height < 0;
        }
    }

    // Enemy bullet object
    class EnemyBullet extends Bullet {
        update() {
            this.y += this.speed;
        }

        isOffScreen() {
            return this.y > CANVAS_HEIGHT;
        }
    }

    // Star object for background
    class Star {
        constructor() {
            this.baseX = Math.random();
            this.baseY = Math.random();
            this.baseSpeed = Math.random() * 2 + 1;
            this.brightness = Math.random() * 0.5 + 0.5;
        }

        get x() { return this.baseX * CANVAS_WIDTH; }
        get y() { return this.baseY * CANVAS_HEIGHT; }
        get speed() { return this.baseSpeed * scaleFactor; }

        draw(ctx) {
            ctx.fillStyle = `rgba(255, 255, 255, ${this.brightness})`;
            ctx.fillRect(this.x, this.y, Math.max(1, scaleFactor), Math.max(1, scaleFactor));
        }

        update() {
            this.baseY += this.baseSpeed * scaleFactor / CANVAS_HEIGHT;
            if (this.baseY > 1) {
                this.baseY = 0;
                this.baseX = Math.random();
            }
        }
    }

    // Captured ship object
    class CapturedShip {
        constructor(x, y, captorEnemy) {
            this.x = x;
            this.y = y;
            this.captor = captorEnemy;
        }

        get width() { return getPlayerWidth(); }
        get height() { return getPlayerHeight(); }

        draw(ctx) {
            const w = this.width;
            const h = this.height;
            // Draw captured ship (dimmed)
            ctx.fillStyle = 'rgba(0, 255, 0, 0.5)';
            ctx.beginPath();
            ctx.moveTo(this.x + w / 2, this.y);
            ctx.lineTo(this.x + w, this.y + h);
            ctx.lineTo(this.x + w / 2, this.y + h * 0.7);
            ctx.lineTo(this.x, this.y + h);
            ctx.closePath();
            ctx.fill();
        }

        update() {
            if (this.captor && this.captor.alive) {
                this.x = this.captor.x;
                this.y = this.captor.y + this.captor.height;
            }
        }
    }

    // Enemy object
    class Enemy {
        constructor(x, y, type, row, col) {
            this.homeX = x;
            this.homeY = y;
            this.x = x;
            this.y = y;
            this.type = type;
            this.row = row;
            this.col = col;
            this.diving = false;
            this.capturing = false;
            this.divePhase = 0;
            this.diveStartX = 0;
            this.diveStartY = 0;
            this.shootTimer = 0;
            this.alive = true;
            this.health = type.hits;
            this.maxHealth = type.hits;
            this.inFormation = false;
        }

        get width() { return getEnemyWidth(); }
        get height() { return getEnemyHeight(); }

        draw(ctx) {
            if (!this.alive) return;

            const w = this.width;
            const h = this.height;

            // Color changes for damaged boss
            let color = this.type.color;
            if (this.type === ENEMY_TYPES.BOSS && this.health < this.maxHealth) {
                color = '#0000FF'; // Changes to blue when hit once
            }

            ctx.fillStyle = color;

            // Different shapes for different enemy types
            if (this.type === ENEMY_TYPES.BOSS) {
                // Boss - larger bird shape
                ctx.beginPath();
                ctx.moveTo(this.x + w / 2, this.y);
                ctx.lineTo(this.x + w * 0.8, this.y + h * 0.4);
                ctx.lineTo(this.x + w, this.y + h * 0.3);
                ctx.lineTo(this.x + w * 0.9, this.y + h * 0.7);
                ctx.lineTo(this.x + w * 0.6, this.y + h);
                ctx.lineTo(this.x + w / 2, this.y + h * 0.8);
                ctx.lineTo(this.x + w * 0.4, this.y + h);
                ctx.lineTo(this.x + w * 0.1, this.y + h * 0.7);
                ctx.lineTo(this.x, this.y + h * 0.3);
                ctx.lineTo(this.x + w * 0.2, this.y + h * 0.4);
                ctx.closePath();
                ctx.fill();
            } else if (this.type === ENEMY_TYPES.BUTTERFLY) {
                // Butterfly - wing shape
                ctx.beginPath();
                ctx.moveTo(this.x + w / 2, this.y + h / 2);
                ctx.lineTo(this.x, this.y);
                ctx.lineTo(this.x + w * 0.3, this.y + h / 2);
                ctx.lineTo(this.x, this.y + h);
                ctx.lineTo(this.x + w / 2, this.y + h / 2);
                ctx.lineTo(this.x + w, this.y + h);
                ctx.lineTo(this.x + w * 0.7, this.y + h / 2);
                ctx.lineTo(this.x + w, this.y);
                ctx.closePath();
                ctx.fill();
            } else {
                // Bee - simpler insect shape
                ctx.beginPath();
                ctx.ellipse(this.x + w / 2, this.y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
                ctx.fill();

                // Stripes
                ctx.fillStyle = '#000000';
                ctx.fillRect(this.x + w * 0.3, this.y + h * 0.3, w * 0.4, h * 0.15);
                ctx.fillRect(this.x + w * 0.3, this.y + h * 0.55, w * 0.4, h * 0.15);
            }

            // Draw tractor beam if capturing
            if (this.capturing && this.diving) {
                const beamLength = 30 * scaleFactor;
                const beamWidth = 15 * scaleFactor;
                ctx.strokeStyle = '#00FFFF';
                ctx.lineWidth = 2 * scaleFactor;
                ctx.beginPath();
                ctx.moveTo(this.x + w / 2, this.y + h);
                ctx.lineTo(this.x + w / 2, this.y + h + beamLength);
                ctx.stroke();

                ctx.fillStyle = 'rgba(0, 255, 255, 0.3)';
                ctx.beginPath();
                ctx.moveTo(this.x + w / 2, this.y + h);
                ctx.lineTo(this.x + w / 2 - beamWidth, this.y + h + beamLength);
                ctx.lineTo(this.x + w / 2 + beamWidth, this.y + h + beamLength);
                ctx.closePath();
                ctx.fill();
            }
        }

        update(formationOffsetX) {
            if (!this.alive) return;

            if (this.diving) {
                this.updateDive();
            } else if (this.inFormation) {
                // Follow formation
                this.x = this.homeX + formationOffsetX;
                this.y = this.homeY;

                // Random chance to start diving (not in challenge stage)
                if (!gameState.challengeStage) {
                    const divingCount = gameState.enemies.filter(e => e.alive && e.diving).length;
                    if (divingCount < getMaxDivers() && Math.random() < getDiveChance()) {
                        this.startDive();
                    }
                }
            }

            // Shoot occasionally when diving (not in challenge stage)
            if (this.diving && !gameState.challengeStage && Math.random() < 0.02) {
                this.shoot();
            }
        }

        startDive() {
            this.diving = true;
            this.divePhase = 0;
            this.diveStartX = this.x;
            this.diveStartY = this.y;

            // Boss enemies might try to capture
            if (this.type === ENEMY_TYPES.BOSS && !gameState.capturedShip &&
                !gameState.dualFighter && Math.random() < 0.3) {
                this.capturing = true;
            }
        }

        updateDive() {
            this.divePhase += 0.015;

            const progress = this.divePhase;

            // More complex dive pattern for butterflies (scaled)
            if (this.type === ENEMY_TYPES.BUTTERFLY) {
                const curveOffset = Math.sin(progress * Math.PI * 4) * 60 * scaleFactor;
                this.x = this.diveStartX + curveOffset;
            } else {
                const curveOffset = Math.sin(progress * Math.PI * 2) * 80 * scaleFactor;
                this.x = this.diveStartX + curveOffset;
            }

            this.y = this.diveStartY + progress * 120 * scaleFactor;

            // Check for player capture (only if player exists and isn't invincible)
            if (this.capturing && !gameState.capturedShip && gameState.player && !gameState.invincible) {
                if (checkRectCollision(this, gameState.player)) {
                    // Capture the player!
                    gameState.capturedShip = new CapturedShip(
                        gameState.player.x,
                        gameState.player.y,
                        this
                    );
                    this.capturing = false;
                    this.diving = false;
                    this.x = this.homeX;
                    this.y = this.homeY;
                    loseLife();
                    return;
                }
            }

            // Return to formation or die off screen
            if (this.y > CANVAS_HEIGHT + 50 * scaleFactor) {
                this.diving = false;
                this.capturing = false;
                this.x = this.homeX;
                this.y = this.homeY;
                this.divePhase = 0;
            }
        }

        shoot() {
            const bullet = new EnemyBullet(
                this.x + this.width / 2 - getBulletWidth() / 2,
                this.y + this.height,
                getLevelEnemyBulletSpeed()
            );
            gameState.enemyBullets.push(bullet);
        }

        hit() {
            this.health--;
            if (this.health <= 0) {
                this.alive = false;

                // If this boss was holding captured ship, release it
                if (gameState.capturedShip && gameState.capturedShip.captor === this) {
                    if (!gameState.dualFighter) {
                        // Rescue the ship!
                        gameState.dualFighter = true;
                        gameState.capturedShip = null;
                    }
                }

                return true;
            }
            return false;
        }

        getPoints() {
            // Double points if diving
            return this.type.points * (this.diving ? 2 : 1);
        }
    }

    // Initialize game
    function initGame() {
        const canvas = document.getElementById('galagaCanvas');
        if (!canvas) {
            console.error('Canvas element not found');
            return;
        }

        gameState.canvas = canvas;

        resizeCanvas();

        resetGame();
        setupControls();
        if (!loop) loop = ArcadeCommon.fixedStep(update, draw);
        loop.start(); // idempotent - never runs two loops
    }

    function resetGame() {
        gameState.player = new Player(
            CANVAS_WIDTH / 2 - getPlayerWidth() / 2,
            CANVAS_HEIGHT - 60 * scaleFactor
        );

        gameState.bullets = [];
        gameState.enemies = [];
        gameState.enemyBullets = [];
        gameState.capturedShip = null;
        gameState.score = 0;
        gameState.lives = 3;
        gameState.level = 1;
        gameState.gameOver = false;
        gameState.formationOffsetX = 0;
        gameState.formationDirection = 1;
        gameState.shootCooldown = 0;
        gameState.dualFighter = false;
        gameState.challengeStage = false;
        gameState.formingUp = true;
        gameState.respawning = false;
        gameState.respawnTimer = 0;
        gameState.invincible = false;
        gameState.invincibilityTimer = 0;
        gameState.blinkTimer = 0;
        gameState.paused = false;
        gameState.newHighScore = false;
        gameState.highScore = ArcadeCommon.highScore(HIGH_SCORE_KEY, 0).best;

        // Create starfield
        gameState.stars = [];
        for (let i = 0; i < 50; i++) {
            gameState.stars.push(new Star());
        }

        startStage();
    }

    function startStage() {
        // Every 3rd stage is a challenge stage (no timer, just more enemies)
        if (gameState.level % 3 === 0) {
            gameState.challengeStage = true;
        } else {
            gameState.challengeStage = false;
        }

        createEnemyFormation();
    }

    function createEnemyFormation() {
        gameState.enemies = [];
        gameState.formingUp = true;
        gameState.enemiesEntering = [];

        const cols = 10;
        const startX = 50 * scaleFactor;
        const startY = 80 * scaleFactor;
        const spacingX = 28 * scaleFactor;
        const spacingY = 28 * scaleFactor;

        let enemyIndex = 0;

        // Challenge stages have more enemies!
        if (gameState.challengeStage) {
            // Top row - 6 Boss Galaga (instead of 4)
            for (let col = 2; col < 8; col++) {
                const x = startX + col * spacingX;
                const y = startY;
                const enemy = new Enemy(x, y, ENEMY_TYPES.BOSS, 0, col);
                enemy.x = -50 * scaleFactor;
                enemy.y = -50 * scaleFactor;
                gameState.enemies.push(enemy);
                gameState.enemiesEntering.push({
                    enemy: enemy,
                    delay: enemyIndex * 8,
                    entered: false
                });
                enemyIndex++;
            }

            // Rows 1-2 - Butterflies (full width)
            for (let row = 1; row < 3; row++) {
                for (let col = 1; col < 9; col++) {
                    const x = startX + col * spacingX;
                    const y = startY + row * spacingY;
                    const enemy = new Enemy(x, y, ENEMY_TYPES.BUTTERFLY, row, col);
                    enemy.x = -50 * scaleFactor;
                    enemy.y = -50 * scaleFactor;
                    gameState.enemies.push(enemy);
                    gameState.enemiesEntering.push({
                        enemy: enemy,
                        delay: enemyIndex * 8,
                        entered: false
                    });
                    enemyIndex++;
                }
            }

            // Rows 3-5 - Bees (3 rows instead of 2)
            for (let row = 3; row < 6; row++) {
                for (let col = 0; col < 10; col++) {
                    const x = startX + col * spacingX;
                    const y = startY + row * spacingY;
                    const enemy = new Enemy(x, y, ENEMY_TYPES.BEE, row, col);
                    enemy.x = -50 * scaleFactor;
                    enemy.y = -50 * scaleFactor;
                    gameState.enemies.push(enemy);
                    gameState.enemiesEntering.push({
                        enemy: enemy,
                        delay: enemyIndex * 8,
                        entered: false
                    });
                    enemyIndex++;
                }
            }
        } else {
            // Normal stage - original enemy count
            // Top row - 4 Boss Galaga
            for (let col = 3; col < 7; col++) {
                const x = startX + col * spacingX;
                const y = startY;
                const enemy = new Enemy(x, y, ENEMY_TYPES.BOSS, 0, col);
                enemy.x = -50 * scaleFactor;
                enemy.y = -50 * scaleFactor;
                gameState.enemies.push(enemy);
                gameState.enemiesEntering.push({
                    enemy: enemy,
                    delay: enemyIndex * 8,
                    entered: false
                });
                enemyIndex++;
            }

            // Rows 1-2 - Butterflies
            for (let row = 1; row < 3; row++) {
                for (let col = 2; col < 8; col++) {
                    const x = startX + col * spacingX;
                    const y = startY + row * spacingY;
                    const enemy = new Enemy(x, y, ENEMY_TYPES.BUTTERFLY, row, col);
                    enemy.x = -50 * scaleFactor;
                    enemy.y = -50 * scaleFactor;
                    gameState.enemies.push(enemy);
                    gameState.enemiesEntering.push({
                        enemy: enemy,
                        delay: enemyIndex * 8,
                        entered: false
                    });
                    enemyIndex++;
                }
            }

            // Rows 3-4 - Bees
            for (let row = 3; row < 5; row++) {
                for (let col = 1; col < 9; col++) {
                    const x = startX + col * spacingX;
                    const y = startY + row * spacingY;
                    const enemy = new Enemy(x, y, ENEMY_TYPES.BEE, row, col);
                    enemy.x = -50 * scaleFactor;
                    enemy.y = -50 * scaleFactor;
                    gameState.enemies.push(enemy);
                    gameState.enemiesEntering.push({
                        enemy: enemy,
                        delay: enemyIndex * 8,
                        entered: false
                    });
                    enemyIndex++;
                }
            }
        }
    }

    function updateFormation() {
        // Handle enemies entering formation
        if (gameState.formingUp) {
            let allEntered = true;

            for (let entry of gameState.enemiesEntering) {
                if (!entry.entered) {
                    if (entry.delay <= 0) {
                        // Animate enemy entering
                        const dx = entry.enemy.homeX - entry.enemy.x;
                        const dy = entry.enemy.homeY - entry.enemy.y;
                        const dist = Math.sqrt(dx * dx + dy * dy);

                        if (dist < 5 * scaleFactor) {
                            entry.enemy.x = entry.enemy.homeX;
                            entry.enemy.y = entry.enemy.homeY;
                            entry.enemy.inFormation = true;
                            entry.entered = true;
                        } else {
                            entry.enemy.x += dx * 0.1;
                            entry.enemy.y += dy * 0.1;
                        }
                    } else {
                        entry.delay--;
                        allEntered = false;
                    }

                    if (!entry.entered) {
                        allEntered = false;
                    }
                }
            }

            if (allEntered) {
                gameState.formingUp = false;
            }
        }

        // Formation sway (scaled)
        if (!gameState.formingUp) {
            gameState.formationOffsetX += gameState.formationDirection * 0.5 * scaleFactor;

            if (gameState.formationOffsetX > 30 * scaleFactor || gameState.formationOffsetX < -30 * scaleFactor) {
                gameState.formationDirection *= -1;
            }
        }
    }

    // Named keyboard handlers: added on launch, removed on exit, ignored when hidden
    function handleKeyDown(e) {
        if (!isGameVisible() || isHelpOpen()) return;
        const tag = e.target && e.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;

        if (e.key === ' ' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
        }

        if (gameState.paused) {
            resumeGame();
            return;
        }

        gameState.keys[e.key] = true;

        if (e.key === 'r' && gameState.gameOver) {
            resetGame();
        }
    }

    function handleKeyUp(e) {
        gameState.keys[e.key] = false;
    }

    function setupControls() {
        document.addEventListener('keydown', handleKeyDown);
        document.addEventListener('keyup', handleKeyUp);
    }

    function shoot() {
        if (!gameState.player) return;
        if (gameState.bullets.length < MAX_PLAYER_BULLETS) {
            const bullet = new Bullet(
                gameState.player.x + gameState.player.width / 2 - getBulletWidth() / 2,
                gameState.player.y,
                getBulletSpeed()
            );
            gameState.bullets.push(bullet);

            // If dual fighter, shoot from second position too
            if (gameState.dualFighter) {
                const dualOffset = 8 * scaleFactor;
                const bullet2 = new Bullet(
                    gameState.player.x + gameState.player.width / 2 - dualOffset - getBulletWidth() / 2,
                    gameState.player.y,
                    getBulletSpeed()
                );
                gameState.bullets.push(bullet2);
            }
        }
    }

    function handleInput() {
        // Don't handle input if player doesn't exist
        if (!gameState.player) return;

        if (gameState.keys['ArrowLeft'] || gameState.keys['a']) {
            gameState.player.moveLeft();
        }
        if (gameState.keys['ArrowRight'] || gameState.keys['d']) {
            gameState.player.moveRight();
        }

        // Auto-fire when holding space
        if (gameState.keys[' '] && !gameState.gameOver) {
            if (gameState.shootCooldown <= 0) {
                shoot();
                gameState.shootCooldown = 15;
            }
        }
    }

    function checkCollisions() {
        // Player bullets hit enemies
        for (let i = gameState.bullets.length - 1; i >= 0; i--) {
            const bullet = gameState.bullets[i];
            for (let enemy of gameState.enemies) {
                if (enemy.alive && checkRectCollision(bullet, enemy)) {
                    if (enemy.hit()) {
                        gameState.score += enemy.getPoints();
                    }
                    gameState.bullets.splice(i, 1);
                    break;
                }
            }
        }

        // Enemy bullets hit player (not in challenge stage, not invincible, player exists)
        if (!gameState.challengeStage && !gameState.invincible && gameState.player) {
            for (let i = gameState.enemyBullets.length - 1; i >= 0; i--) {
                const bullet = gameState.enemyBullets[i];
                if (checkRectCollision(bullet, gameState.player)) {
                    gameState.enemyBullets.splice(i, 1);
                    loseLife();
                    return; // Exit early - player is now null or respawning
                }
            }

            // Enemy collision with player (re-check player exists after bullet check)
            if (gameState.player) {
                for (let enemy of gameState.enemies) {
                    if (enemy.alive && enemy.diving && checkRectCollision(enemy, gameState.player)) {
                        enemy.alive = false;
                        loseLife();
                        return; // Exit early
                    }
                }
            }
        }
    }

    function checkRectCollision(obj1, obj2) {
        return obj1.x < obj2.x + obj2.width &&
               obj1.x + obj1.width > obj2.x &&
               obj1.y < obj2.y + obj2.height &&
               obj1.y + obj1.height > obj2.y;
    }

    function loseLife() {
        // Only lose life if not already respawning
        if (gameState.respawning) return;

        gameState.lives--;
        gameState.dualFighter = false;

        if (gameState.lives <= 0) {
            gameState.gameOver = true;
            const r = saveHighScore();
            gameState.newHighScore = r.isNew && gameState.score > 0;
        } else {
            // Set up respawn
            gameState.respawning = true;
            gameState.respawnTimer = 60; // 1 second at 60fps
            gameState.player = null; // Remove player temporarily
        }
    }

    function checkLevelComplete() {
        const aliveEnemies = gameState.enemies.filter(e => e.alive).length;

        if (aliveEnemies === 0 && !gameState.formingUp) {
            gameState.level++;
            startStage();
        }
    }

    // Called at a fixed 60Hz by ArcadeCommon.fixedStep (per-step constants assume 60/sec)
    function update() {
        if (gameState.gameOver || gameState.paused || isHelpOpen()) return;

        // Handle respawning
        if (gameState.respawning) {
            gameState.respawnTimer--;
            if (gameState.respawnTimer <= 0) {
                // Respawn player
                gameState.player = new Player(
                    CANVAS_WIDTH / 2 - getPlayerWidth() / 2,
                    CANVAS_HEIGHT - 60 * scaleFactor
                );
                gameState.respawning = false;
                gameState.invincible = true;
                gameState.invincibilityTimer = 180; // 3 seconds at 60fps
                gameState.blinkTimer = 0;
            }
        }

        // Handle invincibility timer
        if (gameState.invincible) {
            gameState.invincibilityTimer--;
            gameState.blinkTimer++;
            if (gameState.invincibilityTimer <= 0) {
                gameState.invincible = false;
            }
        }

        if (gameState.shootCooldown > 0) {
            gameState.shootCooldown--;
        }

        handleInput();
        updateFormation();

        // Update stars
        gameState.stars.forEach(star => star.update());

        // Update player bullets
        for (let i = gameState.bullets.length - 1; i >= 0; i--) {
            gameState.bullets[i].update();
            if (gameState.bullets[i].isOffScreen()) {
                gameState.bullets.splice(i, 1);
            }
        }

        // Update enemies
        gameState.enemies.forEach(enemy => enemy.update(gameState.formationOffsetX));

        // Update enemy bullets
        for (let i = gameState.enemyBullets.length - 1; i >= 0; i--) {
            gameState.enemyBullets[i].update();
            if (gameState.enemyBullets[i].isOffScreen()) {
                gameState.enemyBullets.splice(i, 1);
            }
        }

        // Update captured ship
        if (gameState.capturedShip) {
            gameState.capturedShip.update();
        }

        checkCollisions();
        checkLevelComplete();
    }

    function draw() {
        const ctx = gameState.ctx;

        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        // Draw stars
        gameState.stars.forEach(star => star.draw(ctx));

        // Draw player (if exists)
        if (gameState.player) {
            gameState.player.draw(ctx);
        }

        // Draw player bullets
        gameState.bullets.forEach(bullet => bullet.draw(ctx));

        // Draw enemies
        gameState.enemies.forEach(enemy => enemy.draw(ctx));

        // Draw enemy bullets
        gameState.enemyBullets.forEach(bullet => bullet.draw(ctx));

        // Draw captured ship
        if (gameState.capturedShip) {
            gameState.capturedShip.draw(ctx);
        }

        // Draw UI
        drawUI(ctx);

        if (gameState.challengeStage && !gameState.formingUp) {
            drawChallengeStage(ctx);
        }

        if (gameState.gameOver) {
            drawGameOver(ctx);
        } else if (gameState.paused) {
            drawPaused(ctx);
        }
    }

    function drawPaused(ctx) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        const titleSize = Math.max(20, 32 * scaleFactor);
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.font = `bold ${titleSize}px monospace`;
        ctx.fillText('PAUSED', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - 10 * scaleFactor);
        ctx.font = `${Math.max(14, 18 * scaleFactor)}px monospace`;
        ctx.fillText('Tap to resume', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 24 * scaleFactor);
        ctx.textAlign = 'left';
    }

    function drawUI(ctx) {
        const fontSize = Math.max(12, 16 * scaleFactor);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `${fontSize}px monospace`;
        ctx.fillText(`Score: ${gameState.score}`, 10 * scaleFactor, 20 * scaleFactor);
        ctx.fillText(`Lives: ${gameState.lives}`, 10 * scaleFactor, 40 * scaleFactor);
        ctx.fillText(`Stage: ${gameState.level}`, CANVAS_WIDTH - 100 * scaleFactor, 20 * scaleFactor);
        ctx.fillText(`Hi: ${Math.max(gameState.highScore, gameState.score)}`, CANVAS_WIDTH - 100 * scaleFactor, 40 * scaleFactor);

        if (gameState.dualFighter) {
            ctx.fillText('DUAL FIGHTER!', CANVAS_WIDTH - 130 * scaleFactor, 60 * scaleFactor);
        }
    }

    function drawChallengeStage(ctx) {
        const fontSize = Math.max(16, 24 * scaleFactor);
        ctx.fillStyle = '#00FFFF';
        ctx.font = `bold ${fontSize}px monospace`;
        ctx.textAlign = 'center';
        ctx.fillText('CHALLENGE STAGE', CANVAS_WIDTH / 2, 30 * scaleFactor);
        ctx.textAlign = 'left';
    }

    function drawGameOver(ctx) {
        const boxHeight = 200 * scaleFactor;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(0, CANVAS_HEIGHT / 2 - boxHeight / 2, CANVAS_WIDTH, boxHeight);

        const titleSize = Math.max(20, 32 * scaleFactor);
        ctx.fillStyle = '#FF0000';
        ctx.font = `bold ${titleSize}px monospace`;
        ctx.textAlign = 'center';
        ctx.fillText('GAME OVER', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - 30 * scaleFactor);

        const scoreSize = Math.max(14, 18 * scaleFactor);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `${scoreSize}px monospace`;
        ctx.fillText(`Final Score: ${gameState.score}`, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2);
        ctx.font = `${Math.max(12, 14 * scaleFactor)}px monospace`;
        ctx.fillStyle = gameState.newHighScore ? '#FFFF00' : '#AAAAAA';
        ctx.fillText(gameState.newHighScore ? 'NEW HIGH SCORE!' : `High Score: ${gameState.highScore}`,
            CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 90 * scaleFactor);

        // Restart button (scaled)
        const btnWidth = 160 * scaleFactor;
        const btnHeight = 50 * scaleFactor;
        ctx.fillStyle = '#28a745';
        ctx.fillRect(CANVAS_WIDTH / 2 - btnWidth / 2, CANVAS_HEIGHT / 2 + 20 * scaleFactor, btnWidth, btnHeight);
        const btnFontSize = Math.max(14, 20 * scaleFactor);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `bold ${btnFontSize}px monospace`;
        ctx.fillText('RESTART', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 20 * scaleFactor + btnHeight / 2 + btnFontSize / 3);

        ctx.textAlign = 'left';
    }

    // Setup mobile touch controls
    function setupMobileControls() {
        const canvas = gameState.canvas;
        const btnLeft = document.getElementById('galagaBtnLeft');
        const btnRight = document.getElementById('galagaBtnRight');
        const btnFire = document.getElementById('galagaBtnFire');

        if (controlsBound) return; // static HTML elements: bind only once
        controlsBound = true;

        // Add canvas click/touch for restart button / resume
        const handleCanvasClick = (e) => {
            if (gameState.paused && !gameState.gameOver) {
                if (e.type === 'touchstart') e.preventDefault();
                resumeGame();
                return;
            }
            if (!gameState.gameOver) return;

            const rect = canvas.getBoundingClientRect();
            // Canvas is HiDPI: game coordinates are CSS pixels
            const scaleX = CANVAS_WIDTH / rect.width;
            const scaleY = CANVAS_HEIGHT / rect.height;

            let clientX, clientY;
            if (e.type.includes('touch')) {
                clientX = e.touches[0].clientX;
                clientY = e.touches[0].clientY;
            } else {
                clientX = e.clientX;
                clientY = e.clientY;
            }

            const x = (clientX - rect.left) * scaleX;
            const y = (clientY - rect.top) * scaleY;

            // Check if click is on restart button (scaled)
            const btnWidth = 160 * scaleFactor;
            const btnHeight = 50 * scaleFactor;
            const buttonX = CANVAS_WIDTH / 2 - btnWidth / 2;
            const buttonY = CANVAS_HEIGHT / 2 + 20 * scaleFactor;

            if (x >= buttonX && x <= buttonX + btnWidth &&
                y >= buttonY && y <= buttonY + btnHeight) {
                if (e.type === 'touchstart') e.preventDefault(); // avoid duplicate synthetic click
                resetGame();
            }
        };

        canvas.addEventListener('click', handleCanvasClick);
        canvas.addEventListener('touchstart', handleCanvasClick, { passive: false });

        if (btnLeft) {
            btnLeft.addEventListener('touchstart', (e) => { e.preventDefault(); if (gameState.paused) { resumeGame(); return; } gameState.keys['ArrowLeft'] = true; }, { passive: false });
            btnLeft.addEventListener('touchend', (e) => { e.preventDefault(); gameState.keys['ArrowLeft'] = false; }, { passive: false });
            btnLeft.addEventListener('touchcancel', () => { gameState.keys['ArrowLeft'] = false; });
            btnLeft.addEventListener('mousedown', (e) => { e.preventDefault(); if (gameState.paused) { resumeGame(); return; } gameState.keys['ArrowLeft'] = true; });
            btnLeft.addEventListener('mouseup', () => { gameState.keys['ArrowLeft'] = false; });
            btnLeft.addEventListener('mouseleave', () => { gameState.keys['ArrowLeft'] = false; });
        }

        if (btnRight) {
            btnRight.addEventListener('touchstart', (e) => { e.preventDefault(); if (gameState.paused) { resumeGame(); return; } gameState.keys['ArrowRight'] = true; }, { passive: false });
            btnRight.addEventListener('touchend', (e) => { e.preventDefault(); gameState.keys['ArrowRight'] = false; }, { passive: false });
            btnRight.addEventListener('touchcancel', () => { gameState.keys['ArrowRight'] = false; });
            btnRight.addEventListener('mousedown', (e) => { e.preventDefault(); if (gameState.paused) { resumeGame(); return; } gameState.keys['ArrowRight'] = true; });
            btnRight.addEventListener('mouseup', () => { gameState.keys['ArrowRight'] = false; });
            btnRight.addEventListener('mouseleave', () => { gameState.keys['ArrowRight'] = false; });
        }

        if (btnFire) {
            btnFire.addEventListener('touchstart', (e) => { e.preventDefault(); if (gameState.paused) { resumeGame(); return; } gameState.keys[' '] = true; }, { passive: false });
            btnFire.addEventListener('touchend', (e) => { e.preventDefault(); gameState.keys[' '] = false; }, { passive: false });
            btnFire.addEventListener('touchcancel', () => { gameState.keys[' '] = false; });
            btnFire.addEventListener('mousedown', (e) => { e.preventDefault(); if (gameState.paused) { resumeGame(); return; } gameState.keys[' '] = true; });
            btnFire.addEventListener('mouseup', () => { gameState.keys[' '] = false; });
            btnFire.addEventListener('mouseleave', () => { gameState.keys[' '] = false; });
        }
    }

    // Launch Galaga
    window.launchGalaga = function() {
        if (typeof hideAllMenus === 'function') hideAllMenus();
        document.getElementById('galagaGame').style.display = 'flex';

        if (launchPending) return; // double-tap guard
        launchPending = true;

        // Double RAF for layout to settle
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                launchPending = false;
                if (!isGameVisible()) return; // exited before layout settled
                if (loop && loop.running()) {
                    // Already running (repeat launch) - just refit the canvas
                    handleResize();
                    return;
                }
                initGame();
                setupMobileControls();
                window.addEventListener('resize', handleResize);
                if (!unregisterHidden) unregisterHidden = ArcadeCommon.onHidden(handleHidden);
            });
        });
    };

    // Exit to menu
    window.exitGalaga = function() {
        if (loop) loop.stop();
        if (!gameState.gameOver && gameState.score > 0) saveHighScore();
        clearKeys();
        document.removeEventListener('keydown', handleKeyDown);
        document.removeEventListener('keyup', handleKeyUp);
        window.removeEventListener('resize', handleResize);
        if (unregisterHidden) { unregisterHidden(); unregisterHidden = null; }
        document.getElementById('galagaGame').style.display = 'none';
        document.getElementById('arcadeMenu').style.display = 'block';
    };

    // Restart game (for HTML button)
    window.galagaRestart = function() {
        if (!gameState.gameOver && gameState.score > 0) saveHighScore();
        resetGame();
    };

})();
