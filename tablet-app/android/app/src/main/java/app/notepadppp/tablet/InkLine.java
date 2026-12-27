package app.notepadppp.tablet;

/**
 * One line of the pen. The same calculations as StrokeBuilder, radiusAt and penPath in
 * src/ink.js: what Android draws under the pen has to look exactly like the line that
 * the page keeps afterwards. tests/ink-java.mjs compares both.
 */
class InkLine {
    /** Receives the outline of a line. */
    interface Outline {
        void moveTo(double x, double y);
        void lineTo(double x, double y);
        void quadTo(double cx, double cy, double x, double y);
        /** Half a circle, clockwise from an angle. */
        void halfCircle(double x, double y, double r, double from);
        void circle(double x, double y, double r);
        void close();
    }

    final String kind;
    final double width, rest, gain, spacing;
    double[] points = new double[3 * 256]; // x, y, pressure
    int count;
    double rawX, rawY;
    private double x, y, vx, vy, pressure, time;

    InkLine(String kind, double width, double rest, double gain, double spacing) {
        this.kind = kind;
        this.width = width;
        this.rest = rest;
        this.gain = gain;
        this.spacing = spacing;
    }

    private void push(double px, double py, double pp) {
        if (points.length < 3 * count + 3) points = java.util.Arrays.copyOf(points, points.length * 2);
        points[3 * count] = px;
        points[3 * count + 1] = py;
        points[3 * count + 2] = pp;
        count++;
    }

    private static double part(double hz, double dt) {
        return 1 / (1 + 1 / (2 * Math.PI * hz * dt));
    }

    void add(double px, double py, double pp, double ms) {
        rawX = px;
        rawY = py;
        if (count == 0) {
            x = px;
            y = py;
            pressure = pp;
            time = ms;
            push(px, py, pp);
            return;
        }
        double dt = Math.max(0.001, Math.min(0.05, (ms - time) / 1000)), steady = part(6, dt);
        vx += ((px - x) / dt - vx) * steady;
        vy += ((py - y) / dt - vy) * steady;
        double follow = part(rest + gain * Math.hypot(vx, vy), dt);
        x += (px - x) * follow;
        y += (py - y) * follow;
        pressure += (pp - pressure) * part(11, dt);
        time = ms;
        if (Math.hypot(points[3 * count - 3] - x, points[3 * count - 2] - y) >= spacing) push(x, y, pressure);
    }

    static double radius(double width, double p, String kind, double dx, double dy) {
        double factor;
        switch (kind) {
            case "liner": factor = 1; break;
            case "quill": factor = (0.24 + 1.06 * Math.abs(dx + dy) * Math.sqrt(0.5)) * (0.8 + 0.4 * p); break;
            case "ball": factor = 0.82 + 0.36 * p; break;
            case "pencil": factor = 0.7 + 0.5 * p; break;
            case "brush": factor = 0.12 + 2.3 * Math.pow(p, 1.4); break;
            default: factor = 0.35 + 1.15 * Math.pow(p, 0.8);
        }
        return Math.max(0.15, (width / 2) * factor);
    }

    /** The points from `from` to the end, followed by where the pen is now and will be next. */
    double[] tail(int from, double[] ahead) {
        int kept = count - from, extra = count > 1 || ahead.length > 0 ? 1 + ahead.length / 2 : 0;
        double[] result = java.util.Arrays.copyOf(java.util.Arrays.copyOfRange(points, 3 * from, 3 * count), 3 * (kept + extra));
        for (int i = 0; i < extra; i++) {
            result[3 * (kept + i)] = i == 0 ? rawX : ahead[2 * i - 2];
            result[3 * (kept + i) + 1] = i == 0 ? rawY : ahead[2 * i - 1];
            result[3 * (kept + i) + 2] = pressure;
        }
        return result;
    }

