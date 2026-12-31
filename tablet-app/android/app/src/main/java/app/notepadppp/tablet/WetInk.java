package app.notepadppp.tablet;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.view.MotionEvent;
import android.view.PointerIcon;
import android.view.View;
import android.widget.FrameLayout;

import androidx.input.motionprediction.MotionEventPredictor;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * The line under the pen, drawn by Android itself. The page needs several pictures until
 * a line shows up; this view lies above it and shows the line with the next one. When the
 * page has drawn the finished line, the one here disappears.
 */
@SuppressLint("ViewConstructor")
class WetInk extends View {
    /** Holds the page and the ink above it, and lets the ink see every touch first. */
    @SuppressLint("ViewConstructor")
    static class Frame extends FrameLayout {
        final WetInk ink;
        /** Whether a mark is shown where a pen is that does not touch the screen. */
        boolean pointer;

        Frame(Context context, View page) {
            super(context);
            ink = new WetInk(context);
            addView(page);
            addView(ink);
        }

        @Override
        public boolean dispatchTouchEvent(MotionEvent event) {
            int tool = event.getToolType(event.getActionIndex());
            // Movements of the pen come at once, not collected for the next picture
            if (event.getActionMasked() == MotionEvent.ACTION_DOWN && (tool == MotionEvent.TOOL_TYPE_STYLUS || tool == MotionEvent.TOOL_TYPE_ERASER)) requestUnbufferedDispatch(event);
            ink.watch(event);
            return super.dispatchTouchEvent(event);
        }

        @Override
        public PointerIcon onResolvePointerIcon(MotionEvent event, int index) {
            int tool = index >= 0 && index < event.getPointerCount() ? event.getToolType(index) : MotionEvent.TOOL_TYPE_UNKNOWN;
            if (!pointer && (tool == MotionEvent.TOOL_TYPE_STYLUS || tool == MotionEvent.TOOL_TYPE_ERASER)) return PointerIcon.getSystemIcon(getContext(), PointerIcon.TYPE_NULL);
            return super.onResolvePointerIcon(event, index);
        }
    }

    private static final int SETTLE = 24; // points that are drawn once and kept
    private static final int LATEST = 1500; // ms after which a line goes even if the page says nothing

    /** How the pen draws at the moment, as the page wants it. */
    private static class Style {
        boolean on, ahead, round;
        String kind = "fountain", touch = "normal";
        double width, rest, gain, spacing, sense = 1;
        int color, paperColor, alpha;
        final List<RectF> papers = new ArrayList<>(); // white pieces of PDFs on a dark table
        RectF region = new RectF();
        final List<RectF> holes = new ArrayList<>();
    }

    private static class Stroke {
        final InkLine line;
        final Style style;
        final List<Path> settled = new ArrayList<>();
        final Path tail = new Path();
        final RectF box = new RectF(); // where it is, without its width
        int fixed, color, boxed;
        boolean finished;

        Stroke(Style style) {
            this.style = style;
            line = new InkLine(style.kind, style.width, style.rest, style.gain, style.spacing);
        }

        void include(double x, double y) {
            if (boxed++ == 0) box.set((float) x, (float) y, (float) x, (float) y);
            else box.union((float) x, (float) y);
        }
    }

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final MotionEventPredictor predictor = MotionEventPredictor.newInstance(this);
    private final List<Stroke> strokes = new ArrayList<>(); // oldest first
    private Style style = new Style();
    private Stroke active;
    private int pointer = -1;

