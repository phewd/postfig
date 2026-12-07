/**
 * ToneRowMatrix — 12×12 tone-row matrix for twelve-tone composition.
 *
 * Internal storage: numbers 0–11
 * External interface: strings using 0-9, t (10), e (11)
 *
 * Handles:
 *   xp00–xp11  horizontal rows,  left → right   (Prime)
 *   xr00–xr11  horizontal rows,  right ← left    (Retrograde)
 *   yp00–yp11  vertical columns, top → bottom    (Inversion)
 *   yr00–yr11  vertical columns, bottom → top    (Retrograde Inversion)
 */
class ToneRowMatrix {

    constructor(primeRow = null) {
        this.SIZE = 12;
        this.matrix = [];

        if (primeRow !== null) {
            const numeric = this.parseToneSequence(primeRow);
            this.validateRow(numeric);
            this.buildMatrix(numeric);
        } else {
            this.buildMatrix(this.randomRow());
        }
    }

    // ── conversion helpers ──────────────────────────────────────

    /** String "012…te" → [0,1,2,…,10,11]. Also accepts numeric arrays. */
    parseToneSequence(seq) {
        if (typeof seq === 'string') {
            return seq.split('').map(ch => {
                if (ch >= '0' && ch <= '9') return parseInt(ch, 10);
                if (ch === 't' || ch === 'T') return 10;
                if (ch === 'e' || ch === 'E') return 11;
                throw new Error(`Invalid tone character "${ch}"`);
            });
        }
        return seq.map(n => ((n % 12) + 12) % 12);
    }

    /** [0,1,2,…,10,11] → "012…te" */
    toToneSequence(arr) {
        return arr.map(n => {
            n = ((n % 12) + 12) % 12;
            return n < 10 ? String(n) : n === 10 ? 't' : 'e';
        }).join('');
    }

    /** Throw if array isn't a valid 12-tone row (all 12 pitch classes). */
    validateRow(numeric) {
        if (numeric.length !== 12)
            throw new Error(`Expected 12 tones, got ${numeric.length}`);
        const seen = new Set();
        for (const n of numeric) {
            if (n < 0 || n > 11 || !Number.isInteger(n))
                throw new Error(`Invalid pitch class: ${n}`);
            if (seen.has(n))
                throw new Error(`Duplicate pitch class: ${n}`);
            seen.add(n);
        }
    }

    /** Fisher-Yates shuffle of [0..11]. */
    randomRow() {
        const a = Array.from({ length: 12 }, (_, i) => i);
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    }

    // ── core matrix construction ─────────────────────────────────

    /**
     * Standard twelve-tone matrix.
     *
     *   matrix[i][j] = (P0[j] - P0[i] + P0[0]) mod 12
     *
     * Row 0 = original prime row (unmodified).
     * Column 0 = inversion of prime row (starting on same pitch as P0[0]).
     * Each row i (left→right) = P_i  (prime transposed to start on I0[i]).
     * Each col j (top→bottom) = I_j  (inversion transposed to start on P0[j]).
     */
    buildMatrix(primeRow) {
        const P = primeRow.map(n => ((n % 12) + 12) % 12);
        const p0 = P[0];

        this.matrix = [];
        for (let i = 0; i < 12; i++) {
            const row = [];
            for (let j = 0; j < 12; j++) {
                row.push(((P[j] - P[i] + p0) % 12 + 12) % 12);
            }
            this.matrix.push(row);
        }
    }

    // ── raw access ──────────────────────────────────────────────

    getRow(index) {
        if (index < 0 || index > 11) throw new Error(`Row ${index} out of bounds`);
        return [...this.matrix[index]];                 // returns numeric array
    }

    getColumn(index) {
        if (index < 0 || index > 11) throw new Error(`Column ${index} out of bounds`);
        return this.matrix.map(row => row[index]);       // returns numeric array
    }

    getCellValue(row, col) {
        if (row < 0 || row > 11 || col < 0 || col > 11)
            throw new Error(`Cell (${row},${col}) out of bounds`);
        return this.matrix[row][col];
    }

    getRawMatrix() {
        return this.matrix.map(r => [...r]);
    }

