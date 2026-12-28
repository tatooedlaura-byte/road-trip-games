// Joust Game - With Sprite Support
(function() {
    'use strict';

    const CANVAS_WIDTH = 800;
    const CANVAS_HEIGHT = 600;
    const GRAVITY = 0.5;
    const FLAP_POWER = -6; // Moderate flap power for responsive feel
    const MOVE_SPEED = 4;
    const FLAP_COOLDOWN = 3; // Short cooldown for responsive flapping

    // Sprite assets
    const assets = {
        pterrors: null,
        loaded: false
    };

    // Set to true to use original triangle shapes instead of sprites
    const USE_FALLBACK_GRAPHICS = true;

    // Sprite config for enemy-sprites.png pterrors
    // Each pterror has 2 animation frames, roughly 38x26 pixels each
    const SPRITE_CONFIG = {
        frameWidth: 38,
        frameHeight: 26,
        // Pterror colors with their positions (2 frames each)
        colors: {
            yellow: { frames: [{ x: 160, y: 184 }, { x: 198, y: 184 }] },  // Player
            red:    { frames: [{ x: 0, y: 184 }, { x: 38, y: 184 }] },     // Bounder
            blue:   { frames: [{ x: 0, y: 136 }, { x: 38, y: 136 }] },     // Hunter
            purple: { frames: [{ x: 80, y: 184 }, { x: 118, y: 184 }] },   // Shadow
            green:  { frames: [{ x: 80, y: 136 }, { x: 118, y: 136 }] }    // Pterodactyl
        }
    };

    let gameState = {
        player: null,
        enemies: [],
        eggs: [],
        platforms: [],
        pterodactyl: null,
        score: 0,
        wave: 1,
        lives: 3,
        gameOver: false,
        gameStarted: false,
        keys: {},
        canvas: null,
        ctx: null,
        animationId: null,
        waveTimer: 0, // Timer for pterodactyl spawn
        flapHeld: false, // Track if flap button is held
        animFrame: 0 // Global animation frame counter
    };

    // Load sprite assets
    function loadAssets(callback) {
        assets.pterrors = new Image();
        assets.pterrors.onload = () => {
            assets.loaded = true;
            console.log('Pterror sprites loaded successfully');
            callback();
        };
        assets.pterrors.onerror = (e) => {
            console.warn('Failed to load pterror sprites:', e);
            assets.loaded = false;
            callback();
        };
        assets.pterrors.src = 'assets/joust/enemy-sprites.png';
    }

    // Platform layouts for different waves
    const WAVE_PLATFORMS = {
        1: [
            { y: 520, width: 800, x: 0 },    // Full width bottom platform
            { y: 380, width: 250, x: 50 },   // Left platform
            { y: 380, width: 250, x: 500 },  // Right platform
            { y: 240, width: 200, x: 300 }   // Upper center platform
        ],
        2: [
            { y: 520, width: 600, x: 100 },  // Shorter bottom platform
            { y: 350, width: 200, x: 50 },   // Left middle
            { y: 350, width: 200, x: 550 }   // Right middle
        ],
        3: [
            { y: 520, width: 400, x: 200 },  // Even shorter bottom
            { y: 400, width: 250, x: 50 },   // Left lower
            { y: 400, width: 250, x: 500 },  // Right lower
            { y: 250, width: 300, x: 250 }   // Upper center
        ],
        4: [
            { y: 450, width: 400, x: 200 },  // Center platform
            { y: 350, width: 200, x: 50 },   // Left middle
            { y: 350, width: 200, x: 550 },  // Right middle
            { y: 250, width: 250, x: 275 },  // Upper center
            { y: 150, width: 150, x: 100 },  // Top left
            { y: 150, width: 150, x: 550 }   // Top right
        ]
    };

    class Player {
        constructor() {
            this.x = CANVAS_WIDTH / 2;
            this.y = 300;
            this.width = 40;
            this.height = 40;
            this.velocityY = 0;
            this.velocityX = 0;
            this.direction = 1; // 1 for right, -1 for left
            this.invincible = false;
            this.invincibleTimer = 0;
            this.flapCooldown = 0; // Cooldown timer for continuous flapping
        }

        flap() {
            if (this.flapCooldown <= 0) {
                this.velocityY += FLAP_POWER;
                this.flapCooldown = FLAP_COOLDOWN;
            }
        }

        update() {
            // Update flap cooldown
            if (this.flapCooldown > 0) {
                this.flapCooldown--;
            }

            // Update invincibility timer
            if (this.invincible) {
                this.invincibleTimer--;
                if (this.invincibleTimer <= 0) {
                    this.invincible = false;
                }
            }

            // Apply friction to horizontal movement (momentum decay)
            this.velocityX *= 0.92;

            // Apply gravity
            this.velocityY += GRAVITY;

            // Update position
            this.y += this.velocityY;
            this.x += this.velocityX;

            // Wrap around screen horizontally
            if (this.x < -this.width) this.x = CANVAS_WIDTH;
            if (this.x > CANVAS_WIDTH) this.x = -this.width;

            // Check platform collisions
            let onPlatform = false;
            gameState.platforms.forEach(platform => {
                // Check if player overlaps with platform horizontally
                if (this.x + this.width > platform.x && this.x < platform.x + platform.width) {

                    // Landing on top of platform (falling down)
                    if (this.velocityY > 0 &&
                        this.y + this.height >= platform.y &&
                        this.y + this.height <= platform.y + 15) {
                        this.y = platform.y - this.height;
                        this.velocityY = 0;
                        onPlatform = true;
                    }

                    // Hitting platform from below (flying up)
                    else if (this.velocityY < 0 &&
                        this.y <= platform.y + 15 &&
                        this.y >= platform.y) {
                        this.y = platform.y + 15;
                        this.velocityY = 0;
                    }
                }
            });

            // Lava boundary - lose a life if player touches lava (unless invincible)
            if (!this.invincible && this.y + this.height > CANVAS_HEIGHT - 50) {
                this.loseLife();
            }

            // Top boundary
            if (this.y < 0) {
                this.y = 0;
                this.velocityY = 0;
            }
        }

        loseLife() {
            gameState.lives--;
            if (gameState.lives <= 0) {
                gameState.gameOver = true;
                gameState.gameStarted = false;
            } else {
                // Respawn player at center of a middle platform with invincibility
                // Pick a safe platform (prefer upper-middle platforms, not bottom)
                let spawnPlatform = gameState.platforms[1]; // Usually a middle platform
                if (!spawnPlatform) {
                    spawnPlatform = gameState.platforms[0]; // Fallback to first platform
                }

                this.x = spawnPlatform.x + (spawnPlatform.width / 2) - (this.width / 2);
                this.y = spawnPlatform.y - this.height;
                this.velocityY = 0;
                this.velocityX = 0;
                this.invincible = true;
                this.invincibleTimer = 120; // 2 seconds at 60fps
            }
        }

        draw(ctx) {
            // Blink when invincible (draw every other 10 frames)
            if (this.invincible && Math.floor(this.invincibleTimer / 10) % 2 === 0) {
                return; // Don't draw (blink effect)
            }

            ctx.save();
            ctx.translate(this.x + this.width / 2, this.y + this.height / 2);

            // Try to draw sprite (unless fallback is forced)
            if (!USE_FALLBACK_GRAPHICS && assets.loaded && assets.pterrors) {
                const color = SPRITE_CONFIG.colors.yellow;
                const frameIndex = Math.floor(gameState.animFrame / 8) % color.frames.length;
                const frame = color.frames[frameIndex];

                // Flip horizontally if facing left
                if (this.direction === -1) {
                    ctx.scale(-1, 1);
                }

                // Draw yellow pterror sprite
                ctx.drawImage(
                    assets.pterrors,
                    frame.x, frame.y, SPRITE_CONFIG.frameWidth, SPRITE_CONFIG.frameHeight,
                    -this.width / 2, -this.height / 2, this.width, this.height
                );
            } else {
                // Fallback: Draw simple directional sprite (larger)
                ctx.fillStyle = '#FFD700'; // Gold color for player

                if (this.direction === 1) {
                    // Facing right - draw triangle pointing right
                    ctx.beginPath();
                    ctx.moveTo(-22, -18);  // Top left
                    ctx.lineTo(-22, 18);   // Bottom left
                    ctx.lineTo(22, 0);     // Right point
                    ctx.closePath();
                    ctx.fill();

                    // Add eye
                    ctx.fillStyle = '#000';
                    ctx.beginPath();
                    ctx.arc(8, -4, 3, 0, Math.PI * 2);
                    ctx.fill();
                } else {
                    // Facing left - draw triangle pointing left
                    ctx.beginPath();
                    ctx.moveTo(22, -18);   // Top right
                    ctx.lineTo(22, 18);    // Bottom right
                    ctx.lineTo(-22, 0);    // Left point
                    ctx.closePath();
                    ctx.fillStyle = '#FFD700';
                    ctx.fill();

                    // Add eye
                    ctx.fillStyle = '#000';
                    ctx.beginPath();
                    ctx.arc(-8, -4, 3, 0, Math.PI * 2);
                    ctx.fill();
                }
            }

            ctx.restore();
        }
    }

    class Enemy {
        constructor(wave, x = null, y = null, type = null) {
            this.x = x !== null ? x : (Math.random() < 0.5 ? 0 : CANVAS_WIDTH);
            this.y = y !== null ? y : (Math.random() * 300 + 100);
            this.width = 40;
            this.height = 40;
            this.velocityY = 0;

            // Determine enemy type based on wave if not specified
            if (type === null) {
                if (wave >= 5 && Math.random() < 0.15) {
                    this.type = 'shadow'; // Rare, tough enemy
                } else if (wave >= 3 && Math.random() < 0.3) {
                    this.type = 'hunter'; // Aggressive enemy
                } else {
                    this.type = 'bounder'; // Basic enemy
                }
            } else {
                this.type = type;
            }

            // Set properties based on type
            switch(this.type) {
                case 'shadow':
                    this.color = '#800080'; // Purple
                    this.speed = 3 + wave * 0.4;
                    this.flapInterval = 15 + Math.random() * 15; // Faster flapping
                    this.pointValue = 300;
                    break;
                case 'hunter':
                    this.color = '#0000FF'; // Blue
                    this.speed = 2.5 + wave * 0.35;
                    this.flapInterval = 18 + Math.random() * 20;
                    this.pointValue = 200;
                    break;
                case 'bounder':
                default:
                    this.color = '#FF4444'; // Red
                    this.speed = 2 + wave * 0.3;
                    this.flapInterval = 20 + Math.random() * 25;
                    this.pointValue = 100;
                    break;
            }

            this.velocityX = (Math.random() < 0.5 ? -1 : 1) * this.speed;
            this.direction = this.velocityX > 0 ? 1 : -1;
            this.flapTimer = Math.random() * 20; // Random start time for varied flapping
            this.targetHeight = 150 + Math.random() * 300; // Target height to patrol around
            this.targetChangeTimer = Math.random() * 180; // Change target every 3 seconds
        }

        update() {
            // Hunter AI: Chase player more aggressively
            if (this.type === 'hunter' && gameState.player) {
                const player = gameState.player;

                // Try to get above player
                this.targetHeight = player.y - 30;

                // Move toward player horizontally
                if (Math.abs(player.x - this.x) > 50) {
                    const directionToPlayer = player.x > this.x ? 1 : -1;
                    this.velocityX = directionToPlayer * this.speed;
                    this.direction = directionToPlayer;
                }

                this.targetChangeTimer = 60; // Don't change target while chasing
            } else {
                // Change target height periodically (Bounder/Shadow behavior)
                this.targetChangeTimer--;
                if (this.targetChangeTimer <= 0) {
                    this.targetHeight = 150 + Math.random() * 300;
                    this.targetChangeTimer = 120 + Math.random() * 120; // 2-4 seconds
                }
            }

            // AI flapping - patrol around target height
            this.flapTimer++;

            // Determine if should flap based on target height
            const aboveTarget = this.y < this.targetHeight - 50;
            const belowTarget = this.y > this.targetHeight + 50;
            const tooLow = this.y > CANVAS_HEIGHT - 200;

            // Flap when below target or too low, but not when above target
            const shouldFlap = (belowTarget || tooLow) && !aboveTarget;
            const flapThreshold = shouldFlap ? this.flapInterval * 0.7 : this.flapInterval * 1.5;

            if (this.flapTimer >= flapThreshold && shouldFlap) {
                this.velocityY = FLAP_POWER * (0.6 + Math.random() * 0.3);
                this.flapTimer = 0;
            }

            // Apply gravity
            this.velocityY += GRAVITY;

            // Update position
            this.y += this.velocityY;
            this.x += this.velocityX;

            // Wrap around screen horizontally
            if (this.x < -this.width) {
                this.x = CANVAS_WIDTH;
            }
            if (this.x > CANVAS_WIDTH) {
                this.x = -this.width;
            }

            // Check platform collisions
            gameState.platforms.forEach(platform => {
                // Check if enemy overlaps with platform horizontally
                if (this.x + this.width > platform.x && this.x < platform.x + platform.width) {

                    // Landing on top of platform (falling down)
                    if (this.velocityY > 0 &&
                        this.y + this.height >= platform.y &&
                        this.y + this.height <= platform.y + 15) {
                        this.y = platform.y - this.height;
                        this.velocityY = 0;
                    }

                    // Hitting platform from below (flying up)
                    else if (this.velocityY < 0 &&
                        this.y <= platform.y + 15 &&
                        this.y >= platform.y) {
                        this.y = platform.y + 15;
                        this.velocityY = 0;
                    }
                }
            });

            // Don't let enemies fall into lava - they fly back up very aggressively
            if (this.y + this.height > CANVAS_HEIGHT - 50) {
                this.y = CANVAS_HEIGHT - 50 - this.height;
                this.velocityY = FLAP_POWER * 1.2; // Very strong upward boost
                this.flapTimer = 0; // Reset flap timer to flap again immediately
                this.flapInterval = 15; // Quick successive flaps to get away from lava
            }

            // Top boundary
            if (this.y < 0) {
                this.y = 0;
                this.velocityY = 0;
            }

            // Update direction based on velocity
            if (this.velocityX !== 0) {
                this.direction = this.velocityX > 0 ? 1 : -1;
            }
        }

        draw(ctx) {
            ctx.save();
            ctx.translate(this.x + this.width / 2, this.y + this.height / 2);

            // Try to draw sprite (unless fallback is forced)
            if (!USE_FALLBACK_GRAPHICS && assets.loaded && assets.pterrors) {
                // Get the right colored pterror based on enemy type
                let color;
                switch(this.type) {
                    case 'shadow': color = SPRITE_CONFIG.colors.purple; break;
                    case 'hunter': color = SPRITE_CONFIG.colors.blue; break;
                    case 'bounder':
                    default: color = SPRITE_CONFIG.colors.red; break;
                }

                const frameIndex = Math.floor(gameState.animFrame / 8) % color.frames.length;
                const frame = color.frames[frameIndex];

                // Flip horizontally if facing left
                if (this.direction === -1) {
                    ctx.scale(-1, 1);
                }

                // Draw colored pterror sprite
                ctx.drawImage(
                    assets.pterrors,
                    frame.x, frame.y, SPRITE_CONFIG.frameWidth, SPRITE_CONFIG.frameHeight,
                    -this.width / 2, -this.height / 2, this.width, this.height
                );
            } else {
                // Fallback: Draw triangle enemy with type-specific color
                ctx.fillStyle = this.color;

                if (this.direction === 1) {
                    // Facing right - draw triangle pointing right
                    ctx.beginPath();
                    ctx.moveTo(-22, -18);  // Top left
                    ctx.lineTo(-22, 18);   // Bottom left
                    ctx.lineTo(22, 0);     // Right point
                    ctx.closePath();
                    ctx.fill();

                    // Add eye
                    ctx.fillStyle = '#000';
                    ctx.beginPath();
                    ctx.arc(8, -4, 3, 0, Math.PI * 2);
                    ctx.fill();
                } else {
                    // Facing left - draw triangle pointing left
                    ctx.beginPath();
                    ctx.moveTo(22, -18);   // Top right
                    ctx.lineTo(22, 18);    // Bottom right
                    ctx.lineTo(-22, 0);    // Left point
                    ctx.closePath();
                    ctx.fill();

                    // Add eye
                    ctx.fillStyle = '#000';
                    ctx.beginPath();
                    ctx.arc(-8, -4, 3, 0, Math.PI * 2);
                    ctx.fill();
                }
            }

            ctx.restore();
        }
    }

    class Pterodactyl {
        constructor() {
            this.x = Math.random() < 0.5 ? -50 : CANVAS_WIDTH + 50;
            this.y = 100 + Math.random() * 200; // Random height in upper half
            this.width = 60;
            this.height = 50;
            this.velocityX = this.x < 0 ? 5 : -5; // Move across screen
            this.direction = this.velocityX > 0 ? 1 : -1;
        }

        update() {
            this.x += this.velocityX;

            // Remove pterodactyl when it flies off screen
            if ((this.velocityX > 0 && this.x > CANVAS_WIDTH + 100) ||
                (this.velocityX < 0 && this.x < -100)) {
                return 'remove';
            }

            return null;
        }

        draw(ctx) {
            ctx.save();
            ctx.translate(this.x + this.width / 2, this.y + this.height / 2);

            // Try to draw sprite for pterodactyl
            if (!USE_FALLBACK_GRAPHICS && assets.loaded && assets.pterrors) {
                const color = SPRITE_CONFIG.colors.green;
                const frameIndex = Math.floor(gameState.animFrame / 5) % color.frames.length; // Faster animation
                const frame = color.frames[frameIndex];

                // Flip horizontally if facing left
                if (this.direction === -1) {
                    ctx.scale(-1, 1);
                }

                // Draw green pterror sprite (larger for pterodactyl boss)
                ctx.drawImage(
                    assets.pterrors,
                    frame.x, frame.y, SPRITE_CONFIG.frameWidth, SPRITE_CONFIG.frameHeight,
                    -this.width / 2, -this.height / 2, this.width, this.height
                );
            } else {
                // Fallback: Draw pterodactyl (menacing gray/black flying dinosaur)
                ctx.fillStyle = '#4a4a4a';

                if (this.direction === 1) {
                    // Facing right - larger, more menacing shape
                    ctx.beginPath();
                    ctx.moveTo(-30, 0);    // Body left
                    ctx.lineTo(-25, -20);  // Wing up
                    ctx.lineTo(-10, -10);  // Wing middle
                    ctx.lineTo(30, -15);   // Wing tip
                    ctx.lineTo(35, 0);     // Head point
                    ctx.lineTo(30, 15);    // Wing tip down
                    ctx.lineTo(-10, 10);   // Wing middle down
                    ctx.lineTo(-25, 20);   // Wing down
                    ctx.closePath();
                    ctx.fill();

                    // Eye (red, menacing)
                    ctx.fillStyle = '#ff0000';
                    ctx.beginPath();
                    ctx.arc(25, -2, 4, 0, Math.PI * 2);
                    ctx.fill();
                } else {
                    // Facing left
                    ctx.beginPath();
                    ctx.moveTo(30, 0);     // Body right
                    ctx.lineTo(25, -20);   // Wing up
                    ctx.lineTo(10, -10);   // Wing middle
                    ctx.lineTo(-30, -15);  // Wing tip
                    ctx.lineTo(-35, 0);    // Head point
                    ctx.lineTo(-30, 15);   // Wing tip down
                    ctx.lineTo(10, 10);    // Wing middle down
                    ctx.lineTo(25, 20);    // Wing down
                    ctx.closePath();
                    ctx.fill();

                    // Eye (red, menacing)
                    ctx.fillStyle = '#ff0000';
                    ctx.beginPath();
                    ctx.arc(-25, -2, 4, 0, Math.PI * 2);
                    ctx.fill();
                }
            }

            ctx.restore();
        }
    }

    class Egg {
        constructor(x, y) {
            this.x = x;
            this.y = y;
            this.width = 30;
            this.height = 30;
            this.velocityY = 0;
            this.collected = false;
            this.hatchTimer = 300; // Hatches into enemy after 5 seconds
        }

        update() {
            this.velocityY += GRAVITY;
            this.y += this.velocityY;

            // Check platform collisions
            gameState.platforms.forEach(platform => {
                if (this.velocityY > 0 &&
                    this.y + this.height >= platform.y &&
                    this.y + this.height <= platform.y + 15 &&
                    this.x + this.width > platform.x &&
                    this.x < platform.x + platform.width) {
                    this.y = platform.y - this.height;
                    this.velocityY = 0;
                }
            });

            // Eggs land on top of lava
            if (this.y + this.height > CANVAS_HEIGHT - 50) {
                this.y = CANVAS_HEIGHT - 50 - this.height;
                this.velocityY = 0;
            }

            // Hatch timer
            this.hatchTimer--;
            if (this.hatchTimer <= 0) {
                return 'hatch';
            }

            return null;
        }

        draw(ctx) {
            ctx.font = '30px Arial';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('🥚', this.x + this.width / 2, this.y + this.height / 2);
        }
    }

    const HIGH_SCORE_KEY = 'joustHighScore';
    let loop = null;
    let unregisterHidden = null;
    let controlsBound = false;

    // Landscape phones: shrink the control buttons so the arena keeps some height
    if (!document.getElementById('joust-styles')) {
        const style = document.createElement('style');
        style.id = 'joust-styles';
        style.textContent = `
            @media (orientation: landscape) and (max-height: 500px) {
                #joustGame .joust-ctl-btn { padding: 0.6rem 1.1rem !important; font-size: 1.1rem !important; }
            }
        `;
        document.head.appendChild(style);
    }

    function initGame() {
        const canvas = gameState.canvas;
        const ctx = gameState.ctx;
        gameState = {
            player: new Player(),
            enemies: [],
            eggs: [],
            platforms: [],
            pterodactyl: null,
            score: 0,
            wave: 1,
            lives: 3,
            gameOver: false,
            gameStarted: false,
            paused: false,
            keys: {},
            canvas: canvas,
            ctx: ctx,
            waveTimer: 0,
            flapHeld: false,
            animFrame: 0,
            scoreRecorded: false,
            best: window.ArcadeCommon ? window.ArcadeCommon.highScore(HIGH_SCORE_KEY, 0).best : 0,
            newBest: false
        };

        loadPlatformsForWave(1);
        spawnWave();
    }

    function loadPlatformsForWave(wave) {
        gameState.platforms = [];
        // Platform layout for this wave (wave 4 layout for waves 5+)
        const platformData = WAVE_PLATFORMS[wave] || WAVE_PLATFORMS[4];
        platformData.forEach(data => {
            gameState.platforms.push({
                x: data.x || 0,
                y: data.y,
                width: data.width
            });
        });
    }

    function spawnWave() {
        const enemyCount = 2 + gameState.wave;

        // Reset wave timer and clear pterodactyl
        gameState.waveTimer = 0;
        gameState.pterodactyl = null;

        // Waves 1-2: Spawn enemies in horizontal line on bottom platform
        if (gameState.wave === 1 || gameState.wave === 2) {
            const bottomPlatform = gameState.platforms[0]; // Bottom platform is always first
            const spacing = bottomPlatform.width / (enemyCount + 1);
            for (let i = 0; i < enemyCount; i++) {
                const x = bottomPlatform.x + spacing * (i + 1);
                const y = bottomPlatform.y - 45;
                gameState.enemies.push(new Enemy(gameState.wave, x, y));
            }
        } else {
            for (let i = 0; i < enemyCount; i++) {
                gameState.enemies.push(new Enemy(gameState.wave));
            }
        }
    }

    function checkCollisions() {
        const player = gameState.player;

        // Pterodactyl kills on contact, but respawn invincibility protects the player
        // (otherwise it kills repeatedly at the respawn point)
        if (gameState.pterodactyl && !player.invincible) {
            const ptero = gameState.pterodactyl;
            if (player.x < ptero.x + ptero.width &&
                player.x + player.width > ptero.x &&
                player.y < ptero.y + ptero.height &&
                player.y + player.height > ptero.y) {
                player.loseLife();
                if (gameState.gameOver) return;
            }
        }

        // Enemy collisions (AABB)
        for (let i = gameState.enemies.length - 1; i >= 0; i--) {
            const enemy = gameState.enemies[i];

            if (player.x < enemy.x + enemy.width &&
                player.x + player.width > enemy.x &&
                player.y < enemy.y + enemy.height &&
                player.y + player.height > enemy.y) {

                if (player.y < enemy.y - 10) {
                    // Player wins - enemy becomes egg
                    gameState.eggs.push(new Egg(enemy.x, enemy.y));
                    gameState.enemies.splice(i, 1);
                    gameState.score += enemy.pointValue;
                    player.velocityY = FLAP_POWER * 0.7; // Bounce effect
                } else if (enemy.y < player.y - 10) {
                    // Enemy wins - lose a life (unless invincible)
                    if (!player.invincible) {
                        player.loseLife();
                        if (gameState.gameOver) return;
                    }
                }
            }
        }

        // Egg collisions
        for (let i = gameState.eggs.length - 1; i >= 0; i--) {
            const egg = gameState.eggs[i];
            if (player.x < egg.x + egg.width &&
                player.x + player.width > egg.x &&
                player.y < egg.y + egg.height &&
                player.y + player.height > egg.y) {
                egg.collected = true;
                gameState.eggs.splice(i, 1);
                gameState.score += 250;
            }
        }

        // Wave complete
        if (gameState.enemies.length === 0 && gameState.eggs.length === 0) {
            gameState.wave++;
            gameState.score += 500;
            loadPlatformsForWave(gameState.wave);
            spawnWave();
        }
    }

    function isHelpOpen() {
        const help = document.getElementById('joustHelpModal');
        return !!help && help.style.display === 'flex';
    }

    // One fixed 60Hz simulation step (all physics constants are per-step)
    function update() {
        if (!gameState.gameStarted || gameState.gameOver || gameState.paused || isHelpOpen()) return;

        gameState.animFrame++;

        // Horizontal momentum
        if (gameState.keys['ArrowLeft'] || gameState.keys['a']) {
            gameState.player.velocityX -= 0.5;
            if (gameState.player.velocityX < -MOVE_SPEED) gameState.player.velocityX = -MOVE_SPEED;
            gameState.player.direction = -1;
        }
        if (gameState.keys['ArrowRight'] || gameState.keys['d']) {
            gameState.player.velocityX += 0.5;
            if (gameState.player.velocityX > MOVE_SPEED) gameState.player.velocityX = MOVE_SPEED;
            gameState.player.direction = 1;
        }

        gameState.player.update();
        if (gameState.gameOver) { endGame(); return; }

        // Pterodactyl appears after 45s (2700 fixed steps)
        gameState.waveTimer++;
        if (gameState.waveTimer > 2700 && !gameState.pterodactyl) {
            gameState.pterodactyl = new Pterodactyl();
        }

        if (gameState.pterodactyl) {
            if (gameState.pterodactyl.update() === 'remove') {
                gameState.pterodactyl = null;
            }
        }

        gameState.enemies.forEach(enemy => enemy.update());

        for (let i = gameState.eggs.length - 1; i >= 0; i--) {
            if (gameState.eggs[i].update() === 'hatch') {
                const egg = gameState.eggs[i];
                const hatched = new Enemy(gameState.wave);
                hatched.x = egg.x;
                hatched.y = egg.y;
                gameState.enemies.push(hatched);
                gameState.eggs.splice(i, 1);
            }
        }

        checkCollisions();
        if (gameState.gameOver) endGame();
    }

    function endGame() {
        if (gameState.scoreRecorded) return;
        gameState.scoreRecorded = true;
        gameState.keys = {};
        const hs = window.ArcadeCommon
            ? window.ArcadeCommon.highScore(HIGH_SCORE_KEY, gameState.score)
            : { best: gameState.best, isNew: false };
        gameState.best = hs.best;
        gameState.newBest = hs.isNew;
    }

    function draw() {
        const ctx = gameState.ctx;
        const canvas = gameState.canvas;
        if (!ctx || !canvas || !gameState.player) return;

        // Map 800x600 logical coords onto the HiDPI backing store
        ctx.setTransform(canvas.width / CANVAS_WIDTH, 0, 0, canvas.height / CANVAS_HEIGHT, 0, 0);

        // Stone background
        ctx.fillStyle = '#2a2a2a';
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        ctx.fillStyle = 'rgba(40, 40, 40, 0.5)';
        for (let y = 0; y < CANVAS_HEIGHT; y += 40) {
            for (let x = 0; x < CANVAS_WIDTH; x += 40) {
                const offset = (y / 40) % 2 === 0 ? 20 : 0;
                ctx.fillRect(x + offset, y, 38, 38);
            }
        }

        ctx.strokeStyle = 'rgba(20, 20, 20, 0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let y = 0; y < CANVAS_HEIGHT; y += 40) {
            ctx.moveTo(0, y);
            ctx.lineTo(CANVAS_WIDTH, y);
        }
        for (let x = 0; x < CANVAS_WIDTH; x += 40) {
            ctx.moveTo(x, 0);
            ctx.lineTo(x, CANVAS_HEIGHT);
        }
        ctx.stroke();

        // Lava
        ctx.fillStyle = '#ff0000';
        ctx.fillRect(0, CANVAS_HEIGHT - 50, CANVAS_WIDTH, 50);

        // Lava bubbles (driven by game time so they freeze when paused)
        ctx.fillStyle = '#ff6600';
        for (let i = 0; i < 10; i++) {
            const x = (i * 80 + gameState.animFrame * 100 / 60) % CANVAS_WIDTH;
            ctx.fillRect(x, CANVAS_HEIGHT - 45, 20, 10);
        }

        // Platforms
        gameState.platforms.forEach(platform => {
            ctx.fillStyle = '#D2691E';
            ctx.fillRect(platform.x, platform.y, platform.width, 15);
            ctx.fillStyle = '#CD853F';
            for (let i = 0; i < platform.width; i += 20) {
                ctx.fillRect(platform.x + i, platform.y - 3, 10, 3);
            }
        });

        gameState.eggs.forEach(egg => egg.draw(ctx));
        gameState.enemies.forEach(enemy => enemy.draw(ctx));
        if (gameState.pterodactyl) gameState.pterodactyl.draw(ctx);
        gameState.player.draw(ctx);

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
        setText('joustScore', String(gameState.score));
        setText('joustLives', String(Math.max(0, gameState.lives)));
        setText('joustWave', String(gameState.wave));
        setText('joustBest', String(Math.max(gameState.best, gameState.score)));
    }

    let overlayKey = '';
    function updateOverlay() {
        const overlay = document.getElementById('joustOverlay');
        if (!overlay) return;
        let key, html;
        if (gameState.gameOver) {
            key = 'over';
            html = `<div style="font-size: 2rem; font-weight: bold; color: #f87171;">GAME OVER</div>
                <div style="font-size: 1.1rem; margin-top: 0.5rem;">Score: <b style="color:#4ade80;">${gameState.score}</b></div>
                <div style="font-size: 0.95rem; margin-top: 0.25rem; color: #fbbf24;">${gameState.newBest ? '🏆 New high score!' : 'Best: ' + gameState.best}</div>
                <button onclick="restartJoust()" style="margin-top: 1rem; padding: 0.7rem 1.4rem; font-size: 1rem; font-weight: bold; background: linear-gradient(145deg, #22c55e, #16a34a); color: white; border: none; border-radius: 8px; touch-action: manipulation;">Play Again</button>`;
        } else if (gameState.paused) {
            key = 'paused';
            html = `<div style="font-size: 2rem; font-weight: bold; color: #fbbf24;">PAUSED</div>
                <div style="font-size: 1rem; margin-top: 0.5rem; color: #e5e7eb;">Tap to resume</div>`;
        } else if (!gameState.gameStarted) {
            key = 'start';
            html = `<div style="font-size: 2.2rem; font-weight: bold; color: #FFD700;">JOUST</div>
                <div style="font-size: 1rem; margin-top: 0.5rem;">Tap FLAP (or SPACE) to start</div>
                <div style="font-size: 0.85rem; margin-top: 0.75rem; color: #d1d5db; line-height: 1.5;">◀ ▶ to move · defeat enemies from above<br>Avoid the lava and the pterodactyl!</div>`;
        } else {
            key = 'none';
            html = '';
        }
        if (key === overlayKey) return;
        overlayKey = key;
        overlay.innerHTML = html;
        overlay.style.display = key === 'none' ? 'none' : 'flex';
    }

    // ---- Sizing ----
    function resizeCanvas() {
        const wrapper = document.getElementById('joustCanvasWrapper');
        const canvas = gameState.canvas;
        if (!wrapper || !canvas || !window.ArcadeCommon) return;
        let w = wrapper.clientWidth;
        let h = wrapper.clientHeight;
        if (w === 0 || h === 0) {
            w = window.innerWidth;
            h = window.innerHeight - 180;
        }
        const scale = Math.max(0.1, Math.min(w / CANVAS_WIDTH, h / CANVAS_HEIGHT));
        gameState.ctx = window.ArcadeCommon.setupHiDPICanvas(canvas,
            Math.floor(CANVAS_WIDTH * scale), Math.floor(CANVAS_HEIGHT * scale));
        draw();
    }

    function onResize() {
        requestAnimationFrame(resizeCanvas);
    }

    // ---- Input ----
    function doFlap() {
        if (gameState.paused) { resumeGame(); return; }
        if (gameState.gameOver) return;
        if (!gameState.gameStarted) gameState.gameStarted = true;
        gameState.player.flap();
    }

    function handleKeyDown(e) {
        if (document.hidden) return;
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) e.preventDefault();
        if (e.repeat) return; // one flap per key press

        if (e.key === 'p' || e.key === 'P') {
            togglePause();
            return;
        }
        if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w') {
            doFlap();
            return;
        }
        if (!gameState.paused) gameState.keys[e.key] = true;
    }

    function handleKeyUp(e) {
        gameState.keys[e.key] = false;
    }

    function bindHoldButton(id, key) {
        const btn = document.getElementById(id);
        if (!btn) return;
        const down = (e) => { if (e) e.preventDefault(); if (!gameState.paused) gameState.keys[key] = true; };
        const up = () => { gameState.keys[key] = false; };
        btn.addEventListener('touchstart', down, { passive: false });
        btn.addEventListener('touchend', (e) => { e.preventDefault(); up(); }, { passive: false });
        btn.addEventListener('touchcancel', up);
        btn.addEventListener('mousedown', down);
        btn.addEventListener('mouseup', up);
        btn.addEventListener('mouseleave', up);
    }

    function bindControlsOnce() {
        if (controlsBound) return;
        controlsBound = true;

        const flapBtn = document.getElementById('joustFlapBtn');
        if (flapBtn) {
            // touchstart's preventDefault suppresses the emulated mouse events, so no double flap
            flapBtn.addEventListener('touchstart', (e) => { e.preventDefault(); doFlap(); }, { passive: false });
            flapBtn.addEventListener('touchend', (e) => e.preventDefault(), { passive: false });
            flapBtn.addEventListener('mousedown', (e) => { e.preventDefault(); doFlap(); });
        }
        bindHoldButton('joustLeftBtn', 'ArrowLeft');
        bindHoldButton('joustRightBtn', 'ArrowRight');

        const overlay = document.getElementById('joustOverlay');
        if (overlay) {
            overlay.addEventListener('click', () => {
                if (gameState.paused) resumeGame();
            });
        }
    }

    // ---- Pause ----
    function pauseGame() {
        if (gameState.gameOver || !gameState.gameStarted) return;
        gameState.paused = true;
        gameState.keys = {};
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
    function startNewGame() {
        if (loop) loop.stop();
        gameState.canvas = document.getElementById('joustCanvas');
        initGame();
        overlayKey = '';
        for (const k in hudCache) delete hudCache[k];
        resizeCanvas();
        loop = window.ArcadeCommon.fixedStep(update, draw);
        loop.start();
    }

    window.launchJoust = function() {
        if (typeof hideAllMenus === 'function') hideAllMenus();
        document.getElementById('joustGame').style.display = 'flex';

        bindControlsOnce();
        document.removeEventListener('keydown', handleKeyDown);
        document.removeEventListener('keyup', handleKeyUp);
        document.addEventListener('keydown', handleKeyDown);
        document.addEventListener('keyup', handleKeyUp);
        window.addEventListener('resize', onResize);
        window.addEventListener('orientationchange', onResize);
        if (unregisterHidden) unregisterHidden();
        unregisterHidden = window.ArcadeCommon.onHidden(pauseGame);

        if (!assets.loaded && !assets.pterrors && !USE_FALLBACK_GRAPHICS) {
            loadAssets(() => {});
        }

        requestAnimationFrame(() => {
            requestAnimationFrame(startNewGame);
        });
    };

    window.exitJoust = function() {
        if (loop) {
            loop.stop();
            loop = null;
        }
        gameState.keys = {};
        document.removeEventListener('keydown', handleKeyDown);
        document.removeEventListener('keyup', handleKeyUp);
        window.removeEventListener('resize', onResize);
        window.removeEventListener('orientationchange', onResize);
        if (unregisterHidden) {
            unregisterHidden();
            unregisterHidden = null;
        }
        const help = document.getElementById('joustHelpModal');
        if (help) help.style.display = 'none';

        document.getElementById('joustGame').style.display = 'none';
        document.getElementById('arcadeMenu').style.display = 'block';
    };

    window.restartJoust = function() {
        startNewGame();
    };

    window.joustTogglePause = function() {
        togglePause();
    };

    window.joustShowHelp = function() {
        gameState.keys = {};
        const help = document.getElementById('joustHelpModal');
        if (help) help.style.display = 'flex';
    };

    window.joustHideHelp = function() {
        const help = document.getElementById('joustHelpModal');
        if (help) help.style.display = 'none';
    };

})();
