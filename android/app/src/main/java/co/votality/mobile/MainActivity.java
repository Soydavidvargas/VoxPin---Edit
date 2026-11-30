package co.votality.mobile;

import android.app.*;
import android.content.*;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.*;
import android.text.InputType;
import android.view.*;
import android.widget.*;


import org.json.*;

public final class MainActivity extends Activity {
    static final int WHITE = 0xfff7f7f5, MUTED = 0xffb9c0be, GREEN = 0xff69edb5;
    static final int TEXT = InputType.TYPE_CLASS_TEXT;
    private static final int BACK = 0xff0a1010, PANEL = 0xff202c2a;
    final Handler timer = new Handler(Looper.getMainLooper());
    private LinearLayout column;
    private TextView status;
    Vault vault;
    JSONObject state;
    private JSONObject account;
    private String screen = "";
    private FieldForm form;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        vault = Vault.get(this);
        getSystemService(android.app.job.JobScheduler.class).cancel(71);
        splash();
        timer.postDelayed(() -> {
            try {
                state = vault.read();
                login();
            } catch (Exception error) {
                frame("Votality", "No se pudo abrir el archivo protegido de este teléfono.");
            }
        }, 700);
    }

    @Override protected void onStop() {
        if (form != null) form.stopLocation();
        super.onStop();
    }

    @Override protected void onDestroy() {
        timer.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
    private void splash() {
        LinearLayout splash = new LinearLayout(this);
        splash.setGravity(Gravity.CENTER);
        splash.setOrientation(LinearLayout.VERTICAL);
        splash.setBackgroundColor(0xff0b0b0b);
        View globe = new View(this) {
            final Bitmap source = BitmapFactory.decodeResource(getResources(), R.drawable.planet_reference);
            final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            @Override protected void onDraw(Canvas canvas) {
                float side = Math.min(getWidth(), getHeight());
                Path circle = new Path();
                circle.addCircle(side / 2, side / 2, side / 2 - 2, Path.Direction.CW);
                int save = canvas.save();
                canvas.clipPath(circle);
                int w = source.getWidth(), h = source.getHeight();
                Rect crop = new Rect((int)(w * .144), (int)(h * .041), (int)(w * .89), (int)(h * .943));
                canvas.drawBitmap(source, crop, new RectF(0, 0, side, side), paint);
                canvas.restoreToCount(save);
            }
        };
        splash.addView(globe, new LinearLayout.LayoutParams(dp(252), dp(252)));
        splash.addView(text("Votality", 32, WHITE));
        ProgressBar loading = new ProgressBar(this);
        loading.setContentDescription("Cargando Votality");
        loading.setIndeterminateTintList(ColorStateList.valueOf(GREEN));
        LinearLayout.LayoutParams size = new LinearLayout.LayoutParams(dp(28), dp(28));
        size.topMargin = dp(20);
        splash.addView(loading, size);
        setContentView(splash);
    }

    int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    TextView text(String value, int size, int color) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(size);
        view.setTextColor(color);
        return view;
    }

    private GradientDrawable background(int color) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(dp(12));
        return drawable;
    }

    void add(View view, int margin) {
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(-1, -2);
        layout.topMargin = dp(margin);
        column.addView(view, layout);
    }

    void frame(String title, String subtitle) {


        getWindow().setStatusBarColor(BACK);
        getWindow().setNavigationBarColor(BACK);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(BACK);
        scroll.setFillViewport(true);
        column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(column, new ScrollView.LayoutParams(-1, -2));
        int pad = dp(22);
        column.setPadding(pad, pad, pad, dp(32));
        FrameLayout root = new FrameLayout(this);
        root.addView(scroll, new FrameLayout.LayoutParams(-1, -1));
        root.setBackgroundColor(BACK);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            }
            return insets;
        });
        setContentView(root);
        TextView brand = text("Votality", 14, GREEN);
        brand.setTypeface(null, Typeface.BOLD);
        add(brand, 0);
        TextView heading = text(title, 30, WHITE);
        heading.setTypeface(null, Typeface.BOLD);
        if (Build.VERSION.SDK_INT >= 28) heading.setAccessibilityHeading(true);
        add(heading, 11);
        if (!subtitle.isEmpty()) add(text(subtitle, 16, MUTED), 8);
        status = text("", 15, GREEN);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        status.setVisibility(View.GONE);
        add(status, 10);
    }

    void message(String value) {
        status.setText(value);
        status.setVisibility(value.isEmpty() ? View.GONE : View.VISIBLE);
    }

    void button(String title, boolean primary, Runnable action) {
        Button view = new Button(this);
        view.setText(title);
        view.setTextSize(16);
        view.setTextColor(primary ? BACK : WHITE);
        view.setAllCaps(false);
        view.setMinHeight(dp(50));
        view.setPadding(dp(12), dp(8), dp(12), dp(8));
        view.setBackground(new android.graphics.drawable.RippleDrawable(ColorStateList.valueOf(0x447b9d90),
                background(primary ? GREEN : PANEL), null));
        view.setOnClickListener(v -> { action.run(); });
        add(view, 10);
    }

    EditText input(String title, int type, int max) {
        TextView label = text(title, 14, WHITE);
        EditText view = new EditText(this);
        view.setId(View.generateViewId());
        label.setLabelFor(view.getId());
        add(label, 14);
        view.setInputType(type);
        view.setSaveEnabled(false);
        view.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        view.setImeOptions(view.getImeOptions() | android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        view.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(max)});
        view.setMinHeight(dp(51));
        view.setTextSize(17);
        view.setTextColor(WHITE);
        view.setPadding(dp(13), dp(8), dp(13), dp(8));
        view.setBackground(background(PANEL));
        add(view, 5);
        return view;
    }

    static String value(EditText field) { return field.getText().toString().trim(); }

    static JSONObject pair(Object... values) {
        JSONObject object = new JSONObject();
        try {
            for (int i = 0; i < values.length; i += 2) object.put((String) values[i], values[i + 1]);
            return object;
        } catch (JSONException error) { throw new IllegalArgumentException(error); }
    }


    private static final int PASSWORD = TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD;

    private void login() {
        screen = "login";
        account = null;
        frame("Votality", "Tu espacio de encuestas en este teléfono.");
        if (!state.has("accounts")) {
            button("Crear espacio", true, this::register);
            return;
        }
        EditText name = input("Nombre de usuario", TEXT, 100);
        EditText password = input("Contraseña", PASSWORD, 128);
        button("Entrar", true, () -> {
            try {
                JSONObject user = state.getJSONObject("accounts").optJSONObject(LocalCampaign.normalize(value(name)));
                if (user == null || !LocalCampaign.matches(user, password.getText().toString())) {
                    message("Revisa tu usuario y contraseña.");
                    return;
                }
                account = user;
                fieldHome();
            } catch (Exception error) { message("No se pudo abrir la cuenta."); }
        });
        button("Soy encuestador · Usar un código", false, this::join);
    }

    private void register() {
        screen = "register";
        frame("Crear espacio", "Crea tu cuenta de administrador.");
        EditText campaign = input("Nombre de la campaña", TEXT, 120);
        EditText name = input("Nombre de usuario", TEXT, 100);
        EditText password = input("Contraseña", PASSWORD, 128);
        button("Crear espacio", true, () -> {
            String secret = password.getText().toString();
            if (value(campaign).isEmpty() || value(name).isEmpty() || secret.length() < 8) {
                message("Completa los nombres y usa al menos 8 caracteres en la contraseña.");
                return;
            }
            try {
                JSONObject user = LocalCampaign.account(value(name), secret, true);
                vault.change(current -> {
                    if (current.has("accounts")) throw new IllegalStateException();
                    current.put("campaign", value(campaign))
                            .put("accounts", pair(LocalCampaign.normalize(value(name)), user))
                            .put("template", LocalCampaign.template());
                });
                state = vault.read();
                account = user;
                fieldHome();
            } catch (Exception error) { message("No se pudo crear el espacio."); }
        });
        button("Volver", false, this::login);
    }

    private void join() {
        screen = "join";
        frame("Soy encuestador", "Usa un código creado por el administrador de esta app.");
        EditText code = input("Código de invitación", TEXT, 24);
        EditText name = input("Nombre de usuario", TEXT, 100);
        EditText password = input("Contraseña", PASSWORD, 128);
        button("Crear cuenta de encuestador", true, () -> {
            String key = LocalCampaign.normalize(value(name));
            String secret = password.getText().toString();
            String invitation = value(code).toUpperCase(java.util.Locale.ROOT);
            if (key.isEmpty() || secret.length() < 8) {
                message("Escribe tu usuario y una contraseña de al menos 8 caracteres.");
                return;
            }
            try {
                JSONObject user = LocalCampaign.account(value(name), secret, false);
                vault.change(current -> {
                    if (invitation.isEmpty() || !invitation.equals(current.optString("invite"))) {
                        throw new IllegalArgumentException("El código no está disponible.");
                    }
                    JSONObject accounts = current.getJSONObject("accounts");
                    if (accounts.has(key)) throw new IllegalArgumentException("Ese usuario ya existe.");
                    accounts.put(key, user);
                    current.remove("invite");
                });
                state = vault.read();
                account = user;
                fieldHome();
            } catch (IllegalArgumentException error) { message(error.getMessage()); }
            catch (Exception error) { message("No se pudo crear la cuenta."); }
        });
        button("Volver", false, this::login);
    }

    void fieldHome() {
        form = null;
        screen = "home";
        boolean admin = account.optBoolean("admin");
        frame(admin ? "Mi campaña" : "Mis encuestas", state.optString("campaign"));
        int total = 0;
        JSONArray surveys = LocalCampaign.list(state, "surveys");
        for (int index = 0; index < surveys.length(); index++) {
            JSONObject row = surveys.optJSONObject(index);
            if (admin || account.optString("id").equals(row.optString("surveyorId"))) total++;
        }
        TextView count = text(total == 1 ? "1 encuesta guardada" : total + " encuestas guardadas", 20, WHITE);
        add(count, 16);
        button("Nueva encuesta", true, this::capture);
        if (admin) {
            button("Ver encuestas y ubicaciones", false, this::records);
            button("Estadísticas", false, this::statistics);
            button("Editar formulario", false, this::editTemplate);
            button("Invitar encuestador", false, this::invite);
        }
        button("Cerrar sesión", false, this::login);
    }

    private void capture() {
        screen = "capture";
        form = new FieldForm(this);
        form.show(state.optJSONObject("template"));
    }

    void saveSurvey(JSONObject item) throws Exception {
        item.put("surveyorId", account.getString("id")).put("surveyorName", account.getString("name"));
        vault.change(current -> current.put("surveys", LocalCampaign.list(current, "surveys").put(item)));
        state = vault.read();
    }

    private void invite() {
        try {
            String code = LocalCampaign.invite();
            vault.change(current -> current.put("invite", code));
            state = vault.read();
            new AlertDialog.Builder(this).setTitle("Invitación para este teléfono")
                    .setMessage(code + "\n\nEl código se usa una vez en Soy encuestador.")
                    .setPositiveButton("Cerrar", null).show();
        } catch (Exception error) { message("No se pudo crear la invitación."); }
    }

    private void records() {
        screen = "records";
        frame("Encuestas y ubicaciones", "");
        JSONArray surveys = LocalCampaign.list(state, "surveys");
        if (surveys.length() == 0) message("Todavía no hay encuestas.");
        for (int index = surveys.length() - 1; index >= 0; index--) {
            JSONObject row = surveys.optJSONObject(index);
            button(row.optString("name"), false, () -> showSurvey(row));
        }
        button("Volver", false, this::fieldHome);
    }

    private void showSurvey(JSONObject row) {
        screen = "record";
        frame(row.optString("name"), "Registrada por " + row.optString("surveyorName"));
        JSONObject answers = row.optJSONObject("answers");
        JSONObject labels = row.optJSONObject("questionLabels");
        if (answers != null) {
            java.util.Iterator<String> names = answers.keys();
            while (names.hasNext()) {
                String key = names.next();
                String label = labels == null ? key : labels.optString(key, key);
                add(text(label, 14, MUTED), 10);
                add(text(answers.optString(key), 17, WHITE), 4);
            }
        }
        if (row.has("lat") && row.has("lng")) {
            String coords = row.optString("lat") + ", " + row.optString("lng");
            add(text("GPS · " + coords, 15, MUTED), 15);
            button("Abrir ubicación en el mapa del teléfono", false, () -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("geo:" + coords.replace(" ", "")))); }
                catch (ActivityNotFoundException error) { message("Este teléfono no tiene una app de mapas."); }
            });
        }
        button("Volver", false, this::records);
    }

    private void statistics() {
        screen = "statistics";
        frame("Estadísticas", "Encuestas guardadas por integrante.");
        JSONArray surveys = LocalCampaign.list(state, "surveys");
        add(text("Total · " + surveys.length(), 21, GREEN), 14);
        JSONObject users = state.optJSONObject("accounts");
        java.util.Iterator<String> keys = users.keys();
        while (keys.hasNext()) {
            JSONObject user = users.optJSONObject(keys.next());
            int total = 0;
            for (int index = 0; index < surveys.length(); index++) {
                if (user.optString("id").equals(surveys.optJSONObject(index).optString("surveyorId"))) total++;
            }
            add(text(user.optString("name") + " · " + total, 17, WHITE), 12);
        }
        button("Volver", false, this::fieldHome);
    }

    private void editTemplate() {
        screen = "template";
        frame("Editar formulario", "");
        JSONObject template = state.optJSONObject("template");
        EditText title = input("Nombre del formulario", TEXT, 120);
        title.setText(template.optString("nombre"));
        EditText questions = input("Preguntas personalizadas · una por línea", TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE, 3000);
        JSONArray fields = template.optJSONArray("campos");
        java.util.Map<String, JSONObject> prior = new java.util.LinkedHashMap<>();
        StringBuilder lines = new StringBuilder();
        for (int index = 3; index < fields.length(); index++) {
            JSONObject question = fields.optJSONObject(index);
            String label = question.optString("label");
            prior.put(label, question);
            if (lines.length() > 0) lines.append('\n');
            lines.append(label);
        }
        questions.setText(lines);
        button("Guardar formulario", true, () -> {
            if (value(title).isEmpty()) { message("Escribe un nombre para el formulario."); return; }
            try {
                JSONArray updated = new JSONArray();
                for (int index = 0; index < 3; index++) updated.put(fields.getJSONObject(index));
                java.util.Set<String> seen = new java.util.HashSet<>();
                for (String line : value(questions).split("\\R")) {
                    String label = line.trim();
                    if (label.isEmpty() || !seen.add(label)) continue;
                    updated.put(prior.containsKey(label) ? prior.get(label) :
                            LocalCampaign.question(java.util.UUID.randomUUID().toString(), label, false));
                }
                vault.change(current -> {
                    JSONObject draft = current.getJSONObject("template");
                    draft.put("nombre", value(title)).put("campos", updated);
                });
                state = vault.read();
                fieldHome();
                message("Formulario actualizado.");
            } catch (Exception error) { message("No se pudo guardar el formulario."); }
        });
        button("Volver", false, this::fieldHome);
    }

    @Override public void onBackPressed() {
        switch (screen) {
            case "capture": form.confirmDiscard(); break;
            case "record": records(); break;
            case "records": case "template": case "statistics": fieldHome(); break;
            case "register": case "join": case "home": login(); break;
            default: super.onBackPressed();
        }
    }
}
