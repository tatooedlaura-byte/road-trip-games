// Breakout - Classic 1976 Brick Breaking Game
(function() {
    'use strict';

    // Game constants - these will be recalculated based on canvas size
    let CANVAS_WIDTH = 800;
    let CANVAS_HEIGHT = 600;
    let PADDLE_WIDTH = 100;
    const PADDLE_HEIGHT = 15;
    let PADDLE_SPEED = 8;
    let BALL_RADIUS = 8;
    const BALL_SPEED = 4;
    const BRICK_ROWS = 8;
    const BRICK_COLS = 14;
    let BRICK_WIDTH = 50;
    let BRICK_HEIGHT = 20;
    let BRICK_PADDING = 5;
    let BRICK_OFFSET_TOP = 80;
    let BRICK_OFFSET_LEFT = 35;

    // Scale factor for responsive sizing
    let scaleFactor = 1;
    const STARTING_LIVES = 3;

    // Brick colors and points - neon theme
    const BRICK_COLORS = [
        { color: '#ef4444', glow: 'rgba(239, 68, 68, 0.6)', points: 7 },  // Red
        { color: '#ef4444', glow: 'rgba(239, 68, 68, 0.6)', points: 7 },  // Red
        { color: '#f97316', glow: 'rgba(249, 115, 22, 0.6)', points: 5 },  // Orange
        { color: '#f97316', glow: 'rgba(249, 115, 22, 0.6)', points: 5 },  // Orange
        { color: '#22c55e', glow: 'rgba(34, 197, 94, 0.6)', points: 3 },  // Green
        { color: '#22c55e', glow: 'rgba(34, 197, 94, 0.6)', points: 3 },  // Green
        { color: '#eab308', glow: 'rgba(234, 179, 8, 0.6)', points: 1 },  // Yellow
        { color: '#eab308', glow: 'rgba(234, 179, 8, 0.6)', points: 1 }   // Yellow
    ];

    // Level configurations
    const LEVELS = [
        { rows: 8, ballSpeed: 5, name: 'Level 1' },
        { rows: 8, ballSpeed: 5.4, name: 'Level 2' },
        { rows: 8, ballSpeed: 5.8, name: 'Level 3' },
        { rows: 8, ballSpeed: 6.2, name: 'Level 4' },
        { rows: 8, ballSpeed: 6.6, name: 'Level 5' },
        { rows: 8, ballSpeed: 7, name: 'Level 6' },
        { rows: 8, ballSpeed: 7.4, name: 'Level 7' }
    ];

    // Power-up types
    const POWERUPS = [
        { name: 'multiball', color: '#9b59b6', emoji: '⚡', text: 'Multi-Ball!' },
        { name: 'doublepoints', color: '#f1c40f', emoji: '💰', text: '2x Points!' },
        { name: 'widepaddle', color: '#3498db', emoji: '📏', text: 'Wide Paddle!' },
        { name: 'extralife', color: '#e74c3c', emoji: '❤️', text: 'Extra Life!' }
    ];

    // Game state
    let gameState = {
        canvas: null,
        ctx: null,
        paddle: { x: 0, y: 0, width: PADDLE_WIDTH, height: PADDLE_HEIGHT, dx: 0, normalWidth: PADDLE_WIDTH, wideUntil: 0 },
        ball: { x: 0, y: 0, dx: 0, dy: 0, radius: BALL_RADIUS, launched: false },
        balls: [], // Additional balls for multi-ball
        bricks: [],
        powerups: [], // Falling power-ups
        score: 0,
        lives: STARTING_LIVES,
        level: 1,
        gameOver: false,
        won: false,
        paused: false,
        keys: { left: false, right: false },
        mouseX: 0,
        useMouseControl: false,
        loop: null,
        doublePointsUntil: 0, // game-time (seconds) when 2x points ends; 0 = inactive
        gameTime: 0,          // seconds of unpaused play, drives timed power-ups
        transitionTimer: 0,   // steps left in the level-transition freeze
        best: 0
    };

    const HIGH_SCORE_KEY = 'breakoutHighScore';
    const STEP = 1 / 60;
    let unregisterHidden = null;
    let mobileControlsBound = false;
    let messageTimer = null;

    // Initialize game
    function initGame() {
        const canvas = document.getElementById('breakoutCanvas');
        if (!canvas) return;

        gameState.canvas = canvas;

        // Dynamic canvas sizing based on wrapper
        resizeCanvas();

        resetGame();
        startLoop();
    }

    function startLoop() {
        if (gameState.loop) gameState.loop.stop();
        // Fixed 60Hz simulation: ball/paddle speeds are per-step values
        gameState.loop = window.ArcadeCommon.fixedStep(updateGame, renderGame);
        gameState.loop.start();
    }

    function stopLoop() {
        if (gameState.loop) {
            gameState.loop.stop();
            gameState.loop = null;
        }
    }

    // Re-fit after rotation / window resize, keeping the game in progress
    function onResize() {
        requestAnimationFrame(() => {
            if (!gameState.canvas) return;
            const oldW = CANVAS_WIDTH;
            const oldH = CANVAS_HEIGHT;
            resizeCanvas();
            const sx = CANVAS_WIDTH / oldW;
            const sy = CANVAS_HEIGHT / oldH;
            if (!isFinite(sx) || !isFinite(sy)) return;

            layoutBricks();
            const p = gameState.paddle;
            p.x = Math.max(0, Math.min(CANVAS_WIDTH - p.width, p.x * sx));
            p.y = CANVAS_HEIGHT - 40;
            const allBalls = [gameState.ball].concat(gameState.balls);
            for (const b of allBalls) {
                b.x *= sx;
                b.y *= sy;
            }
            if (!gameState.ball.launched) {
                gameState.ball.y = p.y - BALL_RADIUS - 5;
            }
            for (const pu of gameState.powerups) {
                pu.x *= sx;
                pu.y *= sy;
            }
            renderGame();
        });
    }

    // Position bricks from their row/col (used on create and on resize)
    function layoutBricks() {
        for (const brick of gameState.bricks) {
            brick.x = BRICK_OFFSET_LEFT + brick.col * (BRICK_WIDTH + BRICK_PADDING);
            brick.y = BRICK_OFFSET_TOP + brick.row * (BRICK_HEIGHT + BRICK_PADDING);
            brick.width = BRICK_WIDTH;
            brick.height = BRICK_HEIGHT;
        }
    }

    // Resize canvas to fit wrapper while maintaining aspect ratio
    function resizeCanvas() {
        const wrapper = document.getElementById('breakoutCanvasWrapper');
        if (!wrapper) return;

        let wrapperWidth = wrapper.clientWidth;
        let wrapperHeight = wrapper.clientHeight;

        // Fallback if wrapper has no size yet - use window dimensions minus some space for controls
        if (wrapperWidth === 0 || wrapperHeight === 0) {
            wrapperWidth = window.innerWidth;
            wrapperHeight = window.innerHeight - 120; // Subtract space for top bar and controls
        }

        // Use wrapper dimensions directly
        CANVAS_WIDTH = wrapperWidth;
        CANVAS_HEIGHT = wrapperHeight;

        // HiDPI backing store (dpr capped at 2); drawing stays in CSS pixels
        gameState.ctx = window.ArcadeCommon.setupHiDPICanvas(gameState.canvas, CANVAS_WIDTH, CANVAS_HEIGHT);

        // Calculate scale factor based on original 800x600
        scaleFactor = Math.min(CANVAS_WIDTH / 800, CANVAS_HEIGHT / 600);

        // Scale game elements
        PADDLE_WIDTH = Math.round(130 * scaleFactor); // Bigger paddle for easier play
        PADDLE_SPEED = Math.round(8 * scaleFactor);
        BALL_RADIUS = Math.max(6, Math.round(8 * scaleFactor));

        // Calculate brick dimensions to fit screen
        const totalBrickAreaWidth = CANVAS_WIDTH - 40; // 20px padding on each side
        BRICK_PADDING = Math.max(2, Math.round(5 * scaleFactor));
        BRICK_WIDTH = Math.floor((totalBrickAreaWidth - (BRICK_COLS - 1) * BRICK_PADDING) / BRICK_COLS);
        BRICK_HEIGHT = Math.max(12, Math.round(20 * scaleFactor));
        BRICK_OFFSET_LEFT = Math.round((CANVAS_WIDTH - (BRICK_COLS * BRICK_WIDTH + (BRICK_COLS - 1) * BRICK_PADDING)) / 2);
        BRICK_OFFSET_TOP = Math.round(60 * scaleFactor);

        // Update paddle dimensions in gameState
        gameState.paddle.normalWidth = PADDLE_WIDTH;
        if (gameState.paddle.wideUntil === 0) {
            gameState.paddle.width = PADDLE_WIDTH;
        } else {
            gameState.paddle.width = PADDLE_WIDTH * 1.5;
        }
    }

    function resetGame() {
        gameState.score = 0;
        gameState.lives = STARTING_LIVES;
        gameState.level = 1;
        gameState.gameOver = false;
        gameState.won = false;
        gameState.best = window.ArcadeCommon.highScore(HIGH_SCORE_KEY, 0).best;
        resetLevel();
    }

    function resetLevel() {
        // Clear transition state, extra balls, falling power-ups and timed effects
        gameState.transitionTimer = 0;
        gameState.balls = [];
        gameState.powerups = [];
        gameState.doublePointsUntil = 0;
        gameState.gameTime = 0;
        gameState.paddle.wideUntil = 0;
        gameState.paddle.width = PADDLE_WIDTH;

        // Reset paddle
        gameState.paddle.x = (CANVAS_WIDTH - PADDLE_WIDTH) / 2;
        gameState.paddle.y = CANVAS_HEIGHT - 40;
        gameState.paddle.dx = 0;

        // Reset ball
        gameState.ball.x = CANVAS_WIDTH / 2;
        gameState.ball.y = gameState.paddle.y - BALL_RADIUS - 5;
        gameState.ball.dx = 0;
        gameState.ball.dy = 0;
        gameState.ball.launched = false;

        // Create bricks
        createBricks();

        gameState.paused = false;
    }

    function createBricks() {
        gameState.bricks = [];
        const levelConfig = LEVELS[gameState.level - 1];
        const rows = levelConfig.rows;

        for (let row = 0; row < rows; row++) {
            for (let col = 0; col < BRICK_COLS; col++) {
                const brickInfo = BRICK_COLORS[row];
                gameState.bricks.push({
                    row: row,
                    col: col,
                    x: BRICK_OFFSET_LEFT + col * (BRICK_WIDTH + BRICK_PADDING),
                    y: BRICK_OFFSET_TOP + row * (BRICK_HEIGHT + BRICK_PADDING),
                    width: BRICK_WIDTH,
                    height: BRICK_HEIGHT,
                    color: brickInfo.color,
                    points: brickInfo.points,
                    visible: true,
                    powerup: null
                });
            }
        }

        // Add one random power-up brick per level
        if (gameState.bricks.length > 0) {
            const randomIndex = Math.floor(Math.random() * gameState.bricks.length);
            const randomPowerup = POWERUPS[Math.floor(Math.random() * POWERUPS.length)];
            gameState.bricks[randomIndex].powerup = randomPowerup;
            gameState.bricks[randomIndex].color = randomPowerup.color;
        }
    }

    // Keyboard (named handlers, added on launch and removed on exit)
    function handleKeyDown(e) {
        if (document.hidden) return;
        // Only swallow keys the game uses; never block space etc. elsewhere in the app
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) {
            e.preventDefault();
        }

        if (e.key === 'ArrowLeft') {
            gameState.keys.left = true;
            gameState.useMouseControl = false;
        }
        if (e.key === 'ArrowRight') {
            gameState.keys.right = true;
            gameState.useMouseControl = false;
        }
        if (e.key === ' ' && !e.repeat) {
            if (gameState.paused) resumeGame();
            else if (!gameState.ball.launched && !gameState.gameOver) launchBall();
        }
        if ((e.key === 'p' || e.key === 'P') && !e.repeat) {
            togglePause();
        }
    }

    function handleKeyUp(e) {
        if (e.key === 'ArrowLeft') gameState.keys.left = false;
        if (e.key === 'ArrowRight') gameState.keys.right = false;
    }

    function handleMouseMove(e) {
        const rect = gameState.canvas.getBoundingClientRect();
        gameState.mouseX = e.clientX - rect.left;
        gameState.useMouseControl = true;
    }

    function handleCanvasClick() {
        if (gameState.paused) {
            resumeGame();
        } else if (!gameState.ball.launched && !gameState.gameOver) {
            launchBall();
        }
    }

    // Setup mobile touch controls
    function setupMobileControls() {
        // Buttons are static HTML; bind once so handlers don't stack across launches
        if (mobileControlsBound) return;
        mobileControlsBound = true;

        const canvas = document.getElementById('breakoutCanvas');
        if (canvas) {
            canvas.addEventListener('mousemove', handleMouseMove);
            canvas.addEventListener('click', handleCanvasClick);
        }

        const btnLeft = document.getElementById('breakoutBtnLeft');
        const btnRight = document.getElementById('breakoutBtnRight');
        const btnLaunch = document.getElementById('breakoutBtnLaunch');

        if (btnLeft) {
            btnLeft.addEventListener('touchstart', (e) => {
                e.preventDefault();
                gameState.keys.left = true;
                gameState.useMouseControl = false;
            }, { passive: false });
            btnLeft.addEventListener('touchend', (e) => {
                e.preventDefault();
                gameState.keys.left = false;
            }, { passive: false });
            btnLeft.addEventListener('touchcancel', () => {
                gameState.keys.left = false;
            });
            btnLeft.addEventListener('mousedown', (e) => {
                e.preventDefault();
                gameState.keys.left = true;
                gameState.useMouseControl = false;
            });
            btnLeft.addEventListener('mouseup', () => {
                gameState.keys.left = false;
            });
            btnLeft.addEventListener('mouseleave', () => {
                gameState.keys.left = false;
            });
        }

        if (btnRight) {
            btnRight.addEventListener('touchstart', (e) => {
                e.preventDefault();
                gameState.keys.right = true;
                gameState.useMouseControl = false;
            }, { passive: false });
            btnRight.addEventListener('touchend', (e) => {
                e.preventDefault();
                gameState.keys.right = false;
            }, { passive: false });
            btnRight.addEventListener('touchcancel', () => {
                gameState.keys.right = false;
            });
            btnRight.addEventListener('mousedown', (e) => {
                e.preventDefault();
                gameState.keys.right = true;
                gameState.useMouseControl = false;
            });
            btnRight.addEventListener('mouseup', () => {
                gameState.keys.right = false;
            });
            btnRight.addEventListener('mouseleave', () => {
                gameState.keys.right = false;
            });
        }

        if (btnLaunch) {
            btnLaunch.addEventListener('touchstart', (e) => {
                e.preventDefault();
                handleCanvasClick();
            }, { passive: false });
            btnLaunch.addEventListener('click', (e) => {
                e.preventDefault();
                handleCanvasClick();
            });
        }
    }

    function launchBall() {
        if (gameState.transitionTimer > 0) return;
        const levelConfig = LEVELS[gameState.level - 1];
        const speed = levelConfig.ballSpeed;

        // Random angle between -60 and 60 degrees
        const angle = (Math.random() * 120 - 60) * Math.PI / 180;
        gameState.ball.dx = speed * Math.sin(angle);
        gameState.ball.dy = -speed * Math.cos(angle);
        gameState.ball.launched = true;
    }

    function togglePause() {
        if (gameState.paused) resumeGame();
        else if (!gameState.gameOver && gameState.ball.launched) pauseGame();
    }

    function pauseGame() {
        if (gameState.gameOver) return;
        gameState.paused = true;
        gameState.keys.left = false;
        gameState.keys.right = false;
    }

    function resumeGame() {
        gameState.paused = false;
    }

    function isHelpOpen() {
        const help = document.getElementById('breakoutHelpModal');
        return !!help && help.style.display === 'flex';
    }

    function updateGame() {
        if (gameState.gameOver || gameState.paused || isHelpOpen()) return;

        // Level transition: freeze play until the next level is laid out
        if (gameState.transitionTimer > 0) {
            gameState.transitionTimer--;
            if (gameState.transitionTimer === 0) {
                showMessage(`Level ${gameState.level}!`, 1500);
                resetLevel();
            }
            return;
        }

        gameState.gameTime += STEP;

        // Update paddle
        if (gameState.useMouseControl) {
            gameState.paddle.x = gameState.mouseX - gameState.paddle.width / 2;
        } else {
            if (gameState.keys.left) gameState.paddle.dx = -PADDLE_SPEED;
            else if (gameState.keys.right) gameState.paddle.dx = PADDLE_SPEED;
            else gameState.paddle.dx = 0;
            gameState.paddle.x += gameState.paddle.dx;
        }

        // Paddle boundaries
        if (gameState.paddle.x < 0) gameState.paddle.x = 0;
        if (gameState.paddle.x + gameState.paddle.width > CANVAS_WIDTH) {
            gameState.paddle.x = CANVAS_WIDTH - gameState.paddle.width;
        }

        // Ball follows paddle if not launched
        if (!gameState.ball.launched) {
            gameState.ball.x = gameState.paddle.x + gameState.paddle.width / 2;
            return;
        }

        // Sub-step movement - more steps at higher speeds to prevent tunneling
        const speed = Math.sqrt(gameState.ball.dx ** 2 + gameState.ball.dy ** 2);
        const steps = Math.max(5, Math.ceil(speed * 2)); // More sub-steps at higher speeds
        const stepDx = gameState.ball.dx / steps;
        const stepDy = gameState.ball.dy / steps;

        for (let i = 0; i < steps; i++) {
            gameState.ball.x += stepDx;
            gameState.ball.y += stepDy;

            // Check for brick collision after each sub-step
            if (checkBrickCollision()) {
                break; // Stop moving if we hit a brick
            }
        }
        if (gameState.transitionTimer > 0) return; // last brick cleared

        // Wall collision (left and right)
        if (gameState.ball.x - BALL_RADIUS < 0 || gameState.ball.x + BALL_RADIUS > CANVAS_WIDTH) {
            gameState.ball.dx *= -1;
            // Keep ball in bounds
            if (gameState.ball.x - BALL_RADIUS < 0) gameState.ball.x = BALL_RADIUS;
            if (gameState.ball.x + BALL_RADIUS > CANVAS_WIDTH) gameState.ball.x = CANVAS_WIDTH - BALL_RADIUS;
        }

        // Wall collision (top)
        if (gameState.ball.y - BALL_RADIUS < 0) {
            gameState.ball.dy *= -1;
            gameState.ball.y = BALL_RADIUS;
        }

        // Paddle collision
        if (gameState.ball.y + BALL_RADIUS > gameState.paddle.y &&
            gameState.ball.y - BALL_RADIUS < gameState.paddle.y + gameState.paddle.height &&
            gameState.ball.x > gameState.paddle.x &&
            gameState.ball.x < gameState.paddle.x + gameState.paddle.width) {

            // Bounce ball
            gameState.ball.dy = -Math.abs(gameState.ball.dy);

            // Add english based on where ball hits paddle
            const hitPos = (gameState.ball.x - gameState.paddle.x) / gameState.paddle.width;
            const angle = (hitPos - 0.5) * 120; // -60 to 60 degrees
            const speed = Math.sqrt(gameState.ball.dx ** 2 + gameState.ball.dy ** 2);
            gameState.ball.dx = speed * Math.sin(angle * Math.PI / 180);

            // Ensure ball doesn't get stuck
            gameState.ball.y = gameState.paddle.y - BALL_RADIUS;
        }

        // Ball falls below paddle
        if (gameState.ball.y - BALL_RADIUS > CANVAS_HEIGHT) {
            if (gameState.balls.length > 0) {
                // Multi-ball active - just remove this ball, promote one from balls array
                gameState.ball = gameState.balls.pop();
            } else {
                // No extra balls - lose a life
                gameState.lives--;
                if (gameState.lives > 0) {
                    resetBall();
                } else {
                    gameOver();
                }
            }
        }

        // Update extra balls (multi-ball)
        for (let i = gameState.balls.length - 1; i >= 0; i--) {
            const ball = gameState.balls[i];

            // Sub-step movement - more steps at higher speeds
            const ballSpeed = Math.sqrt(ball.dx ** 2 + ball.dy ** 2);
            const steps = Math.max(5, Math.ceil(ballSpeed * 2));
            const stepDx = ball.dx / steps;
            const stepDy = ball.dy / steps;

            for (let j = 0; j < steps; j++) {
                ball.x += stepDx;
                ball.y += stepDy;

                if (checkBrickCollisionForBall(ball)) {
                    break;
                }
            }
            if (gameState.transitionTimer > 0) return; // last brick cleared

            // Wall collision
            if (ball.x - BALL_RADIUS < 0 || ball.x + BALL_RADIUS > CANVAS_WIDTH) {
                ball.dx *= -1;
                if (ball.x - BALL_RADIUS < 0) ball.x = BALL_RADIUS;
                if (ball.x + BALL_RADIUS > CANVAS_WIDTH) ball.x = CANVAS_WIDTH - BALL_RADIUS;
            }
            if (ball.y - BALL_RADIUS < 0) {
                ball.dy *= -1;
                ball.y = BALL_RADIUS;
            }

            // Paddle collision
            if (ball.y + BALL_RADIUS > gameState.paddle.y &&
                ball.y - BALL_RADIUS < gameState.paddle.y + gameState.paddle.height &&
                ball.x > gameState.paddle.x &&
                ball.x < gameState.paddle.x + gameState.paddle.width) {

                ball.dy = -Math.abs(ball.dy);
                const hitPos = (ball.x - gameState.paddle.x) / gameState.paddle.width;
                const angle = (hitPos - 0.5) * 120;
                const speed = Math.sqrt(ball.dx ** 2 + ball.dy ** 2);
                ball.dx = speed * Math.sin(angle * Math.PI / 180);
                ball.y = gameState.paddle.y - BALL_RADIUS;
            }

            // Remove ball if it falls below paddle
            if (ball.y - BALL_RADIUS > CANVAS_HEIGHT) {
                gameState.balls.splice(i, 1);
            }
        }

        // Update falling power-ups
        const powerupFallSpeed = Math.max(2, 2 * scaleFactor);
        const powerupSizeCheck = Math.max(16, Math.round(20 * scaleFactor));
        for (let i = gameState.powerups.length - 1; i >= 0; i--) {
            const powerup = gameState.powerups[i];
            powerup.y += powerupFallSpeed; // Fall speed

            // Check if paddle caught it
            if (powerup.y + powerupSizeCheck / 2 > gameState.paddle.y &&
                powerup.y < gameState.paddle.y + gameState.paddle.height &&
                powerup.x + powerupSizeCheck > gameState.paddle.x &&
                powerup.x < gameState.paddle.x + gameState.paddle.width) {

                applyPowerup(powerup.type);
                gameState.powerups.splice(i, 1);
            }
            // Remove if fell off screen
            else if (powerup.y > CANVAS_HEIGHT) {
                gameState.powerups.splice(i, 1);
            }
        }

        // Update timed power-ups (game time, so they don't expire while paused)
        const now = gameState.gameTime;
        if (gameState.doublePointsUntil > 0 && now > gameState.doublePointsUntil) {
            gameState.doublePointsUntil = 0;
        }
        if (gameState.paddle.wideUntil > 0 && now > gameState.paddle.wideUntil) {
            gameState.paddle.wideUntil = 0;
            gameState.paddle.width = gameState.paddle.normalWidth;
        }

        updateDisplay();
    }

    // Check for brick collision and handle it - returns true if brick was hit
    function checkBrickCollision() {
        return checkBrickCollisionForBall(gameState.ball);
    }

    // Check brick collision for any ball object
    function checkBrickCollisionForBall(ball) {
        // First pass - find if we're colliding with ANY brick
        let hitBrick = null;

        for (let brick of gameState.bricks) {
            if (!brick.visible) continue;

            // Check if ball overlaps this brick
            if (ball.x + BALL_RADIUS > brick.x &&
                ball.x - BALL_RADIUS < brick.x + brick.width &&
                ball.y + BALL_RADIUS > brick.y &&
                ball.y - BALL_RADIUS < brick.y + brick.height) {

                hitBrick = brick;
                break; // Found ONE brick, stop looking
            }
        }

        // If we hit a brick, handle ONLY that one brick
        if (hitBrick) {
            // Destroy the brick
            hitBrick.visible = false;

            // Apply score multiplier if double points active
            const points = gameState.doublePointsUntil > 0 ? hitBrick.points * 2 : hitBrick.points;
            gameState.score += points;

            // Drop power-up if this brick had one
            if (hitBrick.powerup) {
                const powerupSpawnSize = Math.max(16, Math.round(20 * scaleFactor));
                gameState.powerups.push({
                    x: hitBrick.x + hitBrick.width / 2 - powerupSpawnSize / 2,
                    y: hitBrick.y,
                    type: hitBrick.powerup
                });
            }

            // Determine bounce direction
            const ballCenterX = ball.x;
            const ballCenterY = ball.y;
            const brickCenterX = hitBrick.x + hitBrick.width / 2;
            const brickCenterY = hitBrick.y + hitBrick.height / 2;

            const diffX = Math.abs(ballCenterX - brickCenterX);
            const diffY = Math.abs(ballCenterY - brickCenterY);

            if (diffX > diffY) {
                // Hit from side
                ball.dx *= -1;
                // Push ball completely outside the brick
                if (ballCenterX < brickCenterX) {
                    ball.x = hitBrick.x - BALL_RADIUS - 2;
                } else {
                    ball.x = hitBrick.x + hitBrick.width + BALL_RADIUS + 2;
                }
            } else {
                // Hit from top/bottom
                ball.dy *= -1;
                // Push ball completely outside the brick
                if (ballCenterY < brickCenterY) {
                    ball.y = hitBrick.y - BALL_RADIUS - 2;
                } else {
                    ball.y = hitBrick.y + hitBrick.height + BALL_RADIUS + 2;
                }
            }

            // Check if level complete
            if (gameState.bricks.every(b => !b.visible)) {
                levelComplete();
            }

            return true; // Brick was hit, stop all movement this frame
        }

        return false; // No brick hit
    }

    // Apply power-up effect
    function applyPowerup(powerup) {
        showMessage(powerup.text, 2000);

        if (powerup.name === 'multiball') {
            // Spawn a second ball
            const levelConfig = LEVELS[gameState.level - 1];
            const speed = levelConfig.ballSpeed;
            const angle = (Math.random() * 120 - 60) * Math.PI / 180;

            gameState.balls.push({
                x: gameState.ball.x,
                y: gameState.ball.y,
                dx: speed * Math.sin(angle),
                dy: -speed * Math.cos(angle),
                radius: BALL_RADIUS
            });
        } else if (powerup.name === 'doublepoints') {
            gameState.doublePointsUntil = gameState.gameTime + 10; // 10 seconds
        } else if (powerup.name === 'widepaddle') {
            gameState.paddle.width = PADDLE_WIDTH * 1.5;
            gameState.paddle.wideUntil = gameState.gameTime + 10; // 10 seconds
        } else if (powerup.name === 'extralife') {
            gameState.lives++;
        }
    }

    function resetBall() {
        gameState.ball.x = CANVAS_WIDTH / 2;
        gameState.ball.y = gameState.paddle.y - BALL_RADIUS - 5;
        gameState.ball.dx = 0;
        gameState.ball.dy = 0;
        gameState.ball.launched = false;
        gameState.balls = []; // Clear multi-balls
        gameState.powerups = []; // Clear falling powerups
    }

    function levelComplete() {
        if (gameState.level < LEVELS.length) {
            gameState.level++;
            // 0.5s freeze (in game steps, so pause/exit/restart can't fire it late)
            gameState.transitionTimer = 30;
            gameState.balls = [];
            gameState.powerups = [];
        } else {
            winGame();
        }
    }

    function recordHighScore() {
        const hs = window.ArcadeCommon.highScore(HIGH_SCORE_KEY, gameState.score);
        gameState.best = hs.best;
        const msg = document.getElementById('breakoutGameOverMessage');
        if (msg) msg.textContent += hs.isNew ? ' 🏆 New high score!' : ' Best: ' + hs.best;
    }

    function gameOver() {
        gameState.gameOver = true;
        gameState.won = false;
        const screen = document.getElementById('breakoutGameOverScreen');
        screen.style.display = 'flex';
        document.getElementById('breakoutFinalScore').textContent = gameState.score;
        document.getElementById('breakoutGameOverTitle').textContent = 'GAME OVER';
        document.getElementById('breakoutGameOverTitle').style.color = '#f87171';
        document.getElementById('breakoutGameOverMessage').textContent = 'Better luck next time!';
        recordHighScore();
    }

    function winGame() {
        gameState.gameOver = true;
        gameState.won = true;
        const screen = document.getElementById('breakoutGameOverScreen');
        screen.style.display = 'flex';
        document.getElementById('breakoutFinalScore').textContent = gameState.score;
        document.getElementById('breakoutGameOverTitle').textContent = 'YOU WIN!';
        document.getElementById('breakoutGameOverTitle').style.color = '#4ade80';
        document.getElementById('breakoutGameOverMessage').textContent = 'Congratulations! You beat all levels!';
        recordHighScore();
    }

    function showMessage(text, duration) {
        const msgEl = document.getElementById('breakoutMessage');
        if (msgEl) {
            msgEl.textContent = text;
            msgEl.style.display = 'block';
            if (messageTimer) clearTimeout(messageTimer);
            messageTimer = setTimeout(() => {
                messageTimer = null;
                msgEl.style.display = 'none';
            }, duration);
        }
    }

    function renderGame() {
        const ctx = gameState.ctx;

        // Clear canvas with dark background
        ctx.fillStyle = '#0a0a15';
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        // Draw bricks with glow effects
        for (let brick of gameState.bricks) {
            if (!brick.visible) continue;

            // Get the glow color from BRICK_COLORS based on brick color
            const brickInfo = BRICK_COLORS.find(b => b.color === brick.color);
            const glowColor = brickInfo ? brickInfo.glow : 'rgba(255,255,255,0.3)';

            // Draw glow
            ctx.shadowColor = glowColor;
            ctx.shadowBlur = 10;
            ctx.fillStyle = brick.color;
            ctx.fillRect(brick.x, brick.y, brick.width, brick.height);

            // Add highlight
            ctx.shadowBlur = 0;
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
            ctx.lineWidth = 1;
            ctx.strokeRect(brick.x, brick.y, brick.width, brick.height);

            // Draw power-up emoji if this brick has one
            if (brick.powerup) {
                const emojiFontSize = Math.max(10, BRICK_HEIGHT - 4);
                ctx.font = `${emojiFontSize}px Arial`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = '#fff';
                ctx.fillText(brick.powerup.emoji, brick.x + brick.width / 2, brick.y + brick.height / 2);
            }
        }

        // Reset shadow
        ctx.shadowBlur = 0;

        // Draw falling power-ups with glow
        const powerupSize = Math.max(16, Math.round(20 * scaleFactor));
        for (let powerup of gameState.powerups) {
            ctx.shadowColor = powerup.type.color;
            ctx.shadowBlur = 15;
            ctx.fillStyle = powerup.type.color;
            ctx.fillRect(powerup.x, powerup.y, powerupSize, powerupSize);
            ctx.shadowBlur = 0;
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
            ctx.lineWidth = 2;
            ctx.strokeRect(powerup.x, powerup.y, powerupSize, powerupSize);
            ctx.font = `${powerupSize * 0.7}px Arial`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#fff';
            ctx.fillText(powerup.type.emoji, powerup.x + powerupSize / 2, powerup.y + powerupSize / 2);
        }

        // Draw paddle with neon glow
        ctx.shadowColor = 'rgba(59, 130, 246, 0.8)';
        ctx.shadowBlur = 15;
        ctx.fillStyle = '#3b82f6';
        ctx.beginPath();
        ctx.roundRect(gameState.paddle.x, gameState.paddle.y, gameState.paddle.width, PADDLE_HEIGHT, 4);
        ctx.fill();
        ctx.shadowBlur = 0;

        // Draw main ball with glow
        ctx.shadowColor = 'rgba(255, 255, 255, 0.8)';
        ctx.shadowBlur = 15;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(gameState.ball.x, gameState.ball.y, BALL_RADIUS, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        // Draw extra balls (multi-ball) with glow
        for (let ball of gameState.balls) {
            ctx.shadowColor = 'rgba(168, 85, 247, 0.8)';
            ctx.shadowBlur = 15;
            ctx.fillStyle = '#a855f7';
            ctx.beginPath();
            ctx.arc(ball.x, ball.y, BALL_RADIUS, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;
        }

        // Draw launch hint
        if (!gameState.ball.launched && !gameState.gameOver && gameState.transitionTimer === 0) {
            ctx.fillStyle = 'rgba(243, 156, 18, 0.9)';
            const launchFontSize = Math.max(14, Math.min(22, CANVAS_WIDTH / 20));
            ctx.font = `bold ${launchFontSize}px Arial`;
            ctx.textAlign = 'center';
            ctx.shadowColor = 'rgba(243, 156, 18, 0.6)';
            ctx.shadowBlur = 10;
            ctx.fillText('Tap LAUNCH or press SPACE', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2);
            ctx.shadowBlur = 0;
        }

        // Draw pause message
        if (gameState.paused) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
            ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
            const pauseFontSize = Math.max(24, Math.min(48, CANVAS_WIDTH / 10));
            ctx.fillStyle = '#f39c12';
            ctx.shadowColor = 'rgba(243, 156, 18, 0.8)';
            ctx.shadowBlur = 20;
            ctx.font = `bold ${pauseFontSize}px Arial`;
            ctx.textAlign = 'center';
            ctx.fillText('PAUSED', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2);
            ctx.shadowBlur = 0;
            ctx.fillStyle = '#9ca3af';
            ctx.font = `${pauseFontSize * 0.4}px Arial`;
            ctx.fillText('Tap to resume', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + pauseFontSize * 0.7);
        }
    }

    function updateDisplay() {
        document.getElementById('breakoutScore').textContent = gameState.score;
        document.getElementById('breakoutLives').textContent = gameState.lives;
        document.getElementById('breakoutLevel').textContent = gameState.level;
    }

    // Export functions to window
    window.launchBreakout = function() {
        if (typeof hideAllMenus === 'function') hideAllMenus();
        const gameEl = document.getElementById('breakoutGame');
        gameEl.style.display = 'flex';

        document.removeEventListener('keydown', handleKeyDown);
        document.removeEventListener('keyup', handleKeyUp);
        document.addEventListener('keydown', handleKeyDown);
        document.addEventListener('keyup', handleKeyUp);
        window.addEventListener('resize', onResize);
        window.addEventListener('orientationchange', onResize);
        if (unregisterHidden) unregisterHidden();
        unregisterHidden = window.ArcadeCommon.onHidden(pauseGame);

        // Use double requestAnimationFrame to ensure DOM layout is fully computed
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                initGame();
                setupMobileControls();
            });
        });
    };

    window.exitBreakout = function() {
        stopLoop();
        gameState.transitionTimer = 0;
        gameState.keys.left = false;
        gameState.keys.right = false;
        document.removeEventListener('keydown', handleKeyDown);
        document.removeEventListener('keyup', handleKeyUp);
        window.removeEventListener('resize', onResize);
        window.removeEventListener('orientationchange', onResize);
        if (unregisterHidden) {
            unregisterHidden();
            unregisterHidden = null;
        }
        if (messageTimer) {
            clearTimeout(messageTimer);
            messageTimer = null;
        }
        const msgEl = document.getElementById('breakoutMessage');
        if (msgEl) msgEl.style.display = 'none';
        const help = document.getElementById('breakoutHelpModal');
        if (help) help.style.display = 'none';
        document.getElementById('breakoutGame').style.display = 'none';
        document.getElementById('breakoutGameOverScreen').style.display = 'none';
        document.getElementById('arcadeMenu').style.display = 'block';
    };

    window.breakoutRestart = function() {
        document.getElementById('breakoutGameOverScreen').style.display = 'none';
        // Re-init to recalculate sizes
        resizeCanvas();
        resetGame();
    };

    window.breakoutPause = function() {
        togglePause();
    };

})();
