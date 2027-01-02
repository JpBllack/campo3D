export class InputManager {
  constructor(domElement) {
    this.domElement = domElement;
    this.keys = new Set();
    this._jumpPressed = false;
    this._attackPressed = false;
    this._rollPressed = false;
    this._toggleCameraPressed = false;
    this._cycleRightPressed = false;
    this._cycleLeftPressed = false;
    this._cycleBackPressed = false;
    this._toggleInventoryPressed = false;
    this._crouchTogglePressed = false;
    this._coverTogglePressed = false;
    this._sprintBoost = false;
    this._lastWDownTime = 0;
    this._lookDeltaX = 0;
    this._lookDeltaY = 0;
    this._wheelDelta = 0;
    this._isDragging = false;
    this._lastX = 0;
    this._lastY = 0;

    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onWheel = this._onWheel.bind(this);
    this._onBlur = this._onBlur.bind(this);
    this._rightDown = false;
    domElement.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousedown', (e) => { if (e.button === 2) this._rightDown = true; });
    window.addEventListener('mouseup', (e) => { if (e.button === 2) this._rightDown = false; });

    // Cycle control state
    this._cycleEnabled = true;  // Default: cycle is enabled
    this._cycleSpeed = 1.0;     // Default speed multiplier

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    domElement.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    domElement.addEventListener('wheel', this._onWheel, { passive: false });
  }

  _onKeyDown(event) {
    if (event.target && (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA')) {
      return;
    }
    if (event.code === 'Space') {
      event.preventDefault();
      if (!event.repeat) this._jumpPressed = true;
    }
    if (event.code === 'KeyF' && !event.repeat) {
      this._attackPressed = true;
    }
    if (event.code === 'KeyC' && !event.repeat) {
      this._rollPressed = true;
    }
    if (event.code === 'KeyV' && !event.repeat) {
      this._toggleCameraPressed = true;
    }
    if (event.code === 'KeyQ' && !event.repeat) {
      this._cycleRightPressed = true;
    }
    if (event.code === 'KeyE' && !event.repeat) {
      this._cycleLeftPressed = true;
    }
    if (event.code === 'KeyB' && !event.repeat) {
      this._cycleBackPressed = true;
    }
    if (event.code === 'KeyI' && !event.repeat) {
      this._toggleInventoryPressed = true;
    }
    if (event.code === 'KeyX' && !event.repeat) {
      this._crouchTogglePressed = true;
    }
    if (event.code === 'KeyZ' && !event.repeat) {
      this._coverTogglePressed = true;
    }
    if ((event.code === 'KeyW' || event.code === 'ArrowUp') && !event.repeat) {
      const now = performance.now();
      if (now - this._lastWDownTime < 280) {
        this._sprintBoost = true;
      }
      this._lastWDownTime = now;
    }
    if (event.code === 'KeyG' && event.shiftKey && !event.repeat) {
      this._modMenuTogglePressed = true;
    }
    // Cycle control keys
    if (!event.repeat) {
      if (event.code === 'BracketLeft') { // [ key: decrease speed
        this._cycleSpeed = Math.max(0.1, this._cycleSpeed - 0.1);
      }
      if (event.code === 'BracketRight') { // ] key: increase speed
        this._cycleSpeed = Math.min(10, this._cycleSpeed + 0.1);
      }
      if (event.code === 'KeyN') { // N key: toggle cycle on/off
        this._cycleEnabled = !this._cycleEnabled;
      }
    }
    this.keys.add(event.code);
  }

  _onKeyUp(event) {
    this.keys.delete(event.code);
    if (event.code === 'KeyW' || event.code === 'ArrowUp') {
      this._sprintBoost = false;
    }
  }

  _onPointerDown(event) {
    const wasLocked = document.pointerLockElement === this.domElement;
    if (event.button === 0 && wasLocked) {
      this._attackPressed = true;
    }
    if (event.button === 0 && !wasLocked) {
      const lock = this.domElement.requestPointerLock?.();
      lock?.catch?.(() => {});
    }
    if (event.button === 0 || event.button === 2) {
      this._isDragging = true;
      this._lastX = event.clientX;
      this._lastY = event.clientY;
    }
  }

  _onPointerMove(event) {
    if (document.pointerLockElement === this.domElement) {
      this._lookDeltaX += event.movementX;
      this._lookDeltaY += event.movementY;
      return;
    }
    if (!this._isDragging) return;
    this._lookDeltaX += event.clientX - this._lastX;
    this._lookDeltaY += event.clientY - this._lastY;
    this._lastX = event.clientX;
    this._lastY = event.clientY;
  }

  _onPointerUp() {
    this._isDragging = false;
  }

  _onWheel(event) {
    event.preventDefault();
    this._wheelDelta += Math.sign(event.deltaY) * Math.min(Math.abs(event.deltaY), 120) * 0.015;
  }

  _onBlur() {
    this.keys.clear();
    this._rightDown = false;
    this._isDragging = false;
    this._sprintBoost = false;
  }

  getMoveAxes() {
    let x = 0;
    let z = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z -= 1;
    return { x, z };
  }

  isBlocking() {
    return this._rightDown || this.keys.has('KeyR');
  }

  isStrafing() {
    return this._rightDown || this.keys.has('KeyR');
  }

  isSprintBoost() {
    return this._sprintBoost;
  }

  isRunning() {
    // correr é o padrão; segure Shift para andar
    return !(this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'));
  }

  consumeCrouchToggle() {
    const v = this._crouchTogglePressed;
    this._crouchTogglePressed = false;
    return v;
  }

  consumeCoverToggle() {
    const v = this._coverTogglePressed;
    this._coverTogglePressed = false;
    return v;
  }

  consumeJump() {
    const jumped = this._jumpPressed;
    this._jumpPressed = false;
    return jumped;
  }

  consumeAttack() {
    const attacked = this._attackPressed;
    this._attackPressed = false;
    return attacked;
  }

  consumeRoll() {
    const rolled = this._rollPressed;
    this._rollPressed = false;
    return rolled;
  }

  consumeToggleCamera() {
    const toggled = this._toggleCameraPressed;
    this._toggleCameraPressed = false;
    return toggled;
  }

  consumeCycleRight() {
    const v = this._cycleRightPressed;
    this._cycleRightPressed = false;
    return v;
  }

  consumeCycleLeft() {
    const v = this._cycleLeftPressed;
    this._cycleLeftPressed = false;
    return v;
  }

  consumeCycleBack() {
    const v = this._cycleBackPressed;
    this._cycleBackPressed = false;
    return v;
  }

  consumeInventoryToggle() {
    const v = this._toggleInventoryPressed;
    this._toggleInventoryPressed = false;
    return v;
  }

  consumeModMenuToggle() {
    const toggled = this._modMenuTogglePressed;
    this._modMenuTogglePressed = false;
    return toggled;
  }

  getCycleEnabled() {
    return this._cycleEnabled;
  }

  getCycleSpeed() {
    return this._cycleSpeed;
  }

  consumeLookDelta() {
    const dx = this._lookDeltaX;
    const dy = this._lookDeltaY;
    this._lookDeltaX = 0;
    this._lookDeltaY = 0;
    return { dx, dy };
  }

  consumeWheelDelta() {
    const delta = this._wheelDelta;
    this._wheelDelta = 0;
    return delta;
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    this.domElement.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    this.domElement.removeEventListener('wheel', this._onWheel);
  }
}