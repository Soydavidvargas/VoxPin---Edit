package co.votality.mobile;

import android.app.job.*;
import android.content.ComponentName;
import android.content.Context;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.*;
import org.json.*;

public final class SyncJob extends JobService {
    static final ExecutorService WORK = Executors.newSingleThreadExecutor();
    private volatile JobParameters active;

    static void schedule(Context context) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        scheduler.schedule(new JobInfo.Builder(71, new ComponentName(context, SyncJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)
                .setBackoffCriteria(15000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).build());
    }

    @Override public boolean onStartJob(JobParameters params) {
        active = params;
        WORK.execute(() -> {
            boolean retry = false;
            try { retry = sendPending(Vault.get(this)); }
            catch (Api.Failure error) { retry = error.status >= 500 || error.status == 429; }
            catch (Exception error) { retry = true; }
            if (active == params) jobFinished(params, retry);
        });
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        if (active == params) active = null;
        return true;
    }

    static boolean sendPending(Vault vault) throws Exception {
        JSONObject state = vault.read();
        JSONArray all = Vault.pending(state);
        String token = state.optString("token");
        if (!state.optBoolean("field") || token.isEmpty() || all.length() == 0) return false;
        JSONArray batch = new JSONArray();
        for (int i = 0; i < all.length() && batch.length() < 30; i++) {
            JSONObject row = all.getJSONObject(i);
            if (!row.optBoolean("needsReview")) batch.put(row);
        }
        if (batch.length() == 0) return false;
        JSONObject result = Api.call(state.getString("server"), token, "/api/v1/surveys/sync-batch/",
                new JSONObject().put("encuestas", batch));
        JSONArray posted = result.getJSONArray("ids");
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < posted.length(); i++) ids.add(posted.getString(i));
        Set<String> rejected = new HashSet<>();
        JSONArray rejects = result.optJSONArray("rechazos");
        if (rejects != null) for (int i = 0; i < rejects.length(); i++) {
            JSONObject row = rejects.optJSONObject(i);
            if (row != null && !row.isNull("id")) rejected.add(row.optString("id"));
        }
        vault.change(current -> {
            if (!token.equals(current.optString("token"))) return;
            JSONArray rows = Vault.pending(current);
            JSONArray remaining = new JSONArray();
            int deleted = 0;
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.getJSONObject(i);
                if (ids.contains(row.getString("id"))) deleted++;
                else {
                    if (rejected.contains(row.getString("id"))) row.put("needsReview", true);
                    remaining.put(row);
                }
            }
            current.put("pending", remaining);
            current.put("sent", current.optInt("sent") + deleted);
            boolean review = false;
            for (int i = 0; i < remaining.length(); i++) review |= remaining.getJSONObject(i).optBoolean("needsReview");
            if (review) current.put("syncWarning", "Hay encuestas por revisar con tu administrador.");
            else current.remove("syncWarning");
        });
        JSONArray remaining = Vault.pending(vault.read());
        for (int i = 0; i < remaining.length(); i++) {
            if (!remaining.getJSONObject(i).optBoolean("needsReview")) return !ids.isEmpty() || !rejected.isEmpty();
        }
        return false;
    }
}
