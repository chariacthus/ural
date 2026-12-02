/*
 * Small points of light: the dots of the key breaking apart at the start,
 * and the very faint motes at dawn. This is the only part of the intro that
 * is redrawn every frame, so it is kept small: one canvas no bigger than the
 * area the sparks can reach, and at most a few dozen circles.
 */

export type Spark = {
  x: number;
  y: number;
  /** Pixels per second. */
  vx: number;
  vy: number;
  radius: number;
  /** Seconds the spark lives. */
  life: number;
  /** Seconds before it appears. */
  delay: number;
  /** Its strongest opacity. */
  peak: number;
  /** "fade": brightest at birth. "swell": fades in, then out. */
  shape: "fade" | "swell";
  /** The share of its speed it keeps each second. */
  keep: number;
};

export class SparkField {
  readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D | null;
  private sparks: (Spark & { age: number })[] = [];
  private dirty = false;

  constructor(
    private readonly left: number,
    private readonly top: number,
    private readonly width: number,
    private readonly height: number,
    private readonly ratio: number,
    private readonly rgb: string,
  ) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = Math.max(1, Math.round(width * ratio));
    this.canvas.height = Math.max(1, Math.round(height * ratio));
    this.canvas.setAttribute("aria-hidden", "true");
    this.canvas.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px;pointer-events:none`;
    this.context = this.canvas.getContext("2d");
  }

  add(spark: Spark): void {
    this.sparks.push({ ...spark, age: -spark.delay });
  }

  /** Moves every spark on by `seconds` and repaints. Costs nothing while there are none. */
  step(seconds: number): void {
    const context = this.context;
    if (!context || (this.sparks.length === 0 && !this.dirty)) return;

    context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    context.clearRect(0, 0, this.width, this.height);
    this.dirty = this.sparks.length > 0;

    context.fillStyle = `rgb(${this.rgb})`;
    for (const spark of this.sparks) {
      spark.age += seconds;
      if (spark.age < 0) continue;
      const slow = spark.keep ** seconds;
      spark.vx *= slow;
      spark.vy *= slow;
      spark.x += spark.vx * seconds;
      spark.y += spark.vy * seconds;

      const spent = Math.min(1, spark.age / spark.life);
      const strength = spark.shape === "fade" ? (1 - spent) ** 1.5 : Math.sin(Math.PI * spent);
      context.globalAlpha = spark.peak * strength;
      context.beginPath();
      context.arc(
        spark.x - this.left,
        spark.y - this.top,
        spark.radius * (spark.shape === "fade" ? 1 - 0.5 * spent : 1),
        0,
        Math.PI * 2,
      );
      context.fill();
    }
    context.globalAlpha = 1;
    this.sparks = this.sparks.filter((spark) => spark.age < spark.life);
  }
}