    private static double bend(double[] p, int i) {
        if (i <= 0 || i >= p.length / 3 - 1) return 0;
        return Math.hypot(p[3 * i - 3] - 2 * p[3 * i] + p[3 * i + 3], p[3 * i - 2] - 2 * p[3 * i + 1] + p[3 * i + 4]) / 8;
    }

    /** More points where a line turns between two samples, see dense() in src/ink.js. */
    double[] dense(double[] p) {
        int n = p.length / 3, size = 3;
        if (n < 3) return p;
        double off = spacing * 0.1 / 0.35;
        double[] out = new double[30 * n];
        System.arraycopy(p, 0, out, 0, 3);
        for (int i = 0; i < n - 1; i++) {
            int at = 3 * i, count = (int) Math.min(10, Math.ceil(Math.sqrt(Math.max(bend(p, i), bend(p, i + 1)) / off)));
            if (count > 1) {
                double ax = p[at], ay = p[at + 1], dx = p[at + 3], dy = p[at + 4], bx = ax, by = ay, cx = dx, cy = dy;
                double d2 = Math.hypot(dx - ax, dy - ay), d1 = i > 0 ? Math.hypot(ax - p[at - 3], ay - p[at - 2]) : 0, d3 = i < n - 2 ? Math.hypot(p[at + 6] - dx, p[at + 7] - dy) : 0;
                if (d1 > 0) {
                    double m = 2 * d1 + 3 * Math.sqrt(d1 * d2) + d2, k = 3 * Math.sqrt(d1) * (Math.sqrt(d1) + Math.sqrt(d2));
                    bx = (d1 * dx - d2 * p[at - 3] + m * ax) / k;
                    by = (d1 * dy - d2 * p[at - 2] + m * ay) / k;
                }
                if (d3 > 0) {
                    double m = 2 * d3 + 3 * Math.sqrt(d3 * d2) + d2, k = 3 * Math.sqrt(d3) * (Math.sqrt(d3) + Math.sqrt(d2));
                    cx = (d3 * ax - d2 * p[at + 6] + m * dx) / k;
                    cy = (d3 * ay - d2 * p[at + 7] + m * dy) / k;
                }
                for (int k = 1; k < count; k++) {
                    double t = (double) k / count, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
                    out[size++] = a * ax + b * bx + c * cx + d * dx;
                    out[size++] = a * ay + b * by + c * cy + d * dy;
                    out[size++] = p[at + 2] + (p[at + 5] - p[at + 2]) * t;
                }
            }
            System.arraycopy(p, at + 3, out, size, 3);
            size += 3;
        }
        return java.util.Arrays.copyOf(out, size);
    }

    /** The pieces of a dashed line, see dashes() in src/ink.js. */
    java.util.List<double[]> dashes(double[] samples) {
        double[] p = dense(samples), piece = new double[p.length + 6];
        double on = 4 * width, off = 3 * width, left = on;
        java.util.List<double[]> pieces = new java.util.ArrayList<>();
        int size = 0;
        boolean drawing = true;
        if (p.length > 0) { System.arraycopy(p, 0, piece, 0, 3); size = 3; }
        for (int i = 3; i < p.length; i += 3) {
            double ax = p[i - 3], ay = p[i - 2], ap = p[i - 1], length = Math.hypot(p[i] - ax, p[i + 1] - ay);
            while (length > left) {
                double t = left / length;
                ax += (p[i] - ax) * t;
                ay += (p[i + 1] - ay) * t;
                ap += (p[i + 2] - ap) * t;
                length -= left;
                if (!drawing) size = 0;
                piece[size++] = ax;
                piece[size++] = ay;
                piece[size++] = ap;
                if (drawing) { pieces.add(java.util.Arrays.copyOf(piece, size)); size = 0; }
                drawing = !drawing;
                left = drawing ? on : off;
            }
            left -= length;
            if (drawing) { System.arraycopy(p, i, piece, size, 3); size += 3; }
        }
        if (drawing && size > 0) pieces.add(java.util.Arrays.copyOf(piece, size));
        return pieces;
    }

