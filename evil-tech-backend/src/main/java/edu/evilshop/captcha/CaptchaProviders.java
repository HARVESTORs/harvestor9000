package edu.evilshop.captcha;

import com.fasterxml.jackson.databind.JsonNode;
import edu.evilshop.api.ShopException;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.core.env.Environment;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.URI;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.time.Duration;
import java.util.*;

@Component
public class CaptchaProviders {
    public enum Provider {
        RECAPTCHA("Google reCAPTCHA v2", "https://www.google.com/recaptcha/api/siteverify"),
        HCAPTCHA("hCaptcha", "https://api.hcaptcha.com/siteverify"),
        TURNSTILE("Cloudflare Turnstile", "https://challenges.cloudflare.com/turnstile/v0/siteverify"),
        FRIENDLY("Friendly Captcha v2", "https://global.frcapi.com/api/v2/captcha/siteverify"),
        GEETEST("GeeTest v4", "https://gcaptcha4.geetest.com/validate"),
        YANDEX("Yandex SmartCaptcha", "https://smartcaptcha.cloud.yandex.ru/validate");

        final String label;
        final String url;

        Provider(String label, String url) {
            this.label = label;
            this.url = url;
        }
    }

    public record Widget(Provider provider, String label, String siteKey) {}
    public record Proof(@NotBlank @Size(max = 32) String provider,
                        @Size(max = 16384) String token,
                        @Size(max = 256) String lotNumber,
                        @Size(max = 16384) String captchaOutput,
                        @Size(max = 4096) String passToken,
                        @Size(max = 128) String genTime) {}
    private record Credentials(String siteKey, String secret) {}

    private final Map<Provider, Credentials> enabled = new LinkedHashMap<>();
    private final String hostname;
    private final boolean testMode;
    private final RestClient http;

    @org.springframework.beans.factory.annotation.Autowired
    public CaptchaProviders(Environment env) {
        this(env, client());
    }

    CaptchaProviders(Environment env, RestClient http) {
        this.http = http;
        hostname = env.getProperty("SHOP_CAPTCHA_HOSTNAME", "").trim();
        testMode = env.getProperty("SHOP_CAPTCHA_TEST_MODE", Boolean.class, false);
        String configured = env.getProperty("SHOP_CAPTCHA_PROVIDERS", "").trim();
        if (testMode) {
            String address = env.getProperty("server.address", env.getProperty("BIND_ADDRESS", "127.0.0.1"));
            if (!Set.of("127.0.0.1", "localhost", "::1").contains(address)) {
                throw new IllegalArgumentException("CAPTCHA test mode requires a loopback server address");
            }
            if (configured.isEmpty()) {
                configured = "TURNSTILE,RECAPTCHA";
            }
        }
        if (configured.isEmpty()) {
            return;
        }
        for (String name : configured.split(",", -1)) {
            Provider provider = Provider.valueOf(name.trim().toUpperCase(Locale.ROOT));
            String prefix = "SHOP_CAPTCHA_" + provider.name();
            String siteKey = env.getProperty(prefix + "_SITE_KEY", "").trim();
            String secret = env.getProperty(prefix + "_SECRET", "").trim();
            if (enabled.containsKey(provider)) {
                throw new IllegalArgumentException("Duplicate CAPTCHA provider " + provider);
            }
            if (testMode) {
                if (!siteKey.isEmpty() || !secret.isEmpty()) {
                    throw new IllegalArgumentException("Do not mix private CAPTCHA credentials with test mode");
                }
                enabled.put(provider, testCredentials(provider));
                continue;
            }
            if (siteKey.isEmpty() || secret.isEmpty()) {
                throw new IllegalArgumentException("Invalid CAPTCHA configuration for " + provider);
            }
            if (provider != Provider.FRIENDLY && provider != Provider.GEETEST && hostname.isEmpty()) {
                throw new IllegalArgumentException("SHOP_CAPTCHA_HOSTNAME required for " + provider);
            }
            enabled.put(provider, new Credentials(siteKey, secret));
        }
    }

