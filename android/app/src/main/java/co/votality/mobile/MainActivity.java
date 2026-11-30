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
import java.util.regex.*;
import java.util.concurrent.*;
import org.json.*;

public final class MainActivity extends Activity {
    static final int WHITE = 0xfff7f7f5, MUTED = 0xffb9c0be, GREEN = 0xff69edb5;
    static final int TEXT = InputType.TYPE_CLASS_TEXT;
    private static final int BACK = 0xff0a1010, PANEL = 0xff202c2a;
    final Handler timer = new Handler(Looper.getMainLooper());
    final ExecutorService io = Executors.newSingleThreadExecutor();
    private LinearLayout column;
    private TextView status, count;
    Vault vault;
    JSONObject state;
    private String screen = "";
    private boolean busy, visible, returningFromPayment;
    private int generation;
    private FieldForm form;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        vault = Vault.get(this);
        splash();
        timer.postDelayed(() -> {
            try {
                state = vault.read();
                if (!BuildConfig.SERVER_URL.isEmpty() && !state.has("server")) {
                    state.put("server", Api.origin(BuildConfig.SERVER_URL));
                    vault.write(state);
                }
                route();
            } catch (Exception error) {
                frame("Votality", "No se pudo abrir el archivo protegido de este teléfono.");
            }
        }, 700);
    }

    @Override protected void onStart() {
        super.onStart();
        visible = true;
        if (returningFromPayment && state != null) {
            returningFromPayment = false;
            refreshAccount();
        }
        timer.postDelayed(tick, 10000);
    }

    @Override protected void onStop() {
        visible = false;
        timer.removeCallbacks(tick);
        if (form != null) form.stopLocation();
        super.onStop();
    }

    @Override protected void onDestroy() {
        timer.removeCallbacksAndMessages(null);
        io.shutdown();
        super.onDestroy();
    }

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if ("admin".equals(screen)) refreshOverview();
            if ("field".equals(screen)) fieldCount();
            if (visible) timer.postDelayed(this, 10000);
        }
    };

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
        generation++;
        busy = false;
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
        view.setOnClickListener(v -> { if (!busy) action.run(); });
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

    interface Request { JSONObject run() throws Exception; }
    interface Reply { void accept(JSONObject result) throws Exception; }

    private void run(boolean feedback, Request request, Reply reply) {
        if (busy) return;
        busy = true;
        int ticket = generation;
        if (feedback) message("Un momento…");
        io.execute(() -> {
            try {
                JSONObject result = request.run();
                runOnUiThread(() -> {
                    if (isDestroyed() || ticket != generation) return;
                    busy = false;
                    if (feedback) message("");
                    try { reply.accept(result); }
                    catch (Exception error) { message("No se pudo guardar el cambio."); }
                });
            } catch (Exception error) {
                runOnUiThread(() -> {
                    if (isDestroyed() || ticket != generation) return;
                    busy = false;
                    if (error instanceof Api.Failure) {
                        Api.Failure failed = (Api.Failure) error;
                        if (failed.status == 401 && state.optBoolean("field"))
                            message("Tu acceso dejó de estar activo. Tus pendientes siguen guardados.");
                        else if (failed.status == 401 && !state.optString("token").isEmpty())
                            message("Tu sesión venció. Cierra sesión y vuelve a entrar.");
                        else message(failed.getMessage());
                    } else message("No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.");
                });
            }
        });
    }

    private JSONObject call(String path, JSONObject body) throws Exception {
        return Api.call(state.getString("server"), state.optString("token"), path, body);
    }

    private void route() {
        if (state.optString("server").isEmpty()) serverSetup();
        else if (state.optString("token").isEmpty()) login();
        else if (state.optBoolean("field")) fieldHome();
        else if (state.optBoolean("choosePlan")) plans();
        else adminHome();
    }

    private void serverSetup() {
        screen = "setup";
        frame("Conectar Votality", "Ingresa la dirección que te dio tu organización.");
        EditText server = input("Dirección del servidor", TEXT | InputType.TYPE_TEXT_VARIATION_URI, 250);
        server.setHint("https://votality.ejemplo.co");
        button("Continuar", true, () -> {
            try {
                state.put("server", Api.origin(value(server)));
                vault.write(state);
                login();
            } catch (Exception error) { message("Escribe una dirección HTTPS válida."); }
        });
    }

    private void login() {
        screen = "login";
        frame("Entra a Votality", "");
        button("Soy Encuestador", false, this::join);
        EditText email = input("Correo", TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS, 200);
        EditText password = input("Contraseña", TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD, 200);
        button("Iniciar sesión", true, () -> {
            JSONObject credentials = pair("email", value(email), "password", value(password));
            run(true, () -> call("/api/v1/auth/login/", credentials), reply -> {
                if ("ENCUESTADOR".equals(reply.getJSONObject("user").optString("role"))) {
                    message("Para ingresar al equipo usa Soy Encuestador.");
                    return;
                }
                saveAccount(reply);
            });
        });
        button("Crear cuenta", false, this::register);
        button("Recuperar contraseña", false, () -> openWeb("/login"));
        if (BuildConfig.SERVER_URL.isEmpty()) button("Cambiar servidor", false, this::serverSetup);
    }

    private void register() {
        screen = "register";
        frame("Crear cuenta", "");
        button("Soy Encuestador", false, this::join);
        EditText name = input("Tu nombre", TEXT, 180);
        EditText email = input("Correo", TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS, 200);
        button("Enviar código al correo", false, () -> {
            String address = value(email);
            run(true, () -> call("/api/auth/send-verification-code/", pair("email", address)), ignored ->
                    message("Revisa tu correo y escribe el código."));
        });
        EditText code = input("Código del correo", InputType.TYPE_CLASS_NUMBER, 8);
        EditText pass = input("Contraseña", TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD, 200);
        button("Crear mi cuenta", true, () -> {
            JSONObject payload = pair("nombre", value(name), "email", value(email), "codigo", value(code), "password", value(pass));
            run(true, () -> call("/api/v1/auth/registro/", payload), this::saveAccount);
        });
        button("Volver", false, this::login);
    }

    private void saveAccount(JSONObject reply) throws Exception {
        JSONObject user = reply.getJSONObject("user");
        state = pair("server", state.getString("server"), "token", reply.getString("token"),
                "user", user, "choosePlan", "FREE".equals(user.optString("planTier")));
        vault.write(state);
        route();
    }

    private void join() {
        screen = "join";
        frame("Soy Encuestador", "Usa la invitación de tu administrador.");
        EditText token = input("Código o enlace de invitación", TEXT, 500);
        EditText name = input("Tu nombre completo", TEXT, 180);
        button("Entrar al equipo", true, () -> {
            Matcher matcher = Pattern.compile("(?:^|/)(vot_[a-f0-9]{48})(?:$|[/?#])").matcher(value(token));
            if (!matcher.find() || value(name).isEmpty()) { message("Revisa el código y escribe tu nombre."); return; }
            JSONObject payload = pair("token", matcher.group(1), "nombre_completo", value(name));
            run(true, () -> {
                JSONObject reply = call("/api/v1/campana/unirse/", payload);
                JSONObject next = pair("server", state.getString("server"), "token", reply.getString("sessionToken"),
                        "field", true, "user", reply.getJSONObject("encuestador"));
                vault.write(next);
                return next;
            }, next -> {
                state = next;
                fieldHome();
                loadTemplate(false);
            });
        });
        button("Volver", false, this::login);
    }

    private void plans() {
        screen = "plans";
        frame("Elige tu plan", "");
        button("Soy Encuestador", false, () -> {
            new AlertDialog.Builder(this).setTitle("Entrar como encuestador")
                    .setMessage("Cierra esta sesión para usar una invitación.")
                    .setPositiveButton("Cerrar sesión", (dialog, which) -> signOut())
                    .setNegativeButton("Volver", null).show();
        });
        plan("Básico", "Gratis · Hasta 100 lugares", () -> {
            try { state.put("choosePlan", false); vault.write(state); adminHome(); }
            catch (Exception error) { message("No se pudo guardar el plan."); }
        });
        plan("Premium", "$350.000 COP por mes · Hasta 30 encuestadores", () -> checkout("premium"));
        plan("Campaña comunal", "$3.500.000 COP por 6 meses", () -> checkout("comunal"));
        plan("Campaña municipal", "$9.500.000 COP por 6 meses", () -> checkout("municipal"));
        plan("Campaña departamental", "$18.000.000 COP por 6 meses", () -> checkout("departamental"));
        add(text("Institucional · Próximamente", 16, MUTED), 18);
        button("Ya pagué · Actualizar plan", false, this::refreshAccount);
        if (!state.optBoolean("choosePlan")) button("Volver", false, this::adminHome);
        button("Cerrar sesión", false, this::signOut);
    }

    private void plan(String title, String description, Runnable select) {
        add(text(description, 15, MUTED), 16);
        button("Elegir " + title, title.equals("Premium"), select);
    }

    private void checkout(String plan) {
        returningFromPayment = true;
        openWeb("/login?plan=" + plan + "&redirect=pago");
    }

    private void openWeb(String path) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(Api.origin(state.getString("server")) + path)));
        } catch (Exception error) { message("No se pudo abrir el navegador."); }
    }

    private void refreshAccount() {
        if (state.optString("token").isEmpty() || state.optBoolean("field")) return;
        run(true, () -> call("/api/v1/auth/session/", null), result -> {
            JSONObject user = result.getJSONObject("user");
            state.put("user", user);
            if (!"FREE".equals(user.optString("planTier"))) state.put("choosePlan", false);
            vault.write(state);
            if (!state.optBoolean("choosePlan")) adminHome();
            else message("El pago aún no aparece. Puedes volver a comprobarlo.");
        });
    }

    private void countPanel(String initial) {
        count = text(initial, 19, WHITE);
        count.setPadding(dp(16), dp(16), dp(16), dp(16));
        count.setBackground(background(PANEL));
        add(count, 18);
    }

    private void adminHome() {
        screen = "admin";
        JSONObject account = state.optJSONObject("user");
        frame("Mi campaña", account == null ? "" : account.optString("projectName", account.optString("name")));
        countPanel("Consultando encuestas…");
        button("Abrir mapa y encuestas", true, () -> openWeb("/mapa"));
        button("Invitar encuestador", false, this::invite);
        button("Formularios", false, () -> openWeb("/mapa?panel=formularios"));
        button("Estadísticas", false, () -> openWeb("/mapa?panel=estadisticas"));
        button("Ver planes", false, this::plans);
        button("Cerrar sesión", false, this::signOut);
        refreshOverview();
    }

    private void refreshOverview() {
        run(false, () -> call("/api/v1/mobile/overview/", null), result -> {
            StringBuilder rows = new StringBuilder();
            rows.append(result.getString("plan")).append("\n\n")
                    .append(result.getInt("total")).append(" encuestas recibidas");
            JSONArray team = result.getJSONArray("team");
            for (int i = 0; i < team.length(); i++) {
                JSONObject member = team.getJSONObject(i);
                rows.append("\n").append(member.getString("nombre")).append(" · ").append(member.getInt("total"));
            }
            count.setText(rows);
            message("");
        });
    }

    private void invite() {
        run(true, () -> call("/api/v1/campana/invitar/", new JSONObject()), result -> {
            String code = result.getString("token");
            Intent share = new Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT, state.getString("server") + "/unirse/" + code);
            new AlertDialog.Builder(this).setTitle("Invitación lista").setMessage(code)
                    .setPositiveButton("Compartir", (dialog, which) -> startActivity(Intent.createChooser(share, "Compartir invitación")))
                    .setNegativeButton("Cerrar", null).show();
        });
    }

    void fieldHome() {
        form = null;
        screen = "field";
        frame("Mis encuestas", state.optJSONObject("user").optString("campaignName"));
        countPanel("");
        fieldCount();
        button("Nueva encuesta", true, () -> {
            if (state.optJSONObject("template") == null) loadTemplate(true);
            else capture();
        });
        button("Enviar pendientes", false, this::sync);
        button("Actualizar formulario", false, () -> loadTemplate(false));
        button("Cerrar sesión", false, this::signOut);
        if (Vault.pending(state).length() > 0) SyncJob.schedule(this);
    }

    private void capture() {
        screen = "capture";
        form = new FieldForm(this);
        form.show(state.optJSONObject("template"));
    }

    private void fieldCount() {
        try {
            JSONObject latest = vault.read();
            count.setText(latest.optInt("sent") + " enviadas\n" + Vault.pending(latest).length() + " pendientes");
            if (latest.has("syncWarning") && !busy) message(latest.optString("syncWarning"));
        } catch (Exception error) { message("No se pudo leer el archivo protegido."); }
    }

    private void loadTemplate(boolean openCapture) {
        run(true, () -> call("/api/v1/plantillas/activa/", null), result -> {
            JSONObject template = result.getJSONObject("plantilla");
            vault.change(current -> current.put("template", template));
            state = vault.read();
            if (openCapture) capture();
            else message("Formulario actualizado.");
        });
    }

    private void sync() {
        run(true, () -> {
            vault.change(current -> {
                JSONArray queue = Vault.pending(current);
                for (int i = 0; i < queue.length(); i++) queue.getJSONObject(i).remove("needsReview");
            });
            boolean more = SyncJob.sendPending(vault);
            if (more) SyncJob.schedule(this);
            return vault.read();
        }, result -> {
            state = result;
            fieldCount();
            if (result.has("syncWarning")) message(result.optString("syncWarning"));
            else message(Vault.pending(result).length() == 0 ? "Estás al día." : "Seguimos enviando las encuestas.");
        });
    }

    private void signOut() {
        try {
            if (Vault.pending(vault.read()).length() > 0) {
                message("Envía tus encuestas pendientes antes de cerrar sesión.");
                return;
            }
        } catch (Exception error) { message("No se pudo comprobar si tienes pendientes."); return; }
        new AlertDialog.Builder(this).setTitle("¿Cerrar sesión?")
                .setMessage(state.optBoolean("field") ? "Para volver a entrar necesitarás otra invitación." : "Puedes volver a entrar con tu correo.")
                .setNegativeButton("Volver", null).setPositiveButton("Cerrar sesión", (dialog, which) ->
                    run(true, () -> {
                        try { call("/api/v1/auth/logout/", new JSONObject()); }
                        catch (Api.Failure error) { if (error.status != 401) throw error; }
                        return pair("server", state.getString("server"));
                    }, next -> { vault.write(next); state = next; login(); })).show();
    }

    @Override public void onBackPressed() {
        if (busy) return;
        switch (screen) {
            case "join": case "register": login(); break;
            case "capture": form.confirmDiscard(); break;
            case "plans": if (!state.optBoolean("choosePlan")) adminHome(); else super.onBackPressed(); break;
            default: super.onBackPressed();
        }
    }
}
