// Keyboard + mouse input. The game drives with arrows/WASD + Space to
// drift; the title and results screens are clickable with the mouse.
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pressed = new Set(); // keys pressed since last poll (edge)
    this.mouseX = 0;
    this.mouseY = 0;
    this.mouseClicked = false;
    this.clickX = 0;
    this.clickY = 0;
    this.anyGesture = false; // first key/click, used to unlock audio

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
        e.preventDefault();
      }
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
      this.anyGesture = true;
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
    });
    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouseX = ((e.clientX - r.left) / r.width) * canvas.width;
      this.mouseY = ((e.clientY - r.top) / r.height) * canvas.height;
    });
    canvas.addEventListener('mousedown', (e) => {
      const r = canvas.getBoundingClientRect();
      this.clickX = ((e.clientX - r.left) / r.width) * canvas.width;
      this.clickY = ((e.clientY - r.top) / r.height) * canvas.height;
      this.mouseX = this.clickX;
      this.mouseY = this.clickY;
      this.mouseClicked = true;
      this.anyGesture = true;
    });
  }

  down(code) {
    return this.keys.has(code);
  }

  wasPressed(code) {
    return this.pressed.has(code);
  }

  // Steering/brake state for driving.
  drive() {
    const up = this.down('ArrowUp') || this.down('KeyW');
    const downKey = this.down('ArrowDown') || this.down('KeyS');
    const left = this.down('ArrowLeft') || this.down('KeyA');
    const right = this.down('ArrowRight') || this.down('KeyD');
    return {
      throttle: up,
      brake: downKey,
      steer: (left ? -1 : 0) + (right ? 1 : 0),
      drift: this.down('Space'),
    };
  }

  // True once if the mouse was clicked inside the rect this frame.
  clickedIn(x, y, w, h) {
    if (!this.mouseClicked) return false;
    return this.clickX >= x && this.clickX <= x + w && this.clickY >= y && this.clickY <= y + h;
  }

  hoverIn(x, y, w, h) {
    return this.mouseX >= x && this.mouseX <= x + w && this.mouseY >= y && this.mouseY <= y + h;
  }

  endFrame() {
    this.pressed.clear();
    this.mouseClicked = false;
  }
}
