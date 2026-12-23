import Phaser from 'phaser';
import { Application, Container, Graphics } from 'pixi.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const ui = {
  score: $('score'), lives: $('lives'), level: $('level'), best: $('best-score'), status: $('game-status'),
  start: $('start-overlay'), pause: $('pause-overlay'), over: $('over-overlay'),
  finalScore: $('final-score')
};

const CONFIG = {
  width: 480, height: 600,
  paddleWidth: 92, paddleHeight: 13, paddleSpeed: 560,
  ballSpeed: 380, brickRows: 5, brickCols: 7,
  brickWidth: 52, brickHeight: 19, brickGap: 8, topOffset: 85
};

let game;
let pixiApp;
let effectsLayer;
let pointerTarget = CONFIG.width / 2;
let leftHeld = false;
let rightHeld = false;
let audioContext;
let soundEnabled = true;
let bestScore = Number(localStorage.getItem('star-breaker-best') || 0);
let pointerMoved = false;
let musicTimer = null;
let musicStep = 0;
let musicGain = null;
const musicNotes = [220, 0, 330, 0, 392, 330, 262, 0, 196, 0, 294, 0, 349, 294, 247, 0];

function updateHud(scene) {
  ui.score.textContent = String(scene.score).padStart(6, '0');
  ui.lives.textContent = Array.from({length: 3}, (_, i) => i < scene.lives ? '♥' : '♡').join(' ');
  ui.level.textContent = String(scene.level).padStart(2, '0');
  if (ui.best) ui.best.textContent = String(bestScore).padStart(6, '0');
}

function startMusic() {
  if (!soundEnabled || musicTimer) return;
  try {
    audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
    audioContext.resume();
    musicGain = audioContext.createGain();
    musicGain.gain.value = 0.018;
    musicGain.connect(audioContext.destination);
    musicStep = 0;
    musicTimer = window.setInterval(() => {
      if (!soundEnabled || !audioContext || audioContext.state !== 'running') return;
      const note = musicNotes[musicStep % musicNotes.length];
      musicStep++;
      if (!note) return;
      const osc = audioContext.createOscillator();
      const env = audioContext.createGain();
      osc.type = 'triangle';
      osc.frequency.value = note;
      env.gain.setValueAtTime(0.0001, audioContext.currentTime);
      env.gain.exponentialRampToValueAtTime(0.45, audioContext.currentTime + 0.025);
      env.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.19);
      osc.connect(env);
      env.connect(musicGain);
      osc.start();
      osc.stop(audioContext.currentTime + 0.2);
    }, 190);
  } catch (error) { console.info('Background music is unavailable.', error); }
}

function stopMusic() {
  if (musicTimer) window.clearInterval(musicTimer);
  musicTimer = null;
  if (musicGain && audioContext) {
    musicGain.gain.setTargetAtTime(0.0001, audioContext.currentTime, 0.04);
    window.setTimeout(() => { try { musicGain?.disconnect(); } catch {} musicGain = null; }, 250);
  }
}

function playTone(frequency = 440, duration = 0.07, type = 'square', volume = 0.035) {
  if (!soundEnabled) return;
  try {
    audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audioContext.state === 'suspended') audioContext.resume();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + duration);
  } catch (error) {
    console.info('Audio is unavailable in this browser.', error);
  }
}

class ArcadeScene extends Phaser.Scene {
  constructor() {
    super('ArcadeScene');
    this.score = 0;
    this.lives = 3;
    this.level = 1;
    this.started = false;
    this.paused = false;
    this.bricks = [];
    this.powerups = null;
    this.paddleWide = false;
  }

