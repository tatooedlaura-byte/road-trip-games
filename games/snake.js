// Snake - Modern overhaul with neon theme (fullscreen mobile layout)
(function() {
    'use strict';

    // Inject styles
    const styleId = 'snake-styles';
    if (!document.getElementById(styleId)) {
        const style = document.createElement('style');
        style.id = styleId;
        style.textContent = `
            .snake-overlay-title {
                font-size: 2.2rem;
                font-weight: bold;
                margin: 0;
                color: #4ade80;
                text-shadow: 0 0 30px rgba(74, 222, 128, 0.8);
            }
            .snake-overlay-title.gameover {
                color: #ef4444;
                text-shadow: 0 0 30px rgba(239, 68, 68, 0.8);
            }
            .snake-overlay-text {
                color: #fff;
                font-size: 1.1rem;
                margin: 0.4rem 0;
            }
            .snake-overlay-text.highscore {
                color: #ffd700;
                text-shadow: 0 0 15px rgba(255, 215, 0, 0.6);
            }
            .snake-overlay-text.hint {
                color: #9ca3af;
                font-size: 0.9rem;
                margin-top: 0.75rem;
            }
            .snake-start-btn {
                background: linear-gradient(145deg, #4ade80, #22c55e);
                color: #0a0a1a;
                border: none;
                padding: 0.8rem 1.8rem;
                border-radius: 12px;
                font-size: 1.1rem;
                font-weight: bold;
                cursor: pointer;
                margin-top: 0.75rem;
                box-shadow: 0 4px 20px rgba(74, 222, 128, 0.4);
                touch-action: manipulation;
            }
            .snake-confetti {
                position: fixed;
                width: 10px;
                height: 10px;
                top: -10px;
                z-index: 2001;
                animation: snakeConfettiFall linear forwards;
                pointer-events: none;
            }
            @keyframes snakeConfettiFall {
                0% { transform: translateY(0) rotate(0deg); opacity: 1; }
                100% { transform: translateY(100vh) rotate(720deg); opacity: 0; }
            }
            @media (orientation: landscape) and (max-height: 500px) {
                #snakeGame .snake-dpad-btn { padding: 0.4rem 0.75rem !important; font-size: 1rem !important; }
            }
        `;
        document.head.appendChild(style);
    }

    // All drawing happens in 20-unit cells; the canvas transform scales cells to fit the screen.
    const GRID_SIZE = 20;
    const TARGET_CELL_PX = 20; // desired on-screen cell size when choosing the board dimensions
    let COLS = 20, ROWS = 20;
    let cellPx = GRID_SIZE;

    let canvas = null;
    let ctx = null;
    let loop = null;
    let moveTimer = 0;
    let unregisterHidden = null;
    let controlsBound = false;

    let gameState = {
        mode: 'menu',
        paused: false,
        score: 0,
        highScore: parseInt(localStorage.getItem('snakeHighScore')) || 0,
        speed: 150,
        snake: [],
        direction: 'right',
        nextDirection: 'right',
        food: null,
        newHighScore: false
    };

    // Choose the board size from the space available (only when a new game starts,
    // so a rotation mid-game just rescales the existing board)
    function chooseBoardSize() {
        const wrapper = document.getElementById('snakeCanvasWrapper');
        let w = wrapper ? wrapper.clientWidth : 0;
        let h = wrapper ? wrapper.clientHeight : 0;
        if (w === 0 || h === 0) {
            w = window.innerWidth;
            h = window.innerHeight - 200;
        }
        COLS = Math.max(10, Math.min(40, Math.floor((w - 8) / TARGET_CELL_PX)));
        ROWS = Math.max(10, Math.min(40, Math.floor((h - 8) / TARGET_CELL_PX)));
    }

    function resizeCanvas() {
        const wrapper = document.getElementById('snakeCanvasWrapper');
        if (!wrapper || !canvas || !window.ArcadeCommon) return;
        let w = wrapper.clientWidth;
        let h = wrapper.clientHeight;
        if (w === 0 || h === 0) {
            w = window.innerWidth;
            h = window.innerHeight - 200;
        }
        cellPx = Math.max(4, Math.min((w - 8) / COLS, (h - 8) / ROWS));
        ctx = window.ArcadeCommon.setupHiDPICanvas(canvas, Math.floor(cellPx * COLS), Math.floor(cellPx * ROWS));
        draw();
    }

    function onResize() {
        requestAnimationFrame(resizeCanvas);
    }

    function initGame() {
        const startX = Math.floor(COLS / 2);
        const startY = Math.floor(ROWS / 2);
        gameState.snake = [
            { x: startX, y: startY },
            { x: startX - 1, y: startY },
            { x: startX - 2, y: startY }
        ];
        gameState.direction = 'right';
        gameState.nextDirection = 'right';
        gameState.score = 0;
        gameState.speed = 150;
        gameState.paused = false;
        gameState.newHighScore = false;
        moveTimer = 0;
        spawnFood();
    }

    function spawnFood() {
        const free = [];
        for (let y = 0; y < ROWS; y++) {
            for (let x = 0; x < COLS; x++) {
                if (!gameState.snake.some(seg => seg.x === x && seg.y === y)) free.push({ x, y });
            }
        }
        gameState.food = free.length ? free[Math.floor(Math.random() * free.length)] : null;
    }

    function isHelpOpen() {
        const help = document.getElementById('snakeHelpModal');
        return !!help && help.style.display === 'flex';
    }

    // Fixed 60Hz step; movement cadence is time based (gameState.speed ms per move)
    function update(dt) {
        if (gameState.mode !== 'playing' || gameState.paused || isHelpOpen()) return;

        moveTimer += dt * 1000;
        if (moveTimer >= gameState.speed) {
            moveTimer = 0;
            moveSnake();
        }
    }

    function moveSnake() {
        gameState.direction = gameState.nextDirection;

        const head = { ...gameState.snake[0] };

        switch (gameState.direction) {
            case 'up': head.y--; break;
            case 'down': head.y++; break;
            case 'left': head.x--; break;
            case 'right': head.x++; break;
        }

        if (head.x < 0 || head.x >= COLS || head.y < 0 || head.y >= ROWS) {
            gameOver();
            return;
        }

        const eating = !!gameState.food && head.x === gameState.food.x && head.y === gameState.food.y;

        // The tail moves out of the way this tick unless we're growing, so it isn't an obstacle
        const body = eating ? gameState.snake : gameState.snake.slice(0, -1);
        if (body.some(seg => seg.x === head.x && seg.y === head.y)) {
            gameOver();
            return;
        }

        gameState.snake.unshift(head);

        if (eating) {
            gameState.score += 10;
            gameState.speed = Math.max(50, gameState.speed - 2);
            spawnFood();
            if (!gameState.food) {
                gameOver(); // Board full - nothing left to eat
            }
        } else {
            gameState.snake.pop();
        }
    }

    function gameOver() {
        gameState.mode = 'gameover';
        gameState.paused = false;
        if (gameState.score > gameState.highScore) {
            gameState.highScore = gameState.score;
            gameState.newHighScore = true;
            localStorage.setItem('snakeHighScore', gameState.highScore);
            createConfetti();
        }
        updateOverlay();
    }

    function createConfetti() {
        const colors = ['#4ade80', '#22c55e', '#ffd700', '#ef4444', '#4fc3f7', '#f06292'];
        for (let i = 0; i < 50; i++) {
            setTimeout(() => {
                const confetti = document.createElement('div');
                confetti.className = 'snake-confetti';
                confetti.style.left = Math.random() * 100 + 'vw';
                confetti.style.background = colors[Math.floor(Math.random() * colors.length)];
                confetti.style.animationDuration = (Math.random() * 2 + 2) + 's';
                confetti.style.borderRadius = Math.random() > 0.5 ? '50%' : '0';
                document.body.appendChild(confetti);
                setTimeout(() => confetti.remove(), 4000);
            }, i * 50);
        }
    }

    function draw() {
        if (!ctx || !canvas) return;
        const k = canvas.width / (COLS * GRID_SIZE);
        ctx.setTransform(k, 0, 0, canvas.height / (ROWS * GRID_SIZE), 0, 0);
        const W = COLS * GRID_SIZE;
        const H = ROWS * GRID_SIZE;

        ctx.fillStyle = '#0a0a1a';
        ctx.fillRect(0, 0, W, H);

        // Grid lines
        ctx.strokeStyle = 'rgba(74, 222, 128, 0.1)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = 0; x <= COLS; x++) {
            ctx.moveTo(x * GRID_SIZE, 0);
            ctx.lineTo(x * GRID_SIZE, H);
        }
        for (let y = 0; y <= ROWS; y++) {
            ctx.moveTo(0, y * GRID_SIZE);
            ctx.lineTo(W, y * GRID_SIZE);
        }
        ctx.stroke();

        if ((gameState.mode === 'playing' || gameState.mode === 'gameover') && gameState.snake.length) {
            drawGame();
        }

        setText('snakeScoreValue', String(gameState.score));
        setText('snakeHighScoreValue', String(gameState.highScore));
    }

    const textCache = {};
    function setText(id, value) {
        if (textCache[id] === value) return;
        textCache[id] = value;
        const el = document.getElementById(id);
        if (el) el.textContent = value;
    }

    function drawGame() {
        if (gameState.food) {
            const foodX = gameState.food.x * GRID_SIZE + GRID_SIZE / 2;
            const foodY = gameState.food.y * GRID_SIZE + GRID_SIZE / 2;

            const gradient = ctx.createRadialGradient(foodX, foodY, 0, foodX, foodY, GRID_SIZE);
            gradient.addColorStop(0, 'rgba(239, 68, 68, 0.8)');
            gradient.addColorStop(0.5, 'rgba(239, 68, 68, 0.3)');
            gradient.addColorStop(1, 'rgba(239, 68, 68, 0)');
            ctx.fillStyle = gradient;
            ctx.fillRect(gameState.food.x * GRID_SIZE - 5, gameState.food.y * GRID_SIZE - 5, GRID_SIZE + 10, GRID_SIZE + 10);

            ctx.fillStyle = '#ef4444';
            ctx.shadowColor = '#ef4444';
            ctx.shadowBlur = 15;
            ctx.beginPath();
            ctx.arc(foodX, foodY, GRID_SIZE / 2 - 2, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;
        }

        gameState.snake.forEach((seg, i) => {
            const x = seg.x * GRID_SIZE;
            const y = seg.y * GRID_SIZE;

            if (i === 0) {
                ctx.fillStyle = '#4ade80';
                ctx.shadowColor = '#4ade80';
                ctx.shadowBlur = 15;
            } else {
                const brightness = 1 - (i / gameState.snake.length) * 0.5;
                ctx.fillStyle = `rgb(${Math.floor(74 * brightness)}, ${Math.floor(222 * brightness)}, ${Math.floor(128 * brightness)})`;
                ctx.shadowBlur = 8;
            }

            const size = GRID_SIZE - 2;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(x + 1, y + 1, size, size, 4);
            else ctx.rect(x + 1, y + 1, size, size);
            ctx.fill();

            if (i === 0) {
                ctx.shadowBlur = 0;
                ctx.fillStyle = '#fff';
                let eyeOffsetX = 0, eyeOffsetY = 0;
                switch (gameState.direction) {
                    case 'up': eyeOffsetY = -3; break;
                    case 'down': eyeOffsetY = 3; break;
                    case 'left': eyeOffsetX = -3; break;
                    case 'right': eyeOffsetX = 3; break;
                }
                ctx.beginPath();
                ctx.arc(x + 7 + eyeOffsetX, y + 8 + eyeOffsetY, 3, 0, Math.PI * 2);
                ctx.arc(x + 13 + eyeOffsetX, y + 8 + eyeOffsetY, 3, 0, Math.PI * 2);
                ctx.fill();

                ctx.fillStyle = '#0a0a1a';
                ctx.beginPath();
                ctx.arc(x + 7 + eyeOffsetX * 1.3, y + 8 + eyeOffsetY * 1.3, 1.5, 0, Math.PI * 2);
                ctx.arc(x + 13 + eyeOffsetX * 1.3, y + 8 + eyeOffsetY * 1.3, 1.5, 0, Math.PI * 2);
                ctx.fill();
            }
        });

        ctx.shadowBlur = 0;
    }

    let overlayKey = '';
    function updateOverlay() {
        const overlay = document.getElementById('snakeOverlay');
        if (!overlay) return;
        let key, html;
        if (gameState.mode === 'menu') {
            key = 'menu';
            html = `<h2 class="snake-overlay-title">🐍 SNAKE</h2>
                <p class="snake-overlay-text highscore">High Score: ${gameState.highScore}</p>
                <button class="snake-start-btn" onclick="startSnakeGame()">Play</button>
                <p class="snake-overlay-text hint">Swipe, D-pad or arrow keys to move</p>`;
        } else if (gameState.mode === 'gameover') {
            key = 'gameover';
            html = `<h2 class="snake-overlay-title gameover">Game Over!</h2>
                <p class="snake-overlay-text">Score: ${gameState.score}</p>
                ${gameState.newHighScore ? '<p class="snake-overlay-text highscore">🏆 NEW HIGH SCORE! 🏆</p>' : `<p class="snake-overlay-text highscore">Best: ${gameState.highScore}</p>`}
                <button class="snake-start-btn" onclick="startSnakeGame()">Play Again</button>`;
        } else if (gameState.paused) {
            key = 'paused';
            html = `<h2 class="snake-overlay-title" style="color:#fbbf24;">PAUSED</h2>
                <p class="snake-overlay-text">Tap to resume</p>`;
        } else {
            key = 'none';
            html = '';
        }
        if (key === overlayKey) return;
        overlayKey = key;
        overlay.innerHTML = html;
        overlay.style.display = key === 'none' ? 'none' : 'flex';
    }

    window.startSnakeGame = function() {
        chooseBoardSize();
        gameState.mode = 'playing';
        initGame();
        resizeCanvas();
        updateOverlay();
    };

    window.handleSnakeDir = function(dir) {
        if (gameState.mode === 'menu' || gameState.mode === 'gameover') {
            startSnakeGame();
            return;
        }
        if (gameState.paused) {
            resumeGame();
            return;
        }

        let changed = false;
        switch (dir) {
            case 'up': if (gameState.direction !== 'down') { gameState.nextDirection = 'up'; changed = true; } break;
            case 'down': if (gameState.direction !== 'up') { gameState.nextDirection = 'down'; changed = true; } break;
            case 'left': if (gameState.direction !== 'right') { gameState.nextDirection = 'left'; changed = true; } break;
            case 'right': if (gameState.direction !== 'left') { gameState.nextDirection = 'right'; changed = true; } break;
        }

        // Move immediately on direction change for responsiveness
        if (changed && moveTimer > 30) {
            moveTimer = 0;
            moveSnake();
        }
    };

    // ---- Pause ----
    function pauseGame() {
        if (gameState.mode !== 'playing') return;
        gameState.paused = true;
        updateOverlay();
    }

    function resumeGame() {
        gameState.paused = false;
        moveTimer = 0;
        updateOverlay();
    }

    window.snakeTogglePause = function() {
        if (gameState.paused) resumeGame();
        else pauseGame();
    };

    window.snakeShowHelp = function() {
        const help = document.getElementById('snakeHelpModal');
        if (help) help.style.display = 'flex';
    };

    window.snakeHideHelp = function() {
        const help = document.getElementById('snakeHelpModal');
        if (help) help.style.display = 'none';
    };

    // ---- Input ----
    const KEY_DIRS = {
        ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
        w: 'up', s: 'down', a: 'left', d: 'right',
        W: 'up', S: 'down', A: 'left', D: 'right'
    };

    function handleKeyDown(e) {
        if (document.hidden || isHelpOpen()) return;
        const dir = KEY_DIRS[e.key];
        if (dir || e.key === ' ') e.preventDefault();

        if (e.key === 'p' || e.key === 'P') {
            if (!e.repeat) window.snakeTogglePause();
            return;
        }
        if ((gameState.mode === 'menu' || gameState.mode === 'gameover') && (dir || e.key === ' ' || e.key === 'Enter')) {
            startSnakeGame();
            return;
        }
        if (gameState.paused && (dir || e.key === ' ')) {
            resumeGame();
            return;
        }
        if (dir) window.handleSnakeDir(dir);
    }

    let touchStartX = 0;
    let touchStartY = 0;
    let touchActive = false;

    function handleTouchStart(e) {
        if (gameState.mode !== 'playing' || gameState.paused) return; // let overlay buttons work
        e.preventDefault();
        touchActive = true;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
    }

    function handleTouchEnd(e) {
        if (!touchActive) return;
        touchActive = false;
        if (gameState.mode !== 'playing' || gameState.paused) return;

        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        const minSwipe = 30;

        if (Math.abs(dx) > Math.abs(dy)) {
            if (dx > minSwipe) window.handleSnakeDir('right');
            else if (dx < -minSwipe) window.handleSnakeDir('left');
        } else {
            if (dy > minSwipe) window.handleSnakeDir('down');
            else if (dy < -minSwipe) window.handleSnakeDir('up');
        }
    }

    function bindControlsOnce() {
        if (controlsBound) return;
        controlsBound = true;

        const wrapper = document.getElementById('snakeCanvasWrapper');
        if (wrapper) {
            wrapper.addEventListener('touchstart', handleTouchStart, { passive: false });
            wrapper.addEventListener('touchend', handleTouchEnd);
            wrapper.addEventListener('touchcancel', () => { touchActive = false; });
        }

        const overlay = document.getElementById('snakeOverlay');
        if (overlay) {
            overlay.addEventListener('click', () => {
                if (gameState.paused) resumeGame();
            });
        }

        [['snakeBtnUp', 'up'], ['snakeBtnDown', 'down'], ['snakeBtnLeft', 'left'], ['snakeBtnRight', 'right']].forEach(([id, dir]) => {
            const btn = document.getElementById(id);
            if (!btn) return;
            // touchstart for instant response; preventDefault suppresses the emulated mouse event
            btn.addEventListener('touchstart', (e) => { e.preventDefault(); window.handleSnakeDir(dir); }, { passive: false });
            btn.addEventListener('mousedown', (e) => { e.preventDefault(); window.handleSnakeDir(dir); });
        });
    }

    window.launchSnake = function() {
        if (typeof hideAllMenus === 'function') hideAllMenus();
        document.getElementById('snakeGame').style.display = 'flex';
        canvas = document.getElementById('snakeCanvas');

        bindControlsOnce();
        document.removeEventListener('keydown', handleKeyDown);
        document.addEventListener('keydown', handleKeyDown);
        window.addEventListener('resize', onResize);
        window.addEventListener('orientationchange', onResize);
        if (unregisterHidden) unregisterHidden();
        unregisterHidden = window.ArcadeCommon.onHidden(pauseGame);

        gameState.mode = 'menu';
        gameState.paused = false;
        gameState.snake = [];
        overlayKey = '';
        for (const k in textCache) delete textCache[k];

        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                chooseBoardSize();
                resizeCanvas();
                updateOverlay();
                if (loop) loop.stop();
                loop = window.ArcadeCommon.fixedStep(update, draw);
                loop.start();
            });
        });
    };

    window.exitSnake = function() {
        if (loop) {
            loop.stop();
            loop = null;
        }
        document.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('resize', onResize);
        window.removeEventListener('orientationchange', onResize);
        if (unregisterHidden) {
            unregisterHidden();
            unregisterHidden = null;
        }
        document.querySelectorAll('.snake-confetti').forEach(el => el.remove());
        window.snakeHideHelp();

        document.getElementById('snakeGame').style.display = 'none';
        document.getElementById('arcadeMenu').style.display = 'block';
    };
})();
