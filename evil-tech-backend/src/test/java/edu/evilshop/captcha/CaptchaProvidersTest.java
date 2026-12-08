package edu.evilshop.captcha;

import edu.evilshop.api.ShopException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;

import static edu.evilshop.captcha.CaptchaProviders.Provider;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class CaptchaProvidersTest {
    private MockEnvironment env;
    private MockRestServiceServer server;
    private CaptchaProviders providers;

    @BeforeEach
    void configure() {
        env = new MockEnvironment().withProperty("SHOP_CAPTCHA_HOSTNAME", "demo.example")
                .withProperty("SHOP_CAPTCHA_PROVIDERS", "RECAPTCHA,HCAPTCHA,TURNSTILE,FRIENDLY,GEETEST,YANDEX");
        for (Provider provider : Provider.values()) {
            String prefix = "SHOP_CAPTCHA_" + provider.name();
            env.setProperty(prefix + "_SITE_KEY", "public-key");
            env.setProperty(prefix + "_SECRET", "private-key");
        }
        var builder = RestClient.builder();
        server = MockRestServiceServer.bindTo(builder).build();
        providers = new CaptchaProviders(env, builder.build());
    }

    private CaptchaProviders.Proof proof(Provider provider) {
        return new CaptchaProviders.Proof(provider.name(), "response-token", "lot-123", "output", "pass", "42");
    }

    @ParameterizedTest
    @EnumSource(Provider.class)
    void verifiesProviderSpecificRequest(Provider provider) {
        var form = new LinkedMultiValueMap<String, String>();
        String response;
        if (provider == Provider.GEETEST) {
            form.add("lot_number", "lot-123");
            form.add("captcha_output", "output");
            form.add("pass_token", "pass");
            form.add("gen_time", "42");
            form.add("captcha_id", "public-key");
            form.add("sign_token", CaptchaProviders.sign("private-key", "lot-123"));
            response = "{\"status\":\"success\",\"result\":\"success\"}";
        } else {
            form.add(provider == Provider.YANDEX ? "token" : "response", "response-token");
            if (provider != Provider.FRIENDLY) {
                form.add("secret", "private-key");
            }
            if (provider == Provider.HCAPTCHA || provider == Provider.FRIENDLY) {
                form.add("sitekey", "public-key");
            }
            response = provider == Provider.YANDEX
                    ? "{\"status\":\"ok\",\"host\":\"demo.example\"}"
                    : "{\"success\":true,\"hostname\":\"demo.example\",\"action\":\"cart_remove\"}";
        }

        var expected = server.expect(requestTo(provider.url))
                .andExpect(method(HttpMethod.POST)).andExpect(content().formData(form));
        if (provider == Provider.FRIENDLY) {
            expected.andExpect(header("X-API-Key", "private-key"));
        }
        expected.andRespond(withSuccess(response, MediaType.APPLICATION_JSON));
        assertTrue(providers.verify(provider, proof(provider)));
        server.verify();
    }

    @ParameterizedTest
    @EnumSource(Provider.class)
    void rejectsNegativeVerification(Provider provider) {
        server.expect(requestTo(provider.url))
                .andRespond(withSuccess("{\"success\":false,\"status\":\"failed\",\"result\":\"fail\"}",
                        MediaType.APPLICATION_JSON));
        assertFalse(providers.verify(provider, proof(provider)));
        server.verify();
    }

    @Test
    void rejectsWrongHostnameAndActionAndNonBooleanSuccess() {
        server.expect(requestTo(Provider.RECAPTCHA.url))
                .andRespond(withSuccess("{\"success\":true,\"hostname\":\"other.example\"}", MediaType.APPLICATION_JSON));
        server.expect(requestTo(Provider.TURNSTILE.url))
                .andRespond(withSuccess("{\"success\":true,\"hostname\":\"demo.example\",\"action\":\"other\"}",
                        MediaType.APPLICATION_JSON));
        server.expect(requestTo(Provider.HCAPTCHA.url))
                .andRespond(withSuccess("{\"success\":\"true\",\"hostname\":\"demo.example\"}", MediaType.APPLICATION_JSON));
        assertFalse(providers.verify(Provider.RECAPTCHA, proof(Provider.RECAPTCHA)));
        assertFalse(providers.verify(Provider.TURNSTILE, proof(Provider.TURNSTILE)));
        assertFalse(providers.verify(Provider.HCAPTCHA, proof(Provider.HCAPTCHA)));
        server.verify();
    }

    @Test
    void yandexHostMayContainPortButNotAnAlternateHost() {
        server.expect(requestTo(Provider.YANDEX.url))
                .andRespond(withSuccess("{\"status\":\"ok\",\"host\":\"demo.example:8080\"}", MediaType.APPLICATION_JSON));
        server.expect(requestTo(Provider.YANDEX.url))
                .andRespond(withSuccess("{\"status\":\"ok\",\"host\":\"demo.example@other.example\"}", MediaType.APPLICATION_JSON));
        assertTrue(providers.verify(Provider.YANDEX, proof(Provider.YANDEX)));
        assertFalse(providers.verify(Provider.YANDEX, proof(Provider.YANDEX)));
        server.verify();
    }

    @Test
    void failsClosedOnHttpFailureWithoutLeakingSecrets() {
        server.expect(requestTo(Provider.RECAPTCHA.url)).andRespond(withServerError());
        ShopException error = assertThrows(ShopException.class,
                () -> providers.verify(Provider.RECAPTCHA, proof(Provider.RECAPTCHA)));
        assertEquals(503, error.status);
        assertFalse(error.getMessage().contains("private-key"));
        server.verify();
    }

    @Test
    void disabledByDefaultAndRejectsIncompleteConfiguration() {
        assertTrue(new CaptchaProviders(new MockEnvironment(), RestClient.create()).widgets().isEmpty());
        env.setProperty("SHOP_CAPTCHA_RECAPTCHA_SECRET", "");
        assertThrows(IllegalArgumentException.class, () -> new CaptchaProviders(env, RestClient.create()));
        assertEquals(6, providers.widgets().size());
        assertEquals("public-key", providers.widgets().get(0).siteKey());
    }

    @Test
    void rejectsMissingProofLocally() {
        var empty = new CaptchaProviders.Proof("GEETEST", null, null, null, null, null);
        assertFalse(providers.verify(Provider.GEETEST, empty));
        assertFalse(providers.verify(Provider.RECAPTCHA, empty));
        server.verify();
    }

    @Test
    void hmacMatchesKnownVector() {
        assertEquals("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8",
                CaptchaProviders.sign("key", "The quick brown fox jumps over the lazy dog"));
    }
}