  create() {
    this.background = this.add.graphics();
    this.drawStarfield();

    this.paddle = this.add.rectangle(CONFIG.width / 2, CONFIG.height - 48, CONFIG.paddleWidth, CONFIG.paddleHeight, 0x9eb1ff).setStrokeStyle(2, 0xe0e7ff);
    this.physics.add.existing(this.paddle);
    this.paddle.body.setImmovable(true);
    this.paddle.body.setAllowGravity(false);

    this.ball = this.add.circle(CONFIG.width / 2, CONFIG.height - 70, 8, 0xf7fbff);
    this.ball.setStrokeStyle(2, 0x9db5ff);
    this.physics.add.existing(this.ball);
    this.ball.body.setCircle(8);
    this.ball.body.setBounce(1, 1);
    this.ball.body.setCollideWorldBounds(true);
    this.ball.body.onWorldBounds = true;
    this.physics.world.on('worldbounds', (body, _up, down) => {
      if (body === this.ball.body && down) this.loseLife();
    });

    this.brickGroup = this.physics.add.staticGroup();
    this.activePowerups = [];
    this.createBricks();
    this.physics.add.collider(this.ball, this.paddle, this.hitPaddle, null, this);
    this.physics.add.collider(this.ball, this.brickGroup, this.hitBrick, null, this);

    this.cursors = this.input.keyboard.createCursorKeys();
    this.keys = this.input.keyboard.addKeys('A,D,SPACE,ESC');
    this.input.on('pointermove', (pointer) => {
      pointerTarget = Phaser.Math.Clamp(this.scale.displayToGameX(pointer.x), CONFIG.paddleWidth / 2, CONFIG.width - CONFIG.paddleWidth / 2);
      pointerMoved = true;
    });
    this.resetBall();
    updateHud(this);
  }

  drawStarfield() {
    this.background.clear();
    for (let i = 0; i < 55; i++) {
      const x = (i * 73 + 19) % CONFIG.width;
      const y = (i * 127 + 31) % CONFIG.height;
      const alpha = 0.18 + ((i * 7) % 8) / 20;
      this.background.fillStyle(0xa7baff, alpha);
      this.background.fillCircle(x, y, i % 7 === 0 ? 2 : 1);
    }
    this.background.lineStyle(1, 0x647bbd, 0.1);
    for (let x = 0; x < CONFIG.width; x += 40) this.background.lineBetween(x, 0, x, CONFIG.height);
  }

  createBricks() {
    this.brickGroup.clear(true, true);
    this.bricks = [];
    this.powerups?.clear(true, true);
    const totalWidth = CONFIG.brickCols * CONFIG.brickWidth + (CONFIG.brickCols - 1) * CONFIG.brickGap;
    const startX = (CONFIG.width - totalWidth) / 2 + CONFIG.brickWidth / 2;
    const palette = [0xff86b5, 0xb48dff, 0x8fa8ff, 0x72d8dc, 0xf3ce83];
    for (let row = 0; row < CONFIG.brickRows; row++) {
      for (let col = 0; col < CONFIG.brickCols; col++) {
        const x = startX + col * (CONFIG.brickWidth + CONFIG.brickGap);
        const y = CONFIG.topOffset + row * (CONFIG.brickHeight + 10);
        const brick = this.add.rectangle(x, y, CONFIG.brickWidth, CONFIG.brickHeight, palette[row % palette.length], 0.95);
        brick.setStrokeStyle(2, 0xffffff, 0.28);
        this.physics.add.existing(brick, true);
        this.brickGroup.add(brick);
        brick.body.updateFromGameObject();
        brick.points = (CONFIG.brickRows - row) * 10;
        this.bricks.push(brick);
      }
    }
  }

  resetBall() {
    this.ball.setPosition(this.paddle.x, this.paddle.y - 22);
    this.ball.body.setVelocity(0, 0);
    this.ball.body.setAllowGravity(false);
  }

  launchBall() {
    if (this.started || this.paused) return;
    this.started = true;
    startMusic();
    this.ball.body.setAllowGravity(false);
    this.ball.body.setVelocity(160, -CONFIG.ballSpeed);
    ui.start.classList.add('hidden');
    ui.status.textContent = '任務進行中';
    playTone(620, 0.12, 'triangle', 0.05);
  }

  hitPaddle(ball, paddle) {
    const offset = (ball.x - paddle.x) / (CONFIG.paddleWidth / 2);
    const velocity = Math.max(CONFIG.ballSpeed, ball.body.velocity.length());
    const angle = Phaser.Math.Clamp(offset, -0.9, 0.9);
    ball.body.setVelocity(velocity * angle, -Math.sqrt(Math.max(0, velocity ** 2 - (velocity * angle) ** 2)));
    playTone(360, 0.045);
    spawnBurst(ball.x, ball.y, 0x91aaff, 5);
  }