    private Credentials testCredentials(Provider provider) {
        // these are the vendors' documented public testing keys, not account secrets
        return switch (provider) {
            case TURNSTILE -> new Credentials("3x00000000000000000000FF", "1x0000000000000000000000000000000AA");
            case RECAPTCHA -> new Credentials("6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI",
                    "6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe");
            case HCAPTCHA -> {
                // hCaptcha documents that localhost and 127.0.0.1 are unsupported as hostnames
                if (hostname.isBlank() || Set.of("localhost", "127.0.0.1", "::1").contains(hostname.toLowerCase(Locale.ROOT))) {
                    throw new IllegalArgumentException("hCaptcha test mode requires a local hostname alias; see README");
                }
                yield new Credentials("10000000-ffff-ffff-ffff-000000000001",
                        "0x0000000000000000000000000000000000000000");
            }
            default -> throw new IllegalArgumentException(provider + " requires its own registered credentials");
        };
    }

    private static RestClient client() {
        var client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();
        var factory = new JdkClientHttpRequestFactory(client);
        factory.setReadTimeout(Duration.ofSeconds(8));
        return RestClient.builder().requestFactory(factory).build();
    }

    public List<Widget> widgets() {
        return enabled.entrySet().stream()
                .map(e -> new Widget(e.getKey(), e.getKey().label + (testMode ? " (test mode)" : ""), e.getValue().siteKey()))
                .toList();
    }

    public boolean verify(Provider provider, Proof proof) {
        Credentials credentials = enabled.get(provider);
        if (credentials == null) {
            return false;
        }
        var body = new LinkedMultiValueMap<String, String>();
        String url = provider.url;
        if (provider == Provider.GEETEST) {
            if (blank(proof.lotNumber()) || blank(proof.captchaOutput()) ||
                    blank(proof.passToken()) || blank(proof.genTime())) {
                return false;
            }
            body.add("lot_number", proof.lotNumber());
            body.add("captcha_output", proof.captchaOutput());
            body.add("pass_token", proof.passToken());
            body.add("gen_time", proof.genTime());
            body.add("captcha_id", credentials.siteKey());
            body.add("sign_token", sign(credentials.secret(), proof.lotNumber()));
        } else {
            if (blank(proof.token())) {
                return false;
            }
            body.add(provider == Provider.YANDEX ? "token" : "response", proof.token());
            if (provider != Provider.FRIENDLY) {
                body.add("secret", credentials.secret());
            }
            if (provider == Provider.FRIENDLY || provider == Provider.HCAPTCHA) {
                body.add("sitekey", credentials.siteKey());
            }
        }

        try {
            var request = http.post().uri(url).contentType(MediaType.APPLICATION_FORM_URLENCODED);
            if (provider == Provider.FRIENDLY) {
                request.header("X-API-Key", credentials.secret());
            }
            JsonNode result = request.body(body).retrieve().body(JsonNode.class);
            if (result == null || !result.isObject()) {
                return false;
            }
            if (testMode) {
                // test keys give synthetic host/action data; still require a successful vendor response
                return result.path("success").isBoolean() && result.path("success").booleanValue()
                        && (provider != Provider.TURNSTILE ||
                        "example.com".equals(result.path("hostname").asText()));
            }
            return switch (provider) {
                case GEETEST -> "success".equals(result.path("status").asText())
                        && "success".equals(result.path("result").asText());
                case YANDEX -> "ok".equals(result.path("status").asText())
                        && yandexHostMatches(result.path("host").asText());
                case FRIENDLY -> result.path("success").isBoolean() && result.path("success").booleanValue();
                case TURNSTILE -> accepted(result) && "cart_remove".equals(result.path("action").asText());
                case RECAPTCHA, HCAPTCHA -> accepted(result);
            };
        } catch (RestClientException ex) {
            // dont include the provider response or request in logs; they may contain credentials
            throw new ShopException(503, "CAPTCHA_UNAVAILABLE", "Verification service unavailable. Retry or use the demo escape hatch.");
        }
    }

    private boolean yandexHostMatches(String authority) {
        try {
            // SmartCaptcha may include a port in the host, unlike the other providers
            URI uri = URI.create("https://" + authority);
            return uri.getHost() != null && uri.getUserInfo() == null
                    && uri.getRawPath().isEmpty() && uri.getRawQuery() == null && uri.getRawFragment() == null
                    && hostname.equalsIgnoreCase(uri.getHost());
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    private boolean accepted(JsonNode result) {
        return result.path("success").isBoolean() && result.path("success").booleanValue()
                && hostname.equalsIgnoreCase(result.path("hostname").asText());
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }

    static String sign(String secret, String lot) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(lot.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("HmacSHA256 unavailable", ex);
        }
    }
}
