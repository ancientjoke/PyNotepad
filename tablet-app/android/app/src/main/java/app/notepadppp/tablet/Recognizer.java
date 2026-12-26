package app.notepadppp.tablet;

import com.google.mlkit.common.MlKitException;
import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.common.model.RemoteModelManager;
import com.google.mlkit.vision.digitalink.DigitalInkRecognition;
import com.google.mlkit.vision.digitalink.DigitalInkRecognitionModel;
import com.google.mlkit.vision.digitalink.DigitalInkRecognitionModelIdentifier;
import com.google.mlkit.vision.digitalink.DigitalInkRecognizer;
import com.google.mlkit.vision.digitalink.DigitalInkRecognizerOptions;
import com.google.mlkit.vision.digitalink.Ink;
import com.google.mlkit.vision.digitalink.RecognitionContext;
import com.google.mlkit.vision.digitalink.WritingArea;

import org.json.JSONArray;
import org.json.JSONException;

import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;

/** Reads handwriting on the tablet itself. Only the language data comes from the internet, once. */
class Recognizer {
    interface Reply {
        void send(String id, boolean ok, String value);
    }

    private final Reply reply;
    private String current;
    private DigitalInkRecognizer recognizer;

    Recognizer(Reply reply) {
        this.reply = reply;
    }

    private static DigitalInkRecognitionModel modelOf(String language) throws MlKitException {
        DigitalInkRecognitionModelIdentifier identifier = DigitalInkRecognitionModelIdentifier.fromLanguageTag(language);
        if (identifier == null) throw new MlKitException("This language is not supported.", MlKitException.NOT_FOUND);
        return DigitalInkRecognitionModel.builder(identifier).build();
    }

    /** [["en-US", "English (United States)"], ...] in the order of their names. */
    String languages() {
        Map<String, String> names = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        for (DigitalInkRecognitionModelIdentifier identifier : DigitalInkRecognitionModelIdentifier.allModelIdentifiers()) {
            String tag = identifier.getLanguageTag();
            if (tag.startsWith("zxx") || tag.contains("-x-")) continue; // emojis, shapes and gestures
            names.put(Locale.forLanguageTag(tag).getDisplayName(), tag);
        }
        JSONArray list = new JSONArray();
        names.forEach((name, tag) -> list.put(new JSONArray().put(tag).put(name)));
        return list.toString();
    }

    void isReady(String id, String language) {
        try {
            RemoteModelManager.getInstance().isModelDownloaded(modelOf(language))
                    .addOnSuccessListener(there -> reply.send(id, true, there ? "yes" : "no"))
                    .addOnFailureListener(e -> reply.send(id, false, e.getMessage()));
        } catch (MlKitException | RuntimeException e) {
            reply.send(id, false, e.getMessage());
        }
    }

    void download(String id, String language) {
        try {
            RemoteModelManager.getInstance().download(modelOf(language), new DownloadConditions.Builder().build())
                    .addOnSuccessListener(nothing -> reply.send(id, true, ""))
                    .addOnFailureListener(e -> reply.send(id, false, "The download failed. Is the tablet online?"));
        } catch (MlKitException | RuntimeException e) {
            reply.send(id, false, e.getMessage());
        }
    }

    synchronized void recognize(String id, String language, String strokes, float height) {
        try {
            if (!language.equals(current)) {
                close();
                recognizer = DigitalInkRecognition.getClient(DigitalInkRecognizerOptions.builder(modelOf(language)).build());
                current = language;
            }
            Ink.Builder ink = Ink.builder();
            float right = 1;
            JSONArray list = new JSONArray(strokes);
            for (int i = 0; i < list.length(); i++) {
                Ink.Stroke.Builder stroke = Ink.Stroke.builder();
                JSONArray points = list.getJSONArray(i);
                for (int j = 0; j < points.length(); j++) {
                    float x = (float) points.getJSONArray(j).getDouble(0), y = (float) points.getJSONArray(j).getDouble(1);
                    right = Math.max(right, x);
                    stroke.addPoint(Ink.Point.create(x, y));
                }
                ink.addStroke(stroke.build());
            }
            RecognitionContext context = RecognitionContext.builder().setPreContext("").setWritingArea(new WritingArea(right, Math.max(1, height))).build();
            recognizer.recognize(ink.build(), context)
                    .addOnSuccessListener(result -> {
                        JSONArray texts = new JSONArray(); // the most likely one first
                        result.getCandidates().stream().limit(6).forEach(candidate -> texts.put(candidate.getText()));
                        reply.send(id, true, texts.toString());
                    })
                    .addOnFailureListener(e -> reply.send(id, false, e.getMessage()));
        } catch (MlKitException | JSONException | RuntimeException e) {
            reply.send(id, false, e.getMessage());
        }
    }

    synchronized void close() {
        if (recognizer != null) recognizer.close();
        recognizer = null;
        current = null;
    }
}
