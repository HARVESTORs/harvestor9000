package edu.evilshop.api;

import edu.evilshop.captcha.CaptchaChain;
import edu.evilshop.captcha.CaptchaProviders;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/captcha")
public class CaptchaController {
    private final CaptchaChain chain;

    public CaptchaController(CaptchaChain chain) {
        this.chain = chain;
    }

    @GetMapping("/providers")
    public List<String> providers() {
        return chain.widgets().stream().map(CaptchaProviders.Widget::label).toList();
    }

    @PostMapping("/start/{lineId}")
    public CaptchaChain.Progress start(@RequestHeader(value = "Authorization", required = false) String auth,
                                       @PathVariable String lineId) {
        return chain.start(ShopController.token(auth), lineId);
    }

    @PostMapping("/{id}/verify")
    public CaptchaChain.Progress verify(@RequestHeader(value = "Authorization", required = false) String auth,
                                        @PathVariable String id,
                                        @Valid @RequestBody CaptchaProviders.Proof proof) {
        return chain.verify(ShopController.token(auth), id, proof);
    }

    @PostMapping("/{id}/cancel")
    @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    public void cancel(@RequestHeader(value = "Authorization", required = false) String auth,
                       @PathVariable String id) {
        chain.cancel(ShopController.token(auth), id);
    }

    @PostMapping("/{id}/complete")
    public Object complete(@RequestHeader(value = "Authorization", required = false) String auth,
                           @PathVariable String id) {
        return chain.complete(ShopController.token(auth), id);
    }
}