    void outline(double[] samples, Outline out) {
        if (!kind.equals("dash")) { outline(samples, kind, out); return; }
        for (double[] piece : dashes(samples)) outline(piece, "liner", out);
    }

    private void outline(double[] samples, String kind, Outline out) {
        double[] p = dense(samples);
        int n = p.length / 3;
        if (n == 0) return;
        if (n == 1) {
            out.circle(p[0], p[1], radius(width, p[2], kind, 1, 0));
            return;
        }
        double[][] left = new double[n][], right = new double[n][];
        double[] radii = new double[n];
        for (int i = 0; i < n; i++) {
            int a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
            double dx = p[3 * b] - p[3 * a], dy = p[3 * b + 1] - p[3 * a + 1], length = Math.hypot(dx, dy);
            if (length == 0) length = 1;
            dx /= length;
            dy /= length;
            double px = p[3 * i], py = p[3 * i + 1], r = radii[i] = radius(width, p[3 * i + 2], kind, dx, dy);
            left[i] = new double[]{px + dy * r, py - dx * r};
            right[n - 1 - i] = new double[]{px - dy * r, py + dx * r}; // already from the end to the start
            if (i > 0 && i < n - 1) {
                double ux = px - p[3 * i - 3], uy = py - p[3 * i - 2], wx = p[3 * i + 3] - px, wy = p[3 * i + 4] - py;
                if (ux * wx + uy * wy < 0.5 * Math.hypot(ux, uy) * Math.hypot(wx, wy)) out.circle(px, py, r);
            }
        }
        double ex = p[3 * n - 3], ey = p[3 * n - 2];
        out.moveTo(left[0][0], left[0][1]);
        side(left, out);
        out.halfCircle(ex, ey, radii[n - 1], Math.atan2(left[n - 1][1] - ey, left[n - 1][0] - ex));
        side(right, out);
        out.halfCircle(p[0], p[1], radii[0], Math.atan2(right[n - 1][1] - p[1], right[n - 1][0] - p[0]));
        out.close();
    }

    /** The middle of the line, for the marker: see steadyEnds() and centerPath() in src/ink.js. */
    void center(double[] p, Outline out) {
        int n = p.length / 3, first = 1, last = n - 2;
        if (n == 0) return;
        double reach = width * 0.4;
        while (first < n && Math.hypot(p[3 * first] - p[0], p[3 * first + 1] - p[1]) < reach) first++;
        while (last > 0 && Math.hypot(p[3 * last] - p[3 * n - 3], p[3 * last + 1] - p[3 * n - 2]) < reach) last--;
        if (first <= last && (first != 1 || last != n - 2)) {
            double[] calm = new double[3 * (last - first + 3)];
            System.arraycopy(p, 0, calm, 0, 3);
            System.arraycopy(p, 3 * first, calm, 3, 3 * (last - first + 1));
            System.arraycopy(p, 3 * n - 3, calm, calm.length - 3, 3);
            p = calm;
            n = p.length / 3;
        }
        out.moveTo(p[0], p[1]);
        for (int i = 1; i < n - 1; i++) out.quadTo(p[3 * i], p[3 * i + 1], (p[3 * i] + p[3 * i + 3]) / 2, (p[3 * i + 1] + p[3 * i + 4]) / 2);
        out.lineTo(p[3 * n - 3] + (n == 1 ? 0.01 : 0), p[3 * n - 2]);
    }

    private static void side(double[][] s, Outline out) {
        for (int i = 1; i < s.length - 1; i++) out.quadTo(s[i][0], s[i][1], (s[i][0] + s[i + 1][0]) / 2, (s[i][1] + s[i + 1][1]) / 2);
        out.lineTo(s[s.length - 1][0], s[s.length - 1][1]);
    }
}