    WetInk(Context context) {
        super(context);
        setWillNotDraw(false);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    private static RectF rect(JSONArray a) throws JSONException {
        return new RectF((float) a.getDouble(0), (float) a.getDouble(1), (float) a.getDouble(2), (float) a.getDouble(3));
    }

    void setStyle(String json) {
        Style next = new Style();
        try {
            JSONObject o = new JSONObject(json);
            next.on = o.getBoolean("on");
            if (next.on) {
                next.kind = o.getString("kind");
                next.touch = o.getString("touch");
                next.width = o.getDouble("width");
                next.sense = o.getDouble("sense");
                next.ahead = o.getBoolean("ahead");
                next.round = o.getString("tip").equals("round");
                next.rest = o.getDouble("rest");
                next.gain = o.getDouble("gain");
                next.spacing = o.getDouble("spacing");
                next.color = Color.parseColor(o.getString("color"));
                next.paperColor = Color.parseColor(o.getString("paperColor"));
                JSONArray papers = o.getJSONArray("papers");
                for (int i = 0; i < papers.length(); i++) next.papers.add(rect(papers.getJSONArray(i)));
                next.alpha = (int) Math.round(255 * o.getDouble("alpha"));
                next.region = rect(o.getJSONArray("region"));
                JSONArray holes = o.getJSONArray("holes");
                for (int i = 0; i < holes.length(); i++) next.holes.add(rect(holes.getJSONArray(i)));
            }
        } catch (JSONException | IllegalArgumentException e) {
            next.on = false; // the page draws by itself then
        }
        style = next;
    }

    void watch(MotionEvent event) {
        predictor.record(event);
        int index = event.getActionIndex();
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
            case MotionEvent.ACTION_POINTER_DOWN:
                if (active == null && event.getToolType(index) == MotionEvent.TOOL_TYPE_STYLUS && wanted(event, index)) {
                    pointer = event.getPointerId(index);
                    active = new Stroke(style);
                    active.color = style.color;
                    for (RectF paper : style.papers) if (paper.contains(event.getX(index), event.getY(index))) active.color = style.paperColor;
                    strokes.add(active);
                    active.line.add(event.getX(index), event.getY(index), pressure(event.getPressure(index)), event.getEventTime());
                    active.include(event.getX(index), event.getY(index));
                    render(null);
                }
                break;
            case MotionEvent.ACTION_MOVE:
                int i = event.findPointerIndex(pointer);
                if (active == null || i < 0) break;
                for (int k = 0; k < event.getHistorySize(); k++) {
                    active.line.add(event.getHistoricalX(i, k), event.getHistoricalY(i, k), pressure(event.getHistoricalPressure(i, k)), event.getHistoricalEventTime(k));
                    active.include(event.getHistoricalX(i, k), event.getHistoricalY(i, k));
                }
                active.line.add(event.getX(i), event.getY(i), pressure(event.getPressure(i)), event.getEventTime());
                active.include(event.getX(i), event.getY(i));
                render(active.style.ahead ? predictor.predict() : null);
                break;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_POINTER_UP:
                if (active == null || event.getPointerId(index) != pointer) break;
                active.line.rawX = event.getX(index);
                active.line.rawY = event.getY(index);
                active.include(active.line.rawX, active.line.rawY);
                render(null);
                Stroke done = active;
                done.finished = true;
                active = null;
                pointer = -1;
                postDelayed(() -> remove(done), LATEST);
                break;
            case MotionEvent.ACTION_CANCEL:
                stop();
                break;
            default:
        }
    }

    private boolean wanted(MotionEvent event, int index) {
        float x = event.getX(index), y = event.getY(index);
        // With the button of the pen pressed it is a lasso, not a pen
        if (!style.on || (event.getButtonState() & (MotionEvent.BUTTON_STYLUS_PRIMARY | MotionEvent.BUTTON_STYLUS_SECONDARY)) != 0 || !style.region.contains(x, y)) return false;
        for (RectF hole : style.holes) if (hole.contains(x, y)) return false;
        return true;
    }

    /** As in Editor.pressure(). */
    private double pressure(double p) {
        double felt = style.touch.equals("off") || p <= 0 ? 0.5 : Math.pow(Math.min(1, p), style.touch.equals("soft") ? 0.62 : style.touch.equals("firm") ? 1.55 : 1);
        return 0.5 + (felt - 0.5) * style.sense;
    }

