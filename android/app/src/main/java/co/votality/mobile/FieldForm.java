package co.votality.mobile;

import static co.votality.mobile.MainActivity.*;

import android.Manifest;
import android.app.*;
import android.content.pm.PackageManager;
import android.location.*;
import android.os.*;
import android.text.InputType;
import android.widget.*;

import java.time.Instant;
import java.util.*;
import org.json.*;

final class FieldForm {
    private final MainActivity ui;
    private Location point;
    private LocationListener listener;

    FieldForm(MainActivity ui) { this.ui = ui; }

    private interface Answer { Object read(); }

    void show(JSONObject template) {
        ui.frame("Nueva encuesta", template.optString("nombre", "Formulario de la campaña"));
        LinkedHashMap<String, Answer> answers = new LinkedHashMap<>();
        Set<String> required = new HashSet<>();
        JSONArray fields = template.optJSONArray("campos");
        if (fields == null) {
            ui.message("Actualiza el formulario antes de encuestar.");
            ui.button("Volver", false, ui::fieldHome);
            return;
        }
        for (int i = 0; i < fields.length(); i++) {
            JSONObject field = fields.optJSONObject(i);
            if (field == null) continue;
            String id = field.optString("id");
            String type = field.optString("tipo", field.optString("type", "text"));
            if (field.optBoolean("obligatorio") || "nombre".equals(id)) required.add(id);
            String label = field.optString("label", id) + (required.contains(id) ? " *" : " (opcional)");
            switch (type) {
                case "boolean": answers.put(id, choice(label, new String[]{"Sí", "No"}, true)); break;
                case "select": case "radio": answers.put(id, choice(label, options(field), false)); break;
                case "checkbox": answers.put(id, multiple(label, options(field))); break;
                case "date": answers.put(id, date(label)); break;
                default:
                    int kind = "number".equals(type) ? InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL | InputType.TYPE_NUMBER_FLAG_SIGNED
                            : "cedula".equals(id) ? InputType.TYPE_CLASS_NUMBER : TEXT;
                    EditText entry = ui.input(label, kind, "nombre".equals(id) ? 180 : 300);
                    answers.put(id, () -> value(entry));
            }
        }

        TextView location = ui.text("GPS opcional", 15, MUTED);
        location.setAccessibilityLiveRegion(android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE);
        ui.button("Usar mi ubicación", false, () -> locate(location));
        ui.add(location, 6);
        ui.button("Leer la autorización", false, () -> new AlertDialog.Builder(ui).setTitle("Uso de datos")
                .setMessage(template.optString("clausula_habeas_data")).setPositiveButton("Cerrar", null).show());
        CheckBox consent = new CheckBox(ui);
        consent.setText("La persona autoriza el uso de sus datos");
        consent.setTextColor(WHITE);
        consent.setMinHeight(ui.dp(50));
        ui.add(consent, 8);
        ui.button("Guardar encuesta", true, () -> save(template, answers, required, consent));
        ui.button("Cancelar", false, this::confirmDiscard);
    }

    private void save(JSONObject template, LinkedHashMap<String, Answer> answers, Set<String> required, CheckBox consent) {

        if (!consent.isChecked()) { ui.message("Marca la autorización para guardar."); return; }
        try {
            JSONObject data = new JSONObject();
            JSONObject labels = new JSONObject();
            JSONArray fields = template.getJSONArray("campos");
            for (int i = 0; i < fields.length(); i++) {
                JSONObject field = fields.getJSONObject(i);
                labels.put(field.getString("id"), field.getString("label"));
            }
            for (Map.Entry<String, Answer> answer : answers.entrySet()) {
                Object answerValue = answer.getValue().read();
                if (answerValue != null && !"".equals(answerValue) &&
                        (!(answerValue instanceof JSONArray) || ((JSONArray) answerValue).length() > 0)) {
                    data.put(answer.getKey(), answerValue);
                } else if (required.contains(answer.getKey())) {
                    ui.message("Completa las preguntas marcadas con *.");
                    return;
                }
            }
            JSONObject item = pair("id", UUID.randomUUID().toString(), "name", data.getString("nombre"),
                    "cedula", data.optString("cedula"), "address", data.optString("direccion"),
                    "habeasDataAceptado", true, "plantillaId", template.getString("id"),
                    "answers", data, "questionLabels", labels, "createdAt", Instant.now().toString());
            if (point != null) {
                item.put("lat", point.getLatitude()).put("lng", point.getLongitude())
                        .put("fuente", "gps").put("nivel_precision", point.getAccuracy() <= 20 ? "EXACTA" : "APROXIMADA");
            }
            ui.saveSurvey(item);
            stopLocation();
            ui.fieldHome();
            ui.message("Encuesta guardada en este teléfono.");
        } catch (Exception error) {
            ui.message("No se pudo guardar. Revisa el espacio disponible.");
        }
    }