    getPrimeRow() {
        return [...this.matrix[0]];
    }

    // ── handle system ───────────────────────────────────────────

    /**
     * Parse a handle name into its components.
     * @returns {{axis:'x'|'y', dir:'p'|'r', index:number}}
     */
    static parseHandle(name) {
        const m = name.match(/^([xy])([pr])(\d{2})$/);
        if (!m) throw new Error(`Bad handle "${name}". Expected (x|y)(p|r)NN, e.g. xp05`);
        return { axis: m[1], dir: m[2], index: parseInt(m[3], 10) };
    }

    static formatHandle(axis, dir, index) {
        return `${axis}${dir}${String(index).padStart(2, '0')}`;
    }

    /**
     * Read a handle as a tone-sequence string.
     *
     *   xp03  → row 3 left→right
     *   xr03  → row 3 right→left
     *   yp07  → col 7 top→bottom
     *   yr07  → col 7 bottom→top
     */
    readHandle(name) {
        const { axis, dir, index } = ToneRowMatrix.parseHandle(name);
        let values;

        if (axis === 'x') {
            values = this.getRow(index);
            if (dir === 'r') values.reverse();
        } else {
            values = this.getColumn(index);
            if (dir === 'r') values.reverse();
        }
        return this.toToneSequence(values);
    }

    /**
     * Read a handle as a numeric array (for further processing).
     */
    readHandleNumeric(name) {
        const { axis, dir, index } = ToneRowMatrix.parseHandle(name);
        let values;
        if (axis === 'x') {
            values = this.getRow(index);
            if (dir === 'r') values.reverse();
        } else {
            values = this.getColumn(index);
            if (dir === 'r') values.reverse();
        }
        return values;
    }

    /**
     * Create a chainable Handle object.
     * Supports .get(), .getNumeric(), .next(), .prev(), .flip(), .cross().
     */
    handle(name) {
        const { axis, dir, index } = ToneRowMatrix.parseHandle(name);

        const self = this;

        return {
            name,
            axis,
            dir,
            index,

            get() {
                return self.readHandle(ToneRowMatrix.formatHandle(axis, dir, index));
            },

            getNumeric() {
                return self.readHandleNumeric(ToneRowMatrix.formatHandle(axis, dir, index));
            },

            next(step = 1) {
                let n = (index + step) % 12;
                if (n < 0) n += 12;
                return self.handle(ToneRowMatrix.formatHandle(axis, dir, n));
            },

            prev(step = 1) {
                return this.next(-step);
            },

            /** Flip direction p↔r on same axis/index. */
            flip() {
                return self.handle(ToneRowMatrix.formatHandle(
                    axis, dir === 'p' ? 'r' : 'p', index));
            },

            /** Switch axis x↔y, keep direction and index. */
            cross() {
                return self.handle(ToneRowMatrix.formatHandle(
                    axis === 'x' ? 'y' : 'x', dir, index));
            },

            toString() {
                return ToneRowMatrix.formatHandle(axis, dir, index);
            }
        };
    }

    // ── serialization ──────────────────────────────────────────

    toJSON() {
        return { primeRow: this.toToneSequence(this.matrix[0]), data: this.getRawMatrix() };
    }

    static fromJSON(json) {
        const inst = Object.create(ToneRowMatrix.prototype);
        inst.SIZE = 12;
        inst.matrix = json.data;
        return inst;
    }

    // ── pretty-print ───────────────────────────────────────────

    toString() {
        const f = n => { n = ((n % 12) + 12) % 12; return n < 10 ? String(n) : n === 10 ? 't' : 'e'; };
        let s = '';
        // header
        s += '   ';
        for (let c = 0; c < 12; c++) s += ' ' + f(this.matrix[0][c]);
        s += '\n';
        // rows
        for (let r = 0; r < 12; r++) {
            s += ' ' + f(this.matrix[r][0]) + ' ';
            for (let c = 0; c < 12; c++) s += ' ' + f(this.matrix[r][c]);
            s += '\n';
        }
        return s.trim();
    }
}

// ── module exports ─────────────────────────────────────────────
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ToneRowMatrix };
}