    private void render(MotionEvent next) {
        InkLine line = active.line;
        double[] ahead = {};
        if (next != null) {
            int i = next.findPointerIndex(pointer);
            if (i >= 0) {
                double x = next.getX(i), y = next.getY(i), dx = x - line.rawX, dy = y - line.rawY, far = Math.hypot(dx, dy), reach = 12 * getResources().getDisplayMetrics().density;
                // Only straight on: at turns a guess would show a tip that has to be taken back
                int n = line.count - 1;
                double ux = n > 0 ? line.rawX - line.points[3 * n - 3] : 0, uy = n > 0 ? line.rawY - line.points[3 * n - 2] : 0;
                if (far > 0.5 && far < reach && ux * dx + uy * dy > 0.9 * far * Math.hypot(ux, uy)) {
                    ahead = new double[]{x, y};
                    active.include(x, y);
                }
            }
            next.recycle();
        }
        if (line.kind.equals("marker")) {
            active.tail.rewind();
            line.center(line.tail(0, ahead), new IntoPath(active.tail));
            invalidate();
            return;
        }
        while (!line.kind.equals("dash") && line.count - active.fixed > SETTLE * 2) {
            // Pieces overlap by some points, so that no seam can be seen
            int from = Math.max(0, active.fixed - 3), to = active.fixed + SETTLE + 1;
            Path piece = new Path();
            line.outline(java.util.Arrays.copyOfRange(line.points, 3 * from, 3 * to), new IntoPath(piece));
            active.settled.add(piece);
            active.fixed += SETTLE;
        }
        active.tail.rewind();
        line.outline(line.tail(Math.max(0, active.fixed - 3), ahead), new IntoPath(active.tail));
        invalidate();
    }

    /** The page has drawn the oldest finished line (or does not want it). */
    void done() {
        for (Stroke stroke : strokes) {
            if (stroke.finished) {
                remove(stroke);
                return;
            }
        }
    }

    /** The line becomes something else, such as a clean shape: the page goes on alone. */
    void stop() {
        if (active != null) remove(active);
        active = null;
        pointer = -1;
    }

    private void remove(Stroke stroke) {
        if (strokes.remove(stroke)) invalidate();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        for (Stroke stroke : strokes) {
            boolean see = stroke.style.alpha < 255; // as a whole, or overlaps would show
            // Only as large as the line: a layer of the whole screen would cost time in every picture
            float room = (float) stroke.style.width * 2 + 16;
            int layer = see ? canvas.saveLayerAlpha(stroke.box.left - room, stroke.box.top - room, stroke.box.right + room, stroke.box.bottom + room, stroke.style.alpha) : 0;
            paint.setColor(stroke.color);
            boolean marker = stroke.line.kind.equals("marker");
            paint.setStyle(marker ? Paint.Style.STROKE : Paint.Style.FILL);
            paint.setStrokeWidth(marker ? (float) stroke.style.width : 0);
            paint.setStrokeJoin(Paint.Join.ROUND);
            paint.setStrokeCap(stroke.style.round ? Paint.Cap.ROUND : Paint.Cap.BUTT);
            for (Path piece : stroke.settled) canvas.drawPath(piece, paint);
            canvas.drawPath(stroke.tail, paint);
            if (see) canvas.restoreToCount(layer);
        }
    }

    private static class IntoPath implements InkLine.Outline {
        private final Path path;
        private final RectF box = new RectF();

        IntoPath(Path path) {
            this.path = path;
        }

        @Override public void moveTo(double x, double y) { path.moveTo((float) x, (float) y); }
        @Override public void lineTo(double x, double y) { path.lineTo((float) x, (float) y); }
        @Override public void quadTo(double cx, double cy, double x, double y) { path.quadTo((float) cx, (float) cy, (float) x, (float) y); }
        @Override public void circle(double x, double y, double r) { path.addCircle((float) x, (float) y, (float) r, Path.Direction.CW); }
        @Override public void close() { path.close(); }

        @Override
        public void halfCircle(double x, double y, double r, double from) {
            box.set((float) (x - r), (float) (y - r), (float) (x + r), (float) (y + r));
            path.arcTo(box, (float) Math.toDegrees(from), 180);
        }
    }
}