    void confirmDiscard() {
        new AlertDialog.Builder(ui).setTitle("¿Salir de esta encuesta?")
                .setMessage("Los cambios sin guardar se perderán.").setNegativeButton("Seguir aquí", null)
                .setPositiveButton("Salir", (d, w) -> { stopLocation(); ui.fieldHome(); }).show();
    }

    private String[] options(JSONObject field) {
        JSONArray values = field.optJSONArray("opciones");
        if (values == null) return new String[0];
        String[] result = new String[values.length()];
        for (int i = 0; i < values.length(); i++) result[i] = values.optString(i);
        return result;
    }

    private Answer choice(String label, String[] options, boolean yesNo) {
        ui.add(ui.text(label, 14, WHITE), 14);
        String[] captions = new String[options.length + 1];
        captions[0] = "Selecciona una opción";
        System.arraycopy(options, 0, captions, 1, options.length);
        Spinner spinner = new Spinner(ui);
        spinner.setContentDescription(label);
        spinner.setMinimumHeight(ui.dp(48));
        spinner.setAdapter(new ArrayAdapter<>(ui, android.R.layout.simple_spinner_dropdown_item, captions));
        ui.add(spinner, 5);
        return () -> {
            int selected = spinner.getSelectedItemPosition();
            if (selected <= 0) return null;
            return yesNo ? Boolean.valueOf(selected == 1) : options[selected - 1];
        };
    }

    private Answer multiple(String label, String[] options) {
        ui.add(ui.text(label, 14, WHITE), 14);
        List<CheckBox> boxes = new ArrayList<>();
        for (String option : options) {
            CheckBox box = new CheckBox(ui);
            box.setText(option);
            box.setMinHeight(ui.dp(44));
            boxes.add(box);
            ui.add(box, 2);
        }
        return () -> {
            JSONArray result = new JSONArray();
            for (CheckBox box : boxes) if (box.isChecked()) result.put(box.getText().toString());
            return result;
        };
    }

    private Answer date(String label) {
        ui.add(ui.text(label, 14, WHITE), 14);
        TextView selected = ui.text("", 15, MUTED);
        ui.add(selected, 5);
        ui.button("Elegir fecha", false, () -> {
            Calendar today = Calendar.getInstance();
            new DatePickerDialog(ui, (picker, year, month, day) ->
                    selected.setText(String.format(Locale.ROOT, "%04d-%02d-%02d", year, month + 1, day)),
                    today.get(Calendar.YEAR), today.get(Calendar.MONTH), today.get(Calendar.DAY_OF_MONTH)).show();
        });
        return () -> selected.getText().toString();
    }

    void stopLocation() {
        if (listener != null) ui.getSystemService(LocationManager.class).removeUpdates(listener);
        listener = null;
    }

    private void locate(TextView marker) {
        if (ui.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            ui.requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION}, 10);
            marker.setText("Da permiso y vuelve a tocar Usar mi ubicación.");
            return;
        }
        stopLocation();
        LocationManager manager = ui.getSystemService(LocationManager.class);
        String provider = ui.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                && manager.isProviderEnabled(LocationManager.GPS_PROVIDER) ? LocationManager.GPS_PROVIDER : LocationManager.NETWORK_PROVIDER;
        marker.setText("Buscando tu ubicación…");
        point = null;
        listener = new LocationListener() {
            @Override public void onLocationChanged(Location location) {
                if (location.getLatitude() < -4.3 || location.getLatitude() > 13.5 ||
                        location.getLongitude() < -81.8 || location.getLongitude() > -66.8) {
                    marker.setText("La ubicación está fuera de Colombia.");
                } else {
                    point = location;
                    marker.setText("Ubicación guardada · ±" + Math.round(location.getAccuracy()) + " m");
                }
                stopLocation();
            }
            @Override public void onStatusChanged(String p, int s, Bundle b) {}
            @Override public void onProviderEnabled(String p) {}
            @Override public void onProviderDisabled(String p) {}
        };
        LocationListener request = listener;
        try {
            manager.requestLocationUpdates(provider, 0L, 0F, listener, Looper.getMainLooper());
            ui.timer.postDelayed(() -> {
                if (listener == request) {
                    stopLocation();
                    marker.setText("Ubicación sin señal. Activa la ubicación e inténtalo al aire libre.");
                }
            }, 25000);
        } catch (Exception error) {
            stopLocation();
            marker.setText("Activa la ubicación e inténtalo otra vez.");
        }
    }
}
