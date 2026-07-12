import { Locator, Page } from "@playwright/test";

interface Point {
  x: number;
  y: number;
}

/**
 * Generates a path of points representing a human-like mouse movement with a curve.
 * Uses a random control point to create an arc.
 */
export function generateHumanPath(
  start: Point,
  end: Point,
  steps: number,
): Point[] {
  const path: Point[] = [];

  // Random control point deviation
  const deviation = Math.random() * 200 - 100; // +/- 100px deviation

  // Control point somewhere between start and end with deviation
  const cp1 = {
    x: (start.x + end.x) / 2 + deviation,
    y: (start.y + end.y) / 2 + deviation,
  };

  // Quadratic Bezier: B(t) = (1-t)^2 * P0 + 2(1-t)t * P1 + t^2 * P2
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;

    // Applying easing to t to simulate acceleration/deceleration
    // Simple Ease-In-Out approximation: t * t * (3 - 2 * t)
    const easedT = t * t * (3 - 2 * t);

    // Re-calculate t1 based on easedT
    const et = easedT;
    const et1 = 1 - et;

    const x = et1 * et1 * start.x + 2 * et1 * et * cp1.x + et * et * end.x;
    const y = et1 * et1 * start.y + 2 * et1 * et * cp1.y + et * et * end.y;

    path.push({ x, y });
  }

  return path;
}

/**
 * Types text into a locator with human-like variable delays between keystrokes.
 * @param locator Playwright Locator to type into
 * @param text Text to type
 * @param page Playwright Page for waiting
 */
export async function humanType(locator: Locator, text: string, page: Page) {
  // We manually type character by character to vary the speed
  for (const char of text) {
    // Base speed: 50ms - 200ms per key
    const delay = Math.floor(Math.random() * 150) + 50;

    // Occasional longer pause (thinking time or finger adjustment)
    if (Math.random() < 0.1) {
      await page.waitForTimeout(Math.floor(Math.random() * 400) + 200);
    }

    await locator.type(char, { delay: Math.floor(Math.random() * 50) + 10 }); // Variable key press duration
    await page.waitForTimeout(delay);
  }
}
