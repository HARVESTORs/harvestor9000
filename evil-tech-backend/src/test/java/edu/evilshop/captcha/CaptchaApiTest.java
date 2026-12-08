package edu.evilshop.captcha;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import java.util.Arrays;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {"spring.datasource.url=jdbc:h2:mem:captcha-test;DB_CLOSE_DELAY=-1",
        "shop.inflation-tick-ms=3600000"})
@AutoConfigureMockMvc
class CaptchaApiTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @MockitoBean CaptchaProviders providers;

    @BeforeEach
    void configure() {
        when(providers.widgets()).thenReturn(Arrays.stream(CaptchaProviders.Provider.values())
                .map(p -> new CaptchaProviders.Widget(p, p.name(), "public-key")).toList());
        when(providers.verify(any(), any())).thenAnswer(call -> {
            CaptchaProviders.Proof proof = call.getArgument(1);
            return "valid".equals(proof.token());
        });
    }

    private JsonNode call(String method, String path, String token, Object body, int expected) throws Exception {
        var request = MockMvcRequestBuilders.request(HttpMethod.valueOf(method), path)
                .header("Idempotency-Key", UUID.randomUUID().toString());
        if (token != null) {
            request.header("Authorization", "Bearer " + token);
        }
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        }
        return mapper.readTree(mvc.perform(request).andExpect(status().is(expected)).andReturn()
                .getResponse().getContentAsString());
    }

    private String session() throws Exception {
        return call("POST", "/api/sessions", null,
                Map.of("alias", "Student", "simulationAcknowledged", true), 201).path("token").asText();
    }

    private String add(String token) throws Exception {
        return call("POST", "/api/cart/items", token, Map.of("productId", "phone-emperor", "quantity", 1), 200)
                .at("/cart/items/0/lineId").asText();
    }

    private JsonNode prove(String path, String token, String provider, String proof, int expected) throws Exception {
        return call("POST", path + "/verify", token, Map.of("provider", provider, "token", proof), expected);
    }

    @Test
    void chainIsSessionBoundOrderedAndIdempotent() throws Exception {
        String token = session();
        String other = session();
        String line = add(token);
        assertEquals(6, call("GET", "/api/captcha/providers", null, null, 200).size());
        call("POST", "/api/captcha/start/" + line, null, null, 401);
        call("POST", "/api/captcha/start/" + line, other, null, 404);
        JsonNode progress = call("POST", "/api/captcha/start/" + line, token, null, 200);
        String run = "/api/captcha/" + progress.path("id").asText();
        assertEquals("RECAPTCHA", progress.at("/next/provider").asText());
        assertFalse(progress.toString().contains("secret"));

        prove(run, other, "RECAPTCHA", "valid", 409);
        prove(run, token, "HCAPTCHA", "valid", 409);
        call("POST", run + "/complete", token, null, 409);
        prove(run, token, "RECAPTCHA", "invalid", 422);
        assertEquals(1, call("GET", "/api/cart", token, null, 200).path("items").size());

        for (CaptchaProviders.Provider provider : CaptchaProviders.Provider.values()) {
            JsonNode next = prove(run, token, provider.name(), "valid", 200);
            assertEquals(provider.ordinal() + 1, next.path("verified").asInt());
            assertEquals(next, prove(run, token, provider.name(), "valid", 200));
        }
        verify(providers, times(7)).verify(any(), any());
        call("POST", run + "/complete", other, null, 409);
        JsonNode removed = call("POST", run + "/complete", token, null, 200);
        assertEquals(0, removed.at("/cart/items").size());
        assertEquals(removed, call("POST", run + "/complete", token, null, 200));
        assertEquals(1, call("GET", "/api/ledger", token, null, 200).path("entries").size());
    }

    @Test
    void cancellationAndReplacementCannotRemoveItem() throws Exception {
        String token = session();
        String line = add(token);
        String run = "/api/captcha/" + call("POST", "/api/captcha/start/" + line, token, null, 200).path("id").asText();
        prove(run, token, "RECAPTCHA", "valid", 200);
        call("POST", run + "/cancel", token, null, 204);
        prove(run, token, "HCAPTCHA", "valid", 409);
        call("POST", run + "/complete", token, null, 409);
        assertEquals(1, call("GET", "/api/cart", token, null, 200).path("items").size());
        assertEquals(0, call("GET", "/api/ledger", token, null, 200).path("entries").size());

        String again = "/api/captcha/" + call("POST", "/api/captcha/start/" + line, token, null, 200).path("id").asText();
        call("POST", "/api/captcha/start/" + line, token, null, 200);
        prove(again, token, "RECAPTCHA", "valid", 409);
    }
}
