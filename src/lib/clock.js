export class Clock {
  #fixedTime = null;

  /**
   * Return the current Date (real system time or frozen/advanced test time).
   * @returns {Date}
   */
  now() {
    return this.#fixedTime !== null ? new Date(this.#fixedTime) : new Date();
  }

  /**
   * Return ISO string of current time.
   * @returns {string}
   */
  toISOString() {
    return this.now().toISOString();
  }

  /**
   * Freeze the clock at a specific date or timestamp.
   * @param {string|number|Date} time 
   */
  set(time) {
    this.#fixedTime = time instanceof Date ? time.getTime() : new Date(time).getTime();
  }

  /**
   * Advance the frozen clock by milliseconds.
   * @param {number} ms 
   */
  advance(ms) {
    const current = this.now().getTime();
    this.#fixedTime = current + ms;
  }

  /**
   * Reset the clock back to real system time.
   */
  reset() {
    this.#fixedTime = null;
  }
}

export const systemClock = new Clock();
