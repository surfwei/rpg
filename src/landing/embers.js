/* Rising embers behind the landing page. Skipped when the visitor prefers reduced motion. */
/**
 * Start the canvas backdrop unless reduced motion is requested.
 * @param {HTMLCanvasElement | null} canvas Mounted decorative canvas.
 * @returns {(() => void) | undefined} Stop drawing and detach resize handling.
 */
export function startEmbers(canvas) {
  if (!canvas || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  /** @type {CanvasRenderingContext2D | null} */
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  /** Current viewport width in CSS pixels. */
  let width = 0;
  /** Current viewport height in CSS pixels. */
  let height = 0;
  /** Embers moving through the viewport. */
  let particles = [];
  /** Scheduled animation frame, cancelled on unmount. */
  let frameId = 0;

  /** Resizes the canvas and redistributes the embers. */
  function resize() {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
    /** Density-limited ember count. */
    const count = Math.min(70, Math.round(width / 22));
    particles = Array.from({ length: count }, () => spawn(true));
  }

  /** Creates an ember at the bottom or at a random point in the viewport.
   * @param {boolean} anywhere Whether to start anywhere in the viewport.
   */
  function spawn(anywhere) {
    return {
      x: Math.random() * width,
      y: anywhere ? Math.random() * height : height + 10,
      size: Math.random() * 2.2 + 0.6,
      speed: Math.random() * 0.5 + 0.2,
      drift: (Math.random() - 0.5) * 0.4,
      life: Math.random() * 0.6 + 0.3,
      phase: Math.random() * Math.PI * 2,
    };
  }

  /** Draws and advances the animation.
   * @param {number} t Animation frame timestamp in milliseconds.
   */
  function frame(t) {
    ctx.clearRect(0, 0, width, height);
    particles.forEach(
      /** Advances one ember. */ (p, i) => {
        p.y -= p.speed;
        p.x += p.drift + Math.sin(t / 1500 + p.phase) * 0.25;
        if (p.y < -10) particles[i] = spawn(false);
        /** Opacity after applying the ember's flicker. */
        const alpha = p.life * (0.4 + 0.6 * Math.abs(Math.sin(t / 900 + p.phase)));
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(240, 180, 80, ${alpha})`;
        ctx.shadowColor = "rgba(240, 150, 40, 0.8)";
        ctx.shadowBlur = 8;
        ctx.fill();
      },
    );
    frameId = requestAnimationFrame(frame);
  }

  window.addEventListener("resize", resize);
  resize();
  frameId = requestAnimationFrame(frame);
  return /** Release the canvas effects when the landing view is removed. */ () => {
    cancelAnimationFrame(frameId);
    window.removeEventListener("resize", resize);
  };
}