  hitBrick(_ball, brick) {
    if (!brick.active) return;
    const { x, y, points } = brick;
    brick.destroy();
    this.score += points;
    if (this.score > bestScore) {
      bestScore = this.score;
      localStorage.setItem('star-breaker-best', String(bestScore));
    }
    updateHud(this);
    playTone(490 + points * 3, 0.06, 'square', 0.025);
    spawnBurst(x, y, 0xb0c4ff, 12);
    if (Phaser.Math.Between(1, 100) <= 28) this.dropPowerup(x, y);
    this.bricks = this.bricks.filter(item => item.active);
    if (this.bricks.length === 0) this.nextLevel();
  }


  dropPowerup(x, y) {
    const types = [
      { type: 'wide', label: 'W', color: 0x65e6d0 },
      { type: 'life', label: '+', color: 0xff8eae },
      { type: 'slow', label: 'S', color: 0xa98cff }
    ];
    const item = Phaser.Utils.Array.GetRandom(types);
    const token = this.add.text(x, y, item.label, {
      fontFamily: 'monospace', fontSize: '17px', fontStyle: 'bold',
      color: '#ffffff', backgroundColor: '#17234b', padding: { x: 7, y: 4 }
    }).setOrigin(0.5).setStroke('#' + item.color.toString(16).padStart(6, '0'), 2);
    token.setDepth(4);
    token.setScale(1.08);
    this.tweens.add({ targets: token, angle: { from: -9, to: 9 }, scale: { from: 1.02, to: 1.16 }, duration: 430, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    token.powerType = item.type;
    token.powerColor = item.color;
    this.activePowerups.push(token);
    spawnBurst(x, y, item.color, 7);
  }


  showPowerupToast(label, color) {
    this.powerupToast?.destroy();
    const hex = '#' + color.toString(16).padStart(6, '0');
    const toast = this.add.container(CONFIG.width / 2, 42).setDepth(20);
    const panel = this.add.rectangle(0, 0, 214, 42, 0x101a3a, 0.94).setStrokeStyle(2, color, 0.95);
    const text = this.add.text(0, 0, '✦ 道具生效：' + label, {
      fontFamily: 'Noto Sans TC, sans-serif', fontSize: '13px',
      fontStyle: 'bold', color: hex, align: 'center'
    }).setOrigin(0.5);
    toast.add([panel, text]);
    this.powerupToast = toast;
    this.tweens.add({
      targets: toast, alpha: 0, y: 22, delay: 1250, duration: 420,
      onComplete: () => { toast.destroy(); if (this.powerupToast === toast) this.powerupToast = null; }
    });
  }

  collectPowerup(paddle, token) {
    if (!token.active) return;
    const type = token.powerType;
    const x = token.x, y = token.y, color = token.powerColor;
    token.destroy();
    spawnBurst(x, y, color, 16);
    playTone(780, 0.13, 'triangle', 0.045);
    const effectNames = { wide: '接球板加長', life: '生命值 +1', slow: '球速減慢' };
    this.showPowerupToast(effectNames[type], color);
    if (type === 'wide') {
      this.paddleWide = true;
      this.paddle.setSize(CONFIG.paddleWidth * 1.55, CONFIG.paddleHeight);
      this.paddle.body.setSize(CONFIG.paddleWidth * 1.55, CONFIG.paddleHeight);
      this.time.delayedCall(9000, () => {
        if (!this.paddle?.active) return;
        this.paddle.setSize(CONFIG.paddleWidth, CONFIG.paddleHeight);
        this.paddle.body.setSize(CONFIG.paddleWidth, CONFIG.paddleHeight);
        this.paddleWide = false;
      });
      ui.status.textContent = '道具：接球板加長 9 秒';
    } else if (type === 'life') {
      this.lives = Math.min(5, this.lives + 1);
      updateHud(this);
      ui.status.textContent = '道具：生命值 +1';
    } else if (type === 'slow') {
      if (this.started && this.ball.body.velocity.length() > 0) {
        this.ball.body.velocity.scale(0.72);
        this.time.delayedCall(7000, () => {
          if (this.ball?.active && this.started && this.ball.body.velocity.length() > 0) {
            this.ball.body.velocity.normalize().scale(CONFIG.ballSpeed);
          }
        });
      }
      ui.status.textContent = '道具：球速減慢 7 秒';
    }
  }

  loseLife() {
    if (!this.started || this.paused) return;
    this.lives -= 1;
    updateHud(this);
    spawnBurst(this.ball.x, CONFIG.height - 15, 0xff8fae, 18);
    playTone(150, 0.22, 'sawtooth', 0.035);
    if (this.lives <= 0) {
      this.endGame();
      return;
    }
    this.started = false;
    this.resetBall();
    ui.status.textContent = '球體待發射';
    ui.start.classList.remove('hidden');
    ui.start.querySelector('h2').textContent = '再來一次！';
    ui.start.querySelector('p:not(.overlay-kicker)').textContent = '按下啟動任務，繼續突破。';
  }

  nextLevel() {
    this.level += 1;
    this.started = false;
    CONFIG.ballSpeed += 35;
    this.createBricks();
    this.resetBall();
    updateHud(this);
    ui.status.textContent = '新關卡已解鎖';
    ui.start.classList.remove('hidden');
    ui.start.querySelector('h2').textContent = '突破成功！';
    ui.start.querySelector('p:not(.overlay-kicker)').textContent = '新的星際防線已生成。';
    playTone(720, 0.2, 'triangle', 0.05);
  }

  endGame() {
    this.started = false;
    stopMusic();
    this.physics.pause();
    ui.status.textContent = '任務結束';
    ui.finalScore.textContent = '本次分數：' + this.score;
    ui.over.classList.remove('hidden');
  }

  pauseGame() {
    if (!this.started || this.paused) return;
    this.paused = true;
    stopMusic();
    this.physics.pause();
    ui.pause.classList.remove('hidden');
    ui.status.textContent = '已暫停';
  }

  resumeGame() {
    if (!this.paused) return;
    this.paused = false;
    startMusic();
    this.physics.resume();
    ui.pause.classList.add('hidden');
    ui.status.textContent = '任務進行中';
  }

  restartGame() {
    this.physics.resume();
    stopMusic();
    this.score = 0;
    this.lives = 3;
    this.level = 1;
    CONFIG.ballSpeed = 380;
    this.paddle.setSize(CONFIG.paddleWidth, CONFIG.paddleHeight);
    this.paddle.body.setSize(CONFIG.paddleWidth, CONFIG.paddleHeight);
    this.paddleWide = false;
    this.started = false;
    this.paused = false;
    this.createBricks();
    this.resetBall();
    updateHud(this);
    ui.over.classList.add('hidden');
    ui.pause.classList.add('hidden');
    ui.start.classList.remove('hidden');
    ui.start.querySelector('h2').textContent = '準備好出發了嗎？';
    ui.start.querySelector('p:not(.overlay-kicker)').textContent = '擊碎所有能量磚，別讓光球墜落。';
    ui.status.textContent = '等待啟動';
  }

  update(_time, delta) {
    if (this.paused) return;
    const dt = delta / 1000;
    let direction = 0;
    if (this.cursors.left.isDown || this.keys.A.isDown || leftHeld) direction -= 1;
    if (this.cursors.right.isDown || this.keys.D.isDown || rightHeld) direction += 1;
    if (direction !== 0) {
      this.paddle.x += direction * CONFIG.paddleSpeed * dt;
      pointerTarget = this.paddle.x;
    } else if (this.input.activePointer.isDown || pointerMoved) {
      this.paddle.x = Phaser.Math.Linear(this.paddle.x, pointerTarget, Math.min(1, dt * 12));
      if (Math.abs(pointerTarget - this.paddle.x) < 1) pointerMoved = false;
    }
    const paddleHalf = this.paddle.displayWidth / 2;
    this.paddle.x = Phaser.Math.Clamp(this.paddle.x, paddleHalf, CONFIG.width - paddleHalf);
    this.paddle.body.updateFromGameObject();
    if (!this.started) this.ball.x = this.paddle.x;
    for (let i = this.activePowerups.length - 1; i >= 0; i--) {
      const item = this.activePowerups[i];
      if (!item.active) { this.activePowerups.splice(i, 1); continue; }
      item.y += 175 * dt;
      const overlapsPaddle = item.y + item.height / 2 >= this.paddle.y - this.paddle.displayHeight / 2
        && item.y - item.height / 2 <= this.paddle.y + this.paddle.displayHeight / 2
        && Math.abs(item.x - this.paddle.x) <= this.paddle.displayWidth / 2 + item.width / 2;
      if (overlapsPaddle) {
        this.collectPowerup(this.paddle, item);
        this.activePowerups.splice(i, 1);
      } else if (item.y > CONFIG.height + 24) {
        item.destroy();
        this.activePowerups.splice(i, 1);
      }
    }
    if (this.started && this.ball.body.velocity.length() < CONFIG.ballSpeed * 0.7) {
      this.ball.body.velocity.normalize().scale(CONFIG.ballSpeed);
    }
    if (Phaser.Input.Keyboard.JustDown(this.keys.SPACE) && !this.started) this.launchBall();
    if (Phaser.Input.Keyboard.JustDown(this.keys.ESC)) this.pauseGame();
  }
}

async function initPixiEffects() {
  const host = $('pixi-effects');
  pixiApp = new Application();
  await pixiApp.init({
    width: CONFIG.width, height: CONFIG.height,
    backgroundAlpha: 0, antialias: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true
  });
  host.appendChild(pixiApp.canvas);
  pixiApp.canvas.style.width = '100%';
  pixiApp.canvas.style.height = '100%';
  effectsLayer = new Container();
  pixiApp.stage.addChild(effectsLayer);
}

function spawnBurst(x, y, color, count = 10) {
  if (!pixiApp || !effectsLayer) return;
  for (let i = 0; i < count; i++) {
    const particle = new Graphics().circle(0, 0, Phaser.Math.Between(1, 3)).fill(color);
    particle.x = x;
    particle.y = y;
    const angle = Math.random() * Math.PI * 2;
    const speed = 35 + Math.random() * 145;
    particle.vx = Math.cos(angle) * speed;
    particle.vy = Math.sin(angle) * speed;
    particle.life = 0.45 + Math.random() * 0.45;
    particle.maxLife = particle.life;
    effectsLayer.addChild(particle);
  }
}

function animateParticles(ticker) {
  const dt = ticker.deltaMS / 1000;
  for (let i = effectsLayer.children.length - 1; i >= 0; i--) {
    const particle = effectsLayer.children[i];
    particle.life -= dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.alpha = Math.max(0, particle.life / particle.maxLife);
    if (particle.life <= 0) {
      effectsLayer.removeChild(particle);
      particle.destroy();
    }
  }
}

function bindControls() {
  const scene = () => game.scene.getScene('ArcadeScene');
  $('start-button').addEventListener('click', () => scene().launchBall());
  $('resume-button').addEventListener('click', () => scene().resumeGame());
  $('restart-button').addEventListener('click', () => scene().restartGame());
  $('sound-toggle')?.addEventListener('click', (event) => {
    soundEnabled = !soundEnabled;
    event.currentTarget.textContent = soundEnabled ? '♫ 音效：開' : '♫ 音效：關';
    event.currentTarget.setAttribute('aria-pressed', String(!soundEnabled));
    if (soundEnabled) { playTone(660, 0.08, 'triangle'); startMusic(); } else stopMusic();
  });
  $('left-button').addEventListener('pointerdown', () => { leftHeld = true; });
  $('right-button').addEventListener('pointerdown', () => { rightHeld = true; });
  for (const id of ['left-button', 'right-button']) {
    const release = () => { if (id === 'left-button') leftHeld = false; else rightHeld = false; };
    $(id).addEventListener('pointerup', release);
    $(id).addEventListener('pointerleave', release);
    $(id).addEventListener('pointercancel', release);
  }
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') scene().pauseGame();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game) scene().pauseGame();
  });
}

async function boot() {
  await initPixiEffects();
  pixiApp.ticker.add(animateParticles);
  game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game-stage',
    width: CONFIG.width,
    height: CONFIG.height,
    backgroundColor: '#0b1025',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    render: { antialias: true, pixelArt: true, roundPixels: true },
    physics: { default: 'arcade', arcade: { gravity: { y: 0 }, debug: false } },
    scene: [ArcadeScene]
  });
  bindControls();
}

boot().catch(error => {
  console.error('STAR BREAKER failed to start:', error);
  $('game-status').textContent = '啟動失敗，請重新整理';
});
