// Asteroids - Classic 1979 Atari Arcade Game
(function() {
    'use strict';

    // Dynamic canvas size - set on init
    let CANVAS_WIDTH = 800;
    let CANVAS_HEIGHT = 600;
    const SHIP_SIZE = 15;
    const BULLET_SPEED = 8;
    const MAX_BULLETS = 4;
    const ASTEROID_SPEED_BASE = 1;
    const UFO_SPEED = 2;

    let gameState = {
        canvas: null,
        ctx: null,
        animationId: null,
        gameStarted: false,
        gameOver: false,
        paused: false,

        // Player ship
        ship: {
            x: CANVAS_WIDTH / 2,
            y: CANVAS_HEIGHT / 2,
            vx: 0,
            vy: 0,
            angle: -Math.PI / 2, // Start pointing up
            thrusting: false,
            rotating: 0, // -1 left, 0 none, 1 right
            invulnerable: 0, // Invulnerability frames after spawn
        },

        // Game objects
        bullets: [],
        asteroids: [],
        ufos: [],
        particles: [],

        // Game state
        score: 0,
        lives: 3,
        level: 1,

        // Controls
        keys: {},
        firing: false,

        // Timers
        ufoTimer: 0,
        hyperspaceCooldown: 0,
        fireTimer: 0, // Cooldown between shots
        respawnTimer: 0, // Frames until ship respawns (replaces setTimeout)
        waveTimer: 0,    // Frames until next wave spawns (replaces setTimeout)
        highScore: 0,
        newHighScore: false,
    };

    const HIGH_SCORE_KEY = 'asteroidsHighScore';
    let loop = null;           // ArcadeCommon.fixedStep instance
    let unregisterHidden = null;

    function saveHighScore() {
        const r = ArcadeCommon.highScore(HIGH_SCORE_KEY, gameState.score);
        gameState.highScore = r.best;
        return r;
    }

    function isGameVisible() {
        const el = document.getElementById('asteroidsGame');
        return !!el && el.style.display !== 'none';
    }

    function isHelpOpen() {
        const el = document.getElementById('astHelpOverlay');
        return !!el && el.style.display === 'block';
    }

    function pauseGame() {
        if (gameState.gameStarted && !gameState.gameOver) {
            gameState.paused = true;
            gameState.ship.thrusting = false;
            gameState.ship.rotating = 0;
        }
    }

    function resumeGame() {
        gameState.paused = false;
    }

    // Load Nipple.js from CDN
    function loadNippleJs() {
        return new Promise((resolve, reject) => {
            if (window.nipplejs) {
                resolve(window.nipplejs);
                return;
            }
            const script = document.createElement('script');
            script.src = 'https://cdnjs.cloudflare.com/ajax/libs/nipplejs/0.10.2/nipplejs.min.js';
            script.onload = () => resolve(window.nipplejs);
            script.onerror = () => reject(new Error('Failed to load nipplejs'));
            document.head.appendChild(script);
        });
    }

    // Initialize game
    function initGame() {
        gameState.gameStarted = false;
        gameState.gameOver = false;
        gameState.paused = false;
        gameState.score = 0;
        gameState.lives = 3;
        gameState.level = 1;
        gameState.bullets = [];
        gameState.asteroids = [];
        gameState.ufos = [];
        gameState.particles = [];
        gameState.ufoTimer = 0;
        gameState.hyperspaceCooldown = 0;
        gameState.fireTimer = 0;
        gameState.firing = false;
        gameState.respawnTimer = 0;
        gameState.waveTimer = 0;
        gameState.newHighScore = false;
        gameState.highScore = ArcadeCommon.highScore(HIGH_SCORE_KEY, 0).best;

        resetShip();
        spawnAsteroids(4); // Start with 4 asteroids
    }

    function resetShip() {
        // Find a safe spawn position (not inside an asteroid)
        let spawnX = CANVAS_WIDTH / 2;
        let spawnY = CANVAS_HEIGHT / 2;
        const safeDistance = 80; // Min distance from asteroids

        // Check if center is safe, if not try other positions
        const isSafe = (x, y) => {
            for (const ast of gameState.asteroids) {
                const dx = ast.x - x;
                const dy = ast.y - y;
                if (Math.sqrt(dx * dx + dy * dy) < ast.radius + safeDistance) {
                    return false;
                }
            }
            return true;
        };

        if (!isSafe(spawnX, spawnY)) {
            // Try random positions until we find a safe one
            for (let i = 0; i < 50; i++) {
                const testX = CANVAS_WIDTH * 0.2 + Math.random() * CANVAS_WIDTH * 0.6;
                const testY = CANVAS_HEIGHT * 0.2 + Math.random() * CANVAS_HEIGHT * 0.6;
                if (isSafe(testX, testY)) {
                    spawnX = testX;
                    spawnY = testY;
                    break;
                }
            }
        }

        gameState.ship = {
            x: spawnX,
            y: spawnY,
            vx: 0,
            vy: 0,
            angle: -Math.PI / 2,
            thrusting: false,
            rotating: 0,
            invulnerable: 120, // 2 seconds of invulnerability
            dead: false,
        };
    }

    function spawnAsteroids(count) {
        for (let i = 0; i < count; i++) {
            let x, y;
            // Spawn away from the ship (or center if no ship yet) to avoid hitting player
            const sx = gameState.ship ? gameState.ship.x : CANVAS_WIDTH / 2;
            const sy = gameState.ship ? gameState.ship.y : CANVAS_HEIGHT / 2;
            const minDist = Math.min(150, Math.min(CANVAS_WIDTH, CANVAS_HEIGHT) * 0.35);
            let tries = 0;
            do {
                x = Math.random() * CANVAS_WIDTH;
                y = Math.random() * CANVAS_HEIGHT;
                tries++;
            } while (distance(x, y, sx, sy) < minDist && tries < 100);

            const angle = Math.random() * Math.PI * 2;
            const speed = ASTEROID_SPEED_BASE + Math.random() * 1;

            gameState.asteroids.push({
                x: x,
                y: y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                rotation: Math.random() * Math.PI * 2,
                rotationSpeed: (Math.random() - 0.5) * 0.05,
                size: 'large', // large, medium, small
                radius: 40,
                points: generateAsteroidPoints(40, 8)
            });
        }
    }

    function generateAsteroidPoints(radius, numPoints) {
        const points = [];
        for (let i = 0; i < numPoints; i++) {
            const angle = (i / numPoints) * Math.PI * 2;
            const r = radius * (0.7 + Math.random() * 0.3); // Irregular shape
            points.push({
                x: Math.cos(angle) * r,
                y: Math.sin(angle) * r
            });
        }
        return points;
    }

    function spawnUFO() {
        const side = Math.random() < 0.5 ? -50 : CANVAS_WIDTH + 50;
        const size = Math.random() < 0.3 ? 'small' : 'large'; // 30% small, 70% large

        gameState.ufos.push({
            x: side,
            y: Math.random() * CANVAS_HEIGHT,
            vx: side < 0 ? UFO_SPEED : -UFO_SPEED,
            vy: (Math.random() - 0.5) * 2,
            size: size,
            radius: size === 'small' ? 15 : 25,
            shootTimer: 0
        });
    }

    function distance(x1, y1, x2, y2) {
        return Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
    }

    function wrap(value, max) {
        if (value < 0) return max;
        if (value > max) return 0;
        return value;
    }

    function shootBullet() {
        if (gameState.bullets.length >= MAX_BULLETS) return;

        const bullet = {
            x: gameState.ship.x + Math.cos(gameState.ship.angle) * SHIP_SIZE,
            y: gameState.ship.y + Math.sin(gameState.ship.angle) * SHIP_SIZE,
            vx: Math.cos(gameState.ship.angle) * BULLET_SPEED + gameState.ship.vx,
            vy: Math.sin(gameState.ship.angle) * BULLET_SPEED + gameState.ship.vy,
            life: 60 // Bullets last 1 second
        };

        gameState.bullets.push(bullet);
    }

    function hyperspace() {
        if (gameState.hyperspaceCooldown > 0 || gameState.ship.dead || gameState.paused) return;

        // 10% chance of self-destruct
        if (Math.random() < 0.1) {
            destroyShip();
            return;
        }

        // Teleport to random location
        gameState.ship.x = Math.random() * CANVAS_WIDTH;
        gameState.ship.y = Math.random() * CANVAS_HEIGHT;
        gameState.ship.vx = 0;
        gameState.ship.vy = 0;
        gameState.ship.invulnerable = 60;
        gameState.hyperspaceCooldown = 180; // 3 second cooldown
    }

    function createExplosion(x, y, count = 20) {
        for (let i = 0; i < count; i++) {
            const angle = (i / count) * Math.PI * 2;
            const speed = 1 + Math.random() * 3;
            gameState.particles.push({
                x: x,
                y: y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                life: 30 + Math.random() * 30
            });
        }
    }

    function destroyShip() {
        // Ship is already dead/respawning or game is over - can't die again
        if (gameState.ship.dead || gameState.gameOver) return;

        createExplosion(gameState.ship.x, gameState.ship.y, 30);
        gameState.lives--;
        gameState.ship.dead = true;
        gameState.ship.thrusting = false;
        gameState.ship.vx = 0;
        gameState.ship.vy = 0;

        if (gameState.lives > 0) {
            // Respawn after ~2 seconds (frame counter; pauses with the game, reset on restart)
            gameState.respawnTimer = 120;
        } else {
            gameState.gameOver = true;
            const r = saveHighScore();
            gameState.newHighScore = r.isNew && gameState.score > 0;
        }
    }

    function breakAsteroid(asteroid, index) {
        gameState.asteroids.splice(index, 1);
        createExplosion(asteroid.x, asteroid.y, 10);

        let points = 0;
        let newSize = null;
        let newRadius = 0;

        if (asteroid.size === 'large') {
            points = 20;
            newSize = 'medium';
            newRadius = 25;
        } else if (asteroid.size === 'medium') {
            points = 50;
            newSize = 'small';
            newRadius = 12;
        } else {
            points = 100;
        }

        gameState.score += points;

        // Create smaller asteroids
        if (newSize) {
            for (let i = 0; i < 2; i++) {
                const angle = Math.random() * Math.PI * 2;
                const speed = ASTEROID_SPEED_BASE + Math.random() * 2;

                gameState.asteroids.push({
                    x: asteroid.x,
                    y: asteroid.y,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed,
                    rotation: Math.random() * Math.PI * 2,
                    rotationSpeed: (Math.random() - 0.5) * 0.1,
                    size: newSize,
                    radius: newRadius,
                    points: generateAsteroidPoints(newRadius, 6)
                });
            }
        }

        // Check if level complete (waveTimer guard prevents double-trigger)
        if (gameState.asteroids.length === 0 && gameState.waveTimer === 0) {
            gameState.level++;
            gameState.waveTimer = 120; // ~2 seconds, handled in update()
        }
    }

    // Called at a fixed 60Hz by ArcadeCommon.fixedStep; per-step constants assume 60 steps/sec
    function update() {
        if (!gameState.gameStarted || gameState.gameOver || gameState.paused || isHelpOpen()) return;

        // Respawn countdown
        if (gameState.respawnTimer > 0) {
            gameState.respawnTimer--;
            if (gameState.respawnTimer === 0 && !gameState.gameOver) {
                resetShip();
            }
        }

        // Next wave countdown
        if (gameState.waveTimer > 0) {
            gameState.waveTimer--;
            if (gameState.waveTimer === 0) {
                spawnAsteroids(4 + gameState.level);
                // Grace period at the start of each wave
                if (!gameState.ship.dead) {
                    gameState.ship.invulnerable = Math.max(gameState.ship.invulnerable, 120);
                }
            }
        }

        const ship = gameState.ship;

        // Update ship rotation
        if (!ship.dead && ship.rotating !== 0) {
            ship.angle += ship.rotating * 0.1;
        }

        // Update ship thrust
        if (!ship.dead && ship.thrusting) {
            const thrustPower = 0.2;
            ship.vx += Math.cos(ship.angle) * thrustPower;
            ship.vy += Math.sin(ship.angle) * thrustPower;

            // Speed limit
            const speed = Math.sqrt(ship.vx ** 2 + ship.vy ** 2);
            if (speed > 8) {
                ship.vx = (ship.vx / speed) * 8;
                ship.vy = (ship.vy / speed) * 8;
            }
        }

        // Apply drag
        ship.vx *= 0.99;
        ship.vy *= 0.99;

        // Update ship position
        if (!ship.dead) {
            ship.x += ship.vx;
            ship.y += ship.vy;
        }

        // Wrap ship
        ship.x = wrap(ship.x, CANVAS_WIDTH);
        ship.y = wrap(ship.y, CANVAS_HEIGHT);

        // Update invulnerability
        if (ship.invulnerable > 0) {
            ship.invulnerable--;
        }

        // Update hyperspace cooldown
        if (gameState.hyperspaceCooldown > 0) {
            gameState.hyperspaceCooldown--;
        }

        // Update fire timer
        if (gameState.fireTimer > 0) {
            gameState.fireTimer--;
        }

        // Automatic firing when fire button held
        if (gameState.firing && gameState.fireTimer === 0 && !ship.dead) {
            shootBullet();
            gameState.fireTimer = 10; // Fire rate: every 10 frames (~6 shots/sec)
        }

        // Update bullets
        for (let i = gameState.bullets.length - 1; i >= 0; i--) {
            const bullet = gameState.bullets[i];
            bullet.x += bullet.vx;
            bullet.y += bullet.vy;
            bullet.x = wrap(bullet.x, CANVAS_WIDTH);
            bullet.y = wrap(bullet.y, CANVAS_HEIGHT);
            bullet.life--;

            if (bullet.life <= 0) {
                gameState.bullets.splice(i, 1);
            }
        }

        // Update asteroids
        for (let i = 0; i < gameState.asteroids.length; i++) {
            const asteroid = gameState.asteroids[i];
            asteroid.x += asteroid.vx;
            asteroid.y += asteroid.vy;
            asteroid.x = wrap(asteroid.x, CANVAS_WIDTH);
            asteroid.y = wrap(asteroid.y, CANVAS_HEIGHT);
            asteroid.rotation += asteroid.rotationSpeed;
        }

        // Update UFOs
        for (let i = gameState.ufos.length - 1; i >= 0; i--) {
            const ufo = gameState.ufos[i];
            ufo.x += ufo.vx;
            ufo.y += ufo.vy;

            // UFO AI - shoot at player
            ufo.shootTimer++;
            if (ufo.shootTimer > 90) {
                ufo.shootTimer = 0;
                const angle = Math.atan2(ship.y - ufo.y, ship.x - ufo.x) + (Math.random() - 0.5) * (ufo.size === 'small' ? 0.2 : 0.8);
                gameState.bullets.push({
                    x: ufo.x,
                    y: ufo.y,
                    vx: Math.cos(angle) * 5,
                    vy: Math.sin(angle) * 5,
                    life: 120,
                    enemy: true
                });
            }

            // Remove UFOs that go off screen
            if (ufo.x < -100 || ufo.x > CANVAS_WIDTH + 100) {
                gameState.ufos.splice(i, 1);
            }
        }

        // Spawn UFOs
        gameState.ufoTimer++;
        if (gameState.ufoTimer > 600 && gameState.ufos.length === 0) {
            gameState.ufoTimer = 0;
            spawnUFO();
        }

        // Update particles
        for (let i = gameState.particles.length - 1; i >= 0; i--) {
            const particle = gameState.particles[i];
            particle.x += particle.vx;
            particle.y += particle.vy;
            particle.life--;

            if (particle.life <= 0) {
                gameState.particles.splice(i, 1);
            }
        }

        // Collision detection - bullets vs asteroids
        for (let i = gameState.bullets.length - 1; i >= 0; i--) {
            const bullet = gameState.bullets[i];
            if (bullet.enemy) continue;

            for (let j = gameState.asteroids.length - 1; j >= 0; j--) {
                const asteroid = gameState.asteroids[j];
                if (distance(bullet.x, bullet.y, asteroid.x, asteroid.y) < asteroid.radius) {
                    breakAsteroid(asteroid, j);
                    gameState.bullets.splice(i, 1);
                    break;
                }
            }
        }

        // Collision detection - bullets vs UFOs
        for (let i = gameState.bullets.length - 1; i >= 0; i--) {
            const bullet = gameState.bullets[i];
            if (bullet.enemy) continue;

            for (let j = gameState.ufos.length - 1; j >= 0; j--) {
                const ufo = gameState.ufos[j];
                if (distance(bullet.x, bullet.y, ufo.x, ufo.y) < ufo.radius) {
                    const points = ufo.size === 'small' ? 1000 : 200;
                    gameState.score += points;
                    createExplosion(ufo.x, ufo.y, 15);
                    gameState.ufos.splice(j, 1);
                    gameState.bullets.splice(i, 1);
                    break;
                }
            }
        }

        // Collision detection - ship vs asteroids (skip while dead/respawning)
        if (ship.invulnerable === 0 && !ship.dead) {
            for (let i = 0; i < gameState.asteroids.length; i++) {
                const asteroid = gameState.asteroids[i];
                if (distance(ship.x, ship.y, asteroid.x, asteroid.y) < asteroid.radius + 10) {
                    destroyShip();
                    break;
                }
            }

            // Ship vs UFOs
            for (let i = 0; i < gameState.ufos.length && !ship.dead; i++) {
                const ufo = gameState.ufos[i];
                if (distance(ship.x, ship.y, ufo.x, ufo.y) < ufo.radius + 10) {
                    destroyShip();
                    break;
                }
            }

            // Ship vs enemy bullets
            for (let i = gameState.bullets.length - 1; i >= 0 && !ship.dead; i--) {
                const bullet = gameState.bullets[i];
                if (bullet.enemy && distance(ship.x, ship.y, bullet.x, bullet.y) < 10) {
                    destroyShip();
                    gameState.bullets.splice(i, 1);
                    break;
                }
            }
        }
    }

    function render() {
        const ctx = gameState.ctx;

        // Clear screen - black background
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        // Draw asteroids
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        for (const asteroid of gameState.asteroids) {
            ctx.save();
            ctx.translate(asteroid.x, asteroid.y);
            ctx.rotate(asteroid.rotation);
            ctx.beginPath();
            for (let i = 0; i < asteroid.points.length; i++) {
                const point = asteroid.points[i];
                if (i === 0) {
                    ctx.moveTo(point.x, point.y);
                } else {
                    ctx.lineTo(point.x, point.y);
                }
            }
            ctx.closePath();
            ctx.stroke();
            ctx.restore();
        }

        // Draw UFOs
        for (const ufo of gameState.ufos) {
            ctx.save();
            ctx.translate(ufo.x, ufo.y);

            const size = ufo.radius;

            // Top dome
            ctx.beginPath();
            ctx.arc(0, -size * 0.3, size * 0.4, 0, Math.PI, true);
            ctx.stroke();

            // Body
            ctx.beginPath();
            ctx.moveTo(-size, 0);
            ctx.lineTo(-size * 0.5, size * 0.3);
            ctx.lineTo(size * 0.5, size * 0.3);
            ctx.lineTo(size, 0);
            ctx.closePath();
            ctx.stroke();

            // Top line
            ctx.beginPath();
            ctx.moveTo(-size, 0);
            ctx.lineTo(size, 0);
            ctx.stroke();

            ctx.restore();
        }

        // Draw ship (if alive and not respawning)
        if (gameState.lives > 0 && !gameState.ship.dead && (gameState.ship.invulnerable === 0 || Math.floor(gameState.ship.invulnerable / 5) % 2 === 0)) {
            const ship = gameState.ship;
            ctx.save();
            ctx.translate(ship.x, ship.y);
            ctx.rotate(ship.angle + Math.PI / 2);

            // Draw ship triangle
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(0, -SHIP_SIZE);
            ctx.lineTo(-SHIP_SIZE * 0.7, SHIP_SIZE);
            ctx.lineTo(SHIP_SIZE * 0.7, SHIP_SIZE);
            ctx.closePath();
            ctx.stroke();

            // Draw thrust flame
            if (ship.thrusting && Math.floor(Date.now() / 50) % 2 === 0) {
                ctx.beginPath();
                ctx.moveTo(-SHIP_SIZE * 0.4, SHIP_SIZE);
                ctx.lineTo(0, SHIP_SIZE + 10);
                ctx.lineTo(SHIP_SIZE * 0.4, SHIP_SIZE);
                ctx.stroke();
            }

            ctx.restore();
        }

        // Draw bullets
        ctx.fillStyle = '#fff';
        for (const bullet of gameState.bullets) {
            ctx.beginPath();
            ctx.arc(bullet.x, bullet.y, 2, 0, Math.PI * 2);
            ctx.fill();
        }

        // Draw particles
        for (const particle of gameState.particles) {
            ctx.fillStyle = `rgba(255, 255, 255, ${particle.life / 60})`;
            ctx.fillRect(particle.x - 1, particle.y - 1, 2, 2);
        }

        // Draw HUD
        // Scale HUD to canvas size
        const hudFont = Math.max(10, Math.min(CANVAS_WIDTH / 25, 16));
        ctx.fillStyle = '#fff';
        ctx.font = `bold ${hudFont}px monospace`;

        ctx.textAlign = 'left';
        ctx.fillText(`${gameState.score}`, 8, hudFont + 5);

        ctx.textAlign = 'center';
        ctx.fillText(`L${gameState.level}  HI ${Math.max(gameState.highScore, gameState.score)}`, CANVAS_WIDTH / 2, hudFont + 5);

        // Draw lives as small ships
        ctx.textAlign = 'right';
        const shipSize = hudFont * 0.4;
        for (let i = 0; i < gameState.lives; i++) {
            const x = CANVAS_WIDTH - 8 - i * (shipSize * 2.5);
            const y = hudFont * 0.8;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(-Math.PI / 2);
            ctx.beginPath();
            ctx.moveTo(0, -shipSize);
            ctx.lineTo(-shipSize * 0.6, shipSize);
            ctx.lineTo(shipSize * 0.6, shipSize);
            ctx.closePath();
            ctx.stroke();
            ctx.restore();
        }

        // Start screen
        if (!gameState.gameStarted) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
            ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

            // Scale fonts to canvas size
            const titleSize = Math.min(CANVAS_WIDTH / 8, 36);
            const textSize = Math.min(CANVAS_WIDTH / 18, 16);

            ctx.fillStyle = '#fff';
            ctx.font = `bold ${titleSize}px monospace`;
            ctx.textAlign = 'center';
            ctx.fillText('ASTEROIDS', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - titleSize * 1.5);

            ctx.font = `${textSize}px monospace`;
            ctx.fillText('Tap FIRE to start', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2);
            ctx.fillText('Toggle FIRE for auto-shoot', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + textSize * 1.5);
        }

        // Game over screen
        if (gameState.gameOver) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
            ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

            // Scale fonts to canvas size
            const fontSize = Math.min(CANVAS_WIDTH / 10, 36);
            ctx.fillStyle = '#fff';
            ctx.font = `bold ${fontSize}px monospace`;
            ctx.textAlign = 'center';
            ctx.fillText('GAME OVER', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - fontSize);

            ctx.font = `${fontSize * 0.6}px monospace`;
            ctx.fillText(`Score: ${gameState.score}`, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + fontSize * 0.3);
            ctx.fillText(`Level: ${gameState.level}`, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + fontSize);

            ctx.fillText(gameState.newHighScore ? 'NEW HIGH SCORE!' : `High: ${gameState.highScore}`, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + fontSize * 1.7);

            ctx.font = `${fontSize * 0.5}px monospace`;
            ctx.fillText('Tap NEW to restart', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + fontSize * 2.6);
        }

        // Paused overlay
        if (gameState.paused && !gameState.gameOver) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
            ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
            const fontSize = Math.min(CANVAS_WIDTH / 10, 36);
            ctx.fillStyle = '#fff';
            ctx.textAlign = 'center';
            ctx.font = `bold ${fontSize}px monospace`;
            ctx.fillText('PAUSED', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - fontSize * 0.3);
            ctx.font = `${fontSize * 0.5}px monospace`;
            ctx.fillText('Tap to resume', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + fontSize * 0.7);
        }
    }

    // Resize/rotation: resize the canvas and rescale all positions so objects stay on-screen
    function sizeCanvas() {
        const wrapper = document.getElementById('astCanvasWrapper');
        if (!wrapper || !gameState.canvas) return;
        let w = wrapper.clientWidth;
        let h = wrapper.clientHeight;
        if (w === 0 || h === 0) {
            w = window.innerWidth;
            h = window.innerHeight - 160;
        }
        const oldW = CANVAS_WIDTH;
        const oldH = CANVAS_HEIGHT;
        CANVAS_WIDTH = w;
        CANVAS_HEIGHT = h;
        gameState.ctx = ArcadeCommon.setupHiDPICanvas(gameState.canvas, w, h);
        return { sx: oldW > 0 ? w / oldW : 1, sy: oldH > 0 ? h / oldH : 1 };
    }

    function handleResize() {
        if (!isGameVisible() || !gameState.canvas) return;
        const r = sizeCanvas();
        if (!r || (r.sx === 1 && r.sy === 1)) return;
        const scalePos = (o) => { o.x *= r.sx; o.y *= r.sy; };
        scalePos(gameState.ship);
        gameState.asteroids.forEach(scalePos);
        gameState.bullets.forEach(scalePos);
        gameState.ufos.forEach(scalePos);
        gameState.particles.forEach(scalePos);
        gameState.ship.x = Math.max(0, Math.min(CANVAS_WIDTH, gameState.ship.x));
        gameState.ship.y = Math.max(0, Math.min(CANVAS_HEIGHT, gameState.ship.y));
        render();
    }

    function handleHidden() {
        if (isGameVisible()) pauseGame();
    }

    function handleKeyDown(e) {
        if (!isGameVisible()) return;

        // Any key resumes from pause
        if (gameState.paused) {
            resumeGame();
            if (e.key === ' ') e.preventDefault();
            return;
        }

        // Prevent default for arrow keys and space
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Shift'].includes(e.key)) {
            e.preventDefault();
        }

        gameState.keys[e.key] = true;

        if (e.key === ' ' && !gameState.gameStarted && !gameState.gameOver) {
            gameState.gameStarted = true;
        }

        // Rotation
        if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
            gameState.ship.rotating = -1;
        }
        if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
            gameState.ship.rotating = 1;
        }

        // Thrust
        if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
            gameState.ship.thrusting = true;
        }

        // Shoot - start continuous fire
        if (e.key === ' ') {
            if (gameState.gameStarted && !gameState.gameOver) {
                gameState.firing = true;
            }
        }

        // Hyperspace
        if (e.key === 'Shift' && gameState.gameStarted && !gameState.gameOver) {
            hyperspace();
        }
    }

    function handleKeyUp(e) {
        if (!isGameVisible()) return;
        gameState.keys[e.key] = false;

        if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
            if (gameState.ship.rotating === -1) gameState.ship.rotating = 0;
        }
        if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
            if (gameState.ship.rotating === 1) gameState.ship.rotating = 0;
        }
        if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
            gameState.ship.thrusting = false;
        }
        if (e.key === ' ') {
            gameState.firing = false;
        }
    }

    window.launchAsteroids = function() {
        document.querySelector('.welcome').style.display = 'none';
        document.querySelector('.feature-grid').style.display = 'none';
        // Hide main header for more screen space
        const mainHeader = document.querySelector('.header');
        if (mainHeader) mainHeader.style.display = 'none';
        if (typeof hideAllMenus === 'function') hideAllMenus();
        document.getElementById('asteroidsGame').style.display = 'block';

        showAsteroidsGame();
    };

    function showAsteroidsGame() {
        const content = document.getElementById('asteroidsContent');
        content.innerHTML = `
            <div style="display: flex; flex-direction: column; height: 100dvh; padding: 0; box-sizing: border-box; background: #1a1a2e; position: relative; overflow: hidden;">
                <!-- Minimal top bar -->
                <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.25rem; flex-shrink: 0; gap: 0.25rem;">
                    <button onclick="exitAsteroids()" style="padding: 0.3rem 0.5rem; background: rgba(255,255,255,0.1); border: none; border-radius: 6px; color: white; font-size: 0.75rem; white-space: nowrap;">← Back</button>
                    <div style="display: flex; align-items: center; gap: 0.25rem; flex-shrink: 1; min-width: 0;">
                        <span style="color: #ffd700; font-weight: bold; font-size: 0.8rem;">ASTEROIDS</span>
                        <button id="astHelpBtn" style="width: 20px; height: 20px; background: rgba(255,255,255,0.15); border: none; border-radius: 50%; color: white; font-size: 0.7rem; cursor: pointer; flex-shrink: 0;">?</button>
                    </div>
                    <div style="width: 50px;"></div>
                </div>

                <!-- Help overlay (hidden by default) -->
                <div id="astHelpOverlay" style="display: none; position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); background: rgba(0,0,0,0.95); border: 2px solid #ffd700; border-radius: 12px; padding: 1rem; color: white; z-index: 100; max-width: 280px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
                        <strong style="color: #ffd700;">How to Play</strong>
                        <button id="astHelpClose" style="background: none; border: none; color: white; font-size: 1.2rem; cursor: pointer;">✕</button>
                    </div>
                    <ul style="margin: 0; padding-left: 1.2rem; font-size: 0.85rem; line-height: 1.5;">
                        <li>Destroy asteroids to advance</li>
                        <li>Large: 20 pts → Medium: 50 pts → Small: 100 pts</li>
                        <li>Tap FIRE to toggle auto-fire</li>
                        <li>Screen wraps around edges</li>
                    </ul>
                </div>

                <!-- Canvas - fills available space with small margin -->
                <div id="astCanvasWrapper" style="flex: 1; min-height: 0; overflow: hidden; margin: 0.25rem;">
                    <canvas id="asteroidsCanvas" style="border-radius: 8px; background: #000; display: block; width: 100%; height: 100%;"></canvas>
                </div>

                <!-- Compact controls -->
                <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.5rem 1rem; padding-bottom: max(1rem, env(safe-area-inset-bottom, 1rem)); flex-shrink: 0; background: rgba(0,0,0,0.5);">
                    <!-- Left side: Action buttons -->
                    <div style="display: flex; flex-direction: column; gap: 0.2rem;">
                        <button id="astThrustBtn" style="width: 75px; height: 44px; font-size: 0.75rem; font-weight: bold; background: linear-gradient(145deg, #4caf50, #388e3c); border: 2px solid #2e7d32; border-radius: 8px; color: white; touch-action: manipulation; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;">▲ THRUST</button>
                        <button id="astFireBtn" style="width: 75px; height: 44px; font-size: 0.75rem; font-weight: bold; background: linear-gradient(145deg, #f44336, #d32f2f); border: 2px solid #b71c1c; border-radius: 8px; color: white; touch-action: manipulation; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;">🔥 FIRE</button>
                    </div>
                    <!-- Center: New game button -->
                    <button onclick="restartAsteroids()" style="padding: 0.5rem 1rem; background: rgba(255,255,255,0.15); border: 2px solid rgba(255,255,255,0.3); border-radius: 8px; color: white; font-size: 0.75rem; font-weight: bold; touch-action: manipulation;">NEW</button>
                    <!-- Right side: Direction buttons -->
                    <div style="display: flex; gap: 0.2rem;">
                        <button id="astLeftBtn" style="width: 55px; height: 55px; font-size: 1.6rem; font-weight: bold; background: linear-gradient(145deg, #ffc107, #ff9800); border: 2px solid #f57c00; border-radius: 8px; color: #333; touch-action: manipulation; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;">◀</button>
                        <button id="astRightBtn" style="width: 55px; height: 55px; font-size: 1.6rem; font-weight: bold; background: linear-gradient(145deg, #ffc107, #ff9800); border: 2px solid #f57c00; border-radius: 8px; color: #333; touch-action: manipulation; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;">▶</button>
                    </div>
                </div>
            </div>
        `;

        gameState.canvas = document.getElementById('asteroidsCanvas');
        gameState.ctx = gameState.canvas.getContext('2d');

        // Size canvas to fill wrapper (HiDPI backing store, game coords in CSS pixels)
        sizeCanvas();

        initGame();

        // Keyboard controls (named handlers - addEventListener dedupes repeat launches)
        document.addEventListener('keydown', handleKeyDown);
        document.addEventListener('keyup', handleKeyUp);
        window.addEventListener('resize', handleResize);
        if (!unregisterHidden) unregisterHidden = ArcadeCommon.onHidden(handleHidden);

        // Tap canvas to resume when paused
        gameState.canvas.addEventListener('pointerdown', () => { if (gameState.paused) resumeGame(); });

        // Simple button controls
        const leftBtn = document.getElementById('astLeftBtn');
        const rightBtn = document.getElementById('astRightBtn');
        const thrustBtn = document.getElementById('astThrustBtn');
        const fireBtn = document.getElementById('astFireBtn');

        // Hold-button helper: passive:false so preventDefault works; touchcancel releases
        function bindHold(btn, onDown, onUp) {
            btn.addEventListener('touchstart', (e) => { e.preventDefault(); if (gameState.paused) { resumeGame(); return; } onDown(); }, { passive: false });
            btn.addEventListener('touchend', (e) => { e.preventDefault(); onUp(); }, { passive: false });
            btn.addEventListener('touchcancel', () => onUp());
            btn.addEventListener('mousedown', (e) => { e.preventDefault(); if (gameState.paused) { resumeGame(); return; } onDown(); });
            btn.addEventListener('mouseup', () => onUp());
            btn.addEventListener('mouseleave', () => onUp());
        }

        // Left / right / thrust (gameState.ship is replaced on respawn, so always read it fresh)
        bindHold(leftBtn, () => { gameState.ship.rotating = -1; }, () => { if (gameState.ship.rotating === -1) gameState.ship.rotating = 0; });
        bindHold(rightBtn, () => { gameState.ship.rotating = 1; }, () => { if (gameState.ship.rotating === 1) gameState.ship.rotating = 0; });
        bindHold(thrustBtn, () => { gameState.ship.thrusting = true; }, () => { gameState.ship.thrusting = false; });

        // Fire button (toggle mode - tap to start/stop firing)
        let fireToggled = false;
        function toggleFire() {
            if (gameState.paused) { resumeGame(); return; }
            if (!gameState.gameStarted && !gameState.gameOver) gameState.gameStarted = true;
            fireToggled = !fireToggled;
            gameState.firing = fireToggled;
            fireBtn.style.background = fireToggled
                ? 'linear-gradient(145deg, #ff1744, #d50000)'
                : 'linear-gradient(145deg, #f44336, #d32f2f)';
            fireBtn.textContent = fireToggled ? '🔥 FIRING' : '🔥 FIRE';
        }
        fireBtn.addEventListener('touchstart', (e) => { e.preventDefault(); toggleFire(); }, { passive: false });
        fireBtn.addEventListener('mousedown', (e) => { e.preventDefault(); toggleFire(); });

        // Help button
        const helpBtn = document.getElementById('astHelpBtn');
        const helpOverlay = document.getElementById('astHelpOverlay');
        const helpClose = document.getElementById('astHelpClose');
        helpBtn.addEventListener('click', () => helpOverlay.style.display = 'block');
        helpClose.addEventListener('click', () => helpOverlay.style.display = 'none');
        helpOverlay.addEventListener('click', (e) => { if (e.target === helpOverlay) helpOverlay.style.display = 'none'; });

        // Start fixed-step (60Hz) game loop
        if (!loop) loop = ArcadeCommon.fixedStep(update, render);
        loop.stop();
        render();
        loop.start();
    }

    window.exitAsteroids = function() {
        if (loop) loop.stop();
        if (gameState.gameStarted) saveHighScore();
        gameState.gameOver = true; // stop any pending respawn/wave counters
        document.removeEventListener('keydown', handleKeyDown);
        document.removeEventListener('keyup', handleKeyUp);
        window.removeEventListener('resize', handleResize);
        if (unregisterHidden) { unregisterHidden(); unregisterHidden = null; }

        // Show main header again
        const mainHeader = document.querySelector('.header');
        if (mainHeader) mainHeader.style.display = '';

        document.getElementById('asteroidsGame').style.display = 'none';
        document.getElementById('arcadeMenu').style.display = 'block';
    };

    window.restartAsteroids = function() {
        if (loop) loop.stop();
        if (gameState.gameStarted) saveHighScore();
        showAsteroidsGame();
    };

})();
