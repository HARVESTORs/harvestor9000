package edu.evilshop.captcha;

import edu.evilshop.api.ShopException;
import edu.evilshop.store.SessionStore;
import edu.evilshop.store.ShopService;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class CaptchaChain {
    public record Progress(String id, int verified, int total, CaptchaProviders.Widget next) {}

    private static final long TTL_SECONDS = 1800;
    private final ConcurrentHashMap<String, Run> runs = new ConcurrentHashMap<>();
    private final CaptchaProviders providers;
    private final ShopService shop;

    private static final class Run {
        final String id = UUID.randomUUID().toString();
        final String lineId;
        final Instant expiry = Instant.now().plusSeconds(TTL_SECONDS);
        final List<CaptchaProviders.Widget> widgets;
        int verified;

        Run(String lineId, List<CaptchaProviders.Widget> widgets) {
            this.lineId = lineId;
            this.widgets = widgets;
        }

        Progress progress() {
            return new Progress(id, verified, widgets.size(),
                    verified < widgets.size() ? widgets.get(verified) : null);
        }
    }

    public CaptchaChain(CaptchaProviders providers, ShopService shop) {
        this.providers = providers;
        this.shop = shop;
    }

    public List<CaptchaProviders.Widget> widgets() {
        return providers.widgets();
    }

    public Progress start(String token, String lineId) {
        if (shop.cart(token).items().stream().noneMatch(item -> item.lineId().equals(lineId))) {
            throw new ShopException(404, "LINE_NOT_FOUND", "This cart item already fled.");
        }
        List<CaptchaProviders.Widget> widgets = providers.widgets();
        if (widgets.isEmpty()) {
            throw new ShopException(409, "CAPTCHA_DISABLED", "Online CAPTCHA is disabled.");
        }
        runs.entrySet().removeIf(entry -> !entry.getValue().expiry.isAfter(Instant.now()));
        String session = SessionStore.hash(token);
        Run run = new Run(lineId, widgets);
        runs.put(session, run);
        synchronized (run) {
            return run.progress();
        }
    }

    public Progress verify(String token, String id, CaptchaProviders.Proof proof) {
        String session = SessionStore.hash(token);
        Run run = find(session, id);
        synchronized (run) {
            ensureCurrent(session, run);
            // a retry after a lost response must not consume the same one-time provider proof again
            if (run.verified > 0 && run.widgets.get(run.verified - 1).provider().name().equals(proof.provider())) {
                return run.progress();
            }
            if (run.verified == run.widgets.size() ||
                    !run.widgets.get(run.verified).provider().name().equals(proof.provider())) {
                throw new ShopException(409, "CAPTCHA_ORDER", "Complete the current challenge first.");
            }
            if (!providers.verify(run.widgets.get(run.verified).provider(), proof)) {
                throw new ShopException(422, "CAPTCHA_REJECTED", "Challenge was not accepted. Try again.");
            }
            ensureCurrent(session, run);
            run.verified++;
            return run.progress();
        }
    }

    public void cancel(String token, String id) {
        String session = SessionStore.hash(token);
        Run run = runs.get(session);
        if (run != null && run.id.equals(id)) {
            synchronized (run) {
                runs.remove(session, run);
            }
        }
    }

    public Object complete(String token, String id) {
        String session = SessionStore.hash(token);
        Run run = find(session, id);
        synchronized (run) {
            ensureCurrent(session, run);
            if (run.verified != run.widgets.size()) {
                throw new ShopException(409, "CAPTCHA_INCOMPLETE", "Complete every enabled verification first.");
            }
            // the chain id is also the removal idempotency key, so retrying completion cannot charge twice
            return shop.remove(token, run.id, run.lineId);
        }
    }

    private Run find(String session, String id) {
        Run run = runs.get(session);
        if (run == null || !run.id.equals(id)) {
            throw expired();
        }
        return run;
    }

    private void ensureCurrent(String session, Run run) {
        if (runs.get(session) != run || !run.expiry.isAfter(Instant.now())) {
            throw expired();
        }
    }

    private ShopException expired() {
        return new ShopException(409, "CAPTCHA_EXPIRED", "Verification expired. Reopen the removal dialog.");
    }
}
